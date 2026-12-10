// Prism Web 插件入口（实现标准 mount / update / unmount 生命周期）

import { createAmbientStageController } from "./ambient_stage.js";
import { createCompanionController } from "./companion.js";
import { createHomeWorkbenchController } from "./home_workbench.js";
import { createSidebarPartitionsController } from "./sidebar_partitions.js";
import { createTelemetryPanelController } from "./telemetry_panel.js";
import {
  PRISM_THEMES,
  THEME_ORDER,
  buildHostThemeVars,
  buildThemeVarsCss,
  resolveThemePreset,
} from "./themes.js";
import { createWallpaperController } from "./wallpaper.js";

const DEFAULT_CONFIG = Object.freeze({
  themePreset: "auto", // auto | obsidian | warm | crystal | alabaster
  opticalTheme: true,
  homeWorkbench: true,
  ambientCanvas: true,
  springMotion: true,
  companionEnabled: true,
  partitionsEnabled: true,
  wallpaper: {
    enabled: false,
    token: "",
    name: "",
    kind: "image",
    mime: "",
    streamUrl: "",
    dataUrl: "",
    opacity: 0.28,
    blur: 4,
    dim: 0.35,
  },
});

const ISLAND_BTN_CSS = `
  :host { all: initial; display: inline-flex; align-items: center; }
  * { box-sizing: border-box; }
  .pw-island-btn {
    appearance: none;
    height: 26px;
    width: 26px;
    padding: 0;
    border-radius: 999px;
    border: 1px solid var(--pw-border);
    background: var(--pw-accent-soft);
    color: var(--pw-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: var(--pw-highlight);
    transition: transform var(--pw-dur-fast) var(--pw-spring), border-color var(--pw-dur-fast) ease, background var(--pw-dur-fast) ease;
  }
  .pw-island-btn:hover {
    transform: translateY(-1px) scale(1.04);
    border-color: var(--pw-border-strong);
  }
  .pw-island-btn:active { transform: scale(0.95); }
  .pw-island-btn svg { width: 13px; height: 13px; }
  @media (prefers-reduced-motion: reduce) {
    .pw-island-btn { transition: none !important; }
  }
`;

const SETTINGS_CSS = `
  :host { all: initial; display: block; }
  * { box-sizing: border-box; }
  .pw-set {
    margin-top: 10px;
    padding: 12px 13px;
    border-radius: 14px;
    background: var(--pw-surface);
    border: 1px solid var(--pw-border);
    box-shadow: var(--pw-highlight);
    font: 12.5px/1.45 "Google Sans", "Inter", "Noto Sans CJK SC", system-ui, sans-serif;
    color: var(--pw-ink);
  }
  .pw-set-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  .pw-set-title {
    font-weight: 600;
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .pw-set-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--pw-accent);
  }
  .pw-swatches {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 10px;
  }
  .pw-swatch {
    appearance: none;
    border: 1px solid var(--pw-border);
    background: var(--pw-surface-elev);
    color: var(--pw-ink-sec);
    border-radius: 9px;
    padding: 5px 4px;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    transition: transform var(--pw-dur-fast) var(--pw-spring), border-color var(--pw-dur-fast) ease;
  }
  .pw-swatch:hover { transform: translateY(-1px); border-color: var(--pw-border-strong); }
  .pw-swatch[data-active="true"] {
    border-color: var(--pw-accent);
    color: var(--pw-ink);
    box-shadow: var(--pw-accent-glow);
  }
  .pw-chip-dots { display: flex; gap: 3px; }
  .pw-chip-dots i {
    width: 8px; height: 8px; border-radius: 50%; display: block;
    border: 1px solid rgba(128,128,128,0.28);
  }
  .pw-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 0;
    border-top: 1px solid var(--pw-border);
  }
  .pw-row label { font-size: 12px; color: var(--pw-ink-sec); cursor: pointer; }
  .pw-toggle {
    accent-color: var(--pw-accent);
    cursor: pointer;
  }
  .pw-btn {
    appearance: none;
    border: 1px solid var(--pw-border);
    background: var(--pw-surface-elev);
    color: var(--pw-ink);
    border-radius: 8px;
    padding: 4px 9px;
    font: inherit;
    font-size: 11.5px;
    cursor: pointer;
    transition: transform var(--pw-dur-fast) var(--pw-spring), border-color var(--pw-dur-fast) ease;
  }
  .pw-btn:hover { transform: translateY(-1px); border-color: var(--pw-border-strong); }
  .pw-sliders {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    padding-top: 6px;
  }
  .pw-slider-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 10.5px;
    color: var(--pw-ink-muted);
  }
  .pw-slider-item input[type="range"] {
    width: 100%;
    accent-color: var(--pw-accent);
  }
  .pw-wp-name {
    font-size: 11px;
    color: var(--pw-ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 160px;
  }
  @media (prefers-reduced-motion: reduce) {
    .pw-swatch, .pw-btn { transition: none !important; }
  }
`;

function mergeConfig(stored) {
  const s = stored && typeof stored === "object" ? stored : {};
  return {
    themePreset: typeof s.themePreset === "string" ? s.themePreset : DEFAULT_CONFIG.themePreset,
    opticalTheme: s.opticalTheme !== undefined ? Boolean(s.opticalTheme) : DEFAULT_CONFIG.opticalTheme,
    homeWorkbench: s.homeWorkbench !== undefined ? Boolean(s.homeWorkbench) : DEFAULT_CONFIG.homeWorkbench,
    ambientCanvas: s.ambientCanvas !== undefined ? Boolean(s.ambientCanvas) : DEFAULT_CONFIG.ambientCanvas,
    springMotion: s.springMotion !== undefined ? Boolean(s.springMotion) : DEFAULT_CONFIG.springMotion,
    companionEnabled:
      s.companionEnabled !== undefined ? Boolean(s.companionEnabled) : DEFAULT_CONFIG.companionEnabled,
    partitionsEnabled:
      s.partitionsEnabled !== undefined ? Boolean(s.partitionsEnabled) : DEFAULT_CONFIG.partitionsEnabled,
    wallpaper: {
      ...DEFAULT_CONFIG.wallpaper,
      ...(s.wallpaper && typeof s.wallpaper === "object" ? s.wallpaper : {}),
    },
  };
}

let runtime = null;

export async function mount(ctx) {
  let hostTheme = ctx.events.getHostSnapshot("host:theme") || "dark";
  let hostUsage = ctx.events.getHostSnapshot("host:usage") || null;
  let hostLayout = ctx.events.getHostSnapshot("host:layout") || null;
  let config = mergeConfig(await ctx.storage.get("config", "main", DEFAULT_CONFIG));

  const getPreset = () => resolveThemePreset(config.themePreset, hostTheme);
  const getMotion = () => Boolean(config.springMotion);

  const telemetry = createTelemetryPanelController({
    ctx,
    getPreset,
    getMotion,
    getHostUsage: () => hostUsage,
  });

  const ambient = createAmbientStageController({
    ctx,
    getPreset,
    getMotion,
  });

  const homeWorkbench = createHomeWorkbenchController({
    ctx,
    getPreset,
    getMotion,
    getHostUsage: () => hostUsage,
    onOpenFullModal: () => telemetry.open(),
  });

  const companion = createCompanionController({
    ctx,
    getPreset,
    getMotion,
    onOpenTelemetry: () => telemetry.open(),
    onPulse: (x, y, strength, color) => ambient.pulseAt(x, y, strength, color),
    onDisable: async () => {
      config = { ...config, companionEnabled: false };
      await ctx.storage.set("config", "main", config);
      renderSettings();
    },
  });

  const wallpaper = createWallpaperController({ ctx, getPreset });

  const partitions = createSidebarPartitionsController({
    ctx,
    getPreset,
    getMotion,
  });

  let islandSlot = null;
  let islandStyle = null;
  let settingsSlot = null;
  let settingsStyle = null;

  function applyThemeEverywhere() {
    const preset = getPreset();
    ctx.ui.setHostThemeVars(
      buildHostThemeVars(preset, {
        opticalTheme: config.opticalTheme,
        springMotion: config.springMotion,
      })
    );
    if (islandStyle) {
      islandStyle.textContent = `${buildThemeVarsCss(preset, { springMotion: config.springMotion })}\n${ISLAND_BTN_CSS}`;
    }
    if (settingsStyle) {
      settingsStyle.textContent = `${buildThemeVarsCss(preset, { springMotion: config.springMotion })}\n${SETTINGS_CSS}`;
    }
    ambient.refreshTheme();
    homeWorkbench.refreshTheme();
    telemetry.refreshTheme();
    companion.refreshTheme();
    wallpaper.refreshTheme();
    partitions.refreshTheme();
  }

  function applyAllFeatures() {
    applyThemeEverywhere();
    ambient.setEnabled(config.ambientCanvas);
    homeWorkbench.setEnabled(config.homeWorkbench);
    companion.setEnabled(config.companionEnabled);
    partitions.setEnabled(config.partitionsEnabled);
    wallpaper.apply(config.wallpaper);
    if (hostLayout) {
      ambient.updateLayout(hostLayout);
      homeWorkbench.updateLayout(hostLayout);
      companion.updateLayout(hostLayout);
      wallpaper.updateLayout(hostLayout);
    }
  }

  async function saveConfig(next) {
    config = mergeConfig(next);
    await ctx.storage.set("config", "main", config);
    applyAllFeatures();
    renderSettings();
  }

  // 1. 浮岛插槽：遥测仪表盘快捷按钮
  islandSlot = ctx.ui.registerSlot("island", ({ shadow, container }) => {
    islandStyle = document.createElement("style");
    shadow.prepend(islandStyle);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pw-island-btn pw-scope";
    btn.title = ctx.i18n.t("prism.island.openTelemetry");
    btn.setAttribute("aria-label", ctx.i18n.t("prism.island.openTelemetry"));
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 22 19 2 19"></polygon><line x1="12" y1="2" x2="12" y2="19"></line></svg>`;
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      telemetry.open();
    });
    container.replaceChildren(btn);
    return () => {
      islandStyle = null;
    };
  });

  // 2. 设置插槽：光学配色、反重力工作台、动态画布、弹簧动效、像素伙伴、壁纸与分区开关
  function renderSettings() {
    if (!settingsSlot) return;
    const { shadow, container } = settingsSlot;
    const t = ctx.i18n.t;
    if (!settingsStyle) {
      settingsStyle = document.createElement("style");
      shadow.prepend(settingsStyle);
    }
    settingsStyle.textContent = `${buildThemeVarsCss(getPreset(), { springMotion: config.springMotion })}\n${SETTINGS_CSS}`;

    const root = document.createElement("div");
    root.className = "pw-set pw-scope";

    const head = document.createElement("div");
    head.className = "pw-set-head";
    head.innerHTML = `<span class="pw-set-title"><span class="pw-set-dot"></span>Prism Web</span>`;
    const openDashBtn = document.createElement("button");
    openDashBtn.type = "button";
    openDashBtn.className = "pw-btn";
    openDashBtn.textContent = t("prism.settings.openTelemetry");
    openDashBtn.addEventListener("click", () => telemetry.open());
    head.append(openDashBtn);

    // 4 套主题 + 自动跟随
    const swatches = document.createElement("div");
    swatches.className = "pw-swatches";
    const options = [
      { id: "auto", label: t("prism.theme.auto"), dots: ["#09090B", "#F4F7FB", "#8B7CF6"] },
      ...THEME_ORDER.map((id) => ({
        id,
        label: t(PRISM_THEMES[id].labelKey),
        dots: PRISM_THEMES[id].swatch,
      })),
    ];
    for (const opt of options) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pw-swatch";
      b.setAttribute("data-active", String(config.themePreset === opt.id));
      b.innerHTML = `<span class="pw-chip-dots">${opt.dots
        .map((c) => `<i style="background:${c}"></i>`)
        .join("")}</span><span>${opt.label}</span>`;
      b.addEventListener("click", () => saveConfig({ ...config, themePreset: opt.id }));
      swatches.append(b);
    }

    const addToggleRow = (labelText, checked, onChange) => {
      const row = document.createElement("div");
      row.className = "pw-row";
      const lbl = document.createElement("label");
      lbl.textContent = labelText;
      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "pw-toggle";
      input.checked = Boolean(checked);
      input.addEventListener("change", () => onChange(input.checked));
      lbl.addEventListener("click", () => {
        input.checked = !input.checked;
        onChange(input.checked);
      });
      row.append(lbl, input);
      return row;
    };

    const rowOptical = addToggleRow(t("prism.settings.opticalTheme"), config.opticalTheme, (v) =>
      saveConfig({ ...config, opticalTheme: v })
    );
    const rowHome = addToggleRow(t("prism.settings.homeWorkbench"), config.homeWorkbench, (v) =>
      saveConfig({ ...config, homeWorkbench: v })
    );
    const rowAmbient = addToggleRow(t("prism.settings.ambientCanvas"), config.ambientCanvas, (v) =>
      saveConfig({ ...config, ambientCanvas: v })
    );
    const rowSpring = addToggleRow(t("prism.settings.springMotion"), config.springMotion, (v) =>
      saveConfig({ ...config, springMotion: v })
    );
    const rowPet = addToggleRow(t("prism.settings.companion"), config.companionEnabled, (v) =>
      saveConfig({ ...config, companionEnabled: v })
    );
    const rowPart = addToggleRow(t("prism.settings.partitions"), config.partitionsEnabled, (v) =>
      saveConfig({ ...config, partitionsEnabled: v })
    );

    // 壁纸控制行
    const wpRow = document.createElement("div");
    wpRow.className = "pw-row";
    const wpLeft = document.createElement("div");
    wpLeft.innerHTML = `<div>${t("prism.settings.wallpaper")}</div><div class="pw-wp-name">${
      config.wallpaper.enabled && config.wallpaper.name ? config.wallpaper.name : t("prism.settings.wallpaperNone")
    }</div>`;
    const wpActs = document.createElement("div");
    wpActs.style.display = "flex";
    wpActs.style.gap = "5px";

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "pw-btn";
    pickBtn.textContent = t("prism.settings.wallpaperPick");
    pickBtn.addEventListener("click", async () => {
      try {
        const res = await ctx.transport.call("wallpaper.pick", {});
        if (!res || res.cancelled) return;
        await saveConfig({
          ...config,
          wallpaper: {
            ...config.wallpaper,
            enabled: true,
            token: res.token || "",
            name: res.name || "",
            kind: res.kind || "image",
            mime: res.mime || "",
            streamUrl: res.streamUrl || "",
            dataUrl: res.dataUrl || "",
          },
        });
      } catch (err) {
        ctx.log("warn", "选择本地壁纸失败:", err);
      }
    });
    wpActs.append(pickBtn);

    if (config.wallpaper.enabled) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "pw-btn";
      clearBtn.textContent = t("prism.settings.wallpaperClear");
      clearBtn.addEventListener("click", async () => {
        try {
          await ctx.transport.call("wallpaper.clear", {});
        } catch {}
        await saveConfig({
          ...config,
          wallpaper: { ...DEFAULT_CONFIG.wallpaper },
        });
      });
      wpActs.append(clearBtn);
    }
    wpRow.append(wpLeft, wpActs);

    root.append(head, swatches, rowOptical, rowHome, rowAmbient, rowSpring, rowPet, rowPart, wpRow);

    if (config.wallpaper.enabled) {
      const sliders = document.createElement("div");
      sliders.className = "pw-sliders";
      const makeSlider = (label, min, max, step, val, onInput) => {
        const box = document.createElement("label");
        box.className = "pw-slider-item";
        const span = document.createElement("span");
        span.textContent = label;
        const inp = document.createElement("input");
        inp.type = "range";
        inp.min = String(min);
        inp.max = String(max);
        inp.step = String(step);
        inp.value = String(val);
        inp.addEventListener("input", () => onInput(Number(inp.value)));
        box.append(span, inp);
        return box;
      };
      sliders.append(
        makeSlider(t("prism.settings.opacity"), 0.05, 1, 0.05, config.wallpaper.opacity, (v) =>
          saveConfig({ ...config, wallpaper: { ...config.wallpaper, opacity: v } })
        ),
        makeSlider(t("prism.settings.blur"), 0, 24, 1, config.wallpaper.blur, (v) =>
          saveConfig({ ...config, wallpaper: { ...config.wallpaper, blur: v } })
        ),
        makeSlider(t("prism.settings.dim"), 0, 0.85, 0.05, config.wallpaper.dim, (v) =>
          saveConfig({ ...config, wallpaper: { ...config.wallpaper, dim: v } })
        )
      );
      root.append(sliders);
    }

    container.replaceChildren(root);
  }

  settingsSlot = ctx.ui.registerSlot("settings", () => {
    return () => {
      settingsStyle = null;
    };
  });

  // 订阅宿主事件
  ctx.events.on("host:theme", (nextTheme) => {
    hostTheme = nextTheme === "light" ? "light" : "dark";
    applyThemeEverywhere();
  });

  ctx.events.on("host:layout", (nextLayout) => {
    hostLayout = nextLayout || null;
    ambient.updateLayout(hostLayout);
    homeWorkbench.updateLayout(hostLayout);
    companion.updateLayout(hostLayout);
    wallpaper.updateLayout(hostLayout);
  });

  ctx.events.on("host:usage", (nextUsage) => {
    hostUsage = nextUsage;
    homeWorkbench.refreshTheme();
    if (telemetry.isOpen()) telemetry.refreshTheme();
  });

  ctx.events.on("host:tasks", (detail) => {
    const running = Array.isArray(detail?.running) ? detail.running : [];
    const isBusy = running.length > 0;
    companion.setBusy(isBusy);
    ambient.setBusy(isBusy);
  });

  ctx.events.on("host:sidebar-chats", (chatsMap) => {
    partitions.updateKnownChats(chatsMap);
  });

  ctx.i18n.onChange(() => {
    renderSettings();
    homeWorkbench.refreshTheme();
    telemetry.refreshTheme();
    partitions.refreshTheme();
  });

  runtime = {
    async update(_ctx, patch) {
      if (patch?.namespace === "config") {
        config = mergeConfig(patch.value?.main ?? (await ctx.storage.get("config", "main", DEFAULT_CONFIG)));
        applyAllFeatures();
        renderSettings();
      } else if (patch?.namespace === "partitions") {
        await partitions.reload();
      }
    },
    dispose() {
      ambient.dispose();
      homeWorkbench.dispose();
      telemetry.dispose();
      companion.dispose();
      wallpaper.dispose();
      partitions.dispose();
      islandSlot?.dispose();
      settingsSlot?.dispose();
      ctx.ui.setHostThemeVars(null);
    },
  };

  applyAllFeatures();
  renderSettings();
}

export async function update(ctx, patch) {
  if (runtime) await runtime.update(ctx, patch);
}

export async function unmount() {
  if (runtime) {
    runtime.dispose();
    runtime = null;
  }
}

export default { mount, update, unmount };
