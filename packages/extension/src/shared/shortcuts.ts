/**
 * 真实快捷键键位。
 *
 * 用户在 chrome://extensions/shortcuts 改过键之后，界面里写死的 "Alt+Q" 就是错的；
 * 所有提示都从这里现读，避免"照着提示按了没反应"。
 */
export async function currentShortcuts(): Promise<Record<string, string>> {
  try {
    const commands = await chrome.commands.getAll();
    const map: Record<string, string> = {};
    for (const command of commands) {
      if (command.name) map[command.name] = command.shortcut ?? '';
    }
    return map;
  } catch {
    return {};
  }
}

/** 把 root 里 [data-hotkey="<command>"] 的文案换成真实键位；没绑定时写「未绑定」。 */
export async function fillHotkeyHints(root: ParentNode = document): Promise<void> {
  const nodes = root.querySelectorAll<HTMLElement>('[data-hotkey]');
  if (!nodes.length) return;
  const map = await currentShortcuts();
  for (const node of nodes) {
    const command = node.getAttribute('data-hotkey') ?? '';
    if (!command) continue;
    const key = map[command] ?? '';
    node.textContent = key || '未绑定';
  }
}
