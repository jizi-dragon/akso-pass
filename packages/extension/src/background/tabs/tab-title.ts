// 把页签标题改成账号名
export async function setTabTitle(tabId: number, alias: string): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (title: string) => {
        if (document.title !== title) {
          document.title = title;
        }
      },
      args: [alias],
      world: 'MAIN',
    });
  } catch {
    // 页面不可注入（如 chrome:// 页面），忽略
  }
}