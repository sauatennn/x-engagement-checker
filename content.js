// X Engagement Checker — Creators: @NewsTeleC & Claude (Anthropic)
(() => {
  try { if (window.__xecCleanup) window.__xecCleanup(); } catch (e) {}

  const RESERVED = new Set(['home','i','explore','search','notifications','messages','settings','compose','intent','share','hashtag','login','signup','tos','privacy','following','followers','bookmarks','lists','communities','premium','jobs']);
  const XEC_VERSION = chrome.runtime.getManifest().version; // همیشه همان شماره‌ی manifest.json
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // «حالت فقط مترجم»: با روشن بودنش همه‌ی بخش‌های دیگر (فلوها، اسکن و اسکرول، ساخت خودکار نشست، شمارش و ثبت ریپلای، نوار بررسی) خاموش‌اند
  // و فقط کادر ترجمه/خلاصه و جایگذاری ریپلای فارسی→انگلیسی کار می‌کند.
  let TRANSLATOR_ONLY = false;
  let SPACE_TRIGGER = false; // کادر ترجمه/خلاصه فقط با دکمه‌ی Space (داخل صفحه‌ی یک تویت) باز شود، نه با کلیک روی بالن ریپلای
  let lastQuotePlan = null; // نتیجه‌ی آخرین تصمیم «جا انداختن» برای ریپلای ساخته‌شده با Gemini
  let COUNT_IN_TO = true; // در حالت فقط مترجم هم ریپلای‌هایی که خودم می‌فرستم ثبت و شمرده شوند (پیش‌فرض روشن)
  const countOn = () => !TRANSLATOR_ONLY || COUNT_IN_TO; // ثبت و شمارش ریپلای‌های دستی: همیشه، مگر در حالت فقط مترجم با تیک شمارش خاموش
  const settingsReady = new Promise(res => {
    try {
      const apply = s => { TRANSLATOR_ONLY = !!(s || {}).translatorOnly; SPACE_TRIGGER = !!(s || {}).spaceTrigger; COUNT_IN_TO = (s || {}).countInTranslator !== false; };
      chrome.storage.local.get('xec_settings', r => { void chrome.runtime.lastError; apply(r && r.xec_settings); res(); });
      chrome.storage.onChanged.addListener(ch => { if (ch && ch.xec_settings) apply(ch.xec_settings.newValue); });
    } catch (e) { res(); }
  });
  const getStore = keys => new Promise(r => chrome.storage.local.get(keys, r));
  const setStore = o => new Promise(r => chrome.storage.local.set(o, r));

  async function waitFor(fn, timeout = 15000, step = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { const v = fn(); if (v) return v; } catch (e) {}
      await sleep(step);
    }
    return null;
  }

  function handleOf(article) {
    const box = article.querySelector('[data-testid="User-Name"]');
    if (!box) return null;
    const t = (box.innerText || '').match(/@([A-Za-z0-9_]{1,15})/);
    return t ? t[1] : null;
  }

  // =====================================================================
  //  بخش ۱: اسکن کامنت‌ها
  // =====================================================================
  let scanning = false, scanPath = '', targetId = '', sessionId = '';
  let lastDebug = '';

  function scan() {
    const onStatus = location.pathname.includes('/status/');
    const arts = document.querySelectorAll('article[data-testid="tweet"]');
    const found = [];
    const samples = [];
    arts.forEach((a, idx) => {
      const box = a.querySelector('[data-testid="User-Name"]');
      let picked = null, via = '';
      const hrefs = [];
      let boxText = '';
      if (box) {
        boxText = (box.innerText || '').replace(/\s+/g, ' ').slice(0, 80);
        box.querySelectorAll('a').forEach(l => hrefs.push(l.getAttribute('href')));
        const t = boxText.match(/@([A-Za-z0-9_]{1,15})/);
        if (t && !RESERVED.has(t[1].toLowerCase())) { picked = t[1]; via = 'text'; }
        if (!picked) {
          for (const h of hrefs) {
            const mm = (h || '').match(/^(?:https?:\/\/(?:x|twitter)\.com)?\/([A-Za-z0-9_]{1,15})\/?$/);
            if (mm && !RESERVED.has(mm[1].toLowerCase())) { picked = mm[1]; via = 'href'; break; }
          }
        }
      }
      const full = a.innerText || '';
      // تبلیغ (Ad / Promoted) در بالای پست
      const ad = /(^|\n)\s*(Ad|Promoted|Sponsored|تبلیغ|تبلیغات)\s*(\n|$)/i.test(full.slice(0, 700));
      // تصویر، ویدیو، GIF، کارت‌های تصویری و ویدیوی Load video
      // عکس، ویدیو و GIF دیگر اسپم نیستند؛ فقط نشانه‌های تبلیغ:
      const te = a.querySelector('[data-testid="tweetText"]');
      const body = te ? te.innerText || te.textContent || '' : '';
      const word = body.match(/\b(dm me|air ?drop|claim|give ?away|promo|telegram|whats ?app)\b|t\.me\/|wa\.me\//i);
      // لینک بیرونی در متن (ایکس همه را t.co می‌کند) یا کارت لینک؛ منشن و هشتگ لینک نسبی‌اند
      const link = !!(te && te.querySelector('a[href*="//t.co/"]')) || !!a.querySelector('[data-testid="card.wrapper"], [data-testid^="card.layout"]');
      const why = ad ? '' : link ? 'لینک' : word ? word[0] : '';
      if (!picked) {
        for (const l of a.querySelectorAll('a[href^="/"]')) {
          const mm = (l.getAttribute('href') || '').match(/^\/([A-Za-z0-9_]{1,15})$/);
          if (mm && !RESERVED.has(mm[1].toLowerCase())) { picked = mm[1]; via = 'fallback'; break; }
        }
      }
      const tm = a.querySelector('time');
      const ts = tm ? Date.parse(tm.getAttribute('datetime')) : NaN;
      const tlink = tm && tm.closest('a');
      const cm = tlink && (tlink.getAttribute('href') || '').match(/\/status\/(\d+)/);
      const cid = cm ? cm[1] : '';
      if (picked && onStatus) found.push({ name: picked, why, ad, ts, cid });
      if (idx < 12) samples.push({ i: idx, hasBox: !!box, boxText, hrefs: hrefs.slice(0, 4), picked, via, why, ad });
    });

    const dbg = { url: location.href, onStatus, scanning, articles: arts.length, time: new Date().toISOString(), samples };
    const dbgStr = JSON.stringify(dbg.samples) + dbg.articles + dbg.url + scanning;
    if (dbgStr !== lastDebug) {
      lastDebug = dbgStr;
      try { chrome.storage.local.set({ xec_debug: dbg }); } catch (e) {}
    }

    if (!scanning) return;
    if (location.pathname !== scanPath || !location.pathname.includes('/status/' + targetId)) { stopScroll(true); return; }
    if (found.length) commit(found);
  }

  // هر یوزرنیم فقط یک بار شمرده می‌شود. اگر یوزر در لیست «ارگانیک» باشد،
  // کامنتش برای این پست به‌عنوان «تعامل او با من» ثبت می‌شود.
  let busy = false, pending = [];
  function commit(items) {
    if (busy) { pending.push(...items); return; }
    busy = true;
    const org = sessionId === '__org';
    const metaKey = `xs_${sessionId}_meta`, seenKey = `xs_${sessionId}_seen`;
    const keys = ['xec_org_meta', 'xec_org_in', 'xec_org_cids', 'xec_s_meta'].concat(org ? [] : [metaKey, seenKey]);
    try {
      chrome.storage.local.get(keys, r => {
        if (!scanning) { busy = false; return; } // بعد از توقف چیزی ذخیره نمی‌شود
        const om = r.xec_org_meta || { users: {}, me: '' };
        const inb = r.xec_org_in || {};
        const cids = r.xec_org_cids || {}; // شناسه کامنت‌های هر کاربر زیر پست‌های من
        let seen = {}, meL = '', round = 1, chS = false, chI = false, chC = false;
        if (org) {
          meL = (om.me || '').toLowerCase();
        } else {
          const meta = r[metaKey];
          if (!meta) { busy = false; stopScroll(true); return; } // نشست حذف شده
          seen = r[seenKey] || {};
          meL = (meta.me || '').toLowerCase();
          round = (meta.round && meta.round.n) || 1;
        }
        items.forEach(it => {
          const k = it.name.toLowerCase();
          if (k === meL) return;
          if (!org) { // اسکن پوشه ارگانیک هرگز کاربر جدید ثبت نمی‌کند؛ فقط نشست‌های غیرارگانیک «دیده‌شده‌ها» را می‌سازند
            let cur = seen[k];
            if (typeof cur === 'string') { cur = seen[k] = { name: cur, round: 1, img: false }; chS = true; }
            if (!cur) { seen[k] = { name: it.name, round, ad: !!it.ad, why: it.why || '' }; chS = true; }
            else {
              if (it.why && !cur.why) { cur.why = it.why; chS = true; }
              if (it.ad && !cur.ad) { cur.ad = true; chS = true; }
            }
          }
          // کاربران پوشه S هم ثبت می‌شوند تا بعد از کامنت دادن به ارگانیک منتقل شوند
          if (!it.ad && ((om.users && om.users[k]) || (!it.why && r.xec_s_meta && r.xec_s_meta.users && r.xec_s_meta.users[k]))) {
            inb[k] = inb[k] || {};
            if (!inb[k][targetId]) { inb[k][targetId] = isFinite(it.ts) ? it.ts : Date.now(); chI = true; }
            if (it.cid) {
              cids[k] = cids[k] || {};
              if (!cids[k][it.cid]) { cids[k][it.cid] = isFinite(it.ts) ? it.ts : Date.now(); chC = true; }
            }
          }
        });
        const upd = {};
        if (chS) upd[seenKey] = seen;
        if (chI) upd.xec_org_in = inb;
        if (chC) upd.xec_org_cids = cids;
        const done = () => {
          busy = false;
          if (pending.length) { const p = pending; pending = []; commit(p); }
        };
        if (Object.keys(upd).length) chrome.storage.local.set(upd, done); else done();
      });
    } catch (e) { busy = false; }
  }

  // ----- auto scroll -----
  let timer = null;
  function stopScroll(notify) {
    scanning = false;
    pending = [];
    if (timer) { clearInterval(timer); timer = null; }
    if (notify) { try { chrome.runtime.sendMessage({ type: 'scrollStopped' }, () => void chrome.runtime.lastError); } catch (e) {} }
  }
  // دکمه‌های «Show probable spam» / «Show more replies» / «Show additional replies» را (چند بار) می‌زند
  const EXPAND_RE = /(show\s+probable\s+spam|probable\s+spam|more\s+replies|additional\s+replies|هرزنامه|پاسخ‌های\s*(بیشتر|دیگر))/i;
  const clickedAt = new WeakMap();
  function expandMore() {
    const root = document.querySelector('[data-testid="primaryColumn"]') || document;
    let n = 0;
    root.querySelectorAll('[role="button"], button').forEach(b => {
      const t = (b.innerText || b.textContent || '').trim();
      if (!t || t.length > 120 || !EXPAND_RE.test(t)) return;
      const last = clickedAt.get(b) || 0;
      if (Date.now() - last < 3000) return; // اگر هنوز همان دکمه هست، بعد از ۳ ثانیه دوباره
      clickedAt.set(b, Date.now());
      try { b.click(); n++; } catch (e) {}
    });
    return n > 0;
  }

  function startScroll(speed) {
    stopScroll(false);
    scanning = true;
    scanPath = location.pathname;
    let stuck = 0, lastY = -1, tick = 0;
    timer = setInterval(() => {
      const el = document.scrollingElement || document.documentElement;
      el.scrollTop += speed / 10;
      scan();
      const y = el.scrollTop;
      stuck = (y === lastY) ? stuck + 1 : 0;
      lastY = y;
      tick++;
      // کامنت‌های مخفی (اسپم احتمالی و ...) باز شوند؛ بعد از هر کلیک کمی صبر می‌کنیم تا بارگذاری شود
      if ((stuck >= 6 && stuck % 6 === 0) || tick % 15 === 0) {
        if (expandMore()) stuck = -20;
      }
      if (stuck > 40) stopScroll(true); // ~4s without movement = end of page
    }, 100);
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (TRANSLATOR_ONLY && (msg.type === 'startScroll' || msg.type === 'scanOwnPosts')) { reply({ ok: false, error: 'translator_only' }); return; }
    if (msg.type === 'xecAssistNow') { // میانبر Alt+T (از background)
      if (msg.onDemand) window.__xecOnDemand = true;
      (async () => {
        await settingsReady;
        const st = await getStore(['xec_settings', 'xec_gemini']);
        if (!(st.xec_gemini || {}).key) { showBox({ title: 'ترجمه و خلاصه', fa: 'کلید Gemini ثبت نشده؛ آن را در پنل کناری (کشوی Gemini) وارد کن.', warn: true }); reply({ ok: false, reason: 'no-key' }); return; }
        const art = pickAssistArticle();
        if (!art) { showBox({ title: 'ترجمه و خلاصه', fa: 'اول وارد صفحه‌ی یک تویت شو (یا متن یک کامنت را انتخاب کن) و دوباره میانبر را بزن.', warn: true }); reply({ ok: false, reason: 'no-tweet' }); return; }
        await assistReply(null, art);
        reply({ ok: true });
      })().catch(e => reply({ ok: false, reason: String((e && e.message) || e) }));
      return true;
    }
    if (msg.type === 'startScroll') {
      if (msg.targetId) targetId = String(msg.targetId);
      if (msg.mode === 'org') {
        // اسکن «ارگانیک» فقط روی پست‌های خودم
        const owner = (location.pathname.split('/')[1] || '').toLowerCase();
        if (!msg.me || owner !== String(msg.me).toLowerCase()) { reply({ ok: false, error: 'not_mine' }); return; }
        sessionId = '__org';
      } else if (msg.sessionId) sessionId = String(msg.sessionId);
      if (!targetId || !location.pathname.includes('/status/' + targetId)) { reply({ ok: false, error: 'wrong_post' }); return; }
      if (msg.fromTop) { (document.scrollingElement || document.documentElement).scrollTop = 0; }
      startScroll(msg.speed || 360);
      reply({ ok: true });
    }
    else if (msg.type === 'credit') { showBox({ title: 'خطا', fa: msg.text || 'خالقان این اکستنشن: @NewsTeleC و Claude (Anthropic)', warn: true }); reply({ ok: true }); }
    else if (msg.type === 'stopScroll') { stopScroll(false); reply({ ok: true }); }
    else if (msg.type === 'setSpeed') { if (timer) startScroll(msg.speed); reply({ ok: true }); }
    else if (msg.type === 'ping') reply({ scrolling: !!timer, sessionId: timer ? sessionId : '', version: XEC_VERSION });
    else if (msg.type === 'scanOwnPosts') { // دکمه‌ی دستی «بررسی تویت جدید من» در پنل
      (async () => {
        const my = myHandle();
        const pm = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
        if (!my || !pm || pm[1].toLowerCase() !== my.toLowerCase()) { reply({ ok: false, reason: 'not-my-profile' }); return; }
        const n = await collectOwnPosts(my, location.pathname, { manual: true, wait: true });
        reply({ ok: true, count: n || 0 });
      })().catch(e => reply({ ok: false, reason: String((e && e.message) || e) }));
      return true;
    }
  });

  let t = null;
  const schedule = () => { clearTimeout(t); t = setTimeout(scan, 250); };
  const mo = new MutationObserver(schedule);
  mo.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('scroll', schedule, { passive: true });
  // ---- ساخت خودکار نشست برای تویت جدید من (پوشه اسکن) ----
  // وقتی پروفایل خودم باز است، تویت‌های تازه‌ام (بعد از لحظه‌ی روشن شدن این قابلیت) پیدا و برای ساخت نشست در صف گذاشته می‌شوند.
  function myHandle() {
    const a = document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
    const m = a && (a.getAttribute('href') || '').match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    return m ? m[1] : '';
  }
  async function collectOwnPosts(me, here, opt) {
    opt = opt || {};
    const st = await getStore(['xec_settings', 'xec_own_seen']);
    const cfg = st.xec_settings || {};
    if (!opt.manual && (cfg.autoSess === false || !cfg.autoSessSince)) return 0; // حالت خودکار خاموش است
    const since = cfg.autoSessSince || (opt.manual ? Date.now() - 24 * 3600 * 1000 : 0); // دستی: اگر زمان روشن شدن ثبت نشده، ۲۴ ساعت اخیر
    if (opt.wait) { await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 15000, 400); await sleep(1500); } // صبر تا تویت‌های پروفایل بارگذاری شوند
    const seen = st.xec_own_seen || [];
    const found = [];
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) {
      if (a.querySelector('[data-testid="socialContext"]')) continue; // سنجاق‌شده یا ریپست
      const h = handleOf(a);
      if (!h || h.toLowerCase() !== me.toLowerCase()) continue;
      const tm = a.querySelector('time');
      const link = tm && tm.closest('a');
      const idm = link && (link.getAttribute('href') || '').match(/\/status\/(\d+)/);
      if (!idm) continue;
      const ts = Date.parse(tm.getAttribute('datetime') || '');
      if (!ts || ts < since - 60000) continue; // تویت قدیمی‌تر از لحظه‌ی روشن شدن قابلیت
      if (seen.includes(idm[1]) || found.some(x => x.id === idm[1])) continue;
      const te = a.querySelector('[data-testid="tweetText"]');
      found.push({ id: idm[1], url: `https://x.com/${me}/status/${idm[1]}`, text: te ? (te.innerText || te.textContent || '') : '', ts, me });
    }
    if (!found.length || location.pathname !== here) return 0;
    const q = (await getStore('xec_newposts')).xec_newposts || [];
    await setStore({ xec_newposts: q.concat(found).slice(-30), xec_own_seen: seen.concat(found.map(x => x.id)).slice(-300) });
    await log('own post(s) found: ' + found.map(x => x.id).join(', '));
    return found.length;
  }
  let ownTick = 0, ownPathSeen = '', lastMy = '';
  // وقتی خودم (دستی) پروفایل یکی از کاربران لیست را باز می‌کنم، اعدادش (اگر قدیمی‌تر از یک هفته است) ثبت می‌شود
  let statsPath = '';
  const statsTimer = setInterval(() => {
    if (window.__xecFlowBusy || TRANSLATOR_ONLY) return;
    const p = location.pathname;
    { // یوزرنیم حساب واردشده را برای دکمه‌ی دستی نگه می‌داریم؛ روی پروفایل خودم: اول که باز شد یک بار، بعد هر ۵ دقیقه
      const my = myHandle();
      if (my && my !== lastMy) { lastMy = my; setStore({ xec_my_handle: my }).catch(() => {}); }
      const pm = p.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
      if (pm && my && pm[1].toLowerCase() === my.toLowerCase()) {
        if (ownPathSeen !== p) { ownPathSeen = p; ownTick = Date.now(); collectOwnPosts(my, p, { wait: true }).catch(() => {}); }
        else if (Date.now() - ownTick > 5 * 60 * 1000) { ownTick = Date.now(); collectOwnPosts(my, p).catch(() => {}); }
      } else ownPathSeen = '';
    }
    if (p === statsPath) return;
    statsPath = p;
    const m = p.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (m && !RESERVED.has(m[1].toLowerCase())) {
      const user = m[1], here = p;
      captureStatsEarly(user, 10000, false, () => location.pathname !== here || window.__xecFlowBusy).catch(() => {});
    }
  }, 1500);
  window.__xecCleanup = () => { stopScroll(false); mo.disconnect(); window.removeEventListener('scroll', schedule); clearInterval(statsTimer); };
  scan();

  // =====================================================================
  //  بخش ۲: ساخت ریپلای (پاسخ) با Gemini
  // =====================================================================
  // ---- وقتی کاربر روی کادر «ریپلای فارسی من» کلیک می‌کند: جایگذاری خودکار و شمارش ثانیه‌ی پنل متوقف می‌شود ----
  let typingFlag = false;
  let userWaiter = null; // فلو منتظر تمام شدن کار کاربر است
  let typingTs = 0;
  function setTyping(on) {
    typingFlag = on;
    window.__xecTyping = on;
    typingTs = on ? Date.now() : 0;
    try {
      if (on) chrome.storage.local.set({ xec_typing: { ts: typingTs } });
      else chrome.storage.local.remove('xec_typing');
    } catch (e) {}
  }
  function userFinish(info) { if (userWaiter) { const w = userWaiter; userWaiter = null; w(info); } }
  function waitUserFinish() {
    return new Promise(res => {
      userWaiter = res;
      setTimeout(() => { if (userWaiter === res) { userWaiter = null; setTyping(false); res({ placed: false, resume: false, timeout: true }); } }, 10 * 60 * 1000);
    });
  }
  // نتیجه‌ی openReplyComposer را (در صورت «typing») بعد از تمام شدن کار کاربر نهایی می‌کند
  async function resolveFilled(filled, quote) {
    if (filled !== 'typing') return { filled: !!filled, byUser: false, closed: false };
    const u = await waitUserFinish();
    if (u.placed) return { filled: true, byUser: true, closed: false };
    if (u.resume) {
      const pl = await quotePlan(quote); lastQuotePlan = pl;
      if (pl.mode === 'write') return { filled: true, byUser: false, closed: false };
      const r = await pasteIntoComposer(pl.place); return { filled: !!(r && r.placed), byUser: false, closed: false };
    }
    return { filled: false, byUser: false, closed: true };
  }

  // ---- کمک‌ها: Gemini، نتیجه‌ی ریپلای، جایگذاری در کادر ----
  const getGemCfg = async () => (await getStore('xec_gemini')).xec_gemini || {};
  // پست (تویت یا کامنت) کوتاه‌تر از ۳ خط: فقط ترجمه می‌شود، نه خلاصه. ۳ خط و بیشتر: مثل قبل (تویت خلاصه، کامنت ترجمه)
  // «خط» بر اساس تعداد کاراکتر حساب می‌شود (نه اندازه‌ی پنجره): هر خط = CHARS_PER_LINE کاراکتر.
  // فاصله و خط‌خالیِ پشت‌سرهم بیشتر از دو تا فقط دو کاراکتر حساب می‌شود تا متن با فاصله‌ی اضافه بزرگ‌تر از چیزی که هست حساب نشود.
  const SHORT_LINES = 3;
  const CHARS_PER_LINE = 55;
  function postCharCount(text) {
    const s = String(text || '').replace(/\s{3,}/g, '  ').trim();
    return Array.from(s).length; // ایموجی و حروف چندبایتی یک کاراکتر حساب می‌شوند
  }
  const postLineCount = (art, text) => Math.max(1, Math.ceil(postCharCount(text) / CHARS_PER_LINE));
  const isShortPost = (art, text) => postLineCount(art, text) < SHORT_LINES; // ≤ ۱۱۰ کاراکتر: فقط ترجمه؛ ۱۱۱ و بیشتر: خلاصه (تویت) یا ترجمه (کامنت)
  async function askTask(kind, text, context) { // خلاصه / ترجمه / تبدیل فارسی به انگلیسیِ اصلاح‌شده
    const cfg = await getGemCfg();
    if (!cfg.key) return { error: 'کلید Gemini وارد نشده است (کشوی بالای پنل).' };
    return new Promise(r => chrome.runtime.sendMessage({ type: 'gemini_task', key: cfg.key, model: cfg.model, kind, text, context, rules: cfg.rules },
      x => { void chrome.runtime.lastError; r(x || { error: 'پاسخی از Gemini دریافت نشد.' }); }));
  }
  async function pushRaw(entry) { // نتیجه برای پنل (مثلاً «ریپلای برای این تویت گذاشته شد»)
    try {
      const r = await getStore('xec_outcomes');
      const l = r.xec_outcomes || [];
      l.push(Object.assign({ ts: Date.now() }, entry));
      await setStore({ xec_outcomes: l.slice(-100) });
    } catch (e) {}
  }
  // متن را فقط یک بار در کادر ریپلای می‌گذارد (اگر متنی از قبل بود، جایگزین می‌شود)
  async function pasteIntoComposer(text) {
    const tb = await waitFor(() => document.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"]') || document.querySelector('[data-testid="tweetTextarea_0"]'), 6000, 200);
    if (!tb) return { placed: false, clean: false };
    const ed = tb.querySelector('[role="textbox"], [contenteditable="true"]') || tb;
    const norm = s => (s || '').replace(/\s+/g, ' ').trim();
    ed.focus();
    await sleep(200);
    if (norm(ed.innerText).length) {
      try { document.execCommand('selectAll', false, null); document.execCommand('delete', false, null); } catch (e) {}
      await sleep(250);
    }
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(700);
    try { ed.focus(); const sel = window.getSelection(); sel.selectAllChildren(ed); sel.collapseToEnd(); } catch (e) {} // مکان‌نما آخر متن، تا بقیه را بلافاصله تایپ کنی
    const cur = norm(ed.innerText);
    return { placed: cur.includes(norm(text).slice(0, 10)), clean: cur === norm(text) }; // clean=false یعنی متن قبلی هم در کادر مانده
  }

  // تیک «۳ کلمه‌ی آخر دستی»: متن انگلیسیِ ساخته‌شده کامل نمایش داده می‌شود، ولی در کادر ریپلای فقط بخش اولش گذاشته می‌شود
  const OMIT_WORDS = 3;
  // ---- ابزارهای کادرهای شناور: جابه‌جایی با ماوس، ذخیره‌ی جا و تنظیمات، متن پررنگ‌شده، بالن «متنی که باید بنویسم» ----
  let faOnGlobal = true; // ورودی فارسی (FA) یا انگلیسی (EN) در کادر فارسی؛ بین کادرها یادش می‌ماند
  const saveSetting = patch => getStore('xec_settings').then(r => setStore({ xec_settings: Object.assign({}, r.xec_settings || {}, patch) })).catch(() => {});
  const clampPos = (host, left, top) => {
    const r = host.getBoundingClientRect();
    return { left: Math.min(Math.max(0, left), Math.max(0, innerWidth - Math.min(r.width, 120))), top: Math.min(Math.max(0, top), Math.max(0, innerHeight - 40)) };
  };
  function placeHost(host, pos) {
    if (!pos || typeof pos.left !== 'number') return;
    const p = clampPos(host, pos.left, pos.top);
    host.style.left = p.left + 'px'; host.style.top = p.top + 'px'; host.style.bottom = 'auto';
    const b = host.shadowRoot && host.shadowRoot.querySelector('.b'); if (b) b.style.maxHeight = Math.max(160, innerHeight - p.top - 16) + 'px';
  }
  function makeDraggable(host, handle, onDone) {
    handle.addEventListener('mousedown', ev => {
      if (ev.button !== 0 || (ev.target.closest && ev.target.closest('button, input, textarea'))) return;
      ev.preventDefault();
      const r = host.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      const move = m => placeHost(host, { left: m.clientX - dx, top: m.clientY - dy });
      const up = () => {
        document.removeEventListener('mousemove', move, true); document.removeEventListener('mouseup', up, true);
        const r2 = host.getBoundingClientRect(); if (onDone) onDone({ left: Math.round(r2.left), top: Math.round(r2.top) });
      };
      document.addEventListener('mousemove', move, true); document.addEventListener('mouseup', up, true);
    });
  }
  // اعداد، $تیکر، #هشتگ، @منشن و نام‌های لاتین درشت‌نویس (پررنگ) می‌شوند تا خلاصه خواناتر باشد
  function richText(el, text) {
    el.textContent = '';
    const s = String(text || ''), re = /([0-9۰-۹][0-9۰-۹.,٫٬%$]*|[$#@][A-Za-z0-9_]{2,}|\b[A-Z][A-Za-z0-9]{2,}\b)/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) el.append(document.createTextNode(s.slice(last, m.index)));
      const b = document.createElement('b'); b.textContent = m[0]; el.append(b);
      last = m.index + m[0].length;
    }
    if (last < s.length) el.append(document.createTextNode(s.slice(last)));
  }
  // همه‌ی کادرهای نوشتن ریپلای صفحه: پنجره‌ی بازشو (با بالن ریپلای) و کادر داخل صفحه‌ی تویت. گاهی خودِ tweetTextarea_0 همان کادر قابل‌نوشتن است.
  function composerEds() {
    const out = [];
    document.querySelectorAll('[data-testid="tweetTextarea_0"]').forEach(tb => {
      const ed = tb.matches('[role="textbox"], [contenteditable="true"]') ? tb : (tb.querySelector('[role="textbox"], [contenteditable="true"]') || tb);
      if (!out.includes(ed)) out.push(ed);
    });
    return out;
  }
  function closeTip() { const t = document.getElementById('xec-tip'); if (t) t.remove(); }
  // بالن جدا و قابل‌حرکت با متنی که باید خودت بنویسی؛ پیش‌فرض بالای کادر نوشتن ریپلای، و جایی که بکشی ذخیره می‌شود (دابل‌کلیک روی نوار بالا = برگشت به جای خودکار)
  function showTip({ head, tail, mode }) {
    closeTip();
    const host = document.createElement('div');
    host.id = 'xec-tip';
    host.style.cssText = 'all:initial;position:fixed;left:16px;top:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        *{box-sizing:border-box;font-family:Tahoma,"Segoe UI",Arial,sans-serif}
        .t{width:max-content;max-width:min(560px,92vw);min-width:230px;background:#3a2f00;border:2px solid #ffd866;border-radius:14px;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.65)}
        .hd{display:flex;align-items:center;gap:5px;padding:5px 10px;cursor:move;direction:rtl;background:#5b4a00;border-radius:11px 11px 0 0;user-select:none}
        .hd span{flex:1;font-size:12px;color:#ffd866;font-weight:700}
        button{border:0;border-radius:6px;background:#7a6400;color:#fff;cursor:pointer;font-size:12px;padding:2px 8px}
        .body{padding:8px 14px 12px;direction:ltr;text-align:left;font-size:calc(22px + var(--fd,0px));line-height:1.55;font-weight:700;white-space:pre-wrap;word-break:break-word}
        .ctx{display:block;font-size:.6em;font-weight:400;color:#cbb978;margin-bottom:1px}
        .c.done{opacity:.3}
        .c.next{text-decoration:underline;text-decoration-color:#ffd866;text-decoration-thickness:3px;text-underline-offset:5px}
        .c.bad{background:#b91c1c;border-radius:3px;opacity:1}
        .hd .fin{color:#7ee787}
        .bt{width:0;min-width:100%;height:40px;overflow:auto;padding:3px 12px;border-top:1px solid #7a6400;direction:rtl;text-align:right;font-size:12px;font-weight:400;line-height:17px;color:#cbb978}
      </style>
      <div class="t"><div class="hd" title="بکش و هر جا خواستی بگذار؛ دابل‌کلیک: برگشت به جای خودکار"><span class="lbl"></span><button class="fm" title="کوچک‌تر">A−</button><button class="fp" title="بزرگ‌تر">A+</button><button class="cp">کپی</button><button class="x" title="بستن">×</button></div><div class="body"></div><div class="bt"></div></div>`;
    const $t = s => root.querySelector(s), body = $t('.body'), tx = tail;
    const lblText = mode === 'write' ? 'این را در کادر ریپلای بنویس:' : mode === 'full' ? 'متن انگلیسی ریپلای:' : 'ادامه‌ی کامنت را بنویس:';
    const lblEl = $t('.lbl'); lblEl.textContent = lblText;
    if (mode === 'omit' && head) { const cx = document.createElement('span'); cx.className = 'ctx'; cx.textContent = '… ' + head.trim().split(/\s+/).slice(-6).join(' '); body.append(cx); }
    const words = String(tx).trim().split(/\s+/).filter(Boolean), spans = [];
    words.forEach((w0, i) => { const sp = document.createElement('span'); sp.className = 'w'; Array.from(w0).forEach(ch => { const c = document.createElement('span'); c.className = 'c'; c.textContent = ch; sp.append(c); }); spans.push(sp); body.append(sp); if (i < words.length - 1) body.append(document.createTextNode(' ')); });
    // پیشرفت تایپ حرف‌به‌حرف: حرف‌های تایپ‌شده کم‌رنگ می‌شوند، حرف بعدی خط‌دار است و اشتباه قرمز می‌شود.
    // منبع: کادر ریپلای (تیک «شمارش کلمات») یا فقط کلیدهای کیبورد (تیک «کیبورد»).
    if (mode !== 'full') {
      // هر حرف به شکل قابل‌تایپ: حروف کوچک، کوتیشن و خط تیره‌ی ساده؛ ایموجی‌ها لازم نیست تایپ شوند
      const simple = c => c.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').toLowerCase();
      const chars = Array.from(body.querySelectorAll('.c'));
      let exp = ''; const ends = []; // ends[i] = تعداد کلیدهایی که باید زده شود تا حرف i تمام شود
      words.forEach((w0, i) => {
        if (i && exp && !exp.endsWith(' ')) exp += ' ';
        Array.from(w0).forEach(ch => { exp += simple(ch); ends.push(exp.length); });
      });
      exp = exp.trimEnd();
      const paint = (k, wrong) => {
        let done = 0; while (done < ends.length && ends[done] <= k) done++;
        chars.forEach((c, i) => {
          c.classList.toggle('done', i < done);
          c.classList.toggle('next', i === done && !wrong);
          c.classList.toggle('bad', i === done && wrong);
        });
        const fin = exp.length > 0 && k >= exp.length && !wrong;
        lblEl.textContent = fin ? '✓ تمام شد؛ حالا ارسال کن' : lblText;
        lblEl.classList.toggle('fin', fin);
      };
      // ---- حالت کیبورد: کادر ریپلای اصلاً خوانده نمی‌شود ----
      let pos = 0, extra = 0, selAll = false; // pos = کلیدهای درست، extra = حرف‌های اشتباهِ هنوز پاک‌نشده
      const CODE = { Space: [' ', ' '], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'], Semicolon: [';', ':'], Quote: ["'", '"'], Minus: ['-', '_'], Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'], Backquote: ['`', '~'] };
      const keyChar = e => {
        if (/^[\x20-\x7E]$/.test(e.key)) return e.key.toLowerCase();
        if (e.key.length !== 1) return '';
        // زبان کیبورد فارسی است: از روی جای فیزیکی کلید تشخیص بده
        if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
        if (/^Digit\d$/.test(e.code)) return e.shiftKey ? ')!@#$%^&*('[+e.code.slice(5)] : e.code.slice(5);
        return CODE[e.code] ? CODE[e.code][e.shiftKey ? 1 : 0] : '';
      };
      const push = ch => {
        if (!extra && ch === ' ' && (pos === 0 || exp[pos - 1] === ' ')) return;
        if (!extra && exp[pos] === ch) pos++; else extra++;
      };
      const onKey = e => {
        if (!host.isConnected) { stopTrack(); return; }
        // تایپ داخل کادرهای خود اکستنشن حساب نمی‌شود
        if (e.composedPath().some(n => n && (n.id === 'xec-flow-box' || n.id === 'xec-tip'))) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.code === 'KeyA') { selAll = true; return; }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          if (selAll) { pos = 0; extra = 0; }
          else if (e.key === 'Delete') return;
          else if (mod) { extra = 0; while (pos > 0 && exp[pos - 1] === ' ') pos--; while (pos > 0 && exp[pos - 1] !== ' ') pos--; }
          else if (extra) extra--; else if (pos) pos--;
        } else {
          if (mod || e.altKey) return;
          const ch = e.key === 'Enter' ? ' ' : keyChar(e);
          if (!ch) { if (/^(Arrow|Home|End)/.test(e.key)) selAll = false; return; }
          if (selAll) { pos = 0; extra = 0; }
          push(ch);
        }
        selAll = false;
        paint(pos, extra > 0);
      };
      // تیک «کیبورد» خاموش = هیچ خواندنی انجام نمی‌شود
      let iv = null, kbOn = false;
      const stopTrack = () => {
        if (iv) { clearInterval(iv); iv = null; }
        if (kbOn) { window.removeEventListener('keydown', onKey, true); kbOn = false; }
        chars.forEach(c => c.classList.remove('done', 'next', 'bad'));
        lblEl.textContent = lblText; lblEl.classList.remove('fin');
      };
      const startTrack = () => {
        stopTrack();
        pos = 0; extra = 0; selAll = false; kbOn = true;
        window.addEventListener('keydown', onKey, true); paint(0, false);
        iv = setInterval(() => { if (!host.isConnected) stopTrack(); }, 400);
      };
      window.__xecTipTrack = kb => { if (kb) startTrack(); else stopTrack(); };
      getStore('xec_settings').then(r => { const s = r.xec_settings || {}; if (s.kbMode) startTrack(); }).catch(() => {});
    } else window.__xecTipTrack = () => {};
    const bt = $t('.bt'), fullEn = (mode === 'omit' && head ? head.trim() + ' ' : '') + tx;
    bt.textContent = 'معنی: ...';
    chrome.runtime.sendMessage({ type: 'xec_backfa', en: fullEn }, x => { void chrome.runtime.lastError; if (x && x.off) { bt.style.display = 'none'; return; } bt.textContent = x && x.fa ? 'معنی: ' + x.fa : 'معنی دریافت نشد' + (x && x.error ? ': ' + x.error : ''); });
    let fd = 0;
    const setFd = v => { fd = Math.min(12, Math.max(-6, v)); body.style.setProperty('--fd', fd + 'px'); };
    $t('.fm').onclick = () => { setFd(fd - 2); saveSetting({ tipFont: fd }); };
    $t('.fp').onclick = () => { setFd(fd + 2); saveSetting({ tipFont: fd }); };
    $t('.cp').onclick = ev => { navigator.clipboard.writeText(tx).then(() => { ev.target.textContent = '✓'; }); };
    $t('.x').onclick = () => host.remove();
    document.documentElement.appendChild(host);
    const anchorNear = () => { // بالای کادر نوشتن ریپلای (اگر جا نبود، زیرش)
      const tb = document.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"]') || document.querySelector('[data-testid="tweetTextarea_0"]');
      const r = host.getBoundingClientRect();
      if (!tb) { placeHost(host, { left: Math.max(8, innerWidth - r.width - 24), top: 90 }); return; }
      const tr = tb.getBoundingClientRect();
      const top = tr.top - r.height - 8 >= 8 ? tr.top - r.height - 8 : Math.min(innerHeight - r.height - 8, tr.bottom + 8);
      placeHost(host, { left: Math.min(Math.max(8, tr.left), Math.max(8, innerWidth - r.width - 8)), top: Math.max(8, top) });
    };
    getStore('xec_settings').then(r => {
      const s = r.xec_settings || {};
      setFd(typeof s.tipFont === 'number' ? s.tipFont : 0);
      if (s.tipPos) placeHost(host, s.tipPos); else anchorNear();
    }).catch(() => anchorNear());
    makeDraggable(host, $t('.hd'), pos => saveSetting({ tipPos: pos }));
    $t('.hd').addEventListener('dblclick', () => { saveSetting({ tipPos: null }); anchorNear(); });
    window.__xecTipClose = closeTip;
  }
  // بعد از زدن دکمه‌ی ارسال (Reply)، کادر ترجمه و بالن متن خودکار بسته می‌شوند
  function closeAssistUi() {
    const b = document.getElementById('xec-flow-box');
    if (b) { const ok = b.shadowRoot && b.shadowRoot.querySelector('.ok'); if (ok) ok.click(); else b.remove(); }
    closeTip();
  }
  const scheduleBoxClose = () => { if (document.getElementById('xec-flow-box') || document.getElementById('xec-tip')) setTimeout(closeAssistUi, 900); };
  // کادر زرد: خط اول فقط برچسب است («کامنت خودت بنویس:») و متن انگلیسی از خط بعد شروع می‌شود
  function renderOm(el, label, text) {
    el.textContent = '';
    const l = document.createElement('div'); l.textContent = label;
    const b = document.createElement('b'); b.textContent = text;
    el.append(l, b); el.style.display = 'block';
  }
  // کیبورد فارسیِ همیشه فعال برای کادر «ریپلای من (فارسی)»: کلیدها بر اساس جای فیزیکی (e.code) به حروف فارسی تبدیل می‌شوند،
  // پس لازم نیست زبان سیستم را عوض کنی. اگر زبان سیستم از قبل فارسی باشد (e.key فارسی است) رفتار عادی می‌ماند.
  const FA_KEYS = { KeyQ: 'ض', KeyW: 'ص', KeyE: 'ث', KeyR: 'ق', KeyT: 'ف', KeyY: 'غ', KeyU: 'ع', KeyI: 'ه', KeyO: 'خ', KeyP: 'ح', BracketLeft: 'ج', BracketRight: 'چ',
    KeyA: 'ش', KeyS: 'س', KeyD: 'ی', KeyF: 'ب', KeyG: 'ل', KeyH: 'ا', KeyJ: 'ت', KeyK: 'ن', KeyL: 'م', Semicolon: 'ک', Quote: 'گ',
    KeyZ: 'ظ', KeyX: 'ط', KeyC: 'ز', KeyV: 'ر', KeyB: 'ذ', KeyN: 'د', KeyM: 'پ', Backslash: 'پ', Comma: 'و',
    Digit1: '۱', Digit2: '۲', Digit3: '۳', Digit4: '۴', Digit5: '۵', Digit6: '۶', Digit7: '۷', Digit8: '۸', Digit9: '۹', Digit0: '۰' };
  const FA_SHIFT = { KeyC: 'ژ', KeyM: 'ئ', KeyH: 'آ', Slash: '؟', Space: '\u200c' }; // Shift+C ژ ، Shift+M ئ ، Shift+H آ ، Shift+/ ؟ ، Shift+Space نیم‌فاصله
  function faChar(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return '';
    if (/[\u0600-\u06FF]/.test(e.key || '')) return ''; // زبان سیستم فارسی است؛ خودش درست تایپ می‌شود
    return (e.shiftKey ? FA_SHIFT[e.code] : FA_KEYS[e.code]) || '';
  }
  function faKeydown(e, ta) {
    e.stopPropagation(); // میانبرهای خود X (مثل /، j، k، n) با تایپ در این کادر اجرا نشوند
    const ch = faChar(e);
    if (!ch) return;
    e.preventDefault();
    let ok = false;
    try { ok = !!(document.execCommand && document.execCommand('insertText', false, ch)); } catch (err) {}
    if (!ok) { // اگر insertText کار نکرد، دستی جایگذاری می‌کنیم
      const s = ta.selectionStart, en = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + ch + ta.value.slice(en);
      ta.selectionStart = ta.selectionEnd = s + ch.length;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  // انتخاب تصادفی ۳ تا ۶ کلمه؛ به طول متنی که نوشته‌ام توجه می‌شود: حداکثر نصف کلمات جا می‌افتد، پس برای متن کوتاه تعداد کمتر (و برای ۱ کلمه هیچ)
  function pickRandomOmit(words) {
    const hi = Math.min(6, Math.floor(words / 2));
    if (hi < 1) return 0;
    const lo = Math.min(3, hi);
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }
  // همان ۳ حالت تیک‌های کادر ترجمه (تعداد ثابت / رندم ۳ تا ۶ / کامنت خودت بنویس) برای ریپلای ساخته‌شده با Gemini هم اعمال می‌شود
  async function quotePlan(quote) {
    const st = ((await getStore('xec_settings')).xec_settings) || {};
    const full = String(quote || '');
    const words = full.trim().split(/\s+/).filter(Boolean).length;
    if (st.writeSelf) return { active: true, mode: 'write', place: '', tail: full, n: words, full };
    if (st.omitRandom || st.omitLast) {
      const n = st.omitRandom ? pickRandomOmit(words) : Math.min(5, Math.max(1, parseInt(st.omitCount, 10) || OMIT_WORDS));
      const sp = n > 0 ? splitLastWords(full, n) : null;
      if (sp) return { active: true, mode: 'omit', place: sp.head + ' ', tail: sp.tail, n, full };
    }
    return { active: false, mode: '', place: full, tail: '', n: 0, full };
  }
  const planNote = p => !p ? '' : (p.mode === 'write'
    ? 'چیزی در کادر ریپلای گذاشته نشد؛ متن زرد را خودت تایپ کن، بعد ارسال.'
    : `بخش اول گذاشته شد؛ ${p.n} کلمه‌ی آخر (زرد) را خودت در کادر ریپلای بنویس، بعد ارسال.`);
  function splitLastWords(en, n) {
    const words = String(en || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= n) return null; // متن کوتاه‌تر از این است که چیزی جا بیفتد
    return { head: words.slice(0, -n).join(' '), tail: words.slice(-n).join(' ') };
  }
  // کادر گوشه‌ی چپ پایین: خلاصه فارسی تویت، ترجمه ریپلای، و جای نوشتن ریپلای فارسی من
  function showBox({ title, summary, summaryLabel, fa, quote, warn, note, compose, plan, autofocus }) {
    const old = document.getElementById('xec-flow-box');
    let prev = null; // متنی که تا الان در کادر فارسی نوشته شده، با ساخته شدن دوباره‌ی کادر (مثلاً بعد از رسیدن جواب Gemini) نپرد
    if (old) { try { const r0 = old.shadowRoot, t0 = r0.querySelector('textarea'); prev = { text: t0 ? t0.value : '', focus: !!(t0 && r0.activeElement === t0) }; } catch (e) {} old.remove(); }
    const host = document.createElement('div');
    host.id = 'xec-flow-box';
    host.style.cssText = 'all:initial;position:fixed;left:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        *{box-sizing:border-box;font-family:Tahoma,"Segoe UI",Arial,sans-serif}
        .b{width:350px;max-height:calc(100vh - 40px);overflow:auto;background:#15202b;color:#e7e9ea;border:1px solid #38444d;border-radius:12px;padding:12px;box-shadow:0 6px 24px rgba(0,0,0,.6);direction:rtl}
        .b.w{border-color:#e0245e}
        h4{margin:0 0 8px;font-size:13px;color:#8ecdf8}
        .w h4{color:#ff8a8a}
        .lab{font-size:11px;color:#71808c;margin:8px 0 2px}
        .hd{display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:move;margin:-4px -4px 6px;padding:4px;user-select:none}
        .hd h4{margin:0;flex:1}
        .tools{display:flex;gap:4px;flex:none}
        button.tb{flex:none;width:26px;padding:3px 0;background:#38444d;font-size:11px}
        .b.min>*:not(.hd){display:none}
        .sum{font-size:calc(13px + var(--fd,0px));line-height:1.8;white-space:pre-wrap;color:#cfd9de;background:#0f1923;border-radius:8px;padding:6px 8px}
        .fa{font-size:calc(14px + var(--fd,0px));line-height:1.9;white-space:pre-wrap}
        .sum b,.fa b{color:#fff;font-weight:700}
        .labrow{display:flex;align-items:center;gap:6px;margin:4px 0}
        button.lang{flex:none;width:36px;padding:2px 0;font-size:10px;background:#5b4a00;color:#ffd866}
        .hintkeys{font-size:10px;color:#71808c;line-height:1.5}
        select.mode{flex:1;min-width:0;background:#0f1923;color:#ffd866;border:1px solid #5b4a00;border-radius:6px;padding:3px;font-size:12px}
        button.mic{flex:none;width:30px;padding:2px 0;font-size:12px;background:#223545}
        button.mic.on{background:#b91c1c}
        .slots{margin-top:8px}
        .slotlab{font-size:10px;color:#8899a6;line-height:1.5;margin-bottom:3px}
        .slotrow{display:flex;gap:3px}
        .slot{display:flex;flex-direction:column;align-items:center;gap:2px;flex:1}
        .slot .sn{font-size:9px;color:#71808c}
        .slot input{width:16px;height:16px;margin:0;accent-color:#ff9f43}
        button.sb{flex:none;width:18px;height:18px;padding:0;font-size:9px;line-height:1;background:#223545;border-radius:4px}
        button.sb:disabled{opacity:.3;cursor:default}
        .q{margin-top:8px;font-size:calc(12px + var(--fd,0px));color:#aab8c2;direction:ltr;text-align:left;white-space:pre-wrap;border-top:1px solid #38444d;padding-top:6px}
        .n{margin-top:6px;font-size:12px;color:#ffb86b}
        .hl{background:#5b4a00;color:#ffd866;border-radius:3px;padding:0 3px;font-size:1.18em;font-weight:700}
        .om{display:none;margin-top:6px;font-size:12px;line-height:1.8;color:#ffd866;background:#3a2f00;border-radius:6px;padding:6px 8px}
        .om b{display:block;margin-top:5px;direction:ltr;unicode-bidi:isolate;text-align:left;color:#fff;font-size:15px;line-height:1.6;font-weight:700;background:#5b4a00;border-radius:4px;padding:3px 8px}
        .opt{display:flex;gap:6px;align-items:center;margin-top:6px;font-size:12px;line-height:1.7;color:#ffb86b;cursor:pointer}
        .opt input[type=checkbox]{margin:0}
        .omitN{width:44px;padding:3px 4px;text-align:center;background:#0f1923;color:#ffd866;border:1px solid #5b4a00;border-radius:6px;font-size:13px}
        .cmp{margin-top:10px;border-top:1px solid #38444d;padding-top:8px}
        textarea{width:100%;height:64px;resize:vertical;background:#0f1923;color:#e7e9ea;border:1px solid #38444d;border-radius:6px;padding:6px;font-size:13px;direction:rtl}
        .st{margin-top:4px;font-size:11px;color:#7ee787}
        .r{display:flex;gap:6px;margin-top:10px}
        button{flex:1;border:none;border-radius:6px;padding:7px;color:#fff;background:#1d7ab8;cursor:pointer;font-size:12px}
        button.g{background:#38444d}
        button.go{margin-top:6px;width:100%;background:#1f8a4c}
      </style>
      <div class="b ${warn ? 'w' : ''}">
        <div class="hd" title="بکش و جابه‌جا کن"><h4></h4><span class="tools"><button class="tb fm" title="نوشته کوچک‌تر">A−</button><button class="tb fp" title="نوشته بزرگ‌تر">A+</button><button class="tb mn" title="کوچک کردن کادر">—</button></span></div>
        <div class="lab slab">خلاصه تویت</div><div class="sum"></div>
        <div class="lab flab">ترجمه فارسی</div><div class="fa"></div>
        <div class="q"></div><div class="om"></div><div class="n"></div>
        <div class="cmp">
          <div class="labrow"><button class="lang" title="تغییر ورودی فارسی / انگلیسی (Ctrl+Space)">FA</button><button class="mic" title="تایپ صوتی فارسی (صدا برای تبدیل به متن به سرویس تشخیص گفتار گوگل می‌رود)">🎤</button><span class="hintkeys">Ctrl+Space = فارسی/انگلیسی · Enter = ترجمه و جایگذاری · Esc = بستن</span></div>
          <textarea placeholder="ریپلایت را به فارسی بنویس (با هر زبان کیبورد، فارسی تایپ می‌شود)..."></textarea>
          <div class="labrow"><span class="hintkeys" style="flex:none">لحن:</span><select class="mode tone"><option value="">عادی</option><option value="plain">✍️ ساده و دست‌نویس</option><option value="funny">😄 شوخی</option><option value="friendly">🤝 دوستانه</option><option value="support">👏 تشویقی</option><option value="sarcasm">😏 طعنه‌ی ملایم</option><option value="curious">🤔 کنجکاو (با سؤال)</option><option value="excited">🔥 هیجانی</option><option value="formal">🎩 محترمانه</option><option value="crypto">💎 کریپتویی</option><option value="short">✂️ خیلی کوتاه</option></select></div>
          <div class="labrow"><span class="hintkeys" style="flex:none">حالت جایگذاری:</span><select class="mode"><option value="full">کل متن در کادر ریپلای گذاشته شود</option><option value="fixed">کلمه‌ی آخر را خودم دستی وارد می‌کنم</option><option value="random">رندم ۳ تا ۶ کلمه جا انداخته می‌شود</option><option value="write">کامنت خودت بنویس</option></select><input type="number" class="omitN" min="1" max="5" value="3" title="تعداد کلمه‌ی آخر (۱ تا ۵)"></div>
          <button class="go">ترجمه و جایگذاری در کادر ریپلای</button>
          <div style="display:flex;gap:18px"><label class="opt" title="روشن: بالن فقط از روی کلیدهای کیبورد حرف‌ها را خاموش می‌کند و کادر ریپلای را نمی‌خواند."><input type="checkbox" class="kb"><span>شمارش حروف از کیبورد</span></label></div>
          <div class="st"></div>
          <div class="slots"><div class="slotlab">متن‌های ذخیره‌شده: دکمه‌ی ▶ = بدون ترجمه‌ی دوباره بگذار و بالن را باز کن · تیک زیرش = متن فارسی و ترجمه‌ی فعلی در این جا ذخیره شود</div><div class="slotrow"></div></div>
        </div>
        <div class="r"><button class="ok">OK</button><button class="cp g">کپی متن</button></div>
      </div>`;
    const $q = s => root.querySelector(s);
    $q('h4').textContent = title || '';
    if (summary) { richText($q('.sum'), summary); if (summaryLabel) $q('.slab').textContent = summaryLabel; } else { $q('.slab').remove(); $q('.sum').remove(); }
    if (fa) richText($q('.fa'), fa); else { $q('.flab').remove(); $q('.fa').remove(); }
    const qEl = $q('.q');
    let curQuote = quote || '';
    if (curQuote) qEl.textContent = curQuote; else qEl.style.display = 'none';
    if (plan && plan.active && curQuote) { // ریپلای Gemini با جا انداختن: بخش جاافتاده زرد و درشت نشان داده می‌شود
      const om0 = $q('.om');
      qEl.textContent = '';
      if (plan.mode === 'omit') {
        qEl.append(document.createTextNode(plan.place));
        const hl0 = document.createElement('span'); hl0.className = 'hl'; hl0.textContent = plan.tail; qEl.append(hl0);
        renderOm(om0, 'جا انداخته شد؛ خودت در کادر ریپلای بعد از متن بنویس:', plan.tail);
      } else {
        qEl.textContent = curQuote;
        renderOm(om0, 'کامنت خودت بنویس:', plan.full);
      }
    }
    if (plan && plan.active && curQuote) showTip({ head: plan.mode === 'omit' ? plan.place : '', tail: plan.mode === 'omit' ? plan.tail : plan.full, mode: plan.mode });
    {
      const bEl = $q('.b');
      let fd = 0;
      const setFd = v => { fd = Math.min(8, Math.max(-3, v)); bEl.style.setProperty('--fd', fd + 'px'); };
      const setMin = on => { bEl.classList.toggle('min', on); $q('.mn').textContent = on ? '▢' : '—'; };
      getStore('xec_settings').then(r => {
        const s = r.xec_settings || {};
        setFd(typeof s.boxFont === 'number' ? s.boxFont : 0);
        setMin(!!s.boxMin);
        if (s.boxPos) placeHost(host, s.boxPos);
      }).catch(() => {});
      $q('.fm').onclick = () => { setFd(fd - 1); saveSetting({ boxFont: fd }); };
      $q('.fp').onclick = () => { setFd(fd + 1); saveSetting({ boxFont: fd }); };
      $q('.mn').onclick = () => { const on = !bEl.classList.contains('min'); setMin(on); saveSetting({ boxMin: on }); };
      makeDraggable(host, $q('.hd'), pos => saveSetting({ boxPos: pos }));
      $q('.hd').addEventListener('dblclick', () => { host.style.left = '16px'; host.style.top = 'auto'; host.style.bottom = '16px'; bEl.style.maxHeight = ''; saveSetting({ boxPos: null }); });
    }
    const nEl = $q('.n');
    if (note) nEl.textContent = note; else nEl.remove();
    if (!compose) $q('.cmp').remove();
    $q('.ok').onclick = () => { try { if (window.__xecRec) window.__xecRec.stop(); } catch (e) {} if (compose) { setTyping(false); userFinish({ placed: false, resume: false }); } host.remove(); if (window.__xecOnDemand) setTimeout(() => { try { window.__xecCleanup && window.__xecCleanup(); } catch (e) {} }, 0); }; // حالت تزریق با میانبر: با بستن کادر، شنونده‌های صفحه هم برداشته می‌شوند
    const cp = $q('.cp');
    cp.onclick = () => { if (curQuote) navigator.clipboard.writeText(curQuote).then(() => { cp.textContent = 'کپی شد ✓'; }); };
    if (compose) {
      const ta = $q('textarea'), st = $q('.st'), go = $q('.go');
      let faOn = faOnGlobal;
      const langBtn = $q('.lang'), micBtn = $q('.mic');
      const setLang = on => { faOn = on; faOnGlobal = on; langBtn.textContent = on ? 'FA' : 'EN'; ta.style.direction = on ? 'rtl' : 'ltr'; ta.style.textAlign = on ? 'right' : 'left'; };
      langBtn.onclick = () => { setLang(!faOn); ta.focus(); };
      setLang(faOn);
      ['keydown', 'keyup', 'keypress'].forEach(t => ta.addEventListener(t, ev => {
        if (t !== 'keydown') { ev.stopPropagation(); return; }
        if ((ev.ctrlKey || ev.metaKey) && ev.code === 'Space') { ev.preventDefault(); ev.stopPropagation(); setLang(!faOn); return; } // فارسی ⇄ انگلیسی
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); go.click(); return; } // Enter = ترجمه و جایگذاری (Shift+Enter = خط جدید)
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); $q('.ok').click(); return; }
        if (faOn) faKeydown(ev, ta); else ev.stopPropagation();
      }));
      if (prev && prev.text) ta.value = prev.text;
      if (autofocus || (prev && prev.focus)) setTimeout(() => { ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} }, 60);
      const msg = (t, color) => { st.style.color = color || '#ffb86b'; st.textContent = t; };
      const kbCb = $q('.kb');
      getStore('xec_settings').then(r => { kbCb.checked = !!(r.xec_settings || {}).kbMode; }).catch(() => {});
      kbCb.addEventListener('change', () => { saveSetting({ kbMode: kbCb.checked }); if (window.__xecTipTrack) window.__xecTipTrack(kbCb.checked); });

      // ---- تایپ صوتی فارسی (Web Speech API مرورگر؛ نیاز به اجازه‌ی میکروفون برای x.com) ----
      let rec = null, listening = false;
      micBtn.onclick = () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) { msg('این مرورگر تایپ صوتی را پشتیبانی نمی‌کند.'); return; }
        if (listening && rec) { rec.stop(); return; }
        rec = new SR(); window.__xecRec = rec;
        rec.lang = 'fa-IR'; rec.continuous = true; rec.interimResults = true;
        const base = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : '';
        let finals = '';
        rec.onstart = () => { listening = true; micBtn.classList.add('on'); msg('در حال گوش دادن... دوباره روی 🎤 بزن تا تمام شود.', '#7ee787'); };
        rec.onresult = ev => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) finals += r[0].transcript + ' '; else interim += r[0].transcript; }
          ta.value = (base + finals + interim).replace(/\s+/g, ' ');
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        };
        rec.onerror = ev => {
          const er = ev && ev.error;
          if (er === 'not-allowed' || er === 'service-not-allowed') msg('اجازه‌ی میکروفون داده نشده؛ در مرورگر برای x.com میکروفون را مجاز کن.');
          else if (er === 'no-speech') msg('صدایی شنیده نشد.');
          else if (er !== 'aborted') msg('خطای تایپ صوتی: ' + er);
        };
        rec.onend = () => { listening = false; micBtn.classList.remove('on'); ta.value = ta.value.trim(); ta.focus(); };
        try { rec.start(); } catch (e) { msg('شروع تایپ صوتی ممکن نشد.'); }
      };

      // ---- حالت جایگذاری (یک انتخابگر به‌جای چند تیک) ----
      const toneSel = $q('.tone'), modeSel = $q('.mode:not(.tone)'), omitN = $q('.omitN'), omEl = $q('.om');
      const omitCount = () => Math.min(5, Math.max(1, parseInt(omitN.value, 10) || OMIT_WORDS));
      const syncMode = () => { omitN.style.display = modeSel.value === 'fixed' ? '' : 'none'; };
      syncMode();
      toneSel.addEventListener('change', () => saveSetting({ tone: toneSel.value }));
      getStore('xec_settings').then(r => {
        const s0 = r.xec_settings || {};
        toneSel.value = s0.tone || '';
        modeSel.value = s0.writeSelf ? 'write' : s0.omitRandom ? 'random' : s0.omitLast ? 'fixed' : 'full';
        omitN.value = Math.min(5, Math.max(1, parseInt(s0.omitCount, 10) || OMIT_WORDS));
        syncMode();
        const sl = Array.isArray(s0.slots) ? s0.slots : [];
        for (let i = 0; i < 10; i++) slots[i] = sl[i] && sl[i].fa && sl[i].en ? { fa: String(sl[i].fa), en: String(sl[i].en) } : null;
        renderSlots();
      }).catch(() => {});
      const saveMode = () => {
        omitN.value = omitCount(); syncMode();
        const m = modeSel.value;
        getStore('xec_settings').then(r => { const s2 = r.xec_settings || {}; s2.omitLast = m === 'fixed' || m === 'random'; s2.omitRandom = m === 'random'; s2.writeSelf = m === 'write'; s2.omitCount = omitCount(); return setStore({ xec_settings: s2 }); }).catch(() => {});
      };
      modeSel.addEventListener('change', saveMode);
      omitN.addEventListener('change', saveMode);

      // ---- ۱۰ جای ذخیره‌ی متن‌های پرتکرار: فارسی + ترجمه؛ با دکمه‌ی زیر هر تیک، بدون ارسال به Gemini گذاشته می‌شود ----
      const slots = Array(10).fill(null), cells = [];
      let lastTr = null; // آخرین ترجمه‌ی همین کادر: { fa, en }
      const renderSlots = () => cells.forEach((cl, i) => {
        const s = slots[i];
        cl.sk.checked = !!s; cl.sb.disabled = !s;
        cl.sk.title = s ? 'ذخیره شده؛ تیک را بردار تا پاک شود' : 'تیک بزن تا متن فارسی و ترجمه‌ی فعلی در این جا ذخیره شود';
        cl.sb.title = s ? 'بگذار: ' + s.fa.slice(0, 70) + ' ← ' + s.en.slice(0, 70) : 'خالی';
      });
      const slotRow = $q('.slotrow');
      for (let i = 0; i < 10; i++) {
        const cell = document.createElement('div'); cell.className = 'slot';
        const sn = document.createElement('span'); sn.className = 'sn'; sn.textContent = String(i + 1);
        const sk = document.createElement('input'); sk.type = 'checkbox'; sk.className = 'sk';
        const sb = document.createElement('button'); sb.className = 'sb'; sb.textContent = '▶';
        cell.append(sn, sb, sk); slotRow.append(cell); cells.push({ sk, sb }); // شماره، بالای آن دکمه‌ی ▶، و تیک پایین
        sk.addEventListener('change', () => {
          if (sk.checked) {
            const fa0 = ta.value.trim();
            if (!lastTr || !fa0 || lastTr.fa !== fa0) { sk.checked = false; msg('اول متن فارسی را با دکمه‌ی سبز ترجمه کن، بعد تیک بزن.'); return; }
            slots[i] = { fa: lastTr.fa, en: lastTr.en };
            msg('در جای ' + (i + 1) + ' ذخیره شد.', '#7ee787');
          } else { slots[i] = null; msg('جای ' + (i + 1) + ' پاک شد.', '#aab8c2'); }
          saveSetting({ slots }); renderSlots();
        });
        sb.addEventListener('click', () => { const s = slots[i]; if (s) { ta.value = s.fa; present(s.fa, s.en, true); } });
      }
      renderSlots();

      let working = false, lastPing = 0;
      // کلیک روی این کادر = جایگذاری خودکار و شمارش ثانیه‌ی پنل متوقف می‌شود تا ریپلایت را بنویسی
      ta.addEventListener('focus', () => { setTyping(true); st.style.color = '#ffb86b'; st.textContent = 'جایگذاری خودکار و شمارش ثانیه متوقف شد؛ بنویس و دکمه‌ی سبز را بزن.'; });
      ta.addEventListener('input', () => { if (Date.now() - lastPing > 20000) { lastPing = Date.now(); try { chrome.storage.local.set({ xec_typing: { ts: lastPing } }); } catch (e) {} } });
      ta.addEventListener('blur', () => {
        if (!ta.value.trim() && !working && typingFlag) { setTyping(false); st.textContent = ''; userFinish({ placed: false, resume: true }); }
      });
      // نمایش و جایگذاری یک ترجمه‌ی آماده (چه تازه از Gemini آمده باشد و چه از جای ذخیره‌شده)؛ با حالت جایگذاری انتخاب‌شده
      const present = async (txt, en, fromSlot) => {
        working = true;
        lastTr = { fa: txt, en };
        const mode = modeSel.value;
        const wordsN = String(en || '').trim().split(/\s+/).filter(Boolean).length;
        const nOmit = mode === 'random' ? pickRandomOmit(wordsN) : omitCount(); // رندم: بر اساس طول متن؛ ثابت: عدد کادر
        const split = (mode === 'fixed' || mode === 'random') && nOmit > 0 ? splitLastWords(en, nOmit) : null;
        curQuote = en; cp.textContent = 'کپی متن'; // «کپی متن» همیشه متن کامل را کپی می‌کند
        if (mode === 'write') { // «کامنت خودت بنویس»: هیچ‌چیز در کادر ریپلای X گذاشته نمی‌شود؛ متن انگلیسی فقط اینجا و در بالن نشان داده می‌شود
          qEl.style.display = ''; qEl.textContent = en;
          renderOm(omEl, 'کامنت خودت بنویس:', en);
          showTip({ head: '', tail: en, mode: 'write' });
          msg('چیزی در کادر ریپلای گذاشته نشد؛ متن زرد را خودت تایپ کن، بعد ارسال.', '#ffd866');
          working = false; setTyping(false); userFinish({ placed: true, resume: false });
          return;
        }
        qEl.style.display = ''; qEl.textContent = '';
        if (split) { // متن کامل با بخش جاافتاده‌ی هایلایت‌شده + کادر زردِ «خودت بنویس»
          qEl.append(document.createTextNode(split.head + ' '));
          const hl = document.createElement('span'); hl.className = 'hl'; hl.textContent = split.tail; qEl.append(hl);
          renderOm(omEl, 'جا انداخته شد؛ خودت در کادر ریپلای بعد از متن بنویس:', split.tail);
          showTip({ head: split.head, tail: split.tail, mode: 'omit' });
        } else {
          qEl.textContent = en; omEl.style.display = 'none';
          if (fromSlot) showTip({ head: '', tail: en, mode: 'full' }); else closeTip(); // متن ذخیره‌شده: بالن انگلیسی خودکار باز می‌شود
        }
        msg(fromSlot ? 'در حال جایگذاری (متن ذخیره‌شده؛ چیزی به Gemini فرستاده نشد)...' : 'در حال جایگذاری...', '#aab8c2');
        const pr = await pasteIntoComposer(split ? split.head + ' ' : en);
        if (pr.placed) {
          if (split && pr.clean) msg(`بخش اول گذاشته شد؛ ${nOmit} کلمه‌ی آخر (زرد، بالا) را خودت در کادر ریپلای بنویس، بعد ارسال.`, '#ffd866');
          else if (pr.clean) msg('در کادر ریپلای گذاشته شد؛ دکمه ارسال و لایک با خودت.', '#7ee787');
          else msg('گذاشته شد، ولی متن قبلی هم در کادر مانده؛ قبل از ارسال آن را پاک کن.');
          if (compose.tid && countOn()) await pushRaw({ type: 'replied', tid: compose.tid });
          working = false; setTyping(false); userFinish({ placed: true, resume: false });
        } else { working = false; msg('ترجمه شد ولی کادر ریپلای پیدا نشد؛ از «کپی متن» یا بالن استفاده کن.'); }
      };
      go.onclick = async () => {
        working = true;
        const txt = ta.value.trim();
        if (!txt) { working = false; msg('اول ریپلایت را بنویس.'); return; }
        msg(summary ? 'در حال ترجمه با توجه به متن تویت...' : 'متن تویت در دسترس نیست؛ ترجمه بدون آن انجام می‌شود...', '#aab8c2');
        const res = await askTask('polish', txt, summary || '');
        if (res.error || !res.en) { working = false; msg('خطا: ' + (res.error || 'پاسخ خالی بود'), '#ff8a8a'); return; }
        await present(txt, res.en, false);
      };
    }
    document.documentElement.appendChild(host);
  }

  // هر تب فلو (جریان کار) مخصوص خودش را دارد: xec_flow_<tabId>
  let FK = '';
  const flowSet = f => setStore({ [FK]: f });
  async function log(msg) { // گزارش مراحل برای عیب‌یابی
    try {
      const r = await getStore('xec_flowlog');
      const l = r.xec_flowlog || [];
      l.push(new Date().toISOString().slice(11, 19) + ' [' + (FK || '-') + '] ' + msg);
      await setStore({ xec_flowlog: l.slice(-40) });
    } catch (e) {}
  }
  // نتیجه‌ی هر فلو؛ برای کلیک‌های دستی، پنل بعداً از xec_outcomes می‌خواند (فلوهای خودکار را خود پنل مدیریت می‌کند)
  async function pushOutcome(f, type, result) {
    if (f.auto) return;
    if (f.quote === false && type !== 'followed') return;
    try {
      const r = await getStore('xec_outcomes');
      const l = r.xec_outcomes || [];
      l.push({ user: f.user || '', type, tid: f.tid || '', url: f.url || '', folder: f.folder || '', reason: (result && result.reason) || '', ts: Date.now() });
      await setStore({ xec_outcomes: l.slice(-100) });
    } catch (e) {}
  }
  async function finishFlow(f, result) {
    await flowSet(Object.assign({}, f, { step: 'done', result }));
    if (result && result.type) await pushOutcome(f, result.type, result);
  }

  // type: 'dup' = همه تویت‌ها قبلاً لایک/کامنت شده‌اند | 'fail' = هر خطای دیگر | 'link_fail' = خطا در پوشه غیرارگانیک (لینک‌ها)
  async function failFlow(f, msg, type) {
    const t = type || (f.kind === 'link' ? 'link_fail' : 'fail');
    try { await finishFlow(f, { ok: false, type: t, reason: msg }); } catch (e) {}
    // در پوشه لینک‌ها، حتی با خطا می‌توانی ریپلای فارسی خودت را بنویسی و جایگذاری کنی
    showBox({ title: 'ریپلای ساخته نشد', fa: msg, warn: true, compose: f.kind === 'link' ? { tid: f.tid } : null });
  }

  async function runFlow() {
    if (window.__xecFlowBusy) return;
    window.__xecFlowBusy = true;
    try {
      await settingsReady;
      if (TRANSLATOR_ONLY) return; // حالت فقط مترجم: هیچ فلویی اجرا نمی‌شود
      const who = await new Promise(r => chrome.runtime.sendMessage({ type: 'whoami' }, res => { void chrome.runtime.lastError; r(res); }));
      if (!who || who.tabId == null) return;
      FK = 'xec_flow_' + who.tabId;
      let f = (await getStore(FK))[FK];
      if (!f) { await sleep(1500); f = (await getStore(FK))[FK]; }
      await log(f ? 'flow step=' + f.step + ' user=' + f.user + ' quote=' + f.quote : 'no flow record for this tab');
      if (!f || f.step === 'done' || Date.now() - f.ts > 5 * 60 * 1000) return;
      if (f.step === 'profile') await flowProfile(f);
      else if (f.step === 'tweet') await flowTweet(f);
      else if (f.step === 'link') await flowLink(f);
    } catch (e) {
      showBox({ title: 'خطا', fa: String((e && e.message) || e), warn: true });
    } finally { window.__xecFlowBusy = false; }
  }

  // مرحله ۱: در پروفایل، از ۲ تویت اول (خود کاربر) آن‌هایی که لایک نشده‌اند را به ترتیب تازگی نگه دار
  // آیا می‌شود برای این تویت ریپلای گذاشت؟ (بعضی تویت‌ها «محدود به افراد خاص» هستند)
  function replyBlocked(art, focalPage) {
    const btn = art.querySelector('[data-testid="reply"]');
    if (btn && (btn.getAttribute('aria-disabled') === 'true' || btn.disabled === true)) return 'دکمه ریپلای غیرفعال است';
    if (focalPage) { // در صفحه خودِ تویت، به‌جای کادر ریپلای عبارت «Who can reply?» دیده می‌شود
      const col = document.querySelector('[data-testid="primaryColumn"]') || document.body;
      if (/Who can reply\?|چه کسی می‌تواند پاسخ/i.test(col.innerText || '')) return 'فقط افراد خاصی می‌توانند پاسخ دهند (Who can reply?)';
    }
    return '';
  }

  // اواتار کاربر (فقط برای کاربران لیست ارگانیک) ذخیره می‌شود؛ در پوشه ارگانیک هر بار با اواتار فعلی مقایسه و در صورت تغییر به‌روز می‌شود
  async function captureAvatar(user, maxWait, anyUser, refresh) {
    const uL = user.toLowerCase();
    const img = await waitFor(() => {
      for (const el of document.querySelectorAll('[data-testid^="UserAvatar-Container-"]')) {
        const id = (el.getAttribute('data-testid') || '').replace('UserAvatar-Container-', '').toLowerCase();
        if (id === uL) { const im = el.querySelector('img'); if (im && /profile_images/.test(im.src)) return im; }
      }
      return null;
    }, maxWait || 10000, 300);
    if (!img) return;
    const st = await getStore(['xec_avatars', 'xec_org_meta']);
    const om = st.xec_org_meta || { users: {} };
    if (!anyUser && (!om.users || !om.users[uL])) return;
    const av = st.xec_avatars || {};
    const nu = img.src.replace(/_(normal|bigger|200x200|400x400|x96)\./, '_bigger.');
    if (av[uL] === nu) return; // بدون تغییر
    if (av[uL] && !refresh) return; // پوشه‌هایی که refresh ندارند: فقط یک بار
    av[uL] = nu; // اواتار جدید، یا اواتاری که کاربر عوض کرده (پوشه ارگانیک)
    await setStore({ xec_avatars: av });
  }

  // ---- اعداد اکستنشن‌های دیگر روی پروفایل (فقط ۳ عدد، از هیچ جای دیگری خوانده نمی‌شود) ----
  //  ۱) عدد چسبیده به اواتار (اسمارت فالوورهای Kaito)
  //  ۲) و ۳) دو عدد چسبیده به یوزرنیم (Smartis)
  // ترتیب ذخیره و نمایش: a (اواتار)، b[0] (چپ‌ترین عدد کنار یوزرنیم)، b[1] (عدد بعدی)
  // هر بار که پروفایل یک کاربر باز می‌شود (کلیک روی یوزر یا باز کردن دستی)، اگر در این هفته (از شنبه) هنوز گرفته نشده باشد،
  // اعدادش خوانده و ذخیره می‌شود؛ اگر عدد عوض شده باشد جایگزین می‌شود.
  // اعداد همیشه بدون ویرگول و علامت جداکننده ذخیره می‌شوند (مثلاً 1,234 ← 1234 و 1.2K ← 1200).
  const STATS_V = 5;
  const STATS_RIGHT_FIRST = false; // false: چپ‌ترین عدد کنار یوزرنیم اول (100 · 754)؛ true: راست‌ترین اول (754 · 100)
  const NUM_RE = /^[0-9][0-9.,]*[KkMmBb]?$/;
  const normNum = raw => {
    const t = String(raw || '').replace(/[\s\u00a0\u202f\u066c]/g, '');
    const m = t.match(/^([0-9][0-9.,]*?)([KkMmBb])$/);
    if (m) {
      const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()];
      const n = parseFloat(m[1].replace(',', '.'));
      return isFinite(n) ? String(Math.round(n * mult)) : '';
    }
    if (/^[0-9]{1,3}([.,][0-9]{3})+$/.test(t)) return t.replace(/[.,]/g, ''); // جداکننده‌ی هزارگان
    if (/^[0-9]+$/.test(t)) return t;
    if (/^[0-9]+[.,][0-9]+$/.test(t)) return t.replace(',', '.');
    return '';
  };
  const weekStartTs = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); return d.getTime(); }; // شروع هفته: شنبه
  // نشان‌های اکستنشن‌های دیگر ممکن است کنار آیکن یا داخل Shadow DOM باشند؛ پس همه‌ی «متن‌ها» (حتی داخل Shadow) بررسی می‌شوند
  // و جای هر عدد از روی موقعیت واقعی‌اش روی صفحه تعیین می‌شود (نه از روی ساختار HTML).
  const shadowOf = el => { try { return (chrome.dom && chrome.dom.openOrClosedShadowRoot) ? chrome.dom.openOrClosedShadowRoot(el) : el.shadowRoot; } catch (e) { return el.shadowRoot || null; } };
  function textNodesDeep(root, out) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { if ((n.nodeValue || '').trim()) out.push(n); }
    for (const el of root.querySelectorAll('*')) { const sr = shadowOf(el); if (sr) textNodesDeep(sr, out); }
    return out;
  }
  const rectOfText = n => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
  const commonAncestor = (a, b) => { for (let n = a; n; n = n.parentElement) if (n.contains(b)) return n; return null; };
  // متنی مثل «447» یا «× 447» (آیکن/علامت پیش از عدد مجاز است) → عدد تمیز؛ هر چیز دیگر → ''
  const numFromText = t => {
    const raw = String(t || '').replace(/[\s\u00a0]/g, '');
    if (!raw || raw.length > 14 || raw[0] === '@') return ''; // یوزرنیمِ عددی (@12345) عدد نیست
    const m = raw.match(/^[^0-9A-Za-z]*([0-9][0-9.,]*[KkMmBb]?)$/);
    return m ? normNum(m[1]) : '';
  };
  const LAST_STATS_DBG = { s: '' };
  function readProfileStats(user) {
    const uL = user.toLowerCase();
    const un = document.querySelector('[data-testid="UserName"]');
    let av = null;
    for (const el of document.querySelectorAll('[data-testid^="UserAvatar-Container-"]')) {
      const id = (el.getAttribute('data-testid') || '').replace('UserAvatar-Container-', '').toLowerCase();
      if (id === uL && !el.closest('article')) { av = el; break; } // اواتار بزرگ سربرگ پروفایل
    }
    const scope = (av && un && commonAncestor(av, un)) || (un && (un.closest('[data-testid="primaryColumn"]') || un.parentElement)) || (av && av.parentElement);
    if (!scope) { LAST_STATS_DBG.s = 'scope=no'; return { a: '', b: [] }; }
    const texts = textNodesDeep(scope, []);
    const nums = [];
    for (const n of texts) {
      const v = numFromText(n.nodeValue);
      if (!v) continue;
      const r = rectOfText(n);
      if (!r.width && !r.height) continue;
      const host = n.parentNode;
      nums.push({ v, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, inUn: !!(un && host && host.nodeType === 1 && un.contains(host)) });
    }
    // ---- عدد چسبیده به اواتار: وسط لبه‌ی پایین دایره‌ی اواتار ----
    let a = '';
    if (av) {
      const ar = av.getBoundingClientRect();
      const acx = ar.left + ar.width / 2;
      let best = null;
      for (const o of nums) {
        if (o.inUn) continue;
        if (o.cx < ar.left - 24 || o.cx > ar.right + 24) continue;
        if (o.cy < ar.bottom - 50 || o.cy > ar.bottom + 22) continue;
        if (!best || Math.abs(o.cx - acx) < Math.abs(best.cx - acx)) best = o;
      }
      if (best) a = best.v;
    }
    // ---- دو عدد بلافاصله کنار @handle (روی همان خط) ----
    let b = [];
    let hRect = null;
    if (un) {
      for (const n of texts) {
        if ((n.nodeValue || '').trim().toLowerCase() !== '@' + uL) continue;
        const host = n.parentNode;
        if (!(host && host.nodeType === 1 && un.contains(host))) continue;
        hRect = rectOfText(n); break;
      }
    }
    if (hRect && (hRect.width || hRect.height)) {
      const hc = hRect.top + hRect.height / 2, tol = Math.max(10, hRect.height * 0.8), GAP = 40;
      const line = nums.filter(o => Math.abs(o.cy - hc) <= tol);
      const chain = (list, key, from, dir) => { // از لبه‌ی handle شروع می‌کند و تا وقتی فاصله‌ی عددها کم است ادامه می‌دهد (حداکثر ۲ عدد)
        const out = []; let edge = from;
        for (const o of list) {
          const gap = dir > 0 ? o.r.left - edge : edge - o.r.right;
          if (gap > GAP) break;
          out.push(o); edge = dir > 0 ? o.r.right : o.r.left;
          if (out.length >= 2) break;
        }
        return out;
      };
      let ch = chain(line.filter(o => o.r.left >= hRect.right - 8).sort((p, q) => p.r.left - q.r.left), 'l', hRect.right, 1);
      if (!ch.length) ch = chain(line.filter(o => o.r.right <= hRect.left + 8).sort((p, q) => q.r.right - p.r.right), 'r', hRect.left, -1); // صفحه‌ی راست‌به‌چپ
      ch.sort((p, q) => STATS_RIGHT_FIRST ? q.cx - p.cx : p.cx - q.cx);
      b = ch.map(o => o.v);
    }
    LAST_STATS_DBG.s = `scope=yes av=${av ? 'yes' : 'no'} un=${un ? 'yes' : 'no'} handle=${hRect ? 'yes' : 'no'} texts=${texts.length} nums=${nums.length}`;
    return { a, b };
  }
  async function statsNeeded(user) {
    const old = ((await getStore('xec_stats')).xec_stats || {})[user.toLowerCase()];
    if (!old || old.v !== STATS_V) return true;           // نسخه‌ی قدیمی/اشتباه دوباره گرفته می‌شود (دفعه‌ی اول برای همه)
    return !(old.ts >= weekStartTs());                    // از اول هر هفته (شنبه) یک بار
  }
  async function statsInList(user, anyUser) {
    if (anyUser) return true;
    const k = user.toLowerCase();
    const st = await getStore(['xec_org_meta', 'xec_s_meta']);
    return !!((st.xec_org_meta && st.xec_org_meta.users && st.xec_org_meta.users[k]) || (st.xec_s_meta && st.xec_s_meta.users && st.xec_s_meta.users[k]));
  }
  // تا maxMs منتظر می‌ماند؛ اگر هر ۳ عدد آمد همان لحظه تمام می‌شود، وگرنه ۵ ثانیه بعد از دیدن اولین عدد.
  // عددی که دیده نشد، مقدار قبلی‌اش (اگر داشت) می‌ماند؛ عددی که تغییر کرده باشد جایگزین می‌شود.
  async function captureStatsEarly(user, maxMs, anyUser, shouldStop) {
    if (!(await statsInList(user, anyUser)) || !(await statsNeeded(user))) return false;
    const t0 = Date.now();
    let firstSeen = 0;
    while (Date.now() - t0 < (maxMs || 10000)) {
      if (shouldStop && shouldStop()) return false; // از صفحه رفتیم
      const r = readProfileStats(user);
      if (r.a && r.b.length >= 2) break;
      if ((r.a || r.b.length) && !firstSeen) firstSeen = Date.now();
      if (firstSeen && Date.now() - firstSeen > 5000) break;
      await sleep(300);
    }
    const r = readProfileStats(user);
    const uL = user.toLowerCase();
    const map = (await getStore('xec_stats')).xec_stats || {};
    const old = map[uL] && map[uL].v === STATS_V ? map[uL] : {};
    const ob = old.b || [];
    const nb = [r.b[0] || ob[0] || '', r.b[1] || ob[1] || ''];
    map[uL] = { a: r.a || old.a || '', b: nb, ts: Date.now(), v: STATS_V }; // ts همیشه ثبت می‌شود تا تا هفته‌ی بعد دوباره تلاش نشود
    await setStore({ xec_stats: map });
    await log(`stats @${user}: ${[map[uL].a].concat(nb).filter(Boolean).join(' · ') || '(هیچ عددی دیده نشد؛ هفته‌ی بعد)'} [${LAST_STATS_DBG.s}]`);
    return { a: map[uL].a, b: nb, read: !!(r.a || r.b.length) };
  }
  // در پس‌زمینه‌ی فلو اجرا می‌شود (کار اصلی را عقب نمی‌اندازد)
  const ensureStats = f => captureStatsEarly(f.user, 10000, f.folder === 's');

  // ---- پوشه S: ساعتِ «اولین توییتِ امروز» کاربر (بین ۴ پست اخیرش، به ساعت سیستم من) ----
  function readFirstTweetToday(user) {
    const uL = user.toLowerCase();
    const mine = [];
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) {
      const h = handleOf(a);
      if (!h || h.toLowerCase() !== uL) continue;                          // ریپست‌های دیگران حذف می‌شوند
      const sc = a.querySelector('[data-testid="socialContext"]');
      if (sc && /Pinned|سنجاق/i.test(sc.innerText || '')) continue;       // تویت سنجاق‌شده پست اخیر نیست
      const tm = a.querySelector('time');
      const ts = tm ? Date.parse(tm.getAttribute('datetime')) : NaN;
      if (!isFinite(ts)) continue;
      mine.push(ts);
      if (mine.length >= 4) break;
    }
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const start = d0.getTime();
    const today = mine.filter(ts => ts >= start && ts < start + 864e5);
    return { n: mine.length, ts: today.length ? Math.min.apply(null, today) : 0 };
  }
  // ارگانیک: ساعت اولین توییتِ روز، هفته‌ای یک بار تازه می‌شود (اگر امروز توییتی نبود، ساعت قبلی می‌ماند)
  async function captureOrgTime(f) {
    const k = f.user.toLowerCase();
    const old = ((await getStore('xec_o_first')).xec_o_first || {})[k];
    if (old && Date.now() - old.at < 7 * 864e5) return;
    await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 25000);
    await sleep(1200);
    let r = readFirstTweetToday(f.user);
    if (r.n < 4) { await sleep(1800); r = readFirstTweetToday(f.user); }
    if (!r.ts) return;
    const map = (await getStore('xec_o_first')).xec_o_first || {};
    map[k] = { ts: r.ts, at: Date.now() };
    await setStore({ xec_o_first: map });
  }

  async function captureFirstTweet(f) {
    const old = ((await getStore('xec_s_first')).xec_s_first || {})[f.user.toLowerCase()];
    if (old && old.ts) return; // ساعتی که یک بار خوانده شد برای همیشه ثابت می‌ماند
    await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 25000);
    await sleep(1200);
    let r = readFirstTweetToday(f.user);
    if (r.n < 4) { await sleep(1800); r = readFirstTweetToday(f.user); } // اگر هنوز ۴ پست بارگذاری نشده، کمی بیشتر صبر
    const map = (await getStore('xec_s_first')).xec_s_first || {};
    if (map[f.user.toLowerCase()] && map[f.user.toLowerCase()].ts) return;
    map[f.user.toLowerCase()] = { ts: r.ts, at: Date.now() };         // ts=0: امروز توییتی نزده؛ بار بعد دوباره بررسی می‌شود
    await setStore({ xec_s_first: map });
    await log(`first tweet today @${f.user}: ${r.ts ? new Date(r.ts).toLocaleTimeString() : '(امروز توییت نزده)'} (از ${r.n} پست اخیر)`);
  }

  // آیا این کاربر مرا دنبال می‌کند؟ (نشان «Follows you» در سربرگ پروفایل). true / false / null (نامشخص)
  async function followsMe() {
    const hdr = await waitFor(() => document.querySelector('[data-testid="UserName"], [data-testid="UserProfileHeader_Items"], [data-testid="UserDescription"]'), 20000, 300);
    if (!hdr) return null;
    await sleep(1300); // نشان دنبال‌کردن کمی دیرتر از سربرگ بارگذاری می‌شود
    if (document.querySelector('[data-testid="userFollowIndicator"]')) return true;
    const box = (hdr.closest('[data-testid="primaryColumn"]') || document.body);
    const un = document.querySelector('[data-testid="UserName"]');
    const area = un && un.parentElement && un.parentElement.parentElement ? un.parentElement.parentElement : box;
    return /Follows you|شما را دنبال می‌کند/i.test(area.innerText || '');
  }

  async function flowProfile(f) {
    const statsP = ensureStats(f).catch(() => {}); // تا ۱۰ ثانیه در پس‌زمینه؛ هر عددی که بارگذاری شد ثبت می‌شود
    const firstP = f.folder === 's' ? captureFirstTweet(f).catch(() => {}) : captureOrgTime(f).catch(() => {}); // پوشه S: ساعت اولین توییتِ امروز
    if (f.folder === 's') captureAvatar(f.user, 10000, true, false).catch(() => {});
    if (f.checkFollow) { // پوشه S: قبل از هر کامنت چک می‌شود کاربر مرا دنبال می‌کند یا نه
      showBox({ title: 'در حال کار...', fa: `بررسی اینکه @${f.user} شما را دنبال می‌کند یا نه` });
      const fol = await followsMe();
      await log('profile: follows-me check = ' + fol);
      if (fol !== null) await pushRaw({ user: f.user, type: 'followsme', folder: f.folder || '', follows: fol === true }); // چراغ سبز در لیست S
      if (fol === true) {
        if (f.removeFollowers !== false) { // تیک «حذف فالوکنندگان» روشن: از لیست حذف می‌شود
          const msg = `@${f.user} شما را دنبال می‌کند؛ کامنت گذاشته نمی‌شود و از لیست حذف شد.`;
          await finishFlow(f, { ok: false, type: 'followed', reason: msg });
          showBox({ title: 'دنبال‌کننده‌ی شما', fa: msg, warn: true });
        } else { // تیک خاموش: در لیست می‌ماند و فقط چراغ سبز می‌گیرد
          const msg = `@${f.user} شما را دنبال می‌کند؛ کامنت گذاشته نمی‌شود، در لیست می‌ماند و چراغ سبز می‌گیرد.`;
          await Promise.all([statsP, firstP]); // اعداد زیر یوزر برای این کاربر هم ثبت شود
          await finishFlow(f, { ok: true, type: 'follows_kept', reason: msg });
          showBox({ title: 'دنبال‌کننده‌ی شما', fa: msg });
        }
        return;
      }
    }
    if (f.quote === false) { // فقط باز کردن پروفایل (+ اواتار)
      await captureAvatar(f.user, 10000, f.folder === 's', f.folder !== 's');
      await Promise.all([statsP, firstP]);
      await log('profile: quote disabled (' + (f.skipWhy || 'by caller') + ')');
      await finishFlow(f, { ok: true });
      if (f.skipWhy) showBox({ title: 'ریپلای ساخته نشد', fa: f.skipWhy, warn: true });
      return;
    }
    showBox({ title: 'در حال کار...', fa: `بررسی دو تویت اول @${f.user} و ساخت ریپلای` });
    await captureAvatar(f.user, 4000, f.folder === 's', f.folder !== 's'); // کوتاه، تا مراحل اصلی عقب نیفتد
    await log('profile: avatar step finished');
    const ok = await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 45000);
    if (!ok) return failFlow(f, `تویتی در پروفایل @${f.user} پیدا نشد (حساب خصوصی، مسدود یا بدون تویت؟).`);
    await sleep(900);
    const own = [];
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) {
      const h = handleOf(a);
      if (h && h.toLowerCase() === f.user.toLowerCase()) { // ریپست‌های دیگران حذف می‌شوند
        const tm = a.querySelector('time');
        const link = tm && tm.closest('a');
        if (tm && link) own.push({ ts: Date.parse(tm.getAttribute('datetime')), href: link.getAttribute('href').split('?')[0], liked: !!a.querySelector('[data-testid="unlike"]'), restricted: !!replyBlocked(a, false) });
      }
      if (own.length >= 2) break;
    }
    if (!own.length) return failFlow(f, `در پروفایل @${f.user} تویت مناسبی پیدا نشد.`);
    own.sort((a, b) => b.ts - a.ts);
    const cands = own.filter(t => !t.liked && !t.restricted).map(t => t.href); // تویت لایک‌شده یا با ریپلای محدود رد می‌شود
    await log(`profile: own tweets=${own.length}, usable=${cands.length}, liked=${own.filter(t => t.liked).length}, restricted=${own.filter(t => t.restricted).length}`);
    if (!cands.length) {
      if (own.some(t => t.restricted)) return failFlow(f, `ریپلای تویت‌های اخیر @${f.user} محدود شده یا قبلاً لایک شده‌اند؛ نمی‌شود کامنت گذاشت.`, 'restricted');
      return failFlow(f, `تویت‌های اخیر @${f.user} قبلاً لایک شده‌اند؛ کامنت ساخته نشد.`, 'dup');
    }
    await Promise.all([statsP, firstP]); // قبل از رفتن به صفحه‌ی تویت، ثبت اعداد تمام شود (فقط باقی‌مانده‌ی انتظار)
    await flowSet(Object.assign({}, f, { step: 'tweet', href: cands[0], cands: cands.slice(1), ts: Date.now() }));
    location.href = 'https://x.com' + cands[0];
  }

  // مرحله ۲: متن تویت را بخوان، از Gemini بخواه ریپلای بسازد و در کادر ریپلای بگذار
  async function flowTweet(f) {
    const id = (f.href.match(/status\/(\d+)/) || [])[1];
    const lk = 'xec_lock_' + id;
    const prev = +sessionStorage.getItem(lk) || 0;
    if (prev && Date.now() - prev < 3 * 60 * 1000) return; // این تب قبلاً برای این تویت اجرا شده
    sessionStorage.setItem(lk, String(Date.now()));

    const art = await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 20000);
    if (!art) return failFlow(f, 'صفحه تویت بارگذاری نشد.');
    await sleep(700);

    // آیا این تویت لایک شده؟ یا قبلاً برایش کامنت گذاشته‌ام؟
    const liked = !!art.querySelector('[data-testid="unlike"]');
    const replied = (await getStore('xec_replied')).xec_replied || {};
    let already = !!replied[id];
    if (!liked && !already && f.me) {
      await sleep(2500); // تا ریپلای‌ها بارگذاری شوند
      const meL = f.me.toLowerCase();
      already = Array.from(document.querySelectorAll('article[data-testid="tweet"]')).slice(1)
        .some(a => (handleOf(a) || '').toLowerCase() === meL);
    }
    const blocked = (!liked && !already) ? replyBlocked(art, true) : '';
    await log(`tweet ${id}: liked=${liked} already=${already} blocked=${blocked || 'no'}`);
    if (liked || already || blocked) {
      const reason = liked ? 'تویت لایک شده است' : (already ? 'قبلاً برای این تویت کامنت گذاشته‌ای' : 'ریپلای این تویت محدود شده است');
      const next = f.cands || [];
      if (next.length) { // سراغ تویت بعدی
        await flowSet(Object.assign({}, f, { step: 'tweet', href: next[0], cands: next.slice(1), ts: Date.now(), skipped: reason }));
        location.href = 'https://x.com' + next[0];
        return;
      }
      return failFlow(f, reason + '؛ کامنت ساخته نشد.', blocked ? 'restricted' : 'dup');
    }

    const more = art.querySelector('[data-testid="tweet-text-show-more-link"]');
    if (more) { more.click(); await sleep(500); }
    const text = ((art.querySelector('[data-testid="tweetText"]') || {}).innerText || '').trim();
    if (!text) return failFlow(f, 'این تویت متن ندارد (فقط رسانه است).');
    const tm = art.querySelector('time');
    const cfg = (await getStore('xec_gemini')).xec_gemini || {};
    if (!cfg.key) return failFlow(f, 'کلید Gemini وارد نشده است.');
    const short1 = isShortPost(art, text); // کمتر از ۳ خط: فقط ترجمه
    const trP1 = short1 ? askTask('translate', text) : null; // هم‌زمان با ساخت ریپلای
    const res = await new Promise(r => chrome.runtime.sendMessage(
      { type: 'gemini', key: cfg.key, model: cfg.model, rules: cfg.rules, tweet: { author: f.user, text, time: tm ? tm.getAttribute('datetime') : '', note: f.note || '' } },
      x => { void chrome.runtime.lastError; r(x || { error: 'پاسخی از Gemini دریافت نشد.' }); }));
    await log('gemini: ' + (res.error ? 'error ' + res.error : (res.ok ? 'ok (' + res.model + ')' : 'not ok: ' + res.reason)));
    if (res.error) return failFlow(f, 'خطای Gemini: ' + res.error);
    if (!res.ok || !res.quote) return failFlow(f, res.reason || 'Gemini نتوانست برای این تویت ریپلای بسازد.');
    if (res.quote.length > 280) return failFlow(f, 'متن ساخته‌شده بیش از ۲۸۰ کاراکتر است.');
    let srcText1 = res.summary, srcLabel1 = 'خلاصه تویت';
    if (short1) { const tr = await trP1; if (tr && tr.fa) { srcText1 = tr.fa; srcLabel1 = 'ترجمه تویت'; } }
    if (!f.full) showBox({ title: 'ترجمه فارسی ریپلای', summary: srcText1, summaryLabel: srcLabel1, fa: res.fa, quote: res.quote, note: 'متن تا ۷ ثانیه دیگر در کادر ریپلای گذاشته می‌شود...', compose: { tid: id } });
    const filled0 = await openReplyComposer(art, res.quote);
    await log('composer filled=' + filled0);
    const plan1 = lastQuotePlan && lastQuotePlan.active ? lastQuotePlan : null;
    if (f.full && !plan1) return submitFull(f, id, replied, filled0); // حالت تمام‌اتوماتیک: ارسال + لایک (اگر جا انداختن یا «خودت بنویس» روشن باشد، ارسال خودکار انجام نمی‌شود)
    const rr = await resolveFilled(filled0, res.quote);
    const filled = rr.filled;
    if (filled) { replied[id] = Date.now(); await setStore({ xec_replied: replied }); }
    await finishFlow(f, filled ? { ok: true, type: 'ok' } : { ok: false, type: 'fail', reason: rr.closed ? 'کادر بسته شد و ریپلایی گذاشته نشد' : 'متن در کادر ریپلای قرار نگرفت (از کادر گوشه صفحه کپی کن)' });
    if (rr.byUser || rr.closed) return; // کادر همان‌طور می‌ماند / بسته شده
    showBox({
      title: 'ترجمه فارسی ریپلای',
      summary: srcText1,
      summaryLabel: srcLabel1,
      fa: res.fa,
      quote: res.quote,
      compose: { tid: id },
      plan: plan1,
      warn: !filled,
      note: (filled ? (planNote(plan1) || 'متن یک بار در کادر ریپلای گذاشته شد؛ دکمه ارسال با خودت.') : 'متن در کادر قرار نگرفت؛ با دکمه «کپی متن» دستی بگذار.') + (res.model ? ' (مدل: ' + res.model + ')' : '')
    });
  }


  // پوشه غیرارگانیک (لینک‌ها): لینک تویت باز شده؛ متن خوانده، ریپلای ساخته و در کادر گذاشته می‌شود (ارسال و لایک با خودم)
  async function flowLink(f) {
    const id = f.tid;
    const lk = 'xec_lock_' + id;
    const prev = +sessionStorage.getItem(lk) || 0;
    if (prev && Date.now() - prev < 3 * 60 * 1000) return;
    sessionStorage.setItem(lk, String(Date.now()));
    showBox({ title: 'در حال کار...', fa: 'خواندن تویت و ساخت ریپلای' });

    const art = await waitFor(() => Array.from(document.querySelectorAll('article[data-testid="tweet"]'))
      .find(a => a.querySelector(`a[href*="/status/${id}"]`)) || null, 30000);
    if (!art) return failFlow(f, 'تویت بارگذاری نشد (حذف شده، خصوصی یا لینک نادرست است).');
    await sleep(700);
    const more = art.querySelector('[data-testid="tweet-text-show-more-link"]');
    if (more) { more.click(); await sleep(500); }
    const blockedWhy = replyBlocked(art, true);
    if (blockedWhy) { await log('link ' + id + ': reply blocked — ' + blockedWhy); return failFlow(f, 'ریپلای این تویت محدود شده است؛ نمی‌شود کامنت گذاشت (' + blockedWhy + ').'); }
    const author = handleOf(art) || f.user || '';
    const text = ((art.querySelector('[data-testid="tweetText"]') || {}).innerText || '').trim();
    await log(`link ${id}: author=@${author} textLen=${text.length}`);
    if (!text) return failFlow(f, 'این تویت متن ندارد (فقط رسانه است).');
    const tm = art.querySelector('time');
    const cfg = await getGemCfg();
    if (!cfg.key) return failFlow(f, 'کلید Gemini وارد نشده است.');
    const res = await new Promise(r => chrome.runtime.sendMessage(
      { type: 'gemini', key: cfg.key, model: cfg.model, rules: cfg.rules, tweet: { author, text, time: tm ? tm.getAttribute('datetime') : '' } },
      x => { void chrome.runtime.lastError; r(x || { error: 'پاسخی از Gemini دریافت نشد.' }); }));
    await log('link gemini: ' + (res.error ? 'error ' + res.error : (res.ok ? 'ok (' + res.model + ')' : 'not ok: ' + res.reason)));
    if (res.error) return failFlow(f, 'خطای Gemini: ' + res.error);
    if (!res.ok || !res.quote) return failFlow(f, res.reason || 'Gemini نتوانست برای این تویت ریپلای بسازد.');
    if (res.quote.length > 280) return failFlow(f, 'متن ساخته‌شده بیش از ۲۸۰ کاراکتر است.');
    // اگر این تویت خودش کامنت است (تویتِ والد بالایش دیده می‌شود یا برچسب «Replying to» دارد)، فقط ترجمه‌ی خودِ کامنت نشان داده می‌شود، نه خلاصه
    const allArts = Array.from(document.querySelectorAll('article[data-testid="tweet"]')).filter(a => !a.closest('[role="dialog"]'));
    const isComment = allArts.indexOf(art) > 0 || REPLY_LABEL.test((art.innerText || '').slice(0, 600));
    let srcText = res.summary, srcLabel = 'خلاصه تویت (نکات کلیدی)';
    if (isComment) {
      const tr = await askTask('translate', text);
      srcText = tr.fa || ''; srcLabel = 'ترجمه کامنت';
    } else if (isShortPost(art, text)) { // تویت کمتر از ۳ خط: فقط ترجمه
      const tr = await askTask('translate', text);
      if (tr && tr.fa) { srcText = tr.fa; srcLabel = 'ترجمه تویت'; }
    }
    const boxBase = { title: 'ترجمه فارسی ریپلای', summary: srcText, summaryLabel: srcLabel, fa: res.fa, quote: res.quote, compose: { tid: id } };
    showBox(Object.assign({ note: 'متن تا ۷ ثانیه دیگر در کادر ریپلای گذاشته می‌شود...' }, boxBase));
    const filled0 = await openReplyComposer(art, res.quote);
    await log('link composer filled=' + filled0);
    const plan2 = lastQuotePlan && lastQuotePlan.active ? lastQuotePlan : null;
    const rr = await resolveFilled(filled0, res.quote);
    const filled = rr.filled;
    await finishFlow(f, filled ? { ok: true, type: 'link_ok' } : { ok: false, type: 'link_fail', reason: rr.closed ? 'کادر بسته شد و ریپلایی گذاشته نشد' : 'متن در کادر ریپلای قرار نگرفت' });
    if (rr.byUser || rr.closed) return;
    showBox({
      title: 'ترجمه فارسی ریپلای', summary: srcText, summaryLabel: srcLabel, fa: res.fa, quote: res.quote, compose: { tid: id }, plan: plan2, warn: !filled,
      note: (filled ? (planNote(plan2) || 'متن در کادر ریپلای گذاشته شد؛ دکمه ارسال و لایک با خودت.') : 'متن در کادر قرار نگرفت؛ «کپی متن» را بزن، یا ریپلای فارسی خودت را بنویس.') + (res.model ? ' (مدل: ' + res.model + ')' : '')
    });
  }

  // حالت تمام‌اتوماتیک: دکمه Reply را می‌زند، منتظر بسته شدن کادر می‌ماند و بعد تویت را لایک می‌کند
  async function submitFull(f, id, replied, filled) {
    if (!filled) return failFlow(f, 'متن در کادر ریپلای قرار نگرفت؛ ارسال انجام نشد.');
    await sleep(1500);
    const btn = document.querySelector('[role="dialog"] [data-testid="tweetButton"]');
    if (!btn || btn.getAttribute('aria-disabled') === 'true') return failFlow(f, 'دکمه ارسال ریپلای فعال نشد.');
    btn.click();
    const closed = await waitFor(() => !document.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"]'), 12000, 300);
    if (!closed) return failFlow(f, 'ارسال ریپلای تأیید نشد.');
    replied[id] = Date.now();
    await setStore({ xec_replied: replied });
    await sleep(1500);
    const like = document.querySelector('article[data-testid="tweet"] [data-testid="like"]');
    if (like) { like.click(); await sleep(1200); }
    await finishFlow(f, { ok: true, type: 'ok' });
  }

  async function openReplyComposer(art, text) {
    const btn = art.querySelector('[data-testid="reply"]');
    if (!btn) return false;
    btn.click();
    const tb = await waitFor(() => document.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"]'), 10000, 200);
    if (!tb) return false;
    const ed = tb.querySelector('[role="textbox"], [contenteditable="true"]') || tb;
    const norm = s => (s || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 28; i++) { await sleep(250); if (typingFlag) return 'typing'; } // صبر ۷ ثانیه‌ای؛ اگر کاربر روی کادر فارسی کلیک کرد، متوقف می‌شود
    if (typingFlag) return 'typing';
    const plan = await quotePlan(text); // تیک‌های جا انداختن / کامنت خودت بنویس
    lastQuotePlan = plan;
    if (plan.mode === 'write') return 'write'; // کادر ریپلای باز و خالی می‌ماند تا خودت تایپ کنی
    if (norm(ed.innerText).length === 0) { // فقط یک بار و فقط اگر کادر خالی است
      ed.focus();
      await sleep(300);
      // فقط یک رویداد paste؛ (execCommand در ویرایشگر X گاهی متن را دوبار می‌گذارد)
      const dt = new DataTransfer();
      dt.setData('text/plain', plan.place);
      ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    await sleep(1000);
    return norm(ed.innerText).includes(norm(plan.place).slice(0, 10));
  }


  // =====================================================================
  //  بخش ۳: ثبت خودکار ریپلای‌های دستی
  //  وقتی خودت روی X برای یکی از کاربران لیست ارگانیک ریپلای می‌فرستی،
  //  همان کاربر برای امروز در لیست سفید می‌شود (بدون هیچ کار اضافه).
  // =====================================================================
  const pad2 = n => String(n).padStart(2, '0');
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

  // وقتی کادر ریپلای باز می‌شود، X آدرس را به /compose/post تغییر می‌دهد؛ صفحه‌ی واقعیِ زیرِ آن را نگه می‌داریم
  let lastRealPath = location.pathname;
  const realPathTimer = setInterval(() => {
    const p = location.pathname;
    if (!/^\/(compose|i\/)/.test(p)) lastRealPath = p;
  }, 200);
  const effectivePath = () => (/^\/(compose|i\/)/.test(location.pathname) ? lastRealPath : location.pathname);

  const REPLY_LABEL = /(Replying to|در پاسخ به|Respondiendo a|En réponse à|Antwort an)/i;

  // ---- نوار کوچک بالای صفحه: مراحل بررسی و خطاها را نشان می‌دهد (با تیک پنل قابل خاموش شدن) ----
  function xecBar(steps, level) {
    let host = document.getElementById('xec-bar');
    if (!host) {
      host = document.createElement('div');
      host.id = 'xec-bar';
      host.style.cssText = 'all:initial;position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;';
      host.attachShadow({ mode: 'open' });
      document.documentElement.appendChild(host);
    }
    const root = host.shadowRoot;
    root.innerHTML = `<style>
      *{box-sizing:border-box;font-family:Tahoma,"Segoe UI",Arial,sans-serif}
      .b{min-width:260px;max-width:440px;background:#15202b;color:#e7e9ea;border:1px solid #38444d;border-radius:10px;padding:7px 10px;direction:rtl;font-size:12px;line-height:1.8;box-shadow:0 4px 16px rgba(0,0,0,.55)}
      .b.err{border-color:#e0245e}.b.ok{border-color:#17bf63}
      .h{display:flex;justify-content:space-between;align-items:center;color:#8ecdf8;font-weight:bold;margin-bottom:2px}
      .x{cursor:pointer;color:#aab8c2;padding:0 4px}
      .ok{color:#7ee787}.er{color:#ff8a8a}.in{color:#aab8c2}.wa{color:#ffb86b}
    </style><div class="b ${level || ''}"><div class="h"><span>بررسی ثبت ریپلای (XEC v${XEC_VERSION})</span><span class="x">✕</span></div></div>`;
    const box = root.querySelector('.b');
    steps.slice(-2).forEach(([t, k]) => { // فقط دو خط آخر نشان داده می‌شود (لاگ کامل همچنان ذخیره می‌شود)
      const d = document.createElement('div');
      d.className = k === 'ok' ? 'ok' : k === 'err' ? 'er' : k === 'warn' ? 'wa' : 'in';
      d.textContent = t;
      box.appendChild(d);
    });
    root.querySelector('.x').onclick = () => host.remove();
    clearTimeout(host._t);
    host._t = setTimeout(() => host.remove(), level === 'err' ? 25000 : 12000);
  }
  // اگر تیک «نمایش اعلان وسط صفحه» در پنل خاموش باشد، نوار اصلاً نشان داده نمی‌شود
  async function barOut(S, level) {
    try {
      const st = (await getStore('xec_settings')).xec_settings || {};
      if (st.showBar === false) return;
    } catch (e) {}
    xecBar(S, level);
  }
  const onSettingsChanged = ch => {
    if (ch && ch.xec_settings && ch.xec_settings.newValue && ch.xec_settings.newValue.showBar === false) {
      const h = document.getElementById('xec-bar'); if (h) h.remove();
    }
  };
  try { chrome.storage.onChanged.addListener(onSettingsChanged); } catch (e) {}

  const normTxt = el => (((el && el.querySelector('[data-testid="tweetText"]')) || {}).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80);

  // شناسه و نویسنده‌ی تایمستمپ‌های تویت (بدون تویتِ نقل‌شده‌ی داخل آن)
  function timeLinks(art) {
    return Array.from(art.querySelectorAll('time')).filter(t => !t.closest('[data-testid="quoteTweet"]')).map(t => {
      const a = t.closest('a');
      const m = a && (a.getAttribute('href') || '').match(/^\/([^/]+)\/status\/(\d+)/);
      return m ? { user: m[1].toLowerCase(), id: m[2] } : null;
    }).filter(Boolean);
  }

  // اطلاعات تویتی که به آن ریپلای می‌شود (art = خودِ تویت؛ dlg = کادر ریپلای اگر از آنجا آمده)
  function infoFromArticle(art, dlg, S) {
    const handle = handleOf(art);
    if (!handle) { S.push(['✗ یوزرنیم صاحب تویت خوانده نشد', 'err']); return null; }
    const hL = handle.toLowerCase();
    const links = timeLinks(art);
    const mine = links.find(l => l.user === hL) || links[0];
    const tid = mine ? mine.id : '';
    // فقط وقتی در «فضای خودِ همان کاربر» هستم:
    //  الف) پروفایل خودش (x.com/Alice)، یا
    //  ب) صفحه‌ی خودِ تویتِ او (x.com/Alice/status/ID) و ریپلای به همان تویت اصلی
    const path = effectivePath();
    const parts = path.split('/').filter(Boolean);
    const urlId = (path.match(/\/status\/(\d+)/) || [])[1] || '';
    const pageOwner = (parts[0] || '').toLowerCase();
    const sameOwner = !!parts.length && pageOwner === hL;
    const ownProfile = sameOwner && !urlId &&
      (parts.length === 1 || ['with_replies', 'media', 'highlights', 'articles'].includes(parts[1]));
    let ownTweetPage = sameOwner && !!urlId && links.some(l => l.id === urlId);
    if (sameOwner && urlId && !ownTweetPage && !links.length) {
      // کادر ریپلای ممکن است زمان نداشته باشد: متن را با تویت اصلیِ همین صفحه مقایسه کن
      const focal = Array.from(document.querySelectorAll('article[data-testid="tweet"]'))
        .find(a => a !== art && !(dlg && dlg.contains(a)) && a.querySelector(`a[href*="/status/${urlId}"]`));
      const t1 = normTxt(art), t2 = normTxt(focal);
      if (t1 && t2 && t1 === t2) ownTweetPage = true;
    }
    // اگر این تویت خودش پاسخ به تویت دیگری باشد (بالای آن تویتِ والد دیده می‌شود)، تویتِ مستقلِ کاربر نیست:
    // مثلاً کامنتی که او زیر پست من گذاشته. (ادامه‌ی رشته‌تویت‌های خودِ او مشکلی ندارد)
    let replyParent = '';
    if (ownTweetPage) {
      const focalEl = !dlg ? art : Array.from(document.querySelectorAll('article[data-testid="tweet"]'))
        .find(a => !a.closest('[role="dialog"]') && a.querySelector(`a[href*="/status/${urlId}"]`));
      if (focalEl) {
        const arts = Array.from(document.querySelectorAll('article[data-testid="tweet"]')).filter(a => !a.closest('[role="dialog"]'));
        const i = arts.indexOf(focalEl);
        if (i > 0) {
          const p = arts.slice(0, i).map(a => (handleOf(a) || '').toLowerCase()).filter(Boolean).find(h => h !== hL);
          if (p) replyParent = p;
        }
      }
      if (replyParent) ownTweetPage = false;
    }
    let whereWhy = '';
    if (!(ownProfile || ownTweetPage)) {
      whereWhy = replyParent
        ? `این تویت خودش پاسخ/کامنت به تویتِ @${replyParent} است، نه تویتِ مستقلِ کاربر`
        : !sameOwner
        ? `صاحب صفحه (@${parts[0] || '?'}) با صاحب تویت (@${handle}) یکی نیست (آدرس: ${path})`
        : `این تویتِ اصلیِ همین صفحه نیست (جواب به تویت دیگری است) [تویت=${tid || '؟'} | صفحه=${urlId}]`;
    }
    return { handle, tid, text: (art.innerText || '').slice(0, 600), whereOk: !whereWhy, whereWhy, pageOwner, urlId };
  }

  // مسیر دکمه ارسال (Reply / Post)
  function replyTarget(btn, S) {
    const dlg = btn.closest('[role="dialog"]');
    let art = null;
    if (dlg) {
      art = dlg.querySelector('article[data-testid="tweet"]'); // در کادر ریپلای، تویت اصلی بالای متن است
      if (!art) { S.push(['✗ تویتِ هدف در کادر ارسال پیدا نشد (پست جدید است؟)', 'err']); return null; }
    } else {
      const m = effectivePath().match(/\/status\/(\d+)/);
      if (!m) { S.push(['✗ این یک کادر ریپلای نیست (خارج از صفحه تویت)', 'err']); return null; }
      const arts = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
      art = arts.find(a => a.querySelector(`a[href$="/status/${m[1]}"]`)) || arts[0] || null;
      if (!art) { S.push(['✗ تویت اصلی صفحه پیدا نشد', 'err']); return null; }
    }
    return infoFromArticle(art, dlg, S);
  }

  async function recordManual(info, S) {
    const k = info.handle.toLowerCase();
    const st = await getStore(['xec_org_meta', 'xec_manual', 'xec_org_cids', 'xec_s_meta']);
    const om = st.xec_org_meta || { users: {} };
    const meL = (om.me || '').toLowerCase();
    // پوشه S: ریپلای دستی روی پروفایل یا تویتِ خودِ او همین‌جا شمرده می‌شود
    const inS = !!(st.xec_s_meta && st.xec_s_meta.users && st.xec_s_meta.users[k]) && info.whereOk && !REPLY_LABEL.test(info.text);
    if (inS) { await pushRaw({ folder: 's', user: k, type: 'ok' }); S.push([`✓ پوشه S: ریپلای @${info.handle} شمرده شد`, 'ok']); }
    if (inS && !(om.users && om.users[k])) return true;
    if (!meL) S.push(['⚠ یوزرنیم خودت در پوشه ارگانیک وارد نشده', 'warn']);
    if (k === meL) { S.push(['✗ این تویت خودِ توست', 'err']); return false; }
    if (!om.users || !om.users[k]) { S.push([`✗ @${info.handle} در لیست ارگانیک نیست`, 'err']); return false; }
    S.push([`✓ @${info.handle} در لیست ارگانیک است`, 'ok']);
    if (!info.whereOk) { S.push(['✗ ' + info.whereWhy, 'err']); return false; }
    S.push(['✓ محل درست است (پروفایل یا تویتِ خودِ او)', 'ok']);
    if (REPLY_LABEL.test(info.text)) { S.push(['✗ این تویت خودش ریپلای است', 'err']); return false; }
    if (info.tid && st.xec_org_cids && st.xec_org_cids[k] && st.xec_org_cids[k][info.tid]) { S.push(['✗ این تویت، کامنتِ او زیر پست‌های من است', 'err']); return false; }
    const man = st.xec_manual || {};
    const t = todayStr();
    man[k] = man[k] || [];
    if (!man[k].includes(t)) man[k].push(t);
    await setStore({ xec_manual: man });
    S.push([`✓ ثبت شد: @${info.handle} برای امروز سفید می‌شود`, 'ok']);
    return true;
  }

  const handled = {}; // کاربری که همین الان از مسیر دکمه ریپلای بررسی شد؛ مسیر ارسال دوباره‌کاری نکند
  let manualBusy = false;


  // کادر کمکی: با کلیک روی ریپلای هر تویت/کامنت، خلاصه (تویت) یا ترجمه (کامنت) فارسی و جای نوشتن ریپلای فارسی
  async function assistReply(btn, artOverride) {
    if (window.__xecFlowBusy) return;
    const st = await getStore(['xec_settings', 'xec_gemini']);
    if ((st.xec_settings || {}).assist === false) return;
    if (!(st.xec_gemini || {}).key) return;
    const art = artOverride || btn.closest('article[data-testid="tweet"]');
    if (!art) return;
    const text = ((art.querySelector('[data-testid="tweetText"]') || {}).innerText || '').trim().slice(0, 1500);
    if (!text) return;
    const links = timeLinks(art);
    const tid = links.length ? links[0].id : '';
    const urlId = (effectivePath().match(/\/status\/(\d+)/) || [])[1] || '';
    const focal = !!urlId && links.some(l => l.id === urlId);
    const isComment = REPLY_LABEL.test((art.innerText || '').slice(0, 600)) || (!!urlId && !focal);
    const onlyTranslate = isComment || isShortPost(art, text); // کامنت یا پست کمتر از ۳ خط: فقط ترجمه؛ تویت ۳ خط و بیشتر: خلاصه
    const title = isComment ? 'ترجمه کامنت' : (onlyTranslate ? 'ترجمه تویت' : 'خلاصه تویت');
    showBox({ title, fa: 'در حال دریافت از Gemini...', compose: { tid }, autofocus: true });
    const res = await askTask(onlyTranslate ? 'translate' : 'summary', text);
    if (res.error || !res.fa) { showBox({ title, fa: 'خطا: ' + (res.error || 'پاسخ خالی بود'), warn: true, compose: { tid }, autofocus: true }); return; }
    showBox(onlyTranslate ? { title, fa: res.fa, compose: { tid }, autofocus: true } : { title, summary: res.fa, compose: { tid }, autofocus: true });
  }

  // مسیر ۱: کلیک روی دکمه ریپلای (حباب) زیر تویت = ریپلای حساب می‌شود (نیازی به بسته شدن کادر نیست)
  async function onReplyIcon(btn) {
    if (window.__xecFlowBusy || manualBusy) return;
    const art = btn.closest('article[data-testid="tweet"]');
    if (!art) return;
    manualBusy = true;
    const S = [['✓ دکمه ریپلای تویت زده شد', 'ok']];
    try {
      const info = infoFromArticle(art, null, S);
      if (!info) { await barOut(S, 'err'); await log('manual: ' + S.map(x => x[0]).join(' | ')); return; }
      S.push([`✓ هدف ریپلای: @${info.handle}`, 'ok']);
      handled[info.handle.toLowerCase()] = Date.now();
      const ok = await recordManual(info, S);
      await barOut(S, ok ? 'ok' : 'err');
      await log('manual: ' + S.map(x => x[0]).join(' | '));
    } catch (e) {
      S.push(['✗ خطا: ' + ((e && e.message) || e), 'err']);
      await barOut(S, 'err');
    } finally { manualBusy = false; }
  }

  // مسیر ۲: کلیک روی دکمه ارسال (Reply/Post) یا Ctrl+Enter؛ بدون انتظار برای بسته شدن کادر
  async function onSubmitIntent(btn) {
    if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
    if (window.__xecFlowBusy || manualBusy) return;
    manualBusy = true;
    const S = [['✓ کلید ارسال شناسایی شد', 'ok']];
    try {
      const info = replyTarget(btn, S);
      if (!info) { await barOut(S, 'err'); await log('manual: ' + S.map(x => x[0]).join(' | ')); return; }
      // برای پوشه لینک‌ها: ارسال ریپلای به این تویت = «ریپلای گذاشته شد»
      if (info.tid || info.urlId) await pushRaw({ type: 'replied', tid: info.tid || info.urlId });
      const k = info.handle.toLowerCase();
      if (handled[k] && Date.now() - handled[k] < 5 * 60 * 1000) return; // قبلاً از دکمه ریپلای بررسی شده
      S.push([`✓ هدف ریپلای: @${info.handle}`, 'ok']);
      const ok = await recordManual(info, S);
      await barOut(S, ok ? 'ok' : 'err');
      await log('manual: ' + S.map(x => x[0]).join(' | '));
    } catch (e) {
      S.push(['✗ خطا: ' + ((e && e.message) || e), 'err']);
      await barOut(S, 'err');
    } finally { manualBusy = false; }
  }

  const SUBMIT_SEL = '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]';
  const SUBMIT_TEXT = /^(Reply|Post|پاسخ|ارسال|Responder|Répondre|Antworten)$/i;
  const onClickCap = e => {
    const t = e.target;
    if (!t || !t.closest) return;
    const rb = t.closest('[data-testid="reply"]'); // دکمه حباب ریپلای زیر تویت
    if (rb) { if (countOn()) onReplyIcon(rb); if (!SPACE_TRIGGER) assistReply(rb); return; } // کادر ترجمه با کلیک بالن (مگر تیک Space روشن باشد)؛ ثبت و شمارش ریپلای فقط خارج از حالت فقط مترجم
    let b = t.closest(SUBMIT_SEL);
    if (!b) { // پشتیبان: دکمه‌ای با متن Reply/Post داخل کادر ارسال
      const r = t.closest('[role="button"], button');
      if (r && SUBMIT_TEXT.test((r.innerText || '').trim()) && (r.closest('[role="dialog"]') || r.closest('[data-testid="toolBar"]') || document.querySelector('[data-testid="tweetTextarea_0"]'))) b = r;
    }
    if (b) { if (countOn()) onSubmitIntent(b); scheduleBoxClose(); }
  };
  // تیک Space: فقط وقتی داخل صفحه‌ی یک تویت هستی (و در هیچ کادر نوشتنی یا دکمه‌ای نیستی) و Space می‌زنی، کادر ترجمه/خلاصه باز می‌شود.
  // اگر متنی داخل یک کامنت انتخاب کرده باشی همان کامنت، وگرنه خودِ تویتِ باز شده ترجمه/خلاصه می‌شود.
  function spaceTargetArticle(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return null;
    const t = e.target;
    if (t && t.closest && (t.id === 'xec-flow-box' || t.closest('#xec-flow-box'))) return null; // داخل خود کادر هستی
    if (t && (t.isContentEditable || (t.closest && t.closest('input, textarea, select, button, a, [role="button"], [role="link"], [role="textbox"], [role="tab"], [role="menuitem"], [contenteditable="true"]')))) return null;
    if (document.querySelector('[role="dialog"]') || document.getElementById('xec-flow-box')) return null;
    return pickAssistArticle();
  }
  // تویتی که ترجمه/خلاصه می‌شود: متن انتخاب‌شده‌ی داخل یک کامنت، وگرنه خودِ تویتِ باز شده (فقط داخل صفحه‌ی یک تویت)
  function pickAssistArticle() {
    const urlId = (effectivePath().match(/\/status\/(\d+)/) || [])[1];
    if (!urlId) return null;
    try {
      const sel = window.getSelection && window.getSelection();
      const n = sel && !sel.isCollapsed && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      const sa = n && n.closest && n.closest('article[data-testid="tweet"]');
      if (sa) return sa;
    } catch (err) {}
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) if (timeLinks(a).some(l => l.id === urlId)) return a;
    return null;
  }
  const onKeyCap = e => {
    if (SPACE_TRIGGER && !window.__xecOnDemand && (e.key === ' ' || e.code === 'Space')) {
      const art = spaceTargetArticle(e);
      if (art) { e.preventDefault(); e.stopPropagation(); assistReply(null, art); return; }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !(e.target && e.target.closest && e.target.closest('#xec-flow-box'))) scheduleBoxClose();
    if (!countOn()) return;
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    const b = document.querySelector('[role="dialog"] [data-testid="tweetButton"]') || document.querySelector('[data-testid="tweetButtonInline"]');
    if (b) onSubmitIntent(b);
  };
  document.addEventListener('click', onClickCap, true);
  document.addEventListener('keydown', onKeyCap, true);

  const _oldCleanup = window.__xecCleanup;
  window.__xecCleanup = () => {
    try { _oldCleanup(); } catch (e) {}
    document.removeEventListener('click', onClickCap, true);
    document.removeEventListener('keydown', onKeyCap, true);
    clearInterval(realPathTimer);
    try { chrome.storage.onChanged.removeListener(onSettingsChanged); } catch (e) {}
  };

  runFlow();
})();
