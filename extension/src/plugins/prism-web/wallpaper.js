// Prism Web 本地只读壁纸层（仅允许原生宿主白名单本地图片/视频，严禁外链 URL 与脚本）
//
// 特性：
// - 独立 Shadow DOM 固定背景层（pointer-events: none），不干扰页面交互
// - 支持透明度、模糊、暗化遮罩调节
// - 页面隐藏（visibilitychange）或窗口失焦（blur）时自动暂停视频，聚焦恢复，0fps 闲置功耗
// - 插件关闭或卸载时彻底移除 DOM、视频句柄与事件监听

const LOCAL_LOOPBACK_RE = /^http:\/\/127\.0\.0\.1:\d{2,5}\/wallpaper\/[A-Za-z0-9_-]{16,128}$/;
const SAFE_DATA_IMG_RE = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/;

export function isAllowedWallpaperSource(url) {
  if (typeof url !== "string" || !url) return false;
  return LOCAL_LOOPBACK_RE.test(url) || SAFE_DATA_IMG_RE.test(url);
}

const WALLPAPER_CSS = `
  :host {
    all: initial;
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }
  .pw-wp-root {
    position: fixed;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
    contain: strict;
  }
  .pw-wp-media {
    position: absolute;
    inset: -24px;
    width: calc(100% + 48px);
    height: calc(100% + 48px);
    object-fit: cover;
    pointer-events: none;
    will-change: transform, opacity;
  }
  .pw-wp-dim {
    position: absolute;
    inset: 0;
    background: #000000;
    pointer-events: none;
  }
`;

export function createWallpaperController({ ctx }) {
  let slotHandle = null;
  let mediaEl = null;
  let dimEl = null;
  let currentCfg = null;
  let onVis = null;
  let onBlur = null;
  let onFocus = null;

  function pauseIfVideo() {
    if (mediaEl && mediaEl.tagName === "VIDEO") {
      try {
        mediaEl.pause();
      } catch {}
    }
  }

  function resumeIfVideo() {
    if (mediaEl && mediaEl.tagName === "VIDEO" && !document.hidden && document.hasFocus()) {
      try {
        mediaEl.play().catch?.(() => {});
      } catch {}
    }
  }

  function unbindPlaybackGuards() {
    if (onVis) document.removeEventListener("visibilitychange", onVis);
    if (onBlur) window.removeEventListener("blur", onBlur);
    if (onFocus) window.removeEventListener("focus", onFocus);
    onVis = onBlur = onFocus = null;
  }

  function bindPlaybackGuards() {
    unbindPlaybackGuards();
    onVis = () => (document.hidden ? pauseIfVideo() : resumeIfVideo());
    onBlur = () => pauseIfVideo();
    onFocus = () => resumeIfVideo();
    document.addEventListener("visibilitychange", onVis, { passive: true });
    window.addEventListener("blur", onBlur, { passive: true });
    window.addEventListener("focus", onFocus, { passive: true });
  }

  function applyVisualFilters(cfg) {
    if (!mediaEl || !dimEl) return;
    const opacity = Math.min(1, Math.max(0.05, Number(cfg.opacity ?? 0.28)));
    const blur = Math.min(24, Math.max(0, Number(cfg.blur ?? 4)));
    const dim = Math.min(0.85, Math.max(0, Number(cfg.dim ?? 0.35)));
    mediaEl.style.opacity = String(opacity);
    mediaEl.style.filter = blur > 0 ? `blur(${blur}px)` : "none";
    dimEl.style.opacity = String(dim);
  }

  function unmount() {
    pauseIfVideo();
    unbindPlaybackGuards();
    if (mediaEl && mediaEl.tagName === "VIDEO") {
      try {
        mediaEl.removeAttribute("src");
        mediaEl.load();
      } catch {}
    }
    mediaEl = null;
    dimEl = null;
    currentCfg = null;
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
  }

  function apply(cfg) {
    if (!cfg || !cfg.enabled) {
      unmount();
      return;
    }
    const src = cfg.kind === "image" ? cfg.dataUrl || cfg.streamUrl : cfg.streamUrl;
    if (!isAllowedWallpaperSource(src)) {
      ctx.log("warn", "已拦截非白名单壁纸来源");
      unmount();
      return;
    }

    const sameSource =
      slotHandle &&
      currentCfg &&
      currentCfg.kind === cfg.kind &&
      (currentCfg.dataUrl || currentCfg.streamUrl) === src;

    currentCfg = { ...cfg };
    if (sameSource) {
      applyVisualFilters(cfg);
      return;
    }

    unmount();
    currentCfg = { ...cfg };
    slotHandle = ctx.ui.registerSlot("overlay", ({ shadow, container }) => {
      const style = document.createElement("style");
      style.textContent = WALLPAPER_CSS;
      shadow.prepend(style);

      const root = document.createElement("div");
      root.className = "pw-wp-root";

      if (cfg.kind === "video") {
        const video = document.createElement("video");
        video.className = "pw-wp-media";
        video.src = src;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.autoplay = !document.hidden;
        video.preload = "metadata";
        mediaEl = video;
        bindPlaybackGuards();
      } else {
        const img = document.createElement("img");
        img.className = "pw-wp-media";
        img.src = src;
        img.alt = "";
        img.decoding = "async";
        mediaEl = img;
      }

      dimEl = document.createElement("div");
      dimEl.className = "pw-wp-dim";
      root.append(mediaEl, dimEl);
      container.replaceChildren(root);
      applyVisualFilters(cfg);

      return () => {
        pauseIfVideo();
        unbindPlaybackGuards();
      };
    });
  }

  return {
    apply,
    dispose: unmount,
  };
}
