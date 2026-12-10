// Prism Web 光学主题系统（4 套配色：2 暗 2 亮 + 阻尼弹簧曲线 + prefers-reduced-motion）
//
// 配色参数对齐 Obsidian Prism 视觉基调（原创 CSS 变量实现）：
// - obsidian  (Obsidian Dark):    侧栏 #09090B / 画布 #0E0E11，冷曜石紫调高对比
// - warm      (Warm Charcoal):    侧栏 #10100F / 画布 #141413，暖炭黑低蓝光
// - crystal   (Daylight Crystal): 侧栏 #E8EEF6 / 画布 #F4F7FB，冷石板蓝日间
// - alabaster (Warm Alabaster):   侧栏 #EBE6DC / 画布 #F6F4EE，暖纸感日间

export const PRISM_THEMES = Object.freeze({
  obsidian: Object.freeze({
    id: "obsidian",
    kind: "dark",
    labelKey: "prism.theme.obsidian",
    fallbackLabel: "Obsidian Dark",
    swatch: ["#09090B", "#0E0E11", "#8B7CF6"],
    vars: {
      "--pw-sidebar": "#09090B",
      "--pw-canvas": "#0E0E11",
      "--pw-surface": "rgba(18, 18, 24, 0.86)",
      "--pw-surface-elev": "rgba(26, 26, 36, 0.92)",
      "--pw-surface-hover": "rgba(139, 124, 246, 0.11)",
      "--pw-border": "rgba(255, 255, 255, 0.085)",
      "--pw-border-strong": "rgba(167, 154, 255, 0.24)",
      "--pw-highlight": "inset 0 1px 0 rgba(255, 255, 255, 0.09)",
      "--pw-ink": "#F2F3F8",
      "--pw-ink-sec": "#A9B0C4",
      "--pw-ink-muted": "#72798E",
      "--pw-accent": "#8B7CF6",
      "--pw-accent-soft": "rgba(139, 124, 246, 0.16)",
      "--pw-accent-glow": "0 0 0 1px rgba(139, 124, 246, 0.28), 0 8px 24px -8px rgba(88, 70, 229, 0.35)",
      "--pw-shadow": "0 20px 48px -14px rgba(0, 0, 0, 0.72), 0 2px 10px rgba(0, 0, 0, 0.36)",
      "--pw-heat-0": "rgba(255, 255, 255, 0.055)",
      "--pw-heat-1": "rgba(139, 124, 246, 0.26)",
      "--pw-heat-2": "rgba(139, 124, 246, 0.48)",
      "--pw-heat-3": "rgba(155, 138, 255, 0.72)",
      "--pw-heat-4": "#B4A5FF",
      "--pw-ok": "#6FD8A0",
      "--pw-warn": "#F5C96E",
      "--pw-danger": "#F48C84",
    },
    hostVars: {
      "--gb-opt-bg": "rgba(14, 14, 17, 0.90)",
      "--gb-opt-bg-grad": "linear-gradient(180deg, rgba(22, 22, 30, 0.94) 0%, rgba(12, 12, 16, 0.96) 100%)",
      "--gb-opt-bg-deep": "#09090B",
      "--gb-opt-bg-elev": "rgba(26, 26, 36, 0.92)",
      "--gb-opt-bg-hover": "rgba(139, 124, 246, 0.12)",
      "--gb-opt-border": "rgba(255, 255, 255, 0.085)",
      "--gb-opt-border-strong": "rgba(167, 154, 255, 0.24)",
      "--gb-opt-highlight": "inset 0 1px 0 rgba(255, 255, 255, 0.095)",
      "--gb-opt-accent": "#8B7CF6",
      "--gb-opt-accent-soft": "rgba(139, 124, 246, 0.16)",
      "--gb-opt-ink": "#F2F3F8",
      "--gb-opt-ink-dim": "#9DA4B8",
      "--gb-opt-shadow": "0 18px 42px -12px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(139, 124, 246, 0.10)",
    },
  }),

  warm: Object.freeze({
    id: "warm",
    kind: "dark",
    labelKey: "prism.theme.warm",
    fallbackLabel: "Warm Charcoal",
    swatch: ["#10100F", "#141413", "#C9A27A"],
    vars: {
      "--pw-sidebar": "#10100F",
      "--pw-canvas": "#141413",
      "--pw-surface": "rgba(24, 23, 21, 0.88)",
      "--pw-surface-elev": "rgba(33, 31, 28, 0.94)",
      "--pw-surface-hover": "rgba(201, 162, 122, 0.12)",
      "--pw-border": "rgba(255, 248, 236, 0.085)",
      "--pw-border-strong": "rgba(212, 173, 132, 0.25)",
      "--pw-highlight": "inset 0 1px 0 rgba(255, 248, 236, 0.08)",
      "--pw-ink": "#F3EFE8",
      "--pw-ink-sec": "#BCB5A8",
      "--pw-ink-muted": "#878074",
      "--pw-accent": "#C9A27A",
      "--pw-accent-soft": "rgba(201, 162, 122, 0.16)",
      "--pw-accent-glow": "0 0 0 1px rgba(201, 162, 122, 0.28), 0 8px 24px -8px rgba(180, 130, 82, 0.28)",
      "--pw-shadow": "0 20px 46px -14px rgba(0, 0, 0, 0.68), 0 2px 10px rgba(0, 0, 0, 0.32)",
      "--pw-heat-0": "rgba(255, 248, 236, 0.055)",
      "--pw-heat-1": "rgba(201, 162, 122, 0.26)",
      "--pw-heat-2": "rgba(201, 162, 122, 0.48)",
      "--pw-heat-3": "rgba(218, 179, 138, 0.72)",
      "--pw-heat-4": "#E5C39C",
      "--pw-ok": "#7BD4A4",
      "--pw-warn": "#F2C672",
      "--pw-danger": "#EC8B82",
    },
    hostVars: {
      "--gb-opt-bg": "rgba(20, 20, 19, 0.92)",
      "--gb-opt-bg-grad": "linear-gradient(180deg, rgba(28, 27, 25, 0.95) 0%, rgba(16, 16, 15, 0.97) 100%)",
      "--gb-opt-bg-deep": "#10100F",
      "--gb-opt-bg-elev": "rgba(33, 31, 28, 0.94)",
      "--gb-opt-bg-hover": "rgba(201, 162, 122, 0.12)",
      "--gb-opt-border": "rgba(255, 248, 236, 0.085)",
      "--gb-opt-border-strong": "rgba(212, 173, 132, 0.25)",
      "--gb-opt-highlight": "inset 0 1px 0 rgba(255, 248, 236, 0.085)",
      "--gb-opt-accent": "#C9A27A",
      "--gb-opt-accent-soft": "rgba(201, 162, 122, 0.16)",
      "--gb-opt-ink": "#F3EFE8",
      "--gb-opt-ink-dim": "#AFA89B",
      "--gb-opt-shadow": "0 18px 40px -12px rgba(0, 0, 0, 0.66), 0 0 0 1px rgba(201, 162, 122, 0.10)",
    },
  }),

  crystal: Object.freeze({
    id: "crystal",
    kind: "light",
    labelKey: "prism.theme.crystal",
    fallbackLabel: "Daylight Crystal",
    swatch: ["#E8EEF6", "#F4F7FB", "#5B6BE6"],
    vars: {
      "--pw-sidebar": "#E8EEF6",
      "--pw-canvas": "#F4F7FB",
      "--pw-surface": "rgba(244, 247, 251, 0.86)",
      "--pw-surface-elev": "rgba(255, 255, 255, 0.92)",
      "--pw-surface-hover": "rgba(91, 107, 230, 0.09)",
      "--pw-border": "rgba(26, 42, 74, 0.10)",
      "--pw-border-strong": "rgba(91, 107, 230, 0.28)",
      "--pw-highlight": "inset 0 1px 0 rgba(255, 255, 255, 0.92)",
      "--pw-ink": "#151C2C",
      "--pw-ink-sec": "#47536B",
      "--pw-ink-muted": "#72809B",
      "--pw-accent": "#5B6BE6",
      "--pw-accent-soft": "rgba(91, 107, 230, 0.12)",
      "--pw-accent-glow": "0 0 0 1px rgba(91, 107, 230, 0.24), 0 10px 24px -10px rgba(72, 92, 224, 0.24)",
      "--pw-shadow": "0 18px 42px -14px rgba(18, 32, 64, 0.18), 0 2px 8px rgba(18, 32, 64, 0.06)",
      "--pw-heat-0": "rgba(26, 42, 74, 0.065)",
      "--pw-heat-1": "rgba(91, 107, 230, 0.24)",
      "--pw-heat-2": "rgba(91, 107, 230, 0.46)",
      "--pw-heat-3": "rgba(91, 107, 230, 0.72)",
      "--pw-heat-4": "#4353D6",
      "--pw-ok": "#1B7A4B",
      "--pw-warn": "#A05C08",
      "--pw-danger": "#C6352E",
    },
    hostVars: {
      "--gb-opt-bg": "rgba(244, 247, 251, 0.92)",
      "--gb-opt-bg-grad": "linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(232, 238, 246, 0.94) 100%)",
      "--gb-opt-bg-deep": "#E8EEF6",
      "--gb-opt-bg-elev": "rgba(255, 255, 255, 0.95)",
      "--gb-opt-bg-hover": "rgba(91, 107, 230, 0.09)",
      "--gb-opt-border": "rgba(26, 42, 74, 0.10)",
      "--gb-opt-border-strong": "rgba(91, 107, 230, 0.26)",
      "--gb-opt-highlight": "inset 0 1px 0 rgba(255, 255, 255, 0.95)",
      "--gb-opt-accent": "#5B6BE6",
      "--gb-opt-accent-soft": "rgba(91, 107, 230, 0.12)",
      "--gb-opt-ink": "#151C2C",
      "--gb-opt-ink-dim": "#52607A",
      "--gb-opt-shadow": "0 14px 34px -12px rgba(18, 32, 64, 0.16), 0 0 0 1px rgba(91, 107, 230, 0.10)",
    },
  }),

  alabaster: Object.freeze({
    id: "alabaster",
    kind: "light",
    labelKey: "prism.theme.alabaster",
    fallbackLabel: "Warm Alabaster",
    swatch: ["#EBE6DC", "#F6F4EE", "#7C64B8"],
    vars: {
      "--pw-sidebar": "#EBE6DC",
      "--pw-canvas": "#F6F4EE",
      "--pw-surface": "rgba(246, 244, 238, 0.88)",
      "--pw-surface-elev": "rgba(255, 254, 250, 0.94)",
      "--pw-surface-hover": "rgba(124, 100, 184, 0.09)",
      "--pw-border": "rgba(56, 46, 34, 0.10)",
      "--pw-border-strong": "rgba(124, 100, 184, 0.26)",
      "--pw-highlight": "inset 0 1px 0 rgba(255, 254, 250, 0.92)",
      "--pw-ink": "#211D18",
      "--pw-ink-sec": "#574F44",
      "--pw-ink-muted": "#82786A",
      "--pw-accent": "#7C64B8",
      "--pw-accent-soft": "rgba(124, 100, 184, 0.12)",
      "--pw-accent-glow": "0 0 0 1px rgba(124, 100, 184, 0.22), 0 10px 24px -10px rgba(105, 82, 166, 0.22)",
      "--pw-shadow": "0 18px 40px -14px rgba(48, 38, 24, 0.16), 0 2px 8px rgba(48, 38, 24, 0.06)",
      "--pw-heat-0": "rgba(56, 46, 34, 0.07)",
      "--pw-heat-1": "rgba(124, 100, 184, 0.24)",
      "--pw-heat-2": "rgba(124, 100, 184, 0.46)",
      "--pw-heat-3": "rgba(124, 100, 184, 0.72)",
      "--pw-heat-4": "#6148A3",
      "--pw-ok": "#1F7A4D",
      "--pw-warn": "#9F5D0A",
      "--pw-danger": "#C0392B",
    },
    hostVars: {
      "--gb-opt-bg": "rgba(246, 244, 238, 0.93)",
      "--gb-opt-bg-grad": "linear-gradient(180deg, rgba(255, 254, 250, 0.96) 0%, rgba(235, 230, 220, 0.95) 100%)",
      "--gb-opt-bg-deep": "#EBE6DC",
      "--gb-opt-bg-elev": "rgba(255, 254, 250, 0.95)",
      "--gb-opt-bg-hover": "rgba(124, 100, 184, 0.09)",
      "--gb-opt-border": "rgba(56, 46, 34, 0.10)",
      "--gb-opt-border-strong": "rgba(124, 100, 184, 0.25)",
      "--gb-opt-highlight": "inset 0 1px 0 rgba(255, 254, 250, 0.95)",
      "--gb-opt-accent": "#7C64B8",
      "--gb-opt-accent-soft": "rgba(124, 100, 184, 0.12)",
      "--gb-opt-ink": "#211D18",
      "--gb-opt-ink-dim": "#635A4E",
      "--gb-opt-shadow": "0 14px 32px -12px rgba(48, 38, 24, 0.14), 0 0 0 1px rgba(124, 100, 184, 0.10)",
    },
  }),
});

export const THEME_ORDER = Object.freeze(["obsidian", "warm", "crystal", "alabaster"]);

/**
 * 解析最终生效的主题预设（支持 auto 跟随宿主明暗）。
 */
export function resolveThemePreset(pref, hostTheme = "dark") {
  if (pref && PRISM_THEMES[pref]) return PRISM_THEMES[pref];
  return hostTheme === "light" ? PRISM_THEMES.crystal : PRISM_THEMES.obsidian;
}

/**
 * 将主题变量序列化为内联 CSS 变量块（仅作用于插件 Shadow DOM 内部）。
 */
export function buildThemeVarsCss(preset, { springMotion = true } = {}) {
  const lines = Object.entries(preset.vars).map(([k, v]) => `  ${k}: ${v};`);
  lines.push(
    `  --pw-spring: ${springMotion ? "cubic-bezier(0.22, 1.18, 0.36, 1)" : "linear"};`,
    `  --pw-spring-soft: ${springMotion ? "cubic-bezier(0.16, 1, 0.3, 1)" : "linear"};`,
    `  --pw-dur: ${springMotion ? "260ms" : "0ms"};`,
    `  --pw-dur-fast: ${springMotion ? "180ms" : "0ms"};`
  );
  return `:host, .pw-scope {\n${lines.join("\n")}\n}\n@media (prefers-reduced-motion: reduce) {\n  :host, .pw-scope {\n    --pw-dur: 0ms;\n    --pw-dur-fast: 0ms;\n  }\n}`;
}

/**
 * 生成发往宿主（浮岛/副岛/侧栏置顶归档）的光学 CSS 变量映射。
 */
export function buildHostThemeVars(preset, { opticalTheme = true, springMotion = true } = {}) {
  if (!opticalTheme) return null;
  return {
    ...preset.hostVars,
    "--gb-opt-spring": springMotion ? "cubic-bezier(0.22, 1.18, 0.36, 1)" : "linear",
    "--gb-opt-dur": springMotion ? "240ms" : "0ms",
  };
}
