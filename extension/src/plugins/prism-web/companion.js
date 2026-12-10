// Prism Web 原创像素伙伴舞台（锚定在输入框正上方 · 对齐 Obsidian Prism 栖息地视觉）
//
// 特性：
// - 自动跟随宿主广播的输入框位置（host:layout.pillRect），直接栖息在输入框上沿；无输入框时回退右下角安全区
// - 支持沿输入框上沿水平拖拽并持久化相对位置比例（切会话、缩窗口自动记忆）
// - 含昼夜像素栖息地小道具（夜间弯月星点 / 日间微阳云点 + 微光棱镜晶体）
// - 状态：idle（呼吸 + 眨眼 + 轻踱步）/ hop（点击阻尼跳跃 + 触发全页涟漪）/ active（工具调用脉冲 + 虹彩微光）/ dozing（45s 空闲打盹）
// - 舞台旁附低调「棱镜遥测」入口与一键关闭按钮（hover 浮现），尊重 prefers-reduced-motion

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
    gap: 5px;
    padding: 0 6px 2px;
    pointer-events: auto;
    cursor: grab;
  }
  .pw-pet-dock[data-dragging="true"] .pw-pet-stage {
    cursor: grabbing;
  }
  /* 脚下柔和光学接触光晕 */
  .pw-pet-glow {
    position: absolute;
    left: 4px;
    right: 4px;
    bottom: 0;
    height: 6px;
    border-radius: 999px;
    background: radial-gradient(ellipse at center, var(--pw-accent-soft) 0%, transparent 74%);
    pointer-events: none;
    transition: opacity var(--pw-dur-fast) ease, transform var(--pw-dur) var(--pw-spring);
  }
  .pw-pet-stage[data-state="active"] .pw-pet-glow {
    background: radial-gradient(ellipse at center, var(--pw-accent) 0%, transparent 76%);
    opacity: 0.55;
  }
  .pw-pet-actor {
    position: relative;
    width: 38px;
    height: 38px;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    transform-origin: center bottom;
    transition: transform var(--pw-dur-fast) var(--pw-spring);
  }
  .pw-pet-stage:hover .pw-pet-actor {
    transform: translateY(-2px);
  }
  .pw-pet-svg {
    width: 36px;
    height: 36px;
    image-rendering: pixelated;
    transform-origin: center bottom;
    filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));
  }
  .pw-pet-stage[data-state="idle"] .pw-pet-svg {
    animation: pw-pet-breathe 3.2s ease-in-out infinite;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-svg {
    animation: pw-pet-hop 0.62s var(--pw-spring) infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-svg {
    opacity: 0.84;
    animation: pw-pet-breathe 4.8s ease-in-out infinite;
  }
  .pw-pet-stage[data-bounce="true"] .pw-pet-actor {
    animation: pw-pet-click-jump 0.52s var(--pw-spring) 1;
  }
  .pw-pet-eyes {
    transform-origin: 8px 7px;
    animation: pw-pet-blink 4.8s step-end infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-eyes {
    animation: none;
    transform: scaleY(0.22);
  }
  .pw-pet-cape {
    opacity: 0;
    transition: opacity var(--pw-dur-fast) ease;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-cape {
    opacity: 0.92;
  }
  .pw-pet-spark {
    opacity: 0;
    transition: opacity var(--pw-dur-fast) ease;
  }
  .pw-pet-stage[data-state="active"] .pw-pet-spark,
  .pw-pet-stage[data-bounce="true"] .pw-pet-spark {
    opacity: 1;
  }
  /* 昼夜像素栖息地小道具 */
  .pw-habitat-prop {
    width: 18px;
    height: 18px;
    margin-bottom: 2px;
    image-rendering: pixelated;
    opacity: 0.86;
    transition: transform var(--pw-dur) var(--pw-spring), opacity var(--pw-dur-fast) ease;
  }
  .pw-pet-stage:hover .pw-habitat-prop {
    opacity: 1;
    transform: translateY(-1px);
  }
  .pw-pet-zzz {
    position: absolute;
    top: -6px;
    right: -2px;
    font-size: 10px;
    font-weight: 700;
    color: var(--pw-accent);
    opacity: 0;
    pointer-events: none;
    animation: pw-zzz-float 2.4s ease-in-out infinite;
  }
  .pw-pet-stage[data-state="dozing"] .pw-pet-zzz {
    opacity: 0.88;
  }
  /* 悬停浮现的极简操作胶囊（遥测入口 + 关闭） */
  .pw-pet-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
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
    width: 22px;
    height: 22px;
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
  .pw-pet-mini-btn svg { width: 11px; height: 11px; }

  @keyframes pw-pet-breathe {
    0%, 100% { transform: translateY(0) scaleY(1); }
    50% { transform: translateY(-1px) scaleY(1.035); }
  }
  @keyframes pw-pet-hop {
    0%, 100% { transform: translateY(0) scale(1); }
    45% { transform: translateY(-4px) scale(1.05, 0.95); }
  }
  @keyframes pw-pet-click-jump {
    0% { transform: translateY(0) scale(1, 1); }
    28% { transform: translateY(-10px) scale(0.94, 1.08); }
    62% { transform: translateY(1px) scale(1.06, 0.92); }
    100% { transform: translateY(0) scale(1, 1); }
  }
  @keyframes pw-pet-blink {
    0%, 92%, 100% { transform: scaleY(1); }
    95% { transform: scaleY(0.14); }
  }
  @keyframes pw-zzz-float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-pet-dock, .pw-pet-actor, .pw-pet-svg, .pw-pet-eyes, .pw-pet-zzz, .pw-pet-actions, .pw-pet-mini-btn {
      animation: none !important;
      transition: none !important;
    }
  }
`;

// 16x16 原创像素风曜石棱镜小猫 SVG（带工具活跃态虹彩披风与头顶星光）
const PIXEL_CAT_SVG = `
<svg class="pw-pet-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
  <!-- 活跃态光学虹彩小披风 -->
  <g class="pw-pet-cape">
    <rect x="2" y="10" width="2" height="3" fill="#8B7CF6"/>
    <rect x="1" y="11" width="1" height="2" fill="#60A5FA"/>
    <rect x="3" y="12" width="1" height="2" fill="#F472B6"/>
  </g>
  <!-- 耳朵 -->
  <rect x="3" y="2" width="2" height="2" fill="#2A263D"/>
  <rect x="11" y="2" width="2" height="2" fill="#2A263D"/>
  <rect x="4" y="3" width="1" height="1" fill="var(--pw-accent)"/>
  <rect x="11" y="3" width="1" height="1" fill="var(--pw-accent)"/>
  <!-- 头部与身体 -->
  <rect x="3" y="4" width="10" height="6" fill="#232034"/>
  <rect x="4" y="10" width="8" height="4" fill="#1B1829"/>
  <!-- 小爪子（贴在输入框上沿） -->
  <rect x="4" y="14" width="2" height="1" fill="#2F2B45"/>
  <rect x="10" y="14" width="2" height="1" fill="#2F2B45"/>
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
  <!-- 活跃/互动星光 -->
  <g class="pw-pet-spark">
    <rect x="7" y="0" width="2" height="1" fill="var(--pw-accent)"/>
    <rect x="7" y="1" width="2" height="1" fill="#FFFFFF"/>
  </g>
</svg>
`;

// 像素栖息地小道具：暗色（微光水晶 + 弯月） / 亮色（微光水晶 + 微阳）
const PROP_NIGHT_SVG = `
<svg class="pw-habitat-prop" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">
  <rect x="5" y="5" width="2" height="6" fill="var(--pw-accent)"/>
  <rect x="4" y="7" width="1" height="4" fill="var(--pw-accent-soft)"/>
  <rect x="7" y="8" width="1" height="3" fill="var(--pw-accent-soft)"/>
  <rect x="5" y="5" width="1" height="2" fill="#FFFFFF" opacity="0.7"/>
  <rect x="9" y="1" width="2" height="1" fill="#F5C96E"/>
  <rect x="10" y="2" width="1" height="2" fill="#F5C96E"/>
  <rect x="2" y="2" width="1" height="1" fill="var(--pw-accent)"/>
</svg>
`;

const PROP_DAY_SVG = `
<svg class="pw-habitat-prop" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">
  <rect x="5" y="5" width="2" height="6" fill="var(--pw-accent)"/>
  <rect x="4" y="7" width="1" height="4" fill="var(--pw-accent-soft)"/>
  <rect x="7" y="8" width="1" height="3" fill="var(--pw-accent-soft)"/>
  <rect x="8" y="2" width="2" height="2" fill="#F5B942"/>
  <rect x="2" y="3" width="3" height="1" fill="#FFFFFF" opacity="0.8"/>
</svg>
`;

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
  let propHostEl = null;
  let styleEl = null;

  let isActive = false;
  let isDozing = false;
  let dozeTimer = null;
  let bounceTimer = null;
  let layout = null;
  // 伙伴沿输入框上沿的水平相对位置（0.05 ~ 0.92，默认 0.84 靠近右侧，视觉平衡且不挡左上）
  let offsetRatio = 0.84;
  let dragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartRatio = 0.84;

  // 读取历史记忆的拖拽位置
  ctx.storage
    .get("companion", "offsetRatio", 0.84)
    .then((saved) => {
      if (typeof saved === "number" && Number.isFinite(saved)) {
        offsetRatio = Math.min(0.92, Math.max(0.06, saved));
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

  function syncPropByTheme() {
    if (!propHostEl) return;
    const kind = getPreset()?.kind === "light" ? "light" : "dark";
    propHostEl.innerHTML = kind === "light" ? PROP_DAY_SVG : PROP_NIGHT_SVG;
  }

  function syncTheme() {
    if (!styleEl) return;
    styleEl.textContent = `${buildThemeVarsCss(getPreset(), { springMotion: getMotion() })}\n${COMPANION_CSS}`;
    syncPropByTheme();
  }

  function applyDockPosition() {
    if (!dockEl) return;
    const pr = layout?.pillRect;
    if (pr && pr.width > 120 && pr.top > 48) {
      dockEl.removeAttribute("data-fallback");
      const stageW = 74;
      const stageH = 38;
      const minX = pr.left + 12;
      const maxX = Math.max(minX, pr.right - stageW - 14);
      const x = Math.round(minX + (maxX - minX) * offsetRatio);
      const y = Math.round(pr.top - stageH + 2);
      dockEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (typeof layout.baseZ === "number" && layout.baseZ > 0) {
        dockEl.style.zIndex = String(layout.baseZ + 2);
      }
    } else {
      dockEl.setAttribute("data-fallback", "true");
      dockEl.style.transform = "";
    }
  }

  function triggerBounce(ev) {
    if (!stageEl) return;
    isDozing = false;
    resetDozeTimer();
    syncStateAttr();
    stageEl.setAttribute("data-bounce", "true");
    clearTimeout(bounceTimer);
    bounceTimer = setTimeout(() => {
      stageEl?.removeAttribute("data-bounce");
    }, 540);
    if (ev && typeof ev.clientX === "number" && typeof ev.clientY === "number") {
      onPulse?.(ev.clientX, ev.clientY, 0.95);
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
      stage.setAttribute("role", "button");
      stage.setAttribute("tabindex", "0");
      stage.setAttribute("title", ctx.i18n.t("prism.companion.hint"));

      const glow = document.createElement("span");
      glow.className = "pw-pet-glow";
      glow.setAttribute("aria-hidden", "true");

      const propHost = document.createElement("span");
      propHost.style.display = "inline-flex";
      propHost.style.alignItems = "flex-end";

      const actor = document.createElement("div");
      actor.className = "pw-pet-actor";
      actor.innerHTML = `${PIXEL_CAT_SVG}<span class="pw-pet-zzz" aria-hidden="true">zZ</span>`;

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
      stage.append(glow, propHost, actor, actions);
      dock.append(stage);
      container.replaceChildren(dock);

      dockEl = dock;
      stageEl = stage;
      propHostEl = propHost;

      // 水平拖拽沿输入框上沿移动 + 点击互动弹跳
      const onPointerMove = (ev) => {
        if (!dragging || !layout?.pillRect) return;
        const dx = ev.clientX - dragStartX;
        if (Math.abs(dx) > 4) dragMoved = true;
        const span = Math.max(80, layout.pillRect.width - 100);
        offsetRatio = Math.min(0.92, Math.max(0.06, dragStartRatio + dx / span));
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

      stage.addEventListener("click", (ev) => {
        if (dragMoved) {
          dragMoved = false;
          return;
        }
        triggerBounce(ev);
      });
      stage.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          triggerBounce(null);
        }
      });

      syncTheme();
      syncStateAttr();
      applyDockPosition();
      resetDozeTimer();

      return () => {
        clearTimeout(dozeTimer);
        clearTimeout(bounceTimer);
        dozeTimer = null;
        bounceTimer = null;
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        dockEl = null;
        stageEl = null;
        propHostEl = null;
        styleEl = null;
      };
    });
  }

  function unmount() {
    clearTimeout(dozeTimer);
    clearTimeout(bounceTimer);
    dozeTimer = null;
    bounceTimer = null;
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
    dockEl = null;
    stageEl = null;
    propHostEl = null;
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
