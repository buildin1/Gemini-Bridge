// Prism Web 全页反重力光学动态画布 + Smoked Obsidian 表面分层（原创高性能 Canvas 2D · Shadow DOM 隔离）
//
// 视觉与层级 1:1 对齐 Obsidian Prism / 反重力 UI：
// 1. 真底层渲染（:host z-index: -1，绝不叠加在文字/输入框/侧栏之上，无 screen 蒙雾）：
//    - 通过单个可逆 <style data-plugin-layout="prism-web-surface"> 将 Gemini 外层画布壳体设为透明，
//      同时锁定左侧栏为纯色深空黑曜（#09090B 等）、输入框/气泡/代码块为高对比 Smoked Obsidian 切面玻璃；
//      关闭开关或卸载插件后 100% 还原原生样式。
// 2. 致密等宽 ASCII 字符矩阵场（0-9 A-Z a-z）：
//    - 上半部阅读区克制低对比度，确保正文文字 100% 锐利清晰；
//    - 底部宽幅深海蓝 / 冷紫地平线柔光（Horizon Glow）从输入框背后向上柔和晕染。
// 3. 实时交互动画：
//    - 鼠标移动：局部柔和探照光圈 + 轻微字符跳变
//    - 实时点击（capture 阶段全局捕获）：立刻爆发阻尼扩散光学波纹 + 波前字符切变
//    - 切会话 / 切状态：触发地平线呼吸脉冲
// 4. 极致性能架构：
//    - 离屏静态矩阵预渲染（baseCanvas），每帧 0 全屏字符遍历
//    - DPR 上限 1.5；document.hidden 自动停帧；会话页静默期真 0fps 休眠；尊重 prefers-reduced-motion

const CHAR_POOL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CELL_W = 13;
const CELL_H = 19;
const MAX_RIPPLES = 10;

const SURFACE_STYLE_ATTR = "data-plugin-layout";
const SURFACE_STYLE_VAL = "prism-web-surface";

const THEME_OPTICS = Object.freeze({
  obsidian: Object.freeze({
    kind: "dark",
    canvasBg: "#0E0E11",
    sidebarBg: "#09090B",
    sidebarBorder: "rgba(255, 255, 255, 0.065)",
    composerBg: "rgba(16, 16, 21, 0.94)",
    composerBorder: "rgba(255, 255, 255, 0.105)",
    composerHighlight: "inset 0 1px 0 rgba(255, 255, 255, 0.085), 0 18px 42px -12px rgba(0, 0, 0, 0.72)",
    cardBg: "rgba(20, 20, 27, 0.92)",
    cardBorder: "rgba(255, 255, 255, 0.075)",
    menuBg: "rgba(18, 18, 25, 0.96)",
    horizonCore: [52, 120, 238],
    horizonMid: [112, 92, 236],
    baseGlyph: [152, 170, 206],
    activeGlyph: [192, 224, 255],
    ringColor: [108, 174, 255],
    baseAlphaHome: 0.145,
    baseAlphaChat: 0.065,
    horizonAlphaHome: 0.30,
    horizonAlphaChat: 0.18,
  }),
  warm: Object.freeze({
    kind: "dark",
    canvasBg: "#141413",
    sidebarBg: "#10100F",
    sidebarBorder: "rgba(255, 248, 236, 0.065)",
    composerBg: "rgba(22, 21, 19, 0.94)",
    composerBorder: "rgba(255, 248, 236, 0.10)",
    composerHighlight: "inset 0 1px 0 rgba(255, 248, 236, 0.08), 0 18px 40px -12px rgba(0, 0, 0, 0.68)",
    cardBg: "rgba(27, 25, 23, 0.92)",
    cardBorder: "rgba(255, 248, 236, 0.075)",
    menuBg: "rgba(24, 22, 20, 0.96)",
    horizonCore: [204, 146, 88],
    horizonMid: [178, 118, 92],
    baseGlyph: [196, 176, 152],
    activeGlyph: [252, 228, 196],
    ringColor: [224, 176, 128],
    baseAlphaHome: 0.135,
    baseAlphaChat: 0.06,
    horizonAlphaHome: 0.26,
    horizonAlphaChat: 0.15,
  }),
  crystal: Object.freeze({
    kind: "light",
    canvasBg: "#F4F7FB",
    sidebarBg: "#E8EEF6",
    sidebarBorder: "rgba(26, 42, 74, 0.09)",
    composerBg: "rgba(255, 255, 255, 0.95)",
    composerBorder: "rgba(26, 42, 74, 0.12)",
    composerHighlight: "inset 0 1px 0 rgba(255, 255, 255, 0.96), 0 14px 34px -12px rgba(18, 32, 64, 0.14)",
    cardBg: "rgba(255, 255, 255, 0.93)",
    cardBorder: "rgba(26, 42, 74, 0.09)",
    menuBg: "rgba(255, 255, 255, 0.97)",
    horizonCore: [76, 112, 236],
    horizonMid: [122, 148, 242],
    baseGlyph: [88, 108, 156],
    activeGlyph: [52, 82, 206],
    ringColor: [76, 112, 236],
    baseAlphaHome: 0.11,
    baseAlphaChat: 0.055,
    horizonAlphaHome: 0.16,
    horizonAlphaChat: 0.095,
  }),
  alabaster: Object.freeze({
    kind: "light",
    canvasBg: "#F6F4EE",
    sidebarBg: "#EBE6DC",
    sidebarBorder: "rgba(56, 46, 34, 0.09)",
    composerBg: "rgba(255, 254, 250, 0.95)",
    composerBorder: "rgba(56, 46, 34, 0.12)",
    composerHighlight: "inset 0 1px 0 rgba(255, 254, 250, 0.96), 0 14px 32px -12px rgba(48, 38, 24, 0.13)",
    cardBg: "rgba(255, 254, 250, 0.93)",
    cardBorder: "rgba(56, 46, 34, 0.09)",
    menuBg: "rgba(255, 254, 250, 0.97)",
    horizonCore: [124, 100, 184],
    horizonMid: [164, 130, 102],
    baseGlyph: [116, 100, 138],
    activeGlyph: [98, 72, 168],
    ringColor: [124, 100, 184],
    baseAlphaHome: 0.105,
    baseAlphaChat: 0.05,
    horizonAlphaHome: 0.14,
    horizonAlphaChat: 0.085,
  }),
});

const STAGE_CSS = `
  :host {
    all: initial;
    position: fixed;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    overflow: hidden;
  }
  .pw-ambient-wrap {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    pointer-events: none;
    overflow: hidden;
    contain: strict;
    transition: left 240ms cubic-bezier(0.22, 1.18, 0.36, 1);
  }
  .pw-ambient-canvas {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-ambient-wrap { transition: none !important; }
  }
`;

function buildSurfaceCss(opt) {
  return `
    /* Prism Web Smoked Obsidian 光学底板（关闭开关或卸载插件自动移除） */
    html {
      background-color: ${opt.canvasBg} !important;
    }
    body,
    chat-app,
    bard-sidenav-container,
    mat-sidenav-container,
    .mat-drawer-container,
    .mat-drawer-content,
    bard-sidenav-content,
    chat-window,
    chat-window-content,
    main,
    chat-window-content infinite-scroller,
    infinite-scroller.chat-history,
    infinite-scroller[data-test-id="chat-history-container"],
    .chat-history,
    .conversation-container,
    zero-state-v2,
    bard-zero-state,
    .zero-state-container,
    .bottom-container,
    .input-area-container,
    input-container,
    hallucination-disclaimer,
    bard-header,
    header,
    top-bar-actions {
      background: transparent !important;
      background-color: transparent !important;
    }
    /* @ 提及 / 技能选择弹层与 Material 浮层菜单：锁定高对比曜石实体底板，防止被外层透明壳体波及变纯透明 */
    .cdk-overlay-pane .mat-mdc-menu-panel,
    .cdk-overlay-pane .mat-mdc-autocomplete-panel,
    .cdk-overlay-pane .mat-mdc-select-panel,
    .cdk-overlay-pane .mat-mdc-dialog-surface,
    .cdk-overlay-pane [role="listbox"],
    .cdk-overlay-pane [role="menu"],
    .cdk-overlay-pane infinite-scroller,
    at-mentions-menu,
    .at-mentions-menu {
      background-color: ${opt.menuBg} !important;
      backdrop-filter: blur(20px) saturate(135%) !important;
      -webkit-backdrop-filter: blur(20px) saturate(135%) !important;
      border-color: ${opt.cardBorder} !important;
    }
    /* 对话页输入框抬高平滑过渡 + 新消息流丝滑入场 */
    [data-gb-padded="1"] {
      transition: padding-bottom 220ms cubic-bezier(0.22, 1, 0.36, 1) !important;
    }
    @keyframes pwTurnEnter {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }
    user-query,
    model-response {
      animation: pwTurnEnter 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @media (prefers-reduced-motion: reduce) {
      [data-gb-padded="1"] { transition: none !important; }
      user-query, model-response { animation: none !important; }
    }
    /* 左侧边栏：纯色深空底板 + 1px 锐利分割线，杜绝字符矩阵渗入侧栏 */
    bard-sidenav,
    side-navigation-v2,
    mat-sidenav,
    .mat-drawer {
      background-color: ${opt.sidebarBg} !important;
      border-right: 1px solid ${opt.sidebarBorder} !important;
    }
    /* 输入胶囊：仅作用在内层圆角 .text-input-field，避免外层 input-area-v2 出现双重直角外框 */
    .text-input-field {
      background: ${opt.composerBg} !important;
      backdrop-filter: blur(20px) saturate(130%) !important;
      -webkit-backdrop-filter: blur(20px) saturate(130%) !important;
      border: 1px solid ${opt.composerBorder} !important;
      box-shadow: ${opt.composerHighlight} !important;
    }
    /* 用户气泡与代码块：高对比度曜石卡片底面 */
    .user-query-bubble-with-background,
    code-block,
    .code-block,
    pre {
      background-color: ${opt.cardBg} !important;
      border-color: ${opt.cardBorder} !important;
    }
  `;
}

function prefersReducedMotion() {
  try {
    return Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function hashInt(n) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

export function createAmbientStageController({ ctx, getPreset, getMotion }) {
  let slotHandle = null;
  let wrapEl = null;
  let canvasEl = null;
  let g = null;
  let surfaceStyleEl = null;
  let brandTextEl = null;
  let brandTextOrig = "";
  let brandOrigIconEl = null;
  let brandOrigIconDisplay = "";
  let brandAgIconEl = null;
  let brandRetryTimer = null;

  let baseCanvas = null;
  let baseCols = 0;
  let baseRows = 0;
  let baseThemeId = "";

  let surfaceEnabled = false;
  let enabled = false;
  let busy = false;
  let layout = {
    isHomeMode: true,
    chatPath: "",
    pillRect: null,
    sidebarRight: 0,
    vw: typeof window !== "undefined" ? window.innerWidth : 1280,
    vh: typeof window !== "undefined" ? window.innerHeight : 800,
    baseZ: 2,
  };

  let rafId = 0;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let lastFrameAt = 0;
  let startTime = 0;
  let lastAmbientPulseAt = 0;
  let homeBlend = 1;
  let busyBlend = 0;

  const pointer = { x: -9999, y: -9999, active: false, lastAt: 0 };
  const ripples = [];

  let onMove = null;
  let onDown = null;
  let onResize = null;
  let onVis = null;
  let reducedMql = null;
  let onReducedChange = null;

  function getOptics() {
    const preset = getPreset();
    return THEME_OPTICS[preset?.id] || THEME_OPTICS.obsidian;
  }

  function syncSurfaceStyle() {
    if (typeof document === "undefined" || !document.head) return;
    if (!surfaceEnabled) {
      if (surfaceStyleEl) {
        try {
          surfaceStyleEl.remove();
        } catch {}
        surfaceStyleEl = null;
      }
      const stray = document.head.querySelector(`style[${SURFACE_STYLE_ATTR}="${SURFACE_STYLE_VAL}"]`);
      if (stray) {
        try {
          stray.remove();
        } catch {}
      }
      return;
    }
    if (!surfaceStyleEl || !surfaceStyleEl.isConnected) {
      surfaceStyleEl = document.head.querySelector(`style[${SURFACE_STYLE_ATTR}="${SURFACE_STYLE_VAL}"]`);
      if (!surfaceStyleEl) {
        surfaceStyleEl = document.createElement("style");
        surfaceStyleEl.setAttribute(SURFACE_STYLE_ATTR, SURFACE_STYLE_VAL);
        document.head.appendChild(surfaceStyleEl);
      }
    }
    surfaceStyleEl.textContent = buildSurfaceCss(getOptics());
  }

  function isAnimated() {
    return enabled && getMotion() && !prefersReducedMotion();
  }

  function addRipple(clientX, clientY, strength = 1.0, maxRadius = 400, customColor = null) {
    if (!enabled || !wrapEl) return;
    const x = clientX - (layout.sidebarRight || 0);
    const y = clientY;
    if (x < -160 || x > width + 160 || y < -160 || y > height + 160) return;
    ripples.push({
      x,
      y,
      bornAt: performance.now(),
      strength,
      maxRadius,
      speed: 350 + strength * 110,
      color: customColor,
    });
    if (ripples.length > MAX_RIPPLES) {
      ripples.splice(0, ripples.length - MAX_RIPPLES);
    }
    ensureLoopRunning();
  }

  function triggerHorizonPulse(strength = 0.78) {
    const sidebar = layout.sidebarRight || 0;
    const cx = layout.pillRect
      ? layout.pillRect.left + layout.pillRect.width / 2
      : sidebar + Math.max(200, (layout.vw - sidebar) / 2);
    const cy = layout.pillRect
      ? layout.pillRect.top + layout.pillRect.height / 2
      : layout.vh * 0.90;
    addRipple(cx, cy, strength, Math.max(420, Math.min(width, height) * 0.68));
  }

  // 构建离屏致密 ASCII 矩阵基底层：上轻下沉，阅读区克制低噪声，底部地平线处层次饱满
  function rebuildBaseMatrix() {
    if (width <= 0 || height <= 0) return;
    const opt = getOptics();
    const themeId = getPreset()?.id || "obsidian";
    baseThemeId = themeId;
    baseCols = Math.ceil(width / CELL_W) + 1;
    baseRows = Math.ceil(height / CELL_H) + 1;

    if (!baseCanvas) {
      baseCanvas = document.createElement("canvas");
    }
    baseCanvas.width = Math.round(width * dpr);
    baseCanvas.height = Math.round(height * dpr);
    const bg = typeof baseCanvas.getContext === "function" ? baseCanvas.getContext("2d") : null;
    if (!bg) return;

    bg.setTransform(dpr, 0, 0, dpr, 0, 0);
    bg.clearRect(0, 0, width, height);
    bg.font = '500 10.5px ui-monospace, "Cascadia Mono", "JetBrains Mono", "SFMono-Regular", Consolas, monospace';
    bg.textAlign = "center";
    bg.textBaseline = "middle";

    const cx = width * 0.5;
    const poolLen = CHAR_POOL.length;

    for (let r = 0; r < baseRows; r++) {
      const y = r * CELL_H + CELL_H * 0.5;
      const yn = y / Math.max(1, height);
      // 垂直阅读衰减：顶部 0.34 -> 中部 0.58 -> 底部地平线 1.0，正文区清爽通透
      const verticalWeight = 0.34 + Math.pow(yn, 1.55) * 0.66;
      for (let c = 0; c < baseCols; c++) {
        const x = c * CELL_W + CELL_W * 0.5;
        const dx = (x - cx) / (width * 0.62);
        const horizWeight = Math.max(0.28, 1 - dx * dx * 0.42);
        const h = hashInt(r * 7919 + c * 104729);
        const grain = 0.66 + ((h & 255) / 255) * 0.44;
        const ch = CHAR_POOL[h % poolLen];
        bg.fillStyle = rgba(opt.baseGlyph, verticalWeight * horizWeight * grain);
        bg.fillText(ch, x, y);
      }
    }
  }

  function resizeCanvas() {
    if (!canvasEl || !wrapEl) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const sidebar = Math.max(0, Math.min(Math.round(layout.sidebarRight || 0), Math.floor(vw * 0.45)));
    wrapEl.style.left = `${sidebar}px`;
    const nextW = Math.max(1, vw - sidebar);
    const nextH = Math.max(1, vh);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const sizeChanged = nextW !== width || nextH !== height || nextDpr !== dpr;
    if (!sizeChanged && baseThemeId === (getPreset()?.id || "obsidian")) return;

    width = nextW;
    height = nextH;
    dpr = nextDpr;
    canvasEl.width = Math.round(width * dpr);
    canvasEl.height = Math.round(height * dpr);
    if (g) g.setTransform(dpr, 0, 0, dpr, 0, 0);
    rebuildBaseMatrix();
  }

  function drawFrame(now, staticOnly = false) {
    if (!g || width <= 0 || height <= 0) return;
    const opt = getOptics();
    const t = (now - startTime) * 0.001;

    const targetHome = layout.isHomeMode ? 1 : 0;
    const targetBusy = busy ? 1 : 0;
    if (staticOnly) {
      homeBlend = targetHome;
      busyBlend = targetBusy;
    } else {
      homeBlend += (targetHome - homeBlend) * 0.08;
      busyBlend += (targetBusy - busyBlend) * 0.08;
    }

    g.clearRect(0, 0, width, height);

    const sidebar = Math.max(0, Math.round(layout.sidebarRight || 0));
    const centerX = layout.pillRect
      ? Math.max(120, Math.min(width - 120, layout.pillRect.left + layout.pillRect.width / 2 - sidebar))
      : width * 0.5;
    const horizonY = height * 0.96;

    // 1. 底部宽幅深海蓝 / 冷紫地平线柔光（Horizon Glow，从页面底部向上柔和渐隐）
    const breathe = staticOnly ? 0 : Math.sin(t * (0.75 + busyBlend * 0.85)) * 0.05;
    const hAlpha =
      (opt.horizonAlphaChat + (opt.horizonAlphaHome - opt.horizonAlphaChat) * homeBlend + 0.08 * busyBlend) *
      (1 + breathe);
    const rx = Math.max(460, width * (0.62 + 0.08 * homeBlend));
    const ry = Math.max(210, height * (0.28 + 0.14 * homeBlend));

    g.save();
    g.translate(centerX, horizonY);
    g.scale(1, ry / rx);
    const hGrad = g.createRadialGradient(0, 0, rx * 0.02, 0, 0, rx);
    hGrad.addColorStop(0, rgba(opt.horizonCore, hAlpha));
    hGrad.addColorStop(0.42, rgba(opt.horizonMid, hAlpha * 0.46));
    hGrad.addColorStop(0.76, rgba(opt.horizonCore, hAlpha * 0.12));
    hGrad.addColorStop(1, rgba(opt.horizonCore, 0));
    g.fillStyle = hGrad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // 2. 合成离屏致密 ASCII 矩阵基底层（单次 drawImage，零 CPU 遍历）
    if (baseCanvas) {
      const baseAlpha = opt.baseAlphaChat + (opt.baseAlphaHome - opt.baseAlphaChat) * homeBlend;
      g.save();
      g.globalAlpha = baseAlpha;
      g.drawImage(baseCanvas, 0, 0, width, height);
      g.restore();
    }

    if (staticOnly) return;

    // 清理过期波纹
    for (let i = ripples.length - 1; i >= 0; i--) {
      const ageSec = (now - ripples[i].bornAt) * 0.001;
      if (ageSec * ripples[i].speed > ripples[i].maxRadius + 80) {
        ripples.splice(i, 1);
      }
    }

    // 新会话页闲置每 6.5s 从底部地平线轻涌一道柔和环境波
    if (layout.isHomeMode && now - lastAmbientPulseAt > 6500 && ripples.length < 2) {
      lastAmbientPulseAt = now;
      ripples.push({
        x: centerX,
        y: horizonY - 20,
        bornAt: now,
        strength: 0.36,
        maxRadius: Math.max(400, Math.min(width, height) * 0.62),
        speed: 175,
        color: null,
      });
    }

    const pointerFresh = pointer.active && now - pointer.lastAt < 2200;
    const px = pointer.x - sidebar;
    const py = pointer.y;

    // 3. 绘制实时点击波纹光环
    for (let i = 0; i < ripples.length; i++) {
      const rp = ripples[i];
      const ageSec = (now - rp.bornAt) * 0.001;
      const curR = ageSec * rp.speed;
      const progress = curR / rp.maxRadius;
      if (progress >= 1.05 || curR < 2) continue;
      const damp = Math.pow(Math.max(0, 1 - progress), 1.4);
      const ringRgb = rp.color || opt.ringColor;

      const ringGrad = g.createRadialGradient(
        rp.x,
        rp.y,
        Math.max(0, curR - 42),
        rp.x,
        rp.y,
        curR + 22
      );
      ringGrad.addColorStop(0, rgba(ringRgb, 0));
      ringGrad.addColorStop(0.62, rgba(ringRgb, 0.20 * damp * rp.strength));
      ringGrad.addColorStop(0.84, rgba(opt.activeGlyph, 0.11 * damp * rp.strength));
      ringGrad.addColorStop(1, rgba(ringRgb, 0));
      g.fillStyle = ringGrad;
      g.beginPath();
      g.arc(rp.x, rp.y, curR + 22, 0, Math.PI * 2);
      g.fill();

      g.strokeStyle = rgba(opt.activeGlyph, 0.28 * damp * rp.strength);
      g.lineWidth = 1.15;
      g.beginPath();
      g.arc(rp.x, rp.y, curR, 0, Math.PI * 2);
      g.stroke();
    }

    // 4. 局部脏区高亮字符与实时字符跳变
    if (pointerFresh || ripples.length > 0) {
      g.font = '600 10.5px ui-monospace, "Cascadia Mono", "JetBrains Mono", "SFMono-Regular", Consolas, monospace';
      g.textAlign = "center";
      g.textBaseline = "middle";
      const poolLen = CHAR_POOL.length;
      const timeStep = Math.floor(now / 58);

      const activeCells = new Map();
      const boostCell = (r, c, energy, rgb) => {
        if (r < 0 || r >= baseRows || c < 0 || c >= baseCols || energy <= 0.04) return;
        const key = r * 10000 + c;
        const prev = activeCells.get(key);
        if (!prev || energy > prev.energy) {
          activeCells.set(key, { r, c, energy: Math.min(1, energy), rgb });
        }
      };

      if (pointerFresh && px >= -140 && px <= width + 140 && py >= -140 && py <= height + 140) {
        const rad = 148;
        const c0 = Math.max(0, Math.floor((px - rad) / CELL_W));
        const c1 = Math.min(baseCols - 1, Math.ceil((px + rad) / CELL_W));
        const r0 = Math.max(0, Math.floor((py - rad) / CELL_H));
        const r1 = Math.min(baseRows - 1, Math.ceil((py + rad) / CELL_H));
        const fadeOut = Math.max(0, 1 - Math.max(0, now - pointer.lastAt - 700) / 1500);
        for (let r = r0; r <= r1; r++) {
          const cyCell = r * CELL_H + CELL_H * 0.5;
          const dy = cyCell - py;
          for (let c = c0; c <= c1; c++) {
            const cxCell = c * CELL_W + CELL_W * 0.5;
            const dx = cxCell - px;
            const d2 = dx * dx + dy * dy;
            if (d2 < rad * rad) {
              const dist = Math.sqrt(d2);
              const e = Math.pow(1 - dist / rad, 1.9) * 0.54 * fadeOut;
              boostCell(r, c, e, opt.activeGlyph);
            }
          }
        }
      }

      for (let i = 0; i < ripples.length; i++) {
        const rp = ripples[i];
        const ageSec = (now - rp.bornAt) * 0.001;
        const curR = ageSec * rp.speed;
        const progress = curR / rp.maxRadius;
        if (progress >= 1.05) continue;
        const damp = Math.pow(Math.max(0, 1 - progress), 1.2);
        const bandW = 48;
        const outerR = curR + bandW;
        const innerR = Math.max(0, curR - bandW);
        const outerR2 = outerR * outerR;
        const innerR2 = innerR * innerR;
        const c0 = Math.max(0, Math.floor((rp.x - outerR) / CELL_W));
        const c1 = Math.min(baseCols - 1, Math.ceil((rp.x + outerR) / CELL_W));
        const r0 = Math.max(0, Math.floor((rp.y - outerR) / CELL_H));
        const r1 = Math.min(baseRows - 1, Math.ceil((rp.y + outerR) / CELL_H));
        const rgb = rp.color || opt.activeGlyph;

        for (let r = r0; r <= r1; r++) {
          const cyCell = r * CELL_H + CELL_H * 0.5;
          const dy = cyCell - rp.y;
          const dy2 = dy * dy;
          for (let c = c0; c <= c1; c++) {
            const cxCell = c * CELL_W + CELL_W * 0.5;
            const dx = cxCell - rp.x;
            const d2 = dx * dx + dy2;
            if (d2 > outerR2 || d2 < innerR2) continue;
            const dist = Math.sqrt(d2);
            const band = Math.abs(dist - curR);
            if (band < bandW) {
              const wave = Math.cos((band / bandW) * (Math.PI * 0.5));
              boostCell(r, c, wave * wave * damp * rp.strength * 0.78, rgb);
            }
          }
        }
      }

      const boostScale = 0.52 + 0.34 * homeBlend;
      for (const cell of activeCells.values()) {
        const x = cell.c * CELL_W + CELL_W * 0.5;
        const y = cell.r * CELL_H + CELL_H * 0.5;
        const scrambleSeed = cell.energy > 0.24 ? timeStep : Math.floor(timeStep / 3);
        const idx = hashInt(cell.r * 7919 + cell.c * 104729 + scrambleSeed * 31) % poolLen;
        g.fillStyle = rgba(cell.rgb, Math.min(0.72, cell.energy * boostScale));
        g.fillText(CHAR_POOL[idx], x, y);
      }
    }
  }

  function loop(now) {
    rafId = 0;
    if (!enabled || !canvasEl || document.hidden) return;
    if (!isAnimated()) {
      drawFrame(now, true);
      return;
    }
    const pointerFresh = pointer.active && now - pointer.lastAt < 2200;
    const settling =
      Math.abs(homeBlend - (layout.isHomeMode ? 1 : 0)) > 0.01 ||
      Math.abs(busyBlend - (busy ? 1 : 0)) > 0.01;
    const active = ripples.length > 0 || settling || pointerFresh || busy;

    // 会话页静默期真 0fps 休眠（画完最后一帧即停止 rAF，下次交互立刻唤醒）
    if (!active && !layout.isHomeMode) {
      drawFrame(now, true);
      return;
    }

    const minInterval = active ? 16 : 42;
    if (now - lastFrameAt >= minInterval) {
      lastFrameAt = now;
      drawFrame(now, false);
    }
    rafId = requestAnimationFrame(loop);
  }

  function ensureLoopRunning() {
    if (!enabled || !canvasEl) return;
    if (!isAnimated()) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      drawFrame(performance.now(), true);
      return;
    }
    if (!rafId && !document.hidden) {
      rafId = requestAnimationFrame(loop);
    }
  }

  function bindGlobalListeners() {
    unbindGlobalListeners();
    onMove = (ev) => {
      pointer.x = ev.clientX;
      pointer.y = ev.clientY;
      pointer.active = true;
      pointer.lastAt = performance.now();
      ensureLoopRunning();
    };
    onDown = (ev) => {
      if (isAnimated()) {
        addRipple(ev.clientX, ev.clientY, layout.isHomeMode ? 1.05 : 0.78, 400);
      }
    };
    onResize = () => {
      resizeCanvas();
      ensureLoopRunning();
    };
    onVis = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        lastFrameAt = 0;
        ensureLoopRunning();
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVis, { passive: true });

    try {
      reducedMql = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") || null;
      if (reducedMql?.addEventListener) {
        onReducedChange = () => ensureLoopRunning();
        reducedMql.addEventListener("change", onReducedChange);
      }
    } catch {}
  }

  function unbindGlobalListeners() {
    if (onMove) window.removeEventListener("pointermove", onMove);
    if (onDown) window.removeEventListener("pointerdown", onDown, { capture: true });
    if (onResize) window.removeEventListener("resize", onResize);
    if (onVis) document.removeEventListener("visibilitychange", onVis);
    if (reducedMql && onReducedChange) {
      try {
        reducedMql.removeEventListener("change", onReducedChange);
      } catch {}
    }
    onMove = onDown = onResize = onVis = onReducedChange = reducedMql = null;
  }

  function mount() {
    if (slotHandle) {
      resizeCanvas();
      ensureLoopRunning();
      return;
    }
    startTime = performance.now();
    lastAmbientPulseAt = startTime - 4000;
    slotHandle = ctx.ui.registerSlot("overlay", ({ shadow, container }) => {
      const style = document.createElement("style");
      style.textContent = STAGE_CSS;
      shadow.prepend(style);

      wrapEl = document.createElement("div");
      wrapEl.className = "pw-ambient-wrap";
      canvasEl = document.createElement("canvas");
      canvasEl.className = "pw-ambient-canvas";
      wrapEl.appendChild(canvasEl);
      container.replaceChildren(wrapEl);

      g = typeof canvasEl.getContext === "function" ? canvasEl.getContext("2d") : null;
      resizeCanvas();
      bindGlobalListeners();
      ensureLoopRunning();

      return () => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        unbindGlobalListeners();
        ripples.length = 0;
        baseCanvas = null;
        wrapEl = null;
        canvasEl = null;
        g = null;
      };
    });
  }

  function unmount() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    unbindGlobalListeners();
    ripples.length = 0;
    baseCanvas = null;
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
    wrapEl = null;
    canvasEl = null;
    g = null;
  }

  function restoreAntigravityBrand() {
    clearTimeout(brandRetryTimer);
    brandRetryTimer = null;
    if (brandAgIconEl) {
      try {
        brandAgIconEl.remove();
      } catch {}
      brandAgIconEl = null;
    }
    if (brandOrigIconEl) {
      try {
        brandOrigIconEl.style.display = brandOrigIconDisplay;
        brandOrigIconEl.removeAttribute("data-pw-brand-orig-icon");
      } catch {}
      brandOrigIconEl = null;
      brandOrigIconDisplay = "";
    }
    if (brandTextEl) {
      try {
        if (brandTextEl.textContent === "Antigravity") {
          brandTextEl.textContent = brandTextOrig || "Gemini";
        }
        brandTextEl.removeAttribute("data-pw-brand-text");
      } catch {}
      brandTextEl = null;
      brandTextOrig = "";
    }
  }

  function buildAntigravityIconSvg(isLight) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("data-pw-ag-brand-icon", "1");
    svg.style.display = "inline-block";
    svg.style.flexShrink = "0";
    svg.style.verticalAlign = "middle";
    svg.style.marginRight = "6px";
    const c1 = isLight ? "#3B82F6" : "#60A5FA";
    const c2 = isLight ? "#4F46E5" : "#A5B4FC";
    const c3 = isLight ? "#151C2C" : "#F8FAFC";
    svg.innerHTML = `<defs><linearGradient id="pw-ag-nav-g" x1="4" y1="20" x2="20" y2="3" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${c1}"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient></defs><path d="M5.2 19.6C7.6 13.8 10.1 6.2 12 3.8C13.9 6.2 16.4 13.8 18.8 19.6C16.2 16.9 14.1 15.6 12 15.6C9.9 15.6 7.8 16.9 5.2 19.6Z" fill="url(#pw-ag-nav-g)"/>`;
    return svg;
  }

  function syncAntigravityBrand() {
    if (typeof document === "undefined" || !document.body) return;
    if (!surfaceEnabled) {
      restoreAntigravityBrand();
      return;
    }
    const isLight = getOptics().kind === "light";

    // 已替换且节点仍在文档中，仅更新主题配色
    if (brandTextEl && brandTextEl.isConnected && brandAgIconEl && brandAgIconEl.isConnected) {
      const nextSvg = buildAntigravityIconSvg(isLight);
      brandAgIconEl.replaceWith(nextSvg);
      brandAgIconEl = nextSvg;
      return;
    }

    // 查找左上角原生 "Gemini" 品牌文字（避开插件自身 Shadow/元素）
    const candidates = document.querySelectorAll("a, span, div, h1, p");
    let foundText = null;
    for (const el of candidates) {
      if (el.children.length > 0) continue;
      if (el.closest?.("[data-plugin]")) continue;
      const txt = (el.textContent || "").trim();
      if (txt !== "Gemini") continue;
      const r = el.getBoundingClientRect?.();
      if (!r || r.width < 20 || r.height < 10 || r.top > 76 || r.left > 220) continue;
      foundText = el;
      break;
    }

    if (!foundText) {
      if (!brandRetryTimer) {
        brandRetryTimer = setTimeout(() => {
          brandRetryTimer = null;
          if (surfaceEnabled) syncAntigravityBrand();
        }, 500);
      }
      return;
    }

    brandTextEl = foundText;
    brandTextOrig = foundText.textContent || "Gemini";
    foundText.setAttribute("data-pw-brand-text", "1");
    foundText.textContent = "Antigravity";

    // 查找同级或父级容器内紧邻的原生 Gemini 四角星图标并替换为反重力图标
    let container = foundText.parentElement;
    let origIcon = null;
    for (let depth = 0; container && depth < 3 && !origIcon; depth++) {
      const icons = container.querySelectorAll("svg, img, mat-icon, [class*='logo']");
      for (const ic of icons) {
        if (ic.getAttribute("data-pw-ag-brand-icon") === "1") continue;
        if (ic.contains(foundText)) continue;
        const r = ic.getBoundingClientRect?.();
        if (!r || r.width < 10 || r.width > 48 || r.top > 76 || r.left > 140) continue;
        origIcon = ic;
        break;
      }
      if (!origIcon) container = container.parentElement;
    }

    const agSvg = buildAntigravityIconSvg(isLight);
    if (origIcon && origIcon.parentElement) {
      brandOrigIconEl = origIcon;
      brandOrigIconDisplay = origIcon.style.display || "";
      origIcon.setAttribute("data-pw-brand-orig-icon", "1");
      origIcon.style.display = "none";
      origIcon.parentElement.insertBefore(agSvg, origIcon);
      brandAgIconEl = agSvg;
    } else if (foundText.parentElement) {
      foundText.parentElement.insertBefore(agSvg, foundText);
      brandAgIconEl = agSvg;
    }
  }

  return {
    setSurfaceEnabled(next) {
      surfaceEnabled = Boolean(next);
      syncSurfaceStyle();
      syncAntigravityBrand();
    },
    setEnabled(next) {
      enabled = Boolean(next);
      if (enabled) mount();
      else unmount();
    },
    updateLayout(nextLayout) {
      if (!nextLayout || typeof nextLayout !== "object") return;
      const modeChanged = nextLayout.isHomeMode !== layout.isHomeMode;
      const pathChanged = nextLayout.chatPath && nextLayout.chatPath !== layout.chatPath;
      layout = { ...layout, ...nextLayout };
      if (surfaceEnabled && (!brandTextEl || !brandTextEl.isConnected)) {
        syncAntigravityBrand();
      }
      if (enabled && wrapEl) {
        resizeCanvas();
        if ((modeChanged || pathChanged) && isAnimated()) {
          triggerHorizonPulse(nextLayout.isHomeMode ? 0.85 : 0.68);
        }
        ensureLoopRunning();
      }
    },
    setBusy(nextBusy) {
      busy = Boolean(nextBusy);
      if (enabled) ensureLoopRunning();
    },
    pulseAt(clientX, clientY, strength = 1.0, customColor = null) {
      if (isAnimated()) addRipple(clientX, clientY, strength, 400, customColor);
    },
    refreshTheme() {
      syncSurfaceStyle();
      syncAntigravityBrand();
      if (enabled) {
        rebuildBaseMatrix();
        ensureLoopRunning();
      }
    },
    dispose() {
      enabled = false;
      surfaceEnabled = false;
      syncSurfaceStyle();
      restoreAntigravityBrand();
      unmount();
    },
  };
}
