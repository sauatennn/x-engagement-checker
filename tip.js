// پنجره‌ی بالن متن (حالت بیرون از صفحه): متنی را که باید داخل کادر ریپلای بنویسی نشان می‌دهد. به صفحه‌ی X هیچ دسترسی ندارد؛
// برای پیگیری، روی کلمه‌هایی که نوشتی کلیک کن تا خط بخورند.
(() => {
  const $ = id => document.getElementById(id);
  let tip = null, fd = 0;
  const body = $('body'), lbl = $('lbl');
  function render() {
    body.textContent = '';
    if (!tip || !tip.tail) { lbl.textContent = 'منتظر متن...'; return; }
    lbl.textContent = tip.mode === 'write' ? 'این را در کادر ریپلای بنویس:' : tip.mode === 'full' ? 'متن انگلیسی ریپلای:' : 'ادامه‌ی کامنت را بنویس:';
    lbl.classList.remove('fin');
    if (tip.mode === 'omit' && tip.head) { const c = document.createElement('span'); c.className = 'ctx'; c.textContent = '… ' + tip.head.trim().split(/\s+/).slice(-6).join(' '); body.append(c); }
    const words = String(tip.tail).trim().split(/\s+/).filter(Boolean);
    words.forEach((w, i) => {
      const sp = document.createElement('span'); sp.className = 'w'; sp.textContent = w;
      sp.onclick = () => { sp.classList.toggle('done'); const all = [...body.querySelectorAll('.w')]; const fin = all.length && all.every(x => x.classList.contains('done')); lbl.textContent = fin ? '✓ تمام شد؛ حالا ارسال کن' : lbl.textContent; lbl.classList.toggle('fin', !!fin); if (!fin) lbl.textContent = tip.mode === 'write' ? 'این را در کادر ریپلای بنویس:' : tip.mode === 'full' ? 'متن انگلیسی ریپلای:' : 'ادامه‌ی کامنت را بنویس:'; };
      body.append(sp); if (i < words.length - 1) body.append(document.createTextNode(' '));
    });
  }
  const setFd = v => { fd = Math.min(24, Math.max(-10, v)); body.style.setProperty('--fd', fd + 'px'); };
  const saveFd = () => chrome.storage.local.get('xec_settings', r => { const s = r.xec_settings || {}; s.tipFont = fd; chrome.storage.local.set({ xec_settings: s }); });
  $('fm').onclick = () => { setFd(fd - 2); saveFd(); };
  $('fp').onclick = () => { setFd(fd + 2); saveFd(); };
  $('rs').onclick = () => render();
  $('cp').onclick = () => { if (tip && tip.tail) navigator.clipboard.writeText(tip.tail).then(() => { $('cp').textContent = '✓'; setTimeout(() => { $('cp').textContent = 'کپی'; }, 1200); }); };
  chrome.storage.local.get(['xec_tip', 'xec_settings'], r => {
    const s = r.xec_settings || {};
    setFd(typeof s.tipFont === 'number' ? s.tipFont : 0);
    tip = r.xec_tip || null; render();
  });
  chrome.storage.onChanged.addListener(ch => { if (ch.xec_tip) { tip = ch.xec_tip.newValue || null; render(); } });
  xecRememberBounds('P');
})();
