// Prism Web 全页反重力光学动态画布（原创高性能 Canvas 2D · Shadow DOM 隔离）
//
// 视觉 1:1 对齐反重力 UI：
// 1. 致密等宽 ASCII 字符矩阵场（0-9 A-Z a-z），铺满主画布（新会话页清晰可见，已有会话页平滑压低对比度不抢正文）
// 2. 底部宽幅深海蓝 / 冷紫地平线柔光（Horizon Glow），从输入框背后向上晕染照亮字符矩阵
// 3. 实时交互动画：
//    - 鼠标移动：实时探照光圈 + 局部字符跳变（scramble）
//    - 实时点击（capture 阶段全局捕获）：立刻爆发清晰可见的阻尼扩散光环 + 波前字符高频刷新与提亮
//    - 切会话 / 发送消息 / 点击像素伙伴：触发专属扩散脉冲波
// 4. 极致性能架构：
//    - 静态致密矩阵预渲染到离屏 Canvas（baseCanvas），主循环 0 全屏字符遍历
//    - 每帧仅重绘：地平线柔光 + 贴合离屏基底层 + 鼠标光圈/活跃波纹带覆盖的局部格点
//    - DPR 上限 1.5；document.hidden 自动停帧（0fps）；静默期自动降帧；尊重 prefers-reduced-motion

const CHAR_POOL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CELL_W = 13;
const CELL_H = 19;
const MAX_RIPPLES = 12;

const THEME_OPTICS = Object.freeze({
  obsidian: Object.freeze({
    kind: "dark",
    blend: "screen",
    horizonCore: [56, 128, 245],   // 反重力深海星蓝
    horizonMid: [118, 96, 242],    // 曜石冷紫过渡
    baseGlyph: [148, 168, 212],    // 低对比度冷灰蓝字符
    activeGlyph: [188, 224, 255],  // 波纹/鼠标高光冰蓝白字符
    ringColor: [110, 178, 255],    // 点击波纹光环色
    baseAlphaHome: 0.24,
    baseAlphaChat: 0.13,
    horizonAlphaHome: 0.34,
    horizonAlphaChat: 0.20,
  }),
  warm: Object.freeze({
    kind: "dark",
    blend: "screen",
    horizonCore: [214, 152, 92],
    horizonMid: [186, 124, 96],
    baseGlyph: [204, 180, 152],
    activeGlyph: [255, 232, 198],
    ringColor: [232, 184, 132],
    baseAlphaHome: 0.22,
    baseAlphaChat: 0.12,
    horizonAlphaHome: 0.30,
    horizonAlphaChat: 0.18,
  }),
  crystal: Object.freeze({
    kind: "light",
    blend: "multiply",
    horizonCore: [76, 110, 236],
    horizonMid: [120, 148, 242],
    baseGlyph: [82, 102, 156],
    activeGlyph: [48, 76, 206],
    ringColor: [76, 110, 236],
    baseAlphaHome: 0.14,
    baseAlphaChat: 0.08,
    horizonAlphaHome: 0.18,
    horizonAlphaChat: 0.11,
  }),
  alabaster: Object.freeze({
    kind: "light",
    blend: "multiply",
    horizonCore: [124, 100, 184],
    horizonMid: [164, 130, 102],
    baseGlyph: [112, 96, 138],
    activeGlyph: [98, 72, 168],
    ringColor: [124, 100, 184],
    baseAlphaHome: 0.13,
    baseAlphaChat: 0.075,
    horizonAlphaHome: 0.16,
    horizonAlphaChat: 0.10,
  }),
});

const STAGE_CSS = `
  :host {
    all: initial;
    position: fixed;
    inset: 0;
    z-index: 2;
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

// 确定性伪随机哈希，保证同格点基础字符稳定不乱闪，波纹经过时再按时间相位切变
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

  // 离屏静态字符基底层（resize 或切换主题时重建一次）
  let baseCanvas = null;
  let baseCols = 0;
  let baseRows = 0;
  let baseThemeId = "";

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

  function isAnimated() {
    return enabled && getMotion() && !prefersReducedMotion();
  }

  function addRipple(clientX, clientY, strength = 1.0, maxRadius = 420, customColor = null) {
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
      speed: 360 + strength * 120,
      color: customColor,
    });
    if (ripples.length > MAX_RIPPLES) {
      ripples.splice(0, ripples.length - MAX_RIPPLES);
    }
    ensureLoopRunning();
  }

  function triggerHorizonPulse(strength = 0.85) {
    const sidebar = layout.sidebarRight || 0;
    const cx = layout.pillRect
      ? layout.pillRect.left + layout.pillRect.width / 2
      : sidebar + Math.max(200, (layout.vw - sidebar) / 2);
    const cy = layout.pillRect
      ? layout.pillRect.top + layout.pillRect.height / 2
      : layout.vh * 0.88;
    addRipple(cx, cy, strength, Math.max(460, Math.min(width, height) * 0.72));
  }

  // 构建离屏致密 ASCII 矩阵基底层（只在尺寸或主题变化时执行，极大节省每帧 CPU）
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
    const cy = height * 0.62;
    const poolLen = CHAR_POOL.length;

    for (let r = 0; r < baseRows; r++) {
      const y = r * CELL_H + CELL_H * 0.5;
      const dy = (y - cy) / (height * 0.78);
      for (let c = 0; c < baseCols; c++) {
        const x = c * CELL_W + CELL_W * 0.5;
        const dx = (x - cx) / (width * 0.65);
        // 自然柔和的边缘衰减 + 底部微提亮，还原反重力深邃矩阵层次
        const radial = Math.max(0.14, 1 - (dx * dx + dy * dy) * 0.58);
        const h = hashInt(r * 7919 + c * 104729);
        // 轻微错落灰度，打破机械感
        const grain = 0.68 + ((h & 255) / 255) * 0.45;
        const ch = CHAR_POOL[h % poolLen];
        bg.fillStyle = rgba(opt.baseGlyph, radial * grain);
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

  function syncBlendMode() {
    if (!wrapEl) return;
    const opt = getOptics();
    wrapEl.style.mixBlendMode = opt.blend;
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
      ? Math.max(100, Math.min(width - 100, layout.pillRect.left + layout.pillRect.width / 2 - sidebar))
      : width * 0.5;
    const horizonY = layout.pillRect
      ? Math.min(height * 0.98, Math.max(height * 0.72, layout.pillRect.top + 30))
      : height * 0.90;

    // 1. 底部宽幅深海蓝 / 冷紫地平线柔光（Horizon Glow）
    const breathe = staticOnly ? 0 : Math.sin(t * (0.85 + busyBlend * 0.9)) * 0.06;
    const hAlpha =
      (opt.horizonAlphaChat + (opt.horizonAlphaHome - opt.horizonAlphaChat) * homeBlend + 0.10 * busyBlend) *
      (1 + breathe);
    const rx = Math.max(420, width * (0.58 + 0.08 * homeBlend));
    const ry = Math.max(220, height * (0.34 + 0.14 * homeBlend));

    g.save();
    g.translate(centerX, horizonY);
    g.scale(1, ry / rx);
    const hGrad = g.createRadialGradient(0, 0, rx * 0.02, 0, 0, rx);
    hGrad.addColorStop(0, rgba(opt.horizonCore, hAlpha));
    hGrad.addColorStop(0.42, rgba(opt.horizonMid, hAlpha * 0.52));
    hGrad.addColorStop(0.76, rgba(opt.horizonCore, hAlpha * 0.14));
    hGrad.addColorStop(1, rgba(opt.horizonCore, 0));
    g.fillStyle = hGrad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // 2. 合成离屏致密 ASCII 矩阵基底层（单次 drawImage，零 CPU 循环）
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
      if (ageSec * ripples[i].speed > ripples[i].maxRadius + 90) {
        ripples.splice(i, 1);
      }
    }

    // 新会话页闲置每 5.5s 从底部地平线轻涌一道柔和环境波
    if (layout.isHomeMode && now - lastAmbientPulseAt > 5500 && ripples.length < 2) {
      lastAmbientPulseAt = now;
      ripples.push({
        x: centerX,
        y: horizonY - 12,
        bornAt: now,
        strength: 0.45,
        maxRadius: Math.max(420, Math.min(width, height) * 0.65),
        speed: 190,
        color: null,
      });
    }

    const pointerFresh = pointer.active && now - pointer.lastAt < 2400;
    const px = pointer.x - sidebar;
    const py = pointer.y;

    // 3. 绘制实时点击波纹光环（清晰柔和的光学冲击波）
    for (let i = 0; i < ripples.length; i++) {
      const rp = ripples[i];
      const ageSec = (now - rp.bornAt) * 0.001;
      const curR = ageSec * rp.speed;
      const progress = curR / rp.maxRadius;
      if (progress >= 1.05 || curR < 2) continue;
      const damp = Math.pow(Math.max(0, 1 - progress), 1.35);
      const ringRgb = rp.color || opt.ringColor;

      // 柔和外光带
      const ringGrad = g.createRadialGradient(
        rp.x,
        rp.y,
        Math.max(0, curR - 46),
        rp.x,
        rp.y,
        curR + 24
      );
      ringGrad.addColorStop(0, rgba(ringRgb, 0));
      ringGrad.addColorStop(0.62, rgba(ringRgb, 0.24 * damp * rp.strength));
      ringGrad.addColorStop(0.84, rgba(opt.activeGlyph, 0.14 * damp * rp.strength));
      ringGrad.addColorStop(1, rgba(ringRgb, 0));
      g.fillStyle = ringGrad;
      g.beginPath();
      g.arc(rp.x, rp.y, curR + 24, 0, Math.PI * 2);
      g.fill();

      // 精细波前光环线
      g.strokeStyle = rgba(opt.activeGlyph, 0.34 * damp * rp.strength);
      g.lineWidth = 1.25;
      g.beginPath();
      g.arc(rp.x, rp.y, curR, 0, Math.PI * 2);
      g.stroke();
    }

    // 4. 局部脏区高亮字符与实时字符跳变（仅遍历鼠标光圈 & 活跃波纹带覆盖的格点）
    if (pointerFresh || ripples.length > 0) {
      g.font = '600 10.5px ui-monospace, "Cascadia Mono", "JetBrains Mono", "SFMono-Regular", Consolas, monospace';
      g.textAlign = "center";
      g.textBaseline = "middle";
      const poolLen = CHAR_POOL.length;
      const timeStep = Math.floor(now / 55); // 波前字符 ~18Hz 跳变，清晰流畅

      // 收集需要点亮的局部格点，避免重叠重复绘制
      const activeCells = new Map();

      const boostCell = (r, c, energy, rgb) => {
        if (r < 0 || r >= baseRows || c < 0 || c >= baseCols || energy <= 0.04) return;
        const key = r * 10000 + c;
        const prev = activeCells.get(key);
        if (!prev || energy > prev.energy) {
          activeCells.set(key, { r, c, energy: Math.min(1, energy), rgb });
        }
      };

      // 4a. 鼠标近场探照光圈
      if (pointerFresh && px >= -160 && px <= width + 160 && py >= -160 && py <= height + 160) {
        const rad = 165;
        const c0 = Math.max(0, Math.floor((px - rad) / CELL_W));
        const c1 = Math.min(baseCols - 1, Math.ceil((px + rad) / CELL_W));
        const r0 = Math.max(0, Math.floor((py - rad) / CELL_H));
        const r1 = Math.min(baseRows - 1, Math.ceil((py + rad) / CELL_H));
        const fadeOut = Math.max(0, 1 - Math.max(0, now - pointer.lastAt - 800) / 1600);
        for (let r = r0; r <= r1; r++) {
          const cyCell = r * CELL_H + CELL_H * 0.5;
          const dy = cyCell - py;
          for (let c = c0; c <= c1; c++) {
            const cxCell = c * CELL_W + CELL_W * 0.5;
            const dx = cxCell - px;
            const d2 = dx * dx + dy * dy;
            if (d2 < rad * rad) {
              const dist = Math.sqrt(d2);
              const e = Math.pow(1 - dist / rad, 1.8) * 0.72 * fadeOut;
              boostCell(r, c, e, opt.activeGlyph);
            }
          }
        }
      }

      // 4b. 点击波纹环带（只遍历环带外接矩形，且跳过环内空心区域）
      for (let i = 0; i < ripples.length; i++) {
        const rp = ripples[i];
        const ageSec = (now - rp.bornAt) * 0.001;
        const curR = ageSec * rp.speed;
        const progress = curR / rp.maxRadius;
        if (progress >= 1.05) continue;
        const damp = Math.pow(Math.max(0, 1 - progress), 1.15);
        const bandW = 54;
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
              boostCell(r, c, wave * wave * damp * rp.strength * 0.95, rgb);
            }
          }
        }
      }

      // 渲染局部高亮与扰动字符
      const boostScale = 0.65 + 0.35 * homeBlend;
      for (const cell of activeCells.values()) {
        const x = cell.c * CELL_W + CELL_W * 0.5;
        const y = cell.r * CELL_H + CELL_H * 0.5;
        // 能量越高，字符越活跃切变
        const scrambleSeed = cell.energy > 0.28 ? timeStep : Math.floor(timeStep / 3);
        const idx = hashInt(cell.r * 7919 + cell.c * 104729 + scrambleSeed * 31) % poolLen;
        g.fillStyle = rgba(cell.rgb, Math.min(0.88, cell.energy * boostScale));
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
    const active =
      ripples.length > 0 ||
      Math.abs(homeBlend - (layout.isHomeMode ? 1 : 0)) > 0.01 ||
      (pointer.active && now - pointer.lastAt < 2400) ||
      busy;
    const minInterval = active ? 16 : layout.isHomeMode ? 33 : 66;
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
    // 捕获阶段监听，确保点页面任意按钮/输入框/空白处都能 100% 触发实时点击波纹
    onDown = (ev) => {
      if (isAnimated()) {
        addRipple(ev.clientX, ev.clientY, layout.isHomeMode ? 1.15 : 0.85, 420);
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
      syncBlendMode();
      resizeCanvas();
      ensureLoopRunning();
      return;
    }
    startTime = performance.now();
    lastAmbientPulseAt = startTime - 3500;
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
      syncBlendMode();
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

  return {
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
      if (enabled && wrapEl) {
        resizeCanvas();
        if ((modeChanged || pathChanged) && isAnimated()) {
          triggerHorizonPulse(nextLayout.isHomeMode ? 0.95 : 0.78);
        }
        ensureLoopRunning();
      }
    },
    setBusy(nextBusy) {
      busy = Boolean(nextBusy);
      if (enabled) ensureLoopRunning();
    },
    pulseAt(clientX, clientY, strength = 1.0, customColor = null) {
      if (isAnimated()) addRipple(clientX, clientY, strength, 420, customColor);
    },
    refreshTheme() {
      syncBlendMode();
      if (enabled) {
        rebuildBaseMatrix();
        ensureLoopRunning();
      }
    },
    dispose() {
      enabled = false;
      unmount();
    },
  };
}
