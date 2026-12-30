// پنجره‌ی بالن متن (حالت بیرون از صفحه): متنی را که باید داخل کادر ریپلای بنویسی نشان می‌دهد. به صفحه‌ی X هیچ دسترسی ندارد؛
// برای پیگیری، روی کلمه‌هایی که نوشتی کلیک کن تا خط بخورند.
(() => {
  const $ = id => document.getElementById(id);
  let tip = null, fd = 0, kbMode = false, onKey = null;
  const note = document.querySelector('.note'), noteClick = note.textContent;
  let btEn = '';
  function backFa() {
    const full = tip && tip.tail ? (tip.mode === 'omit' && tip.head ? tip.head.trim() + ' ' : '') + tip.tail : '';
    if (full === btEn) return;
    btEn = full;
    $('bt').textContent = full ? 'معنی: ...' : '';
    if (!full) return;
    chrome.runtime.sendMessage({ type: 'xec_backfa', en: full }, x => {
      void chrome.runtime.lastError;
      if (btEn !== full) return;
      $('bt').style.display = x && x.off ? 'none' : '';
      if (x && x.off) return;
      $('bt').textContent = x && x.fa ? 'معنی: ' + x.fa : 'معنی دریافت نشد' + (x && x.error ? ': ' + x.error : '');
    });
  }
  const setKb = v => { kbMode = v; $('kb').checked = v; note.textContent = v ? 'در صفحه‌ی X تایپ کن؛ حرف‌ها یکی‌یکی خاموش می‌شوند.' : noteClick; render(); };
  chrome.runtime.onMessage.addListener(m => { if (m && m.type === 'xec_key' && onKey) onKey(m); });
  window.addEventListener('keydown', e => { if (onKey) onKey({ key: e.key, code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey }); });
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
      const sp = document.createElement('span'); sp.className = 'w'; Array.from(w).forEach(ch => { const c = document.createElement('span'); c.className = 'c'; c.textContent = ch; sp.append(c); }); line.append(sp); len++;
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
    spans.forEach((sp, i) => { sp.onclick = () => { if (!kbMode) mark(upto === i + 1 ? i : i + 1); }; });
    onKey = null;
    if (!kbMode) { mark(0); return; }
    // ---- حالت کیبورد: حرف‌به‌حرف ----
    const simple = c => c.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').toLowerCase();
    const chars = Array.from(body.querySelectorAll('.c')), ends = [];
    let exp = '';
    words.forEach(w => {
      if (exp && !exp.endsWith(' ')) exp += ' ';
      Array.from(w).forEach(ch => { exp += simple(ch); ends.push(exp.length); });
    });
    exp = exp.trimEnd();
    let pos = 0, extra = 0, selAll = false;
    const paint = () => {
      let done = 0; while (done < ends.length && ends[done] <= pos) done++;
      chars.forEach((c, i) => { c.classList.toggle('done', i < done); c.classList.toggle('next', i === done && !extra); c.classList.toggle('bad', i === done && extra > 0); });
      const fin = exp.length > 0 && pos >= exp.length && !extra;
      lbl.textContent = fin ? '✓ تمام شد؛ حالا ارسال کن' : title; lbl.classList.toggle('fin', fin);
      if (chars[done]) chars[done].scrollIntoView({ block: 'nearest' });
    };
    const CODE = { Space: [' ', ' '], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'], Semicolon: [';', ':'], Quote: ["'", '"'], Minus: ['-', '_'], Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'], Backquote: ['`', '~'] };
    const keyChar = e => {
      if (/^[\x20-\x7E]$/.test(e.key)) return e.key.toLowerCase();
      if (e.key.length !== 1) return '';
      if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
      if (/^Digit\d$/.test(e.code)) return e.shift ? ')!@#$%^&*('[+e.code.slice(5)] : e.code.slice(5);
      return CODE[e.code] ? CODE[e.code][e.shift ? 1 : 0] : '';
    };
    onKey = e => {
      if (e.ctrl && e.code === 'KeyA') { selAll = true; return; }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (selAll) { pos = 0; extra = 0; }
        else if (e.key === 'Delete') return;
        else if (e.ctrl) { extra = 0; while (pos > 0 && exp[pos - 1] === ' ') pos--; while (pos > 0 && exp[pos - 1] !== ' ') pos--; }
        else if (extra) extra--; else if (pos) pos--;
      } else {
        if (e.ctrl || e.alt) return;
        const ch = e.key === 'Enter' ? ' ' : keyChar(e);
        if (!ch) { if (/^(Arrow|Home|End)/.test(e.key)) selAll = false; return; }
        if (selAll) { pos = 0; extra = 0; }
        if (!extra && ch === ' ' && (pos === 0 || exp[pos - 1] === ' ')) return;
        if (!extra && exp[pos] === ch) pos++; else extra++;
      }
      selAll = false;
      paint();
    };
    paint();
  }
  const setFd = v => { fd = Math.min(24, Math.max(-10, v)); body.style.setProperty('--fd', fd + 'px'); };
  const saveFd = () => chrome.storage.local.get('xec_settings', r => { const s = r.xec_settings || {}; s.tipFont = fd; chrome.storage.local.set({ xec_settings: s }); });
  $('fm').onclick = () => { setFd(fd - 2); saveFd(); };
  $('fp').onclick = () => { setFd(fd + 2); saveFd(); };
  $('rs').onclick = () => render();
  $('kb').onchange = () => { const v = $('kb').checked; chrome.storage.local.get('xec_settings', r => chrome.storage.local.set({ xec_settings: Object.assign({}, r.xec_settings, { kbMode: v }) })); $('kb').blur(); setKb(v); };
  $('cp').onclick = () => { if (tip && tip.tail) navigator.clipboard.writeText(tip.tail).then(() => { $('cp').textContent = '✓'; setTimeout(() => { $('cp').textContent = 'کپی'; }, 1200); }); };
  chrome.storage.local.get(['xec_tip', 'xec_settings'], r => {
    const s = r.xec_settings || {};
    setFd(typeof s.tipFont === 'number' ? s.tipFont : 0);
    tip = r.xec_tip || null; setKb(!!s.kbMode); backFa();
  });
  chrome.storage.onChanged.addListener(ch => { // تغییر تیک «معنی ترجمه» همان لحظه اعمال شود
    const c = ch.xec_settings;
    if (c && ((c.oldValue || {}).btOn !== false) !== ((c.newValue || {}).btOn !== false)) { btEn = ''; backFa(); }
  });
  chrome.storage.onChanged.addListener(ch => { if (ch.xec_settings) { const v = !!(ch.xec_settings.newValue || {}).kbMode; if (v !== kbMode) setKb(v); } if (ch.xec_tip) { tip = ch.xec_tip.newValue || null; render(); backFa(); } });
  xecRememberBounds('P');
})();
