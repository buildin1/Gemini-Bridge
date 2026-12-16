// skill-injector 插件入口：管理需要随 @Gemini Bridge 同步注入的 @技能（Skill）列表
//
// 特性：
// 1. 在控制面板「插件」设置插槽（Shadow DOM 隔离）中提供技能增删、单项启停与批量粘贴支持。
// 2. 技能列表持久化保存在插件独立存储命名空间（config / skills），跨会话/跨标签自动同步。
// 3. 通过 CustomEvent("gemini-bridge:skill-injector-config") 与主浮岛通信；
//    关闭或卸载插件时立即广播空列表，零残留、无需刷新页面。

export const SKILL_CONFIG_EVENT = "gemini-bridge:skill-injector-config";
export const SKILL_QUERY_EVENT = "gemini-bridge:skill-injector-query";
const STORAGE_NS = "config";
const STORAGE_KEY = "skills";
const MAX_SKILLS = 24;

export function normalizeSkillName(raw) {
  return String(raw ?? "")
    .trim()
    .replace(/^@+/, "")
    .replace(/^user:/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSkillList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const name = normalizeSkillName(typeof item === "string" ? item : item?.name);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      enabled: typeof item === "object" && item !== null ? item.enabled !== false : true,
    });
    if (out.length >= MAX_SKILLS) break;
  }
  return out;
}

export function parseSkillInput(rawText) {
  return String(rawText ?? "")
    .split(/[,，;\n\r\t]+/)
    .map(normalizeSkillName)
    .filter(Boolean);
}

const SETTINGS_CSS = `
  :host {
    all: initial;
    display: block;
    font: 12.5px/1.45 "Google Sans", "Inter", "Noto Sans CJK SC", system-ui, sans-serif;
    color: var(--gb-opt-ink, #e8eaed);
  }
  * { box-sizing: border-box; }
  .si-card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.09);
  }
  .si-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .si-meta {
    font-size: 11.5px;
    color: var(--gb-opt-ink-dim, #9aa0a6);
  }
  .si-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 500;
    color: #8ab4f8;
    background: rgba(138, 180, 248, 0.14);
    border: 1px solid rgba(138, 180, 248, 0.28);
    white-space: nowrap;
  }
  .si-form {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .si-input {
    flex: 1 1 auto;
    min-width: 0;
    height: 30px;
    padding: 0 9px;
    border-radius: 7px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(0, 0, 0, 0.22);
    color: inherit;
    font: inherit;
    font-size: 12px;
    outline: none;
    transition: border-color 140ms ease, background 140ms ease;
  }
  .si-input::placeholder {
    color: rgba(154, 160, 166, 0.72);
  }
  .si-input:focus {
    border-color: rgba(138, 180, 248, 0.65);
    background: rgba(0, 0, 0, 0.32);
  }
  .si-add-btn {
    appearance: none;
    flex: none;
    height: 30px;
    padding: 0 11px;
    border-radius: 7px;
    border: 1px solid rgba(138, 180, 248, 0.36);
    background: rgba(138, 180, 248, 0.16);
    color: #aecbfa;
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background 140ms ease, border-color 140ms ease;
  }
  .si-add-btn:hover {
    background: rgba(138, 180, 248, 0.25);
    border-color: rgba(138, 180, 248, 0.55);
  }
  .si-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .si-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 8px;
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.035);
    border: 1px solid rgba(255, 255, 255, 0.07);
  }
  .si-item[data-enabled="false"] {
    opacity: 0.58;
  }
  .si-item-main {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1 1 auto;
    cursor: pointer;
    user-select: none;
  }
  .si-check {
    margin: 0;
    accent-color: #8ab4f8;
    cursor: pointer;
  }
  .si-name {
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 12px;
    color: inherit;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .si-del {
    appearance: none;
    flex: none;
    width: 22px;
    height: 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 5px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--gb-opt-ink-dim, #9aa0a6);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease;
  }
  .si-del:hover {
    background: rgba(242, 139, 130, 0.16);
    color: #f28b82;
  }
  .si-empty {
    font-size: 11.5px;
    color: var(--gb-opt-ink-dim, #9aa0a6);
    padding: 4px 2px;
  }
  .si-hint {
    font-size: 11px;
    color: var(--gb-opt-ink-dim, #9aa0a6);
    opacity: 0.85;
  }
`;

export async function mount(ctx) {
  let disposed = false;
  let skills = normalizeSkillList(await ctx.storage.get(STORAGE_NS, STORAGE_KEY, []));
  let settingsHandle = null;
  let renderFn = null;

  function activeSkillNames() {
    return skills.filter((s) => s.enabled).map((s) => s.name);
  }

  function broadcast(enabled = true) {
    const active = enabled ? activeSkillNames() : [];
    try {
      ctx.events.emit("config", { enabled, skills: active });
    } catch {}
    if (typeof document !== "undefined" && typeof CustomEvent === "function") {
      document.dispatchEvent(
        new CustomEvent(SKILL_CONFIG_EVENT, {
          detail: { enabled, skills: active },
        })
      );
    }
  }

  async function saveSkills(nextList) {
    skills = normalizeSkillList(nextList);
    await ctx.storage.set(STORAGE_NS, STORAGE_KEY, skills);
    broadcast(true);
    renderFn?.();
  }

  const onQuery = () => {
    if (!disposed) broadcast(true);
  };
  if (typeof document !== "undefined") {
    document.addEventListener(SKILL_QUERY_EVENT, onQuery);
  }

  settingsHandle = ctx.ui.registerSlot("settings", ({ shadow, container }) => {
    const style = document.createElement("style");
    style.textContent = SETTINGS_CSS;
    shadow.prepend(style);

    const card = document.createElement("div");
    card.className = "si-card";

    const head = document.createElement("div");
    head.className = "si-head";
    const meta = document.createElement("span");
    meta.className = "si-meta";
    meta.textContent = "随 @Gemini Bridge 同步注入以下 @技能";
    const badge = document.createElement("span");
    badge.className = "si-badge";
    head.append(meta, badge);

    const form = document.createElement("form");
    form.className = "si-form";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "si-input";
    input.placeholder = "输入技能名，如 work 或 adb-device（逗号分隔可批量添加）";
    input.setAttribute("aria-label", "技能名称");
    const addBtn = document.createElement("button");
    addBtn.type = "submit";
    addBtn.className = "si-add-btn";
    addBtn.textContent = "添加";
    form.append(input, addBtn);

    const listEl = document.createElement("div");
    listEl.className = "si-list";

    const hint = document.createElement("div");
    hint.className = "si-hint";
    hint.textContent = "提示：填写 Gemini「@」菜单中显示的技能名称（不含 @）。每次发消息自动注入连接器时会一并挂载，防止上下文压缩后遗忘规范。";

    const renderList = () => {
      const enabledCount = skills.filter((s) => s.enabled).length;
      badge.textContent = `已启用 ${enabledCount} / ${skills.length}`;
      listEl.replaceChildren();
      if (skills.length === 0) {
        const empty = document.createElement("div");
        empty.className = "si-empty";
        empty.textContent = "尚未配置技能。添加技能名后，注入 @Gemini Bridge 时将自动附带对应 @技能。";
        listEl.append(empty);
        return;
      }
      for (const item of skills) {
        const row = document.createElement("div");
        row.className = "si-item";
        row.setAttribute("data-enabled", String(item.enabled));

        const label = document.createElement("label");
        label.className = "si-item-main";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "si-check";
        cb.checked = item.enabled;
        cb.addEventListener("change", () => {
          const next = skills.map((s) =>
            s.name.toLowerCase() === item.name.toLowerCase() ? { ...s, enabled: cb.checked } : s
          );
          saveSkills(next);
        });
        const nameSpan = document.createElement("span");
        nameSpan.className = "si-name";
        nameSpan.textContent = `@${item.name}`;
        nameSpan.title = `@${item.name}`;
        label.append(cb, nameSpan);

        const del = document.createElement("button");
        del.type = "button";
        del.className = "si-del";
        del.title = `移除 @${item.name}`;
        del.setAttribute("aria-label", `移除 ${item.name}`);
        del.textContent = "×";
        del.addEventListener("click", () => {
          const next = skills.filter((s) => s.name.toLowerCase() !== item.name.toLowerCase());
          saveSkills(next);
        });

        row.append(label, del);
        listEl.append(row);
      }
    };

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const parsed = parseSkillInput(input.value);
      if (parsed.length === 0) return;
      const merged = [...skills];
      for (const name of parsed) {
        const existing = merged.find((s) => s.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.enabled = true;
        } else {
          merged.push({ name, enabled: true });
        }
      }
      input.value = "";
      saveSkills(merged);
    });

    card.append(head, form, listEl, hint);
    container.replaceChildren(card);
    renderFn = renderList;
    renderList();

    return () => {
      renderFn = null;
    };
  });

  broadcast(true);

  return {
    async update(nextCtx, change) {
      if (disposed) return;
      if (change?.namespace === STORAGE_NS && change?.value && typeof change.value === "object") {
        skills = normalizeSkillList(change.value[STORAGE_KEY]);
      } else {
        skills = normalizeSkillList(await nextCtx.storage.get(STORAGE_NS, STORAGE_KEY, []));
      }
      broadcast(true);
      renderFn?.();
    },
    unmount() {
      disposed = true;
      if (typeof document !== "undefined") {
        document.removeEventListener(SKILL_QUERY_EVENT, onQuery);
      }
      if (settingsHandle) {
        settingsHandle.dispose();
        settingsHandle = null;
      }
      renderFn = null;
      broadcast(false);
    },
  };
}
