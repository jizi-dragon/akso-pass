// 侧栏独立管理入口：只在当前云端账号为管理员时显示。
// 个人中心的管理台会切换页内视图，因此继续由 admin-panel.ts 驱动；其余三页复用此处的读取逻辑。
import { LOCAL_KEYS } from '../shared/constants';
import { send } from './send';

export async function checkSidebarAdmin(): Promise<boolean> {
  try {
    const reply = await send({ kind: 'cloud.admin.access' });
    return reply.kind === 'cloud.admin.access' && reply.result.ok && reply.result.data.admin;
  } catch {
    return false;
  }
}

export function initSidebarAdmin(): void {
  const link = document.querySelector<HTMLAnchorElement>('.sb-admin-link');
  if (!link) return;
  let seq = 0;
  const refresh = async (): Promise<void> => {
    const mine = ++seq;
    const allowed = await checkSidebarAdmin();
    if (mine === seq) link.hidden = !allowed;
  };
  void refresh();
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[LOCAL_KEYS.cloudAuth]) void refresh();
  });
}
