// 跨环境日志转发适配器

import { setForwarder } from './log';

/** 幂等标记：同一页面里重复调用只装一次 */
let installed = false;

// 装上跨环境日志转发器
export function installLogForwarding(): void {
  if (installed) {
    return;
  }
  installed = true;
  setForwarder((rec) => {
    try {
      //   单条消息上限 50 条），前端也就此保留"攒批"的余地。
      chrome.runtime.sendMessage({ kind: 'ql.log', records: [rec] }, () => {
        // （SW 已回收 / 页面正在关闭时必然走到这里，属正常。）
        void chrome.runtime.lastError;
      });
    } catch {
    }
  });
}
