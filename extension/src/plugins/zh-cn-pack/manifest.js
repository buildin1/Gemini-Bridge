// zh-cn-pack 插件清单：Gemini 网页界面简体中文汉化包（严格排除聊天正文区）

export const ZH_CN_PACK_MANIFEST = Object.freeze({
  id: "zh-cn-pack",
  version: "1.0.0",
  name: "界面汉化包",
  description: "将 Gemini 网页侧栏、菜单、设置、提示条与输入框控件汉化为简体中文（严格排除聊天正文区，关闭后 100% 还原）。",
  defaultEnabled: true,
  slots: ["settings"],
  permissions: ["storage", "events"],
  transportOps: [],
  entry: "plugins/zh-cn-pack/index.js",
});

export default ZH_CN_PACK_MANIFEST;
