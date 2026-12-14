// Gemini Bridge Page-World Quota Helper (MAIN world)
// 仅向本扩展内容脚本提供当前已登录页面内的 WIZ 配置与官方 Oxygen GraphQL 鉴权头，
// 不对外暴露任何全局写入或跨站转发能力。
(() => {
  "use strict";
  if (window.__GB_PAGE_QUOTA_BRIDGE__) return;
  window.__GB_PAGE_QUOTA_BRIDGE__ = true;

  const CHANNEL = "gb-page-quota-v1";
  const ALLOWED_OXYGEN_HOSTS = new Set([
    "webchannel-oxygen.pa.googleapis.com",
    "webchannel-oxygen.pa.clients6.google.com",
  ]);
  const OXYGEN_GRAPHQL_URL =
    "https://oxygen.pa.clients6.google.com/$rpc/gdm.geminiapp.hydrofoil.omakase.OmakaseGateway/ExecuteGraphqlHttp";

  function readWiz() {
    const d = window.WIZ_global_data || {};
    const pick = (compiled, plain) => d[compiled] ?? d[plain] ?? "";
    return {
      buildLabel: String(d.cfb2h || ""),
      sessionId: String(d.FdrFJe || ""),
      requestToken: String(d.SNlM0e || ""),
      locale: String(d.GGcqce || document.documentElement?.lang || "zh-CN"),
      oxygenUrl: String(pick("dSupif", "oxygenWebchannelUrl_") || ""),
      serverToken: String(pick("PI9WOb", "serverToken_") || ""),
      mendelFlags: pick("GruApd", "hydrofoilMendelFlags_") ?? null,
    };
  }

  function withTimeout(promise, ms, msg) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(msg)), ms);
      Promise.resolve(promise).then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e) => {
          clearTimeout(t);
          reject(e);
        }
      );
    });
  }

  async function buildOxygenSpec(queryId, variables) {
    const wiz = readWiz();
    if (!wiz.oxygenUrl) {
      throw new Error("no_oxygen_url");
    }
    let hostName = "";
    try {
      hostName = new URL(wiz.oxygenUrl).hostname;
    } catch {
      throw new Error("invalid_oxygen_url");
    }
    if (!ALLOWED_OXYGEN_HOSTS.has(hostName)) {
      throw new Error("unsupported_oxygen_host");
    }
    const bridge = window["__bbxboq-bard-web"]?.googleApiBridge;
    if (!bridge?.getGoogleAuthHeaders) {
      throw new Error("auth_bridge_not_ready");
    }
    const headers = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    if (bridge.getBardApplicationMetadataHeader) {
      try {
        const metaRaw = await withTimeout(
          bridge.getBardApplicationMetadataHeader(),
          8000,
          "metadata_timeout"
        );
        const meta = new Headers(metaRaw || {});
        const appMeta = meta.get("x-goog-ext-525001261-bin");
        if (appMeta) headers["x-goog-ext-525001261-bin"] = appMeta;
      } catch {
        // metadata header is optional
      }
    }
    const auth = await withTimeout(bridge.getGoogleAuthHeaders(), 8000, "auth_timeout");
    if (typeof auth?.Authorization !== "string" || !auth.Authorization) {
      throw new Error("missing_auth_header");
    }
    headers.Authorization = auth.Authorization;
    if (auth["X-Goog-AuthUser"]) {
      headers["X-Goog-AuthUser"] = String(auth["X-Goog-AuthUser"]);
    }
    if (wiz.serverToken) {
      headers["X-Server-Token"] = wiz.serverToken;
    }
    return {
      url: OXYGEN_GRAPHQL_URL,
      headers,
      body: JSON.stringify({
        persistedQueryId: queryId,
        operationName: "UsagePageQuery",
        variablesJson: JSON.stringify(variables),
        mendelFlags: wiz.mendelFlags,
      }),
    };
  }

  window.addEventListener("message", async (ev) => {
    if (ev.source !== window) return;
    const msg = ev.data;
    if (!msg || msg.channel !== CHANNEL || msg.dir !== "req" || !msg.reqId) return;
    const reply = (payload) => {
      window.postMessage({ channel: CHANNEL, dir: "res", reqId: msg.reqId, ...payload }, "*");
    };
    try {
      if (msg.op === "wiz") {
        reply({ ok: true, data: readWiz() });
      } else if (msg.op === "oxygenSpec") {
        const spec = await buildOxygenSpec(msg.queryId, msg.variables);
        reply({ ok: true, data: spec });
      } else {
        reply({ ok: false, error: "unknown_op" });
      }
    } catch (err) {
      reply({ ok: false, error: String(err?.message || err || "bridge_error") });
    }
  });
})();
