// Prism Web 遥测仪表盘面板（Shadow DOM 独立弹窗）
//
// 视觉结构：顶部光学标题栏 + 两列/三列 KPI 卡片网格（10 项真实字段）+ 近 6 个月活动热力图
// 严格遵守：无真实数据的字段（如缓存命中率、最近模型）一律显示 "—"，禁止编造；关闭后不留 DOM 与监听器。
// 性能与体验：外层 backdrop 与 modal 仅在打开时创建一次（入场动画只播一次），数据加载与主题/用量更新全部原地刷新，零闪烁。

import { buildThemeVarsCss } from "./themes.js";

function fmtCompact(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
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

function localDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildHeatmapDays(dailyList = [], weeks = 26) {
  const byDate = new Map();
  let maxScore = 0;
  for (const row of Array.isArray(dailyList) ? dailyList : []) {
    if (!row?.date) continue;
    const score = Number(row.tokens || 0) > 0 ? Number(row.tokens) : Number(row.calls || 0) * 100;
    if (score > maxScore) maxScore = score;
    byDate.set(row.date, {
      date: row.date,
      calls: Number(row.calls || 0),
      tokens: Number(row.tokens || 0),
      usd: Number(row.usd || 0),
      score,
    });
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const totalDays = weeks * 7;
  const endDow = today.getDay();
  const start = new Date(today);
  start.setDate(today.getDate() - (totalDays - 1) - endDow);

  const columns = [];
  const monthLabels = [];
  let lastMonth = -1;
  const cursor = new Date(start);
  for (let w = 0; w <= weeks; w++) {
    const col = [];
    for (let d = 0; d < 7; d++) {
      const key = localDateKey(cursor);
      const isFuture = cursor > today;
      const hit = byDate.get(key);
      let level = 0;
      if (!isFuture && hit && hit.score > 0 && maxScore > 0) {
        const ratio = hit.score / maxScore;
        level = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1;
      }
      if (d === 0 && cursor.getMonth() !== lastMonth && !isFuture) {
        lastMonth = cursor.getMonth();
        monthLabels.push({ week: w, label: `${lastMonth + 1}月` });
      }
      col.push({
        date: key,
        isFuture,
        level,
        calls: hit?.calls ?? 0,
        tokens: hit?.tokens ?? 0,
        usd: hit?.usd ?? 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    columns.push(col);
  }
  return { columns, monthLabels };
}

const PANEL_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .pw-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2147483000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(6, 7, 11, 0.56);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    font: 13px/1.45 "Google Sans", "Inter", "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif;
    color: var(--pw-ink);
    animation: pw-fade-in var(--pw-dur-fast) var(--pw-spring-soft) both;
  }
  @keyframes pw-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @keyframes pw-pop-in {
    from { opacity: 0; transform: translateY(10px) scale(0.975); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .pw-modal {
    width: min(760px, 94vw);
    max-height: 88vh;
    overflow: auto;
    border-radius: 18px;
    background: var(--pw-surface);
    border: 1px solid var(--pw-border-strong);
    box-shadow: var(--pw-shadow), var(--pw-highlight);
    backdrop-filter: blur(20px) saturate(135%);
    -webkit-backdrop-filter: blur(20px) saturate(135%);
    padding: 18px 20px 20px;
    animation: pw-pop-in var(--pw-dur) var(--pw-spring) both;
  }
  .pw-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--pw-border);
  }
  .pw-title-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .pw-badge {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--pw-accent-soft);
    border: 1px solid var(--pw-border-strong);
    color: var(--pw-accent);
    box-shadow: var(--pw-highlight);
    flex: none;
  }
  .pw-title {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--pw-ink);
  }
  .pw-sub {
    font-size: 11.5px;
    color: var(--pw-ink-muted);
    margin-top: 1px;
  }
  .pw-head-acts {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pw-btn {
    appearance: none;
    border: 1px solid var(--pw-border);
    background: var(--pw-surface-elev);
    color: var(--pw-ink-sec);
    border-radius: 10px;
    padding: 6px 10px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    box-shadow: var(--pw-highlight);
    transition: transform var(--pw-dur-fast) var(--pw-spring), opacity var(--pw-dur-fast) ease, border-color var(--pw-dur-fast) ease;
  }
  .pw-btn:hover {
    transform: translateY(-1px);
    border-color: var(--pw-border-strong);
    color: var(--pw-ink);
  }
  .pw-btn:active {
    transform: translateY(0) scale(0.97);
  }
  .pw-btn-icon {
    width: 30px;
    height: 30px;
    padding: 0;
    justify-content: center;
  }
  .pw-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin-top: 16px;
  }
  @media (max-width: 640px) {
    .pw-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .pw-card {
    position: relative;
    border-radius: 13px;
    padding: 12px 13px;
    background: var(--pw-surface-elev);
    border: 1px solid var(--pw-border);
    box-shadow: var(--pw-highlight);
    transition: transform var(--pw-dur-fast) var(--pw-spring), border-color var(--pw-dur-fast) ease;
  }
  .pw-card:hover {
    transform: translateY(-2px);
    border-color: var(--pw-border-strong);
  }
  .pw-card-label {
    font-size: 11px;
    color: var(--pw-ink-muted);
    letter-spacing: 0.01em;
    margin-bottom: 6px;
  }
  .pw-card-val {
    font-size: 19px;
    font-weight: 650;
    letter-spacing: -0.02em;
    color: var(--pw-ink);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pw-card-val[data-muted="true"] {
    color: var(--pw-ink-muted);
    font-weight: 500;
  }
  .pw-card-meta {
    margin-top: 4px;
    font-size: 11px;
    color: var(--pw-ink-sec);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pw-heat-box {
    margin-top: 16px;
    border-radius: 14px;
    padding: 14px 15px;
    background: var(--pw-surface-elev);
    border: 1px solid var(--pw-border);
    box-shadow: var(--pw-highlight);
    position: relative;
  }
  .pw-heat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }
  .pw-heat-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--pw-ink);
  }
  .pw-heat-legend {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: var(--pw-ink-muted);
  }
  .pw-legend-dot {
    width: 10px;
    height: 10px;
    border-radius: 2.5px;
  }
  .pw-heat-scroll {
    overflow-x: auto;
    padding-bottom: 2px;
  }
  .pw-months {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 10px;
    gap: 3px;
    margin-left: 24px;
    margin-bottom: 5px;
    font-size: 10px;
    color: var(--pw-ink-muted);
    height: 13px;
  }
  .pw-month-lbl {
    white-space: nowrap;
    overflow: visible;
  }
  .pw-heat-body {
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .pw-weekdays {
    display: grid;
    grid-template-rows: repeat(7, 10px);
    gap: 3px;
    font-size: 9.5px;
    color: var(--pw-ink-muted);
    line-height: 10px;
    width: 18px;
    flex: none;
  }
  .pw-cols {
    display: flex;
    gap: 3px;
  }
  .pw-col {
    display: grid;
    grid-template-rows: repeat(7, 10px);
    gap: 3px;
  }
  .pw-cell {
    width: 10px;
    height: 10px;
    border-radius: 2.5px;
    background: var(--pw-heat-0);
    transition: transform var(--pw-dur-fast) var(--pw-spring), opacity var(--pw-dur-fast) ease;
  }
  .pw-cell[data-level="1"] { background: var(--pw-heat-1); }
  .pw-cell[data-level="2"] { background: var(--pw-heat-2); }
  .pw-cell[data-level="3"] { background: var(--pw-heat-3); }
  .pw-cell[data-level="4"] { background: var(--pw-heat-4); }
  .pw-cell[data-future="true"] { opacity: 0.22; pointer-events: none; }
  .pw-cell:hover { transform: scale(1.28); }
  .pw-tip {
    position: absolute;
    pointer-events: none;
    z-index: 10;
    padding: 6px 9px;
    border-radius: 8px;
    background: var(--pw-sidebar);
    border: 1px solid var(--pw-border-strong);
    box-shadow: var(--pw-shadow);
    color: var(--pw-ink);
    font-size: 11px;
    white-space: nowrap;
    opacity: 0;
    transform: translateY(4px);
    transition: opacity 120ms ease, transform 120ms var(--pw-spring-soft);
  }
  .pw-tip[data-show="true"] {
    opacity: 1;
    transform: translateY(0);
  }
  .pw-note {
    margin-top: 12px;
    font-size: 11px;
    color: var(--pw-ink-muted);
    display: flex;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-backdrop, .pw-modal, .pw-btn, .pw-card, .pw-cell, .pw-tip {
      animation: none !important;
      transition: none !important;
    }
  }
`;

export function createTelemetryPanelController({ ctx, getPreset, getMotion, getHostUsage }) {
  let slotHandle = null;
  let keydownHandler = null;
  let lastData = null;
  let loading = false;
  let errorMsg = "";

  // 外壳节点引用（打开后持久化，绝不重复销毁重建，杜绝闪烁）
  let styleEl = null;
  let titleEl = null;
  let subEl = null;
  let refreshBtnEl = null;
  let gridEl = null;
  let heatBoxEl = null;
  let heatTitleEl = null;
  let legendEl = null;
  let monthsRowEl = null;
  let colsWrapEl = null;
  let tipEl = null;
  let noteLeftEl = null;
  let noteRightEl = null;

  function syncStyle() {
    if (!styleEl) return;
    const preset = getPreset();
    const springMotion = getMotion();
    styleEl.textContent = `${buildThemeVarsCss(preset, { springMotion })}\n${PANEL_CSS}`;
    if (noteRightEl) noteRightEl.textContent = preset.fallbackLabel;
  }

  function buildCards(data, hostUsage) {
    const account = data?.account || {};
    const prevWeek = data?.previous_week || {};
    const prevTokens = (prevWeek.in_tokens || 0) + (prevWeek.out_tokens || 0);
    const fiveH = hostUsage?.fiveHour ?? data?.quota?.fiveH ?? null;
    const weekly = hostUsage?.weekly ?? data?.quota?.weekly ?? null;
    const hasPrev = Boolean(prevWeek && (prevTokens > 0 || (prevWeek.usd || 0) > 0));
    const t = ctx.i18n.t;

    return [
      {
        label: t("prism.telemetry.sessions"),
        value: data ? fmtCompact(data.sessions) : "—",
        meta: t("prism.telemetry.sessionsSub"),
      },
      {
        label: t("prism.telemetry.messages"),
        value: data ? fmtCompact(data.messages) : "—",
        meta: t("prism.telemetry.messagesSub"),
      },
      {
        label: t("prism.telemetry.totalTokens"),
        value: data ? fmtCompact(data.totalTokens) : "—",
        meta: data ? `In ${fmtCompact(account.in_tokens)} / Out ${fmtCompact(account.out_tokens)}` : "—",
      },
      {
        label: t("prism.telemetry.activeDays"),
        value: data ? `${data.activeDays ?? 0}d` : "—",
        meta: t("prism.telemetry.activeDaysSub"),
      },
      {
        label: t("prism.telemetry.cacheHitRate"),
        value: data?.cacheHitRate != null ? fmtPct(data.cacheHitRate) : "—",
        muted: data?.cacheHitRate == null,
        meta: data?.cacheHitRate != null ? t("prism.telemetry.cacheHitSub") : t("prism.telemetry.noBackendField"),
      },
      {
        label: t("prism.telemetry.recentModel"),
        value: data?.recentModel ? String(data.recentModel) : "—",
        muted: !data?.recentModel,
        meta: data?.recentModel ? t("prism.telemetry.recentModelSub") : t("prism.telemetry.noBackendField"),
      },
      {
        label: t("prism.telemetry.quota5h"),
        value: fmtPct(fiveH),
        muted: fiveH == null,
        meta: t("prism.telemetry.quota5hSub"),
      },
      {
        label: t("prism.telemetry.quota7d"),
        value: fmtPct(weekly),
        muted: weekly == null,
        meta: t("prism.telemetry.quota7dSub"),
      },
      {
        label: t("prism.telemetry.accountUsd"),
        value: data ? fmtUsd(account.usd) : "—",
        meta: data ? `${fmtCompact(account.calls || 0)} calls` : "—",
      },
      {
        label: t("prism.telemetry.prevWeek"),
        value: data ? (hasPrev ? `${fmtCompact(prevTokens)} · ${fmtUsd(prevWeek.usd)}` : "$0.00") : "—",
        meta: t("prism.telemetry.prevWeekSub"),
      },
    ];
  }

  // 原地刷新内容（不触碰 backdrop/modal 外壳，不重播入场动画）
  function updateContent() {
    if (!slotHandle || !gridEl) return;
    const preset = getPreset();
    const hostUsage = getHostUsage?.() || null;
    const t = ctx.i18n.t;

    if (titleEl) titleEl.textContent = t("prism.telemetry.title");
    if (subEl) {
      subEl.textContent = loading
        ? t("prism.telemetry.loading")
        : errorMsg
          ? errorMsg
          : t("prism.telemetry.subtitle");
    }
    if (refreshBtnEl) refreshBtnEl.textContent = t("prism.telemetry.refresh");
    if (heatTitleEl) heatTitleEl.textContent = t("prism.telemetry.heatmapTitle");
    if (legendEl) {
      legendEl.innerHTML = `<span>${t("prism.telemetry.less")}</span>${[0, 1, 2, 3, 4]
        .map((lv) => `<span class="pw-legend-dot" style="background:var(--pw-heat-${lv})"></span>`)
        .join("")}<span>${t("prism.telemetry.more")}</span>`;
    }
    if (noteLeftEl) noteLeftEl.textContent = t("prism.telemetry.footnote");
    if (noteRightEl) noteRightEl.textContent = preset.fallbackLabel;

    // 原地更新 KPI 卡片
    const cards = buildCards(lastData, hostUsage);
    const cardNodes = [];
    for (const c of cards) {
      const card = document.createElement("div");
      card.className = "pw-card";
      const lbl = document.createElement("div");
      lbl.className = "pw-card-label";
      lbl.textContent = c.label;
      const val = document.createElement("div");
      val.className = "pw-card-val";
      if (c.muted) val.setAttribute("data-muted", "true");
      val.textContent = c.value;
      const meta = document.createElement("div");
      meta.className = "pw-card-meta";
      meta.textContent = c.meta;
      card.append(lbl, val, meta);
      cardNodes.push(card);
    }
    gridEl.replaceChildren(...cardNodes);

    // 原地更新近 6 个月活动热力图
    if (monthsRowEl && colsWrapEl && heatBoxEl && tipEl) {
      const { columns, monthLabels } = buildHeatmapDays(lastData?.daily || [], 26);
      const monthByWeek = new Map(monthLabels.map((m) => [m.week, m.label]));
      const monthNodes = [];
      for (let w = 0; w < columns.length; w++) {
        const mSpan = document.createElement("span");
        mSpan.className = "pw-month-lbl";
        mSpan.textContent = monthByWeek.get(w) || "";
        monthNodes.push(mSpan);
      }
      monthsRowEl.replaceChildren(...monthNodes);

      const colNodes = [];
      for (const col of columns) {
        const colEl = document.createElement("div");
        colEl.className = "pw-col";
        for (const cell of col) {
          const cEl = document.createElement("div");
          cEl.className = "pw-cell";
          cEl.setAttribute("data-level", String(cell.level));
          if (cell.isFuture) cEl.setAttribute("data-future", "true");
          cEl.addEventListener("pointerenter", () => {
            tipEl.textContent = `${cell.date} · ${cell.calls} calls · ${fmtCompact(cell.tokens)} tok · ${fmtUsd(cell.usd)}`;
            const boxRect = heatBoxEl.getBoundingClientRect();
            const cellRect = cEl.getBoundingClientRect();
            const left = Math.max(8, Math.min(boxRect.width - 220, cellRect.left - boxRect.left - 30));
            const top = Math.max(6, cellRect.top - boxRect.top - 32);
            tipEl.style.left = `${left}px`;
            tipEl.style.top = `${top}px`;
            tipEl.setAttribute("data-show", "true");
          });
          cEl.addEventListener("pointerleave", () => {
            tipEl.removeAttribute("data-show");
          });
          colEl.append(cEl);
        }
        colNodes.push(colEl);
      }
      colsWrapEl.replaceChildren(...colNodes);
    }
  }

  async function fetchTelemetry() {
    if (!slotHandle) return;
    loading = true;
    errorMsg = "";
    if (subEl) subEl.textContent = ctx.i18n.t("prism.telemetry.loading");
    try {
      const data = await ctx.transport.call("usage.telemetry", { days: 182 });
      lastData = data && typeof data === "object" ? data : null;
    } catch (err) {
      errorMsg = err?.message || "无法读取本机遥测数据";
    } finally {
      loading = false;
      updateContent();
    }
  }

  function clearRefs() {
    styleEl = null;
    titleEl = null;
    subEl = null;
    refreshBtnEl = null;
    gridEl = null;
    heatBoxEl = null;
    heatTitleEl = null;
    legendEl = null;
    monthsRowEl = null;
    colsWrapEl = null;
    tipEl = null;
    noteLeftEl = null;
    noteRightEl = null;
  }

  function close() {
    if (keydownHandler) {
      document.removeEventListener("keydown", keydownHandler, true);
      keydownHandler = null;
    }
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
    clearRefs();
  }

  function open() {
    if (slotHandle) {
      close();
      return;
    }
    const t = ctx.i18n.t;
    slotHandle = ctx.ui.registerSlot("overlay", ({ shadow, container }) => {
      styleEl = document.createElement("style");
      styleEl.setAttribute("data-pw-telemetry", "1");
      shadow.prepend(styleEl);

      const backdrop = document.createElement("div");
      backdrop.className = "pw-backdrop pw-scope";
      backdrop.addEventListener("click", (ev) => {
        if (ev.target === backdrop) close();
      });

      const modal = document.createElement("section");
      modal.className = "pw-modal";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-label", t("prism.telemetry.title"));

      const head = document.createElement("header");
      head.className = "pw-head";
      head.innerHTML = `
        <div class="pw-title-wrap">
          <span class="pw-badge" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="12 2 22 19 2 19"></polygon>
              <line x1="12" y1="2" x2="12" y2="19"></line>
            </svg>
          </span>
          <div>
            <div class="pw-title"></div>
            <div class="pw-sub"></div>
          </div>
        </div>
        <div class="pw-head-acts">
          <button type="button" class="pw-btn" data-act="refresh"></button>
          <button type="button" class="pw-btn pw-btn-icon" data-act="close" aria-label="${t("prism.common.close")}">✕</button>
        </div>
      `;
      titleEl = head.querySelector(".pw-title");
      subEl = head.querySelector(".pw-sub");
      refreshBtnEl = head.querySelector('[data-act="refresh"]');
      refreshBtnEl?.addEventListener("click", () => fetchTelemetry());
      head.querySelector('[data-act="close"]')?.addEventListener("click", () => close());

      gridEl = document.createElement("div");
      gridEl.className = "pw-grid";

      heatBoxEl = document.createElement("div");
      heatBoxEl.className = "pw-heat-box";

      const heatHead = document.createElement("div");
      heatHead.className = "pw-heat-head";
      heatTitleEl = document.createElement("div");
      heatTitleEl.className = "pw-heat-title";
      legendEl = document.createElement("div");
      legendEl.className = "pw-heat-legend";
      heatHead.append(heatTitleEl, legendEl);

      const scroll = document.createElement("div");
      scroll.className = "pw-heat-scroll";
      monthsRowEl = document.createElement("div");
      monthsRowEl.className = "pw-months";

      const heatBody = document.createElement("div");
      heatBody.className = "pw-heat-body";
      const wdCol = document.createElement("div");
      wdCol.className = "pw-weekdays";
      ["", "一", "", "三", "", "五", ""].forEach((txt) => {
        const s = document.createElement("span");
        s.textContent = txt;
        wdCol.append(s);
      });
      colsWrapEl = document.createElement("div");
      colsWrapEl.className = "pw-cols";
      heatBody.append(wdCol, colsWrapEl);
      scroll.append(monthsRowEl, heatBody);

      tipEl = document.createElement("div");
      tipEl.className = "pw-tip";
      tipEl.setAttribute("role", "tooltip");
      heatBoxEl.append(heatHead, scroll, tipEl);

      const note = document.createElement("div");
      note.className = "pw-note";
      noteLeftEl = document.createElement("span");
      noteRightEl = document.createElement("span");
      note.append(noteLeftEl, noteRightEl);

      modal.append(head, gridEl, heatBoxEl, note);
      backdrop.append(modal);
      container.replaceChildren(backdrop);

      syncStyle();

      return () => {
        if (keydownHandler) {
          document.removeEventListener("keydown", keydownHandler, true);
          keydownHandler = null;
        }
        clearRefs();
      };
    });

    keydownHandler = (ev) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown", keydownHandler, true);
    updateContent();
    fetchTelemetry();
  }

  return {
    open,
    close,
    isOpen: () => Boolean(slotHandle),
    refreshTheme: () => {
      if (!slotHandle) return;
      syncStyle();
      updateContent();
    },
    dispose: close,
  };
}
