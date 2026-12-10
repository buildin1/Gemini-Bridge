// Prism Web 反重力新会话工作台（1:1 复刻反重力首页 UI · Shadow DOM 内嵌面板 + 可逆布局层）
//
// 职责：
// 1. 新会话页（host:layout.isHomeMode === true）主画布中上方默认常驻「反重力遥测面板」：
//    - 顶栏标题「接下来做什么？」 + 概览/配额 Tab + 全部/30天/7天范围切换 + 刷新
//    - 2x3 曜石玻璃 KPI 卡（缺失字段严格显示 "—"）+ 近 6 个月活动热力图 + 真实数据底部说明
//    - 离开新会话页自动平滑隐退；原地刷新零闪烁
// 2. 新会话页可逆布局增强（仅通过单个 <style data-plugin="prism-web-layout"> 注入，关闭开关或卸载插件 100% 还原）：
//    - 输入框（composer）平滑固定到页面底部，与已有会话页位置统一
//    - 隐藏新会话页原生推荐词列表与原生居中欢迎大字
//    - 自动选中 Task 模式并隐藏 Chat 切换按钮

import { buildThemeVarsCss } from "./themes.js";

const LAYOUT_STYLE_ATTR = "data-plugin-layout";
const LAYOUT_STYLE_VAL = "prism-web-home";

const HOME_LAYOUT_CSS = `
  /* 解除可能困住 position: fixed 的祖先 transform/contain 限制（切离新会话自动还原） */
  [data-pw-home-untrap="1"] {
    transform: none !important;
    contain: none !important;
    filter: none !important;
  }
  /* 仅在新会话页生效：输入框平滑固定到底部主内容区正中，与会话页完全一致 */
  [data-pw-home-composer="1"] {
    position: fixed !important;
    bottom: var(--pw-home-composer-bottom, 24px) !important;
    top: auto !important;
    left: calc(var(--pw-home-left, 0px) + (100vw - var(--pw-home-left, 0px)) / 2) !important;
    right: auto !important;
    transform: translateX(-50%) !important;
    width: min(760px, calc(100vw - var(--pw-home-left, 0px) - 48px)) !important;
    max-width: 760px !important;
    margin: 0 !important;
    z-index: 30 !important;
  }
  /* 保留 Task 模式按钮，置于底部输入框正下方居中，避免悬空遮挡遥测面板 */
  [data-pw-home-modes="1"] {
    position: fixed !important;
    bottom: 12px !important;
    top: auto !important;
    left: calc(var(--pw-home-left, 0px) + (100vw - var(--pw-home-left, 0px)) / 2) !important;
    right: auto !important;
    transform: translateX(-50%) !important;
    margin: 0 !important;
    z-index: 31 !important;
  }
  [data-pw-home-hide="1"] {
    display: none !important;
  }
`;

const WORKBENCH_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .pw-home-stage {
    position: fixed;
    top: 64px;
    left: 0;
    right: 0;
    bottom: 172px;
    z-index: 4;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 12px 24px;
    pointer-events: none;
    font: 13px/1.45 "Google Sans", "Inter", "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif;
    color: var(--pw-ink);
    opacity: 0;
    transform: translateY(8px) scale(0.985);
    transition: opacity var(--pw-dur) var(--pw-spring-soft), transform var(--pw-dur) var(--pw-spring), left 240ms var(--pw-spring);
  }
  .pw-home-stage[data-visible="true"] {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  .pw-home-inner {
    width: min(560px, 100%);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
    pointer-events: auto;
  }
  .pw-home-greeting {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--pw-ink);
    padding-left: 2px;
    text-shadow: 0 2px 18px rgba(0, 0, 0, 0.45);
  }
  .pw-home-logo {
    width: 22px;
    height: 22px;
    color: var(--pw-accent);
    flex: none;
    filter: drop-shadow(0 0 10px rgba(96, 165, 250, 0.45));
  }
  .pw-card-shell {
    border-radius: 16px;
    background: var(--pw-surface);
    border: 1px solid var(--pw-border-strong);
    box-shadow: var(--pw-shadow), var(--pw-highlight);
    backdrop-filter: blur(18px) saturate(135%);
    -webkit-backdrop-filter: blur(18px) saturate(135%);
    padding: 14px 16px 15px;
    overflow: hidden;
  }
  .pw-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .pw-tabs, .pw-ranges {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.22);
    border: 1px solid var(--pw-border);
  }
  .pw-tab, .pw-range, .pw-icon-btn {
    appearance: none;
    border: 1px solid transparent;
    background: transparent;
    color: var(--pw-ink-muted);
    border-radius: 7px;
    padding: 4px 10px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    transition: transform var(--pw-dur-fast) var(--pw-spring), background var(--pw-dur-fast) ease, color var(--pw-dur-fast) ease, border-color var(--pw-dur-fast) ease;
  }
  .pw-tab:hover, .pw-range:hover, .pw-icon-btn:hover {
    color: var(--pw-ink);
  }
  .pw-tab[data-active="true"], .pw-range[data-active="true"] {
    background: var(--pw-surface-elev);
    color: var(--pw-ink);
    border-color: var(--pw-border-strong);
    box-shadow: var(--pw-highlight);
  }
  .pw-right-tools {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .pw-icon-btn {
    width: 26px;
    height: 26px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    border-color: var(--pw-border);
    background: var(--pw-surface-elev);
  }
  .pw-icon-btn:hover {
    border-color: var(--pw-border-strong);
    transform: translateY(-1px);
  }
  .pw-icon-btn svg { width: 13px; height: 13px; }
  .pw-kpi-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .pw-kpi-grid[data-cols="2"] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .pw-kpi {
    border-radius: 11px;
    padding: 10px 11px;
    background: var(--pw-surface-elev);
    border: 1px solid var(--pw-border);
    box-shadow: var(--pw-highlight);
    transition: transform var(--pw-dur-fast) var(--pw-spring), border-color var(--pw-dur-fast) ease;
  }
  .pw-kpi:hover {
    transform: translateY(-1.5px);
    border-color: var(--pw-border-strong);
  }
  .pw-kpi-lbl {
    font-size: 10.5px;
    color: var(--pw-ink-muted);
    margin-bottom: 4px;
  }
  .pw-kpi-val {
    font-size: 17px;
    font-weight: 650;
    letter-spacing: -0.02em;
    color: var(--pw-ink);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pw-kpi-val[data-muted="true"] {
    color: var(--pw-ink-muted);
    font-weight: 500;
  }
  .pw-kpi-sub {
    margin-top: 2px;
    font-size: 10px;
    color: var(--pw-ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pw-heat-wrap {
    margin-top: 12px;
    position: relative;
  }
  .pw-heat-grid {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 3px;
  }
  .pw-heat-col {
    display: grid;
    grid-template-rows: repeat(7, 10px);
    gap: 3px;
  }
  .pw-heat-cell {
    width: 100%;
    height: 10px;
    border-radius: 2.5px;
    background: var(--pw-heat-0);
    transition: transform var(--pw-dur-fast) var(--pw-spring);
  }
  .pw-heat-cell[data-lv="1"] { background: rgba(96, 165, 250, 0.30); }
  .pw-heat-cell[data-lv="2"] { background: rgba(96, 165, 250, 0.54); }
  .pw-heat-cell[data-lv="3"] { background: rgba(114, 152, 255, 0.78); }
  .pw-heat-cell[data-lv="4"] { background: #74A8FF; box-shadow: 0 0 6px rgba(96, 165, 250, 0.45); }
  .pw-heat-cell[data-future="true"] { opacity: 0.2; pointer-events: none; }
  .pw-heat-cell:hover { transform: scale(1.24); }
  .pw-tip {
    position: absolute;
    pointer-events: none;
    z-index: 20;
    padding: 5px 8px;
    border-radius: 7px;
    background: var(--pw-sidebar);
    border: 1px solid var(--pw-border-strong);
    box-shadow: var(--pw-shadow);
    color: var(--pw-ink);
    font-size: 10.5px;
    white-space: nowrap;
    opacity: 0;
    transform: translateY(3px);
    transition: opacity 110ms ease, transform 110ms var(--pw-spring-soft);
  }
  .pw-tip[data-show="true"] {
    opacity: 1;
    transform: translateY(0);
  }
  .pw-foot {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: var(--pw-ink-muted);
  }
  .pw-foot-strong {
    color: var(--pw-ink-sec);
  }
  @media (max-height: 680px) {
    .pw-home-stage { top: 52px; bottom: 132px; }
    .pw-home-greeting { font-size: 17px; }
    .pw-card-shell { padding: 11px 13px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-home-stage, .pw-tab, .pw-range, .pw-icon-btn, .pw-kpi, .pw-heat-cell, .pw-tip {
      transition: none !important;
    }
  }
`;

function fmtCompact(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${(v / 1_000).toFixed(1)}k`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(2)}k`;
  return String(Math.round(v));
}

function fmtUsd(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
  if (v === 0) return "$0.00";
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

function fmtPct(v) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const num = Number(v);
  const pct = num <= 1 && num >= 0 ? Math.min(100, Math.max(0, Math.ceil(num * 100 - 1e-9))) : Math.round(num);
  return `${pct}%`;
}

function localDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildHeatmapColumns(dailyList = [], weeks = 22) {
  const byDate = new Map();
  let maxScore = 0;
  for (const row of Array.isArray(dailyList) ? dailyList : []) {
    if (!row?.date) continue;
    const score = Number(row.tokens || 0) > 0 ? Number(row.tokens) : Number(row.calls || 0) * 100;
    if (score > maxScore) maxScore = score;
    byDate.set(row.date, {
      calls: Number(row.calls || 0),
      tokens: Number(row.tokens || 0),
      usd: Number(row.usd || 0),
      score,
    });
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endDow = today.getDay();
  const start = new Date(today);
  start.setDate(today.getDate() - (weeks * 7 - 1) - endDow);

  const cols = [];
  const cursor = new Date(start);
  for (let w = 0; w <= weeks; w++) {
    const col = [];
    for (let d = 0; d < 7; d++) {
      const key = localDateKey(cursor);
      const isFuture = cursor > today;
      const hit = byDate.get(key);
      let lv = 0;
      if (!isFuture && hit && hit.score > 0 && maxScore > 0) {
        const ratio = hit.score / maxScore;
        lv = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1;
      }
      col.push({
        date: key,
        isFuture,
        lv,
        calls: hit?.calls ?? 0,
        tokens: hit?.tokens ?? 0,
        usd: hit?.usd ?? 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    cols.push(col);
  }
  return cols;
}

export function createHomeWorkbenchController({ ctx, getPreset, getMotion, getHostUsage, onOpenFullModal }) {
  let enabled = false;
  let slotHandle = null;
  let layout = { isHomeMode: false, sidebarRight: 0, pillRect: null };
  let activeTab = "overview"; // overview | quota
  let activeDays = 182; // 182 (全部近半年) | 30 | 7
  let data = null;
  let loading = false;
  let lastFetchAt = 0;
  let taskAutoSwitched = false;

  // Shadow DOM 持久节点引用（原地更新，绝不闪烁）
  let styleEl = null;
  let stageEl = null;
  let greetingTextEl = null;
  let tabOverviewBtn = null;
  let tabQuotaBtn = null;
  let rangeBtns = [];
  let kpiGridEl = null;
  let heatWrapEl = null;
  let heatGridEl = null;
  let tipEl = null;
  let footLeftEl = null;
  let footRightEl = null;

  // 页面可逆布局层引用
  let pageLayoutStyleEl = null;
  let markedNodes = new Set();
  let domSyncTimer = null;
  let domObserver = null;

  function ensurePageLayoutStyle() {
    if (typeof document === "undefined" || !document.head) return;
    if (!pageLayoutStyleEl || !pageLayoutStyleEl.isConnected) {
      pageLayoutStyleEl = document.head.querySelector(`style[${LAYOUT_STYLE_ATTR}="${LAYOUT_STYLE_VAL}"]`);
      if (!pageLayoutStyleEl) {
        pageLayoutStyleEl = document.createElement("style");
        pageLayoutStyleEl.setAttribute(LAYOUT_STYLE_ATTR, LAYOUT_STYLE_VAL);
        pageLayoutStyleEl.textContent = HOME_LAYOUT_CSS;
        document.head.appendChild(pageLayoutStyleEl);
      }
    }
    const left = Math.max(0, Math.round(layout.sidebarRight || 0));
    document.documentElement.style.setProperty("--pw-home-left", `${left}px`);
  }

  function stopDomObserver() {
    if (domObserver) {
      try {
        domObserver.disconnect();
      } catch {}
      domObserver = null;
    }
  }

  function ensureDomObserver() {
    if (domObserver || typeof MutationObserver === "undefined" || !document.body) return;
    domObserver = new MutationObserver((mutations) => {
      if (!enabled || !layout.isHomeMode) return;
      for (const m of mutations) {
        if (m.target && m.target.closest?.("[data-plugin]")) continue;
        scheduleDomSync();
        return;
      }
    });
    try {
      domObserver.observe(document.body, { childList: true, subtree: true });
    } catch {
      domObserver = null;
    }
  }

  function clearPageDomMarks() {
    stopDomObserver();
    for (const el of markedNodes) {
      try {
        el.removeAttribute("data-pw-home-composer");
        el.removeAttribute("data-pw-home-modes");
        el.removeAttribute("data-pw-home-untrap");
        el.removeAttribute("data-pw-home-hide");
      } catch {}
    }
    markedNodes.clear();
    if (pageLayoutStyleEl) {
      try {
        pageLayoutStyleEl.remove();
      } catch {}
      pageLayoutStyleEl = null;
    }
    try {
      document.documentElement?.style?.removeProperty("--pw-home-left");
      document.documentElement?.style?.removeProperty("--pw-home-composer-bottom");
    } catch {}
  }

  function markNode(el, attr) {
    if (!el || typeof el.setAttribute !== "function") return;
    if (el.getAttribute(attr) !== "1") {
      el.setAttribute(attr, "1");
    }
    markedNodes.add(el);
  }

  function isVisibleRect(r, minW = 8, minH = 8) {
    return Boolean(r && r.width >= minW && r.height >= minH && r.bottom > 0 && r.right > 0);
  }

  function findVisibleComposerPill(sidebarRight) {
    const candidates = document.querySelectorAll("input-area-v2, .text-input-field");
    for (const el of candidates) {
      if (el.closest?.("bard-sidenav, side-navigation-v2, [data-plugin]")) continue;
      const r = el.getBoundingClientRect?.();
      if (isVisibleRect(r, 200, 36) && r.left >= sidebarRight - 24) {
        return el;
      }
    }
    const editors = document.querySelectorAll('rich-textarea, [contenteditable="true"][role="textbox"], textarea');
    for (const ed of editors) {
      if (ed.closest?.("bard-sidenav, side-navigation-v2, [data-plugin]")) continue;
      const er = ed.getBoundingClientRect?.();
      if (!isVisibleRect(er, 80, 18) || er.left < sidebarRight - 24) continue;
      let cur = ed.parentElement;
      let best = ed;
      let depth = 0;
      while (cur && depth < 8) {
        depth++;
        const tag = (cur.tagName || "").toLowerCase();
        if (tag === "input-container" || tag === "main" || tag === "chat-window" || cur.classList?.contains("input-area-container")) {
          break;
        }
        const cr = cur.getBoundingClientRect?.();
        if (cr && cr.width >= 240 && cr.width <= window.innerWidth * 0.85 && cr.height >= 44 && cr.height <= 260) {
          best = cur;
        }
        cur = cur.parentElement;
      }
      return best;
    }
    return null;
  }

  function findCommonAncestor(a, b, maxDepth = 5) {
    if (!a || !b) return null;
    const set = new Set();
    let cur = a;
    for (let i = 0; cur && i <= maxDepth; i++) {
      set.add(cur);
      cur = cur.parentElement;
    }
    cur = b;
    for (let i = 0; cur && i <= maxDepth; i++) {
      if (set.has(cur)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  // 安全地对新会话页应用反重力布局：输入框贴底 + 隐藏原欢迎大字与推荐词 + 自动切 Task 隐藏 Chat
  function syncHomePageDom() {
    if (typeof document === "undefined") return;
    if (!enabled || !layout.isHomeMode) {
      clearPageDomMarks();
      taskAutoSwitched = false;
      return;
    }
    ensurePageLayoutStyle();
    ensureDomObserver();

    const sidebarRight = Math.max(0, Math.round(layout.sidebarRight || 0));

    // 1. 定位真实可见输入胶囊，并选取安全外层容器贴底固定
    const pillEl = findVisibleComposerPill(sidebarRight);
    let composerHost = null;
    if (pillEl) {
      const outer = pillEl.closest?.("input-container, .input-area-container");
      const outerOk =
        outer &&
        !outer.querySelector?.('h1, [role="heading"]') &&
        outer.tagName?.toLowerCase() !== "main" &&
        outer.tagName?.toLowerCase() !== "chat-window";
      composerHost = outerOk ? outer : pillEl;
      markNode(composerHost, "data-pw-home-composer");

      // 解除中间祖先可能存在的 transform/contain 限制，避免 position: fixed 被锁在居中容器内
      let anc = composerHost.parentElement;
      let steps = 0;
      while (anc && anc !== document.body && anc !== document.documentElement && steps < 10) {
        steps++;
        const tag = (anc.tagName || "").toLowerCase();
        if (tag === "bard-sidenav-container" || tag === "chat-app") break;
        try {
          const cs = getComputedStyle(anc);
          if (
            (cs.transform && cs.transform !== "none") ||
            (cs.contain && (cs.contain.includes("layout") || cs.contain.includes("paint") || cs.contain.includes("strict"))) ||
            (cs.filter && cs.filter !== "none")
          ) {
            markNode(anc, "data-pw-home-untrap");
          }
        } catch {}
        anc = anc.parentElement;
      }
    }

    // 2. 隐藏原生新会话大标题（"Where should we start?" / [role="heading"] 等）
    const headings = document.querySelectorAll('h1, [role="heading"], [class*="greeting"], [class*="zero-state-title"], .hello-text');
    for (const h of headings) {
      if (h.closest?.("bard-sidenav, side-navigation-v2, nav, header, [data-plugin]")) continue;
      if (composerHost && composerHost.contains(h)) continue;
      const txt = (h.textContent || "").trim();
      if (txt.length > 0 && txt.length < 90) {
        const rect = h.getBoundingClientRect?.();
        if (isVisibleRect(rect, 40, 18) && rect.height <= 140 && rect.left >= sidebarRight - 20) {
          markNode(h, "data-pw-home-hide");
          const p = h.parentElement;
          if (
            p &&
            p !== document.body &&
            (!composerHost || !p.contains(composerHost)) &&
            (p.textContent || "").trim() === txt
          ) {
            markNode(p, "data-pw-home-hide");
          }
        }
      }
    }

    // 3. 检测 Chat / Task 模式切换器（兼容 Angular 各自包一层 wrapper 的结构）
    const allBtns = document.querySelectorAll("button, [role='tab'], [role='button']");
    const chatMatches = [];
    const taskMatches = [];
    for (const b of allBtns) {
      if (b.closest?.("bard-sidenav, side-navigation-v2, nav, header, [data-plugin]")) continue;
      if (pillEl && pillEl.contains(b)) continue;
      const txt = (b.textContent || "").trim();
      if (/^(chat|对话)$/i.test(txt)) {
        const r = b.getBoundingClientRect?.();
        if (isVisibleRect(r, 24, 18) && r.left >= sidebarRight - 20) chatMatches.push({ el: b, rect: r });
      } else if (/^(task|任务)$/i.test(txt)) {
        const r = b.getBoundingClientRect?.();
        if (isVisibleRect(r, 24, 18) && r.left >= sidebarRight - 20) taskMatches.push({ el: b, rect: r });
      }
    }

    let chatBtn = null;
    let taskBtn = null;
    let modeBar = null;
    for (const c of chatMatches) {
      for (const t of taskMatches) {
        if (Math.abs(c.rect.top - t.rect.top) <= 36 && Math.abs(c.rect.left - t.rect.left) <= 280) {
          const common = findCommonAncestor(c.el, t.el, 5);
          if (common && (!composerHost || !common.contains(composerHost))) {
            chatBtn = c.el;
            taskBtn = t.el;
            modeBar = common;
            break;
          }
        }
      }
      if (modeBar) break;
    }

    if (chatBtn && taskBtn) {
      const taskSelected =
        taskBtn.getAttribute("aria-selected") === "true" ||
        taskBtn.getAttribute("aria-pressed") === "true" ||
        taskBtn.classList?.contains("selected") ||
        taskBtn.classList?.contains("active");
      if (!taskSelected && !taskAutoSwitched) {
        taskAutoSwitched = true;
        try {
          taskBtn.click();
        } catch {}
      }
      markNode(chatBtn, "data-pw-home-hide");
      if (chatBtn.parentElement && chatBtn.parentElement !== modeBar && chatBtn.parentElement.children.length === 1) {
        markNode(chatBtn.parentElement, "data-pw-home-hide");
      }
      if (modeBar && (!composerHost || !composerHost.contains(modeBar))) {
        markNode(modeBar, "data-pw-home-modes");
        document.documentElement.style.setProperty("--pw-home-composer-bottom", "56px");
      } else {
        document.documentElement.style.setProperty("--pw-home-composer-bottom", "24px");
      }
    } else {
      document.documentElement.style.setProperty("--pw-home-composer-bottom", "24px");
    }

    // 4. 隐藏原生推荐建议列表（已知选择器 + 主区中下部推荐行几何兜底）
    const suggestionSelectors = [
      "zero-state-suggestions",
      "suggested-prompts",
      "prompt-suggestions",
      "[class*='suggestion-chip']",
      "[class*='suggestion-list']",
      "[class*='zero-state'] ul",
      "[data-test-id*='suggestion']",
    ];
    for (const sel of suggestionSelectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (el.closest?.("bard-sidenav, side-navigation-v2, nav, header, [data-plugin]")) continue;
        if (composerHost && (el.contains(composerHost) || composerHost.contains(el))) continue;
        if (modeBar && (el.contains(modeBar) || modeBar.contains(el))) continue;
        markNode(el, "data-pw-home-hide");
      }
    }

    // 几何兜底：捕获 Angular 混淆类名下的推荐词按钮（如 "Predict my next 5 searches" 等）
    const mainW = Math.max(320, window.innerWidth - sidebarRight);
    const mainCenter = sidebarRight + mainW / 2;
    for (const b of allBtns) {
      if (b.getAttribute("data-pw-home-hide") === "1") continue;
      if (b.closest?.("bard-sidenav, side-navigation-v2, nav, header, top-bar-actions, [data-plugin], [data-pw-home-composer], [data-pw-home-modes]")) {
        continue;
      }
      if (composerHost && (composerHost.contains(b) || b.contains(composerHost))) continue;
      if (modeBar && (modeBar.contains(b) || b.contains(modeBar))) continue;
      const txt = (b.textContent || "").trim();
      if (txt.length < 6 || txt.length > 110 || /^(chat|task|对话|任务|get app)$/i.test(txt)) continue;
      const r = b.getBoundingClientRect?.();
      if (!isVisibleRect(r, 110, 24)) continue;
      // 位于主区中下部且大致居中（避开顶部栏与底部输入区）
      if (r.top < 150 || r.bottom > window.innerHeight - 10) continue;
      if (r.height > 76 || r.width > 680) continue;
      const btnCenter = r.left + r.width / 2;
      if (Math.abs(btnCenter - mainCenter) > Math.min(340, mainW * 0.42)) continue;
      markNode(b, "data-pw-home-hide");
    }
  }

  function scheduleDomSync() {
    clearTimeout(domSyncTimer);
    domSyncTimer = setTimeout(() => {
      syncHomePageDom();
    }, 80);
  }

  function syncTheme() {
    if (!styleEl) return;
    styleEl.textContent = `${buildThemeVarsCss(getPreset(), { springMotion: getMotion() })}\n${WORKBENCH_CSS}`;
  }

  function syncVisibilityAndBounds() {
    if (!stageEl) return;
    const left = Math.max(0, Math.round(layout.sidebarRight || 0));
    stageEl.style.left = `${left}px`;
    const show = Boolean(enabled && layout.isHomeMode);
    stageEl.setAttribute("data-visible", String(show));
    stageEl.style.pointerEvents = "none";
    const inner = stageEl.firstElementChild;
    if (inner) inner.style.pointerEvents = show ? "auto" : "none";
  }

  function renderPanelContent() {
    if (!slotHandle || !kpiGridEl) return;
    const t = ctx.i18n.t;
    const hostUsage = getHostUsage?.() || null;
    if (greetingTextEl) greetingTextEl.textContent = t("prism.home.greeting");
    if (tabOverviewBtn) {
      tabOverviewBtn.textContent = t("prism.home.tabOverview");
      tabOverviewBtn.setAttribute("data-active", String(activeTab === "overview"));
    }
    if (tabQuotaBtn) {
      tabQuotaBtn.textContent = t("prism.home.tabQuota");
      tabQuotaBtn.setAttribute("data-active", String(activeTab === "quota"));
    }
    for (const rb of rangeBtns) {
      rb.el.textContent = t(rb.labelKey);
      rb.el.setAttribute("data-active", String(activeDays === rb.days));
    }

    const account = data?.account || {};
    const prevWeek = data?.previous_week || {};
    const prevTokens = (prevWeek.in_tokens || 0) + (prevWeek.out_tokens || 0);
    const fiveH = hostUsage?.fiveHour ?? data?.quota?.fiveH ?? null;
    const weekly = hostUsage?.weekly ?? data?.quota?.weekly ?? null;
    const hasPrev = Boolean(prevWeek && (prevTokens > 0 || (prevWeek.usd || 0) > 0));

    let cards;
    if (activeTab === "overview") {
      kpiGridEl.setAttribute("data-cols", "3");
      cards = [
        {
          label: t("prism.telemetry.sessions"),
          value: data ? fmtCompact(data.sessions) : "—",
          sub: t("prism.telemetry.sessionsSub"),
        },
        {
          label: t("prism.telemetry.messages"),
          value: data ? fmtCompact(data.messages) : "—",
          sub: t("prism.telemetry.messagesSub"),
        },
        {
          label: t("prism.telemetry.totalTokens"),
          value: data ? fmtCompact(data.totalTokens) : "—",
          sub: data ? `In ${fmtCompact(account.in_tokens)} · Out ${fmtCompact(account.out_tokens)}` : "—",
        },
        {
          label: t("prism.telemetry.activeDays"),
          value: data ? `${data.activeDays ?? 0}` : "—",
          sub: t("prism.telemetry.activeDaysSub"),
        },
        {
          label: t("prism.telemetry.cacheHitRate"),
          value: data?.cacheHitRate != null ? fmtPct(data.cacheHitRate) : "—",
          muted: data?.cacheHitRate == null,
          sub: data?.cacheHitRate != null ? t("prism.telemetry.cacheHitSub") : t("prism.telemetry.noBackendField"),
        },
        {
          label: t("prism.telemetry.recentModel"),
          value: data?.recentModel ? String(data.recentModel) : "—",
          muted: !data?.recentModel,
          sub: data?.recentModel ? t("prism.telemetry.recentModelSub") : t("prism.telemetry.noBackendField"),
        },
      ];
    } else {
      kpiGridEl.setAttribute("data-cols", "2");
      cards = [
        {
          label: t("prism.telemetry.quota5h"),
          value: fmtPct(fiveH),
          muted: fiveH == null,
          sub: t("prism.telemetry.quota5hSub"),
        },
        {
          label: t("prism.telemetry.quota7d"),
          value: fmtPct(weekly),
          muted: weekly == null,
          sub: t("prism.telemetry.quota7dSub"),
        },
        {
          label: t("prism.telemetry.accountUsd"),
          value: data ? fmtUsd(account.usd) : "—",
          sub: data ? `${fmtCompact(account.calls || 0)} calls` : "—",
        },
        {
          label: t("prism.telemetry.prevWeek"),
          value: data ? (hasPrev ? `${fmtCompact(prevTokens)} · ${fmtUsd(prevWeek.usd)}` : "$0.00") : "—",
          sub: t("prism.telemetry.prevWeekSub"),
        },
      ];
    }

    const kpiNodes = cards.map((c) => {
      const box = document.createElement("div");
      box.className = "pw-kpi";
      const lbl = document.createElement("div");
      lbl.className = "pw-kpi-lbl";
      lbl.textContent = c.label;
      const val = document.createElement("div");
      val.className = "pw-kpi-val";
      if (c.muted) val.setAttribute("data-muted", "true");
      val.textContent = c.value;
      const sub = document.createElement("div");
      sub.className = "pw-kpi-sub";
      sub.textContent = c.sub;
      box.append(lbl, val, sub);
      return box;
    });
    kpiGridEl.replaceChildren(...kpiNodes);

    // 渲染热力图
    if (heatGridEl && heatWrapEl && tipEl) {
      const cols = buildHeatmapColumns(data?.daily || [], 22);
      const colNodes = cols.map((col) => {
        const colEl = document.createElement("div");
        colEl.className = "pw-heat-col";
        for (const cell of col) {
          const cEl = document.createElement("div");
          cEl.className = "pw-heat-cell";
          cEl.setAttribute("data-lv", String(cell.lv));
          if (cell.isFuture) cEl.setAttribute("data-future", "true");
          cEl.addEventListener("pointerenter", () => {
            tipEl.textContent = `${cell.date} · ${cell.calls} calls · ${fmtCompact(cell.tokens)} tok · ${fmtUsd(cell.usd)}`;
            const wr = heatWrapEl.getBoundingClientRect();
            const cr = cEl.getBoundingClientRect();
            tipEl.style.left = `${Math.max(4, Math.min(wr.width - 210, cr.left - wr.left - 30))}px`;
            tipEl.style.top = `${Math.max(-28, cr.top - wr.top - 30)}px`;
            tipEl.setAttribute("data-show", "true");
          });
          cEl.addEventListener("pointerleave", () => tipEl.removeAttribute("data-show"));
          colEl.append(cEl);
        }
        return colEl;
      });
      heatGridEl.replaceChildren(...colNodes);
    }

    if (footLeftEl) {
      if (loading) {
        footLeftEl.textContent = t("prism.telemetry.loading");
      } else if (data && Number(data.totalTokens) > 0) {
        const books = Math.max(1, Math.round(Number(data.totalTokens) / 145000));
        footLeftEl.innerHTML = `<span class="pw-foot-strong">${t("prism.home.tokenBookHint", { books })}</span>`;
      } else {
        footLeftEl.textContent = t("prism.telemetry.subtitle");
      }
    }
    if (footRightEl) {
      footRightEl.textContent = getPreset().fallbackLabel;
    }
  }

  async function fetchData(force = false) {
    if (!enabled || !slotHandle) return;
    const now = Date.now();
    if (!force && data && now - lastFetchAt < 15000) return;
    loading = true;
    if (footLeftEl) footLeftEl.textContent = ctx.i18n.t("prism.telemetry.loading");
    try {
      const res = await ctx.transport.call("usage.telemetry", { days: activeDays });
      if (res && typeof res === "object") {
        data = res;
        lastFetchAt = Date.now();
      }
    } catch {
      // 后端离线时保持静默降级显示 —
    } finally {
      loading = false;
      renderPanelContent();
    }
  }

  function mount() {
    if (slotHandle) {
      syncTheme();
      syncVisibilityAndBounds();
      scheduleDomSync();
      return;
    }
    slotHandle = ctx.ui.registerSlot("overlay", ({ shadow, container }) => {
      styleEl = document.createElement("style");
      shadow.prepend(styleEl);

      stageEl = document.createElement("div");
      stageEl.className = "pw-home-stage pw-scope";

      const inner = document.createElement("div");
      inner.className = "pw-home-inner";

      // 顶部标题：▲ 接下来做什么？
      const greeting = document.createElement("div");
      greeting.className = "pw-home-greeting";
      greeting.innerHTML = `<svg class="pw-home-logo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 3 21 19 3 19"></polygon><line x1="12" y1="3" x2="12" y2="19"></line></svg>`;
      greetingTextEl = document.createElement("span");
      greeting.append(greetingTextEl);

      // 主卡片外壳
      const shell = document.createElement("section");
      shell.className = "pw-card-shell";

      const toolbar = document.createElement("div");
      toolbar.className = "pw-toolbar";

      const tabs = document.createElement("div");
      tabs.className = "pw-tabs";
      tabOverviewBtn = document.createElement("button");
      tabOverviewBtn.type = "button";
      tabOverviewBtn.className = "pw-tab";
      tabOverviewBtn.addEventListener("click", () => {
        activeTab = "overview";
        renderPanelContent();
      });
      tabQuotaBtn = document.createElement("button");
      tabQuotaBtn.type = "button";
      tabQuotaBtn.className = "pw-tab";
      tabQuotaBtn.addEventListener("click", () => {
        activeTab = "quota";
        renderPanelContent();
      });
      tabs.append(tabOverviewBtn, tabQuotaBtn);

      const rightTools = document.createElement("div");
      rightTools.className = "pw-right-tools";

      const ranges = document.createElement("div");
      ranges.className = "pw-ranges";
      rangeBtns = [
        { days: 182, labelKey: "prism.home.rangeAll" },
        { days: 30, labelKey: "prism.home.range30d" },
        { days: 7, labelKey: "prism.home.range7d" },
      ].map((cfg) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pw-range";
        b.addEventListener("click", () => {
          if (activeDays === cfg.days) return;
          activeDays = cfg.days;
          renderPanelContent();
          fetchData(true);
        });
        ranges.append(b);
        return { ...cfg, el: b };
      });

      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "pw-icon-btn";
      refreshBtn.title = ctx.i18n.t("prism.telemetry.refresh");
      refreshBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>`;
      refreshBtn.addEventListener("click", () => fetchData(true));

      const expandBtn = document.createElement("button");
      expandBtn.type = "button";
      expandBtn.className = "pw-icon-btn";
      expandBtn.title = ctx.i18n.t("prism.island.openTelemetry");
      expandBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;
      expandBtn.addEventListener("click", () => onOpenFullModal?.());

      rightTools.append(ranges, refreshBtn, expandBtn);
      toolbar.append(tabs, rightTools);

      kpiGridEl = document.createElement("div");
      kpiGridEl.className = "pw-kpi-grid";

      heatWrapEl = document.createElement("div");
      heatWrapEl.className = "pw-heat-wrap";
      heatGridEl = document.createElement("div");
      heatGridEl.className = "pw-heat-grid";
      tipEl = document.createElement("div");
      tipEl.className = "pw-tip";
      tipEl.setAttribute("role", "tooltip");
      heatWrapEl.append(heatGridEl, tipEl);

      const foot = document.createElement("div");
      foot.className = "pw-foot";
      footLeftEl = document.createElement("span");
      footRightEl = document.createElement("span");
      foot.append(footLeftEl, footRightEl);

      shell.append(toolbar, kpiGridEl, heatWrapEl, foot);
      inner.append(greeting, shell);
      stageEl.append(inner);
      container.replaceChildren(stageEl);

      syncTheme();
      renderPanelContent();
      syncVisibilityAndBounds();

      return () => {
        clearTimeout(domSyncTimer);
        clearPageDomMarks();
        styleEl = null;
        stageEl = null;
        greetingTextEl = null;
        tabOverviewBtn = null;
        tabQuotaBtn = null;
        rangeBtns = [];
        kpiGridEl = null;
        heatWrapEl = null;
        heatGridEl = null;
        tipEl = null;
        footLeftEl = null;
        footRightEl = null;
      };
    });

    if (layout.isHomeMode) {
      scheduleDomSync();
      fetchData(false);
    }
  }

  function unmount() {
    clearTimeout(domSyncTimer);
    clearPageDomMarks();
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
  }

  return {
    setEnabled(next) {
      enabled = Boolean(next);
      if (enabled) mount();
      else unmount();
    },
    updateLayout(nextLayout) {
      if (!nextLayout || typeof nextLayout !== "object") return;
      const enteredHome = !layout.isHomeMode && Boolean(nextLayout.isHomeMode);
      layout = { ...layout, ...nextLayout };
      if (!enabled) return;
      syncVisibilityAndBounds();
      scheduleDomSync();
      if (enteredHome) {
        fetchData(false);
      }
    },
    refreshTheme() {
      if (!enabled || !slotHandle) return;
      syncTheme();
      renderPanelContent();
    },
    dispose() {
      enabled = false;
      unmount();
    },
  };
}
