// skill-injector 插件清单：每次注入 @Gemini Bridge 时同步挂载已配置的 @技能（Skill）

export const SKILL_INJECTOR_MANIFEST = Object.freeze({
  id: "skill-injector",
  version: "1.0.0",
  name: "技能自动注入",
  description:
    "在每次注入 @Gemini Bridge 时自动追加已配置的 @技能（Skill），防止长对话上下文压缩后模型遗忘技能规范。",
  defaultEnabled: true,
  slots: ["settings"],
  permissions: ["storage", "events"],
  transportOps: [],
  entry: "plugins/skill-injector/index.js",
});

export default SKILL_INJECTOR_MANIFEST;
