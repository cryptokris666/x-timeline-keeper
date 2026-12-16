const defaults = { autoRestore: true, newTab: false };
chrome.storage.sync.get(defaults, (s) => {
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById(k);
    el.checked = !!s[k];
    el.addEventListener('change', () => chrome.storage.sync.set({ [k]: el.checked }));
  }
});
document.getElementById('clear').addEventListener('click', async () => {
  const msg = document.getElementById('msg');
  // 直接清空扩展自己的存储；同时通知已打开的 X 页面清掉内存缓存
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('xtk:')));
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'xtk-clear' }).catch(() => {});
  msg.textContent = '已清除';
});
