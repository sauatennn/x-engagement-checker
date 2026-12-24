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
  setInterval(() => collect().catch(() => {}), 4000);
})();
