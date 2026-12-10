// Prism Web 原创像素伙伴（纯 SVG + CSS，固定在右下角安全区，不遮挡输入框与浮岛）
//
// 状态：
// - idle: 呼吸 + 周期眨眼
// - active: 检测到工具调用运行时切换活跃脉冲状态
// - dozing: 连续空闲 45 秒后进入打盹状态
// 支持一键关闭，尊重 prefers-reduced-motion。

import { buildThemeVarsCss } from "./themes.js";

const COMPANION_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .pw-pet-wrap {
    position: fixed;
    right: 18px;
    bottom: 18px;
    z-index: 2147482500;
    display: flex;
    align-items: flex-end;
    gap: 6px;
    pointer-events: auto;
    user-select: none;
    font: 11px/1.3 system-ui, -apple-system, sans-serif;
  }
  .pw-pet-stage {
    position: relative;
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--pw-surface);
    border: 1px solid var(--pw-border);
    box-shadow: var(--pw-shadow), var(--pw-highlight);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform var(--pw-dur-fast) var(--pw-spring), border-color var(--pw-dur-fast) ease;
  }
  .pw-pet-stage:hover {
    transform: translateY(-2px) scale(1.04);
    border-color: var(--pw-border-strong);
  }
  .pw-pet-stage[data-state="active"] {
    border-color: var(--pw-accent);
    box-shadow: var(--pw-accent-glow);
  }
  .pw-pet-svg {
    width: 34px;
    height: 34px;
    image-rendering: pixelated;
    transform-origin: center bottom;
  }
  .pw-pet-stage[data-state="idle"] .pw-pet-svg {
    animation: pw-pet-breathe 2.8s ease-in-out infinite;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-svg {
    animation: pw-pet-hop 0.65s var(--pw-spring) infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-svg {
    opacity: 0.82;
    animation: pw-pet-breathe 4.4s ease-in-out infinite;
  }
  .pw-pet-eyes {
    transform-origin: 8px 8px;
    animation: pw-pet-blink 4.8s step-end infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-eyes {
    animation: none;
    transform: scaleY(0.25);
  }
  .pw-pet-spark {
    opacity: 0;
    transition: opacity var(--pw-dur-fast) ease;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-spark {
    opacity: 1;
  }
  .pw-pet-zzz {
    position: absolute;
    top: -10px;
    right: -4px;
    font-size: 10px;
    font-weight: 700;
    color: var(--pw-accent);
    opacity: 0;
    pointer-events: none;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-zzz {
    opacity: 0.85;
  }
  .pw-pet-close {
    position: absolute;
    top: -7px;
    left: -7px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 1px solid var(--pw-border-strong);
    background: var(--pw-sidebar);
    color: var(--pw-ink-sec);
    font-size: 10px;
    line-height: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0;
    transform: scale(0.85);
    transition: opacity var(--pw-dur-fast) ease, transform var(--pw-dur-fast) var(--pw-spring);
  }
  .pw-pet-wrap:hover .pw-pet-close,
  .pw-pet-close:focus-visible {
    opacity: 1;
    transform: scale(1);
  }
  @keyframes pw-pet-breathe {
    0%, 100% { transform: translateY(0) scaleY(1); }
    50% { transform: translateY(-1px) scaleY(1.03); }
  }
  @keyframes pw-pet-hop {
    0%, 100% { transform: translateY(0) scale(1); }
    45% { transform: translateY(-3px) scale(1.05, 0.96); }
  }
  @keyframes pw-pet-blink {
    0%, 92%, 100% { transform: scaleY(1); }
    95% { transform: scaleY(0.15); }
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-pet-stage, .pw-pet-svg, .pw-pet-eyes, .pw-pet-close {
      animation: none !important;
      transition: none !important;
    }
  }
`;

// 16x16 原创像素风曜石棱镜小猫 SVG（纯几何像素块，零外部资源）
const PIXEL_CAT_SVG = `
<svg class="pw-pet-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
  <!-- 耳朵 -->
  <rect x="3" y="2" width="2" height="2" fill="#2A263D"/>
  <rect x="11" y="2" width="2" height="2" fill="#2A263D"/>
  <rect x="4" y="3" width="1" height="1" fill="var(--pw-accent)"/>
  <rect x="11" y="3" width="1" height="1" fill="var(--pw-accent)"/>
  <!-- 头部与身体 -->
  <rect x="3" y="4" width="10" height="6" fill="#232034"/>
  <rect x="4" y="10" width="8" height="4" fill="#1B1829"/>
  <!-- 胸口棱镜高光 -->
  <rect x="7" y="11" width="2" height="2" fill="var(--pw-accent)"/>
  <!-- 尾巴 -->
  <rect x="12" y="11" width="2" height="1" fill="#2A263D"/>
  <rect x="13" y="9" width="1" height="2" fill="var(--pw-accent)"/>
  <!-- 眼睛 -->
  <g class="pw-pet-eyes">
    <rect x="5" y="6" width="2" height="2" fill="var(--pw-accent)"/>
    <rect x="9" y="6" width="2" height="2" fill="var(--pw-accent)"/>
    <rect x="5" y="6" width="1" height="1" fill="#FFFFFF"/>
    <rect x="9" y="6" width="1" height="1" fill="#FFFFFF"/>
  </g>
  <!-- 活跃态头顶星光 -->
  <g class="pw-pet-spark">
    <rect x="7" y="0" width="2" height="1" fill="var(--pw-accent)"/>
    <rect x="7" y="1" width="2" height="1" fill="#FFFFFF"/>
  </g>
</svg>
`;

export function createCompanionController({ ctx, getPreset, getMotion, onDisable }) {
  let slotHandle = null;
  let stageEl = null;
  let styleEl = null;
  let isActive = false;
  let isDozing = false;
  let dozeTimer = null;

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

  function mount() {
    if (slotHandle) {
      syncTheme();
      return;
    }
    slotHandle = ctx.ui.registerSlot("overlay", ({ shadow, container }) => {
      styleEl = document.createElement("style");
      shadow.prepend(styleEl);
      syncTheme();

      const wrap = document.createElement("div");
      wrap.className = "pw-pet-wrap pw-scope";

      const stage = document.createElement("div");
      stage.className = "pw-pet-stage";
      stage.setAttribute("role", "button");
      stage.setAttribute("tabindex", "0");
      stage.setAttribute("title", ctx.i18n.t("prism.companion.hint"));
      stage.innerHTML = `${PIXEL_CAT_SVG}<span class="pw-pet-zzz" aria-hidden="true">zZ</span>`;
      stage.addEventListener("click", () => {
        isDozing = false;
        resetDozeTimer();
        syncStateAttr();
      });

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "pw-pet-close";
      closeBtn.textContent = "×";
      closeBtn.setAttribute("aria-label", ctx.i18n.t("prism.companion.close"));
      closeBtn.setAttribute("title", ctx.i18n.t("prism.companion.close"));
      closeBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        unmount();
        onDisable?.();
      });

      wrap.append(stage, closeBtn);
      container.replaceChildren(wrap);
      stageEl = stage;
      syncStateAttr();
      resetDozeTimer();

      return () => {
        clearTimeout(dozeTimer);
        dozeTimer = null;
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
    setBusy,
    refreshTheme: syncTheme,
    dispose: unmount,
  };
}
