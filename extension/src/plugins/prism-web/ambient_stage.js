// Prism Web 全页光学动态画布（原创 Canvas 2D 实现 · Shadow DOM 隔离）
//
// 视觉职责（对齐 Obsidian Prism 的光学氛围与全页动效）：
// 1. 新会话页（isHomeMode = true）：
//    - 满画布「字符矩阵涟漪场」（低对比度微符号点阵 + 鼠标近场点亮 + 阻尼扩散波纹 + 闲置慢呼吸涌动）
//    - 居中「柔光地平线弧」（Horizon Glow，与输入框位置协调呼吸）
// 2. 已有会话页（isHomeMode = false）：
//    - 字符矩阵通过阻尼插值平滑退场，避免干扰对话正文阅读
//    - 地平线光晕平滑下沉至底部输入框区，转为克制的持续环境微光（Continuous Ambient Glow）
// 3. 性能与无障碍：
//    - 单一轻量 Canvas，DPR 上限 1.5；暗色主题 mix-blend-mode: screen，亮色 multiply，零遮挡文字
//    - document.hidden 时彻底停止 rAF（0fps）；已有会话静默时自动降帧至 ~20fps
//    - 尊重 prefers-reduced-motion 与插件动效开关（降级为单帧静态柔光）

const GLYPHS = ["·", "∙", "∘", "+", "×", "◇", "⊹"];
const CELL_SIZE = 34;
const MAX_RIPPLES = 10;

const THEME_OPTICS = Object.freeze({
  obsidian: Object.freeze({
    kind: "dark",
    primary: [139, 124, 246],
    secondary: [96, 165, 250],
    glyph: [176, 166, 255],
    blend: "screen",
    baseGlyphAlpha: 0.12,
    horizonAlpha: 0.24,
  }),
  warm: Object.freeze({
    kind: "dark",
    primary: [201, 162, 122],
    secondary: [232, 184, 132],
    glyph: [224, 192, 152],
    blend: "screen",
    baseGlyphAlpha: 0.11,
    horizonAlpha: 0.21,
  }),
  crystal: Object.freeze({
    kind: "light",
    primary: [91, 107, 230],
    secondary: [56, 132, 232],
    glyph: [72, 90, 196],
    blend: "multiply",
    baseGlyphAlpha: 0.09,
    horizonAlpha: 0.16,
  }),
  alabaster: Object.freeze({
    kind: "light",
    primary: [124, 100, 184],
    secondary: [168, 126, 98],
    glyph: [108, 86, 160],
    blend: "multiply",
    baseGlyphAlpha: 0.09,
    horizonAlpha: 0.15,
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

export function createAmbientStageController({ ctx, getPreset, getMotion }) {
  let slotHandle = null;
  let wrapEl = null;
  let canvasEl = null;
  let g = null;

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
  let lastMoveRippleAt = 0;
  let homeBlend = 1; // 1 = 新会话满屏涟漪态, 0 = 已有会话柔和地平线态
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

  function addRipple(clientX, clientY, strength = 1, maxRadius = 360) {
    if (!enabled || !wrapEl) return;
    const x = clientX - (layout.sidebarRight || 0);
    const y = clientY;
    if (x < -120 || x > width + 120 || y < -120 || y > height + 120) return;
    ripples.push({
      x,
      y,
      bornAt: performance.now(),
      strength,
      maxRadius,
      speed: 220 + strength * 70, // px/s
    });
    if (ripples.length > MAX_RIPPLES) {
      ripples.splice(0, ripples.length - MAX_RIPPLES);
    }
    ensureLoopRunning();
  }

  function triggerCenterRipple(strength = 0.85) {
    const leftOffset = layout.sidebarRight || 0;
    const cx = layout.pillRect
      ? layout.pillRect.left + layout.pillRect.width / 2
      : leftOffset + Math.max(200, (layout.vw - leftOffset) / 2);
    const cy = layout.pillRect
      ? layout.pillRect.top + layout.pillRect.height / 2
      : layout.vh * (layout.isHomeMode ? 0.54 : 0.86);
    addRipple(cx, cy, strength, Math.max(380, Math.min(width, height) * 0.65));
  }

  function resizeCanvas() {
    if (!canvasEl || !wrapEl) return;
    const sidebar = Math.max(0, Math.min(Math.round(layout.sidebarRight || 0), Math.floor((window.innerWidth || 1280) * 0.45)));
    wrapEl.style.left = `${sidebar}px`;
    const nextW = Math.max(1, (window.innerWidth || 1280) - sidebar);
    const nextH = Math.max(1, window.innerHeight || 800);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (nextW === width && nextH === height && nextDpr === dpr) return;
    width = nextW;
    height = nextH;
    dpr = nextDpr;
    canvasEl.width = Math.round(width * dpr);
    canvasEl.height = Math.round(height * dpr);
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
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

    // 阻尼平滑插值：新会话态 <-> 已有会话态
    const targetHome = layout.isHomeMode ? 1 : 0;
    const targetBusy = busy ? 1 : 0;
    if (staticOnly) {
      homeBlend = targetHome;
      busyBlend = targetBusy;
    } else {
      homeBlend += (targetHome - homeBlend) * 0.075;
      busyBlend += (targetBusy - busyBlend) * 0.08;
    }

    g.clearRect(0, 0, width, height);

    const sidebar = Math.max(0, Math.round(layout.sidebarRight || 0));
    const centerX = layout.pillRect
      ? Math.max(80, Math.min(width - 80, layout.pillRect.left + layout.pillRect.width / 2 - sidebar))
      : width * 0.5;

    // 1. 地平线光学弧（新会话居中下方，已有会话平滑下沉至底部陪伴）
    const homeHorizonY = layout.pillRect
      ? Math.min(height * 0.84, Math.max(height * 0.44, layout.pillRect.bottom + 36))
      : height * 0.58;
    const chatHorizonY = height * 0.96;
    const horizonY = chatHorizonY + (homeHorizonY - chatHorizonY) * homeBlend;

    const breathe = staticOnly ? 0 : Math.sin(t * (0.95 + busyBlend * 0.9)) * 0.04;
    const intensity = (0.48 + 0.52 * homeBlend + 0.22 * busyBlend) * (1 + breathe);
    const radiusX = Math.max(320, width * (0.46 + 0.1 * homeBlend));
    const radiusY = Math.max(150, height * (0.24 + 0.14 * homeBlend));

    g.save();
    g.translate(centerX, horizonY);
    g.scale(1, radiusY / radiusX);
    const grad = g.createRadialGradient(0, 0, radiusX * 0.04, 0, 0, radiusX);
    grad.addColorStop(0, rgba(opt.primary, opt.horizonAlpha * intensity));
    grad.addColorStop(0.45, rgba(opt.secondary, opt.horizonAlpha * 0.46 * intensity));
    grad.addColorStop(1, rgba(opt.primary, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, radiusX, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // 细微地平线高光弧线（新会话态与工具活跃态更清晰）
    const arcAlpha = (0.14 * homeBlend + 0.06 + 0.14 * busyBlend) * (1 + breathe);
    if (arcAlpha > 0.015) {
      const arcW = Math.min(width * 0.78, 760);
      const arcGrad = g.createLinearGradient(centerX - arcW / 2, horizonY, centerX + arcW / 2, horizonY);
      const sweep = staticOnly ? 0.5 : (Math.sin(t * (0.7 + busyBlend * 1.4)) * 0.35 + 0.5);
      arcGrad.addColorStop(0, rgba(opt.primary, 0));
      arcGrad.addColorStop(Math.max(0.08, sweep - 0.18), rgba(opt.secondary, arcAlpha * 0.55));
      arcGrad.addColorStop(sweep, rgba(opt.primary, arcAlpha));
      arcGrad.addColorStop(Math.min(0.92, sweep + 0.18), rgba(opt.secondary, arcAlpha * 0.55));
      arcGrad.addColorStop(1, rgba(opt.primary, 0));
      g.strokeStyle = arcGrad;
      g.lineWidth = 1.25;
      g.beginPath();
      g.moveTo(centerX - arcW / 2, horizonY + 14);
      g.quadraticCurveTo(centerX, horizonY - 12 * (0.4 + 0.6 * homeBlend), centerX + arcW / 2, horizonY + 14);
      g.stroke();
    }

    // 2. 输入框外沿轻呼吸光学晕（仅当 pillRect 存在时）
    if (layout.pillRect) {
      const px = layout.pillRect.left - sidebar + layout.pillRect.width / 2;
      const py = layout.pillRect.top + layout.pillRect.height / 2;
      const pr = Math.max(160, layout.pillRect.width * 0.58);
      const pillGrad = g.createRadialGradient(px, py, pr * 0.18, px, py, pr);
      const pillAlpha = (0.11 * homeBlend + 0.05 + 0.08 * busyBlend) * (1 + breathe * 1.5);
      pillGrad.addColorStop(0, rgba(opt.primary, pillAlpha));
      pillGrad.addColorStop(0.65, rgba(opt.secondary, pillAlpha * 0.32));
      pillGrad.addColorStop(1, rgba(opt.primary, 0));
      g.fillStyle = pillGrad;
      g.beginPath();
      g.arc(px, py, pr, 0, Math.PI * 2);
      g.fill();
    }

    // 3. 字符矩阵涟漪场（新会话页默认满屏，已有会话页平滑淡出至极微弱边缘点缀）
    const fieldWeight = 0.14 + 0.86 * homeBlend;
    if (fieldWeight > 0.02) {
      // 清理过期波纹
      for (let i = ripples.length - 1; i >= 0; i--) {
        const ageSec = (now - ripples[i].bornAt) * 0.001;
        if (ageSec * ripples[i].speed > ripples[i].maxRadius + 120) {
          ripples.splice(i, 1);
        }
      }

      // 新会话闲置时每 4.4s 柔和涌出一道低振幅环境波
      if (!staticOnly && layout.isHomeMode && now - lastAmbientPulseAt > 4400) {
        lastAmbientPulseAt = now;
        ripples.push({
          x: centerX,
          y: horizonY - 36,
          bornAt: now,
          strength: 0.42,
          maxRadius: Math.max(360, Math.min(width, height) * 0.62),
          speed: 145,
        });
        if (ripples.length > MAX_RIPPLES) ripples.shift();
      }

      const pointerFresh = !staticOnly && pointer.active && now - pointer.lastAt < 2600;
      const px = pointer.x - sidebar;
      const py = pointer.y;

      g.font = '500 11px ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace';
      g.textAlign = "center";
      g.textBaseline = "middle";

      const cols = Math.ceil(width / CELL_SIZE);
      const rows = Math.ceil(height / CELL_SIZE);
      const offsetX = (width - (cols - 1) * CELL_SIZE) * 0.5;
      const offsetY = (height - (rows - 1) * CELL_SIZE) * 0.5;

      for (let r = 0; r < rows; r++) {
        const y = offsetY + r * CELL_SIZE;
        // 已有会话页时只保留下半部/边缘极微弱点缀，保持上方长文阅读区彻底干净
        const verticalMask = homeBlend > 0.25 ? 1 : Math.max(0, (y / height - 0.45) / 0.55);
        if (verticalMask <= 0.02) continue;

        for (let c = 0; c < cols; c++) {
          const x = offsetX + c * CELL_SIZE;

          // 径向微暗角，让中心与地平线区域更有层次，边缘柔和收束
          const dxC = (x - centerX) / (width * 0.62);
          const dyC = (y - horizonY) / (height * 0.68);
          const radial = Math.max(0.12, 1 - (dxC * dxC + dyC * dyC) * 0.68);

          // 极缓慢的环境波浪相位
          const wave = staticOnly ? 0 : Math.sin(c * 0.38 + r * 0.26 - t * 0.85) * 0.5 + 0.5;
          let energy = wave * 0.16;

          // 鼠标近场点亮
          if (pointerFresh) {
            const mdx = x - px;
            const mdy = y - py;
            const d2 = mdx * mdx + mdy * mdy;
            if (d2 < 24000) {
              const dist = Math.sqrt(d2);
              energy += Math.pow(1 - dist / 155, 2) * 0.65;
            }
          }

          // 阻尼扩散涟漪环
          for (let i = 0; i < ripples.length; i++) {
            const rp = ripples[i];
            const ageSec = (now - rp.bornAt) * 0.001;
            const curRadius = ageSec * rp.speed;
            const progress = curRadius / rp.maxRadius;
            if (progress >= 1.15) continue;
            const dist = Math.hypot(x - rp.x, y - rp.y);
            const band = Math.abs(dist - curRadius);
            if (band < 68) {
              const ring = Math.cos((band / 68) * (Math.PI * 0.5));
              const damp = Math.max(0, 1 - progress);
              energy += ring * ring * damp * rp.strength * 0.92;
            }
          }

          const alpha = (opt.baseGlyphAlpha * radial + energy * 0.42) * fieldWeight * verticalMask;
          if (alpha < 0.018) continue;

          const glyphIdx = Math.min(
            GLYPHS.length - 1,
            Math.max(0, Math.floor(energy * (GLYPHS.length - 0.2)))
          );
          g.fillStyle = rgba(opt.glyph, Math.min(0.62, alpha));
          g.fillText(GLYPHS[glyphIdx], x, y);
        }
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

    // 已有会话且无活跃波纹与近期鼠标活动时降帧节流，降低 CPU/GPU 占用
    const hasMotion =
      ripples.length > 0 ||
      Math.abs(homeBlend - (layout.isHomeMode ? 1 : 0)) > 0.01 ||
      (pointer.active && now - pointer.lastAt < 1800) ||
      busy;
    const minInterval = layout.isHomeMode || hasMotion ? 16 : 45;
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
      const now = performance.now();
      pointer.lastAt = now;
      if (isAnimated() && now - lastMoveRippleAt > 140) {
        lastMoveRippleAt = now;
        addRipple(ev.clientX, ev.clientY, layout.isHomeMode ? 0.38 : 0.2, 180);
      } else {
        ensureLoopRunning();
      }
    };
    onDown = (ev) => {
      if (isAnimated()) {
        addRipple(ev.clientX, ev.clientY, layout.isHomeMode ? 0.95 : 0.55, 340);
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
    window.addEventListener("pointerdown", onDown, { passive: true });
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
    if (onDown) window.removeEventListener("pointerdown", onDown);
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
    lastAmbientPulseAt = startTime - 2600;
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
          triggerCenterRipple(nextLayout.isHomeMode ? 0.9 : 0.72);
        }
        ensureLoopRunning();
      }
    },
    setBusy(nextBusy) {
      busy = Boolean(nextBusy);
      if (enabled) ensureLoopRunning();
    },
    pulseAt(clientX, clientY, strength = 0.85) {
      if (isAnimated()) addRipple(clientX, clientY, strength, 300);
    },
    refreshTheme() {
      syncBlendMode();
      if (enabled) ensureLoopRunning();
    },
    dispose() {
      enabled = false;
      unmount();
    },
  };
}
