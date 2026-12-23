// ابزار مشترک باز کردن پنجره‌های جدا (ترجمه و بالن متن) برای «حالت بیرون از صفحه»؛ جا و اندازه‌ی هر پنجره یادش می‌ماند (مثلاً روی مانیتور دوم)
async function xecOpenWin(name, url, defaults) {
  const st = await chrome.storage.local.get(['xec_wins', 'xec_settings']);
  const wins = st.xec_wins || {};
  const saved = (st.xec_settings || {})['win_' + name];
  const id = wins[name];
  if (id != null) {
    try { const w = await chrome.windows.get(id); if (w) { await chrome.windows.update(id, { focused: true }); return id; } } catch (e) {}
  }
  const b = Object.assign({}, defaults, saved || {});
  const w = await chrome.windows.create({ url, type: 'popup', width: Math.max(260, b.width | 0), height: Math.max(120, b.height | 0), left: b.left | 0, top: b.top | 0, focused: true });
  wins[name] = w.id;
  await chrome.storage.local.set({ xec_wins: wins });
  return id == null ? w.id : w.id;
}
// داخل خودِ پنجره صدا زده می‌شود تا هر وقت جابه‌جا یا بزرگ و کوچک شد، جایش ذخیره شود
function xecRememberBounds(name) {
  let last = '';
  setInterval(() => {
    const b = { left: window.screenX, top: window.screenY, width: window.outerWidth, height: window.outerHeight };
    const j = JSON.stringify(b);
    if (j === last || b.width < 100) return;
    last = j;
    chrome.storage.local.get('xec_settings', r => { const s = r.xec_settings || {}; s['win_' + name] = b; chrome.storage.local.set({ xec_settings: s }); });
  }, 1500);
}
