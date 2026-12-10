// Gemini 会话级模型记忆与自动还原（纯前端，按账号 + 会话路径隔离存储）
//
// 解决 Gemini 原生全局共享模型选择的 bug：
// - 在 A 会话切换为 Neon 后，切回原本使用 4 Hydrogen 的 B 会话时，
//   自动将 B 会话的模型选择器无闪烁还原回 4 Hydrogen，互不串扰。
// - 按账号（/u/<n>/）隔离存放在 chrome.storage.local，最多保留最近 300 个会话。
// - 失败即静默降级，绝不阻断原生输入、发送或手动切模型。

const STORAGE_KEY = "gemini_bridge_chat_models_v1";
const CHAT_PATH_RE = /^\/(?:u\/\d+\/)?app\/[\w-]+$/;
const MAX_ENTRIES = 300;
const STEALTH_ATTR = "data-gb-model-stealth";

const ICON_LIGATURES_RE =
  /\b(keyboard_arrow_down|keyboard_arrow_up|expand_more|expand_less|arrow_drop_down|chevron_down|check|done|spark|auto_awesome)\b/gi;
const NON_MODEL_LABEL_RE =
  /^(send|stop|tools?|add|upload|attach|mic|microphone|voice|chat|task|new chat|发送|停止|工具|添加|上传|麦克风|语音|对话|任务)$/i;

const ext = globalThis.browser ?? globalThis.chrome;

function storageGet(key, fallback) {
  const area = ext?.storage?.local;
  if (!area) return Promise.resolve(fallback);
  if (globalThis.browser?.storage?.local?.get) {
    return area
      .get(key)
      .then((res) => (res && Object.prototype.hasOwnProperty.call(res, key) ? res[key] : fallback))
      .catch(() => fallback);
  }
  return new Promise((resolve) => {
    try {
      area.get([key], (res) => {
        if (globalThis.chrome?.runtime?.lastError) return resolve(fallback);
        resolve(res && Object.prototype.hasOwnProperty.call(res, key) ? res[key] : fallback);
      });
    } catch {
      resolve(fallback);
    }
  });
}

function storageSet(key, value) {
  const area = ext?.storage?.local;
  if (!area) return Promise.resolve();
  const payload = { [key]: value };
  if (globalThis.browser?.storage?.local?.set) return area.set(payload).catch(() => {});
  return new Promise((resolve) => {
    try {
      area.set(payload, () => resolve());
    } catch {
      resolve();
    }
  });
}

function currentAccountKey() {
  const m = /^\/u\/(\d+)/.exec(location.pathname || "");
  return m ? `u${m[1]}` : "u0";
}

function currentChatPath() {
  const path = location.pathname || "/";
  return CHAT_PATH_RE.test(path) ? path : null;
}

function isVisibleEl(el) {
  if (!el?.getBoundingClientRect) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 12 || r.height < 12) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.05;
}

function extractCleanText(root) {
  if (!root) return "";
  const parts = [];
  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const s = (node.nodeValue || "").trim();
      if (s) parts.push(s);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node;
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "svg" || tag === "mat-icon" || tag === "style" || tag === "script") return;
    if (el.getAttribute?.("aria-hidden") === "true") return;
    const cls = typeof el.className === "string" ? el.className : "";
    if (/\b(mat-icon|google-symbols|material-symbols|material-icons)\b/.test(cls)) return;
    for (const child of el.childNodes) walk(child);
  };
  walk(root);
  return parts
    .join(" ")
    .replace(ICON_LIGATURES_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeModelName(raw) {
  const s = String(raw || "")
    .replace(ICON_LIGATURES_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || s.length < 2 || s.length > 40) return "";
  if (NON_MODEL_LABEL_RE.test(s)) return "";
  return s;
}

function findModelPickerButton() {
  const prioritySelectors = [
    'input-area-v2 bard-mode-switcher button',
    'input-area-v2 [data-test-id="bard-mode-menu-button"]',
    'input-area-v2 [data-test-id*="mode-switcher"] button',
    'input-area-v2 [data-test-id*="model"] button',
    "input-area-v2 button.input-area-switch",
    "bard-mode-switcher button",
  ];
  for (const sel of prioritySelectors) {
    for (const btn of document.querySelectorAll(sel)) {
      if (btn.closest?.("[data-plugin], bard-sidenav, side-navigation-v2, chat-spark-toggle")) continue;
      if (!isVisibleEl(btn)) continue;
      const label = normalizeModelName(extractCleanText(btn));
      if (label) return btn;
    }
  }

  // 兜底：在输入框右侧功能区寻找带下拉属性且包含模型名称的按钮
  const composer = document.querySelector("input-area-v2, .text-input-field");
  if (!composer) return null;
  const cr = composer.getBoundingClientRect();
  const candidates = composer.querySelectorAll('button[aria-haspopup], button.mat-mdc-menu-trigger, button');
  let best = null;
  let bestScore = -1;
  for (const btn of candidates) {
    if (btn.closest?.("[data-plugin], chat-spark-toggle")) continue;
    if (!isVisibleEl(btn)) continue;
    const label = normalizeModelName(extractCleanText(btn));
    if (!label) continue;
    const r = btn.getBoundingClientRect();
    let score = 0;
    if (btn.getAttribute("aria-haspopup")) score += 4;
    if (btn.classList?.contains("mat-mdc-menu-trigger")) score += 3;
    if (btn.querySelector?.("mat-icon, svg")) score += 2;
    if (r.left >= cr.left + cr.width * 0.45) score += 2;
    if (score > bestScore && score >= 4) {
      bestScore = score;
      best = btn;
    }
  }
  return best;
}

function readCurrentModelLabel() {
  const btn = findModelPickerButton();
  if (!btn) return { btn: null, label: "" };
  return { btn, label: normalizeModelName(extractCleanText(btn)) };
}

function hasOpenNativeMenu() {
  const panes = document.querySelectorAll(
    '.cdk-overlay-pane [role="menu"], .cdk-overlay-pane [role="listbox"], .cdk-overlay-pane .mat-mdc-menu-panel'
  );
  for (const p of panes) {
    if (isVisibleEl(p)) return true;
  }
  return false;
}

function setStealthOverlay(on) {
  let el = document.querySelector(`style[${STEALTH_ATTR}="1"]`);
  if (on) {
    if (!el) {
      el = document.createElement("style");
      el.setAttribute(STEALTH_ATTR, "1");
      el.textContent = ".cdk-overlay-container { opacity: 0 !important; pointer-events: none !important; }";
      (document.head || document.documentElement).appendChild(el);
    }
  } else if (el) {
    try {
      el.remove();
    } catch {}
  }
}

function extractItemTitle(item) {
  // Gemini 模型菜单项常包含主标题 + 次行说明，优先取首行或标题子节点
  const titleEl = item.querySelector?.(
    '[class*="title"], [class*="name"], [class*="header"], .mdc-list-item__primary-text, strong, h3, h4'
  );
  if (titleEl) {
    const t = normalizeModelName(extractCleanText(titleEl));
    if (t) return t;
  }
  const raw = (item.innerText || item.textContent || "").trim();
  const firstLine = raw.split(/\r?\n/)[0] || "";
  return normalizeModelName(firstLine) || normalizeModelName(extractCleanText(item));
}

function findMatchingMenuItem(targetModel) {
  const want = targetModel.toLowerCase();
  const items = document.querySelectorAll(
    '.cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane [role="menuitemradio"], .cdk-overlay-pane [role="option"], .cdk-overlay-pane button.mat-mdc-menu-item, .cdk-overlay-pane .mat-mdc-menu-item'
  );
  let prefixMatch = null;
  let containsMatch = null;
  for (const item of items) {
    if (!isVisibleEl(item)) continue;
    const title = extractItemTitle(item).toLowerCase();
    const full = extractCleanText(item).toLowerCase();
    if (!title && !full) continue;
    if (title === want || full === want) return item;
    if (!prefixMatch && (title.startsWith(want) || full.startsWith(want))) {
      prefixMatch = item;
    }
    if (!containsMatch && (title.includes(want) || full.includes(want))) {
      containsMatch = item;
    }
  }
  return prefixMatch || containsMatch;
}

function closeOpenMenuSafely() {
  try {
    const backdrop = document.querySelector(".cdk-overlay-backdrop.cdk-overlay-backdrop-showing");
    if (backdrop) {
      backdrop.click();
      return;
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  } catch {}
}

export function mountChatModelMemory() {
  if (globalThis.__GEMINI_BRIDGE_MODEL_MEMORY__) return;
  globalThis.__GEMINI_BRIDGE_MODEL_MEMORY__ = true;

  const state = {
    ready: false,
    accountKey: currentAccountKey(),
    map: {}, // chatPath -> { model: string, updatedAt: number }
    activePath: currentChatPath(),
    lastHomeModel: "",
    lastObservedLabel: "",
    lastPathChangeAt: 0,
    restoring: false,
    restoreToken: 0,
    cooldownUntil: 0,
  };

  async function loadAccountMap() {
    const all = (await storageGet(STORAGE_KEY, {})) || {};
    state.accountKey = currentAccountKey();
    const raw = all?.[state.accountKey];
    state.map = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
    state.ready = true;
  }

  async function persistMap() {
    const entries = Object.entries(state.map);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => Number(b[1]?.updatedAt || 0) - Number(a[1]?.updatedAt || 0));
      state.map = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    }
    const all = (await storageGet(STORAGE_KEY, {})) || {};
    const next = { ...(all && typeof all === "object" ? all : {}) };
    next[state.accountKey] = state.map;
    await storageSet(STORAGE_KEY, next);
  }

  function saveModelForPath(path, model) {
    const clean = normalizeModelName(model);
    if (!path || !clean) return;
    const prev = state.map[path]?.model || "";
    if (prev === clean) {
      state.map[path].updatedAt = Date.now();
      return;
    }
    state.map[path] = { model: clean, updatedAt: Date.now() };
    persistMap();
  }

  async function restoreModelForPath(targetPath, targetModel, token) {
    if (!targetPath || !targetModel) return;
    state.restoring = true;
    const deadline = Date.now() + 2000;

    try {
      // 等待模型选择器按钮就绪且非禁用
      let btn = null;
      let curLabel = "";
      while (Date.now() < deadline) {
        if (token !== state.restoreToken || currentChatPath() !== targetPath) return;
        const info = readCurrentModelLabel();
        if (info.btn && info.label) {
          btn = info.btn;
          curLabel = info.label;
          break;
        }
        await new Promise((r) => setTimeout(r, 80));
      }
      if (!btn || !curLabel) return;
      if (curLabel.toLowerCase() === targetModel.toLowerCase()) {
        state.lastObservedLabel = curLabel;
        return;
      }
      if (btn.disabled || btn.getAttribute("aria-disabled") === "true") return;
      if (hasOpenNativeMenu()) return;

      // 隐身打开下拉菜单并点击目标模型，零闪烁还原
      setStealthOverlay(true);
      btn.click();

      let matched = null;
      const menuDeadline = Date.now() + 650;
      while (Date.now() < menuDeadline) {
        if (token !== state.restoreToken || currentChatPath() !== targetPath) {
          closeOpenMenuSafely();
          return;
        }
        matched = findMatchingMenuItem(targetModel);
        if (matched) break;
        await new Promise((r) => setTimeout(r, 35));
      }

      if (matched) {
        matched.click();
        state.lastObservedLabel = targetModel;
      } else {
        closeOpenMenuSafely();
      }
    } finally {
      requestAnimationFrame(() => setStealthOverlay(false));
      if (token === state.restoreToken) {
        state.restoring = false;
        state.cooldownUntil = Date.now() + 500;
      }
    }
  }

  function onRouteChange(prevPath, nextPath) {
    state.restoreToken += 1;
    setStealthOverlay(false);
    state.restoring = false;
    state.activePath = nextPath;
    state.lastPathChangeAt = Date.now();

    const { label } = readCurrentModelLabel();
    if (!nextPath) {
      // 回到 New Chat 首页：记录当前模型供下一条新建会话继承
      if (label) state.lastHomeModel = label;
      state.lastObservedLabel = label;
      return;
    }

    const saved = state.map[nextPath]?.model || "";
    if (saved) {
      if (label && label.toLowerCase() === saved.toLowerCase()) {
        state.lastObservedLabel = label;
        return;
      }
      const token = state.restoreToken;
      restoreModelForPath(nextPath, saved, token);
      return;
    }

    // 新建会话（从 New Chat 进入全新 /app/<id>）：立即绑定起始模型
    if (!prevPath) {
      const seed = state.lastHomeModel || label;
      if (seed) {
        saveModelForPath(nextPath, seed);
        state.lastObservedLabel = seed;
      }
    } else {
      // 首次切入未记录过的历史会话：先不拿上一会话的模型污染它，待用户发消息或手动切模型时再记录
      state.lastObservedLabel = label;
    }
  }

  function pollSync() {
    if (!state.ready || document.hidden) return;

    const acc = currentAccountKey();
    if (acc !== state.accountKey) {
      state.ready = false;
      loadAccountMap().then(() => {
        state.activePath = currentChatPath();
      });
      return;
    }

    const nextPath = currentChatPath();
    if (nextPath !== state.activePath) {
      const prevPath = state.activePath;
      onRouteChange(prevPath, nextPath);
      return;
    }

    if (state.restoring || Date.now() < state.cooldownUntil) return;

    const { label } = readCurrentModelLabel();
    if (!label) return;

    if (!nextPath) {
      state.lastHomeModel = label;
      state.lastObservedLabel = label;
      return;
    }

    // 停留在同一会话内，用户手动切换了模型 -> 立刻更新本会话的模型记忆
    if (state.lastObservedLabel && label !== state.lastObservedLabel && Date.now() - state.lastPathChangeAt > 550) {
      state.lastObservedLabel = label;
      saveModelForPath(nextPath, label);
      return;
    }
    state.lastObservedLabel = label;
  }

  // 用户在会话中发送消息（回车或点击发送）时，确保当前会话已记录所用模型
  function recordActiveChatModelOnSend() {
    if (!state.ready || state.restoring) return;
    const path = currentChatPath();
    const { label } = readCurrentModelLabel();
    if (!label) return;
    if (!path) {
      state.lastHomeModel = label;
      return;
    }
    saveModelForPath(path, label);
  }

  document.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
        const target = ev.target;
        if (target instanceof Element && target.closest?.("input-area-v2, rich-textarea, .text-input-field")) {
          recordActiveChatModelOnSend();
        }
      }
    },
    { capture: true, passive: true }
  );

  document.addEventListener(
    "click",
    (ev) => {
      const target = ev.target;
      if (!(target instanceof Element)) return;
      // 点击发送按钮
      const sendBtn = target.closest?.(
        'input-area-v2 button[aria-label*="Send" i], input-area-v2 button[aria-label*="发送"], input-area-v2 button.send-button'
      );
      if (sendBtn) {
        recordActiveChatModelOnSend();
        return;
      }
      // 点击下拉菜单中的模型项后，延迟 250ms 捕获最新模型并绑定到当前会话
      if (target.closest?.(".cdk-overlay-pane") && !state.restoring) {
        const pathAtClick = currentChatPath();
        setTimeout(() => {
          if (state.restoring || currentChatPath() !== pathAtClick) return;
          const { label } = readCurrentModelLabel();
          if (!label) return;
          state.lastObservedLabel = label;
          if (pathAtClick) saveModelForPath(pathAtClick, label);
          else state.lastHomeModel = label;
        }, 250);
      }
    },
    { capture: true, passive: true }
  );

  // 诊断接口：控制台执行 __geminiBridgeModelMemoryDebug() 查看各会话已记忆的模型
  globalThis.__geminiBridgeModelMemoryDebug = () => ({
    account: state.accountKey,
    activePath: state.activePath,
    currentLabel: readCurrentModelLabel().label,
    lastHomeModel: state.lastHomeModel,
    restoring: state.restoring,
    savedCount: Object.keys(state.map).length,
    saved: { ...state.map },
  });

  loadAccountMap().then(() => {
    const path = currentChatPath();
    state.activePath = path;
    const { label } = readCurrentModelLabel();
    state.lastObservedLabel = label;
    if (path) {
      const saved = state.map[path]?.model || "";
      if (saved && label && saved.toLowerCase() !== label.toLowerCase()) {
        const token = ++state.restoreToken;
        restoreModelForPath(path, saved, token);
      } else if (!saved && label) {
        saveModelForPath(path, label);
      }
    } else if (label) {
      state.lastHomeModel = label;
    }
    setInterval(pollSync, 300);
  });
}
