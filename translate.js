// پنجره‌ی جدای ترجمه و خلاصه (حالت بیرون از صفحه): هیچ اسکریپتی روی x.com اجرا نمی‌شود. متن تویت با راست‌کلیک (یا چسباندن) می‌آید
// و متن ریپلای ساخته‌شده در کلیپ‌بورد کپی می‌شود تا خودت در کادر ریپلای X بچسبانی. ۱۰ جای ذخیره و تنظیمات با حالت روی‌صفحه مشترک است.
(() => {
  const $ = id => document.getElementById(id);
  const OMIT_DEFAULT = 3, SHORT_LINES = 3, CHARS_PER_LINE = 55;
  const slots = Array(10).fill(null), cells = [];
  let faOn = true, lastTr = null, fd = 0, lastTextTs = 0;

  // ---------- ابزارها ----------
  const getSettings = () => new Promise(r => chrome.storage.local.get('xec_settings', x => r(x.xec_settings || {})));
  const saveSetting = patch => getSettings().then(s => new Promise(r => chrome.storage.local.set({ xec_settings: Object.assign({}, s, patch) }, r)));
  const msg = (t, color) => { const el = $('st'); el.style.color = color || '#ffb86b'; el.textContent = t; };
  const postCharCount = t => Array.from(String(t || '').replace(/\s{3,}/g, '  ').trim()).length;
  const isShort = t => Math.max(1, Math.ceil(postCharCount(t) / CHARS_PER_LINE)) < SHORT_LINES;
  function richText(el, text) {
    el.textContent = '';
    const s = String(text || ''), re = /([0-9۰-۹][0-9۰-۹.,٫٬%$]*|[$#@][A-Za-z0-9_]{2,}|\b[A-Z][A-Za-z0-9]{2,}\b)/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) el.append(document.createTextNode(s.slice(last, m.index)));
      const b = document.createElement('b'); b.textContent = m[0]; el.append(b); last = m.index + m[0].length;
    }
    if (last < s.length) el.append(document.createTextNode(s.slice(last)));
  }
  function splitLastWords(en, n) {
    const words = String(en || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= n) return null;
    return { head: words.slice(0, -n).join(' '), tail: words.slice(-n).join(' ') };
  }
  function pickRandomOmit(words) {
    const hi = Math.min(6, Math.floor(words / 2));
    if (hi < 1) return 0;
    const lo = Math.min(3, hi);
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; }
  }
  async function askTask(kind, text, context) {
    const g = await new Promise(r => chrome.storage.local.get('xec_gemini', x => r(x.xec_gemini || {})));
    if (!g.key) return { error: 'کلید Gemini وارد نشده است (کشوی Gemini در پنل کناری).' };
    return new Promise(r => chrome.runtime.sendMessage({ type: 'gemini_task', key: g.key, model: g.model, kind, text, context, rules: g.rules }, x => { void chrome.runtime.lastError; r(x || { error: 'پاسخی از Gemini دریافت نشد.' }); }));
  }

  // ---------- کیبورد فارسیِ همیشه فعال (بر اساس جای کلید) ----------
  const FA_KEYS = { KeyQ: 'ض', KeyW: 'ص', KeyE: 'ث', KeyR: 'ق', KeyT: 'ف', KeyY: 'غ', KeyU: 'ع', KeyI: 'ه', KeyO: 'خ', KeyP: 'ح', BracketLeft: 'ج', BracketRight: 'چ',
    KeyA: 'ش', KeyS: 'س', KeyD: 'ی', KeyF: 'ب', KeyG: 'ل', KeyH: 'ا', KeyJ: 'ت', KeyK: 'ن', KeyL: 'م', Semicolon: 'ک', Quote: 'گ',
    KeyZ: 'ظ', KeyX: 'ط', KeyC: 'ز', KeyV: 'ر', KeyB: 'ذ', KeyN: 'د', KeyM: 'پ', Backslash: 'پ', Comma: 'و',
    Digit1: '۱', Digit2: '۲', Digit3: '۳', Digit4: '۴', Digit5: '۵', Digit6: '۶', Digit7: '۷', Digit8: '۸', Digit9: '۹', Digit0: '۰' };
  const FA_SHIFT = { KeyC: 'ژ', KeyM: 'ئ', KeyH: 'آ', Slash: '؟', Space: '\u200c' };
  function faChar(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return '';
    if (/[\u0600-\u06FF]/.test(e.key || '')) return '';
    return (e.shiftKey ? FA_SHIFT[e.code] : FA_KEYS[e.code]) || '';
  }
  const fa = $('fa');
  function setLang(on) { faOn = on; $('lang').textContent = on ? 'FA' : 'EN'; fa.style.direction = on ? 'rtl' : 'ltr'; fa.style.textAlign = on ? 'right' : 'left'; }
  $('lang').onclick = () => { setLang(!faOn); fa.focus(); };
  setLang(true);
  fa.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { e.preventDefault(); setLang(!faOn); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('go').click(); return; }
    if (!faOn) return;
    const ch = faChar(e);
    if (!ch) return;
    e.preventDefault();
    let ok = false;
    try { ok = !!document.execCommand('insertText', false, ch); } catch (err) {}
    if (!ok) { const s = fa.selectionStart, en = fa.selectionEnd; fa.value = fa.value.slice(0, s) + ch + fa.value.slice(en); fa.selectionStart = fa.selectionEnd = s + ch.length; fa.dispatchEvent(new Event('input', { bubbles: true })); }
  });

  // ---------- تایپ صوتی ----------
  let rec = null, listening = false;
  $('mic').onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { msg('این مرورگر تایپ صوتی را پشتیبانی نمی‌کند.'); return; }
    if (listening && rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'fa-IR'; rec.continuous = true; rec.interimResults = true;
    const base = fa.value ? fa.value.replace(/\s+$/, '') + ' ' : '';
    let finals = '';
    rec.onstart = () => { listening = true; $('mic').classList.add('on'); msg('در حال گوش دادن... دوباره روی 🎤 بزن تا تمام شود.', '#7ee787'); };
    rec.onresult = ev => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) finals += r[0].transcript + ' '; else interim += r[0].transcript; }
      fa.value = (base + finals + interim).replace(/\s+/g, ' ');
    };
    rec.onerror = ev => { const er = ev && ev.error; if (er === 'not-allowed' || er === 'service-not-allowed') msg('اجازه‌ی میکروفون داده نشده؛ در تنظیمات کروم برای این اکستنشن میکروفون را مجاز کن.'); else if (er === 'no-speech') msg('صدایی شنیده نشد.'); else if (er !== 'aborted') msg('خطای تایپ صوتی: ' + er); };
    rec.onend = () => { listening = false; $('mic').classList.remove('on'); fa.value = fa.value.trim(); fa.focus(); };
    try { rec.start(); } catch (e) { msg('شروع تایپ صوتی ممکن نشد.'); }
  };

  // ---------- ترجمه / خلاصه‌ی متن تویت ----------
  // ---------- ایده‌ی کامنت: سه پیشنهاد فارسی؛ فقط وقتی تیک روشن است از Gemini پرسیده می‌شود ----------
  let ideaFor = '', ideaSeq = 0;
  const ideaCount = () => Math.min(5, Math.max(1, parseInt($('ideaN').value, 10) || 1));
  const clearIdeas = () => { ideaFor = ''; ideaSeq++; $('ideas').textContent = ''; };
  async function ideas() {
    const text = $('src').value.trim().slice(0, 1500);
    if (!$('ideaOn').checked || !text) { clearIdeas(); return; }
    if (text === ideaFor) return; // برای همین متن قبلاً گرفته شده
    ideaFor = text;
    const seq = ++ideaSeq, box = $('ideas');
    box.textContent = 'در حال گرفتن ایده...';
    const res = await askTask('ideas', text);
    if (seq !== ideaSeq) return;
    box.textContent = '';
    if (res.error || !res.fa) { ideaFor = ''; box.textContent = 'ایده دریافت نشد: ' + (res.error || 'پاسخ خالی بود'); return; }
    res.fa.split('\n').map(l => l.replace(/^\s*[-•\d۰-۹.)]+\s*/, '').trim()).filter(Boolean).slice(0, ideaCount()).forEach(line => {
      const b = document.createElement('button'); b.textContent = line; b.style.cssText = 'text-align:right;white-space:normal';
      b.title = 'بگذار در کادر ریپلای من';
      b.onclick = () => { fa.value = line; fa.focus(); };
      box.append(b);
    });
  }
  $('ideaN').addEventListener('change', () => { $('ideaN').value = ideaCount(); saveSetting({ ideaN: ideaCount() }); clearIdeas(); ideas(); });
  $('btOn').addEventListener('change', () => saveSetting({ btOn: $('btOn').checked }));
  $('ideaOn').addEventListener('change', () => { saveSetting({ ideaOn: $('ideaOn').checked }); clearIdeas(); ideas(); });

  async function run(kind) {
    ideas();
    const text = $('src').value.trim();
    if (!text) { $('out').textContent = ''; $('outLab').textContent = 'اول متن تویت را بچسبان یا روی X انتخاب و راست‌کلیک کن.'; return; }
    $('outLab').textContent = kind === 'summary' ? 'خلاصه' : 'ترجمه'; $('out').textContent = 'در حال دریافت از Gemini...';
    const res = await askTask(kind, text.slice(0, 1500));
    if (res.error || !res.fa) { $('out').textContent = 'خطا: ' + (res.error || 'پاسخ خالی بود'); return; }
    richText($('out'), res.fa);
  }
  const auto = () => run(isShort($('src').value) ? 'translate' : 'summary'); // کمتر از ۳ خط (۱۱۰ کاراکتر): فقط ترجمه
  $('doTr').onclick = () => run('translate');
  $('doSum').onclick = () => run('summary');
  $('clr').onclick = () => { clearIdeas(); $('src').value = ''; $('out').textContent = ''; $('outLab').textContent = '';
    // ریپلای من و ترجمه‌ی آن هم پاک شود تا برای کار بعدی آماده باشد (۱۰ جای ذخیره دست‌نخورده می‌مانند)
    if (listening && rec) { rec.onresult = null; rec.abort(); }
    fa.value = ''; $('en').textContent = ''; $('risk').textContent = ''; msg(''); lastTr = null; $('src').focus(); };
  $('paste').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { $('src').value = t; auto(); } else msg('کلیپ‌بورد خالی است.'); }
    catch (e) { msg('اجازه‌ی خواندن کلیپ‌بورد داده نشد؛ متن را با Ctrl+V داخل کادر بگذار.'); $('src').focus(); }
  };
  function takeText(fresh) {
    chrome.storage.local.get('xec_win_text', r => {
      const t = r.xec_win_text;
      if (!t || !t.text || t.ts === lastTextTs) return;
      if (fresh && Date.now() - t.ts > 20000) return; // متن قدیمی از دفعه‌ی قبل نباشد
      lastTextTs = t.ts; $('src').value = t.text; auto();
    });
  }

  // ---------- حالت جایگذاری و ۱۰ جای ذخیره ----------
  const omitCount = () => Math.min(5, Math.max(1, parseInt($('omitN').value, 10) || OMIT_DEFAULT));
  const syncMode = () => { $('omitN').style.display = $('mode').value === 'fixed' ? '' : 'none'; };
  $('mode').addEventListener('change', () => { saveMode(); });
  $('omitN').addEventListener('change', () => { saveMode(); });
  function saveMode() {
    $('omitN').value = omitCount(); syncMode();
    const m = $('mode').value;
    saveSetting({ omitLast: m === 'fixed' || m === 'random', omitRandom: m === 'random', writeSelf: m === 'write', omitCount: omitCount() });
  }
  const renderSlots = () => cells.forEach((cl, i) => {
    const s = slots[i];
    cl.sk.checked = !!s; cl.sb.disabled = !s;
    cl.sk.title = s ? 'ذخیره شده؛ تیک را بردار تا پاک شود' : 'تیک بزن تا متن فارسی و ترجمه‌ی فعلی در این جا ذخیره شود';
    cl.sb.title = s ? 'بگذار: ' + s.fa.slice(0, 70) + ' ← ' + s.en.slice(0, 70) : 'خالی';
  });
  for (let i = 0; i < 10; i++) {
    const cell = document.createElement('div'); cell.className = 'slot';
    const sn = document.createElement('span'); sn.className = 'sn'; sn.textContent = String(i + 1);
    const sb = document.createElement('button'); sb.className = 'sb'; sb.textContent = '▶';
    const sk = document.createElement('input'); sk.type = 'checkbox';
    cell.append(sn, sb, sk); $('slotrow').append(cell); cells.push({ sk, sb });
    sk.addEventListener('change', () => {
      if (sk.checked) {
        const fa0 = fa.value.trim();
        if (!lastTr || !fa0 || lastTr.fa !== fa0) { sk.checked = false; msg('اول متن فارسی را ترجمه کن، بعد تیک بزن.'); return; }
        slots[i] = { fa: lastTr.fa, en: lastTr.en }; msg('در جای ' + (i + 1) + ' ذخیره شد.', '#7ee787');
      } else { slots[i] = null; msg('جای ' + (i + 1) + ' پاک شد.', '#aab8c2'); }
      saveSetting({ slots }); renderSlots();
    });
    sb.addEventListener('click', () => { const s = slots[i]; if (s) { fa.value = s.fa; present(s.fa, s.en, true); } });
  }

  // ---------- ساخت ریپلای انگلیسی و آماده‌سازی ----------
  async function openTip(payload) {
    await new Promise(r => chrome.storage.local.set({ xec_tip: Object.assign({ ts: Date.now() }, payload) }, r));
    try { await xecOpenWin('P', 'tip.html', { width: 560, height: 230, left: 120, top: 120 }); } catch (e) { msg('باز کردن پنجره‌ی بالن ممکن نشد: ' + ((e && e.message) || e)); }
  }
  async function present(txt, en, fromSlot) {
    lastTr = { fa: txt, en };
    const mode = $('mode').value;
    const wordsN = String(en || '').trim().split(/\s+/).filter(Boolean).length;
    const nOmit = mode === 'random' ? pickRandomOmit(wordsN) : omitCount();
    const split = (mode === 'fixed' || mode === 'random') && nOmit > 0 ? splitLastWords(en, nOmit) : null;
    const enEl = $('en'); enEl.textContent = ''; $('risk').textContent = '';
    if (split) { enEl.append(document.createTextNode(split.head + ' ')); const hl = document.createElement('span'); hl.className = 'hl'; hl.textContent = split.tail; enEl.append(hl); }
    else enEl.textContent = en;
    if (mode === 'write') {
      await openTip({ head: '', tail: en, mode: 'write' });
      msg('چیزی کپی نشد؛ متن بالن را خودت داخل کادر ریپلای X تایپ کن، بعد ارسال.', '#ffd866');
      return;
    }
    if (split) {
      await copyText(split.head + ' '); // اول کپی (تا این پنجره فوکوس دارد)، بعد باز کردن پنجره‌ی بالن
      await openTip({ head: split.head, tail: split.tail, mode: 'omit' });
      msg(`بخش اول کپی شد؛ داخل کادر ریپلای X ‌Ctrl+V بزن و ${nOmit} کلمه‌ی آخر (بالن) را خودت بنویس.`, '#ffd866');
      return;
    }
    const ok = await copyText(en);
    if (fromSlot) await openTip({ head: '', tail: en, mode: 'full' });
    msg(ok ? (fromSlot ? 'متن ذخیره‌شده کپی شد (چیزی به Gemini فرستاده نشد)؛ داخل کادر ریپلای X ‌Ctrl+V بزن.' : 'متن کپی شد؛ داخل کادر ریپلای X ‌Ctrl+V بزن.') : 'کپی خودکار ممکن نشد؛ متن بالا را دستی کپی کن.', ok ? '#7ee787' : '#ff8a8a');
  }
  $('tone').addEventListener('change', () => saveSetting({ tone: $('tone').value }));
  // متن‌هایی که نباید شبیهشان نوشته شود (ذخیره می‌ماند؛ دکمه‌ی «پاک» به آن دست نمی‌زند)
  chrome.storage.local.get('xec_avoid', r => { $('avoid').value = r.xec_avoid || ''; });
  // کشو باز یا بسته بودنش یادش می‌ماند
  chrome.storage.local.get('xec_avoid_open', r => { $('avoidBox').open = !!r.xec_avoid_open; });
  $('avoidBox').addEventListener('toggle', () => chrome.storage.local.set({ xec_avoid_open: $('avoidBox').open }));
  $('avoid').addEventListener('input', () => chrome.storage.local.set({ xec_avoid: $('avoid').value }));
  // ضریب سخت‌گیری (۱ تا ۵): درصد خام در آن ضرب می‌شود
  const strictness = () => Math.min(5, Math.max(1, parseFloat($('avoidX').value) || 1.5));
  let rawRisk = null;
  chrome.storage.local.get('xec_avoid_x', r => { $('avoidX').value = r.xec_avoid_x || 1.5; });
  $('avoidX').addEventListener('change', () => {
    $('avoidX').value = strictness(); chrome.storage.local.set({ xec_avoid_x: strictness() });
    if ($('risk').textContent) showRisk(rawRisk);
  });
  function showRisk(raw) {
    const el = $('risk');
    rawRisk = raw;
    const n = typeof raw === 'number' ? Math.min(100, Math.round(raw * strictness())) : null;
    if (typeof n !== 'number') { el.textContent = ''; return; }
    el.style.color = n > 65 ? '#ff8a8a' : n > 35 ? '#ffd866' : '#7ee787';
    el.textContent = `شباهت الگوی نوشتاری به لیست تو: ${n}٪ — ` + (n > 65 ? 'خیلی شبیه است؛ عوضش کن' : n > 35 ? 'کمی شبیه است' : 'شبیه نیست');
    el.title = 'تخمین شباهت قالب نوشتن به متن‌های کادر بالا است، نه اینکه X آن را اسپم می‌کند یا نه';
  }

  $('go').onclick = async () => {
    showRisk();
    const txt = fa.value.trim();
    if (!txt) { msg('اول ریپلایت را بنویس.'); return; }
    msg($('src').value.trim() ? 'در حال ترجمه با توجه به متن تویت...' : 'متن تویت خالی است؛ ترجمه بدون آن انجام می‌شود...', '#aab8c2');
    const res = await askTask('polish', txt, $('src').value.trim());
    if (res.error || !res.en) { msg('خطا: ' + (res.error || 'پاسخ خالی بود'), '#ff8a8a'); return; }
    await present(txt, res.en, false);
    showRisk(res.risk);
  };

  // ---------- اندازه‌ی نوشته، تنظیمات و شروع ----------
  const setFd = v => { fd = Math.min(10, Math.max(-3, v)); document.body.style.setProperty('--fd', fd + 'px'); };
  $('fm').onclick = () => { setFd(fd - 1); saveSetting({ winFont: fd }); };
  $('fp').onclick = () => { setFd(fd + 1); saveSetting({ winFont: fd }); };
  getSettings().then(s => {
    setFd(typeof s.winFont === 'number' ? s.winFont : 0);
    $('tone').value = s.tone || '';
    $('ideaOn').checked = !!s.ideaOn; $('ideaN').value = s.ideaN || 1; $('btOn').checked = s.btOn !== false; ideas();
    $('mode').value = s.writeSelf ? 'write' : s.omitRandom ? 'random' : s.omitLast ? 'fixed' : 'full';
    $('omitN').value = Math.min(5, Math.max(1, parseInt(s.omitCount, 10) || OMIT_DEFAULT)); syncMode();
    const sl = Array.isArray(s.slots) ? s.slots : [];
    for (let i = 0; i < 10; i++) slots[i] = sl[i] && sl[i].fa && sl[i].en ? { fa: String(sl[i].fa), en: String(sl[i].en) } : null;
    renderSlots();
  });
  chrome.storage.onChanged.addListener(ch => { if (ch.xec_win_text) takeText(false); });
  takeText(true);
  xecRememberBounds('T');
})();
