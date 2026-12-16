#!/usr/bin/env node
// Gemini Bridge 零依赖双端扩展构建器：
// 从同一套 extension/src 源码产出：
//   dist/firefox/   与 dist/gemini-bridge-firefox.zip
//   dist/chromium/  与 dist/gemini-bridge-chromium.zip（适用于 Chrome / Edge / Brave）

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.dirname(EXT_DIR);
const SRC_DIR = path.join(EXT_DIR, "src");
const DIST_DIR = path.join(ROOT_DIR, "dist");

// 正式扩展包仅打包运行时文件，排除本地预览页与演示假数据
const RUNTIME_FILES = [
  "api.js",
  "background.js",
  "bridge_overlay.js",
  "build_meta.js",
  "chat_model_memory.js",
  "client.js",
  "consent_detector.js",
  "content_boot.js",
  "i18n.js",
  "locales/en.js",
  "locales/zh-CN.js",
  "index.html",
  "page_quota_bridge.js",
  "panel.js",
  "plugin_host.js",
  "plugins/prism-web/ambient_stage.js",
  "plugins/prism-web/home_workbench.js",
  "plugins/prism-web/index.js",
  "plugins/prism-web/manifest.js",
  "plugins/prism-web/sidebar_partitions.js",
  "plugins/prism-web/telemetry_panel.js",
  "plugins/prism-web/themes.js",
  "plugins/prism-web/wallpaper.js",
  "plugins/zh-cn-pack/dict.js",
  "plugins/zh-cn-pack/index.js",
  "plugins/zh-cn-pack/manifest.js",
  "plugins/skill-injector/index.js",
  "plugins/skill-injector/manifest.js",
  "renderers.js",
  "sidebar_pins.js",
  "style.css",
  "thinking_level.js",
  "version_utils.js",
  "icons/icon.svg",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
];

const TARGETS = [
  { name: "firefox", manifest: "manifest.firefox.json" },
  { name: "chromium", manifest: "manifest.chromium.json" },
];

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyRuntimeFiles(targetDir) {
  for (const rel of RUNTIME_FILES) {
    const src = path.join(SRC_DIR, rel);
    const dst = path.join(targetDir, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing extension source file: ${src}`);
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function createZip(targetDir, zipPath) {
  fs.rmSync(zipPath, { force: true });
  try {
    execFileSync("zip", ["-rq", zipPath, "."], { cwd: targetDir, stdio: "ignore" });
  } catch {
    execFileSync(
      process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
      [
        "-c",
        `import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            full = os.path.join(root, f)
            zf.write(full, os.path.relpath(full, src))`,
        targetDir,
        zipPath,
      ]
    );
  }
}

const onlyArg = process.argv.find((a) => a.startsWith("--target="));
const wanted = onlyArg ? onlyArg.split("=")[1] : null;
const list = wanted ? TARGETS.filter((t) => t.name === wanted) : TARGETS;

if (list.length === 0) {
  console.error(`Unknown target: ${wanted}. Expected firefox or chromium.`);
  process.exit(1);
}

fs.mkdirSync(DIST_DIR, { recursive: true });

function resolveReleaseVersion(baseVersion) {
  const fromEnv = String(process.env.GEMINI_BRIDGE_RELEASE_TAG ?? "").trim().replace(/^v/i, "");
  if (fromEnv) return fromEnv;
  try {
    const exact = execFileSync("git", ["describe", "--tags", "--exact-match", "HEAD"], {
      cwd: ROOT_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim().replace(/^v/i, "");
    if (exact) return exact;
  } catch {}
  try {
    const tagsRaw = execFileSync("git", ["tag", "-l", `v${baseVersion}-fork.*`], {
      cwd: ROOT_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (tagsRaw) {
      let bestNum = 0;
      let bestTag = "";
      for (const t of tagsRaw.split(/\r?\n/)) {
        const m = t.trim().match(/-fork\.(\d+)$/i);
        if (m) {
          const n = Number(m[1]);
          if (n > bestNum) {
            bestNum = n;
            bestTag = t.trim().replace(/^v/i, "");
          }
        }
      }
      if (bestTag) return bestTag;
    }
  } catch {}
  return String(baseVersion || "").trim();
}

function writeBuildMeta(targetDir, releaseVersion) {
  const metaPath = path.join(targetDir, "build_meta.js");
  const content = `// Generated at build time by extension/build.mjs\nexport const RELEASE_VERSION = ${JSON.stringify(releaseVersion)};\n`;
  fs.writeFileSync(metaPath, content, "utf8");
}

for (const target of list) {
  const outDir = path.join(DIST_DIR, target.name);
  ensureCleanDir(outDir);
  copyRuntimeFiles(outDir);
  const manifestSrc = path.join(EXT_DIR, target.manifest);
  const manifestDst = path.join(outDir, "manifest.json");
  const manifestObj = JSON.parse(fs.readFileSync(manifestSrc, "utf8"));
  const releaseVersion = resolveReleaseVersion(manifestObj.version);
  if (target.name === "chromium" && releaseVersion && releaseVersion !== manifestObj.version) {
    manifestObj.version_name = releaseVersion;
  }
  fs.writeFileSync(manifestDst, JSON.stringify(manifestObj, null, 2) + "\n", "utf8");
  writeBuildMeta(outDir, releaseVersion);

  const zipPath = path.join(DIST_DIR, `gemini-bridge-${target.name}.zip`);
  createZip(outDir, zipPath);
  console.log(`[build] ${target.name} (${releaseVersion}) -> ${path.relative(ROOT_DIR, outDir)}/ (+ ${path.relative(ROOT_DIR, zipPath)})`);
}
