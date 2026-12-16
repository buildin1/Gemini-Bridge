// 插件宿主与 prism-web 最小单测（零外部依赖，直接 node extension/test_plugin_host.mjs 运行）

import assert from "node:assert/strict";
import { compareSemver, createPluginHost, validateManifest } from "./src/plugin_host.js";
import { PRISM_WEB_MANIFEST } from "./src/plugins/prism-web/manifest.js";
import { SKILL_INJECTOR_MANIFEST } from "./src/plugins/skill-injector/manifest.js";
import { normalizeSkillList, normalizeSkillName, parseSkillInput } from "./src/plugins/skill-injector/index.js";
import { compareReleaseVersion } from "./src/version_utils.js";
import { PRISM_THEMES, buildHostThemeVars, resolveThemePreset } from "./src/plugins/prism-web/themes.js";
import { isAllowedWallpaperSource } from "./src/plugins/prism-web/wallpaper.js";

// 极简内存 DOM Mock，用于验证 Shadow DOM 隔离、data-plugin 属性与卸载清理
function createFakeDocument() {
  function makeNode(tag) {
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: String(tag).toUpperCase(),
      className: "",
      style: {
        _map: new Map(),
        setProperty(k, v) { this._map.set(k, v); },
        removeProperty(k) { this._map.delete(k); },
      },
      children,
      parentNode: null,
      shadowRoot: null,
      get childElementCount() { return children.length; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(child) {
        if (child.parentNode) child.remove();
        child.parentNode = node;
        children.push(child);
        return child;
      },
      prepend(child) {
        if (child.parentNode) child.remove();
        child.parentNode = node;
        children.unshift(child);
      },
      replaceChildren(...next) {
        children.length = 0;
        for (const c of next) this.appendChild(c);
      },
      remove() {
        if (!node.parentNode) return;
        const arr = node.parentNode.children;
        const idx = arr.indexOf(node);
        if (idx >= 0) arr.splice(idx, 1);
        node.parentNode = null;
      },
      attachShadow({ mode }) {
        const sr = makeNode("#shadow-root");
        sr.mode = mode;
        node.shadowRoot = sr;
        return sr;
      },
    };
    return node;
  }
  const documentElement = makeNode("html");
  return {
    documentElement,
    createElement: (tag) => makeNode(tag),
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log("=== Plugin Host & Prism Web Unit Tests ===");

await test("1. manifest 校验与版本比较", () => {
  const okRes = validateManifest(PRISM_WEB_MANIFEST);
  assert.equal(okRes.ok, true, "prism-web manifest 应通过校验");
  assert.equal(okRes.manifest.id, "prism-web");

  const badRes = validateManifest({
    id: "Bad ID!",
    version: "not-semver",
    name: "",
    description: "",
    defaultEnabled: "yes",
    slots: ["unknown-slot"],
    permissions: ["root"],
    entry: "",
  });
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.length >= 6);

  assert.equal(compareSemver("1.2.0", "1.1.9"), 1);
  assert.equal(compareSemver("1.0.0", "1.0.0"), 0);
  assert.equal(compareSemver("1.0.0-beta.1", "1.0.0"), -1);
});

await test("2. 注册表 id 去重与高版本覆盖", () => {
  const doc = createFakeDocument();
  const host = createPluginHost({ document: doc });
  const m1 = {
    id: "demo-plug",
    version: "1.0.0",
    name: "Demo",
    description: "v1",
    defaultEnabled: false,
    slots: ["island"],
    permissions: ["storage"],
    entry: () => ({ mount() {} }),
  };
  assert.equal(host.registerPlugin(m1).ok, true);
  assert.equal(host.registerPlugin({ ...m1, version: "1.0.0" }).ok, false, "同版本重复 id 应被拒绝");
  assert.equal(host.registerPlugin({ ...m1, version: "0.9.0" }).ok, false, "低版本重复 id 应被拒绝");
  assert.equal(host.registerPlugin({ ...m1, version: "1.1.0" }).ok, true, "高版本应允许升级替换");
  assert.equal(host.listPlugins().find((p) => p.id === "demo-plug").version, "1.1.0");
});

await test("3. 完整生命周期 mount -> update -> unmount 与 Shadow DOM 清理", async () => {
  const doc = createFakeDocument();
  const islandAnchor = doc.createElement("span");
  let themeVarsSeen = null;
  const host = createPluginHost({
    document: doc,
    onHostThemeVars: (vars) => { themeVarsSeen = vars; },
    transportCall: async (op, params) => ({ op, params }),
  });
  host.provideSlotAnchor("island", islandAnchor);

  const events = [];
  host.registerPlugin(
    {
      id: "life-plug",
      version: "1.0.0",
      name: "Lifecycle",
      description: "Lifecycle test",
      defaultEnabled: true,
      slots: ["island"],
      permissions: ["storage", "events", "transport"],
      transportOps: ["usage.telemetry"],
      entry: "virtual",
    },
    {
      impl: {
        async mount(ctx) {
          events.push("mount");
          ctx.ui.registerSlot("island", ({ hostEl, container }) => {
            assert.equal(hostEl.getAttribute("data-plugin"), "life-plug");
            container.appendChild(doc.createElement("button"));
            return () => events.push("slot-cleanup");
          });
          ctx.ui.setHostThemeVars({ "--gb-opt-accent": "#8B7CF6", "--evil-var": "red" });
          const res = await ctx.transport.call("usage.telemetry", { days: 30 });
          assert.equal(res.op, "usage.telemetry");
          await assert.rejects(() => ctx.transport.call("calls.stop", {}), /白名单/);
          await ctx.storage.set("cfg", "k", 42);
          assert.equal(await ctx.storage.get("cfg", "k"), 42);
        },
        update(_ctx, patch) {
          events.push(`update:${patch?.namespace}`);
        },
        unmount() {
          events.push("unmount");
        },
      },
    }
  );

  await host.start();
  assert.equal(islandAnchor.childElementCount, 1);
  assert.deepEqual(themeVarsSeen, { "--gb-opt-accent": "#8B7CF6" }, "非白名单 CSS 变量应被过滤");

  await host.setPluginEnabled("life-plug", false);
  assert.equal(islandAnchor.childElementCount, 0, "卸载后 Shadow host 必须完全移除");
  assert.deepEqual(themeVarsSeen, {}, "卸载后宿主主题变量必须清空");
  assert.ok(events.includes("mount") && events.includes("unmount") && events.includes("slot-cleanup"));
});

await test("4. 错误隔离：抛错插件自动禁用，不影响健康插件", async () => {
  const doc = createFakeDocument();
  const host = createPluginHost({ document: doc });

  let healthyMounted = false;
  host.registerPlugin(
    {
      id: "bad-plug",
      version: "1.0.0",
      name: "Bad",
      description: "Throws in mount",
      defaultEnabled: true,
      slots: ["overlay"],
      permissions: ["events"],
      entry: "virtual",
    },
    {
      impl: {
        mount() {
          throw new Error("boom-from-plugin");
        },
      },
    }
  );
  host.registerPlugin(
    {
      id: "good-plug",
      version: "1.0.0",
      name: "Good",
      description: "Healthy plugin",
      defaultEnabled: true,
      slots: ["overlay"],
      permissions: ["events"],
      entry: "virtual",
    },
    {
      impl: {
        mount() {
          healthyMounted = true;
        },
      },
    }
  );

  await host.start();
  const list = host.listPlugins();
  const bad = list.find((p) => p.id === "bad-plug");
  const good = list.find((p) => p.id === "good-plug");
  assert.equal(bad.status, "error");
  assert.equal(bad.enabled, false);
  assert.match(bad.lastError, /boom-from-plugin/);
  assert.equal(good.status, "mounted");
  assert.equal(healthyMounted, true);
  assert.ok(host.getLogs().some((l) => l.pluginId === "bad-plug" && l.level === "error"));
});

await test("5. Prism Web 主题预设与壁纸白名单安全校验", () => {
  assert.equal(Object.keys(PRISM_THEMES).length, 4);
  assert.equal(resolveThemePreset("auto", "dark").id, "obsidian");
  assert.equal(resolveThemePreset("auto", "light").id, "crystal");
  const hostVars = buildHostThemeVars(PRISM_THEMES.obsidian, { opticalTheme: true, springMotion: true });
  assert.ok(hostVars["--gb-opt-accent"]);
  assert.equal(buildHostThemeVars(PRISM_THEMES.obsidian, { opticalTheme: false }), null);

  assert.equal(isAllowedWallpaperSource("http://127.0.0.1:47645/wallpaper/abcdef0123456789abcdef"), true);
  assert.equal(isAllowedWallpaperSource("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(isAllowedWallpaperSource("https://evil.example.com/bg.png"), false, "必须拒绝外链 URL");
  assert.equal(isAllowedWallpaperSource("data:text/html;base64,PHNjcmlwdD4="), false, "必须拒绝 HTML data URL");
  assert.equal(isAllowedWallpaperSource("javascript:alert(1)"), false);
});

await test("6. skill-injector 清单校验与技能名标准化/批量解析", () => {
  const res = validateManifest(SKILL_INJECTOR_MANIFEST);
  assert.equal(res.ok, true, "skill-injector manifest 应通过校验");
  assert.equal(res.manifest.id, "skill-injector");
  assert.deepEqual(res.manifest.slots, ["settings"]);

  assert.equal(normalizeSkillName("  @work  "), "work");
  assert.equal(normalizeSkillName("user:adb-device"), "adb-device");
  assert.deepEqual(parseSkillInput("@work, adb-device，@Work\nfocus-my-energy"), [
    "work",
    "adb-device",
    "Work",
    "focus-my-energy",
  ]);
  const deduped = normalizeSkillList([
    { name: "@work", enabled: true },
    { name: "WORK", enabled: false },
    { name: "adb-device", enabled: false },
    "",
  ]);
  assert.deepEqual(deduped, [
    { name: "work", enabled: true },
    { name: "adb-device", enabled: false },
  ]);
});

await test("7. 发布版本比较支持 -fork.<N> 数值递增与标准 SemVer", () => {
  assert.equal(compareReleaseVersion("v0.2.3-fork.1", "0.2.3"), 1, "fork.1 应大于基础版 0.2.3");
  assert.equal(compareReleaseVersion("v0.2.3-fork.6", "0.2.3-fork.1"), 1, "fork.6 应大于 fork.1");
  assert.equal(compareReleaseVersion("v0.2.3-fork.10", "v0.2.3-fork.2"), 1, "fork.10 应按数值大于 fork.2");
  assert.equal(compareReleaseVersion("v0.2.3-fork.7", "0.2.3-fork.7"), 0, "同版本应相等");
  assert.equal(compareReleaseVersion("0.2.4", "0.2.3-fork.99"), 1, "主次补丁升级应大于旧版任意 fork");
  assert.equal(compareReleaseVersion("0.2.3-beta.1", "0.2.3"), -1, "普通预发布版仍应小于正式版");
  assert.equal(compareReleaseVersion("0.2.3-beta.1-fork.2", "0.2.3-beta.1-fork.1"), 1, "预发布附带 fork 应按数值比较");
});

console.log(`\nAll ${passed} plugin host tests passed!`);
