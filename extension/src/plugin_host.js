// Gemini Bridge UI 插件宿主系统（Shadow DOM 隔离 · 生命周期管控 · 错误熔断 · 热重载）
//
// 职责：
// 1. manifest 协议校验（id/version/name/description/defaultEnabled/slots/permissions/entry）
// 2. 内置与外部插件注册表（id 去重、semver 版本比较、storage 启停持久化）
// 3. 完整生命周期：load -> validate -> mount(ctx) -> update(ctx) -> unmount()
// 4. 错误隔离：任一插件抛错自动熔断禁用并记录日志，绝不拖垮主浮岛或侧栏
// 5. 隔离 ctx API：ui.registerSlot / ui.setHostThemeVars / events / storage / transport / i18n / log

import { getLang, onLangChange, t as i18nT } from "./i18n.js";

export const VALID_SLOTS = Object.freeze(["island", "sidebar", "overlay", "settings"]);
export const VALID_PERMISSIONS = Object.freeze(["storage", "events", "transport", "wallpaper"]);

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-_]{1,47}$/;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const ENABLED_STORAGE_KEY = "gemini_bridge_plugins_enabled_v1";
const EXTERNAL_REGISTRY_KEY = "gemini_bridge_external_plugins_v1";
const PLUGIN_STORAGE_PREFIX = "gb_plugin:";

// 允许插件通过宿主受控通道同步到浮岛/侧栏的光学 CSS 变量白名单（前缀必须为 --gb-opt-）
const OPT_VAR_RE = /^--gb-opt-[a-z0-9-]+$/;

/**
 * 解析并比较语义化版本号：a > b 返回 1，a < b 返回 -1，相等返回 0。
 */
export function parseSemver(raw) {
  const m = SEMVER_RE.exec(String(raw ?? "").trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] || "",
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (const k of ["major", "minor", "patch"]) {
    if (pa[k] !== pb[k]) return pa[k] > pb[k] ? 1 : -1;
  }
  if (!pa.pre && !pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre === pb.pre ? 0 : pa.pre > pb.pre ? 1 : -1;
}

/**
 * 校验插件 manifest 字段与权限声明。
 */
export function validateManifest(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["manifest 必须为非空对象"] };
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!PLUGIN_ID_RE.test(id)) {
    errors.push(`无效的插件 id: "${raw.id}"（需匹配 ${PLUGIN_ID_RE}）`);
  }
  const version = typeof raw.version === "string" ? raw.version.trim() : "";
  if (!parseSemver(version)) {
    errors.push(`无效的版本号 version: "${raw.version}"（需为 x.y.z 格式）`);
  }
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) errors.push("缺少有效的插件名称 name");

  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (!description) errors.push("缺少有效的插件描述 description");

  if (typeof raw.defaultEnabled !== "boolean") {
    errors.push("defaultEnabled 必须为布尔值");
  }

  if (!Array.isArray(raw.slots)) {
    errors.push("slots 必须为数组");
  } else {
    for (const s of raw.slots) {
      if (!VALID_SLOTS.includes(s)) errors.push(`不支持的挂载点 slot: "${s}"`);
    }
  }

  if (!Array.isArray(raw.permissions)) {
    errors.push("permissions 必须为数组");
  } else {
    for (const p of raw.permissions) {
      if (!VALID_PERMISSIONS.includes(p)) errors.push(`不支持的权限 permission: "${p}"`);
    }
  }

  const entryValid =
    (typeof raw.entry === "string" && raw.entry.trim().length > 0) ||
    typeof raw.entry === "function";
  if (!entryValid) {
    errors.push("entry 必须为模块路径字符串或工厂函数");
  }

  const transportOps = Array.isArray(raw.transportOps)
    ? raw.transportOps.filter((op) => typeof op === "string" && op.trim().length > 0)
    : [];

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    manifest: Object.freeze({
      id,
      version,
      name,
      description,
      defaultEnabled: raw.defaultEnabled,
      slots: Object.freeze([...new Set(raw.slots)]),
      permissions: Object.freeze([...new Set(raw.permissions)]),
      transportOps: Object.freeze([...new Set(transportOps)]),
      entry: raw.entry,
    }),
  };
}

/**
 * 内存/浏览器双兼容 storage 适配器（兼容 chrome.storage.local、browser.storage.local 与 Node 单测）。
 */
function createDefaultStorageAdapter() {
  const ext = globalThis.browser ?? globalThis.chrome;
  const area = ext?.storage?.local;
  const onChanged = ext?.storage?.onChanged;

  if (!area) {
    // 无扩展存储环境（如 Node 单测或静态预览页）回退到内存 Map
    const mem = new Map();
    const listeners = new Set();
    return {
      async get(key, fallback) {
        return mem.has(key) ? mem.get(key) : fallback;
      },
      async set(key, value) {
        const oldValue = mem.get(key);
        mem.set(key, value);
        const changes = { [key]: { oldValue, newValue: value } };
        for (const fn of listeners) {
          try {
            fn(changes, "local");
          } catch {}
        }
      },
      async remove(key) {
        const oldValue = mem.get(key);
        mem.delete(key);
        const changes = { [key]: { oldValue, newValue: undefined } };
        for (const fn of listeners) {
          try {
            fn(changes, "local");
          } catch {}
        }
      },
      onChanged(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
  }

  return {
    get(key, fallback) {
      if (globalThis.browser?.storage?.local?.get) {
        return area
          .get(key)
          .then((res) => (res && Object.prototype.hasOwnProperty.call(res, key) ? res[key] : fallback))
          .catch(() => fallback);
      }
      return new Promise((resolve) => {
        try {
          area.get([key], (res) => {
            if (globalThis.chrome?.runtime?.lastError) return resolve(fallback);
            resolve(res && Object.prototype.hasOwnProperty.call(res, key) ? res[key] : fallback);
          });
        } catch {
          resolve(fallback);
        }
      });
    },
    set(key, value) {
      const payload = { [key]: value };
      if (globalThis.browser?.storage?.local?.set) {
        return area.set(payload).catch(() => {});
      }
      return new Promise((resolve) => {
        try {
          area.set(payload, () => resolve());
        } catch {
          resolve();
        }
      });
    },
    remove(key) {
      if (globalThis.browser?.storage?.local?.remove) {
        return area.remove(key).catch(() => {});
      }
      return new Promise((resolve) => {
        try {
          area.remove([key], () => resolve());
        } catch {
          resolve();
        }
      });
    },
    onChanged(fn) {
      if (!onChanged?.addListener) return () => {};
      const handler = (changes, areaName) => {
        if (areaName !== "local") return;
        fn(changes, areaName);
      };
      onChanged.addListener(handler);
      return () => {
        try {
          onChanged.removeListener(handler);
        } catch {}
      };
    },
  };
}

/**
 * 创建 Gemini Bridge UI 插件宿主实例。
 */
export function createPluginHost(options = {}) {
  const doc = options.document ?? globalThis.document ?? null;
  const storage = options.storage ?? createDefaultStorageAdapter();
  const transportCall = typeof options.transportCall === "function" ? options.transportCall : null;
  const resolveEntryUrl =
    typeof options.resolveEntryUrl === "function"
      ? options.resolveEntryUrl
      : (entryPath) => {
          const ext = globalThis.browser ?? globalThis.chrome;
          return ext?.runtime?.getURL ? ext.runtime.getURL(entryPath) : entryPath;
        };
  const onHostThemeVars = typeof options.onHostThemeVars === "function" ? options.onHostThemeVars : null;

  // 注册表：id -> record
  const registry = new Map();
  // 宿主插槽锚点：slotName -> { container: Element | null, mount(hostEl), unmount(hostEl) }
  const slotAnchors = new Map();
  // 全局事件总线：eventName -> Set<{ pluginId, fn }>
  const eventBus = new Map();
  // 宿主最新状态快照（供新挂载插件立即读取）
  const hostState = new Map();
  // 宿主插件日志（结构化，供诊断与测试校验）
  const logs = [];
  // 宿主自身状态变更订阅（如给设置面板刷新插件列表）
  const statusListeners = new Set();
  // 插件光学主题变量叠加记录：pluginId -> Record<string, string>
  const pluginThemeVars = new Map();

  let enabledMap = {};
  let started = false;
  let unsubStorage = null;

  function recordLog(pluginId, level, args) {
    const entry = {
      ts: Date.now(),
      pluginId,
      level,
      message: args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(" "),
    };
    logs.push(entry);
    if (logs.length > 200) logs.shift();
    try {
      const fn = console[level] ?? console.log;
      fn(`[Gemini Bridge Plugin:${pluginId}]`, ...args);
    } catch {}
  }

  function notifyStatusChange() {
    const snapshot = listPlugins();
    for (const fn of statusListeners) {
      try {
        fn(snapshot);
      } catch {}
    }
  }

  function syncMergedHostThemeVars() {
    if (!onHostThemeVars) return;
    const merged = {};
    for (const vars of pluginThemeVars.values()) {
      Object.assign(merged, vars);
    }
    try {
      onHostThemeVars(merged);
    } catch {}
  }

  /**
   * 宿主侧注册插槽挂载锚点（由 bridge_overlay / sidebar_pins / content_boot 调用）。
   */
  function provideSlotAnchor(slotName, anchor) {
    if (!VALID_SLOTS.includes(slotName)) return;
    slotAnchors.set(slotName, anchor);
    // 将已挂载但尚未附着到真实 DOM 的插件插槽补挂上去
    for (const rec of registry.values()) {
      if (rec.status !== "mounted") continue;
      for (const slotRec of rec.mountedSlots) {
        if (slotRec.slotName !== slotName) continue;
        attachSlotHostToAnchor(slotRec, anchor);
      }
    }
  }

  function detachSlotAnchor(slotName) {
    const anchor = slotAnchors.get(slotName);
    if (!anchor) return;
    slotAnchors.delete(slotName);
    for (const rec of registry.values()) {
      for (const slotRec of rec.mountedSlots) {
        if (slotRec.slotName === slotName && slotRec.hostEl?.parentNode) {
          try {
            slotRec.hostEl.remove();
          } catch {}
        }
      }
    }
  }

  function attachSlotHostToAnchor(slotRec, anchor) {
    if (!slotRec?.hostEl || !anchor) return;
    try {
      // 非 overlay 单例插槽在挂载前清理残留的同 plugin + slot 孤儿节点，避免扩展重载后视觉叠加
      if (slotRec.slotName !== "overlay" && doc?.querySelectorAll) {
        for (const stale of doc.querySelectorAll(
          `[data-plugin="${slotRec.pluginId}"][data-plugin-slot="${slotRec.slotName}"]`
        )) {
          if (stale !== slotRec.hostEl) {
            try {
              stale.remove();
            } catch {}
          }
        }
      }
      if (typeof anchor.mount === "function") {
        anchor.mount(slotRec.hostEl, slotRec.pluginId);
      } else if (anchor && typeof anchor.appendChild === "function") {
        if (slotRec.hostEl.parentNode !== anchor) {
          anchor.appendChild(slotRec.hostEl);
        }
      }
    } catch (err) {
      recordLog(slotRec.pluginId, "warn", ["插槽附着失败:", err]);
    }
  }

  /**
   * 宿主向所有已挂载插件广播只读状态事件（如 host:theme、host:tasks、host:usage）。
   */
  function emitHostEvent(name, payload) {
    const fullName = name.startsWith("host:") ? name : `host:${name}`;
    hostState.set(fullName, payload);
    const set = eventBus.get(fullName);
    if (!set || set.size === 0) return;
    for (const sub of [...set]) {
      try {
        sub.fn(payload);
      } catch (err) {
        handlePluginFault(sub.pluginId, `事件回调(${fullName})`, err);
      }
    }
  }

  /**
   * 注册插件到注册表（去重 id，高版本可覆盖低版本）。
   */
  function registerPlugin(rawManifest, optionsOrImpl = {}) {
    const check = validateManifest(rawManifest);
    if (!check.ok) {
      recordLog(rawManifest?.id || "invalid", "error", ["manifest 校验失败:", check.errors.join("; ")]);
      return { ok: false, errors: check.errors };
    }
    const manifest = check.manifest;
    const existing = registry.get(manifest.id);
    if (existing) {
      const cmp = compareSemver(manifest.version, existing.manifest.version);
      if (cmp <= 0) {
        recordLog(manifest.id, "warn", [
          `跳过重复插件注册（已存在 v${existing.manifest.version} >= 新注册 v${manifest.version}）`,
        ]);
        return { ok: false, errors: [`duplicate_id:${manifest.id}`] };
      }
      // 存在更高版本时先卸载旧版本再替换
      if (existing.status === "mounted") {
        unmountPluginSyncSafe(existing);
      }
    }

    const impl =
      typeof optionsOrImpl === "function" || (optionsOrImpl && typeof optionsOrImpl.mount === "function")
        ? optionsOrImpl
        : optionsOrImpl?.impl ?? null;

    const record = {
      id: manifest.id,
      manifest,
      builtin: Boolean(optionsOrImpl?.builtin ?? true),
      impl,
      instance: null,
      status: "registered", // registered | loading | mounted | disabled | error
      lastError: null,
      mountedSlots: [],
      disposables: [],
      ctx: null,
    };
    registry.set(manifest.id, record);
    notifyStatusChange();
    return { ok: true, id: manifest.id, manifest };
  }

  function isPluginEnabled(id) {
    const rec = registry.get(id);
    if (!rec) return false;
    if (Object.prototype.hasOwnProperty.call(enabledMap, id)) {
      return Boolean(enabledMap[id]);
    }
    return Boolean(rec.manifest.defaultEnabled);
  }

  async function setPluginEnabled(id, enabled) {
    const rec = registry.get(id);
    if (!rec) return false;
    const val = Boolean(enabled);
    enabledMap = { ...enabledMap, [id]: val };
    await storage.set(ENABLED_STORAGE_KEY, enabledMap);
    if (val) {
      rec.lastError = null;
      await mountPlugin(id);
    } else {
      await unmountPlugin(id);
    }
    notifyStatusChange();
    return true;
  }

  /**
   * 构建与插件绑定的隔离 ctx API。
   */
  function buildPluginContext(rec) {
    const { id, manifest } = rec;
    const permSet = new Set(manifest.permissions);
    const slotSet = new Set(manifest.slots);
    const opSet = new Set(manifest.transportOps);

    const addDisposable = (fn) => {
      if (typeof fn === "function") rec.disposables.push(fn);
    };

    const ui = {
      registerSlot(slotName, renderFn) {
        if (!slotSet.has(slotName)) {
          throw new Error(`插件 "${id}" 未在 manifest.slots 声明 "${slotName}"`);
        }
        if (typeof renderFn !== "function") {
          throw new Error(`registerSlot("${slotName}") 需要传入 renderFn 函数`);
        }
        if (!doc) {
          throw new Error("当前环境缺少 document，无法创建 Shadow DOM 插槽");
        }
        const hostEl = doc.createElement("div");
        hostEl.setAttribute("data-plugin", id);
        hostEl.setAttribute("data-plugin-slot", slotName);
        hostEl.style.display = slotName === "island" ? "inline-flex" : "block";
        hostEl.style.alignItems = "center";
        const shadow = hostEl.attachShadow({ mode: "open" });
        const container = doc.createElement("div");
        container.className = "gb-plugin-root";
        shadow.appendChild(container);

        const slotRec = { pluginId: id, slotName, hostEl, shadow, container, cleanup: null };
        rec.mountedSlots.push(slotRec);

        const anchor = slotAnchors.get(slotName);
        if (anchor) {
          attachSlotHostToAnchor(slotRec, anchor);
        } else if (slotName === "overlay" && doc.documentElement) {
          doc.documentElement.appendChild(hostEl);
        }

        const maybeCleanup = renderFn({ shadow, container, hostEl, slotName });
        if (typeof maybeCleanup === "function") {
          slotRec.cleanup = maybeCleanup;
        }
        return {
          hostEl,
          shadow,
          container,
          dispose() {
            try {
              slotRec.cleanup?.();
            } catch {}
            try {
              hostEl.remove();
            } catch {}
            const idx = rec.mountedSlots.indexOf(slotRec);
            if (idx >= 0) rec.mountedSlots.splice(idx, 1);
          },
        };
      },

      setHostThemeVars(varsMap) {
        if (!varsMap || typeof varsMap !== "object") {
          pluginThemeVars.delete(id);
          syncMergedHostThemeVars();
          return;
        }
        const clean = {};
        for (const [k, v] of Object.entries(varsMap)) {
          if (OPT_VAR_RE.test(k) && typeof v === "string" && v.length <= 240) {
            clean[k] = v;
          }
        }
        if (Object.keys(clean).length === 0) {
          pluginThemeVars.delete(id);
        } else {
          pluginThemeVars.set(id, clean);
        }
        syncMergedHostThemeVars();
      },
    };

    const events = {
      on(name, fn) {
        if (!permSet.has("events")) {
          throw new Error(`插件 "${id}" 未声明 events 权限`);
        }
        if (typeof fn !== "function") return () => {};
        const key = name.startsWith("host:") ? name : `${id}:${name}`;
        let set = eventBus.get(key);
        if (!set) {
          set = new Set();
          eventBus.set(key, set);
        }
        const sub = { pluginId: id, fn };
        set.add(sub);
        const off = () => {
          set.delete(sub);
          if (set.size === 0) eventBus.delete(key);
        };
        addDisposable(off);
        // 若订阅宿主事件且已有缓存快照，异步推送一次初始值，避免错过早期的广播
        if (key.startsWith("host:") && hostState.has(key)) {
          queueMicrotask(() => {
            if (rec.status !== "mounted") return;
            try {
              fn(hostState.get(key));
            } catch (err) {
              handlePluginFault(id, `初始事件(${key})`, err);
            }
          });
        }
        return off;
      },
      off(name, fn) {
        const key = name.startsWith("host:") ? name : `${id}:${name}`;
        const set = eventBus.get(key);
        if (!set) return;
        for (const sub of [...set]) {
          if (sub.pluginId === id && sub.fn === fn) set.delete(sub);
        }
      },
      emit(name, payload) {
        if (!permSet.has("events")) {
          throw new Error(`插件 "${id}" 未声明 events 权限`);
        }
        if (String(name).startsWith("host:")) {
          throw new Error(`插件 "${id}" 不能伪造 host: 宿主事件`);
        }
        const key = `${id}:${name}`;
        const set = eventBus.get(key);
        if (!set) return;
        for (const sub of [...set]) {
          try {
            sub.fn(payload);
          } catch (err) {
            handlePluginFault(sub.pluginId, `事件(${key})`, err);
          }
        }
      },
      getHostSnapshot(name) {
        if (!permSet.has("events")) return undefined;
        const key = name.startsWith("host:") ? name : `host:${name}`;
        return hostState.get(key);
      },
    };

    const storageApi = {
      async get(namespace, key, fallback = undefined) {
        if (!permSet.has("storage")) {
          throw new Error(`插件 "${id}" 未声明 storage 权限`);
        }
        const fullKey = `${PLUGIN_STORAGE_PREFIX}${id}:${String(namespace || "default")}`;
        const bucket = await storage.get(fullKey, {});
        if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) return fallback;
        return Object.prototype.hasOwnProperty.call(bucket, key) ? bucket[key] : fallback;
      },
      async set(namespace, key, value) {
        if (!permSet.has("storage")) {
          throw new Error(`插件 "${id}" 未声明 storage 权限`);
        }
        const fullKey = `${PLUGIN_STORAGE_PREFIX}${id}:${String(namespace || "default")}`;
        const cur = await storage.get(fullKey, {});
        const base = cur && typeof cur === "object" && !Array.isArray(cur) ? cur : {};
        await storage.set(fullKey, { ...base, [key]: value });
      },
      async getAll(namespace) {
        if (!permSet.has("storage")) {
          throw new Error(`插件 "${id}" 未声明 storage 权限`);
        }
        const fullKey = `${PLUGIN_STORAGE_PREFIX}${id}:${String(namespace || "default")}`;
        const cur = await storage.get(fullKey, {});
        return cur && typeof cur === "object" && !Array.isArray(cur) ? { ...cur } : {};
      },
      onChange(namespace, listener) {
        if (!permSet.has("storage")) {
          throw new Error(`插件 "${id}" 未声明 storage 权限`);
        }
        const fullKey = `${PLUGIN_STORAGE_PREFIX}${id}:${String(namespace || "default")}`;
        const unsub = storage.onChanged((changes) => {
          if (!Object.prototype.hasOwnProperty.call(changes, fullKey)) return;
          try {
            listener(changes[fullKey]?.newValue ?? {});
          } catch (err) {
            handlePluginFault(id, `storage.onChange(${namespace})`, err);
          }
        });
        addDisposable(unsub);
        return unsub;
      },
    };

    const transport = {
      async call(op, params = {}) {
        if (!permSet.has("transport")) {
          throw new Error(`插件 "${id}" 未声明 transport 权限`);
        }
        if (!opSet.has(op)) {
          throw new Error(`插件 "${id}" 调用未在 manifest.transportOps 白名单中的操作: "${op}"`);
        }
        if (!transportCall) {
          throw new Error("当前宿主环境未提供 transport 通信通道");
        }
        return transportCall(op, params);
      },
    };

    const i18n = {
      t: (key, vars = null) => i18nT(key, vars),
      getLang: () => getLang(),
      onChange(fn) {
        const off = onLangChange((info) => {
          try {
            fn(info);
          } catch (err) {
            handlePluginFault(id, "i18n.onChange", err);
          }
        });
        addDisposable(off);
        return off;
      },
    };

    const log = (level = "info", ...args) => {
      const safeLevel = ["debug", "info", "warn", "error"].includes(level) ? level : "info";
      recordLog(id, safeLevel, args);
    };

    return Object.freeze({
      pluginId: id,
      manifest,
      ui: Object.freeze(ui),
      events: Object.freeze(events),
      storage: Object.freeze(storageApi),
      transport: Object.freeze(transport),
      i18n: Object.freeze(i18n),
      log,
    });
  }

  /**
   * 清理单个插件占用的所有 DOM 插槽、事件监听与主题变量。
   */
  function cleanupPluginResources(rec) {
    for (const slotRec of [...rec.mountedSlots]) {
      try {
        slotRec.cleanup?.();
      } catch {}
      try {
        slotRec.hostEl?.remove();
      } catch {}
    }
    rec.mountedSlots = [];

    for (const dispose of [...rec.disposables]) {
      try {
        dispose();
      } catch {}
    }
    rec.disposables = [];

    if (pluginThemeVars.has(rec.id)) {
      pluginThemeVars.delete(rec.id);
      syncMergedHostThemeVars();
    }
  }

  function unmountPluginSyncSafe(rec) {
    if (rec.instance && typeof rec.instance.unmount === "function") {
      try {
        rec.instance.unmount();
      } catch (err) {
        recordLog(rec.id, "warn", ["unmount 阶段抛错:", err]);
      }
    }
    cleanupPluginResources(rec);
    rec.instance = null;
    rec.ctx = null;
    rec.status = "disabled";
  }

  /**
   * 插件异常熔断：自动禁用并清理资源，不拖垮宿主。
   */
  function handlePluginFault(id, stage, err) {
    const rec = registry.get(id);
    recordLog(id, "error", [`${stage} 发生异常，已自动禁用该插件:`, err]);
    if (!rec) return;
    rec.lastError = err instanceof Error ? err.message : String(err);
    unmountPluginSyncSafe(rec);
    rec.status = "error";
    enabledMap = { ...enabledMap, [id]: false };
    storage.set(ENABLED_STORAGE_KEY, enabledMap).catch?.(() => {});
    notifyStatusChange();
  }

  async function loadPluginImpl(rec) {
    if (rec.impl) {
      return typeof rec.impl === "function" ? await rec.impl() : rec.impl;
    }
    if (typeof rec.manifest.entry === "function") {
      return await rec.manifest.entry();
    }
    const url = resolveEntryUrl(rec.manifest.entry);
    const mod = await import(url);
    return mod?.default ?? mod;
  }

  async function mountPlugin(id) {
    const rec = registry.get(id);
    if (!rec) return false;
    if (rec.status === "mounted") return true;
    rec.status = "loading";
    try {
      const impl = await loadPluginImpl(rec);
      if (!impl || typeof impl.mount !== "function") {
        throw new Error("插件模块缺少 mount(ctx) 生命周期方法");
      }
      const ctx = buildPluginContext(rec);
      rec.ctx = ctx;
      rec.instance = impl;
      rec.status = "mounted";
      await impl.mount(ctx);
      recordLog(id, "info", [`已挂载 v${rec.manifest.version}`]);
      notifyStatusChange();
      return true;
    } catch (err) {
      handlePluginFault(id, "load/mount", err);
      return false;
    }
  }

  async function updatePlugin(id, patch = undefined) {
    const rec = registry.get(id);
    if (!rec || rec.status !== "mounted") return false;
    try {
      if (typeof rec.instance?.update === "function") {
        await rec.instance.update(rec.ctx, patch);
      }
      return true;
    } catch (err) {
      handlePluginFault(id, "update", err);
      return false;
    }
  }

  async function unmountPlugin(id) {
    const rec = registry.get(id);
    if (!rec) return false;
    if (rec.status !== "mounted" && rec.status !== "loading") {
      rec.status = "disabled";
      return true;
    }
    try {
      if (rec.instance && typeof rec.instance.unmount === "function") {
        await rec.instance.unmount();
      }
    } catch (err) {
      recordLog(id, "warn", ["unmount 阶段抛错:", err]);
    } finally {
      cleanupPluginResources(rec);
      rec.instance = null;
      rec.ctx = null;
      rec.status = "disabled";
      notifyStatusChange();
    }
    return true;
  }

  async function start() {
    if (started) return;
    started = true;

    const storedEnabled = await storage.get(ENABLED_STORAGE_KEY, {});
    enabledMap =
      storedEnabled && typeof storedEnabled === "object" && !Array.isArray(storedEnabled)
        ? { ...storedEnabled }
        : {};

    // 支持从 storage 读取外部插件清单（仅注册通过校验的外部声明）
    const externalList = await storage.get(EXTERNAL_REGISTRY_KEY, []);
    if (Array.isArray(externalList)) {
      for (const item of externalList) {
        if (item && typeof item === "object") {
          registerPlugin(item, { builtin: false });
        }
      }
    }

    for (const rec of registry.values()) {
      if (isPluginEnabled(rec.id)) {
        await mountPlugin(rec.id);
      } else {
        rec.status = "disabled";
      }
    }

    // 监听 chrome.storage.onChanged 实现跨标签页启停同步与热重载
    unsubStorage = storage.onChanged((changes) => {
      if (Object.prototype.hasOwnProperty.call(changes, ENABLED_STORAGE_KEY)) {
        const nextMap = changes[ENABLED_STORAGE_KEY]?.newValue;
        if (nextMap && typeof nextMap === "object" && !Array.isArray(nextMap)) {
          enabledMap = { ...nextMap };
          for (const rec of registry.values()) {
            const shouldEnable = isPluginEnabled(rec.id);
            if (shouldEnable && rec.status !== "mounted") {
              mountPlugin(rec.id);
            } else if (!shouldEnable && rec.status === "mounted") {
              unmountPlugin(rec.id);
            }
          }
        }
      }
      // 某插件自己的 storage 命名空间变更时触发 update(ctx) 热重载
      for (const changedKey of Object.keys(changes)) {
        if (!changedKey.startsWith(PLUGIN_STORAGE_PREFIX)) continue;
        const rest = changedKey.slice(PLUGIN_STORAGE_PREFIX.length);
        const colonIdx = rest.indexOf(":");
        if (colonIdx <= 0) continue;
        const pid = rest.slice(0, colonIdx);
        const ns = rest.slice(colonIdx + 1);
        const rec = registry.get(pid);
        if (rec && rec.status === "mounted") {
          updatePlugin(pid, { namespace: ns, value: changes[changedKey]?.newValue });
        }
      }
    });
    notifyStatusChange();
  }

  async function destroy() {
    unsubStorage?.();
    unsubStorage = null;
    for (const id of [...registry.keys()]) {
      await unmountPlugin(id);
    }
    slotAnchors.clear();
    eventBus.clear();
    statusListeners.clear();
    started = false;
  }

  function listPlugins() {
    return [...registry.values()].map((rec) => ({
      id: rec.id,
      version: rec.manifest.version,
      name: rec.manifest.name,
      description: rec.manifest.description,
      builtin: rec.builtin,
      enabled: isPluginEnabled(rec.id),
      status: rec.status,
      lastError: rec.lastError,
      slots: rec.manifest.slots,
      permissions: rec.manifest.permissions,
    }));
  }

  return {
    registerPlugin,
    provideSlotAnchor,
    detachSlotAnchor,
    emitHostEvent,
    mountPlugin,
    updatePlugin,
    unmountPlugin,
    setPluginEnabled,
    isPluginEnabled,
    listPlugins,
    onStatusChange(fn) {
      statusListeners.add(fn);
      return () => statusListeners.delete(fn);
    },
    getLogs: () => [...logs],
    start,
    destroy,
  };
}
