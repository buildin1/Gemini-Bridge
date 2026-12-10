// Gemini 网页界面英文 -> 简体中文词典（仅用于非聊天正文区的 UI 控件、菜单、侧栏与提示条）
//
// 原则：
// 1. 绝不翻译模型代号（如 Neon / 4 Hydrogen / 4 Neon / 4 Carbon）与品牌名（Antigravity / Gemini）。
// 2. 精确匹配优先；带快捷键后缀（如 "Switch model (^⇧M)"、"Dictate (^⇧D)"）由正则规则自动保留快捷键。

export const EXACT_DICT = Object.freeze({
  // 左侧栏导航与笔记本
  "New chat": "新建对话",
  "New Chat": "新建对话",
  "Library": "资料库",
  "Images": "图片",
  "Scheduled": "定时任务",
  "Daily brief": "每日简报",
  "More": "更多",
  "Less": "收起",
  "Notebooks": "笔记本",
  "New notebook": "新建笔记本",
  "Untitled notebook": "未命名笔记本",
  "All": "全部",
  "Recent": "最近",
  "Recent chats": "最近对话",
  "Chats": "对话",
  "Explore Gems": "探索 Gems",
  "Gem manager": "Gem 管理",
  "Gems": "Gems 助手",
  "My Stuff": "我的内容",
  "Activity": "活动记录",
  "Settings": "设置",
  "Settings & help": "设置与帮助",
  "Help": "帮助",
  "Search": "搜索",
  "Search chats": "搜索对话",

  // 设置与账号菜单
  "Account": "账号",
  "Usage limits": "用量限额",
  "Manage subscription": "管理订阅",
  "Upgrade to Google AI Ultra": "升级至 Google AI Ultra",
  "Upgrade to Google AI Pro": "升级至 Google AI Pro",
  "Upgrade": "升级套餐",
  "Preferences": "偏好设置",
  "Personal Intelligence": "个人智能",
  "Avatar": "虚拟形象",
  "Theme": "外观主题",
  "Light": "浅色",
  "Dark": "深色",
  "System": "跟随系统",
  "Light theme": "浅色主题",
  "Dark theme": "深色主题",
  "Task settings": "任务设置",
  "Browser": "浏览器",
  "Channels": "消息频道",
  "Cart and orders": "购物车与订单",
  "Developer Mode": "开发者模式",
  "Keyboard shortcuts": "快捷键",
  "Data & privacy": "数据与隐私",
  "Import memory to Gemini": "导入记忆到 Gemini",
  "Your public links": "我的公开链接",
  "Public links": "公开链接",
  "Send feedback": "发送反馈",
  "Location": "位置",
  "Gemini History": "Gemini 历史记录",
  "Saved info": "已保存的信息",
  "Extensions": "扩展应用",
  "Apps": "应用",
  "Language": "语言",
  "Sign out": "退出登录",
  "Sign in": "登录",
  "Get app": "获取应用",

  // 顶部与任务状态胶囊
  "Complete": "已完成",
  "Completed": "已完成",
  "Running": "运行中",
  "In progress": "进行中",
  "Waiting for your input": "等待你的确认",
  "Paused": "已暂停",
  "Failed": "已失败",
  "Stopped": "已停止",
  "Share": "分享",
  "Share & export": "分享与导出",
  "Export": "导出",

  // 输入区、上传菜单与模型说明（模型名 4 Hydrogen / 4 Neon / 4 Carbon 保持原样）
  "Upload files": "上传文件",
  "Upload image": "上传图片",
  "Add files": "添加文件",
  "Add from Drive": "从云端硬盘添加",
  "More uploads": "更多上传方式",
  "Google Photos": "Google 相册",
  "Import code": "导入代码",
  "Drive": "云端硬盘",
  "Files": "文件",
  "Tools": "工具",
  "Everyday help": "日常助手",
  "Deeper analysis": "深度分析",
  "Code & complex work": "编程与复杂任务",
  "Switch model": "切换模型",
  "Dictate": "语音输入",
  "Use microphone": "使用麦克风",
  "Submit": "发送",
  "Send": "发送",
  "Send message": "发送消息",
  "Stop": "停止",
  "Stop response": "停止生成",
  "Ask Gemini": "向 Gemini 提问",
  "Ask a follow-up": "继续追问",
  "Describe a task": "描述你的任务",
  "Enter a prompt here": "在此输入提示词",
  "Gemini is AI and can make mistakes.": "Gemini 为 AI，可能会出错。",
  "Gemini can make mistakes, so double-check it": "Gemini 可能会出错，请注意核对重要信息",

  // @ 提及与技能/连接器弹层
  "Skills": "技能",
  "Connectors": "连接器",
  "View all skills": "查看全部技能",
  "Task": "任务",
  "Chat": "对话",

  // 通用菜单/弹窗操作按钮与工具提示
  "Main menu": "主菜单",
  "Expand menu": "展开侧栏",
  "Collapse menu": "收起侧栏",
  "Hide sidebar": "收起侧栏",
  "Show sidebar": "展开侧栏",
  "More options": "更多选项",
  "Filter": "筛选",
  "Pin": "置顶",
  "Unpin": "取消置顶",
  "Rename": "重命名",
  "Delete": "删除",
  "Edit": "编辑",
  "Copy": "复制",
  "Copied": "已复制",
  "Cancel": "取消",
  "Confirm": "确认",
  "Save": "保存",
  "Close": "关闭",
  "Done": "完成",
  "Back": "返回",
  "Next": "下一步",
  "Reset": "重置",
  "Learn more": "了解更多",
  "Allow": "允许",
  "Don't allow": "不允许",
  "Allow once": "允许一次",
  "Always allow": "始终允许",
  "This action has been flagged as potentially unsafe.": "此操作已被标记为存在潜在风险。",
});

// 大小写不敏感索引（仅在精确键未命中时回退）
export const LOWER_DICT = (() => {
  const m = new Map();
  for (const [en, zh] of Object.entries(EXACT_DICT)) {
    m.set(en.toLowerCase(), zh);
  }
  return m;
})();

// 带快捷键后缀的工具提示正则，如 "Switch model (^⇧M)"、"Dictate (^⇧D)"
const SHORTCUT_SUFFIX_RE = /^(.+?)\s*(\([^)]{1,18}\))$/;

export function translateUiString(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120) return null;
  // 已经包含中文则跳过，避免重复处理
  if (/[\u4e00-\u9fff]/.test(trimmed)) return null;

  const exact = EXACT_DICT[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }

  const lower = LOWER_DICT.get(trimmed.toLowerCase());
  if (lower) {
    return raw.replace(trimmed, lower);
  }

  // 处理 "Switch model (^⇧M)" / "Dictate (^⇧D)" / "New chat (Ctrl+Shift+O)" 等带快捷键提示
  const m = SHORTCUT_SUFFIX_RE.exec(trimmed);
  if (m) {
    const base = m[1].trim();
    const suffix = m[2];
    const baseZh = EXACT_DICT[base] || LOWER_DICT.get(base.toLowerCase());
    if (baseZh) {
      return raw.replace(trimmed, `${baseZh} ${suffix}`);
    }
  }

  return null;
}
