// Prism Web 输入框正上方「四物种像素伙伴天团」（1:1 对齐反重力 UI 视觉）
//
// 角色编队（原创 16x16 像素 SVG，零外部资源）：
// 1. 蓝白小鲸鱼（Prism Whale）
// 2. 白色像素小生物（Snow Critter）
// 3. 暖橙方块小生物（Amber Critter）
// 4. 紫色曜石小猫（Obsidian Cat）
//
// 交互特性：
// - 自动锚定在输入框（composer）右上沿，支持整组水平拖拽并持久化相对位置比例
// - 点击任意一只触发独立阻尼弹跳 + 向全页字符矩阵发射对应角色主色的实时点击波纹
// - 工具调用运行中全员切入活跃律动态；空闲 45s 后进入打盹 zZ
// - 悬停舞台浮现极简「遥测弹窗」与「关闭」按钮，尊重 prefers-reduced-motion

import { buildThemeVarsCss } from "./themes.js";

const COMPANION_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .pw-pet-dock {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 2147482400;
    pointer-events: none;
    user-select: none;
    font: 11px/1.3 system-ui, -apple-system, sans-serif;
    transition: transform var(--pw-dur) var(--pw-spring), opacity var(--pw-dur-fast) ease;
    will-change: transform;
  }
  .pw-pet-dock[data-dragging="true"] {
    transition: none !important;
  }
  .pw-pet-dock[data-fallback="true"] {
    left: auto;
    top: auto;
    right: 20px;
    bottom: 20px;
    transform: none !important;
  }
  .pw-pet-stage {
    position: relative;
    display: inline-flex;
    align-items: flex-end;
    gap: 4px;
    padding: 0 4px 1px;
    pointer-events: auto;
    cursor: grab;
  }
  .pw-pet-dock[data-dragging="true"] .pw-pet-stage {
    cursor: grabbing;
  }
  .pw-pet-glow {
    position: absolute;
    left: 2px;
    right: 2px;
    bottom: -1px;
    height: 5px;
    border-radius: 999px;
    background: radial-gradient(ellipse at center, rgba(96, 165, 250, 0.28) 0%, transparent 74%);
    pointer-events: none;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-glow {
    background: radial-gradient(ellipse at center, var(--pw-accent) 0%, transparent 76%);
    opacity: 0.65;
  }
  .pw-pet-unit {
    position: relative;
    width: 30px;
    height: 30px;
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
    cursor: pointer;
    transform-origin: center bottom;
    transition: transform var(--pw-dur-fast) var(--pw-spring);
  }
  .pw-pet-unit:hover {
    transform: translateY(-2px);
  }
  .pw-pet-svg {
    width: 28px;
    height: 28px;
    image-rendering: pixelated;
    transform-origin: center bottom;
    filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.45));
  }
  .pw-pet-stage[data-state="idle"] .pw-pet-unit:nth-child(2) .pw-pet-svg {
    animation: pw-pet-breathe 3.1s ease-in-out infinite;
  }
  .pw-pet-stage[data-state="idle"] .pw-pet-unit:nth-child(3) .pw-pet-svg {
    animation: pw-pet-breathe 3.4s ease-in-out 0.35s infinite;
  }
  .pw-pet-stage[data-state="idle"] .pw-pet-unit:nth-child(4) .pw-pet-svg {
    animation: pw-pet-breathe 3.0s ease-in-out 0.7s infinite;
  }
  .pw-pet-stage[data-state="idle"] .pw-pet-unit:nth-child(5) .pw-pet-svg {
    animation: pw-pet-breathe 3.3s ease-in-out 1.05s infinite;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-unit:nth-child(2) .pw-pet-svg {
    animation: pw-pet-hop 0.56s var(--pw-spring) infinite;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-unit:nth-child(3) .pw-pet-svg {
    animation: pw-pet-hop 0.56s var(--pw-spring) 0.12s infinite;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-unit:nth-child(4) .pw-pet-svg {
    animation: pw-pet-hop 0.56s var(--pw-spring) 0.24s infinite;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-unit:nth-child(5) .pw-pet-svg {
    animation: pw-pet-hop 0.56s var(--pw-spring) 0.36s infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-svg {
    opacity: 0.82;
    animation: pw-pet-breathe 4.8s ease-in-out infinite;
  }
  .pw-pet-unit[data-bounce="true"] {
    animation: pw-pet-click-jump 0.50s var(--pw-spring) 1;
  }
  .pw-pet-eyes {
    transform-origin: center;
    animation: pw-pet-blink 5.2s step-end infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-eyes {
    animation: none;
    transform: scaleY(0.2);
  }
  .pw-pet-zzz {
    position: absolute;
    top: -11px;
    right: -1px;
    font-size: 9.5px;
    font-weight: 700;
    color: var(--pw-accent);
    opacity: 0;
    pointer-events: none;
    animation: pw-zzz-float 2.4s ease-in-out infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-zzz {
    opacity: 0.88;
  }
  .pw-pet-actions {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: 2px;
    margin-bottom: 4px;
    opacity: 0;
    transform: translateX(-4px) scale(0.92);
    transition: opacity var(--pw-dur-fast) ease, transform var(--pw-dur-fast) var(--pw-spring);
    pointer-events: none;
  }
  .pw-pet-stage:hover .pw-pet-actions,
  .pw-pet-stage:focus-within .pw-pet-actions {
    opacity: 1;
    transform: translateX(0) scale(1);
    pointer-events: auto;
  }
  .pw-pet-mini-btn {
    appearance: none;
    width: 20px;
    height: 20px;
    padding: 0;
    border-radius: 999px;
    border: 1px solid var(--pw-border-strong);
    background: var(--pw-surface-elev);
    color: var(--pw-ink-sec);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: var(--pw-highlight);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    transition: transform var(--pw-dur-fast) var(--pw-spring), color var(--pw-dur-fast) ease, border-color var(--pw-dur-fast) ease;
  }
  .pw-pet-mini-btn:hover {
    color: var(--pw-accent);
    border-color: var(--pw-accent);
    transform: translateY(-1px) scale(1.06);
  }
  .pw-pet-mini-btn svg { width: 10px; height: 10px; }

  @keyframes pw-pet-breathe {
    0%, 100% { transform: translateY(0) scaleY(1); }
    50% { transform: translateY(-1px) scaleY(1.04); }
  }
  @keyframes pw-pet-hop {
    0%, 100% { transform: translateY(0) scale(1); }
    45% { transform: translateY(-4px) scale(1.06, 0.94); }
  }
  @keyframes pw-pet-click-jump {
    0% { transform: translateY(0) scale(1, 1); }
    30% { transform: translateY(-11px) scale(0.93, 1.09); }
    64% { transform: translateY(1px) scale(1.07, 0.92); }
    100% { transform: translateY(0) scale(1, 1); }
  }
  @keyframes pw-pet-blink {
    0%, 93%, 100% { transform: scaleY(1); }
    96% { transform: scaleY(0.14); }
  }
  @keyframes pw-zzz-float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-pet-dock, .pw-pet-unit, .pw-pet-svg, .pw-pet-eyes, .pw-pet-zzz, .pw-pet-actions, .pw-pet-mini-btn {
      animation: none !important;
      transition: none !important;
    }
  }
`;

// 4 只原创像素伙伴（对应反重力输入框右上沿编队）
const MASCOTS = [
  {
    id: "whale",
    color: [74, 152, 255],
    svg: `<svg class="pw-pet-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="3" y="6" width="9" height="5" fill="#3B82F6"/>
      <rect x="4" y="5" width="7" height="1" fill="#60A5FA"/>
      <rect x="4" y="10" width="8" height="3" fill="#F1F5F9"/>
      <rect x="12" y="7" width="2" height="2" fill="#2563EB"/>
      <rect x="13" y="5" width="2" height="2" fill="#3B82F6"/>
      <rect x="13" y="9" width="2" height="1" fill="#2563EB"/>
      <g class="pw-pet-eyes">
        <rect x="5" y="8" width="1" height="1" fill="#0F172A"/>
        <rect x="8" y="8" width="1" height="1" fill="#0F172A"/>
      </g>
    </svg>`,
  },
  {
    id: "snow",
    color: [220, 234, 255],
    svg: `<svg class="pw-pet-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="4" y="4" width="2" height="2" fill="#E2E8F0"/>
      <rect x="10" y="4" width="2" height="2" fill="#E2E8F0"/>
      <rect x="3" y="6" width="10" height="6" fill="#F8FAFC"/>
      <rect x="2" y="8" width="1" height="2" fill="#CBD5E1"/>
      <rect x="13" y="8" width="1" height="2" fill="#CBD5E1"/>
      <rect x="4" y="12" width="2" height="2" fill="#CBD5E1"/>
      <rect x="10" y="12" width="2" height="2" fill="#CBD5E1"/>
      <g class="pw-pet-eyes">
        <rect x="5" y="8" width="2" height="2" fill="#1E293B"/>
        <rect x="9" y="8" width="2" height="2" fill="#1E293B"/>
      </g>
    </svg>`,
  },
  {
    id: "amber",
    color: [244, 134, 88],
    svg: `<svg class="pw-pet-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="3" y="5" width="10" height="7" fill="#D97757"/>
      <rect x="4" y="4" width="8" height="1" fill="#E58B6C"/>
      <rect x="2" y="8" width="1" height="2" fill="#C26445"/>
      <rect x="13" y="8" width="1" height="2" fill="#C26445"/>
      <rect x="4" y="12" width="2" height="2" fill="#B85B3D"/>
      <rect x="7" y="12" width="2" height="2" fill="#B85B3D"/>
      <rect x="10" y="12" width="2" height="2" fill="#B85B3D"/>
      <g class="pw-pet-eyes">
        <rect x="5" y="7" width="1" height="2" fill="#1C1917"/>
        <rect x="10" y="7" width="1" height="2" fill="#1C1917"/>
      </g>
    </svg>`,
  },
  {
    id: "cat",
    color: [154, 128, 255],
    svg: `<svg class="pw-pet-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="3" y="3" width="2" height="2" fill="#8B7CF6"/>
      <rect x="11" y="3" width="2" height="2" fill="#8B7CF6"/>
      <rect x="3" y="5" width="10" height="7" fill="#7C6CE6"/>
      <rect x="4" y="12" width="2" height="2" fill="#5B4DC2"/>
      <rect x="10" y="12" width="2" height="2" fill="#5B4DC2"/>
      <rect x="13" y="9" width="1" height="2" fill="#A78BFA"/>
      <g class="pw-pet-eyes">
        <rect x="5" y="7" width="2" height="2" fill="#1E1B4B"/>
        <rect x="9" y="7" width="2" height="2" fill="#1E1B4B"/>
        <rect x="5" y="7" width="1" height="1" fill="#FFFFFF"/>
        <rect x="9" y="7" width="1" height="1" fill="#FFFFFF"/>
      </g>
    </svg>`,
  },
];

export function createCompanionController({
  ctx,
  getPreset,
  getMotion,
  onDisable,
  onOpenTelemetry,
  onPulse,
}) {
  let slotHandle = null;
  let dockEl = null;
  let stageEl = null;
  let styleEl = null;

  let isActive = false;
  let isDozing = false;
  let dozeTimer = null;
  let layout = null;
  // 默认紧靠输入框右上沿（对齐反重力图 2/图 3）
  let offsetRatio = 0.92;
  let dragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartRatio = 0.92;

  ctx.storage
    .get("companion", "offsetRatio", 0.92)
    .then((saved) => {
      if (typeof saved === "number" && Number.isFinite(saved)) {
        offsetRatio = Math.min(0.96, Math.max(0.04, saved));
        applyDockPosition();
      }
    })
    .catch(() => {});

  function resetDozeTimer() {
    clearTimeout(dozeTimer);
    isDozing = false;
    if (!isActive && slotHandle) {
      dozeTimer = setTimeout(() => {
        if (!isActive && stageEl) {
          isDozing = true;
          stageEl.setAttribute("data-state", "dozing");
        }
      }, 45000);
    }
  }

  function syncStateAttr() {
    if (!stageEl) return;
    const mode = isActive ? "active" : isDozing ? "dozing" : "idle";
    stageEl.setAttribute("data-state", mode);
  }

  function syncTheme() {
    if (!styleEl) return;
    styleEl.textContent = `${buildThemeVarsCss(getPreset(), { springMotion: getMotion() })}\n${COMPANION_CSS}`;
  }

  function applyDockPosition() {
    if (!dockEl) return;
    const pr = layout?.pillRect;
    if (pr && pr.width > 160 && pr.top > 48) {
      dockEl.removeAttribute("data-fallback");
      const stageW = 148;
      const stageH = 30;
      const minX = pr.left + 10;
      const maxX = Math.max(minX, pr.right - stageW - 10);
      const x = Math.round(minX + (maxX - minX) * offsetRatio);
      const y = Math.round(pr.top - stageH + 3);
      dockEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (typeof layout.baseZ === "number" && layout.baseZ > 0) {
        dockEl.style.zIndex = String(layout.baseZ + 3);
      }
    } else {
      dockEl.setAttribute("data-fallback", "true");
      dockEl.style.transform = "";
    }
  }

  function mount() {
    if (slotHandle) {
      syncTheme();
      applyDockPosition();
      return;
    }
    slotHandle = ctx.ui.registerSlot("overlay", ({ shadow, container }) => {
      styleEl = document.createElement("style");
      shadow.prepend(styleEl);

      const dock = document.createElement("div");
      dock.className = "pw-pet-dock pw-scope";

      const stage = document.createElement("div");
      stage.className = "pw-pet-stage";
      stage.setAttribute("title", ctx.i18n.t("prism.companion.hint"));

      const glow = document.createElement("span");
      glow.className = "pw-pet-glow";
      glow.setAttribute("aria-hidden", "true");
      stage.append(glow);

      for (let i = 0; i < MASCOTS.length; i++) {
        const m = MASCOTS[i];
        const unit = document.createElement("div");
        unit.className = "pw-pet-unit";
        unit.setAttribute("role", "button");
        unit.setAttribute("tabindex", "0");
        unit.innerHTML = m.svg + (i === MASCOTS.length - 1 ? `<span class="pw-pet-zzz" aria-hidden="true">zZ</span>` : "");
        const jump = (ev) => {
          isDozing = false;
          resetDozeTimer();
          syncStateAttr();
          unit.removeAttribute("data-bounce");
          void unit.offsetWidth;
          unit.setAttribute("data-bounce", "true");
          setTimeout(() => unit.removeAttribute("data-bounce"), 520);
          if (ev && typeof ev.clientX === "number" && typeof ev.clientY === "number") {
            onPulse?.(ev.clientX, ev.clientY, 1.15, m.color);
          }
        };
        unit.addEventListener("click", (ev) => {
          if (dragMoved) {
            dragMoved = false;
            return;
          }
          ev.stopPropagation();
          jump(ev);
        });
        unit.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            jump(null);
          }
        });
        stage.append(unit);
      }

      const actions = document.createElement("div");
      actions.className = "pw-pet-actions";

      const dashBtn = document.createElement("button");
      dashBtn.type = "button";
      dashBtn.className = "pw-pet-mini-btn";
      dashBtn.title = ctx.i18n.t("prism.island.openTelemetry");
      dashBtn.setAttribute("aria-label", ctx.i18n.t("prism.island.openTelemetry"));
      dashBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 22 19 2 19"></polygon><line x1="12" y1="2" x2="12" y2="19"></line></svg>`;
      dashBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      dashBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onOpenTelemetry?.();
      });

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "pw-pet-mini-btn";
      closeBtn.textContent = "×";
      closeBtn.setAttribute("aria-label", ctx.i18n.t("prism.companion.close"));
      closeBtn.setAttribute("title", ctx.i18n.t("prism.companion.close"));
      closeBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      closeBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        unmount();
        onDisable?.();
      });

      actions.append(dashBtn, closeBtn);
      stage.append(actions);
      dock.append(stage);
      container.replaceChildren(dock);

      dockEl = dock;
      stageEl = stage;

      const onPointerMove = (ev) => {
        if (!dragging || !layout?.pillRect) return;
        const dx = ev.clientX - dragStartX;
        if (Math.abs(dx) > 4) dragMoved = true;
        const span = Math.max(80, layout.pillRect.width - 160);
        offsetRatio = Math.min(0.96, Math.max(0.04, dragStartRatio + dx / span));
        applyDockPosition();
      };
      const onPointerUp = () => {
        if (!dragging) return;
        dragging = false;
        dockEl?.removeAttribute("data-dragging");
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        if (dragMoved) {
          ctx.storage.set("companion", "offsetRatio", Number(offsetRatio.toFixed(3))).catch(() => {});
        }
      };

      stage.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 || !layout?.pillRect) return;
        dragging = true;
        dragMoved = false;
        dragStartX = ev.clientX;
        dragStartRatio = offsetRatio;
        dockEl?.setAttribute("data-dragging", "true");
        window.addEventListener("pointermove", onPointerMove, { passive: true });
        window.addEventListener("pointerup", onPointerUp, { passive: true });
      });

      syncTheme();
      syncStateAttr();
      applyDockPosition();
      resetDozeTimer();

      return () => {
        clearTimeout(dozeTimer);
        dozeTimer = null;
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        dockEl = null;
        stageEl = null;
        styleEl = null;
      };
    });
  }

  function unmount() {
    clearTimeout(dozeTimer);
    dozeTimer = null;
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
    dockEl = null;
    stageEl = null;
    styleEl = null;
  }

  function setBusy(busy) {
    const next = Boolean(busy);
    if (next === isActive) return;
    isActive = next;
    if (next) {
      clearTimeout(dozeTimer);
      isDozing = false;
    } else {
      resetDozeTimer();
    }
    syncStateAttr();
  }

  return {
    setEnabled(enabled) {
      if (enabled) mount();
      else unmount();
    },
    updateLayout(nextLayout) {
      layout = nextLayout || null;
      applyDockPosition();
    },
    setBusy,
    refreshTheme: syncTheme,
    dispose: unmount,
  };
}
