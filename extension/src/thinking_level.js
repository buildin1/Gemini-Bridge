// Gemini 思考强度（Thinking Level）静默切换与会话级记忆
//
// 特性：
// - 与 Gemini Bridge 灵动岛原生 UI 融合（本模块仅提供状态管理与静默切换引擎，不注入杂乱页面控件）。
// - 按 Google 账号（/u/N）+ 具体会话路径（/app/<id>）独立记忆思考强度（最多 300 条），
//   同时按模型记住新对话默认思考强度。
// - 静默切换时通过 html[data-gb-think-stealth] 隐藏原生菜单防闪烁，切换完毕自动归还焦点给输入框。

const STORAGE_KEY = "gemini_bridge_thinking_levels_v1";
const CHAT_PATH_RE = /^\/(?:u\/\d+\/)?app\/[\w-]+$/;
const MAX_SESSIONS = 300;
const STEALTH_ATTR = "data-gb-think-stealth";
const MODEL_STEALTH_ATTR = "data-gb-model-stealth";

const ext = globalThis.browser ?? globalThis.chrome;

const LEVEL_CODE_MAP = {
  关闭: "off",
  关: "off",
  off: "off",
  none: "off",
  自动: "auto",
  auto: "auto",
  极低: "minimal",
  minimal: "minimal",
  低: "low",
  low: "low",
  中: "medium",
  标准: "medium",
  medium: "medium",
  standard: "medium",
  高: "high",
  high: "high",
  极高: "max",
  最高: "max",
  max: "max",
  extended: "extended",
  深度思考: "deep think",
  深度: "deep think",
  "deep think": "deep think",
};

const LEVEL_SHORT_LABEL = {
  off: "关",
  auto: "自动",
  minimal: "极低",
  low: "低",
  medium: "中",
  high: "高",
  max: "极高",
  extended: "扩展",
  "deep think": "深度",
};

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

const $ = (s, r = document) => r?.querySelector?.(s) || null;
const all = (s, r = document) => (r?.querySelectorAll ? [...r.querySelectorAll(s)] : []);
const txt = (e) => String(e?.textContent || "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function shown(e) {
  return (
    !!e?.isConnected &&
    e.getClientRects().length > 0 &&
    getComputedStyle(e).visibility !== "hidden" &&
    e.getAttribute("data-visible") !== "false"
  );
}

function enabled(e) {
  return !!e && !e.disabled && e.getAttribute("aria-disabled") !== "true";
}

function currentAccountKey() {
  const m = /^\/u\/(\d+)/.exec(location.pathname || "");
  return m ? `u${m[1]}` : "u0";
}

function currentChatPath() {
  const p = location.pathname || "/";
  return CHAT_PATH_RE.test(p) ? p : null;
}

export function levelCode(name) {
  const v = String(name || "").trim().toLowerCase();
  return LEVEL_CODE_MAP[v] || v;
}

export function shortLevelLabel(item) {
  if (!item) return "";
  const code = levelCode(item.code || item.name || item.key);
  return LEVEL_SHORT_LABEL[code] || item.name || item.key || "";
}

function normalizeLevel(saved) {
  if (!saved) return null;
  if (typeof saved === "string") {
    const c = levelCode(saved);
    return { key: c, code: c, name: saved };
  }
  if (typeof saved === "object" && (saved.key || saved.name || saved.code)) {
    const name = String(saved.name || saved.key || saved.code);
    const code = levelCode(saved.code || name);
    const key = String(saved.key || code).trim().toLowerCase();
    return { key, code, name };
  }
  return null;
}

function matchesLevel(item, target) {
  if (!item || !target) return false;
  const t = normalizeLevel(target);
  if (!t) return false;
  if (item.key && t.key && item.key === t.key) return true;
  if (item.code && t.code && item.code === t.code) return true;
  if (item.name && t.name && item.name.trim().toLowerCase() === t.name.trim().toLowerCase()) return true;
  return false;
}

function pickerButton() {
  const selectors = [
    'button[data-test-id="bard-mode-menu-button"]',
    'input-area-v2 bard-mode-switcher button',
    'input-area-v2 [data-test-id*="mode-switcher"] button',
    'input-area-v2 button.input-area-switch',
    'bard-mode-switcher button',
    'button[aria-label*="模式选择器"]',
    'button[aria-label*="mode picker" i]',
    'button[aria-label*="model picker" i]',
  ];
  for (const sel of selectors) {
    const hit = all(sel).find(
      (e) => shown(e) && !e.closest?.("[data-plugin], bard-sidenav, side-navigation-v2, chat-spark-toggle")
    );
    if (hit) return hit;
  }
  return null;
}

function openMenuContainers() {
  const found = [];
  const seen = new Set();
  const selectors = [
    '[data-test-id="gem-mode-menu"]',
    '.cdk-overlay-pane [role="menu"]',
    '.cdk-overlay-pane .mat-mdc-menu-panel',
    '.cdk-overlay-pane [role="listbox"]',
  ];
  for (const sel of selectors) {
    for (const el of all(sel)) {
      if (!seen.has(el) && shown(el)) {
        seen.add(el);
        found.push(el);
      }
    }
  }
  return found;
}

function rootMenu() {
  return openMenuContainers()[0] || null;
}

function optionLabel(e) {
  const primary = $(".label, .mdc-list-item__primary-text, .mat-mdc-menu-item-text", e);
  if (primary) return txt(primary);
  return txt(e)
    .replace(/^(已选中|Selected|check)\s*/i, "")
    .trim();
}

function thinkTrigger() {
  const menus = openMenuContainers();
  if (menus.length === 0) return null;
  for (const menu of menus) {
    const direct = menu.querySelector(
      '[value="thinking_level"], [data-test-id*="thinking_level"], [data-test-id*="thinking-level"]'
    );
    if (direct) return direct;
  }
  for (const menu of menus) {
    const hit = all('[aria-controls], [aria-haspopup], [role="menuitem"], button.mat-mdc-menu-item', menu).find(
      (e) => {
        if (!shown(e)) return false;
        const meta = `${txt(e)} ${e.getAttribute("aria-label") || ""} ${e.getAttribute("value") || ""} ${e.getAttribute("data-test-id") || ""}`;
        return /(思考等级|思考深度|思考强度|推理等级|thinking[_\s-]*(level|effort|budget)|reasoning[_\s-]*effort)/i.test(
          meta
        );
      }
    );
    if (hit) return hit;
  }
  return null;
}

function thinkingOptionEls() {
  const trigger = thinkTrigger();
  const menus = openMenuContainers();
  if (trigger) {
    const linked = document.getElementById(trigger.getAttribute("aria-controls") || "");
    const scopes = [];
    if (linked && shown(linked)) scopes.push(linked);
    // Angular CDK mat-menu 子菜单会挂在第二个 .cdk-overlay-pane 里
    for (const m of menus) {
      if (!m.contains(trigger)) scopes.push(m);
    }
    scopes.push(trigger);
    for (const scope of scopes) {
      const radios = all('[role="menuitemradio"]', scope).filter((e) => shown(e) && e !== trigger);
      if (radios.length) return radios;
      const opts = all('[role="option"], button.mat-mdc-menu-item', scope).filter(
        (e) => shown(e) && e !== trigger && Object.prototype.hasOwnProperty.call(LEVEL_CODE_MAP, optionLabel(e).toLowerCase())
      );
      if (opts.length) return opts;
    }
  }
  // 兜底：部分版本直接把思考档位 radio 渲染在主菜单内
  for (const m of menus) {
    const directRadios = all('[role="menuitemradio"], [role="option"]', m).filter(
      (e) => shown(e) && Object.prototype.hasOwnProperty.call(LEVEL_CODE_MAP, optionLabel(e).toLowerCase())
    );
    if (directRadios.length >= 2) return directRadios;
  }
  return [];
}

function extractThinkingMeta(options) {
  const rawKeys = options.map((e) =>
    (
      e.getAttribute("value") ||
      e.dataset?.value ||
      e.dataset?.level ||
      e.dataset?.thinkingLevel ||
      e.getAttribute("data-test-id") ||
      ""
    )
      .trim()
      .toLowerCase()
  );
  const hasUniqueAttr = rawKeys.every(Boolean) && new Set(rawKeys).size === options.length;
  return options.map((e, i) => {
    const name = optionLabel(e);
    const code = levelCode(name);
    const key = hasUniqueAttr ? rawKeys[i] : code;
    const checked =
      e.getAttribute("aria-checked") === "true" ||
      e.getAttribute("aria-selected") === "true" ||
      e.getAttribute("aria-pressed") === "true";
    return {
      el: e,
      key,
      code,
      name,
      description: txt($(".sublabel, .description, .mode-desc", e)) || name,
      enabled: enabled(e),
      checked,
    };
  });
}

function currentModeKey() {
  const btn = pickerButton();
  if (!btn) return "";
  let s = txt(btn)
    .replace(/^(已选中|Selected|check)\s*/i, "")
    .replace(/^Gemini\s*/i, "")
    .trim();
  for (const badge of all(".picker-secondary-text", btn).map(txt).filter(Boolean)) {
    const escaped = badge.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(`\\s+${escaped}$`, "i"), "");
  }
  return s
    .replace(
      /\s+(极低|低|中|高|极高|标准|深度|自动|关闭|Minimal|Low|Medium|High|Max|Auto|Off|Standard|Extended|Deep Think)$/i,
      ""
    )
    .trim()
    .toLowerCase();
}

function nativeBadgeLevel() {
  const btn = pickerButton();
  if (!btn) return null;
  const secondary = all(".picker-secondary-text", btn)
    .map(txt)
    .find((t) => t && Object.prototype.hasOwnProperty.call(LEVEL_CODE_MAP, t.toLowerCase()));
  if (secondary) {
    const code = levelCode(secondary);
    return { key: code, code, name: secondary };
  }
  const aria = String(btn.getAttribute("aria-label") || "");
  const m = aria.match(
    /(?:思考等级|思考深度|思考强度|thinking[_\s-]*level|reasoning[_\s-]*effort)[^a-zA-Z\u4e00-\u9fa5]*([a-zA-Z\u4e00-\u9fa5 ]+)/i
  );
  if (m && m[1]) {
    const candidate = m[1].trim();
    const code = levelCode(candidate);
    if (LEVEL_SHORT_LABEL[code]) return { key: code, code, name: candidate };
  }
  return null;
}

function ensureStealthStyle() {
  if (document.getElementById("gb-think-stealth-style")) return;
  const st = document.createElement("style");
  st.id = "gb-think-stealth-style";
  st.textContent = `
    html[${STEALTH_ATTR}] [data-test-id="gem-mode-menu"],
    html[${STEALTH_ATTR}] [data-test-id="gem-mode-menu"] [role="menu"],
    html[${STEALTH_ATTR}] gem-popover:has([data-test-id="gem-mode-menu"]),
    html[${STEALTH_ATTR}] [popover]:has([data-test-id="gem-mode-menu"]),
    html[${STEALTH_ATTR}] .cdk-overlay-container {
      opacity: 0 !important;
      pointer-events: none !important;
      transition: none !important;
      animation: none !important;
    }
  `;
  (document.head || document.documentElement).append(st);
}

async function until(fn, timeout = 2200) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const v = fn();
    if (v) return v;
    await sleep(30);
  }
  return null;
}

async function activateEl(e, check) {
  if (!e) return false;
  e.click();
  return Boolean(await until(check, 1800));
}

function restoreComposerFocus(prev) {
  try {
    if (prev && prev.isConnected && prev !== document.body && prev !== document.documentElement) {
      prev.focus({ preventScroll: true });
      return;
    }
    const ed = document.querySelector('rich-textarea .ql-editor, [contenteditable="true"][role="textbox"]');
    ed?.focus?.({ preventScroll: true });
  } catch {}
}

export function createThinkingLevelController() {
  ensureStealthStyle();

  let store = {}; // { [accountKey]: { sessions: {}, defaults: {}, cachedOptions: {} } }
  let loaded = false;
  let busy = false;
  let destroyed = false;
  let lastPath = location.pathname || "/";
  let lastMode = "";
  let restoreTimer = null;
  let pollTimer = null;
  const listeners = new Set();

  const state = {
    available: false, // 当前页面是否检测到模式选择器
    supported: true, // 当前模型是否支持思考强度（扫描后确认）
    busy: false,
    mode: "",
    current: null, // { key, code, name }
    options: [], // [{ key, code, name, description, enabled, checked }]
    error: "",
  };

  function emit() {
    const snap = getState();
    for (const fn of listeners) {
      try {
        fn(snap);
      } catch {}
    }
  }

  function getAccountBucket() {
    const acc = currentAccountKey();
    if (!store[acc] || typeof store[acc] !== "object") {
      store[acc] = { sessions: {}, defaults: {}, cachedOptions: {} };
    }
    if (!store[acc].sessions) store[acc].sessions = {};
    if (!store[acc].defaults) store[acc].defaults = {};
    if (!store[acc].cachedOptions) store[acc].cachedOptions = {};
    return store[acc];
  }

  async function persistStore() {
    const bucket = getAccountBucket();
    const entries = Object.entries(bucket.sessions);
    if (entries.length > MAX_SESSIONS) {
      entries.sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0));
      bucket.sessions = Object.fromEntries(entries.slice(0, MAX_SESSIONS));
    }
    await storageSet(STORAGE_KEY, store);
  }

  function saveChoice(mode, item) {
    const norm = normalizeLevel(item);
    if (!norm) return;
    const bucket = getAccountBucket();
    const chatPath = currentChatPath();
    if (chatPath) {
      bucket.sessions[chatPath] = { ...norm, model: mode || "", ts: Date.now() };
    }
    if (mode) {
      bucket.defaults[mode] = { ...norm, ts: Date.now() };
    }
    persistStore();
  }

  function saveCachedOptions(mode, metaList) {
    if (!mode || !Array.isArray(metaList) || metaList.length === 0) return;
    const bucket = getAccountBucket();
    bucket.cachedOptions[mode] = metaList.map((m) => ({
      key: m.key,
      code: m.code,
      name: m.name,
      description: m.description,
      enabled: m.enabled,
    }));
    persistStore();
  }

  function syncPassiveState() {
    const btn = pickerButton();
    const mode = currentModeKey();
    const badge = nativeBadgeLevel();
    const bucket = getAccountBucket();
    const cached = mode && Array.isArray(bucket.cachedOptions[mode]) ? bucket.cachedOptions[mode] : [];

    let changed = false;
    const nextAvail = Boolean(btn);
    if (state.available !== nextAvail) {
      state.available = nextAvail;
      changed = true;
    }
    if (mode && state.mode !== mode) {
      state.mode = mode;
      state.supported = true;
      changed = true;
    }
    if (cached.length > 0 && state.options.length === 0) {
      state.options = cached.map((o) => ({
        ...o,
        checked: badge ? matchesLevel(o, badge) : false,
      }));
      changed = true;
    }
    if (badge && !matchesLevel(state.current, badge)) {
      state.current = badge;
      if (state.options.length > 0) {
        state.options = state.options.map((o) => ({ ...o, checked: matchesLevel(o, badge) }));
      }
      changed = true;
    } else if (!state.current && mode && bucket.defaults[mode]) {
      state.current = normalizeLevel(bucket.defaults[mode]);
      changed = true;
    }
    if (changed) emit();
  }

  async function runOperation(targetChoice = null, { isAutoRestore = false } = {}) {
    if (destroyed || busy) return getState();
    const btn = pickerButton();
    if (!btn) {
      state.available = false;
      emit();
      return getState();
    }
    // 避让 chat_model_memory.js 正在切模型
    if (document.documentElement.hasAttribute(MODEL_STEALTH_ATTR)) {
      if (isAutoRestore) return getState();
      await until(() => !document.documentElement.hasAttribute(MODEL_STEALTH_ATTR), 1500);
    }

    const mode = currentModeKey();
    const targetObj = normalizeLevel(targetChoice);
    const curBadge = nativeBadgeLevel();
    if (targetObj && curBadge && matchesLevel(curBadge, targetObj)) {
      state.current = curBadge;
      state.options = state.options.map((o) => ({ ...o, checked: matchesLevel(o, curBadge) }));
      if (!isAutoRestore) saveChoice(mode, curBadge);
      emit();
      return getState();
    }

    if (!targetObj && (rootMenu() || all('[role="dialog"]').some(shown))) {
      return getState();
    }

    busy = true;
    state.busy = true;
    state.error = "";
    emit();

    const prevFocus = document.activeElement;
    let ownsMenu = false;
    document.documentElement.setAttribute(STEALTH_ATTR, "");

    try {
      if (!rootMenu()) {
        ownsMenu = true;
        await activateEl(btn, rootMenu);
      }
      const trigger = await until(() => thinkTrigger() || (thinkingOptionEls().length > 0 ? true : null), 1200);
      if (!trigger) {
        state.supported = false;
        state.options = [];
        state.current = null;
        return getState();
      }
      state.supported = true;
      if (trigger !== true && !thinkingOptionEls().length) {
        trigger.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        await activateEl(trigger, () => thinkingOptionEls().length > 0);
      }
      const rawEls = thinkingOptionEls();
      const metaList = extractThinkingMeta(rawEls);
      if (metaList.length === 0) {
        state.supported = false;
        state.options = [];
        return getState();
      }
      saveCachedOptions(mode, metaList);

      let activeItem = metaList.find((m) => m.checked) || null;
      if (targetObj) {
        const hit = metaList.find((m) => matchesLevel(m, targetObj));
        if (!hit) {
          if (!isAutoRestore) state.error = "当前模型不支持该档位";
        } else if (!hit.enabled) {
          if (!isAutoRestore) state.error = "该思考强度当前不可用";
        } else {
          if (!hit.checked) {
            hit.el.click();
            await until(() => {
              if (!rootMenu()) return true;
              const latest = extractThinkingMeta(thinkingOptionEls());
              const updated = latest.find((m) => matchesLevel(m, hit));
              const b = nativeBadgeLevel();
              return updated?.checked || (b && matchesLevel(hit, b));
            }, 1800);
          }
          activeItem = { ...hit, checked: true };
          saveChoice(mode, activeItem);
        }
      } else if (activeItem) {
        state.current = { key: activeItem.key, code: activeItem.code, name: activeItem.name };
      }

      state.options = metaList.map((m) => ({
        key: m.key,
        code: m.code,
        name: m.name,
        description: m.description,
        enabled: m.enabled,
        checked: activeItem ? matchesLevel(m, activeItem) : m.checked,
      }));
      if (activeItem) {
        state.current = { key: activeItem.key, code: activeItem.code, name: activeItem.name };
      }
    } catch (err) {
      if (!isAutoRestore) {
        state.error = String(err?.message || "切换失败");
      }
    } finally {
      if ((ownsMenu || targetObj) && rootMenu()) {
        const backdrop = document.querySelector(".cdk-overlay-backdrop.cdk-overlay-backdrop-showing");
        if (backdrop) {
          backdrop.click();
          for (let i = 0; i < 8 && rootMenu(); i++) await sleep(20);
        }
        if (rootMenu()) {
          const menu = rootMenu();
          menu.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Escape",
              code: "Escape",
              keyCode: 27,
              which: 27,
              bubbles: true,
              composed: true,
            })
          );
          document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })
          );
          for (let i = 0; i < 10 && rootMenu(); i++) await sleep(20);
        }
        if (rootMenu()) {
          btn.click();
          for (let i = 0; i < 10 && rootMenu(); i++) await sleep(20);
        }
      }
      document.documentElement.removeAttribute(STEALTH_ATTR);
      busy = false;
      state.busy = false;
      restoreComposerFocus(prevFocus);
      emit();
    }
    return getState();
  }

  function scheduleSessionRestore() {
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(async () => {
      if (destroyed || !loaded || busy) return;
      const btn = pickerButton();
      if (!btn) return;
      const mode = currentModeKey();
      const bucket = getAccountBucket();
      const chatPath = currentChatPath();
      const saved = chatPath ? bucket.sessions[chatPath] : mode ? bucket.defaults[mode] : null;
      if (!saved) return;
      const curBadge = nativeBadgeLevel();
      if (curBadge && matchesLevel(curBadge, saved)) return;
      await runOperation(saved, { isAutoRestore: true });
    }, 650);
  }

  function onTick() {
    if (destroyed) return;
    syncPassiveState();
    const curPath = location.pathname || "/";
    const curMode = currentModeKey();
    if (curPath !== lastPath) {
      lastPath = curPath;
      lastMode = curMode;
      scheduleSessionRestore();
    } else if (curMode && curMode !== lastMode) {
      lastMode = curMode;
      state.options = [];
      syncPassiveState();
    }
  }

  async function init() {
    const saved = await storageGet(STORAGE_KEY, {});
    if (saved && typeof saved === "object") store = saved;
    loaded = true;
    syncPassiveState();
    scheduleSessionRestore();
    pollTimer = setInterval(onTick, 1200);
  }

  init();

  function getState() {
    return {
      available: state.available,
      supported: state.supported,
      busy: state.busy,
      mode: state.mode,
      current: state.current ? { ...state.current } : null,
      options: state.options.map((o) => ({ ...o })),
      error: state.error,
    };
  }

  return {
    getState,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    scanOptions: () => runOperation(null, { isAutoRestore: false }),
    selectLevel: (target) => runOperation(target, { isAutoRestore: false }),
    destroy() {
      destroyed = true;
      clearTimeout(restoreTimer);
      clearInterval(pollTimer);
      listeners.clear();
    },
  };
}
