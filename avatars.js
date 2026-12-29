// اواتار هر حسابی که در صفحه‌ی X دیده شود (چه در لیست باشد چه نباشد) نگه داشته می‌شود
(() => {
  const MAX = 8000, seen = new Map();
  const collect = async () => {
    if (document.hidden || !chrome.runtime?.id) return;
    const found = {};
    for (const el of document.querySelectorAll('[data-testid^="UserAvatar-Container-"]')) {
      const k = el.getAttribute('data-testid').slice('UserAvatar-Container-'.length).toLowerCase();
      const im = el.querySelector('img[src*="profile_images"]');
      if (!k || k === 'unknown' || !im) continue;
      const url = im.src.replace(/_(normal|bigger|200x200|400x400|x96)\./, '_bigger.');
      if (seen.get(k) !== url) found[k] = url;
    }
    if (!Object.keys(found).length) return;
    const st = await chrome.storage.local.get(['xec_avatars', 'xec_org_meta', 'xec_s_meta']);
    const av = st.xec_avatars || {};
    let changed = false;
    for (const k in found) { seen.set(k, found[k]); if (av[k] !== found[k]) { av[k] = found[k]; changed = true; } }
    if (!changed) return;
    // برای پر نشدن حافظه: قدیمی‌ترین حساب‌هایی که در هیچ لیستی نیستند پاک می‌شوند
    let over = Object.keys(av).length - MAX;
    const mine = Object.assign({}, st.xec_org_meta?.users, st.xec_s_meta?.users);
    for (const k in av) { if (over <= 0) break; if (!mine[k]) { delete av[k]; over--; } }
    await chrome.storage.local.set({ xec_avatars: av });
  };
  // فالو بودن: نشان «Follows you» در لیست‌ها و سربرگ پروفایل (بدون کلیک یا درخواست اضافه)
  let prev = '';
  const follows = async () => {
    if (document.hidden || !chrome.runtime?.id) return;
    const st = await chrome.storage.local.get(['xec_fol', 'xec_org_meta']);
    const map = st.xec_fol || {}, me = (st.xec_org_meta?.me || '').toLowerCase();
    const path = location.pathname.toLowerCase().split('/').filter(Boolean);
    let changed = false;
    const set = (k, v) => { if (k && k !== me && (!map[k] || map[k].f !== v)) { map[k] = { f: v, at: Date.now() }; changed = true; } };
    for (const cell of document.querySelectorAll('[data-testid="UserCell"]')) {
      const c = cell.querySelector('[data-testid^="UserAvatar-Container-"]');
      if (!c) continue;
      const k = c.getAttribute('data-testid').slice('UserAvatar-Container-'.length).toLowerCase();
      if (cell.querySelector('[data-testid="userFollowIndicator"]')) set(k, true);
      else if (me && path[0] === me && path[1] === 'following') set(k, false);
    }
    // سربرگ پروفایل: فقط وقتی دو بار پشت سر هم یک نتیجه بدهد ثبت می‌شود (تا صفحه کامل بارگذاری شده باشد)
    const col = document.querySelector('[data-testid="primaryColumn"]'), un = col && col.querySelector('[data-testid="UserName"]');
    let now = '';
    if (un && path.length && un.textContent.toLowerCase().includes('@' + path[0]) && col.querySelector('[data-testid$="-follow"], [data-testid$="-unfollow"]')) {
      const v = !!un.querySelector('[data-testid="userFollowIndicator"]') || /Follows you|شما را دنبال می‌کند/i.test(un.innerText || '');
      now = path[0] + ':' + v;
      if (now === prev) set(path[0], v);
    }
    prev = now;
    if (changed) await chrome.storage.local.set({ xec_fol: map });
  };
  // ریپلای به من («Replying to @من») از کاربران پوشه S، حتی بدون اسکن
  const replies = async () => {
    if (document.hidden || !chrome.runtime?.id) return;
    const st = await chrome.storage.local.get(['xec_org_meta', 'xec_s_meta', 'xec_org_in']);
    const me = (st.xec_org_meta?.me || st.xec_s_meta?.me || '').toLowerCase();
    if (!/^\w+$/.test(me)) return;
    const re = new RegExp('(Replying to|در پاسخ به)[\\s\\S]{0,80}?@' + me + '(?!\\w)', 'i');
    const inb = st.xec_org_in || {};
    let changed = false;
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) {
      const c = a.querySelector('[data-testid^="UserAvatar-Container-"]');
      const k = c && c.getAttribute('data-testid').slice('UserAvatar-Container-'.length).toLowerCase();
      if (!k || k === me || !st.xec_s_meta?.users?.[k] || st.xec_org_meta?.users?.[k]) continue;
      const body = a.querySelector('[data-testid="tweetText"]');
      let head = a.innerText || '';
      if (body && body.innerText) head = head.split(body.innerText)[0]; // متن خود تویت حساب نمی‌شود
      if (!re.test(head)) continue;
      const time = a.querySelector('a[href*="/status/"] time');
      const id = time && (time.closest('a').getAttribute('href').match(/status\/(\d+)/) || [])[1];
      if (!id || inb[k]?.['r' + id]) continue;
      (inb[k] = inb[k] || {})['r' + id] = Date.parse(time.getAttribute('datetime')) || Date.now();
      changed = true;
    }
    if (changed) await chrome.storage.local.set({ xec_org_in: inb });
  };
  setInterval(() => { collect().catch(() => {}); follows().catch(() => {}); replies().catch(() => {}); }, 3000);
})();
