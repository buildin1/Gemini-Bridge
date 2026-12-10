// Gemini 侧栏「置顶 / 归档」增强（纯前端，不依赖后端）
//
// 设计要点：
// 1. 只做「读」原生侧栏：用 a[href] 的 /app/<id> 路径识别会话行，不重排、不搬运原生节点；
//    置顶/归档的会话只是把原生行 display:none，然后在滚动容器「外面上方/下方」插入我们自己的
//    两个 Shadow DOM 区块渲染（完全数据驱动，虚拟滚动列表重渲染也不会丢）。
// 2. 状态存 chrome.storage.local，按账号分区（/u/<n>/ 前缀归一为 u<n>），跨标签页/跨重启共享。
// 3. 性能：MutationObserver 只做相关性判断 + 220ms 防抖；document.hidden 时直接跳过；
//    每轮只做一次 querySelectorAll + 字符串比对，内容没变就不写 DOM。
// 4. 失败即静默降级：识别不到侧栏就什么都不做，不影响 Gemini 本体与 Bridge 控制台。

import { t, detectBrowserLang, normalizeLangPref } from "./i18n.js";

const NS = "gbpin";
const STORAGE_KEY = "gemini_bridge_chat_pins_v1";
const LANG_KEY = "gemini_bridge_ui_lang_v1";
const ARCHIVE_OPEN_KEY = "gemini_bridge_chat_archive_open_v1";
const CHAT_PATH_RE = /^\/(?:u\/\d+\/)?app\/[\w-]+$/;
const DEBOUNCE_MS = 220;
const MAX_ROWS = 240;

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

const CSS = `
  :host { all: initial; display: block; }
  /* 归档是独立于 All 列表的区块：与置顶块之间留分隔线，不混进会话列表 */
  :host([data-gbpin="archive"]) { margin-top: 6px; padding-top: 4px; border-top: 1px solid rgba(0,0,0,.10); }
  :host([data-gbpin="archive"][data-theme="dark"]) { border-top-color: rgba(255,255,255,.14); }
  * { box-sizing: border-box; }
  .wrap {
    --fg: var(--gb-opt-ink, #1f1f1f);
    --fg-dim: var(--gb-opt-ink-dim, #5f6368);
    --bg: var(--gb-opt-bg, rgba(255, 255, 255, .72));
    --bg-hover: var(--gb-opt-bg-hover, rgba(0, 0, 0, .06));
    --line: var(--gb-opt-border, rgba(0, 0, 0, .10));
    --accent: var(--gb-opt-accent, #1a73e8);
    font: 13px/1.35 "Google Sans", "Helvetica Neue", Roboto, system-ui, -apple-system, "Segoe UI", sans-serif;
    color: var(--fg);
    padding: 0 4px;
  }
  .wrap[data-theme="dark"] {
    --fg: var(--gb-opt-ink, #e8eaed);
    --fg-dim: var(--gb-opt-ink-dim, #9aa0a6);
    --bg: var(--gb-opt-bg, rgba(32, 33, 36, .78));
    --bg-hover: var(--gb-opt-bg-hover, rgba(255, 255, 255, .10));
    --line: var(--gb-opt-border, rgba(255, 255, 255, .14));
    --accent: var(--gb-opt-accent, #8ab4f8);
  }
  .sec { padding: 4px 0 2px; }
  .sec + .sec { border-top: 1px solid var(--line); margin-top: 2px; padding-top: 6px; }
  .head {
    display: flex; align-items: center; gap: 6px;
    width: 100%; padding: 4px 8px 6px;
    background: none; border: 0; cursor: default;
    color: var(--fg-dim); font: inherit; font-size: 12px; font-weight: 600;
    letter-spacing: .01em; text-align: left; border-radius: 8px;
  }
  .head.as-button { cursor: pointer; }
  .head.as-button:hover { background: var(--bg-hover); }
  .head .count {
    font-weight: 500; font-size: 11px; color: var(--fg-dim);
    background: var(--bg-hover); border-radius: 999px; padding: 0 6px; line-height: 16px;
  }
  .head .caret { margin-left: auto; font-size: 10px; transition: transform .15s ease; }
  .wrap[data-arch-open="1"] .head .caret { transform: rotate(180deg); }
  .list { display: flex; flex-direction: column; gap: 1px; }
  .wrap[data-arch-open="0"] .arch-list { display: none; }
  .item {
    display: flex; align-items: center; gap: 6px;
    padding: 6px 8px; border-radius: 999px; cursor: pointer;
    color: var(--fg); min-height: 30px;
    transition: transform var(--gb-opt-dur, 0ms) var(--gb-opt-spring, ease), opacity var(--gb-opt-dur, 0ms) ease;
  }
  .item:hover, .item:focus-visible { background: var(--bg-hover); outline: none; }
  @media (prefers-reduced-motion: reduce) {
    .task-spin { animation: none !important; }
    .head .caret, .item { transition: none !important; }
  }
  .item .title {
    flex: 1 1 auto; min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .item .acts { display: flex; gap: 2px; flex: 0 0 auto; }
  .task-spin {
    width: 12px; height: 12px; flex: none; border-radius: 50%;
    border: 1.5px solid var(--line); border-top-color: var(--accent);
    animation: gbp-task-spin .8s linear infinite;
  }
  @keyframes gbp-task-spin { to { transform: rotate(360deg); } }
  .unread-dot {
    width: 6px; height: 6px; flex: none; border-radius: 50%;
    background: var(--accent); margin-left: 2px;
  }
  .icon-btn {
    width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%;
    background: none; color: var(--fg-dim); cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .icon-btn:hover { background: var(--bg-hover); color: var(--fg); }
  .icon-btn svg { width: 14px; height: 14px; }
  .icon-btn.on { color: var(--accent); }
  .empty { padding: 4px 8px 8px; color: var(--fg-dim); font-size: 12px; }
  .pinned-mark { flex: 0 0 auto; color: var(--accent); display: inline-flex; }
  .pinned-mark svg { width: 12px; height: 12px; }

  /* 悬浮操作条：固定在会话行右侧，不参与原生行布局 */
  .chipwrap { display: flex; align-items: center; gap: 2px; padding: 2px; border-radius: 999px;
    background: var(--bg); border: 1px solid var(--line);
    box-shadow: 0 2px 8px rgba(0, 0, 0, .18); backdrop-filter: blur(6px); }
  .chipwrap .icon-btn { width: 22px; height: 22px; }
`;

const ICONS = {
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 1 1-1h.5a1 1 0 0 0 0-2h-9a1 1 0 0 0 0 2H8a1 1 0 0 1 1 1z"/></svg>',
  archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/></svg>',
  unarchive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M12 18v-6"/><path d="m9 15 3-3 3 3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function safePath(anchor) {
  try {
    const url = new URL(anchor.getAttribute("href") || "", location.origin);
    if (url.origin !== location.origin) return null;
    const path = url.pathname;
    return CHAT_PATH_RE.test(path) ? path : null;
  } catch {
    return null;
  }
}

function isVisibleEl(el) {
  if (!el?.getBoundingClientRect) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
}

export function mountSidebarPins(options = {}) {
  if (globalThis.__GEMINI_BRIDGE_PINS__) return;
  globalThis.__GEMINI_BRIDGE_PINS__ = true;

  const onSidebarAnchor = typeof options?.onSidebarAnchor === "function" ? options.onSidebarAnchor : null;
  const onChatsChange = typeof options?.onChatsChange === "function" ? options.onChatsChange : null;
  const pluginSidebarNodes = new Set();
  let lastOptVars = {};
  let chipScrollRaf = 0;

  const doc = document;
  let langOverride = null;
  const L = (key) => t(key, null, langOverride);

  const state = {
    ready: false,
    accountKey: "u0",
    slice: { pins: {}, archives: {}, titles: {} },
    pinnedHost: null,
    archiveHost: null,
    chipHost: null,
    chipRow: null,
    chipPath: null,
    rowToPath: new WeakMap(),
    rowCache: new Map(),
    hiddenRows: new WeakSet(),
    hiddenByUs: new Map(), // path -> row（我们自己隐藏的行，取消置顶/归档时要还原）
    boundRows: new WeakSet(),
    archOpen: false,
    runningPaths: new Set(),
    unreadPaths: new Set(),
    scroller: null,
    theme: "light",
    timer: null,
    hideTimer: null,
    pendingRescan: false,
    pinnedHtml: "",
    archiveHtml: "",
    zeroStreak: 0,
  };

  function currentAccountKey() {
    const m = /^\/u\/(\d+)/.exec(location.pathname || "");
    return m ? `u${m[1]}` : "u0";
  }

  function normalizeSlice(raw) {
    const base = raw && typeof raw === "object" ? raw : {};
    const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
    return { pins: obj(base.pins), archives: obj(base.archives), titles: obj(base.titles) };
  }

  async function loadStore() {
    const pref = normalizeLangPref(await storageGet(LANG_KEY, "auto"));
    langOverride = pref === "auto" ? detectBrowserLang() : pref;
    state.archOpen = Boolean(await storageGet(ARCHIVE_OPEN_KEY, false));
    const all = await storageGet(STORAGE_KEY, {});
    state.accountKey = currentAccountKey();
    state.slice = normalizeSlice(all?.[state.accountKey]);
    state.ready = true;
  }

  async function persist() {
    const all = (await storageGet(STORAGE_KEY, {})) || {};
    const next = { ...(all && typeof all === "object" ? all : {}) };
    next[state.accountKey] = state.slice;
    await storageSet(STORAGE_KEY, next);
  }

  function detectTheme() {
    const parse = (color) => {
      const m = /rgba?\(([^)]+)\)/.exec(color || "");
      if (!m) return null;
      const parts = m[1].split(",").map((x) => parseFloat(x));
      if (parts.length > 3 && parts[3] === 0) return null;
      if (parts.some((n) => !Number.isFinite(n))) return null;
      return { r: parts[0], g: parts[1], b: parts[2] };
    };
    let col = parse(getComputedStyle(doc.body).backgroundColor);
    if (!col) col = parse(getComputedStyle(doc.documentElement).backgroundColor);
    if (!col) return "light";
    const lum = (0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b) / 255;
    return lum < 0.45 ? "dark" : "light";
  }

  function isOurNode(node) {
    if (!(node instanceof Element)) return false;
    if (node.closest?.(`[data-${NS}]`)) return true;
    return false;
  }

  function findRow(anchor) {
    let el = anchor;
    let best = anchor;
    for (let depth = 0; depth < 7 && el?.parentElement; depth += 1) {
      el = el.parentElement;
      if (isOurNode(el)) break;
      let chatAnchors = 0;
      for (const candidate of el.querySelectorAll("a[href]")) {
        if (safePath(candidate)) chatAnchors += 1;
        if (chatAnchors > 1) break;
      }
      if (chatAnchors !== 1) break;
      const rect = el.getBoundingClientRect();
      if (rect.width > 480 || rect.height > 96 || rect.height < 16) break;
      best = el;
    }
    return best;
  }

  function collectRows() {
    const anchor = doc.querySelector("a[href]");
    const rows = new Map();
    if (!anchor) return rows;
    const all = doc.querySelectorAll('a[href*="/app/"]');
    for (const a of all) {
      if (rows.size >= MAX_ROWS) break;
      const path = safePath(a);
      if (!path) continue;
      const hiddenRow = a.closest("[data-gbp-hidden]");
      // 被本脚本隐藏的置顶/归档行（data-gbp-hidden）和旧版收起行仍要识别，
      // 否则当首批加载的会话全部处于置顶/归档状态时，下一轮 apply() 会因 isVisibleEl(a)===false
      // 误判为“无会话行”，把置顶/归档区块瞬间隐藏（闪现后消失）。
      const inCollapsed = Boolean(a.closest("[data-gbp-collapsed-row]")) || Boolean(a.closest("[data-gbp-collapsed]"));
      if (!hiddenRow && !inCollapsed && !isVisibleEl(a)) continue;
      if (!hiddenRow) {
        const rect = a.getBoundingClientRect();
        // 侧栏在左侧：限制横向位置，避免把正文区链接误判成会话行
        if (rect.left > Math.min(460, innerWidth * 0.55)) continue;
      }
      const row = hiddenRow || findRow(a);
      if (!row || isOurNode(row)) continue;
      if (rows.has(path)) continue;
      const title = (a.textContent || "").replace(/\s+/g, " ").trim();
      rows.set(path, { row, anchor: a, title });
    }
    return rows;
  }

  function findScrollContainer(row) {
    let el = row?.parentElement ?? null;
    for (let depth = 0; depth < 12 && el && el !== doc.body; depth += 1) {
      const cs = getComputedStyle(el);
      const scrollable = /(auto|scroll|overlay)/.test(cs.overflowY);
      if (scrollable && el.scrollHeight > el.clientHeight + 8 && el.clientHeight > 120) return el;
      el = el.parentElement;
    }
    return null;
  }

  function ensureStyle(shadow) {
    if (shadow.querySelector(`style[data-${NS}-style]`)) return;
    const style = doc.createElement("style");
    style.setAttribute(`data-${NS}-style`, "1");
    style.textContent = CSS;
    shadow.append(style);
  }

  // 会话列表上方的分组标题 / 筛选条文案（Gemini 各语言版本）
  const GROUP_LABEL_RE = /^(all|全部|所有|最近|最近的对话|recent|recent chats|chats?|conversations?|对话|聊天历史|すべて|alle|todos)$/i;

  // 置顶块要"贴着列表上沿"，而不是侧栏最顶部：
  // 优先插在列表上方最近的分组标题/筛选条（All / 最近 / Recent…）之前；找不到就插在第一组会话行之前。
  function resolveMount(scroller, row) {
    let labelHost = null;
    // 按 DOM 顺序取第一个位于会话行之前的分组标题，而不是按视口位置取"最靠上"的。
    // 侧栏滚动后，真正的 All 标题会滚出视口（rect.top 为负），旧逻辑把它过滤掉，
    // 结果选中列表中间的某个标题，把置顶/归档块插进了列表内部。
    for (const el of scroller.querySelectorAll("span, div, button, p, h2, h3")) {
      if (el.closest(`[data-${NS}]`)) continue;
      const text = (el.textContent || "").trim();
      if (!text || text.length > 24) continue;
      if (!GROUP_LABEL_RE.test(text)) continue;
      if (el.querySelector('a[href*="/app/"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) continue;
      if (!(el.compareDocumentPosition(row) & 4 /* FOLLOWING */)) continue;
      labelHost = el;
      break;
    }
    let before = null;
    if (labelHost) {
      // 标题可能是个 chip，插到它所在整条（scroller 的直接子级）之前才不会被塞进 chip 行里
      let node = labelHost;
      while (node.parentElement && node.parentElement !== scroller) node = node.parentElement;
      if (node.parentElement === scroller) before = node;
    }
    if (!before) {
      let container = row;
      while (container.parentElement && container.parentElement !== scroller) container = container.parentElement;
      if (container.parentElement === scroller) before = container;
    }
    return before;
  }

  function ensureHostEl(kind, parent) {
    let host = kind === "pinned" ? state.pinnedHost : state.archiveHost;
    if (host?.isConnected && host.parentElement === parent) return host;
    if (!host) {
      host = doc.createElement("div");
      host.setAttribute(`data-${NS}`, kind);
      const shadow = host.attachShadow({ mode: "open" });
      ensureStyle(shadow);
      const wrap = doc.createElement("div");
      wrap.className = "wrap";
      shadow.append(wrap);
      wrap.addEventListener("click", onHostClick);
      wrap.addEventListener("keydown", onHostKeydown);
    }
    if (kind === "pinned") state.pinnedHost = host;
    else if (kind === "archive") state.archiveHost = host;
    return host;
  }

  // 清理同父容器下残留的旧插件侧栏节点（防止扩展热重载或 DOM 重建时出现多个重复的“项目分区”）
  function dedupeSidebarPluginHost(parent, hostEl) {
    if (!parent?.querySelectorAll || !hostEl) return;
    const pid = hostEl.getAttribute?.("data-plugin");
    const slot = hostEl.getAttribute?.("data-plugin-slot");
    if (!pid || !slot) return;
    for (const stale of parent.querySelectorAll(`[data-plugin="${pid}"][data-plugin-slot="${slot}"]`)) {
      if (stale !== hostEl) {
        try {
          stale.remove();
        } catch {}
      }
    }
  }

  let sidebarAnchorProvidedForParent = null;

  // 三个块都贴在同一处（列表上沿之上），顺序固定为 [置顶][已归档][收起开关]。
  // 收起开关不再注入 Gemini 原生的 All/最近 标题，避免挤占原生布局。
  function ensureTopHosts(parent, before) {
    const pinned = ensureHostEl("pinned", parent);
    const archive = ensureHostEl("archive", parent);
    const anchor = before || null;
    const inOrder = pinned.parentElement === parent && pinned.nextElementSibling === archive;
    const beforeAnchor = !anchor || Boolean(pinned.compareDocumentPosition(anchor) & 4 /* FOLLOWING */);
    if (!inOrder || !beforeAnchor) {
      try {
        parent.insertBefore(pinned, anchor);
        parent.insertBefore(archive, anchor);
      } catch {
        /* 宿主页结构可能正在重渲染，下一轮再试 */
      }
    }
    // 同步附加到侧栏插槽的插件 Shadow host（紧贴 archive 之后，不触碰原生 All 列表）
    if (archive.isConnected && pluginSidebarNodes.size > 0) {
      let refNode = archive.nextSibling;
      for (const pNode of pluginSidebarNodes) {
        dedupeSidebarPluginHost(parent, pNode);
        if (pNode.parentElement !== parent) {
          try {
            parent.insertBefore(pNode, refNode);
          } catch {}
        }
        refNode = pNode.nextSibling;
      }
    }
    if (onSidebarAnchor && archive.isConnected && sidebarAnchorProvidedForParent !== archive.parentElement) {
      sidebarAnchorProvidedForParent = archive.parentElement;
      onSidebarAnchor({
        mount(hostEl) {
          pluginSidebarNodes.add(hostEl);
          if (archive.parentElement) {
            dedupeSidebarPluginHost(archive.parentElement, hostEl);
            if (hostEl.parentElement !== archive.parentElement) {
              try {
                archive.parentElement.insertBefore(hostEl, archive.nextSibling);
              } catch {}
            }
          }
        },
        unmount(hostEl) {
          pluginSidebarNodes.delete(hostEl);
          try {
            hostEl.remove();
          } catch {}
        },
      });
    }
    applyOptVarsToHosts();
    return Boolean(state.pinnedHost?.isConnected && state.archiveHost?.isConnected);
  }

  function applyOptVarsToHosts() {
    for (const host of [state.pinnedHost, state.archiveHost, state.chipHost]) {
      if (!host) continue;
      for (const prop of [...host.style]) {
        if (prop.startsWith("--gb-opt-")) host.style.removeProperty(prop);
      }
      for (const [k, v] of Object.entries(lastOptVars)) {
        if (k.startsWith("--gb-opt-")) host.style.setProperty(k, v);
      }
    }
  }

  function resolveScroller(row) {
    if (!row) return null;
    if (state.scroller?.isConnected && state.scroller.contains(row)) return state.scroller;
    const scrollable = findScrollContainer(row);
    if (scrollable) {
      state.scroller = scrollable;
      return scrollable;
    }
    // 列表没到滚动高度时，退到"行容器"的上一层（通常才是含 All 标签/最近标题的列表区）
    const rowsParent = row.parentElement;
    const up = rowsParent?.parentElement;
    const picked = !up || up === doc.body || up === doc.documentElement || up.childElementCount <= 1 ? rowsParent : up;
    state.scroller = picked;
    return picked;
  }

  function rowsContainer(scroller, row) {
    let node = row;
    while (node.parentElement && node.parentElement !== scroller) node = node.parentElement;
    return node.parentElement === scroller ? node : null;
  }

  // Gemini 原生的 All/最近 已经能收起会话，不再自行隐藏任何东西。
  // 只负责清理旧版本残留的隐藏标记和注入节点，让用户恢复原状。
  function cleanupLegacyCollapse() {
    for (const el of doc.querySelectorAll("[data-gbp-collapsed-row]")) {
      el.style.display = el.getAttribute("data-gbp-prev-display") || "";
      el.removeAttribute("data-gbp-collapsed-row");
      el.removeAttribute("data-gbp-prev-display");
    }
    for (const el of doc.querySelectorAll("[data-gbp-collapsed]")) {
      el.style.display = el.getAttribute("data-gbp-prev-display") || "";
      el.removeAttribute("data-gbp-collapsed");
      el.removeAttribute("data-gbp-prev-display");
    }
    for (const btn of doc.querySelectorAll(`[data-${NS}-toggle]`)) btn.remove();
    for (const header of doc.querySelectorAll("[data-gbp-flex]")) {
      header.style.display = header.getAttribute("data-gbp-flex") || "";
      header.style.alignItems = "";
      header.removeAttribute("data-gbp-flex");
    }
  }

  function ensureHosts(row) {
    const scroller = resolveScroller(row) || row.parentElement;
    if (!scroller) return false;
    const cs = getComputedStyle(row);
    let parent = scroller;
    let before = null;
    if (cs.position === "absolute" || cs.position === "fixed") {
      // 虚拟滚动/绝对定位的行：不敢往滚动容器里塞，退回旧策略（整块插在容器外）
      parent = scroller.parentElement;
      before = scroller;
    } else {
      before = resolveMount(scroller, row);
      // 收起目标是"会话行容器"：若锚点在它内部，就把三个区块挂到容器外面，
      // 这样容器被隐藏时它们仍然可见（fork.17 的真机 bug 根源）。
      const container = rowsContainer(scroller, row);
      if (container && container !== scroller && container.contains(before)) before = container;
    }
    if (!parent) return false;
    return ensureTopHosts(parent, before);
  }

  function ensureChipHost() {
    if (state.chipHost?.isConnected) return state.chipHost;
    const host = doc.createElement("div");
    host.setAttribute(`data-${NS}`, "chips");
    host.style.cssText = "position:fixed;z-index:2147483000;pointer-events:auto;display:none;";
    const shadow = host.attachShadow({ mode: "open" });
    ensureStyle(shadow);
    const wrap = doc.createElement("div");
    wrap.className = "wrap";
    wrap.style.cssText = "padding:0;";
    wrap.innerHTML = `<div class="chipwrap">
      <button class="icon-btn" data-act="pin" type="button"></button>
      <button class="icon-btn" data-act="archive" type="button"></button>
    </div>`;
    shadow.append(wrap);
    wrap.addEventListener("click", onChipClick);
    wrap.addEventListener("pointerenter", () => {
      clearTimeout(state.hideTimer);
    });
    wrap.addEventListener("pointerleave", () => scheduleChipHide());
    doc.body.appendChild(host);
    state.chipHost = host;
    return host;
  }

  function scheduleChipHide() {
    clearTimeout(state.hideTimer);
    state.hideTimer = setTimeout(() => hideChips(), 200);
  }

  function hideChips() {
    if (state.chipHost) state.chipHost.style.display = "none";
    state.chipRow = null;
    state.chipPath = null;
  }

  function showChips(row, path) {
    if (!row?.isConnected) return;
    const rect = row.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 16) return;
    const host = ensureChipHost();
    state.chipRow = row;
    state.chipPath = path;
    const wrap = host.shadowRoot.querySelector(".wrap");
    const theme = detectTheme();
    wrap.dataset.theme = theme;
    const pinned = Boolean(state.slice.pins[path]);
    const archived = Boolean(state.slice.archives[path]);
    const pinBtn = wrap.querySelector('[data-act="pin"]');
    const archBtn = wrap.querySelector('[data-act="archive"]');
    pinBtn.classList.toggle("on", pinned);
    pinBtn.innerHTML = ICONS.pin;
    pinBtn.title = pinned ? L("pins.unpin") : L("pins.pinThis");
    archBtn.classList.toggle("on", archived);
    archBtn.innerHTML = archived ? ICONS.unarchive : ICONS.archive;
    archBtn.title = archived ? L("pins.unarchive") : L("pins.archiveThis");
    host.style.display = "block";
    const width = 66;
    const top = Math.max(4, Math.min(innerHeight - 40, rect.top + rect.height / 2 - 15));
    host.style.top = `${Math.round(top)}px`;
    host.style.left = `${Math.round(Math.max(4, rect.right - width - 6))}px`;
  }

  function onChipClick(event) {
    const btn = event.target.closest?.("button[data-act]");
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    const path = state.chipPath;
    if (!path) return;
    if (btn.dataset.act === "pin") togglePin(path);
    else if (btn.dataset.act === "archive") toggleArchive(path);
    showChips(state.chipRow, path);
  }

  function togglePin(path) {
    const now = Date.now();
    if (state.slice.pins[path]) {
      delete state.slice.pins[path];
    } else {
      state.slice.pins[path] = now;
      delete state.slice.archives[path];
      const cached = state.rowCache.get(path);
      if (cached?.title) state.slice.titles[path] = cached.title;
    }
    persist().then(() => apply());
  }

  function toggleArchive(path) {
    if (state.slice.archives[path]) {
      delete state.slice.archives[path];
    } else {
      state.slice.archives[path] = Date.now();
      delete state.slice.pins[path];
      const cached = state.rowCache.get(path);
      if (cached?.title) state.slice.titles[path] = cached.title;
      // 归档会话时保持当前折叠态（默认收起），不再强行展开“已归档”列表
    }
    persist().then(() => apply());
  }

  function openPath(path) {
    const cached = state.rowCache.get(path);
    if (cached?.anchor?.isConnected) {
      cached.anchor.click();
      return;
    }
    const hiddenRow = state.hiddenByUs.get(path);
    const hiddenAnchor = hiddenRow?.querySelector?.("a[href]");
    if (hiddenAnchor) {
      hiddenAnchor.click();
      return;
    }
    for (const a of doc.querySelectorAll('a[href*="/app/"]')) {
      if (safePath(a) === path && isVisibleEl(a)) {
        a.click();
        return;
      }
    }
    location.href = `${location.origin}${path}`;
  }

  function onHostClick(event) {
    const target = event.target.closest?.("[data-act]");
    if (!target) return;
    const act = target.dataset.act;
    if (act === "toggle-archive") {
      state.archOpen = !state.archOpen;
      storageSet(ARCHIVE_OPEN_KEY, state.archOpen);
      apply();
      return;
    }
    const item = target.closest?.("[data-path]");
    const path = item?.dataset.path;
    if (!path) return;
    event.preventDefault();
    if (act === "open") openPath(path);
    else if (act === "unpin" || act === "pin") togglePin(path);
    else if (act === "archive" || act === "unarchive") toggleArchive(path);
  }

  function onHostKeydown(event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const item = event.target.closest?.('[data-act="open"]');
    if (!item) return;
    event.preventDefault();
    openPath(item.dataset.path);
  }

  function hideRow(row, path) {
    if (state.hiddenRows.has(row)) {
      if (path) state.hiddenByUs.set(path, row);
      return false;
    }
    row.dataset.gbpHidden = "1";
    row.dataset.gbpPrevDisplay = row.style.display || "";
    row.style.display = "none";
    state.hiddenRows.add(row);
    if (path) state.hiddenByUs.set(path, row);
    return true;
  }

  function showRow(row) {
    if (!state.hiddenRows.has(row)) return false;
    row.style.display = row.dataset.gbpPrevDisplay || "";
    delete row.dataset.gbpPrevDisplay;
    delete row.dataset.gbpHidden;
    state.hiddenRows.delete(row);
    return true;
  }

  function shortTitle(path) {
    const tail = String(path || "").split("/").pop() || "";
    return tail.slice(0, 8);
  }

  function pruneTitles(rows) {
    const keep = new Set([...Object.keys(state.slice.pins), ...Object.keys(state.slice.archives)]);
    if (rows) for (const path of rows.keys()) keep.add(path);
    else for (const path of state.rowCache.keys()) keep.add(path);
    for (const path of Object.keys(state.slice.titles)) {
      if (!keep.has(path)) delete state.slice.titles[path];
    }
  }

  function taskSpinHtml(path) {
    if (!state.runningPaths.has(path)) return "";
    const title = escapeHtml(L("pins.taskRunning"));
    return `<span class="task-spin" title="${title}" aria-label="${title}"></span>`;
  }

  function unreadDotHtml(path) {
    if (!state.unreadPaths.has(path)) return "";
    const title = escapeHtml(L("pins.taskUnread"));
    return `<span class="unread-dot" title="${title}" aria-label="${title}"></span>`;
  }

  function renderPinnedHtml() {
    const entries = Object.entries(state.slice.pins).sort((a, b) => Number(b[1]) - Number(a[1]));
    if (!entries.length) return "";
    const items = entries
      .map(([path]) => {
        const title = state.slice.titles[path] || shortTitle(path);
        return `<div class="item" data-act="open" data-path="${escapeHtml(path)}" role="link" tabindex="0" title="${escapeHtml(title)}">
          <span class="pinned-mark">${ICONS.pin}</span>
          ${taskSpinHtml(path)}
          <span class="title">${escapeHtml(title)}</span>
          <span class="acts">
            <button class="icon-btn" data-act="unpin" type="button" title="${escapeHtml(L("pins.unpin"))}">${ICONS.x}</button>
            <button class="icon-btn" data-act="archive" type="button" title="${escapeHtml(L("pins.archive"))}">${ICONS.archive}</button>
          </span>
          ${unreadDotHtml(path)}
        </div>`;
      })
      .join("");
    return `<div class="sec pinned-sec">
      <div class="head"><span>${escapeHtml(L("pins.pinned"))}</span><span class="count">${entries.length}</span></div>
      <div class="list">${items}</div>
    </div>`;
  }

  function renderArchiveHtml() {
    const entries = Object.entries(state.slice.archives).sort((a, b) => Number(b[1]) - Number(a[1]));
    const count = entries.length;
    if (!count) return "";
    const items = entries
      .map(([path]) => {
        const title = state.slice.titles[path] || shortTitle(path);
        return `<div class="item" data-act="open" data-path="${escapeHtml(path)}" role="link" tabindex="0" title="${escapeHtml(title)}">
          ${taskSpinHtml(path)}
          <span class="title">${escapeHtml(title)}</span>
          <span class="acts">
            <button class="icon-btn" data-act="pin" type="button" title="${escapeHtml(L("pins.pinThis"))}">${ICONS.pin}</button>
            <button class="icon-btn" data-act="unarchive" type="button" title="${escapeHtml(L("pins.unarchive"))}">${ICONS.unarchive}</button>
          </span>
          ${unreadDotHtml(path)}
        </div>`;
      })
      .join("");
    return `<div class="sec arch-sec">
      <button class="head as-button" data-act="toggle-archive" type="button">
        <span>${escapeHtml(L("pins.archived"))}</span><span class="count">${count}</span><span class="caret">▾</span>
      </button>
      <div class="list arch-list">${items}</div>
    </div>`;
  }

  function syncHost(host, html, kind) {
    if (!host?.shadowRoot) return;
    const wrap = host.shadowRoot.querySelector(".wrap");
    if (!wrap) return;
    const theme = state.theme;
    const open = kind === "archive" && state.archOpen ? "1" : "0";
    if (wrap.dataset.theme !== theme) wrap.dataset.theme = theme;
    if (kind === "archive" && host.dataset.theme !== theme) host.dataset.theme = theme;
    if (kind === "archive" && wrap.dataset.archOpen !== open) wrap.dataset.archOpen = open;
    const cacheKey = kind === "pinned" ? "pinnedHtml" : "archiveHtml";
    if (state[cacheKey] !== html) {
      wrap.innerHTML = html;
      state[cacheKey] = html;
    }
    const display = html ? "block" : "none";
    if (host.style.display !== display) host.style.display = display;
  }

  function apply() {
    if (!state.ready || doc.hidden) {
      state.pendingRescan = true;
      return;
    }
    const account = currentAccountKey();
    if (account !== state.accountKey) {
      state.accountKey = account;
      state.ready = false;
      storageGet(STORAGE_KEY, {}).then((all) => {
        state.slice = normalizeSlice(all?.[account]);
        state.ready = true;
        apply();
      });
      return;
    }

    state.theme = detectTheme();
    const rows = collectRows();
    cleanupLegacyCollapse();
    state.rowCache = new Map();
    state.rowToPath = new WeakMap();
    let dirtyTitles = false;

    for (const [path, info] of rows) {
      state.rowCache.set(path, info);
      state.rowToPath.set(info.row, path);
      if (info.title && state.slice.titles[path] !== info.title) {
        state.slice.titles[path] = info.title;
        dirtyTitles = true;
      }
      const hidden = Boolean(state.slice.pins[path] || state.slice.archives[path]);
      if (hidden) hideRow(info.row, path);
      else showRow(info.row);
      if (!info.row.dataset.gbpBound) {
        info.row.dataset.gbpBound = "1";
        info.row.addEventListener("pointerenter", () => {
          const p = state.rowToPath.get(info.row);
          if (p) showChips(info.row, p);
        });
        info.row.addEventListener("pointerleave", () => scheduleChipHide());
      }
    }

    // 我们自己隐藏、但已不再置顶/归档的行（含被跳过的行），必须还原，否则会永久消失
    for (const [path, row] of [...state.hiddenByUs]) {
      if (!row.isConnected) {
        state.hiddenByUs.delete(path);
        continue;
      }
      if (state.slice.pins[path] || state.slice.archives[path]) continue;
      showRow(row);
      state.hiddenByUs.delete(path);
    }

    if (dirtyTitles) {
      pruneTitles(rows);
      persist();
      if (onChatsChange) {
        try {
          onChatsChange({ ...state.slice.titles });
        } catch {}
      }
    }

    const firstRow = rows.values().next().value;
    if (!firstRow) {
      if (state.pinnedHost) state.pinnedHost.style.display = "none";
      if (state.archiveHost) state.archiveHost.style.display = "none";
      state.zeroStreak = (state.zeroStreak || 0) + 1;
      if (state.zeroStreak === 3) {
        console.info(
          "[Gemini Bridge] 侧栏置顶/归档：未识别到会话行（可能是 Gemini 改版），功能自动待机。诊断：__geminiBridgePinsDebug()",
        );
      }
      return;
    }
    state.zeroStreak = 0;
    if (!ensureHosts(firstRow.row)) return;

    syncHost(state.pinnedHost, renderPinnedHtml(), "pinned");
    syncHost(state.archiveHost, renderArchiveHtml(), "archive");
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(apply, DEBOUNCE_MS);
  }

  function relevantMutation(records) {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : null;
      if (target && isOurNode(target)) continue;
      return true;
    }
    return false;
  }

  const observer = new MutationObserver((records) => {
    if (doc.hidden) {
      state.pendingRescan = true;
      return;
    }
    if (relevantMutation(records)) schedule();
  });

  doc.addEventListener(
    "visibilitychange",
    () => {
      if (!doc.hidden && state.pendingRescan) {
        state.pendingRescan = false;
        schedule();
      }
    },
    { passive: true },
  );

  // 接收主浮岛广播的任务状态：运行中 / 结束后未读
  doc.addEventListener(
    "gemini-bridge-session-tasks",
    (event) => {
      const detail = event.detail || {};
      state.runningPaths = new Set(Array.isArray(detail.running) ? detail.running : []);
      state.unreadPaths = new Set(Array.isArray(detail.unread) ? detail.unread : []);
      schedule();
    },
    { passive: true },
  );

  // 接收插件宿主广播的光学主题变量（仅作用于 Shadow DOM host，不泄漏宿主页）
  doc.addEventListener(
    "gemini-bridge-opt-theme",
    (event) => {
      const vars = event?.detail?.vars;
      lastOptVars = vars && typeof vars === "object" ? { ...vars } : {};
      applyOptVarsToHosts();
    },
    { passive: true },
  );

  // 侧栏滚动 / 窗口尺寸变化时，使用 rAF 节流更新悬浮操作条位置，避免滚动期间布局抖动
  doc.addEventListener(
    "scroll",
    () => {
      if (!state.chipRow || !state.chipPath || chipScrollRaf) return;
      chipScrollRaf = requestAnimationFrame(() => {
        chipScrollRaf = 0;
        if (state.chipRow && state.chipPath) showChips(state.chipRow, state.chipPath);
      });
    },
    { passive: true, capture: true },
  );
  globalThis.addEventListener("resize", () => hideChips(), { passive: true });

  doc.addEventListener(
    "pointerover",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (isOurNode(target)) {
        clearTimeout(state.hideTimer);
        return;
      }
      const row = target.closest("a[href]");
      if (!row) {
        if (state.chipRow) scheduleChipHide();
        return;
      }
      const path = state.rowToPath.get(row) || state.rowToPath.get(findRow(row));
      if (!path) return;
      clearTimeout(state.hideTimer);
    },
    { passive: true },
  );

  observer.observe(doc.documentElement, { childList: true, subtree: true });

  // 诊断用：控制台执行 __geminiBridgePinsDebug() 查看识别到的会话行与置顶/归档状态
  globalThis.__geminiBridgePinsDebug = () => ({
    account: state.accountKey,
    rows: [...state.rowCache.keys()],
    pins: { ...state.slice.pins },
    archives: { ...state.slice.archives },
    titles: { ...state.slice.titles },
    theme: state.theme,
    hosts: {
      pinned: Boolean(state.pinnedHost?.isConnected),
      archive: Boolean(state.archiveHost?.isConnected),
    },
  });

  loadStore().then(() => schedule());
}
