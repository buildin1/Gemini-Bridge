// Prism Web 侧栏三级项目分区（项目 -> 子项目 -> 会话条目）
//
// 设计约束：
// - 挂载在独立 Shadow DOM（data-plugin="prism-web"）的 sidebar 插槽中
// - 不改动 Gemini 原生 All/最近 标题，不重新引入自定义会话收起按钮
// - 数据完全存储在插件隔离 storage 命名空间（"partitions"）中，视觉与光学主题保持一致

import { buildThemeVarsCss } from "./themes.js";

const CHAT_PATH_RE = /^\/(?:u\/\d+\/)?app\/[\w-]+$/;

const PARTITIONS_CSS = `
  :host { all: initial; display: block; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--pw-border); }
  * { box-sizing: border-box; }
  .pw-part {
    font: 12.5px/1.35 "Google Sans", "Inter", "Noto Sans CJK SC", system-ui, sans-serif;
    color: var(--pw-ink);
    padding: 0 4px 4px;
  }
  .pw-part-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px 6px;
    color: var(--pw-ink-sec);
    font-size: 11.5px;
    font-weight: 600;
  }
  .pw-part-title { flex: 1 1 auto; }
  .pw-part-btn {
    appearance: none;
    border: 1px solid transparent;
    background: none;
    color: var(--pw-ink-muted);
    border-radius: 7px;
    padding: 2px 6px;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    transition: transform var(--pw-dur-fast) var(--pw-spring), background var(--pw-dur-fast) ease, color var(--pw-dur-fast) ease;
  }
  .pw-part-btn:hover {
    background: var(--pw-surface-hover);
    color: var(--pw-ink);
    transform: translateY(-0.5px);
  }
  .pw-proj {
    border-radius: 10px;
    margin-bottom: 4px;
    background: var(--pw-surface);
    border: 1px solid var(--pw-border);
    box-shadow: var(--pw-highlight);
    overflow: hidden;
  }
  .pw-proj-row, .pw-sub-row, .pw-item-row {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 8px;
    cursor: pointer;
    transition: background var(--pw-dur-fast) ease, transform var(--pw-dur-fast) var(--pw-spring);
  }
  .pw-proj-row:hover, .pw-sub-row:hover, .pw-item-row:hover {
    background: var(--pw-surface-hover);
  }
  .pw-proj-name {
    flex: 1 1 auto;
    font-weight: 600;
    font-size: 12px;
    color: var(--pw-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pw-caret {
    font-size: 9px;
    color: var(--pw-ink-muted);
    transition: transform var(--pw-dur-fast) var(--pw-spring);
  }
  .pw-caret[data-open="true"] { transform: rotate(90deg); }
  .pw-sub-list {
    padding: 0 4px 4px 10px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pw-sub {
    border-left: 1px solid var(--pw-border-strong);
    padding-left: 6px;
  }
  .pw-sub-name {
    flex: 1 1 auto;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--pw-ink-sec);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pw-item-list {
    padding-left: 10px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .pw-item-title {
    flex: 1 1 auto;
    font-size: 11.5px;
    color: var(--pw-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pw-count {
    font-size: 10px;
    color: var(--pw-ink-muted);
    background: var(--pw-accent-soft);
    border-radius: 999px;
    padding: 0 5px;
    line-height: 15px;
  }
  .pw-empty {
    padding: 4px 8px 6px;
    font-size: 11px;
    color: var(--pw-ink-muted);
  }
  .pw-inline-form {
    display: flex;
    gap: 4px;
    padding: 4px 8px 6px;
  }
  .pw-input {
    flex: 1 1 auto;
    min-width: 0;
    border: 1px solid var(--pw-border-strong);
    background: var(--pw-surface-elev);
    color: var(--pw-ink);
    border-radius: 7px;
    padding: 3px 7px;
    font: inherit;
    font-size: 11.5px;
    outline: none;
  }
  .pw-input:focus { border-color: var(--pw-accent); }
  @media (prefers-reduced-motion: reduce) {
    .pw-part-btn, .pw-proj-row, .pw-sub-row, .pw-item-row, .pw-caret {
      transition: none !important;
    }
  }
`;

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeTree(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && typeof p === "object" && p.id && p.name)
    .map((p) => ({
      id: String(p.id),
      name: String(p.name),
      open: p.open !== false,
      children: Array.isArray(p.children)
        ? p.children
            .filter((s) => s && typeof s === "object" && s.id && s.name)
            .map((s) => ({
              id: String(s.id),
              name: String(s.name),
              open: s.open !== false,
              items: Array.isArray(s.items)
                ? s.items
                    .filter((it) => it && typeof it === "object" && typeof it.path === "string")
                    .map((it) => ({
                      path: it.path,
                      title: String(it.title || it.path),
                    }))
                : [],
            }))
        : [],
    }));
}

export function createSidebarPartitionsController({ ctx, getPreset, getMotion }) {
  let slotHandle = null;
  let styleEl = null;
  let projects = [];
  let knownChats = new Map(); // path -> title
  let formState = null; // { mode: "project" | "sub", parentId?: string }

  function currentAccountKey() {
    const m = /^\/u\/(\d+)/.exec(location.pathname || "");
    return m ? `u${m[1]}` : "u0";
  }

  async function loadTree() {
    const raw = await ctx.storage.get("partitions", currentAccountKey(), []);
    projects = normalizeTree(raw);
    render();
  }

  async function saveTree() {
    await ctx.storage.set("partitions", currentAccountKey(), projects);
    render();
  }

  function navigateToChat(path) {
    if (!CHAT_PATH_RE.test(path)) return;
    const anchor = document.querySelector(`a[href="${CSS.escape(path)}"]`);
    if (anchor) {
      anchor.click();
      return;
    }
    try {
      location.assign(path);
    } catch {}
  }

  function currentChatInfo() {
    const path = location.pathname || "";
    if (!CHAT_PATH_RE.test(path)) return null;
    const title = knownChats.get(path) || document.title?.replace(/\s*[-–|].*$/, "").trim() || path;
    return { path, title };
  }

  function render() {
    if (!slotHandle) return;
    const { shadow, container } = slotHandle;
    const preset = getPreset();
    const springMotion = getMotion();
    const t = ctx.i18n.t;

    if (!styleEl) {
      styleEl = document.createElement("style");
      shadow.prepend(styleEl);
    }
    styleEl.textContent = `${buildThemeVarsCss(preset, { springMotion })}\n${PARTITIONS_CSS}`;

    const root = document.createElement("div");
    root.className = "pw-part pw-scope";

    const head = document.createElement("div");
    head.className = "pw-part-head";
    const titleSpan = document.createElement("span");
    titleSpan.className = "pw-part-title";
    titleSpan.textContent = t("prism.partitions.title");
    const addProjBtn = document.createElement("button");
    addProjBtn.type = "button";
    addProjBtn.className = "pw-part-btn";
    addProjBtn.textContent = `+ ${t("prism.partitions.newProject")}`;
    addProjBtn.addEventListener("click", () => {
      formState = formState?.mode === "project" ? null : { mode: "project" };
      render();
    });
    head.append(titleSpan, addProjBtn);
    root.append(head);

    if (formState?.mode === "project") {
      root.append(buildInlineForm(t("prism.partitions.projectPlaceholder"), async (name) => {
        projects.push({ id: makeId("prj"), name, open: true, children: [] });
        formState = null;
        await saveTree();
      }));
    }

    if (projects.length === 0) {
      const empty = document.createElement("div");
      empty.className = "pw-empty";
      empty.textContent = t("prism.partitions.empty");
      root.append(empty);
    } else {
      for (const proj of projects) {
        const projEl = document.createElement("div");
        projEl.className = "pw-proj";

        const pRow = document.createElement("div");
        pRow.className = "pw-proj-row";
        const caret = document.createElement("span");
        caret.className = "pw-caret";
        caret.setAttribute("data-open", String(proj.open));
        caret.textContent = "▸";
        const pName = document.createElement("span");
        pName.className = "pw-proj-name";
        pName.textContent = proj.name;

        const addSubBtn = document.createElement("button");
        addSubBtn.type = "button";
        addSubBtn.className = "pw-part-btn";
        addSubBtn.textContent = "+";
        addSubBtn.title = t("prism.partitions.newSub");
        addSubBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          proj.open = true;
          formState =
            formState?.mode === "sub" && formState.parentId === proj.id
              ? null
              : { mode: "sub", parentId: proj.id };
          render();
        });

        const delProjBtn = document.createElement("button");
        delProjBtn.type = "button";
        delProjBtn.className = "pw-part-btn";
        delProjBtn.textContent = "×";
        delProjBtn.title = t("prism.partitions.delete");
        delProjBtn.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          projects = projects.filter((p) => p.id !== proj.id);
          await saveTree();
        });

        pRow.addEventListener("click", async () => {
          proj.open = !proj.open;
          await saveTree();
        });
        pRow.append(caret, pName, addSubBtn, delProjBtn);
        projEl.append(pRow);

        if (proj.open) {
          const subList = document.createElement("div");
          subList.className = "pw-sub-list";

          if (formState?.mode === "sub" && formState.parentId === proj.id) {
            subList.append(buildInlineForm(t("prism.partitions.subPlaceholder"), async (name) => {
              proj.children.push({ id: makeId("sub"), name, open: true, items: [] });
              formState = null;
              await saveTree();
            }));
          }

          for (const sub of proj.children) {
            const subEl = document.createElement("div");
            subEl.className = "pw-sub";

            const sRow = document.createElement("div");
            sRow.className = "pw-sub-row";
            const sCaret = document.createElement("span");
            sCaret.className = "pw-caret";
            sCaret.setAttribute("data-open", String(sub.open));
            sCaret.textContent = "▸";
            const sName = document.createElement("span");
            sName.className = "pw-sub-name";
            sName.textContent = sub.name;
            const cnt = document.createElement("span");
            cnt.className = "pw-count";
            cnt.textContent = String(sub.items.length);

            const archiveHereBtn = document.createElement("button");
            archiveHereBtn.type = "button";
            archiveHereBtn.className = "pw-part-btn";
            archiveHereBtn.textContent = "+";
            archiveHereBtn.title = t("prism.partitions.archiveCurrent");
            archiveHereBtn.addEventListener("click", async (ev) => {
              ev.stopPropagation();
              const info = currentChatInfo();
              if (!info) return;
              if (!sub.items.some((i) => i.path === info.path)) {
                sub.items.unshift(info);
                sub.open = true;
                await saveTree();
              }
            });

            const delSubBtn = document.createElement("button");
            delSubBtn.type = "button";
            delSubBtn.className = "pw-part-btn";
            delSubBtn.textContent = "×";
            delSubBtn.title = t("prism.partitions.delete");
            delSubBtn.addEventListener("click", async (ev) => {
              ev.stopPropagation();
              proj.children = proj.children.filter((s) => s.id !== sub.id);
              await saveTree();
            });

            sRow.addEventListener("click", async () => {
              sub.open = !sub.open;
              await saveTree();
            });
            sRow.append(sCaret, sName, cnt, archiveHereBtn, delSubBtn);
            subEl.append(sRow);

            if (sub.open && sub.items.length > 0) {
              const itemsEl = document.createElement("div");
              itemsEl.className = "pw-item-list";
              for (const item of sub.items) {
                const iRow = document.createElement("div");
                iRow.className = "pw-item-row";
                const iTitle = document.createElement("span");
                iTitle.className = "pw-item-title";
                iTitle.textContent = knownChats.get(item.path) || item.title;
                iTitle.title = iTitle.textContent;
                const rmBtn = document.createElement("button");
                rmBtn.type = "button";
                rmBtn.className = "pw-part-btn";
                rmBtn.textContent = "×";
                rmBtn.title = t("prism.partitions.removeItem");
                rmBtn.addEventListener("click", async (ev) => {
                  ev.stopPropagation();
                  sub.items = sub.items.filter((x) => x.path !== item.path);
                  await saveTree();
                });
                iRow.addEventListener("click", () => navigateToChat(item.path));
                iRow.append(iTitle, rmBtn);
                itemsEl.append(iRow);
              }
              subEl.append(itemsEl);
            }
            subList.append(subEl);
          }
          projEl.append(subList);
        }
        root.append(projEl);
      }
    }

    container.replaceChildren(root);
  }

  function buildInlineForm(placeholder, onSubmit) {
    const form = document.createElement("form");
    form.className = "pw-inline-form";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "pw-input";
    input.placeholder = placeholder;
    input.maxLength = 48;
    const ok = document.createElement("button");
    ok.type = "submit";
    ok.className = "pw-part-btn";
    ok.textContent = "✓";
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      await onSubmit(val);
    });
    form.append(input, ok);
    queueMicrotask(() => input.focus());
    return form;
  }

  function mount() {
    if (slotHandle) {
      render();
      return;
    }
    slotHandle = ctx.ui.registerSlot("sidebar", () => {
      return () => {
        styleEl = null;
      };
    });
    loadTree();
  }

  function unmount() {
    if (slotHandle) {
      slotHandle.dispose();
      slotHandle = null;
    }
    styleEl = null;
  }

  return {
    setEnabled(enabled) {
      if (enabled) mount();
      else unmount();
    },
    updateKnownChats(chatsMap) {
      if (chatsMap && typeof chatsMap === "object") {
        knownChats = new Map(Object.entries(chatsMap));
        if (slotHandle) render();
      }
    },
    refreshTheme: () => {
      if (slotHandle) render();
    },
    reload: loadTree,
    dispose: unmount,
  };
}
