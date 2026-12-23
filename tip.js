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
    const title = lbl.textContent;
    // هر خط چند کلمه؛ با کلیک روی یک کلمه، از اول تا همان کلمه خط می‌خورد و کلمه‌ی بعدی مشخص می‌شود
    let line = null, len = 0;
    const spans = words.map(w => {
      if (!line || len >= 5 || /[.!?]$/.test(line.lastChild.textContent)) { line = document.createElement('div'); line.className = 'ln'; body.append(line); len = 0; }
      else line.append(document.createTextNode(' '));
      const sp = document.createElement('span'); sp.className = 'w'; sp.textContent = w; line.append(sp); len++;
      return sp;
    });
    let upto = 0;
    const mark = n => {
      upto = n;
      spans.forEach((x, j) => { x.classList.toggle('done', j < n); x.classList.toggle('next', j === n); });
      const fin = n === spans.length;
      lbl.textContent = fin ? '✓ تمام شد؛ حالا ارسال کن' : title; lbl.classList.toggle('fin', fin);
      if (!fin) spans[n].scrollIntoView({ block: 'nearest' });
    };
    spans.forEach((sp, i) => { sp.onclick = () => mark(upto === i + 1 ? i : i + 1); });
    mark(0);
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
