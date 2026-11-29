// 调试跳转热键 Alt+2
import { DEBUG_HOTKEY_MESSAGE } from '../shared/constants';

const WIN = window as unknown as { __QL_DEBUG_HOTKEY__?: boolean };

if (!WIN.__QL_DEBUG_HOTKEY__) {
  WIN.__QL_DEBUG_HOTKEY__ = true;

  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted || e.repeat) {
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
        return;
      }
      if (e.key !== '2' && e.code !== 'Digit2') {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: DEBUG_HOTKEY_MESSAGE });
      } catch {
      }
    },
    true,
  );
}
