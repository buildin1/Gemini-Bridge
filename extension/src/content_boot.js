// 跨浏览器 MV3 内容脚本入口：在 https://gemini.google.com/* 下按模块加载隔离的 Shadow DOM 控制台

(async () => {
  if (globalThis.__GEMINI_BRIDGE_OVERLAY_BOOTED__) return;
  globalThis.__GEMINI_BRIDGE_OVERLAY_BOOTED__ = true;

  const ext = globalThis.browser ?? globalThis.chrome;
  if (!ext?.runtime?.getURL) return;

  const CHANNEL = "gemini-bridge-v1";

  function sendRuntimeMessage(payload) {
    if (globalThis.browser?.runtime?.sendMessage) {
      return globalThis.browser.runtime.sendMessage(payload);
    }
    return new Promise((resolve, reject) => {
      try {
        globalThis.chrome.runtime.sendMessage(payload, (reply) => {
          const lastErr = globalThis.chrome.runtime.lastError;
          if (lastErr) {
            reject(Object.assign(new Error(lastErr.message || "扩展后台通信失败"), { code: "transport" }));
            return;
          }
          resolve(reply);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function sendOp(op, fields = {}) {
    const reply = await sendRuntimeMessage({ channel: CHANNEL, op, ...fields });
    if (!reply?.ok) {
      throw Object.assign(new Error(reply?.error?.message ?? "本机通信失败"), {
        code: reply?.error?.code ?? "transport",
      });
    }
    return reply.data;
  }

  // v0.1.4 一次性切至 v2 存储键，确保升级后所有用户（含旧版已开启用户）默认关闭自动跳过并重新知晓风险；
  // 用户再次手动开启后将持久保存至 v2 键，后续重启浏览器/服务均不会再次重置。
  const SKIP_KEY = "gemini_bridge_skip_web_consent_v2";
  const CONNECTION_ID_KEY = "gemini_bridge_preferred_connection_id";
  const CONNECTOR_NAME_KEY = "gemini_bridge_connector_name";
  const DISMISSED_UPDATE_KEY = "gemini_bridge_dismissed_update_v1";
  const ACCOUNT_CONNECTIONS_KEY = "gemini_bridge_account_connections_v1";

  function storageGetRaw(key, fallback) {
    const area = ext?.storage?.local;
    if (!area) return Promise.resolve(fallback);
    if (globalThis.browser?.storage?.local?.get) {
      return area.get(key).then((res) => (res && Object.prototype.hasOwnProperty.call(res, key) ? res[key] : fallback)).catch(() => fallback);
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
  }

  function storageSetRaw(key, value) {
    const area = ext?.storage?.local;
    if (!area) return Promise.resolve();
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
  }

  function storageOnChangeRaw(key, listener) {
    const onChanged = ext?.storage?.onChanged;
    if (!onChanged?.addListener) return () => {};
    const handler = (changes, areaName) => {
      if (areaName !== "local" || !Object.prototype.hasOwnProperty.call(changes, key)) return;
      listener(changes[key]?.newValue);
    };
    onChanged.addListener(handler);
    return () => {
      try {
        onChanged.removeListener(handler);
      } catch {}
    };
  }

  let builtReleaseVersion = "";
  try {
    const metaMod = await import(ext.runtime.getURL("build_meta.js"));
    builtReleaseVersion = String(metaMod?.RELEASE_VERSION ?? "").trim().replace(/^v/i, "");
  } catch {}

  const transport = {
    mode: "extension",
    extensionId: ext.runtime.id || "",
    extensionVersion: builtReleaseVersion || ext.runtime.getManifest?.()?.version || "",
    browserKind: globalThis.location?.protocol === "https:" && !globalThis.browser ? "chromium" : "firefox",
    iconUrl: ext.runtime.getURL("icons/icon.svg"),
    defaultConnectorName: "Gemini Bridge",
    revealPath: async (path, projectId = null) => {
      if (!navigator.userActivation?.isActive) {
        throw Object.assign(new Error("请点击路径旁的打开位置按钮。"), { code: "invalid_request" });
      }
      return sendOp("path.reveal", { path, projectId });
    },
    resolveFileCard: (fileRef, chatPath) => sendOp("fileCards.resolve", { fileRef, chatPath }),
    revealFileCard: async (fileRef, chatPath) => {
      if (!navigator.userActivation?.isActive) {
        throw Object.assign(new Error("请点击文件卡片上的打开位置按钮。"), { code: "invalid_request" });
      }
      return sendOp("fileCards.reveal", { fileRef, chatPath });
    },
    pickWorkspaceDirectory: async (initialPath = "") => {
      if (!navigator.userActivation?.isActive) {
        throw Object.assign(new Error("请点击浏览按钮选择本机文件夹。"), { code: "invalid_request" });
      }
      return sendOp("projects.pick", initialPath ? { initialPath } : {});
    },
    addWorkspace: (path, name = "", makeDefault = false) => sendOp("projects.add", { path, name, makeDefault }),
    removeWorkspace: (projectId) => sendOp("projects.remove", { projectId }),
    getDashboard: (options = null) => {
      const chatPath = typeof options === "string" ? options : options?.chatPath;
      return sendOp("dashboard.get", chatPath ? { chatPath } : {});
    },
    saveProjectPolicy: (projectId, policy, revision) =>
      sendOp("policy.save", { projectId, policy, revision }),
    listApprovals: () => sendOp("approvals.list"),
    decideApproval: (id, decision) => sendOp("approvals.decide", { id, decision }),
    listActivity: (cursor = null) => sendOp("activity.list", { cursor }),
    stopCall: (id) => sendOp("calls.stop", { id }),
    enqueueNote: (text, mode = "note", cid = "*", options = {}) =>
      sendOp("notes.enqueue", {
        text,
        mode,
        cid,
        ...(options?.sessionPath ? { sessionPath: options.sessionPath } : {}),
        ...(options?.scope ? { scope: options.scope } : {}),
        ...(options?.from ? { from: options.from } : {}),
      }),
    cancelNote: (id) => sendOp("notes.cancel", { id }),
    chatTicket: (cid, path, draftToken, lookupOnly = false) =>
      sendOp("session.ticket", { cid, path, lookupOnly, ...(draftToken ? {draftToken} : {}) }),
    setSessionMode: (cid, path, mode) => sendOp("session.mode", { cid, path, mode }),
    reportUsage: (cid, fiveH, weekly, resetsFive, resetsWeekly) =>
      sendOp("usage.snapshot", { cid, fiveH, weekly, resetsFive, resetsWeekly }),
    queryUsage: (cid, path, weekReset) => sendOp("usage.query", { cid, path, weekReset }),
    queryUsageTelemetry: (cid = "", path = null, days = 182, weekReset = null) =>
      sendOp("usage.telemetry", { cid, path, days, weekReset }),
    oxygenUsageFetch: (spec) => sendOp("usage.oxygenFetch", { spec }),
    pickWallpaper: () => sendOp("wallpaper.pick"),
    clearWallpaper: () => sendOp("wallpaper.clear"),
    setSessionProject: (cid, path, project) => sendOp("session.project", { cid, path, project }),
    checkUpdate: (force = false) => sendOp("update.check", { force: Boolean(force) }),
    getDismissedUpdateVersion: () => storageGetRaw(DISMISSED_UPDATE_KEY, "").then((v) => String(v ?? "").trim()),
    setDismissedUpdateVersion: (value) => storageSetRaw(DISMISSED_UPDATE_KEY, String(value ?? "").trim()),
    openSidebar: () => sendOp("sidebar.open").catch(() => ({ opened: false })),
    setLanguage: (lang) => sendOp("prefs.setLanguage", { lang }),
    getSkipWebConsent: () => storageGetRaw(SKIP_KEY, false).then(Boolean),
    setSkipWebConsent: (value) => storageSetRaw(SKIP_KEY, Boolean(value)),
    onSkipWebConsentChange: (listener) => storageOnChangeRaw(SKIP_KEY, (v) => listener(Boolean(v))),
    preferredConnectionId: await storageGetRaw(CONNECTION_ID_KEY, ""),
    setPreferredConnectionId: (id) => storageSetRaw(CONNECTION_ID_KEY, id),
    getConnectorName: () => storageGetRaw(CONNECTOR_NAME_KEY, "").then((v) => String(v ?? "").trim()),
    setConnectorName: (value) => storageSetRaw(CONNECTOR_NAME_KEY, String(value ?? "").trim()),
    onConnectorNameChange: (listener) => storageOnChangeRaw(CONNECTOR_NAME_KEY, (v) => listener(String(v ?? "").trim())),
    getAccountConnections: () => storageGetRaw(ACCOUNT_CONNECTIONS_KEY, {}).then((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {})),
    setAccountConnection: (accountKey, cid) => storageGetRaw(ACCOUNT_CONNECTIONS_KEY, {}).then((map) => {
      const base = map && typeof map === "object" && !Array.isArray(map) ? map : {};
      return storageSetRaw(ACCOUNT_CONNECTIONS_KEY, { ...base, [accountKey]: cid });
    }),
    onAccountConnectionsChange: (listener) => storageOnChangeRaw(ACCOUNT_CONNECTIONS_KEY, (v) => listener(v && typeof v === "object" && !Array.isArray(v) ? v : {})),
  };

  // 初始化插件宿主系统（独立隔离，失败不影响主控制台与侧栏）
  let pluginHost = null;
  let overlayApi = null;
  const PLUGIN_TRANSPORT_ALLOWLIST = new Set([
    "usage.telemetry",
    "usage.query",
    "wallpaper.pick",
    "wallpaper.clear",
  ]);
  try {
    const [hostMod, prismManifestMod, zhCnManifestMod, skillInjManifestMod] = await Promise.all([
      import(ext.runtime.getURL("plugin_host.js")),
      import(ext.runtime.getURL("plugins/prism-web/manifest.js")),
      import(ext.runtime.getURL("plugins/zh-cn-pack/manifest.js")),
      import(ext.runtime.getURL("plugins/skill-injector/manifest.js")),
    ]);
    pluginHost = hostMod.createPluginHost({
      transportCall: (op, params = {}) => {
        if (!PLUGIN_TRANSPORT_ALLOWLIST.has(op)) {
          return Promise.reject(new Error(`宿主拒绝插件调用未放行操作: ${op}`));
        }
        return sendOp(op, params && typeof params === "object" ? params : {});
      },
      onHostThemeVars: (vars) => {
        overlayApi?.applyOpticalThemeVars?.(vars);
        document.dispatchEvent(new CustomEvent("gemini-bridge-opt-theme", { detail: { vars } }));
      },
    });
    pluginHost.registerPlugin(prismManifestMod.PRISM_WEB_MANIFEST, { builtin: true });
    pluginHost.registerPlugin(zhCnManifestMod.ZH_CN_PACK_MANIFEST, { builtin: true });
    pluginHost.registerPlugin(skillInjManifestMod.SKILL_INJECTOR_MANIFEST, { builtin: true });
  } catch (err) {
    console.warn("[Gemini Bridge] 插件宿主初始化失败，已降级为主控制台模式：", err);
  }

  // 会话级模型记忆与自动还原：独立模块，解决跨会话切模型串扰问题
  try {
    const modelMemMod = await (globalThis.browser?.runtime?.getURL
      ? import(browser.runtime.getURL("chat_model_memory.js"))
      : import(chrome.runtime.getURL("chat_model_memory.js")));
    modelMemMod.mountChatModelMemory?.();
  } catch (err) {
    console.warn("[Gemini Bridge] 会话模型记忆模块加载失败：", err);
  }

  // 侧栏「置顶 / 归档」增强：独立模块，失败不影响主控制台
  try {
    const pinsMod = await (globalThis.browser?.runtime?.getURL
      ? import(browser.runtime.getURL("sidebar_pins.js"))
      : import(chrome.runtime.getURL("sidebar_pins.js")));
    pinsMod.mountSidebarPins?.({
      onSidebarAnchor: (anchor) => pluginHost?.provideSlotAnchor?.("sidebar", anchor),
      onChatsChange: (titles) => pluginHost?.emitHostEvent?.("host:sidebar-chats", titles),
    });
  } catch (err) {
    console.warn("[Gemini Bridge] 侧栏置顶/归档加载失败：", err);
  }

  // 注入页面主世界配额辅助脚本（只读 WIZ 参数与 Oxygen 鉴权头）
  try {
    if (!document.getElementById("gb-page-quota-bridge-script")) {
      const s = document.createElement("script");
      s.id = "gb-page-quota-bridge-script";
      s.src = ext.runtime.getURL("page_quota_bridge.js");
      (document.head || document.documentElement).append(s);
    }
  } catch (err) {
    console.warn("[Gemini Bridge] 注入配额辅助脚本失败：", err);
  }

  // 思考强度（Thinking Level）静默切换与会话级记忆控制器
  let thinkingController = null;
  try {
    const thinkMod = await (globalThis.browser?.runtime?.getURL
      ? import(browser.runtime.getURL("thinking_level.js"))
      : import(chrome.runtime.getURL("thinking_level.js")));
    thinkingController = thinkMod.createThinkingLevelController?.() || null;
  } catch (err) {
    console.warn("[Gemini Bridge] 思考强度控制器加载失败：", err);
  }

  try {
    const mod = await (globalThis.browser?.runtime?.getURL
      ? import(browser.runtime.getURL("bridge_overlay.js"))
      : import(chrome.runtime.getURL("bridge_overlay.js")));
    overlayApi = mod.mountGeminiBridgeOverlay({ transport, pluginHost, thinkingController });
  } catch (err) {
    console.error("[Gemini Bridge] 挂载页内控制台失败：", err);
  }

  if (pluginHost) {
    pluginHost.start().catch((err) => {
      console.warn("[Gemini Bridge] 启动插件宿主失败：", err);
    });
  }
})();
