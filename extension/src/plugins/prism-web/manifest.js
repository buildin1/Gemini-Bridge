// prism-web 插件清单（参考 Obsidian Prism 视觉语言原创实现，无 GPL 源码复制）

export const PRISM_WEB_MANIFEST = Object.freeze({
  id: "prism-web",
  version: "1.0.0",
  name: "Prism Web",
  description: "光学分层主题、阻尼弹簧动效、遥测热力图面板、像素伙伴、本机壁纸与侧栏三级项目分区。",
  defaultEnabled: true,
  slots: ["island", "sidebar", "overlay", "settings"],
  permissions: ["storage", "events", "transport", "wallpaper"],
  transportOps: ["usage.telemetry", "usage.query", "wallpaper.pick", "wallpaper.clear"],
  entry: "plugins/prism-web/index.js",
});

export default PRISM_WEB_MANIFEST;
