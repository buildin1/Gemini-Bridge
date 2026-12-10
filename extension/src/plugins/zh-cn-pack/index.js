// zh-cn-pack 插件入口：将 Gemini 网页非聊天正文区 UI 汉化为简体中文
//
// 安全与隔离约束：
// 1. 严格跳过聊天正文区（user-query、model-response、message-content、.markdown、code-block、pre、code）、
//    用户输入框文本（rich-textarea、[contenteditable="true"]）、侧栏历史会话标题（a[href*="/app/"]）
//    及插件自身 Shadow DOM（[data-plugin]、[data-gbpin]）。
// 2. 跳过所有 Material 图标字形（mat-icon / .google-symbols / .material-symbols*），绝不破坏图标渲染。
// 3. 记录每个已修改文本节点与属性的原始英文，卸载或关闭插件时 100% 还原。

import { translateUiString } from "./dict.js";

const EXCLUDE_SUBTREE_SELECTOR = [
  "user-query",
  "model-response",
  "message-content",
  ".query-content",
  ".response-container-content",
  ".markdown",
  "code-block",
  ".code-block",
  "pre",
  "code",
  "rich-textarea",
  '[contenteditable="true"]',
  'a[href*="/app/"]',
  "[data-plugin]",
  "[data-gbpin]",
  "mat-icon",
  ".mat-icon",
  ".google-symbols",
  ".material-symbols-outlined",
  ".material-symbols-rounded",
  ".material-icons",
  "svg",
  "script",
  "style",
  "noscript",
].join(", ");

const TRANSLATABLE_ATTRS = ["placeholder", "data-placeholder", "aria-label", "title"];

const SETTINGS_CSS = `
  :host { all: initial; display: block; font: 12.5px/1.45 "Google Sans", "Inter", "Noto Sans CJK SC", system-ui, sans-serif; color: var(--gb-opt-ink, #e8eaed); }
  * { box-sizing: border-box; }
  .zh-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.09);
  }
  .zh-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .zh-meta {
    font-size: 11.5px;
    color: var(--gb-opt-ink-dim, #9aa0a6);
  }
  .zh-btn {
    appearance: none;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.06);
    color: inherit;
    border-radius: 7px;
    padding: 4px 10px;
    font: inherit;
    font-size: 11.5px;
    cursor: pointer;
  }
  .zh-btn:hover { background: rgba(255, 255, 255, 0.12); }
`;

function isExcludedElement(el) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = (el.tagName || "").toLowerCase();
  if (
    tag === "script" ||
    tag === "style" ||
    tag === "noscript" ||
    tag === "svg" ||
    tag === "mat-icon" ||
    tag === "user-query" ||
    tag === "model-response" ||
    tag === "message-content" ||
    tag === "code-block" ||
    tag === "pre" ||
    tag === "code" ||
    tag === "rich-textarea"
  ) {
    return true;
  }
  try {
    return Boolean(el.matches?.(EXCLUDE_SUBTREE_SELECTOR) || el.closest?.(EXCLUDE_SUBTREE_SELECTOR));
  } catch {
    return false;
  }
}

export function mount(ctx) {
  // 记录已翻译的文本节点与元素属性，确保关闭/卸载时 100% 还原
  const origTextMap = new Map(); // Text -> original string
  const origAttrMap = new Map(); // Element -> Map<attrName, original string>

  let observer = null;
  let flushTimer = null;
  let pendingRoots = new Set();
  let disposed = false;
  let settingsHandle = null;
  let statsEl = null;

  function updateSettingsStats() {
    if (!statsEl) return;
    const count = origTextMap.size + origAttrMap.size;
    statsEl.textContent = `已汉化 ${count} 处界面文本与提示（聊天正文区与模型名称已严格跳过）`;
  }

  function translateTextNode(textNode) {
    if (!textNode || !textNode.isConnected) return;
    const parent = textNode.parentElement;
    if (!parent || isExcludedElement(parent)) return;
    const cur = textNode.nodeValue;
    if (!cur || !cur.trim()) return;
    const next = translateUiString(cur);
    if (!next || next === cur) return;
    if (!origTextMap.has(textNode)) {
      origTextMap.set(textNode, cur);
    }
    textNode.nodeValue = next;
  }

  function translateElementAttrs(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE || !el.isConnected) return;
    // 输入框本体的 placeholder/data-placeholder 允许汉化，其余被排除子树一律跳过
    const isComposerPlaceholderHost =
      el.tagName === "RICH-TEXTAREA" ||
      el.getAttribute?.("contenteditable") === "true" ||
      el.classList?.contains("ql-editor");
    if (!isComposerPlaceholderHost && isExcludedElement(el)) return;

    const attrs = isComposerPlaceholderHost ? ["placeholder", "data-placeholder", "aria-label"] : TRANSLATABLE_ATTRS;
    for (const attr of attrs) {
      const val = el.getAttribute?.(attr);
      if (!val) continue;
      const next = translateUiString(val);
      if (!next || next === val) continue;
      let rec = origAttrMap.get(el);
      if (!rec) {
        rec = new Map();
        origAttrMap.set(el, rec);
      }
      if (!rec.has(attr)) rec.set(attr, val);
      el.setAttribute(attr, next);
    }
  }

  function scanSubtree(root) {
    if (disposed || !root || !root.isConnected) return;
    if (root.nodeType === Node.TEXT_NODE) {
      translateTextNode(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE) return;

    // 先处理根节点自身属性（例如 rich-textarea / .ql-editor 的 data-placeholder）
    translateElementAttrs(root);
    if (isExcludedElement(root)) return;

    // 1. 扫描元素属性（placeholder / aria-label / title）
    const attrTargets = root.querySelectorAll?.(
      "[placeholder], [data-placeholder], [aria-label], [title]"
    );
    if (attrTargets) {
      for (const el of attrTargets) {
        translateElementAttrs(el);
      }
    }

    // 2. 用 TreeWalker 跳过整个排除子树（聊天正文区、代码块、图标、历史标题），高效扫描 UI 文本节点
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          return isExcludedElement(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let cur = walker.nextNode();
    while (cur) {
      translateTextNode(cur);
      cur = walker.nextNode();
    }
  }

  function pruneDisconnected() {
    for (const node of origTextMap.keys()) {
      if (!node.isConnected) origTextMap.delete(node);
    }
    for (const el of origAttrMap.keys()) {
      if (!el.isConnected) origAttrMap.delete(el);
    }
  }

  function flushPending() {
    flushTimer = null;
    if (disposed || document.hidden) return;
    const roots = [...pendingRoots];
    pendingRoots.clear();
    if (roots.length > 24) {
      scanSubtree(document.body);
    } else {
      for (const r of roots) {
        if (r && r.isConnected) scanSubtree(r);
      }
    }
    pruneDisconnected();
    updateSettingsStats();
  }

  function scheduleScan(node) {
    if (disposed || !node) return;
    pendingRoots.add(node);
    if (flushTimer) return;
    flushTimer = setTimeout(flushPending, 60);
  }

  function restoreAll() {
    for (const [textNode, orig] of origTextMap.entries()) {
      try {
        if (textNode.isConnected) textNode.nodeValue = orig;
      } catch {}
    }
    origTextMap.clear();

    for (const [el, attrs] of origAttrMap.entries()) {
      try {
        if (!el.isConnected) continue;
        for (const [attr, orig] of attrs.entries()) {
          el.setAttribute(attr, orig);
        }
      } catch {}
    }
    origAttrMap.clear();
  }

  const onVisibilityChange = () => {
    if (!disposed && !document.hidden) {
      scheduleScan(document.body);
    }
  };

  if (typeof document !== "undefined" && document.body) {
    scanSubtree(document.body);
    observer = new MutationObserver((records) => {
      if (disposed || document.hidden) return;
      for (const rec of records) {
        if (rec.type === "characterData") {
          if (rec.target) scheduleScan(rec.target);
        } else if (rec.type === "attributes") {
          if (rec.target instanceof Element) translateElementAttrs(rec.target);
        } else if (rec.addedNodes && rec.addedNodes.length > 0) {
          for (const n of rec.addedNodes) {
            if (n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.TEXT_NODE) {
              scheduleScan(n);
            }
          }
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS,
    });
    document.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
  }

  // 注册插件设置面板（Shadow DOM 隔离）
  settingsHandle = ctx.ui.registerSlot("settings", ({ shadow, container }) => {
    const style = document.createElement("style");
    style.textContent = SETTINGS_CSS;
    shadow.prepend(style);

    const card = document.createElement("div");
    card.className = "zh-card";
    const row = document.createElement("div");
    row.className = "zh-row";
    statsEl = document.createElement("span");
    statsEl.className = "zh-meta";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "zh-btn";
    btn.textContent = "重新扫描界面";
    btn.addEventListener("click", () => {
      if (document.body) scanSubtree(document.body);
      pruneDisconnected();
      updateSettingsStats();
    });
    row.append(statsEl, btn);
    card.append(row);
    container.replaceChildren(card);
    updateSettingsStats();

    return () => {
      statsEl = null;
    };
  });

  return {
    unmount() {
      disposed = true;
      clearTimeout(flushTimer);
      flushTimer = null;
      pendingRoots.clear();
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (settingsHandle) {
        settingsHandle.dispose();
        settingsHandle = null;
      }
      restoreAll();
    },
  };
}
