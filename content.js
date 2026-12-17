// X 时间线位置保持 — content script
// 思路：持续记录时间线顶部可见的几条帖子（ID + 屏幕位置），
// 返回时间线时如果 X 把位置弄丢了，就自动向下滚动直到找到那条帖子，再精确对齐。
(() => {
  'use strict';

  const STORE_PREFIX = 'xtk:';
  const MAX_AGE_MS = 24 * 60 * 60 * 1000; // 位置记录保留 24 小时
  const SEARCH_TIMEOUT_MS = 45000;        // 最多找 45 秒
  const SEARCH_MAX_STEPS = 120;

  let settings = { autoRestore: true, newTab: false };
  try {
    chrome.storage.sync.get(settings, (s) => { settings = { ...settings, ...s }; });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      for (const k of Object.keys(changes)) settings[k] = changes[k].newValue;
    });
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (sender.id !== chrome.runtime.id) return;
      if (msg && msg.type === 'xtk-clear') clearAllStates();
    });
  } catch (_) { /* 非扩展环境 */ }

  // ---------- 工具函数 ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isTimelinePath(path = location.pathname) {
    if (/\/status\/\d+/.test(path)) return false;            // 帖子详情
    if (/\/(photo|video)\/\d+/.test(path)) return false;
    if (/^\/(settings|messages|compose|login|logout|account)(\/|$)/.test(path)) return false;
    if (/^\/i\//.test(path) && !/^\/i\/(lists|bookmarks|communities)/.test(path)) return false;
    return true;
  }

  function primaryColumn() {
    return document.querySelector('[data-testid="primaryColumn"]') || document;
  }

  function selectedTabLabel() {
    const tab = primaryColumn().querySelector('[role="tablist"] [role="tab"][aria-selected="true"]');
    return tab ? tab.textContent.trim().slice(0, 40) : '';
  }

  function currentKey() {
    return location.pathname + location.search + '#' + selectedTabLabel();
  }

  function tweetArticles() {
    return Array.from(primaryColumn().querySelectorAll('article[data-testid="tweet"]'));
  }

  function tweetId(article) {
    const time = article.querySelector('a[href*="/status/"] time');
    const link = (time && time.closest('a')) || article.querySelector('a[href*="/status/"]');
    if (!link) return null;
    const m = link.getAttribute('href').match(/\/status\/(\d+)/);
    return m ? m[1] : null;
  }

  function tweetUrl(article) {
    const time = article.querySelector('a[href*="/status/"] time');
    const link = (time && time.closest('a')) || article.querySelector('a[href*="/status/"]');
    return link ? link.href : null;
  }

  function findArticle(id) {
    for (const a of tweetArticles()) if (tweetId(a) === id) return a;
    return null;
  }

  // 位置记录保存在扩展自己的 chrome.storage.local 里（网页脚本读不到），
  // 内存里留一份缓存，过期记录自动清理。
  const memStore = {};
  let storeReady = null;
  function initStore() {
    if (storeReady) return storeReady;
    storeReady = new Promise((resolve) => {
      try {
        chrome.storage.local.get(null, (all) => {
          const stale = [];
          for (const [k, v] of Object.entries(all || {})) {
            if (!k.startsWith(STORE_PREFIX)) continue;
            if (v && Date.now() - v.ts < MAX_AGE_MS) memStore[k] = v; else stale.push(k);
          }
          if (stale.length) chrome.storage.local.remove(stale);
          resolve();
        });
      } catch (_) { resolve(); }
    });
    return storeReady;
  }

  function loadState(key) {
    const s = memStore[STORE_PREFIX + key];
    if (s && Date.now() - s.ts < MAX_AGE_MS && Array.isArray(s.anchors) && s.anchors.length) return s;
    return null;
  }

  function saveState(key, state) {
    memStore[STORE_PREFIX + key] = state;
    try { chrome.storage.local.set({ [STORE_PREFIX + key]: state }); } catch (_) {}
  }

  function clearAllStates() {
    const keys = Object.keys(memStore);
    keys.forEach((k) => delete memStore[k]);
    try { chrome.storage.local.remove(keys); } catch (_) {}
  }

  // ---------- 提示条 ----------
  let toastEl = null;
  let toastTimer = null;
  function toast(text, { buttons = [], duration = 2500 } = {}) {
    hideToast();
    toastEl = document.createElement('div');
    toastEl.setAttribute('data-xtk', 'toast');
    Object.assign(toastEl.style, {
      position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)',
      zIndex: 2147483647, background: 'rgba(29,155,240,0.96)', color: '#fff',
      padding: '10px 14px', borderRadius: '999px', fontSize: '14px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      boxShadow: '0 4px 16px rgba(0,0,0,.25)', display: 'flex', gap: '10px', alignItems: 'center',
    });
    const span = document.createElement('span');
    span.textContent = text;
    toastEl.appendChild(span);
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.textContent = b.label;
      Object.assign(btn.style, {
        background: '#fff', color: '#1d9bf0', border: 'none', borderRadius: '999px',
        padding: '4px 12px', fontWeight: '700', cursor: 'pointer', fontSize: '13px',
      });
      btn.addEventListener('click', (e) => { e.stopPropagation(); hideToast(); b.onClick(); });
      toastEl.appendChild(btn);
    }
    document.body.appendChild(toastEl);
    if (duration) toastTimer = setTimeout(hideToast, duration);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    if (toastEl) toastEl.remove();
    toastEl = null;
  }

  // ---------- 状态机 ----------
  // idle: 不在时间线 / waiting: 刚进入时间线，等内容出现（此时不记录，防止覆盖）
  // tracking: 正常记录 / restoring: 正在找回
  let mode = 'idle';
  let activeKey = null;
  let lastHref = null;
  let restoreToken = 0;
  let firstEntry = true;

  function record() {
    if (mode !== 'tracking') return;
    if (checkRoute()) return; // 地址或标签已变，不能用当前画面覆盖记录
    const header = 0;
    const anchors = [];
    for (const a of tweetArticles()) {
      const r = a.getBoundingClientRect();
      if (r.bottom <= header + 60 || r.top >= window.innerHeight) continue;
      const id = tweetId(a);
      if (!id) continue;
      anchors.push({ id, top: Math.round(r.top) });
      if (anchors.length >= 6) break;
    }
    if (!anchors.length) return;
    saveState(activeKey, { anchors, scrollY: Math.round(window.scrollY), ts: Date.now() });
  }

  let recordPending = false;
  function scheduleRecord() {
    if (recordPending) return;
    recordPending = true;
    setTimeout(() => { recordPending = false; record(); }, 200);
  }

  // 返回 true 表示发生了切换
  function checkRoute() {
    const href = location.href;
    const onTimeline = isTimelinePath();
    if (!onTimeline) {
      firstEntry = false; // 先看了别的页面再进时间线，也算站内返回
      if (mode !== 'idle') { mode = 'idle'; restoreToken++; hideToast(); }
      lastHref = href;
      return true;
    }
    if (href !== lastHref || mode === 'idle') {
      lastHref = href;
      enterTimeline();
      return true;
    }
    // 同一地址下切换了标签（如“为你推荐”→“正在关注”）
    if (mode === 'tracking' && activeKey && selectedTabLabel() && currentKey() !== activeKey) {
      enterTimeline();
      return true;
    }
    return false;
  }

  async function enterTimeline() {
    const token = ++restoreToken;
    mode = 'waiting';
    const isFirst = firstEntry;
    firstEntry = false;

    // 等时间线内容出现
    const t0 = Date.now();
    while (tweetArticles().length === 0 && Date.now() - t0 < 10000) {
      await sleep(150);
      if (token !== restoreToken) return;
    }
    // 首页的“为你推荐/正在关注”标签有时比帖子晚出现，等一下，否则会对不上记录
    if (location.pathname === '/home') {
      const t1 = Date.now();
      while (!selectedTabLabel() && Date.now() - t1 < 2000) {
        await sleep(100);
        if (token !== restoreToken) return;
      }
    }
    // 等 X 自己的滚动恢复做完（滚动位置稳定 400ms），避免和它抢
    await waitScrollStable(token, 400, 2000);
    if (token !== restoreToken) return;

    await initStore();
    if (token !== restoreToken) return;
    if (!extensionAlive()) {
      mode = 'tracking';
      toast('插件刚更新过，请刷新一下 X 页面', { duration: 6000 });
      return;
    }
    activeKey = currentKey();
    const state = loadState(activeKey);

    if (!state) { mode = 'tracking'; record(); return; }

    if (isFirst) {
      // 刷新或新打开页面：不自动跳，给个按钮
      mode = 'tracking';
      toast('回到上次看到的位置？', {
        duration: 10000,
        buttons: [{ label: '回去', onClick: () => restore(state) }],
      });
      return;
    }

    if (settings.autoRestore) restore(state);
    else {
      mode = 'tracking';
      toast('时间线位置变了', { duration: 8000, buttons: [{ label: '回到刚才', onClick: () => restore(state) }] });
    }
  }

  async function waitScrollStable(token, quietMs, maxMs) {
    const t0 = Date.now();
    let lastY = window.scrollY, lastChange = Date.now();
    while (Date.now() - t0 < maxMs) {
      await sleep(80);
      if (token !== restoreToken) return;
      if (window.scrollY !== lastY) { lastY = window.scrollY; lastChange = Date.now(); }
      else if (Date.now() - lastChange >= quietMs) return;
    }
  }

  // 插件被更新/重新加载后，旧页面里的脚本会和插件断开，需要刷新页面
  function extensionAlive() {
    try { return !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; }
  }

  function alignTo(article, top) {
    const delta = article.getBoundingClientRect().top - top;
    if (Math.abs(delta) > 1) window.scrollBy({ top: delta, left: 0, behavior: 'instant' });
  }

  async function restore(state) {
    const token = ++restoreToken;
    mode = 'restoring';
    restoreStartedAt = Date.now();
    const startY = window.scrollY;

    const locate = () => {
      for (const anc of state.anchors) {
        const el = findArticle(anc.id);
        if (el) return { el, anc };
      }
      return null;
    };

    let hit = locate();
    if (hit) {
      const off = Math.abs(hit.el.getBoundingClientRect().top - hit.anc.top);
      if (off < 4) { mode = 'tracking'; return; } // X 自己已经保持住了
    }

    if (!hit) {
      toast('正在找回刚才的位置…', {
        duration: 0,
        buttons: [{ label: '取消', onClick: () => cancelRestore() }],
      });
      // 第一轮：先直接跳到上次的滚动深度附近再往下找（新帖子只会插在上面，目标通常在更下方）
      // 第二轮：如果第一轮没找到，从原来的位置重新往下找
      const passes = [];
      const jumpY = state.scrollY - window.innerHeight * 1.5;
      if (jumpY > startY + window.innerHeight) passes.push(jumpY);
      passes.push(startY);
      const t0 = Date.now();
      for (const from of passes) {
        if (hit || token !== restoreToken) break;
        window.scrollTo({ top: from, left: 0, behavior: 'instant' });
        await sleep(300);
        hit = locate();
        let lastHeight = 0, stuckSince = 0;
        for (let step = 0; step < SEARCH_MAX_STEPS && !hit; step++) {
          if (token !== restoreToken) return;
          if (Date.now() - t0 > SEARCH_TIMEOUT_MS) break;
          window.scrollBy({ top: Math.round(window.innerHeight * 0.85), left: 0, behavior: 'instant' });
          await sleep(350);
          if (token !== restoreToken) return;
          hit = locate();
          const h = document.documentElement.scrollHeight;
          const atBottom = window.innerHeight + window.scrollY >= h - 5;
          if (atBottom && h === lastHeight) {
            if (!stuckSince) stuckSince = Date.now();
            else if (Date.now() - stuckSince > 8000) break; // 网慢时多等一会，仍加载不出更多才放弃
            await sleep(400);
          } else stuckSince = 0;
          lastHeight = h;
        }
      }
    }

    if (token !== restoreToken) return;

    if (!hit) {
      hideToast();
      window.scrollTo({ top: startY, left: 0, behavior: 'instant' });
      mode = 'tracking';
      toast('没找到刚才那条帖子，可能已被时间线刷新掉了', { duration: 4000 });
      return;
    }

    // 精确对齐并守护 3 秒：图片加载会引起布局变化，X 有时还会在加载完后把页面滚走，都要拉回来
    let goodY = null;
    const guardEnd = Date.now() + 3000;
    for (let i = 0; Date.now() < guardEnd; i++) {
      if (token !== restoreToken) return;
      let el = findArticle(hit.anc.id);
      if (!el && goodY !== null && Math.abs(window.scrollY - goodY) > 200) {
        // 被滚得太远，帖子已不在页面上：先跳回刚才的高度
        window.scrollTo({ top: goodY, left: 0, behavior: 'instant' });
        await sleep(200);
        if (token !== restoreToken) return;
        el = findArticle(hit.anc.id);
      }
      if (el) {
        const off = Math.abs(el.getBoundingClientRect().top - hit.anc.top);
        if (off > (i < 4 ? 1 : 30)) alignTo(el, hit.anc.top);
        goodY = window.scrollY;
      }
      if (i === 3) toast('已回到刚才的位置', { duration: 1500 });
      await sleep(i < 4 ? 120 : 150);
    }
    if (token !== restoreToken) return;
    mode = 'tracking';
    record();
  }

  function cancelRestore() {
    if (mode !== 'restoring') return;
    restoreToken++;
    mode = 'tracking';
    hideToast();
  }

  // 用户自己动手滚动时，立即停止自动找回
  let restoreStartedAt = 0;
  const userInput = (e) => {
    if (mode !== 'restoring') return;
    if (e.type === 'wheel') {
      // Mac 触控板“两指左右滑动返回”会产生横向滚轮事件和惯性，不能当成用户在滚动
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || Math.abs(e.deltaY) < 4) return;
      if (Date.now() - restoreStartedAt < 800) return;
    }
    if (e.type === 'keydown' && !['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'j', 'k'].includes(e.key)) return;
    cancelRestore();
  };
  window.addEventListener('wheel', userInput, { passive: true });
  window.addEventListener('touchstart', userInput, { passive: true });
  window.addEventListener('keydown', userInput, true);

  window.addEventListener('scroll', scheduleRecord, { passive: true });
  // 点击前立刻记一次，确保离开前的位置是最新的
  window.addEventListener('pointerdown', () => { if (mode === 'tracking') record(); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) record(); });
  window.addEventListener('pagehide', record);
  window.addEventListener('popstate', () => setTimeout(checkRoute, 0));

  // ---------- 可选：在新标签页打开帖子 ----------
  window.addEventListener('click', (e) => {
    if (!settings.newTab || !isTimelinePath()) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    const article = target.closest('[data-testid="primaryColumn"] article[data-testid="tweet"]');
    if (!article) return;
    if (String(window.getSelection() || '').length) return;
    if (target.closest('button, [role="button"], input, textarea, [data-testid="videoPlayer"], [data-testid="tweetPhoto"], [data-testid="card.wrapper"]')) return;

    let url = null;
    const a = target.closest('a[href]');
    if (a) {
      if (a.target === '_blank') return;                    // 外链本来就开新页
      if (/\/(photo|video)\/\d+/.test(a.getAttribute('href'))) return; // 图片弹层不会丢位置
      url = a.href;
    } else {
      url = tweetUrl(article);
    }
    // 只在新标签页打开 X 站内的 https 链接，其他一律交给 X 自己处理
    try {
      const u = new URL(url, location.href);
      if (u.protocol !== 'https:' || u.host !== location.host) return;
      url = u.href;
    } catch (_) { return; }
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    record();
    window.open(url, '_blank', 'noopener');
  }, true);

  // SPA 路由变化检测（content script 无法直接拦截页面的 pushState，用轮询）
  setInterval(checkRoute, 300);
  checkRoute();
})();
