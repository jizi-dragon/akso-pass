// UI 到后台的请求包装

import { getForwardingLogger } from '../shared/log';
import { installLogForwarding } from '../shared/forward-log';
import type { RuntimeRequest, RuntimeResponse } from '../shared/messages';

// sendMessage 超时（ms）
const SEND_TIMEOUT_MS = 10_000;

const log = getForwardingLogger('ui.send');
installLogForwarding();

// 合成失败响应
function synthFailure<K extends RuntimeRequest['kind']>(
  kind: K,
  error: string,
): { kind: K; result: { ok: false; error: string } } {
  return { kind, result: { ok: false, error } };
}

export function send(req: RuntimeRequest, timeoutMs: number = SEND_TIMEOUT_MS): Promise<RuntimeResponse> {
  const kind = req.kind;
  return new Promise<RuntimeResponse>((resolve) => {
    let settled = false;
    const finish = (res: RuntimeResponse): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const timer = setTimeout(() => {
      log.warn('send(%s) 超时 %dms 无应答 ⇒ 按失败处理（后台忙/SW 未起/页面是重载前的旧页面）',
        kind, timeoutMs);
      finish(synthFailure(kind, `后台无应答（超时 ${timeoutMs / 1000}s）：请重新加载扩展或刷新本页`) as RuntimeResponse);
    }, timeoutMs);

    try {
      chrome.runtime.sendMessage(req, (res: RuntimeResponse | undefined) => {
        // 读 lastError
        const err = chrome.runtime.lastError;
        if (err) {
          log.warn('send(%s) 失败：%s', kind, err.message ?? String(err));
          finish(synthFailure(kind, `扩展后台不可达：${err.message ?? '未知原因'}`) as RuntimeResponse);
          return;
        }
        if (!res || typeof res !== 'object' || typeof (res as { kind?: unknown }).kind !== 'string') {
          log.warn('send(%s) 收到空应答（无接收端或后台未回）⇒ 合成失败响应', kind);
          finish(synthFailure(kind, '扩展后台未返回结果（可能正在启动）：请重试') as RuntimeResponse);
          return;
        }
        finish(res);
      });
    } catch (e) {
      // 取异常消息文本
      const msg = e instanceof Error ? e.message : String(e);
      log.warn('send(%s) 同步抛错：%s', kind, msg);
      finish(synthFailure(kind, `扩展上下文已失效：${msg}`) as RuntimeResponse);
    }
  });
}
