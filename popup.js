const defaults = { autoRestore: true, newTab: false };
chrome.storage.sync.get(defaults, (s) => {
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById(k);
    el.checked = !!s[k];
    el.addEventListener('change', () => chrome.storage.sync.set({ [k]: el.checked }));
  }
});
document.getElementById('clear').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const msg = document.getElementById('msg');
  if (!tab || !/^https:\/\/(mobile\.)?(x|twitter)\.com\//.test(tab.url || '')) {
    msg.textContent = '请在 X 页面上使用';
    return;
  }
  await chrome.tabs.sendMessage(tab.id, { type: 'xtk-clear' }).catch(() => {});
  msg.textContent = '已清除';
});
