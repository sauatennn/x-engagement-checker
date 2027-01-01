// X Engagement Checker — Creators: @NewsTeleC & Claude (Anthropic)
const RESERVED = new Set(['home','i','explore','search','notifications','messages','settings','compose','intent','share','hashtag','login','signup','tos','privacy','following','followers','bookmarks','lists','communities','premium','jobs']);
const DEFAULT_MODELS = 'gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-2.5-flash, gemini-2.5-flash-lite';
const XEC_VERSION = chrome.runtime.getManifest().version; // همیشه همان شماره‌ی manifest.json
const K = { index: 'xec_index', meta: s => `xs_${s}_meta`, seen: s => `xs_${s}_seen` };
const $ = id => document.getElementById(id);

let order = [], counter = 0;
let S = {};            // sid -> { meta, seen }
let cards = {};        // sid -> DOM element
let dbg = null;
let runningSid = null; // نشست (یا '__org') که الان اسکرول/اسکن می‌کند
let gem = { key: '', model: DEFAULT_MODELS, rules: '', auto: true };
let ui = { fold: {}, tab: 'links', gemCollapsed: false, semiCollapsed: false, fullCollapsed: false, lkCollapsed: false, weekOpen: {}, cfg: {} };
const CFG_DEF = { n: 10, min: 30, max: 60 };
const defOrg = () => ({ me: '', users: {}, target: null, removed: {}, order: [], orderAt: 0, orderBasis: 0, periodStart: 0, periodFirst: true, report: [] });
let orgMeta = defOrg();
const auto = { running: false, mode: '', stop: false, pause: false, text: { semi: '', full: '', lk: '', ssemi: '', sfull: '' }, cd: null };
let avatars = {};
let firstMap = {}; // پوشه S: ساعت اولین توییتِ امروزِ هر کاربر (ثبت‌شده توسط اسکریپت صفحه)
let statsMap = {}; // اعداد پروفایل (زیر اواتار و کنار یوزرنیم)، هفته‌ای یک بار به‌روز می‌شود
let settings = { showBar: true, assist: true, autoSess: true };
let typingTs = 0; // زمان آخرین «در حال نوشتن ریپلای فارسی» در صفحه X (0 = فعال نیست)
const isTyping = () => typingTs > 0 && Date.now() - typingTs < 15 * 60 * 1000;
let nl = { items: [], errors: [] }; // پوشه غیرارگانیک (لینک‌ها)
const defS = () => ({ me: '', users: {}, order: [], report: [], periodStart: 0, periodFirst: true });
let sMeta = defS();   // پوشه S: محیط کاملاً جدا از بقیه پوشه‌ها
let sQuery = '';
const saveS = () => chrome.storage.local.set({ xec_s_meta: sMeta });
let oFirst = {}; // ارگانیک: ساعت معمول فعالیت هر کاربر
let orgQuery = ''; // عبارت جستجو در لیست ارگانیک
let orgFilter = { lamp: '', type: '', last: '' }; // فیلترهای لیست ارگانیک
let bk = {}; // وضعیت پشتیبان‌گیری (xec_backup)
const DAY = 864e5;
let orgIn = {};        // کاربر -> { postId: زمان کامنت }

const defMeta = n => ({ name: 'نشست ' + n, collapsed: false, me: '', target: null, links: {}, clicked: {}, round: { n: 0, pastes: 0 }, pastes: 0, paste: null });
const saveMeta = sid => chrome.storage.local.set({ [K.meta(sid)]: S[sid].meta });
const saveOrg = () => chrome.storage.local.set({ xec_org_meta: orgMeta });
const saveUi = () => chrome.storage.local.set({ xec_ui: ui });
const idxObj = () => ({ order, counter, newestFirst: true }); // نشست جدیدتر اول
const saveNl = () => chrome.storage.local.set({ xec_nl: nl });

// ---------- parsing ----------
function parseLinks(text) {
  const out = [];
  const urlRe = /(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?=[\/?#\s]|$)/gi;
  const rest = text.replace(urlRe, (f, u) => { if (!RESERVED.has(u.toLowerCase())) out.push(u); return ' '; });
  rest.split(/\r?\n/).forEach(line => {
    const m = line.trim().match(/^@?([A-Za-z0-9_]{1,15})$/);
    if (m && !RESERVED.has(m[1].toLowerCase())) out.push(m[1]);
  });
  return out;
}
function parseTarget(t) {
  const m = (t || '').match(/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/(\d+)/i) || (t || '').trim().match(/^(\d{8,})$/);
  return m ? { id: m[1], url: t.trim() } : null;
}
// کد خالق: وقتی در کادر «یوزرنیم من» (در هر دو پوشه) عبارت god نوشته شود، روی صفحه X خطای مالکیت نشان داده می‌شود
const CREDIT_TEXT = 'خالقان این اکستنشن (Creators): @NewsTeleC و Claude (Anthropic)';
function creditCheck(v) {
  if (String(v || '').trim().replace(/^@/, '').toLowerCase() !== 'god') return false;
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
    const tab = tabs[0];
    if (!tab || !/^https:\/\/(x|twitter)\.com\//.test(tab.url || '')) { alert(CREDIT_TEXT); return; }
    chrome.tabs.sendMessage(tab.id, { type: 'credit', text: CREDIT_TEXT }, res => { void chrome.runtime.lastError; if (!res) alert(CREDIT_TEXT); });
  });
  return true;
}
const cleanUser = v => v.trim().replace(/^@/, '').replace(/.*(?:x|twitter)\.com\//i, '').split(/[\/?]/)[0];

// ---------- تاریخ و هفته (هفته از شنبه شروع می‌شود، به وقت سیستم) ----------
const pad = n => String(n).padStart(2, '0');
const dayStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function weekStartOf(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
  return d;
}
const weekId = ts => dayStr(weekStartOf(ts));
const weekIdOfDay = s => weekId(new Date(s + 'T12:00:00').getTime());
const fa = d => new Date(d + 'T12:00:00').toLocaleDateString('fa-IR');

// ---------- ارگانیک: داده‌ها ----------
function theirCount(k, wid) { return Object.values(orgIn[k] || {}).filter(ts => weekId(ts) === wid).length; }
function mineCount(k, wid) { const u = orgMeta.users[k]; return u ? (u.clickDays || []).filter(d => weekIdOfDay(d) === wid).length : 0; }
const isSmart = k => !!(orgMeta.users[k] && orgMeta.users[k].smart);

const addDayTo = (arr, d) => { if (!arr.includes(d)) arr.push(d); return arr; };

function orgEnsure(name) { // اگر در لیست نیست اضافه شود (بدون ثبت تعامل)
  const k = name.toLowerCase();
  if (k === (orgMeta.me || '').toLowerCase()) return k;
  if (orgMeta.removed) delete orgMeta.removed[k];
  if (!orgMeta.users[k]) orgMeta.users[k] = { name, added: Date.now(), smart: false, star: false, clickDays: [] };
  saveOrg();
  return k;
}
function countClick(k) { // تعامل واقعی من: شمرده می‌شود و کاربر سفید می‌شود
  const u = orgMeta.users[k]; if (!u) return;
  u.clickDays = addDayTo(u.clickDays || [], dayStr(new Date()));
  u.retry = false;
  saveOrg();
}
// نتیجه‌ی ساخت ریپلای:
//  ok   → ریپلای ساخته شد: شمرده می‌شود + سفید
//  dup  → تویت‌ها قبلاً لایک/کامنت شده‌اند: بار اول «زرد» (برای تلاش دستی، بدون شمارش)، بار دوم «سفید» (بدون شمارش)
//  fail → خطای دیگر: سفید (بدون شمارش)
function applyOutcome(k, type) {
  const u = orgMeta.users[k]; if (!u) return false;
  const today = dayStr(new Date());
  if (type === 'ok') { u.clickDays = addDayTo(u.clickDays || [], today); u.retry = false; }
  else if (type === 'dup' || type === 'restricted') { // تویت‌ها لایک/کامنت شده یا ریپلایشان محدود است
    if (u.retry) { u.whiteDays = addDayTo(u.whiteDays || [], today); u.retry = false; }
    else u.retry = true;
  } else { u.whiteDays = addDayTo(u.whiteDays || [], today); }
  return true;
}
const lastCommentTs = k => { const v = Object.values(orgIn[k] || {}); return v.length ? Math.max.apply(null, v) : 0; };
const daysInList = u => { // روزهایی که کاربر در لیست بوده (روز افزودن = روز ۱)
  const a = new Date(u.added || Date.now()); a.setHours(0, 0, 0, 0);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.max(1, Math.round((t - a) / 864e5) + 1);
};
let renderedDay = '';
const clickedToday = k => { // سفید بودن امروز = تعامل شمرده‌شده یا سفیدِ بدون شمارش
  const u = orgMeta.users[k]; if (!u) return false;
  const t = dayStr(new Date());
  return (u.clickDays || []).includes(t) || (u.whiteDays || []).includes(t);
};
const isRetry = k => !!(orgMeta.users[k] && orgMeta.users[k].retry);

// باز کردن پروفایل؛ اگر ساخت خودکار روشن باشد، در همان تب ریپلای ساخته می‌شود
function openUser(name, quote) {
  const url = 'https://x.com/' + name;
  const wantQuote = !!(quote && gem.auto && gem.key);
  const k = name.toLowerCase();
  // ساخت خودکار خاموش: کلیک روی کاربر شمرده نمی‌شود؛ شمارش بعد از زدن دکمه/حباب ریپلای است
  chrome.tabs.create({ url, active: true }, tab => {
    if (tab) {
      // همیشه فلو ساخته می‌شود تا اواتار (یک بار) ذخیره شود؛ ریپلای فقط اگر quote=true باشد
      const skipWhy = (quote && !wantQuote) ? (!gem.key ? 'کلید Gemini وارد نشده است (کشوی بالای پنل).' : 'تیک «ساخت خودکار ریپلای» خاموش است.') : '';
      const fl = { tabId: tab.id, user: name, step: 'profile', ts: Date.now(), me: orgMeta.me || '', quote: wantQuote, skipWhy, note: ((orgMeta.users[k] || {}).note || '') };
      // کلید قدیمی هم نوشته می‌شود تا اگر اکستنشن Reload نشده بود (اسکریپت قدیمی) باز هم کار کند
      chrome.storage.local.set({ ['xec_flow_' + tab.id]: fl, xec_flow: fl });
    }
  });
}

// ---------- دوره شمارش (۳۰ روز، بعد هر ماه میلادی) و ترتیب لیست (هر ۱۰ روز) ----------
const startOfDay = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const nextMonthStart = ts => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); };
function periodEnd() {
  const ps = orgMeta.periodStart;
  if (orgMeta.periodFirst !== false) { // دوره اول: حداقل ۳۰ روز
    const min = ps + 30 * 864e5;
    let b = nextMonthStart(ps);
    while (b < min) b = nextMonthStart(b);
    return b;
  }
  return nextMonthStart(ps); // بعد از آن: اول هر ماه میلادی
}
const last30 = () => startOfDay(Date.now() - 29 * 864e5); // شمارش: ۳۰ روز اخیر (اول ماه صفر نمی‌شود)
function periodMine(k) {
  const u = orgMeta.users[k]; if (!u) return 0;
  const from = dayStr(new Date(last30()));
  return (u.clickDays || []).filter(d => d >= from).length;
}
function periodTheir(k) {
  const from = last30();
  return Object.values(orgIn[k] || {}).filter(ts => ts >= from).length;
}
function ensurePeriod() {
  const now = Date.now();
  if (!orgMeta.periodStart) { orgMeta.periodStart = now; orgMeta.periodFirst = true; saveOrg(); return; }
  if (now >= periodEnd()) {
    const d = new Date(now);
    orgMeta.periodStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    orgMeta.periodFirst = false;
    saveOrg();
  }
}
function recomputeOrder() { // ترتیب بر اساس بیشترین کامنتی که هر کاربر برای من گذاشته
  const keys = Object.keys(orgMeta.users);
  orgMeta.order = keys.sort((a, b) => periodTheir(b) - periodTheir(a) || periodMine(b) - periodMine(a) || a.localeCompare(b));
  orgMeta.orderAt = Date.now();
  orgMeta.orderBasis = keys.reduce((n, k) => n + periodTheir(k), 0);
  saveOrg();
}
function ensureOrder() {
  const keys = Object.keys(orgMeta.users);
  if (!keys.length) return;
  const now = Date.now();
  const totalTheir = keys.reduce((n, k) => n + periodTheir(k), 0);
  if (!orgMeta.order || !orgMeta.order.length || now - (orgMeta.orderAt || 0) >= 10 * 864e5 ||
      ((orgMeta.orderBasis || 0) === 0 && totalTheir > 0)) { // اولین بار که داده واقعی آمد، فوراً مرتب شود
    recomputeOrder();
    return;
  }
  const have = new Set(orgMeta.order);
  let ch = false;
  keys.forEach(k => { if (!have.has(k)) { orgMeta.order.push(k); ch = true; } });
  const n0 = orgMeta.order.length;
  orgMeta.order = orgMeta.order.filter(k => orgMeta.users[k]);
  if (ch || n0 !== orgMeta.order.length) saveOrg();
}
const starsOf = u => { if (!u.stars) u.stars = [!!u.star, false, false]; return u.stars; };
const starLevel = u => starsOf(u).filter(Boolean).length;
// اسمارت ۳★ ، ۲★ ، ۱★ ، بدون ★ ؛ بعد غیر اسمارت ۳★ ، ۲★ ، ۱★ ، بدون ★
const isOff = k => !!(orgMeta.users[k] && orgMeta.users[k].off);
// کاربران خاموش همیشه آخر لیست‌اند
const tierOf = k => { const u = orgMeta.users[k]; return (u.off ? 8 : 0) + (u.smart ? 0 : 4) + (3 - starLevel(u)); };
// فالو بودن: تازه‌ترین نتیجه‌ی دیده‌شده در X، وگرنه نتیجه‌ی بررسی پوشه S. null = هنوز دیده نشده
let folMap = {};
function followsOf(k) {
  if (folMap[k]) return folMap[k].f;
  const u = sMeta && sMeta.users[k];
  return u && typeof u.follows === 'boolean' ? u.follows : null;
}
// ترتیب ساده: ۱) ویژه (S و ستاره)  ۲) معمولی  ۳) پایین (چراغ قرمز یا ضربدر)  ۴) خاموش
// داخل هر طبقه: «او» بیشتر، بالاتر (برابر: قدیمی‌تر)
const downOf = k => orgMeta.users[k].cross || followsOf(k) === false ? 1 : 0; // فالورم نیست: حتی با ستاره پایین
const minOfDay = ts => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
// با تیک «ساعت فعالیت»: ۰) شروع فعالیتش در N دقیقه‌ی پیش از الان است  ۱) بقیه  ۲) ساعت ثبت نشده
function timeRank(k) {
  if (!orgMeta.byTime) return 0;
  const t = oFirst[k];
  if (!t || !t.ts) return 2;
  return (minOfDay(Date.now()) - minOfDay(t.ts) + 1440) % 1440 <= (orgMeta.timeWin || 60) ? 0 : 1;
}
function sortedOrgKeys() {
  const their = {};
  Object.keys(orgMeta.users).forEach(k => { their[k] = periodTheir(k); });
  return Object.keys(their).sort((a, b) =>
    isOff(a) - isOff(b) || downOf(a) - downOf(b) || timeRank(a) - timeRank(b) || tierOf(a) - tierOf(b) || their[b] - their[a] ||
    (orgMeta.users[a].added || 0) - (orgMeta.users[b].added || 0) ||
    orgMeta.users[a].name.toLowerCase().localeCompare(orgMeta.users[b].name.toLowerCase()));
}

// هر یوزر «ارگانیک» که در نشست‌های پوشه غیرارگانیک دیده شود، خودکار به لیست پوشه ارگانیک اضافه می‌شود
// پوشه S ← ارگانیک: کسی که در ارگانیک است در S نمی‌ماند؛ کسی از S که به من کامنت بدهد منتقل می‌شود
function moveFromS() {
  const me = (orgMeta.me || '').toLowerCase();
  let ch = false;
  Object.keys(sMeta.users || {}).forEach(k => {
    const s = sMeta.users[k];
    let u = orgMeta.users[k];
    if (!u) {
      if (k === me || (orgMeta.removed || {})[k] || (orgMeta.archived || {})[k]) return; // خودم قبلاً از ارگانیک حذفش کرده‌ام
      const commented = Object.keys(orgIn[k] || {}).length > 0 ||
        order.some(sid => S[sid].seen[k] && ['organic', 'engaged'].includes(entry(sid, k).status));
      if (!commented) return;
      u = orgMeta.users[k] = { name: s.name, added: s.added || Date.now(), smart: false, star: false, clickDays: [] };
    }
    // تیک S، ستاره‌ها و سابقه‌ی کامنت‌های من همراه کاربر می‌آید
    u.smart = u.smart || !!s.smart;
    if (!starLevel(u) && (s.stars || []).some(Boolean)) u.stars = s.stars.slice();
    u.clickDays = Array.from(new Set([...(u.clickDays || []), ...(s.clickDays || [])])).sort();
    sRemove(k);
    ch = true;
  });
  if (ch) { saveOrg(); saveS(); }
}
function syncOrganic() {
  let ch = false;
  const meOrg = (orgMeta.me || '').toLowerCase();
  order.forEach(sid => {
    const { meta, seen } = S[sid];
    const meS = (meta.me || '').toLowerCase();
    Object.keys(seen).forEach(k => {
      if (k === meS || k === meOrg || orgMeta.users[k] || (orgMeta.removed || {})[k] || (orgMeta.archived || {})[k]) return;
      if (orgMeta.autoAdd === false) return; // افزودن خودکار خاموش است؛ این کاربران در «پیشنهاد افراد جدید» می‌آیند
      const e = entry(sid, k);
      if (e.status === 'organic') {
        orgMeta.users[k] = { name: e.name, added: Date.now(), smart: false, star: false, clickDays: [] };
        ch = true;
      }
    });
  });
  if (ch) saveOrg();
}

// ---------- classification (غیر ارگانیک) ----------
function entry(sid, k) {
  const { meta, seen } = S[sid];
  const v = seen[k];
  const name = typeof v === 'string' ? v : v.name;
  const scanRound = typeof v === 'string' ? 1 : (v.round || 1);
  const why = typeof v === 'string' || v.ok ? '' : (v.why || ''); // ok = خودم به کاربران واقعی برگرداندم
  const ad = typeof v === 'string' ? false : !!v.ad;
  if (ad && !v.ok) return { name, status: 'spam', round: scanRound, why: 'تبلیغ', ad };
  if (meta.links[k]) return { name, status: 'engaged', round: meta.links[k].round || 1, ad };
  return { name, status: why ? 'spam' : 'organic', round: scanRound, why, ad };
}

// ---------- DOM helpers ----------
function fill(el, build) { const top = el.scrollTop; el.innerHTML = ''; build(el); el.scrollTop = top; }
function empty(el) { el.innerHTML = '<div class="empty">موردی نیست</div>'; }
const q = (card, sel) => card.querySelector(sel);
function setStatus(sid, t) {
  if (sid === '__org') { $('orgStatus').textContent = t || ''; return; }
  const c = cards[sid]; if (c) q(c, '.status').textContent = t || '';
}

const TEMPLATE = `
  <div class="shead">
    <button class="arrow gray" title="باز/بسته">▼</button>
    <input type="text" class="sname" placeholder="نام نشست">
    <label class="inallw" title="این نشست در «اسکن همه» شرکت کند"><input type="checkbox" class="inAll"> اسکن همه</label>
    <button class="sdel red fixed">Delete</button>
  </div>
  <div class="sbody">
    <details class="fold sfold"><summary>یوزرنیم من، لینک پست و رها کردن لینک‌ها</summary><div class="foldbody">
    <div class="box">
      <h3>یوزرنیم من (در شمارش حساب نشود)</h3>
      <input type="text" class="me" placeholder="@myusername">
    </div>
    <div class="box">
      <h3>لینک پستی که باید اسکن شود</h3>
      <div class="row" style="margin-top:0">
        <input type="text" class="target" placeholder="https://x.com/username/status/123..." style="flex:1">
        <button class="openTarget gray fixed" title="باز کردن صفحه‌ی این لینک در یک تب جدید">باز کردن</button>
      </div>
      <div class="row">
        <button class="changeTarget green fixed" hidden title="لینک قفل است؛ برای عوض کردن آن را باز کن">🔓 تغییر لینک</button>
        <button class="useTab gray">استفاده از تب فعلی</button>
      </div>
      <div class="stats targetMsg"></div>
    </div>
    <div class="box">
      <h3>رها کردن لینک‌ها</h3>
      <textarea class="links" placeholder="لینک‌ها را اینجا Paste کنید..."></textarea>
      <div class="row"><button class="add">افزودن لینک‌ها</button></div>
      <div class="stats addmsg" style="color:#7ee787"></div>
    </div>
    </div></details>
    <div class="box">
      <h3>اسکرول خودکار</h3>
      <div class="row" style="margin-top:0">
        <button class="btnStart green" title="اولین اسکن از بالای پست">شروع</button>
        <button class="btnStop red">توقف</button>
        <button class="btnResume orange" title="بعد از لینک جدید، دوباره از بالا اسکن کن">ادامه</button>
      </div>
      <div class="stats status" style="color:#ff8a8a"></div>
      <div class="stats statsBox"></div>
    </div>
    <div class="box"><h3>لیست لینک‌ها <span class="n nLinks"></span></h3><div class="list linkList"></div></div>
    <div class="box"><h3>لینک‌های تکراری <span class="n nDups"></span></h3><div class="list dups"></div></div>
    <div class="box"><h3>تعامل کرده (در لیست + کامنت داده) <span class="n nMatched"></span></h3><div class="list matched"></div></div>
    <div class="box"><h3>ارگانیک‌ها (بدون رسانه، در لیست نیست) <span class="n nOrganic"></span></h3><div class="list organic"></div></div>
    <div class="box"><h3>تبلیغاتی (لینک/کلمه تبلیغ، در لیست نیست) <span class="n nSpam"></span></h3><div class="list spam"></div></div>
    <div class="box">
      <h3>در لیست هستند ولی تعامل نکرده‌اند <span class="n nIdle"></span></h3>
      <div class="row" style="margin-top:0"><button class="expIdle gray">خروجی TXT</button></div>
      <div class="list idleList" style="margin-top:6px"></div>
    </div>
    <div class="box">
      <h3>عیب‌یابی</h3>
      <div class="row" style="margin-top:0">
        <button class="mkReport gray">ساخت گزارش</button>
        <button class="copyReport">کپی گزارش</button>
      </div>
      <textarea class="report" style="height:100px;margin-top:6px;font-size:11px" readonly placeholder="گزارش اینجا نمایش داده می‌شود..."></textarea>
    </div>
  </div>`;

// ---------- card building ----------
function buildCard(sid) {
  const card = document.createElement('div');
  card.className = 'sess';
  card.innerHTML = TEMPLATE;
  const meta = () => S[sid].meta;
  bindFold(q(card, '.sfold'), 'sess:' + sid);

  q(card, '.arrow').onclick = () => { meta().collapsed = !meta().collapsed; saveMeta(sid); renderCard(sid); };
  q(card, '.inAll').addEventListener('change', e => { meta().inAll = e.target.checked; saveMeta(sid); });
  q(card, '.sname').addEventListener('change', e => { meta().name = e.target.value.trim() || 'نشست'; saveMeta(sid); });

  q(card, '.sdel').onclick = () => {
    if (!confirm(`نشست «${meta().name}» و همه اطلاعاتش حذف شود؟`)) return;
    if (runningSid === sid) { toTab(sid, { type: 'stopScroll' }); runningSid = null; }
    order = order.filter(x => x !== sid);
    chrome.storage.local.remove([K.meta(sid), K.seen(sid)], () =>
      chrome.storage.local.set({ [K.index]: idxObj() }));
  };

  q(card, '.me').addEventListener('change', e => {
    if (creditCheck(e.target.value)) { e.target.value = meta().me ? '@' + meta().me : ''; return; }
    meta().me = cleanUser(e.target.value); saveMeta(sid);
  });

  q(card, '.target').addEventListener('change', e => {
    if (meta().target) return; // لینک قفل است
    const v = e.target.value.trim();
    if (!v) { meta().target = null; saveMeta(sid); return; }
    const tg = parseTarget(v);
    const m = q(card, '.targetMsg');
    if (!tg) { m.style.color = '#ff8a8a'; m.textContent = 'لینک پست معتبر نیست (باید شامل /status/ باشد).'; return; }
    meta().target = tg; saveMeta(sid);
  });
  q(card, '.openTarget').onclick = () => {
    const tg = meta().target;
    const m = q(card, '.targetMsg');
    if (!tg) { m.style.color = '#ff8a8a'; m.textContent = 'هنوز لینکی ثبت نشده است.'; return; }
    chrome.tabs.create({ url: tg.url, active: true });
  };
  q(card, '.changeTarget').onclick = () => {
    if (!confirm('لینک این نشست باز شود تا عوض کنی؟\n(دورها و لیست‌های این نشست برای همان پست قبلی بوده‌اند.)')) return;
    meta().target = null; saveMeta(sid);
  };
  q(card, '.useTab').onclick = () => {
    if (meta().target) return; // فقط یک بار
    chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
      const tg = parseTarget((tabs[0] && tabs[0].url) || '');
      const m = q(card, '.targetMsg');
      if (!tg) { m.style.color = '#ff8a8a'; m.textContent = 'تب فعلی یک پست نیست.'; return; }
      tg.url = tg.url.split('?')[0];
      meta().target = tg; saveMeta(sid);
    });
  };

  const ta = q(card, '.links');
  q(card, '.add').onclick = () => { if (!ta.value.trim()) return; addFromText(sid, ta.value); ta.value = ''; };
  ta.addEventListener('paste', e => {
    const t = (e.clipboardData || window.clipboardData).getData('text');
    if (!t) return;
    e.preventDefault();
    addFromText(sid, t);
  });

  q(card, '.btnStart').onclick = () => { if (needSetup(sid)) return; runRound(sid, 1); };
  q(card, '.btnStop').onclick = () => { scanAll.stop = true; toTab(sid, { type: 'stopScroll' }, () => { runningSid = null; renderAll(); }); };
  q(card, '.btnResume').onclick = () => {
    if (needSetup(sid)) return;
    const m = meta();
    runRound(sid, m.pastes !== m.round.pastes ? m.round.n + 1 : m.round.n);
  };

  q(card, '.expIdle').onclick = () => {
    const { meta, seen } = S[sid];
    const meL = (meta.me || '').toLowerCase();
    const names = Object.keys(meta.links).filter(k => k !== meL && !seen[k]).map(k => meta.links[k].name);
    if (!names.length) return;
    download('no-interaction-' + safeName(meta.name) + '.txt', names.join('\r\n'), 'text/plain');
  };

  const rep = q(card, '.report');
  q(card, '.mkReport').onclick = () => refreshReport(sid, rep);
  q(card, '.copyReport').onclick = () => refreshReport(sid, rep, () => {
    rep.select();
    const b = q(card, '.copyReport');
    navigator.clipboard.writeText(rep.value).then(
      () => { b.textContent = 'کپی شد ✓'; setTimeout(() => b.textContent = 'کپی گزارش', 1500); },
      () => document.execCommand('copy'));
  });
  return card;
}

function addFromText(sid, text) {
  const card = cards[sid];
  const msg = q(card, '.addmsg');
  const users = parseLinks(text);
  if (!users.length) { msg.style.color = '#ff8a8a'; msg.textContent = 'لینک معتبری پیدا نشد.'; return; }
  chrome.storage.local.get(K.meta(sid), r => {
    const m = r[K.meta(sid)] || S[sid].meta;
    const linkRound = ((m.round && m.round.n) || 0) + 1; // دسته جدید = دوره بعد از آخرین دوره شروع‌شده
    users.forEach(u => {
      const k = u.toLowerCase();
      if (!m.links[k]) m.links[k] = { name: u, count: 0, round: linkRound, rounds: [] };
      if (!m.links[k].rounds) m.links[k].rounds = [m.links[k].round || 1];
      if (!m.links[k].rounds.includes(linkRound)) m.links[k].rounds.push(linkRound);
      m.links[k].count++;
    });
    m.pastes = (m.pastes || 0) + 1;
    m.paste = { sample: text.slice(0, 400), parsed: users.length, parsedFirst: users.slice(0, 8), time: new Date().toISOString() };
    chrome.storage.local.set({ [K.meta(sid)]: m }, () => {
      msg.style.color = '#7ee787';
      msg.textContent = users.length + ' لینک برای دور ' + linkRound + ' خوانده شد؛ مجموع یوزرهای لیست: ' + Object.keys(m.links).length;
    });
  });
}

// اعداد پروفایل بدون ویرگول و علامت جداکننده نمایش داده می‌شوند
const STATS_V = 5; // باید با نسخه‌ی content.js یکی باشد
const plainNum = x => String(x == null ? '' : x).replace(/[,\s\u00a0\u066c]/g, '');
// ---------- render: نشست‌ها ----------
// ستون نام: یوزرنیم و زیرش «عدد زیر اواتار · اعداد کنار یوزرنیم» (هر کدام با نقطه جدا)
function nameCell(a, k) {
  const wrap = document.createElement('div'); wrap.className = 'nm';
  wrap.appendChild(a);
  const st = statsMap[k];
  if (st && st.v === STATS_V && (st.a || (st.b && st.b.length))) { // فقط ۳ عدد: اواتار، چپ‌ترین عدد کنار یوزرنیم، عدد بعدی
    const m = document.createElement('div'); m.className = 'meta';
    m.textContent = [st.a].concat((st.b || []).slice(0, 2)).map(plainNum).filter(Boolean).join(' · ');
    m.title = 'آخرین به‌روزرسانی: ' + new Date(st.ts).toLocaleDateString('fa-IR');
    wrap.appendChild(m);
  }
  return wrap;
}

function clickList(sid, el, keys, kind) {
  const meta = S[sid].meta;
  fill(el, box => {
    if (!keys.length) return empty(box);
    keys.forEach(k => {
      const e = entry(sid, k);
      const a = document.createElement('a');
      const white = kind === 'organic' ? clickedToday(k) : !!meta.clicked[k]; // ارگانیک: سفید فقط همان روز
      a.className = 'item' + (isRetry(k) && !white ? ' retry' : '') + (isSmart(k) ? ' smart' : '') + (white ? ' visited' : '');
      a.href = 'https://x.com/' + e.name; a.target = '_blank'; a.rel = 'noopener';
      const n = document.createElement('span'); n.textContent = '@' + e.name;
      const t = document.createElement('span'); t.className = 'tag'; t.style.color = 'inherit'; t.style.opacity = '.6';
      t.textContent = (kind === 'spam' && e.why ? e.why + ' • ' : '') + 'دور ' + e.round;
      a.append(n, t);
      a.addEventListener('click', ev => {
        ev.preventDefault();
        if (isOff(k)) return; // کاربر خاموش: هیچ تعاملی انجام نمی‌شود
        a.classList.add('visited');
        meta.clicked[k] = true;
        saveMeta(sid);
        if (kind === 'organic') { orgEnsure(e.name); openUser(e.name, true); } // به لیست ارگانیک اضافه + ریپلای
        else openUser(e.name, false);
      });
      if (kind === 'spam') { // برگرداندن به کاربران واقعی
        const b = document.createElement('button'); b.textContent = '↩ واقعی'; b.title = 'این کاربر تبلیغاتی نیست';
        b.addEventListener('click', ev => {
          ev.preventDefault(); ev.stopPropagation();
          const v = S[sid].seen[k];
          if (typeof v !== 'object') return;
          v.ok = true;
          chrome.storage.local.set({ [K.seen(sid)]: S[sid].seen }, () => { renderCard(sid); });
        });
        a.appendChild(b);
      }
      box.appendChild(a);
    });
  });
}

function renderCard(sid) {
  const card = cards[sid];
  const { meta, seen } = S[sid];
  card.classList.toggle('collapsed', !!meta.collapsed);
  q(card, '.arrow').textContent = meta.collapsed ? '◀' : '▼';
  const nameEl = q(card, '.sname');
  if (document.activeElement !== nameEl) nameEl.value = meta.name;
  q(card, '.inAll').checked = !!meta.inAll;
  if (meta.collapsed) return;

  const meEl = q(card, '.me'); if (document.activeElement !== meEl) meEl.value = meta.me ? '@' + meta.me : '';
  const tEl = q(card, '.target'); if (document.activeElement !== tEl) tEl.value = meta.target ? meta.target.url : '';
  const locked = !!meta.target; // بعد از ثبت لینک، قفل می‌شود تا کسی اشتباهی عوضش نکند
  tEl.readOnly = locked;
  q(card, '.useTab').disabled = locked;
  q(card, '.useTab').textContent = locked ? '🔒 قفل شد (فقط یک بار)' : 'استفاده از تب فعلی';
  q(card, '.changeTarget').hidden = !locked;
  q(card, '.openTarget').disabled = !locked;
  const tm = q(card, '.targetMsg');
  tm.style.color = meta.target ? '#7ee787' : '#aab8c2';
  tm.textContent = meta.target ? 'پست هدف ثبت شد (ID: ' + meta.target.id + ')' : 'اسکن فقط در همین پست انجام می‌شود.';

  const meL = (meta.me || '').toLowerCase();
  const links = meta.links;
  const linkKeys = Object.keys(links).filter(k => k !== meL);
  const seenKeys = Object.keys(seen).filter(k => k !== meL);
  const st = {}; seenKeys.forEach(k => { st[k] = entry(sid, k); });
  const matched = seenKeys.filter(k => st[k].status === 'engaged');
  const organic = seenKeys.filter(k => st[k].status === 'organic');
  const spam = seenKeys.filter(k => st[k].status === 'spam');
  const dups = linkKeys.filter(k => links[k].count > 1);
  const notSeen = linkKeys.filter(k => !seen[k]).length;

  let maxRound = meta.round.n;
  linkKeys.forEach(k => { maxRound = Math.max(maxRound, links[k].round || 1); });
  let roundLines = '';
  for (let i = 1; i <= maxRound; i++) {
    const l = linkKeys.filter(k => (links[k].round || 1) === i).length;
    const e = matched.filter(k => st[k].round === i).length;
    const o = organic.filter(k => st[k].round === i).length;
    const sp = spam.filter(k => st[k].round === i).length;
    roundLines += `دور ${i}: لینک <b>${l}</b> | تعامل <b>${e}</b> | ارگانیک <b>${o}</b> | اسپم <b>${sp}</b><br>`;
  }
  q(card, '.statsBox').innerHTML =
    `دور فعلی: <b>${meta.round.n || '-'}</b> | یوزرهای لیست: <b>${linkKeys.length}</b><br>` + roundLines +
    `جمع: تعامل <b>${matched.length}</b> | ارگانیک <b>${organic.length}</b> | اسپم <b>${spam.length}</b> | در لیست ولی دیده نشده <b>${notSeen}</b>`;

  q(card, '.nLinks').textContent = '(' + linkKeys.length + ')';
  q(card, '.nDups').textContent = '(' + dups.length + ')';
  q(card, '.nMatched').textContent = '(' + matched.length + ')';
  q(card, '.nOrganic').textContent = '(' + organic.length + ')';
  q(card, '.nSpam').textContent = '(' + spam.length + ')';
  const idle = linkKeys.filter(k => !seen[k]);
  q(card, '.nIdle').textContent = '(' + idle.length + ')';
  fill(q(card, '.idleList'), el => {
    if (!idle.length) return empty(el);
    idle.forEach(k => {
      const d = document.createElement('div'); d.className = 'item' + (isSmart(k) ? ' smart' : '');
      const n = document.createElement('span'); n.textContent = '@' + links[k].name;
      const t = document.createElement('span'); t.className = 'tag'; t.style.color = '#aab8c2'; t.textContent = 'دور ' + (links[k].round || 1);
      d.append(n, t); el.appendChild(d);
    });
  });

  fill(q(card, '.linkList'), el => {
    if (!linkKeys.length) return empty(el);
    linkKeys.forEach(k => {
      const d = document.createElement('div'); d.className = 'item' + (isSmart(k) ? ' smart' : '');
      const n = document.createElement('span'); n.textContent = '@' + links[k].name;
      const t = document.createElement('span'); t.className = 'tag';
      t.textContent = 'دور ' + (links[k].round || 1) + (seen[k] ? ' ✓' : '');
      d.append(n, t); el.appendChild(d);
    });
  });
  fill(q(card, '.dups'), el => {
    if (!dups.length) return empty(el);
    dups.forEach(k => {
      const d = document.createElement('div'); d.className = 'item' + (isSmart(k) ? ' smart' : '');
      const n = document.createElement('span'); n.textContent = '@' + links[k].name;
      const b = document.createElement('span'); b.className = 'badge'; b.textContent = links[k].count + '×';
      d.append(n, b); el.appendChild(d);
    });
  });
  fill(q(card, '.matched'), el => {
    if (!matched.length) return empty(el);
    matched.forEach(k => {
      const d = document.createElement('div'); d.className = 'item' + (isSmart(k) ? ' smart' : '');
      const n = document.createElement('span'); n.textContent = '@' + st[k].name;
      const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'دور ' + st[k].round;
      d.append(n, t); el.appendChild(d);
    });
  });
  clickList(sid, q(card, '.organic'), organic, 'organic');
  clickList(sid, q(card, '.spam'), spam, 'spam');

  const busy = runningSid !== null || scanAll.running;
  q(card, '.btnStart').disabled = busy || meta.round.n > 0;
  q(card, '.btnStop').disabled = runningSid !== sid;
  q(card, '.btnResume').disabled = busy || meta.round.n === 0;
}

function renderSessions() {
  const box = $('sessions');
  Object.keys(cards).forEach(sid => {
    if (!order.includes(sid)) { cards[sid].remove(); delete cards[sid]; }
  });
  order.forEach(sid => { if (!cards[sid]) cards[sid] = buildCard(sid); });
  const cur = Array.from(box.children);
  if (cur.length !== order.length || order.some((sid, i) => cur[i] !== cards[sid])) {
    order.forEach(sid => box.appendChild(cards[sid]));
  }
  if (!order.length) { box.innerHTML = '<div class="none">نشستی وجود ندارد. با دکمه «+ نشست» یکی بساز.</div>'; }
  else { const nn = box.querySelector('.none'); if (nn) nn.remove(); }
  order.forEach(renderCard);
  // شماره (قدیمی‌ترین = ۱) و رنگ چرخشی تا دو نشست کنار هم هم‌رنگ نباشند
  order.forEach((sid, i) => {
    const c = cards[sid], n = order.length - i;
    let badge = c.querySelector(':scope > .snum');
    if (!badge) { badge = document.createElement('div'); badge.className = 'snum'; c.prepend(badge); }
    badge.textContent = 'نشست ' + n.toLocaleString('fa-IR');
    c.dataset.color = (n - 1) % 6;
  });
  renderScanAll();
  $('addSession').disabled = false;
  $('addSession').textContent = `+ نشست (${order.length})`;
}

// ---------- render: ارگانیک ----------
function nameClass(u) {
  const today = dayStr(new Date());
  if ((u.clickDays || []).includes(today) || (u.whiteDays || []).includes(today)) return 'today';   // تا ساعت ۱۲ شب سفید
  if (u.retry) return 'retry';                                  // زرد: تویت‌ها تکراری بودند، دستی دوباره امتحان کن
  if (u.smart) return 'smart';                                // بنفش
  if (Date.now() - u.added < 7 * 864e5) return 'new';         // کمتر از یک هفته: سبز
  return '';
}

function renderOrg() {
  const meEl = $('orgMe'); if (document.activeElement !== meEl) meEl.value = orgMeta.me ? '@' + orgMeta.me : '';
  const tEl = $('orgTarget'); if (document.activeElement !== tEl) tEl.value = orgMeta.target ? orgMeta.target.url : '';
  const tm = $('orgTargetMsg');
  tm.style.color = orgMeta.target ? '#7ee787' : '#aab8c2';
  tm.textContent = !orgMeta.me ? 'اول یوزرنیم خودت را بالا وارد کن.' : (orgMeta.target ? 'پست هدف ثبت شد (ID: ' + orgMeta.target.id + ')' : 'لینک یکی از پست‌های خودت را وارد کن.');
  $('orgStart').disabled = runningSid !== null;
  $('orgStop').disabled = runningSid !== '__org';

  const wid = weekId(Date.now());
  const keys = sortedOrgKeys();
  const filtering = !!(orgQuery || orgFilter.lamp || orgFilter.type || orgFilter.last);
  const shownKeys = filtering ? keys.filter(k => orgPass(k, wid)) : keys;
  $('orgCount').textContent = filtering ? '(' + shownKeys.length + ' از ' + keys.length + ')' : '(' + keys.length + ')';
  $('orgGemAuto').checked = gem.auto !== false;
  $('barToggle').checked = settings.showBar !== false;
  $('assistToggle').checked = settings.assist !== false;
  $('gemWarn').textContent = !gem.key ? '⚠ ساخت ریپلای خاموش است: کلید Gemini وارد نشده (کشوی بالای پنل).'
    : (gem.auto === false ? '⚠ ساخت ریپلای خاموش است: تیک «با کلیک روی یوزرنیم، ریپلای خودکار ساخته شود» را همین‌جا (یا در کشوی بالای پنل) روشن کن.' : '');

  fill($('orgList'), el => {
    if (!shownKeys.length) { el.innerHTML = '<div class="empty">' + (filtering ? 'کاربری با این جستجو یا فیلتر پیدا نشد' : 'موردی نیست') + '</div>'; return; }
    shownKeys.forEach(k => {
      const u = orgMeta.users[k];
      const row = document.createElement('div'); row.className = 'orow' + (u.off ? ' off' : '');

      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.title = 'حذف از لیست';
      x.addEventListener('click', () => {
        if (!confirm(`@${u.name} از لیست ارگانیک (با همه سوابقش) حذف شود؟`)) return;
        orgMeta.removed = orgMeta.removed || {};
        orgMeta.removed[k] = true; // دوباره خودکار اضافه نشود
        delete orgMeta.users[k];
        delete orgIn[k];
        chrome.storage.local.set({ xec_org_meta: orgMeta, xec_org_in: orgIn });
      });

      const lamp = document.createElement('span');
      const fol = followsOf(k);
      lamp.className = 'lamp ' + (fol === true ? 'l2' : fol === false ? 'l0' : 'lu');
      lamp.title = fol === true ? 'مرا فالو دارد' : fol === false ? 'مرا فالو ندارد' : 'هنوز بررسی نشده؛ پروفایلش را باز کن';

      const lblS = document.createElement('label'); lblS.title = 'اسمارت';
      const cbS = document.createElement('input'); cbS.type = 'checkbox'; cbS.checked = !!u.smart;
      cbS.addEventListener('change', () => { u.smart = cbS.checked; saveOrg(); });
      lblS.append(cbS, document.createTextNode('S'));

      const stars = document.createElement('span'); stars.className = 'stars'; stars.title = 'ستاره‌ها';
      const st = starsOf(u);
      for (let i = 0; i < 3; i++) {
        const sEl = document.createElement('span');
        sEl.className = 'star' + (st[i] ? ' on' : '');
        sEl.textContent = '★';
        sEl.addEventListener('click', () => { st[i] = !st[i]; u.stars = st; saveOrg(); });
        stars.appendChild(sEl);
      }

      const a = document.createElement('a');
      a.className = 'uname ' + nameClass(u);
      a.href = 'https://x.com/' + u.name; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = '@' + u.name;
      a.addEventListener('click', ev => {
        ev.preventDefault();
        if (u.off) return; // کاربر خاموش: هیچ تعاملی انجام نمی‌شود
        openUser(u.name, true);
      });

      let av;
      if (avatars[k]) { av = document.createElement('img'); av.src = avatars[k]; av.alt = ''; }
      else { av = document.createElement('span'); }
      av.className = 'av';

      const cnt = document.createElement('span'); cnt.className = 'cnt';
      cnt.textContent = `من ${periodMine(k)} | او ${periodTheir(k)}`;
      cnt.title = 'شمارش ۳۰ روز اخیر';

      const lblO = document.createElement('label'); lblO.className = 'offl';
      lblO.title = 'خاموش کردن: بدون هیچ تعاملی و به انتهای لیست می‌رود';
      const cbO = document.createElement('input'); cbO.type = 'checkbox'; cbO.checked = !!u.off;
      cbO.addEventListener('change', () => { u.off = cbO.checked; saveOrg(); });
      lblO.append(cbO, document.createTextNode('⏻'));

      const dEl = document.createElement('span'); dEl.className = 'days';
      const dn = daysInList(u);
      dEl.textContent = String(dn);
      // قرمز: آخرین کامنتِ او برای من بیش از ۵ روز پیش بوده (یا بیش از ۵ روز در لیست است و هنوز کامنتی از او ثبت نشده)
      const lastTs = lastCommentTs(k);
      const sinceDays = lastTs ? Math.floor((Date.now() - lastTs) / 864e5) : null;
      const overdue = lastTs ? sinceDays > 5 : dn > 5;
      if (overdue) dEl.classList.add('red');
      dEl.title = dn + ' روز در لیست | ' + (lastTs ? 'آخرین کامنت او ' + sinceDays + ' روز پیش' : 'هنوز کامنتی از او ثبت نشده');

      // ترتیب از چپ به راست: روزها | اواتار | یوزرنیم | شمارش | چراغ | S | ستاره‌ها | خاموش | ×
      const nc = nameCell(a, k);
      if (u.note) { const nn = document.createElement('div'); nn.className = 'meta'; nn.style.color = '#ff9f43'; nn.textContent = '✎ ' + u.note; nc.appendChild(nn); }
      const nb = document.createElement('button'); nb.className = 'nb' + (u.note ? ' has' : ''); nb.textContent = '✎';
      nb.title = u.note ? 'یادداشت: ' + u.note : 'افزودن یادداشت (در ساخت ریپلای استفاده می‌شود)';
      nb.addEventListener('click', () => {
        const v = prompt('یادداشت درباره‌ی @' + u.name + ' (یک خط؛ خالی = حذف):', u.note || '');
        if (v === null) return;
        const t = v.replace(/\s+/g, ' ').trim().slice(0, 200);
        if (t) u.note = t; else delete u.note;
        saveOrg();
      });
      const crosses = document.createElement('span'); crosses.className = 'crosses';
      [1].forEach(n => {
        const c = document.createElement('button'); c.textContent = '✕';
        c.className = (u.cross || 0) >= n ? 'on' : ''; c.title = 'بردن به پایین لیست؛ دوباره بزن تا برگردد';
        c.addEventListener('click', () => { if (u.cross) delete u.cross; else u.cross = n; saveOrg(); renderOrg(); });
        crosses.appendChild(c);
      });
      if (u.cross) row.classList.add('crossed');
      const ot = oFirst[k];
      if (ot && ot.ts) {
        const tm = document.createElement('div'); tm.className = 'otime' + (orgMeta.byTime && timeRank(k) === 0 ? ' now' : '');
        tm.textContent = '🕒 ' + new Date(ot.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        tm.title = 'اولین توییتش در روزی که بررسی شد (به ساعت سیستم تو)';
        nc.appendChild(tm);
      }
      row.append(dEl, av, nc, cnt, lamp, ...drawer('o:' + k, u, [lblS, stars, crosses, nb, lblO, x]));
      el.appendChild(row);
    });
  });

  // شمارنده زیر لیست: کل کاربران و کسانی که امروز سفید شده‌اند (با ریست شدن سفیدی، صفر می‌شود)
  const whiteToday = keys.filter(k => clickedToday(k)).length;
  const offN = keys.filter(k => isOff(k)).length;
  renderedDay = dayStr(new Date());
  $('orgCounter').innerHTML = `در لیست: <b>${keys.length}</b> نفر &nbsp;|&nbsp; امروز (سفید): <b>${whiteToday}</b> نفر` + (offN ? ` &nbsp;|&nbsp; خاموش: <b>${offN}</b>` : '');

  renderAuto();
  renderWeeks(wid, keys);
  renderOrgTools();
}

function renderWeeks(curWid, keys) {
  const weeks = new Set([curWid]);
  keys.forEach(k => {
    (orgMeta.users[k].clickDays || []).forEach(d => weeks.add(weekIdOfDay(d)));
    Object.values(orgIn[k] || {}).forEach(ts => weeks.add(weekId(ts)));
  });
  const list = Array.from(weeks).sort().reverse();
  const box = $('orgWeeks');
  const tops = Array.from(box.querySelectorAll('.wbody')).map(b => b.scrollTop);
  box.innerHTML = '';
  list.forEach(wid => {
    const isCur = wid === curWid;
    const open = ui.weekOpen[wid] !== undefined ? ui.weekOpen[wid] : isCur;
    const w = document.createElement('div'); w.className = 'week' + (open ? '' : ' collapsed');
    const head = document.createElement('div'); head.className = 'whead';
    const arrow = document.createElement('button'); arrow.className = 'arrow gray'; arrow.textContent = open ? '▼' : '◀';
    arrow.addEventListener('click', () => { ui.weekOpen[wid] = !open; saveUi(); });
    const t = document.createElement('span'); t.className = 't';
    t.textContent = (isCur ? 'این هفته' : 'هفته') + ' — از ' + fa(wid);
    const del = document.createElement('button'); del.className = 'red fixed'; del.textContent = 'حذف';
    del.disabled = isCur;
    del.title = isCur ? 'بعد از پایان هفته قابل حذف است' : 'حذف سوابق این هفته';
    del.addEventListener('click', () => {
      if (!confirm('سوابق این هفته حذف شود؟')) return;
      keys.forEach(k => {
        const u = orgMeta.users[k];
        u.clickDays = (u.clickDays || []).filter(d => weekIdOfDay(d) !== wid);
        u.whiteDays = (u.whiteDays || []).filter(d => weekIdOfDay(d) !== wid);
        if (orgIn[k]) Object.keys(orgIn[k]).forEach(p => { if (weekId(orgIn[k][p]) === wid) delete orgIn[k][p]; });
      });
      chrome.storage.local.set({ xec_org_meta: orgMeta, xec_org_in: orgIn });
    });
    head.append(arrow, t, del);
    const body = document.createElement('div'); body.className = 'wbody';
    const rows = keys.map(k => ({ k, mine: mineCount(k, wid), their: theirCount(k, wid) })).filter(r => r.mine || r.their)
      .sort((a, b) => (b.mine + b.their) - (a.mine + a.their) || b.their - a.their); // بیشترین تعامل اول
    if (!rows.length) body.innerHTML = '<div class="empty">سابقه‌ای نیست</div>';
    rows.forEach(r => {
      const d = document.createElement('div'); d.className = 'wrow';
      const n = document.createElement('span'); n.textContent = '@' + orgMeta.users[r.k].name;
      const c = document.createElement('span'); c.textContent = `من: ${r.mine} | او: ${r.their}`;
      d.append(n, c); body.appendChild(d);
    });
    w.append(head, body);
    box.appendChild(w);
  });
  Array.from(box.querySelectorAll('.wbody')).forEach((b, i) => { if (tops[i]) b.scrollTop = tops[i]; });
}

// ---------- render: Gemini و تب‌ها ----------
function renderGem() {
  $('gemBody').hidden = !!ui.gemCollapsed;
  $('gemArrow').textContent = ui.gemCollapsed ? '◀' : '▼';
  if (document.activeElement !== $('gemKey')) $('gemKey').value = gem.key || '';
  if (document.activeElement !== $('gemModel')) $('gemModel').value = gem.model || '';
  $('gemAuto').checked = gem.auto !== false;
  $('orgGemAuto').checked = gem.auto !== false;
  if (document.activeElement !== $('gemRules')) $('gemRules').value = gem.rules || '';
}
function renderTabs() {
  if (ui.tab === 'non2') ui.tab = 'non';
  $('tabS').classList.toggle('on', ui.tab === 's');
  $('tabLinks').classList.toggle('on', ui.tab === 'links');
  $('tabNon').classList.toggle('on', ui.tab === 'non');
  $('tabOrg').classList.toggle('on', ui.tab === 'org');
  $('paneS').hidden = ui.tab !== 's';
  $('paneLinks').hidden = ui.tab !== 'links';
  $('paneNon').hidden = ui.tab !== 'non';
  $('paneOrg').hidden = ui.tab !== 'org';
  $('tabBridge').classList.toggle('on', ui.tab === 'bridge');
  $('paneBridge').hidden = ui.tab !== 'bridge';
}

// بخش‌های کشویی: وضعیت باز/بسته هر کدام در ui.fold ذخیره می‌شود (پیش‌فرض: بسته)
function bindFold(det, key) {
  if (!det || det.dataset.bound === key) return;
  det.dataset.bound = key;
  det.open = !!(ui.fold && ui.fold[key]);
  det.addEventListener('toggle', () => {
    ui.fold = ui.fold || {};
    if (!!ui.fold[key] === det.open) return;
    ui.fold[key] = det.open;
    saveUi();
  });
}
function syncFolds() {
  [['foldS', 'S'], ['foldOrg', 'org'], ['foldScanAll', 'scanall'], ['foldTo', 'to'], ['foldDebt', 'debt'], ['foldSug', 'sug'], ['foldRep', 'rep'], ['foldMaint', 'maint'], ['foldOrgSet', 'orgset']].forEach(([id, key]) => {
    const det = $(id); if (!det) return;
    bindFold(det, key);
    const want = !!(ui.fold && ui.fold[key]);
    if (det.open !== want) det.open = want;
  });
}

function applyTranslatorOnly() {
  const on = !!settings.translatorOnly;
  document.body.classList.toggle('to-only', on || !!settings.offPage);
  $('offPage').checked = !!settings.offPage;
  $('offHint').textContent = settings.offPage ? 'فعال است: متن را روی X انتخاب کن، راست‌کلیک و «ترجمه/خلاصه با Gemini (پنجره‌ی جدا)» را بزن، یا Alt+T و چسباندن. صفحه‌های بازِ X را یک‌بار Refresh کن تا اسکریپت قبلی از آن‌ها برود. بقیه‌ی بخش‌های اکستنشن تا خاموش کردن این تیک کار نمی‌کنند.' : '';
  $('translatorOnly').checked = on;
  $('toHint').hidden = !on;
  $('toTag').textContent = on ? 'فقط مترجم: روشن' : '';
  $('toAssistRow').hidden = !on;
  $('toAssist').checked = settings.assist !== false;
  $('countInTo').checked = settings.countInTranslator !== false;
  $('spaceTrigger').checked = !!settings.spaceTrigger;
  $('onDemandInject').checked = !!settings.onDemandInject;
  $('onDemandInject').disabled = !settings.spaceTrigger;
  const eff = !!(settings.translatorOnly && settings.spaceTrigger && settings.onDemandInject);
  $('odHint').textContent = eff ? 'فعال است: اسکریپت اکستنشن روی صفحه‌های X بارگذاری نمی‌شود و فقط با Alt+T تزریق می‌شود (میانبر را از chrome://extensions/shortcuts می‌توانی عوض کنی). صفحه‌های بازِ X را یک‌بار Refresh کن.'
    : (settings.onDemandInject ? 'ذخیره شد، ولی فقط وقتی اثر می‌کند که «حالت فقط مترجم» و تیک Space هر دو روشن باشند. تا آن موقع اسکریپت مثل همیشه بارگذاری می‌شود تا بخش‌های دیگر اکستنشن کار کنند.' : '');
}
function renderAll() {
  applyTranslatorOnly();
  syncFolds();
  renderGem();
  renderTabs();
  renderS();
  renderLinks();
  renderSessions();
  renderOrg();
  renderBridge();
}

// ---------- پوشه «پل من» ----------
// فعلاً: ساخت نشست برای هر دوست (نام نشست = یوزرنیم X) و نگه‌داری دو رمز. اتصال به سرور (دیدن لیست ارگانیک طرف مقابل،
// قفل رمز روی یک دستگاه، هشدار استفاده‌ی هم‌زمان) در مرحله‌ی بعد اضافه می‌شود.
let bridge = { sessions: [] };
let bridgeShown = '';
const saveBridge = () => chrome.storage.local.set({ xec_bridge: bridge });
function brParseUser(t) {
  const x = String(t || '').trim();
  const m = x.match(/(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})(?:[\/?#]|$)/i) || x.match(/^@?([A-Za-z0-9_]{1,15})$/);
  return m ? m[1] : '';
}
function brNewCode() { // ۱۲ نویسه‌ی تصادفی، بدون حروف و اعداد شبیه هم (O/0 و I/1)
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(12); crypto.getRandomValues(b);
  let r = ''; b.forEach((x, i) => { r += A[x % A.length]; if (i % 4 === 3 && i < 11) r += '-'; });
  return r;
}
function brCopy(text, btn) {
  const done = () => { const o = btn.textContent; btn.textContent = 'کپی شد ✓'; setTimeout(() => { btn.textContent = o; }, 1200); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
  else { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
}
function brCard(se) {
  const d = document.createElement('details'); d.className = 'fold';
  d.innerHTML = `<summary><span class="brname"></span><span class="tag brst"></span></summary>
  <div class="foldbody">
    <div class="box">
      <h3>رمز من برای او <span class="n">(او با این رمز لیست ارگانیک من را می‌بیند)</span></h3>
      <input type="text" class="brMine" readonly style="direction:ltr;text-align:left">
      <div class="row"><button class="brCopy gray">کپی رمز</button><button class="brNew orange">رمز جدید</button></div>
    </div>
    <div class="box">
      <h3>رمز او برای من <span class="n">(رمزی که دوستم به من داده)</span></h3>
      <input type="password" class="brTheirs" placeholder="رمزی که دوستم داده را اینجا بزن" style="direction:ltr;text-align:left">
      <div class="row"><button class="brShow gray">نمایش</button><button class="brSave">ذخیره</button></div>
      <div class="hint brSaved"></div>
    </div>
    <div class="box">
      <h3>لیست ارگانیک او</h3>
      <div class="empty">هنوز به سرور وصل نیست؛ بعد از راه‌اندازی سرور، لیست او همین‌جا با تیک‌های «افزودن به لیست من» نمایش داده می‌شود.</div>
    </div>
    <div class="row"><button class="brDel red">حذف این نشست</button></div>
  </div>`;
  q(d, '.brname').textContent = '@' + se.user;
  q(d, '.brst').textContent = se.theirs ? 'رمز او ثبت شده' : 'رمز او هنوز وارد نشده';
  q(d, '.brMine').value = se.mine;
  const inp = q(d, '.brTheirs'); inp.value = se.theirs || '';
  q(d, '.brCopy').onclick = e => brCopy(se.mine, e.currentTarget);
  q(d, '.brNew').onclick = () => {
    if (!confirm('رمز جدید ساخته شود؟ رمز قبلی دیگر معتبر نخواهد بود و باید رمز جدید را دوباره به دوستت بدهی.')) return;
    se.mine = brNewCode(); saveBridge();
  };
  q(d, '.brShow').onclick = e => { const on = inp.type === 'password'; inp.type = on ? 'text' : 'password'; e.currentTarget.textContent = on ? 'پنهان' : 'نمایش'; };
  q(d, '.brSave').onclick = () => { se.theirs = inp.value.trim(); saveBridge(); q(d, '.brSaved').textContent = se.theirs ? 'ذخیره شد.' : 'رمز پاک شد.'; };
  q(d, '.brDel').onclick = () => {
    if (!confirm('نشست @' + se.user + ' حذف شود؟')) return;
    bridge.sessions = bridge.sessions.filter(x => x.id !== se.id); saveBridge();
  };
  bindFold(d, 'br:' + se.id);
  return d;
}
// کاربری که هم تیک اسمارت (S) و هم هر سه ستاره‌اش فعال است، هرگز در پل به اشتراک گذاشته نمی‌شود (نه من برای او، نه او برای من).
// هر طرف قبل از ارسال لیستش به سرور، همین فیلتر را روی لیست خودش اعمال می‌کند؛ پس این کاربران اصلاً از مرورگر خودش بیرون نمی‌روند.
const brIsPrivate = u => { const st = u.stars || [!!u.star, false, false]; return !!u.smart && st.length >= 3 && st[0] && st[1] && st[2]; };
function bridgeShareable() { // یوزرنیم‌های قابل اشتراک از لیست ارگانیک من
  return Object.keys(orgMeta.users || {}).filter(k => !brIsPrivate(orgMeta.users[k])).map(k => orgMeta.users[k].name);
}
function renderBridgeShare() {
  const el = $('brShareInfo'); if (!el) return;
  const all = Object.keys(orgMeta.users || {}).length;
  const ok = bridgeShareable().length;
  el.textContent = all ? `${ok} کاربر از ${all} کاربر لیست ارگانیک قابل اشتراک است؛ ${all - ok} کاربر (اسمارت و ۳ ستاره) مخفی می‌ماند.` : 'لیست ارگانیک خالی است.';
}
function renderBridge() {
  renderBridgeShare();
  const box = $('brList'); if (!box) return;
  const sig = JSON.stringify(bridge.sessions);
  if (sig === bridgeShown) return; // تغییری نکرده؛ دوباره ساخته نمی‌شود (تا چیزی که تایپ می‌کنی نپرد)
  bridgeShown = sig;
  box.textContent = '';
  if (!bridge.sessions.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'هنوز نشستی نساخته‌ای.'; box.appendChild(e); return; }
  bridge.sessions.forEach(se => box.appendChild(brCard(se)));
}
function brAddSession() {
  const msg = $('brMsg');
  const user = brParseUser($('brUser').value);
  if (!user) { msg.textContent = 'یوزرنیم معتبر نیست (فقط حروف انگلیسی، عدد و _ تا ۱۵ نویسه).'; return; }
  if (bridge.sessions.some(x => x.user.toLowerCase() === user.toLowerCase())) { msg.textContent = 'برای @' + user + ' از قبل نشست ساخته‌ای.'; return; }
  const se = { id: newId(), user, mine: brNewCode(), theirs: '', created: Date.now() };
  bridge.sessions.unshift(se);
  ui.fold = ui.fold || {}; ui.fold['br:' + se.id] = true; // نشست تازه باز نمایش داده می‌شود
  $('brUser').value = ''; msg.textContent = 'نشست @' + user + ' ساخته شد.';
  saveBridge(); saveUi();
}
$('brAdd').onclick = brAddSession;
$('brUser').addEventListener('keydown', e => { if (e.key === 'Enter') brAddSession(); });

// ---------- ساخت خودکار نشست برای تویت جدید من ----------
// content.js وقتی پروفایل خودم باز است و تویت تازه‌ام را می‌بیند، آن را در xec_newposts می‌گذارد؛ اینجا برایش نشست ساخته می‌شود.
// اگر پنل بسته باشد، نشست‌ها بعد از باز شدن پنل ساخته می‌شوند.
const autoSessDone = new Set();
const nameFromText = t => {
  const w = String(t || '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 3).join(' ');
  return w ? w.slice(0, 40) : 'تویت جدید';
};
function consumeNewPosts(posts) {
  chrome.storage.local.remove('xec_newposts');
  if (settings.autoSess === false || settings.translatorOnly) return;
  const known = new Set(order.map(sid => S[sid] && S[sid].meta && S[sid].meta.target && S[sid].meta.target.id).filter(Boolean));
  const out = {};
  const names = [];
  posts.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0)).forEach(p => {
    if (!p || !p.id || autoSessDone.has(p.id) || known.has(p.id)) return;
    autoSessDone.add(p.id);
    const sid = newId(); counter++; order.unshift(sid);
    const meta = defMeta(counter);
    meta.name = nameFromText(p.text);
    meta.me = cleanUser(p.me || '');
    meta.target = { id: p.id, url: p.url };
    out[K.meta(sid)] = meta; out[K.seen(sid)] = {};
    names.push(meta.name);
  });
  const msg = $('autoSessMsg');
  if (names.length) {
    out[K.index] = idxObj();
    chrome.storage.local.set(out);
    if (msg) { msg.style.color = '#7ee787'; msg.textContent = `نشست خودکار ساخته شد: «${names.join('»، «')}» (${new Date().toLocaleTimeString('fa-IR')})`; }
  }
}
// دکمه‌ی دستی: اگر تب فعلی پروفایل خودم است همان‌جا چک می‌کند؛ وگرنه پروفایل را در تب جدید باز می‌کند، چک می‌کند و تب را می‌بندد
function waitTabComplete(tabId, ms) {
  return new Promise(resolve => {
    let fin = false;
    const done = v => { if (fin) return; fin = true; chrome.tabs.onUpdated.removeListener(lis); clearTimeout(tm); resolve(v); };
    const lis = (id, info) => { if (id === tabId && info.status === 'complete') done(true); };
    chrome.tabs.onUpdated.addListener(lis);
    const tm = setTimeout(() => done(false), ms || 25000);
    chrome.tabs.get(tabId, t => { if (!chrome.runtime.lastError && t && t.status === 'complete') done(true); });
  });
}
function askScanOwn(tabId) {
  return new Promise(resolve => {
    const msg = { type: 'scanOwnPosts' };
    chrome.tabs.sendMessage(tabId, msg, res => {
      if (chrome.runtime.lastError || !res) {
        chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
          .then(() => setTimeout(() => chrome.tabs.sendMessage(tabId, msg, r2 => { void chrome.runtime.lastError; resolve(r2 || null); }), 500))
          .catch(() => resolve(null));
        return;
      }
      resolve(res);
    });
  });
}
$('autoSessNow').onclick = async () => {
  const btn = $('autoSessNow'), msg = $('autoSessMsg');
  const say = (t, ok) => { msg.style.color = ok ? '#7ee787' : '#ff8a8a'; msg.textContent = t; };
  btn.disabled = true;
  let opened = null;
  try {
    const my = ((await chrome.storage.local.get('xec_my_handle')).xec_my_handle || '').trim();
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    let path = '';
    try { const u = new URL((tab && tab.url) || ''); if (/(^|\.)(x|twitter)\.com$/i.test(u.hostname)) path = u.pathname.replace(/\/+$/, ''); } catch (e) {}
    let tabId = null;
    if (my && path.toLowerCase() === '/' + my.toLowerCase()) tabId = tab.id;
    else if (my) {
      say('در حال باز کردن پروفایل خودت…', true);
      opened = await chrome.tabs.create({ url: 'https://x.com/' + my, active: true });
      await waitTabComplete(opened.id, 25000);
      tabId = opened.id;
    } else { say('هنوز یوزرنیم حسابت شناسایی نشده؛ یک بار صفحه‌ی X را باز کن (و Refresh بزن) و دوباره امتحان کن.', false); return; }
    say('در حال بررسی تویت‌های پروفایل…', true);
    const res = await askScanOwn(tabId);
    if (!res) say('ارتباط با صفحه برقرار نشد؛ صفحه‌ی X را Refresh کن و دوباره امتحان کن.', false);
    else if (!res.ok) say('این تب پروفایل خودت نیست یا هنوز بارگذاری نشده است.', false);
    else if (!res.count) say('تویت جدیدی پیدا نشد (فقط تویت‌های بعد از روشن شدن قابلیت، یا ۲۴ ساعت اخیر، و بدون ریپست و سنجاق).', true);
    else say(`${res.count} تویت جدید پیدا شد؛ نشستش ساخته می‌شود.`, true);
  } catch (e) {
    say('خطا: ' + ((e && e.message) || e), false);
  } finally {
    if (opened && opened.id != null) chrome.tabs.remove(opened.id, () => { void chrome.runtime.lastError; });
    btn.disabled = false;
  }
};
$('autoSessToggle').addEventListener('change', e => {
  settings.autoSess = e.target.checked;
  if (settings.autoSess) settings.autoSessSince = Date.now(); // تویت‌های قدیمی دوباره ساخته نشوند
  chrome.storage.local.set({ xec_settings: settings });
});

// حالت فقط مترجم: همه‌ی بخش‌های دیگر (در پنل و در صفحه‌ی X) خاموش می‌شوند؛ کارهای در حال اجرا هم متوقف می‌شوند
$('offPage').addEventListener('change', e => {
  settings.offPage = e.target.checked;
  if (settings.offPage) { // کارهای در حال اجرا که به صفحه‌ی X وابسته‌اند متوقف می‌شوند
    if (auto.running) auto.stop = true;
    if (typeof scanAll !== 'undefined' && scanAll.running) scanAll.stop = true;
    if (runningSid) toTab(runningSid, { type: 'stopScroll' }, () => { runningSid = null; renderAll(); });
  }
  applyTranslatorOnly();
  chrome.storage.local.set({ xec_settings: settings });
});
$('openTrWin').onclick = () => chrome.runtime.sendMessage({ type: 'xec-open-translate' }, res => { void chrome.runtime.lastError; if (res && !res.ok) alert('باز کردن پنجره ممکن نشد: ' + res.error); });
$('translatorOnly').addEventListener('change', e => {
  settings.translatorOnly = e.target.checked;
  if (settings.translatorOnly) {
    if (auto.running) auto.stop = true;
    if (typeof scanAll !== 'undefined' && scanAll.running) scanAll.stop = true;
    if (runningSid) toTab(runningSid, { type: 'stopScroll' }, () => { runningSid = null; renderAll(); });
  }
  applyTranslatorOnly();
  chrome.storage.local.set({ xec_settings: settings });
});
$('countInTo').addEventListener('change', e => { settings.countInTranslator = e.target.checked; chrome.storage.local.set({ xec_settings: settings }); });
$('spaceTrigger').addEventListener('change', e => { settings.spaceTrigger = e.target.checked; chrome.storage.local.set({ xec_settings: settings }); });
$('onDemandInject').addEventListener('change', e => { settings.onDemandInject = e.target.checked; applyTranslatorOnly(); chrome.storage.local.set({ xec_settings: settings }); });
$('toAssist').addEventListener('change', e => {
  settings.assist = e.target.checked;
  $('assistToggle').checked = e.target.checked;
  chrome.storage.local.set({ xec_settings: settings });
});

// ---------- ابزارهای پوشه ارگانیک: بدهی تعامل، پیشنهاد، گزارش هفتگی، آرشیو، پشتیبان‌گیری ----------
const lastMineDay = k => { const d = ((orgMeta.users[k] || {}).clickDays || []).slice().sort(); return d.length ? d[d.length - 1] : ''; };
const agoText = ts => { const d = Math.floor((Date.now() - ts) / DAY); return d <= 0 ? 'امروز' : d + ' روز پیش'; };
function orgPass(k, wid) { // جستجو و فیلترهای لیست ارگانیک
  const u = orgMeta.users[k];
  if (orgQuery && !u.name.toLowerCase().includes(orgQuery)) return false;
  const f = orgFilter;
  if (f.lamp) { const v = followsOf(k); if ((v === true ? 'l2' : v === false ? 'l0' : 'lu') !== f.lamp) return false; }
  if (f.type === 'smart' && !u.smart) return false;
  if (f.type === 'star' && starLevel(u) === 0) return false;
  if (f.type === 'nostar' && starLevel(u) > 0) return false;
  if (f.last) { const ts = lastCommentTs(k); const d = ts ? (Date.now() - ts) / DAY : Infinity; if (f.last === 'old' ? d <= 30 : d > +f.last) return false; }
  return true;
}
[['fLamp', 'lamp'], ['fType', 'type'], ['fLast', 'last']].forEach(([id, key]) => $(id).addEventListener('change', e => { orgFilter[key] = e.target.value; renderOrg(); }));

function miniRow(k, u, why, btns) { // یک سطر کوچک: اواتار، یوزرنیم (باز می‌شود)، توضیح، دکمه‌ها
  const row = document.createElement('div'); row.className = 'mini';
  const av = avatars[k] ? Object.assign(document.createElement('img'), { src: avatars[k], alt: '' }) : document.createElement('span');
  av.className = 'av';
  const tx = document.createElement('div'); tx.className = 'tx';
  const a = document.createElement('a'); a.href = 'https://x.com/' + u.name; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '@' + u.name;
  if (orgMeta.users[k]) a.addEventListener('click', ev => { ev.preventDefault(); if (!u.off) openUser(u.name, true); });
  const w = document.createElement('div'); w.className = 'why'; w.textContent = why;
  tx.append(a, w);
  if (u.note) { const n = document.createElement('div'); n.className = 'why'; n.style.color = '#ff9f43'; n.textContent = '✎ ' + u.note; tx.appendChild(n); }
  row.append(av, tx);
  (btns || []).forEach(b => row.appendChild(b));
  return row;
}
const miniBtn = (text, cls, fn) => { const b = document.createElement('button'); b.className = cls || 'gray'; b.textContent = text; b.addEventListener('click', fn); return b; };

// ۱) بدهی تعامل
function debtCompute() {
  const today = dayStr(new Date());
  const pending = [];
  Object.keys(orgMeta.users).forEach(k => {
    const u = orgMeta.users[k];
    if (u.off || u.debtSkip === today || clickedToday(k)) return; // debtSkip = امروز با ✕ از بدهی برداشتم
    const lt = lastCommentTs(k); if (!lt) return;
    const mine = lastMineDay(k);
    if (mine && mine >= dayStr(new Date(lt))) return; // بعد از آخرین کامنتش به او تعامل کرده‌ام
    pending.push({ k, u, lt, tier: tierOf(k) });
  });
  pending.sort((a, b) => a.tier - b.tier || b.lt - a.lt);
  let snap = orgMeta.debtSnap, changed = false;
  if (!snap || snap.day !== today) { snap = orgMeta.debtSnap = { day: today, ids: [] }; changed = true; }
  pending.forEach(p => { if (!snap.ids.includes(p.k)) { snap.ids.push(p.k); changed = true; } });
  if (changed && Object.keys(orgMeta.users).length) saveOrg();
  const pend = new Set(pending.map(p => p.k));
  const ids = snap.ids.filter(k => orgMeta.users[k] && orgMeta.users[k].debtSkip !== today);
  return { pending, total: ids.length, done: ids.filter(k => !pend.has(k)).length };
}
function renderDebt() {
  const d = debtCompute();
  $('debtTag').textContent = d.pending.length ? d.pending.length + ' نفر' : '';
  $('debtBar').style.width = (d.total ? Math.round(d.done / d.total * 100) : 100) + '%';
  $('debtProg').textContent = d.total ? `امروز ${d.done} از ${d.total} نفر انجام شد` + (d.pending.length ? ` — ${d.pending.length} نفر مانده` : ' ✓') : 'امروز بدهی تعاملی نیست ✓';
  fill($('debtList'), el => {
    if (!d.pending.length) { el.innerHTML = '<div class="empty">کسی منتظر تعامل تو نیست.</div>'; return; }
    d.pending.slice(0, 25).forEach(p => {
      const lv = starLevel(p.u);
      const row = miniRow(p.k, p.u, 'آخرین کامنت او: ' + agoText(p.lt) + (p.u.smart ? ' | S' : '') + (lv ? ' | ' + '★'.repeat(lv) : ''), []);
      // چراغ فالو: سبز = فالورم است، قرمز = نیست، خاکستری = هنوز بررسی نشده
      const fol = followsOf(p.k), lamp = document.createElement('span');
      lamp.className = 'lamp ' + (fol === true ? 'l2' : fol === false ? 'l0' : 'lu');
      lamp.title = fol === true ? 'مرا فالو دارد' : fol === false ? 'مرا فالو ندارد' : 'هنوز بررسی نشده؛ پروفایلش را باز کن';
      lamp.style.flex = 'none';
      row.prepend(lamp);
      const del = document.createElement('button'); del.textContent = '✕'; del.title = 'برداشتن از بدهی امروز (در لیست می‌ماند)';
      del.style.cssText = 'background:#8b1d1d;color:#fff';
      del.addEventListener('click', () => { p.u.debtSkip = dayStr(new Date()); saveOrg(); renderDebt(); });
      row.appendChild(del);
      el.appendChild(row);
    });
    if (d.pending.length > 25) { const m = document.createElement('div'); m.className = 'empty'; m.textContent = `و ${d.pending.length - 25} نفر دیگر (پایین‌تر در اولویت)`; el.appendChild(m); }
  });
}

// ۵) پیشنهاد افراد جدید
function suggestions() {
  const cnt = {};
  const meOrg = (orgMeta.me || '').toLowerCase();
  order.forEach(sid => {
    const { meta, seen } = S[sid]; const meS = (meta.me || '').toLowerCase();
    Object.keys(seen).forEach(k => {
      if (k === meS || k === meOrg || orgMeta.users[k] || (orgMeta.removed || {})[k] || (orgMeta.archived || {})[k] || (orgMeta.dismissed || {})[k]) return;
      const e = entry(sid, k);
      if (e.status === 'spam') return;
      const c = cnt[k] || (cnt[k] = { name: e.name, org: 0, eng: 0 });
      if (e.status === 'organic') c.org++; else if (e.status === 'engaged') c.eng++;
    });
  });
  const out = [];
  Object.keys(cnt).forEach(k => {
    const c = cnt[k];
    if (c.org >= 1) out.push({ k, name: c.name, why: `ارگانیک در ${c.org} پست`, score: 100 + c.org * 10 + c.eng });
    else if (c.eng >= 3) out.push({ k, name: c.name, why: `غیرارگانیک، ولی در ${c.eng} پست حاضر بوده`, score: c.eng });
  });
  return out.sort((a, b) => b.score - a.score);
}
function renderSug() {
  const list = suggestions();
  $('sugTag').textContent = list.length ? list.length + ' نفر' : '';
  $('orgAutoAdd').checked = orgMeta.autoAdd !== false;
  fill($('sugList'), el => {
    if (!list.length) { el.innerHTML = '<div class="empty">پیشنهاد تازه‌ای نیست.</div>'; return; }
    list.slice(0, 30).forEach(sg => {
      const u = { name: sg.name };
      el.appendChild(miniRow(sg.k, u, sg.why, [
        miniBtn('افزودن', 'green', () => { orgMeta.users[sg.k] = { name: sg.name, added: Date.now(), smart: false, stars: [false, false, false], clickDays: [] }; saveOrg(); }),
        miniBtn('نادیده', 'gray', () => { orgMeta.dismissed = orgMeta.dismissed || {}; orgMeta.dismissed[sg.k] = true; saveOrg(); })
      ]));
    });
  });
}
$('orgAutoAdd').addEventListener('change', e => { orgMeta.autoAdd = e.target.checked; saveOrg(); });

// ۴) گزارش هفتگی
function buildWeekly() {
  const now = Date.now(), ws = weekStartOf(now).getTime();
  const cnt = (k, a, b) => Object.values(orgIn[k] || {}).filter(ts => ts >= a && ts < b).length;
  const rows = Object.keys(orgMeta.users).map(k => {
    const ts = Object.values(orgIn[k] || {});
    return { k, name: orgMeta.users[k].name, last: cnt(k, ws - 7 * DAY, ws), cur: cnt(k, ws, now + 1), prev: cnt(k, ws - 21 * DAY, ws - 7 * DAY), first: ts.length ? Math.min.apply(null, ts) : 0 };
  });
  const lastWid = weekId(ws - 1);
  const theirLast = rows.reduce((n, r) => n + r.last, 0);
  const mineLast = Object.keys(orgMeta.users).reduce((n, k) => n + mineCount(k, lastWid), 0);
  const top = rows.filter(r => r.last > 0).sort((a, b) => b.last - a.last).slice(0, 5);
  const fresh = rows.filter(r => r.last + r.cur > 0 && r.prev === 0 && r.first >= ws - 7 * DAY);
  const gone = rows.filter(r => r.last === 0 && r.cur === 0 && r.prev > 0);
  const posts = {};
  Object.keys(orgMeta.users).forEach(k => { Object.keys(orgIn[k] || {}).forEach(pid => { if (orgIn[k][pid] >= now - 14 * DAY) (posts[pid] = posts[pid] || new Set()).add(k); }); });
  const topPosts = Object.keys(posts).map(id => ({ id, n: posts[id].size })).sort((a, b) => b.n - a.n).slice(0, 3);
  const fa = ts => new Date(ts).toLocaleDateString('fa-IR');
  return { range: `${fa(ws - 7 * DAY)} تا ${fa(ws - DAY)}`, theirLast, mineLast, top, fresh, gone, topPosts, me: orgMeta.me || 'i' };
}
function renderWeekly() {
  const r = buildWeekly(), box = $('repBody');
  box.textContent = '';
  const line = (label, nodes) => { const p = document.createElement('p'); const b = document.createElement('b'); b.textContent = label; p.appendChild(b); nodes.forEach(n => p.appendChild(typeof n === 'string' ? document.createTextNode(n) : n)); box.appendChild(p); };
  const link = (name, extra) => { const a = document.createElement('a'); a.href = 'https://x.com/' + name; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '@' + name + (extra ? ' (' + extra + ')' : ''); return a; };
  const join = (arr, fn) => { const out = []; arr.forEach((x, i) => { if (i) out.push('، '); out.push(fn(x)); }); return out.length ? out : ['—']; };
  line('هفته‌ی گذشته: ', [r.range]);
  line('تعامل: ', [`کامنت‌های او برای من ${r.theirLast} | تعامل من با آن‌ها ${r.mineLast}`]);
  line('پرتعامل‌ترین‌ها: ', join(r.top, x => link(x.name, x.last)));
  line('تازه فعال شده‌ها: ', join(r.fresh, x => link(x.name)));
  line('ناپدید شده‌ها (قبلاً فعال، حالا ساکت): ', join(r.gone, x => link(x.name)));
  line('پست‌هایی که بیشترین تعامل ارگانیک گرفتند (۱۴ روز اخیر): ', join(r.topPosts, p => { const a = document.createElement('a'); a.href = `https://x.com/${r.me}/status/${p.id}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `پست …${p.id.slice(-6)} (${p.n} نفر)`; return a; }));
}
$('repCopy').onclick = () => {
  const r = buildWeekly();
  const names = (arr, f) => arr.length ? arr.map(f).join('، ') : '—';
  const text = [`گزارش هفتگی (${r.range})`, `کامنت‌های او برای من: ${r.theirLast} | تعامل من: ${r.mineLast}`,
    'پرتعامل‌ترین‌ها: ' + names(r.top, x => `@${x.name} (${x.last})`), 'تازه فعال شده‌ها: ' + names(r.fresh, x => '@' + x.name),
    'ناپدید شده‌ها: ' + names(r.gone, x => '@' + x.name),
    'پست‌های پرتعامل: ' + names(r.topPosts, p => `https://x.com/${r.me}/status/${p.id} (${p.n} نفر)`)].join('\n');
  navigator.clipboard.writeText(text).then(() => { const b = $('repCopy'), o = b.textContent; b.textContent = 'کپی شد ✓'; setTimeout(() => { b.textContent = o; }, 1200); }, () => {});
};
function renderWeeklySafe() { try { renderWeekly(); } catch (e) { $('repBody').textContent = 'خطا در ساخت گزارش'; } }

// ۶) آرشیو کاربران ساکت
function archiveCandidates() {
  const days = orgMeta.archiveDays || 60, now = Date.now();
  return Object.keys(orgMeta.users).filter(k => {
    const u = orgMeta.users[k];
    if (now - (u.added || now) < days * DAY) return false;
    const lt = lastCommentTs(k); if (lt && now - lt < days * DAY) return false;
    const lm = lastMineDay(k); if (lm && now - new Date(lm + 'T00:00:00').getTime() < days * DAY) return false;
    return true;
  });
}
function archiveUsers(keys) {
  orgMeta.archived = orgMeta.archived || {};
  keys.forEach(k => { orgMeta.archived[k] = { user: orgMeta.users[k], orgIn: orgIn[k] || {}, at: Date.now() }; delete orgMeta.users[k]; delete orgIn[k]; });
  orgMeta.order = (orgMeta.order || []).filter(k => orgMeta.users[k]);
  chrome.storage.local.set({ xec_org_meta: orgMeta, xec_org_in: orgIn });
}
function restoreUser(k) {
  const a = (orgMeta.archived || {})[k]; if (!a) return;
  orgMeta.users[k] = a.user; if (a.orgIn && Object.keys(a.orgIn).length) orgIn[k] = a.orgIn;
  delete orgMeta.archived[k];
  chrome.storage.local.set({ xec_org_meta: orgMeta, xec_org_in: orgIn });
}
function orgDaily() { // روزی یک بار: آرشیو خودکار کاربران ساکت
  const today = dayStr(new Date());
  if (orgMeta.maintDay === today || !Object.keys(orgMeta.users || {}).length) return;
  orgMeta.maintDay = today;
  if (orgMeta.autoArchive !== false) { const c = archiveCandidates(); orgMeta.lastArchive = { day: today, n: c.length }; if (c.length) { archiveUsers(c); return; } }
  saveOrg();
}
function renderMaint() {
  $('arcAuto').checked = orgMeta.autoArchive !== false;
  const dEl = $('arcDays'); if (document.activeElement !== dEl) dEl.value = orgMeta.archiveDays || 60;
  const arch = orgMeta.archived || {}, ks = Object.keys(arch).sort((a, b) => arch[b].at - arch[a].at);
  $('arcCount').textContent = ks.length ? '(' + ks.length + ' نفر در آرشیو)' : '';
  $('arcHint').textContent = `الان ${archiveCandidates().length} نفر ساکت‌اند.` + (orgMeta.lastArchive && orgMeta.lastArchive.n ? ` آخرین آرشیو خودکار: ${orgMeta.lastArchive.n} نفر (${orgMeta.lastArchive.day}).` : '');
  fill($('arcList'), el => {
    if (!ks.length) { el.innerHTML = '<div class="empty">آرشیو خالی است.</div>'; return; }
    ks.forEach(k => el.appendChild(miniRow(k, arch[k].user, 'آرشیو: ' + agoText(arch[k].at), [miniBtn('بازگرداندن', 'gray', () => restoreUser(k))])));
  });
  $('bkEnabled').checked = bk.enabled !== false;
  $('bkFallback').checked = bk.fallback !== false;
  refreshBkDir();
  const f = $('bkFolder'); if (document.activeElement !== f) f.value = bk.folder || 'XEC-Backup';
  $('bkStatus').textContent = bk.lastStatus ? ((bk.lastOk === false ? '⚠ ' : '✓ ') + bk.lastStatus + (bk.last ? ' — ' + new Date(bk.last).toLocaleString('fa-IR') : '')) : 'هنوز پشتیبانی گرفته نشده؛ پشتیبان خودکار بعدی ساعت ۱۰ صبح است.';
}
$('arcAuto').addEventListener('change', e => { orgMeta.autoArchive = e.target.checked; saveOrg(); });
$('arcDays').addEventListener('change', e => { orgMeta.archiveDays = Math.min(365, Math.max(14, parseInt(e.target.value, 10) || 60)); saveOrg(); });
$('arcNow').onclick = () => {
  const c = archiveCandidates();
  if (!c.length) { alert('کاربر ساکتی پیدا نشد.'); return; }
  if (!confirm(`${c.length} نفر به آرشیو بروند؟ (سوابقشان نگه داشته می‌شود و می‌توانی برگردانی.)`)) return;
  archiveUsers(c);
};

// ۶) پشتیبان‌گیری
const saveBk = patch => chrome.storage.local.get('xec_backup', r => chrome.storage.local.set({ xec_backup: Object.assign({}, r.xec_backup || {}, patch) }));
$('bkEnabled').addEventListener('change', e => saveBk({ enabled: e.target.checked }));
$('bkFolder').addEventListener('change', e => saveBk({ folder: e.target.value.trim() || 'XEC-Backup' }));
async function refreshBkDir() { // نام پوشه‌ی انتخاب‌شده و وضعیت دسترسی (کروم مسیر کامل را نمی‌دهد)
  try {
    const h = await xecGetDirHandle();
    $('bkDirName').value = h ? h.name : '';
    $('bkClear').disabled = !h;
    const perm = h ? await xecDirPermission(h, false) : null;
    $('bkGrant').hidden = !(h && perm !== 'granted');
    $('bkDirHint').textContent = !h ? '' : perm === 'granted'
      ? 'دسترسی فعال است؛ پشتیبان روزانه بی‌صدا در همین پوشه نوشته می‌شود.'
      : 'کروم برای نوشتن در این پوشه دوباره تایید می‌خواهد (معمولاً بعد از باز شدن دوباره‌ی مرورگر). «تایید دسترسی» را بزن.';
  } catch (e) {}
}
async function backupNowUi() {
  const b = $('bkNow'); b.disabled = true; $('bkStatus').textContent = 'در حال پشتیبان‌گیری…';
  try { const h = await xecGetDirHandle(); if (h) await xecDirPermission(h, true); } catch (e) {} // اگر دسترسی نبود، همین‌جا (با کلیک خودت) تایید گرفته می‌شود
  chrome.runtime.sendMessage({ type: 'xec-backup-now' }, res => { void chrome.runtime.lastError; b.disabled = false; if (!res) $('bkStatus').textContent = 'پاسخی از اکستنشن نیامد؛ دوباره امتحان کن.'; refreshBkDir(); });
}
$('bkNow').onclick = backupNowUi;
$('bkPick').onclick = async () => {
  if (!window.showDirectoryPicker) { alert('این مرورگر انتخاب پوشه را پشتیبانی نمی‌کند.'); return; }
  try {
    const h = await window.showDirectoryPicker({ id: 'xec-backup', mode: 'readwrite' });
    await xecSetDirHandle(h);
    await refreshBkDir();
    backupNowUi(); // یک پشتیبان آزمایشی، تا مطمئن شوی محل درست کار می‌کند
  } catch (e) { if (!e || e.name !== 'AbortError') alert('انتخاب پوشه ممکن نشد: ' + ((e && e.message) || e)); }
};
$('bkClear').onclick = async () => {
  if (!confirm('پوشه‌ی انتخابی پاک شود؟ (فایل‌های پشتیبان قبلی دست‌نخورده می‌مانند؛ بعدش پشتیبان فقط داخل Downloads ذخیره می‌شود.)')) return;
  await xecClearDirHandle(); await refreshBkDir();
};
$('bkGrant').onclick = async () => {
  const h = await xecGetDirHandle(); if (!h) return;
  const p = await xecDirPermission(h, true);
  await refreshBkDir();
  if (p === 'granted') backupNowUi();
};
$('bkFallback').addEventListener('change', e => saveBk({ fallback: e.target.checked }));
$('bkImport').onclick = () => $('bkFile').click();
$('bkFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (!obj || obj.xecBackup !== 1 || !obj.data) throw new Error('این فایل، پشتیبان این اکستنشن نیست.');
    const keys = Object.keys(obj.data).filter(k => /^(xec_|xs_)/.test(k) && !/^xec_(flow_|flow$|flowlog$|typing$|outcomes$|newposts$|backup$)/.test(k));
    if (!confirm(`پشتیبان ${new Date(obj.createdAt).toLocaleString('fa-IR')} (${keys.length} بخش داده) بازگردانی شود؟ داده‌های فعلی هم‌نام جایگزین می‌شوند.`)) return;
    const cur = await chrome.storage.local.get('xec_gemini');
    const out = {}; keys.forEach(k => { out[k] = obj.data[k]; });
    if (out.xec_gemini) out.xec_gemini = Object.assign({}, out.xec_gemini, { key: (cur.xec_gemini || {}).key || '' }); // کلید فعلی حفظ می‌شود
    await chrome.storage.local.set(out);
    alert('بازگردانی انجام شد.');
  } catch (err) { alert('خطا در بازگردانی: ' + ((err && err.message) || err)); }
});

function renderOrgTools() {
  renderDebt(); renderSug(); renderWeeklySafe(); renderMaint();
}

// ---------- storage ----------
function newId() { return 's' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36); }

function load() {
  chrome.storage.local.get(null, all => {
    if (!all[K.index]) { migrate(all); return; }
    order = (all[K.index].order || []).filter(sid => all[K.meta(sid)]);
    counter = all[K.index].counter || order.length;
    if (!all[K.index].newestFirst) { // یک‌بار: ترتیب قدیمی (قدیمی‌ترین اول) برعکس می‌شود
      order = order.slice().reverse();
      chrome.storage.local.set({ [K.index]: idxObj() });
    }
    S = {};
    order.forEach(sid => { S[sid] = { meta: Object.assign(defMeta(1), all[K.meta(sid)]), seen: all[K.seen(sid)] || {} }; });
    dbg = all.xec_debug || null;
    gem = Object.assign({ key: '', model: DEFAULT_MODELS, rules: '', auto: true }, all.xec_gemini || {});
    ui = Object.assign({ fold: {}, tab: 'links', gemCollapsed: false, semiCollapsed: false, fullCollapsed: false, lkCollapsed: false, weekOpen: {}, cfg: {} }, all.xec_ui || {});
    nl = Object.assign({ items: [], errors: [] }, all.xec_nl || {});
    sMeta = Object.assign(defS(), all.xec_s_meta || {});
    avatars = all.xec_avatars || {};
    statsMap = all.xec_stats || {};
    firstMap = all.xec_s_first || {};
    oFirst = all.xec_o_first || {};
    $('orgByTime').checked = !!orgMeta.byTime; $('orgTimeWin').value = String(orgMeta.timeWin || 60);
    settings = Object.assign({ showBar: true, assist: true, autoSess: true }, all.xec_settings || {});
    if (settings.autoSess !== false && !settings.autoSessSince) { settings.autoSessSince = Date.now(); chrome.storage.local.set({ xec_settings: settings }); } // فقط تویت‌هایی که از این لحظه به بعد زده می‌شوند
    typingTs = (all.xec_typing || {}).ts || 0;
    fullUnlocked = !!all.xec_full_ok;
    orgMeta = Object.assign(defOrg(), all.xec_org_meta || {});
    folMap = all.xec_fol || {};
    orgIn = all.xec_org_in || {};
    bridge = Object.assign({ sessions: [] }, all.xec_bridge || {});
    bk = all.xec_backup || {};
    // پاکسازی فلوهای قدیمی
    const stale = Object.keys(all).filter(x => x.startsWith('xec_flow') && !((all[x] || {}).ts > Date.now() - 6 * 36e5));
    if (stale.length) chrome.storage.local.remove(stale);
    // ریپلای‌هایی که خودت دستی روی X فرستاده‌ای (ثبت‌شده توسط اسکریپت صفحه) → کاربر برای آن روز سفید می‌شود
    const man = all.xec_manual || {};
    const manKeys = Object.keys(man);
    if (manKeys.length) {
      let mch = false;
      manKeys.forEach(k => {
        const u = orgMeta.users[k];
        if (!u) return;
        if (!u.clickDays) u.clickDays = [];
        (man[k] || []).forEach(d => { if (!u.clickDays.includes(d)) { u.clickDays.push(d); mch = true; } });
      });
      chrome.storage.local.remove('xec_manual');
      if (mch) saveOrg();
    }
    // نتیجه‌ی ساخت ریپلای برای کلیک‌های دستی (ثبت‌شده توسط اسکریپت صفحه)
    const outs = all.xec_outcomes || [];
    if (outs.length) {
      let och = false;
      let lch = false, sch = false;
      outs.forEach(o => {
        if (o.folder === 's') { if (applyOutcomeS((o.user || '').toLowerCase(), o.type, o.reason, o.follows)) sch = true; }
        else if (o.type === 'link_ok' || o.type === 'replied' || o.type === 'link_fail') { if (applyLinkOutcome(o)) lch = true; }
        else if (applyOutcome((o.user || '').toLowerCase(), o.type)) och = true;
      });
      chrome.storage.local.remove('xec_outcomes');
      if (och) saveOrg();
      if (lch) saveNl();
      if (sch) saveS();
    }
    ensureSPeriod();
    ensurePeriod();
    moveFromS(); syncOrganic();
    ensureOrder();
    renderAll();
    $('autoSessToggle').checked = settings.autoSess !== false;
    orgDaily();
    if ((all.xec_newposts || []).length) consumeNewPosts(all.xec_newposts);
  });
}
// چند تغییر پشت سر هم = یک بار بازسازی؛ تغییرِ فقط اواتار/فالو حداکثر هر ۵ ثانیه
let loadTimer = 0;
chrome.storage.local.onChanged.addListener(ch => {
  const soft = Object.keys(ch).every(k => k === 'xec_avatars' || k === 'xec_fol');
  if (loadTimer && soft) return;
  clearTimeout(loadTimer);
  loadTimer = setTimeout(() => { loadTimer = 0; load(); }, soft ? 5000 : 250);
});

function migrate(all) {
  const sid = newId();
  const meta = defMeta(1);
  let seen = {};
  if (all.xec_links) { // انتقال اطلاعات نسخه‌های قبلی
    meta.links = all.xec_links; meta.me = all.xec_me || ''; meta.target = all.xec_target || null;
    meta.clicked = all.xec_clicked || {}; meta.round = all.xec_round || meta.round;
    meta.pastes = all.xec_pastes || 0; meta.paste = all.xec_paste || null; seen = all.xec_seen || {};
  }
  chrome.storage.local.set({ [K.index]: { order: [sid], counter: 1 }, [K.meta(sid)]: meta, [K.seen(sid)]: seen }, () => {
    chrome.storage.local.remove(['xec_me', 'xec_links', 'xec_seen', 'xec_paste', 'xec_clicked', 'xec_round', 'xec_pastes', 'xec_target']);
  });
}

$('addSession').onclick = () => {
  const sid = newId();
  counter++;
  order.unshift(sid); // نشست جدیدتر اول لیست می‌آید
  chrome.storage.local.set({
    [K.index]: idxObj(),
    [K.meta(sid)]: defMeta(counter),
    [K.seen(sid)]: {}
  });
};

// ---------- تب‌ها و کشوی Gemini ----------
$('tabS').onclick = () => { ui.tab = 's'; saveUi(); renderTabs(); };
$('tabLinks').onclick = () => { ui.tab = 'links'; saveUi(); renderTabs(); };
$('tabNon').onclick = () => { ui.tab = 'non'; saveUi(); renderTabs(); };
$('tabOrg').onclick = () => { ui.tab = 'org'; saveUi(); renderTabs(); };
$('tabBridge').onclick = () => { ui.tab = 'bridge'; saveUi(); renderTabs(); };
$('gemArrow').onclick = () => { ui.gemCollapsed = !ui.gemCollapsed; saveUi(); renderGem(); };

$('gemKey').addEventListener('change', e => { gem.key = e.target.value.trim(); chrome.storage.local.set({ xec_gemini: gem }); });
$('gemModel').addEventListener('change', e => { gem.model = e.target.value.trim() || DEFAULT_MODELS; chrome.storage.local.set({ xec_gemini: gem }); });
// تیک ساخت خودکار ریپلای هم در کشوی بالا و هم در پوشه ارگانیک هست؛ هر دو یک تنظیم را کنترل می‌کنند
['gemAuto', 'orgGemAuto'].forEach(id => $(id).addEventListener('change', e => {
  gem.auto = e.target.checked;
  $('gemAuto').checked = gem.auto; $('orgGemAuto').checked = gem.auto;
  chrome.storage.local.set({ xec_gemini: gem });
}));
$('gemSave').onclick = () => {
  gem.rules = $('gemRules').value.trim();
  gem.key = $('gemKey').value.trim();
  gem.model = $('gemModel').value.trim() || DEFAULT_MODELS;
  chrome.storage.local.set({ xec_gemini: gem }, () => { $('gemMsg').style.color = '#7ee787'; $('gemMsg').textContent = 'قوانین ذخیره شد و جایگزین قبلی شد.'; });
};
$('gemClear').onclick = () => {
  if (!confirm('قوانین ساخت ریپلای پاک شود؟')) return;
  gem.rules = '';
  $('gemRules').value = '';
  chrome.storage.local.set({ xec_gemini: gem }, () => { $('gemMsg').style.color = '#aab8c2'; $('gemMsg').textContent = 'قوانین پاک شد.'; });
};
$('gemTest').onclick = () => {
  const m = $('gemMsg');
  m.style.color = '#aab8c2'; m.textContent = 'در حال تست...';
  chrome.runtime.sendMessage({ type: 'gemini_models', key: $('gemKey').value.trim() }, res => {
    void chrome.runtime.lastError;
    if (!res || res.error) { m.style.color = '#ff8a8a'; m.textContent = 'خطا: ' + ((res && res.error) || 'پاسخی نیامد'); return; }
    const flash = res.models.filter(x => /flash/i.test(x)).slice(0, 12);
    m.style.color = '#7ee787';
    m.textContent = 'کلید معتبر است. مدل‌ها: ' + (flash.length ? flash : res.models.slice(0, 12)).join(' ، ');
  });
};

// ---------- ارگانیک: رویدادها ----------
$('barToggle').addEventListener('change', e => { settings.showBar = e.target.checked; chrome.storage.local.set({ xec_settings: settings }); });
$('assistToggle').addEventListener('change', e => { settings.assist = e.target.checked; chrome.storage.local.set({ xec_settings: settings }); });
let shownOrder = '';
const applyTimeSort = () => { orgMeta.byTime = $('orgByTime').checked; orgMeta.timeWin = +$('orgTimeWin').value; saveOrg(); renderOrg(); shownOrder = sortedOrgKeys().join(); };
$('orgByTime').addEventListener('change', applyTimeSort);
$('orgTimeWin').addEventListener('change', applyTimeSort);
// ساعت که جلو می‌رود، فقط اگر ترتیب عوض شده باشد لیست دوباره ساخته می‌شود
setInterval(() => {
  if (document.hidden || ui.tab !== 'org' || !orgMeta.byTime) return;
  const now = sortedOrgKeys().join();
  if (now !== shownOrder) { shownOrder = now; renderOrg(); }
}, 60000);
$('orgSearch').addEventListener('input', e => { orgQuery = e.target.value.trim().replace(/^@/, '').toLowerCase(); renderOrg(); });
$('orgMe').addEventListener('change', e => {
  if (creditCheck(e.target.value)) { e.target.value = orgMeta.me ? '@' + orgMeta.me : ''; return; }
  orgMeta.me = cleanUser(e.target.value); saveOrg();
});

function orgAddFromText(text) {
  const msg = $('orgAddMsg');
  const users = parseLinks(text);
  if (!users.length) { msg.style.color = '#ff8a8a'; msg.textContent = 'یوزرنیم معتبری پیدا نشد.'; return; }
  let added = 0, dup = 0;
  const meL = (orgMeta.me || '').toLowerCase();
  users.forEach(u => {
    const k = u.toLowerCase();
    if (k === meL) return;
    if (orgMeta.users[k]) { dup++; return; }
    if (orgMeta.removed) delete orgMeta.removed[k];
    orgMeta.users[k] = { name: u, added: Date.now(), smart: false, star: false, clickDays: [] };
    added++;
  });
  saveOrg();
  msg.style.color = '#7ee787';
  msg.textContent = `${added} کاربر جدید اضافه شد` + (dup ? `؛ ${dup} مورد تکراری بود` : '');
}
$('orgAddBtn').onclick = () => { const t = $('orgAdd').value; if (!t.trim()) return; orgAddFromText(t); $('orgAdd').value = ''; };
$('orgAdd').addEventListener('paste', e => {
  const t = (e.clipboardData || window.clipboardData).getData('text');
  if (!t) return;
  e.preventDefault();
  orgAddFromText(t);
});

$('orgTarget').addEventListener('change', e => {
  const v = e.target.value.trim();
  if (!v) { orgMeta.target = null; saveOrg(); return; }
  const tg = parseTarget(v);
  if (!tg) { $('orgTargetMsg').style.color = '#ff8a8a'; $('orgTargetMsg').textContent = 'لینک پست معتبر نیست.'; return; }
  orgMeta.target = tg; saveOrg();
});
$('orgUseTab').onclick = () => {
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
    const tg = parseTarget((tabs[0] && tabs[0].url) || '');
    if (!tg) { $('orgTargetMsg').style.color = '#ff8a8a'; $('orgTargetMsg').textContent = 'تب فعلی یک پست نیست.'; return; }
    tg.url = tg.url.split('?')[0];
    orgMeta.target = tg; saveOrg();
  });
};
$('orgStart').onclick = () => {
  if (!orgMeta.me) { setStatus('__org', 'اول یوزرنیم خودت را وارد کن.'); return; }
  if (!orgMeta.target) { setStatus('__org', 'اول لینک یکی از پست‌های خودت را وارد کن.'); return; }
  checkPostFor('__org', orgMeta.target, () => {
    toTab('__org', { type: 'startScroll', mode: 'org', me: orgMeta.me, speed: +$('speed').value, fromTop: true, targetId: orgMeta.target.id }, res => {
      if (res && res.ok) runningSid = '__org';
      else { runningSid = null; if (res && res.error === 'not_mine') setStatus('__org', 'این پست متعلق به یوزرنیم تو نیست؛ اسکن انجام نشد.'); }
      renderAll();
    });
  });
};
$('orgStop').onclick = () => toTab('__org', { type: 'stopScroll' }, () => { runningSid = null; renderAll(); });

// ---------- messaging with the page ----------
function send(sid, id, msg, cb, retry) {
  chrome.tabs.sendMessage(id, msg, res => {
    if (chrome.runtime.lastError || !res) {
      if (retry) {
        chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] })
          .then(() => setTimeout(() => send(sid, id, msg, cb, false), 150))
          .catch(e => { setStatus(sid, 'خطا: ' + e.message); cb && cb(null); });
        return;
      }
      setStatus(sid, 'ارتباط با صفحه برقرار نشد. صفحه X را Refresh کنید.');
      cb && cb(null);
      return;
    }
    cb && cb(res);
  });
}
function toTab(sid, msg, cb) {
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
    const tab = tabs[0];
    if (!tab || !/^https:\/\/(x|twitter)\.com\//.test(tab.url || '')) {
      setStatus(sid, 'تب فعال باید یک صفحه x.com باشد.');
      cb && cb(null);
      return;
    }
    setStatus(sid, '');
    send(sid, tab.id, msg, cb, true);
  });
}

// ---------- scroll controls (نشست‌ها) ----------
function needSetup(sid) {
  const m = S[sid].meta;
  if (!m.target) { setStatus(sid, 'اول لینک پستی را که باید اسکن شود وارد کن.'); return true; }
  return false;
}
function checkPostFor(sid, tg, cb) {
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
    const u = (tabs[0] && tabs[0].url) || '';
    if (!/^https:\/\/(x|twitter)\.com\//.test(u) || !u.includes('/status/' + tg.id)) {
      setStatus(sid, 'تب فعال، پست هدف نیست. اول وارد همان پست شو، بعد دکمه را بزن.');
      return;
    }
    setStatus(sid, '');
    cb();
  });
}
// اگر تب فعال پست هدف نیست، خودش لینک پست را در تب جدید باز می‌کند، POST_LOAD_WAIT_MS صبر می‌کند و بعد ادامه می‌دهد
const POST_LOAD_WAIT_MS = 15000; // ۱۵ ثانیه (۵ + ۵ + ۵ ثانیه‌ی اضافه)؛ برای تغییر زمان فقط این عدد را عوض کن
const openingPost = {};
function ensurePostFor(sid, tg, cb, fail) {
  const bad = (msg, why) => { setStatus(sid, msg); if (fail) fail(why || msg); };
  if (openingPost[sid]) { if (fail) fail('در حال باز کردن پست'); return; } // کلیک پشت‌سرهم، وسط انتظار
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
    const u = (tabs[0] && tabs[0].url) || '';
    if (/^https:\/\/(x|twitter)\.com\//.test(u) && u.includes('/status/' + tg.id)) { setStatus(sid, ''); cb(null); return; }
    let url = String(tg.url || '').trim();
    if (!/^https?:\/\//i.test(url)) url = /(x|twitter)\.com\//i.test(url) ? 'https://' + url.replace(/^\/+/, '') : '';
    if (!url) { bad('لینک کامل پست هدف ثبت نشده؛ اول وارد همان پست شو، بعد دکمه را بزن.', 'لینک کامل پست ثبت نشده'); return; }
    openingPost[sid] = true;
    setStatus(sid, `پست هدف باز شد؛ ${POST_LOAD_WAIT_MS / 1000} ثانیه صبر می‌کنم تا کامل بارگذاری شود…`);
    chrome.tabs.create({ url, active: true }, tab => {
      if (!tab) { openingPost[sid] = false; bad('باز کردن تب ممکن نشد.'); return; }
      setTimeout(() => {
        openingPost[sid] = false;
        chrome.tabs.get(tab.id, t => {
          if (chrome.runtime.lastError || !t) { bad('تب پست بسته شد؛ اسکن شروع نشد.'); return; }
          // اگر وسط انتظار تب دیگری فعال شد، برگرد به تب پست تا اسکن روی همین تب اجرا شود
          chrome.tabs.update(tab.id, { active: true }, () => { void chrome.runtime.lastError; setStatus(sid, ''); cb(t); });
        });
      }, POST_LOAD_WAIT_MS);
    });
  });
}
function runRound(sid, n, opts) {
  opts = opts || {};
  ensurePostFor(sid, S[sid].meta.target, tab => {
    const m = S[sid].meta;
    m.round = { n, pastes: m.pastes };
    chrome.storage.local.set({ [K.meta(sid)]: m }, () => {
      toTab(sid, { type: 'startScroll', sessionId: sid, speed: opts.speed || +$('speed').value, fromTop: true, targetId: m.target.id }, res => {
        if (res && res.ok) runningSid = sid;
        else { runningSid = null; if (res && res.error === 'wrong_post') setStatus(sid, 'تب فعال، پست هدف نیست.'); }
        renderAll();
        if (opts.onStart) opts.onStart(!!(res && res.ok), tab || null, res);
      });
    });
  }, opts.onFail);
}

// ---------- اسکن همه: نشست‌های تیک‌خورده یکی‌یکی، با فاصله و آهسته‌تر از حالت دستی ----------
const scanAll = { running: false, stop: false, text: '' };
const scanAllCfg = () => Object.assign({ min: 45, max: 90, pct: 60 }, (ui.cfg && ui.cfg.scanAll) || {});
const tabAlive = id => new Promise(r => chrome.tabs.get(id, t => r(!chrome.runtime.lastError && !!t)));
const closeTab = id => chrome.tabs.remove(id, () => { void chrome.runtime.lastError; });
function setScanAllText(t) { scanAll.text = t; const el = $('saStatus'); if (el) el.textContent = t; }
function renderScanAll() {
  if (!$('saStart')) return;
  const cfg = scanAllCfg();
  [['saMin', cfg.min], ['saMax', cfg.max], ['saPct', cfg.pct]].forEach(([id, v]) => { const el = $(id); if (document.activeElement !== el) el.value = v; });
  $('saSpd').textContent = `(حدود ${Math.max(60, Math.round(+$('speed').value * cfg.pct / 100))} px/s)`;
  $('saCount').textContent = `${order.filter(sid => S[sid] && S[sid].meta.inAll).length} نشست از ${order.length} نشست انتخاب شده است.`;
  $('saStart').disabled = scanAll.running || runningSid !== null;
  $('saStop').disabled = !scanAll.running;
  $('saStatus').textContent = scanAll.text;
}
function scanSessionForAll(sid, speed) {
  return new Promise(resolve => {
    const m = S[sid].meta;
    const n = m.round.n === 0 ? 1 : (m.pastes !== m.round.pastes ? m.round.n + 1 : m.round.n); // مثل «شروع» برای نشست تازه و «ادامه» برای بقیه
    runRound(sid, n, {
      speed,
      onStart: (ok, tab, res) => resolve({ ok, tab, reason: ok ? '' : (res && res.error === 'wrong_post' ? 'تب فعال پست هدف نبود' : 'اسکن شروع نشد') }),
      onFail: reason => resolve({ ok: false, tab: null, reason })
    });
  });
}
async function runScanAll() {
  if (scanAll.running) return;
  if (runningSid !== null) { setScanAllText('یک اسکن در حال انجام است؛ اول آن را متوقف کن.'); return; }
  if (auto.running) { setScanAllText('یک اجرای خودکار دیگر در حال انجام است؛ اول آن را متوقف کن.'); return; }
  const sids = order.filter(sid => S[sid] && S[sid].meta.inAll);
  if (!sids.length) { setScanAllText('هیچ نشستی تیک «اسکن همه» ندارد.'); return; }
  const cfg = scanAllCfg();
  const speed = Math.max(60, Math.round(+$('speed').value * cfg.pct / 100));
  scanAll.running = true; scanAll.stop = false;
  renderAll();
  let ok = 0; const bad = [];
  try {
    for (let i = 0; i < sids.length && !scanAll.stop; i++) {
      const sid = sids[i], m = S[sid] && S[sid].meta;
      if (!m) continue;
      const head = `نشست ${i + 1} از ${sids.length}: «${m.name}»`;
      if (!m.target || !m.me) { bad.push(`${m.name} (یوزرنیم یا لینک ثبت نشده)`); continue; }
      setScanAllText(head + ' — پست باز می‌شود و برای بارگذاری صبر می‌کنم…');
      const r = await scanSessionForAll(sid, speed);
      if (!r.ok) { bad.push(`${m.name} (${r.reason})`); if (r.tab) closeTab(r.tab.id); }
      else {
        setScanAllText(head + ' — در حال اسکن (آهسته)…');
        const t0 = Date.now();
        while (runningSid === sid) {
          if (scanAll.stop) { toTab(sid, { type: 'stopScroll' }); runningSid = null; break; }
          if (r.tab && !(await tabAlive(r.tab.id))) { runningSid = null; break; } // تب بسته شد
          if (Date.now() - t0 > 25 * 60 * 1000) { toTab(sid, { type: 'stopScroll' }); runningSid = null; break; }
          await sleepMs(1500);
        }
        renderAll();
        if (!scanAll.stop) ok++;
        if (r.tab) closeTab(r.tab.id);
      }
      if (i < sids.length - 1 && !scanAll.stop) {
        const gap = Math.round(cfg.min + Math.random() * Math.max(0, cfg.max - cfg.min));
        for (let t = gap; t > 0 && !scanAll.stop; t--) { setScanAllText(`${head} تمام شد؛ ${t} ثانیه تا نشست بعدی…`); await sleepMs(1000); }
      }
    }
  } finally {
    const stopped = scanAll.stop;
    scanAll.running = false; scanAll.stop = false;
    setScanAllText((stopped ? 'متوقف شد' : 'اسکن همه تمام شد') + `؛ ${ok} نشست اسکن شد.` + (bad.length ? ' رد شد: ' + bad.join('، ') : ''));
    renderAll();
  }
}
$('saStart').onclick = runScanAll;
$('saStop').onclick = () => { scanAll.stop = true; setScanAllText('در حال توقف…'); };
['saMin', 'saMax', 'saPct'].forEach(id => $(id).addEventListener('change', () => {
  let min = Math.min(3600, Math.max(5, parseInt($('saMin').value, 10) || 45));
  let max = Math.min(3600, Math.max(5, parseInt($('saMax').value, 10) || 90));
  if (max < min) max = min;
  const pct = Math.min(100, Math.max(20, parseInt($('saPct').value, 10) || 60));
  ui.cfg = ui.cfg || {}; ui.cfg.scanAll = { min, max, pct }; saveUi();
}));
function scanAllTickAll(v) {
  const out = {};
  order.forEach(sid => { if (S[sid]) { S[sid].meta.inAll = v; out[K.meta(sid)] = S[sid].meta; } });
  chrome.storage.local.set(out);
}
$('saAll').onclick = () => scanAllTickAll(true);
$('saNone').onclick = () => scanAllTickAll(false);

$('speed').oninput = () => {
  $('spd').textContent = $('speed').value;
  if (runningSid) toTab(runningSid, { type: 'setSpeed', speed: +$('speed').value });
};

chrome.runtime.onMessage.addListener(msg => {
  if (msg.type === 'scrollStopped') { runningSid = null; renderAll(); }
});

// ---------- diagnostics ----------
function buildReport(sid) {
  const { meta, seen } = S[sid];
  const meL = (meta.me || '').toLowerCase();
  const lk = Object.keys(meta.links);
  const sk = Object.keys(seen).filter(k => k !== meL);
  const st = {}; sk.forEach(k => st[k] = entry(sid, k));
  const eng = sk.filter(k => st[k].status === 'engaged').length;
  const spam = sk.filter(k => st[k].status === 'spam').length;
  const org = sk.filter(k => st[k].status === 'organic');
  const near = org.slice(0, 15).map(k => {
    const c = lk.filter(l => l.includes(k) || k.includes(l));
    return '  ' + st[k].name + ' (round ' + st[k].round + ')' + (c.length ? '  ~ نزدیک به لیست: ' + c.join(', ') : '');
  });
  return [
    'XEC report v7 | session: ' + meta.name + ' | round: ' + meta.round.n,
    'me: ' + (meta.me || '(empty)') + ' | target: ' + (meta.target ? meta.target.id : '(none)'),
    'links: ' + lk.length + ' | first: ' + lk.slice(0, 10).join(', '),
    'seen: ' + sk.length + ' | first: ' + sk.slice(0, 10).map(k => st[k].name).join(', '),
    'engaged: ' + eng + ' | organic: ' + org.length + ' | spam: ' + spam,
    'organic sample:', ...near,
    'last paste: ' + JSON.stringify(meta.paste),
    'page debug: ' + JSON.stringify(dbg, null, 1)
  ].join('\n');
}
function refreshReport(sid, el, cb) {
  chrome.storage.local.get('xec_debug', r => { dbg = r.xec_debug || null; el.value = buildReport(sid); cb && cb(); });
}



// ---------- قفل بخش تمام‌اتوماتیک ----------
// رمز به‌صورت هش SHA-256 نگه داشته می‌شود (نه متن ساده). توجه: این قفل فقط جلوی استفاده‌ی سرسری را می‌گیرد.
const FULL_HASH = 'adc15428db3db409495248a4414160d49732e1340ff8737c7edc6c3a348c642c';
let fullUnlocked = false;
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(x => x.toString(16).padStart(2, '0')).join('');
}
function renderFullLock() {
  $('fullLock').hidden = fullUnlocked;
  $('fullPanel').hidden = !fullUnlocked;
  $('sfullLock').hidden = fullUnlocked;
  $('sfullPanel').hidden = !fullUnlocked;
}
async function doUnlock(passId, msgId) {
  const msg = $(msgId);
  const v = $(passId).value;
  if (!v) { msg.textContent = 'رمز را وارد کن.'; return; }
  let ok = false;
  try { ok = (await sha256Hex(v)) === FULL_HASH; } catch (e) { ok = false; }
  if (!ok) { msg.textContent = 'رمز اشتباه است.'; $(passId).value = ''; return; }
  fullUnlocked = true;
  msg.textContent = '';
  $(passId).value = '';
  chrome.storage.local.set({ xec_full_ok: true }); // یک‌بار رمز؛ برای همیشه باز می‌ماند (برای هر دو بخش تمام‌اتوماتیک)
  renderFullLock();
}
$('fullUnlock').onclick = () => doUnlock('fullPass', 'fullLockMsg');
$('sfullUnlock').onclick = () => doUnlock('sfullPass', 'sfullLockMsg');
$('sfullPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('sfullUnlock').click(); });
$('fullPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('fullUnlock').click(); });
$('fullRelock').onclick = () => {
  fullUnlocked = false;
  chrome.storage.local.remove('xec_full_ok');
  renderFullLock();
};
// ---------- کامنت‌گذاری خودکار (پوشه ارگانیک): نیمه‌خودکار و تمام‌اتوماتیک ----------
const rand = (a, b) => a + Math.random() * (b - a);
const sleepMs = ms => new Promise(r => setTimeout(r, ms));

function readCfg(mode) {
  const c = Object.assign({}, CFG_DEF, (ui.cfg || {})[mode] || {});
  let n = Math.max(1, Math.min(50, +$(mode + 'N').value || c.n));
  let mn = Math.max(5, +$(mode + 'Min').value || c.min);
  let mx = Math.max(5, +$(mode + 'Max').value || c.max);
  if (mx < mn) [mn, mx] = [mx, mn];
  return { n, min: mn, max: mx };
}
['semi', 'full', 'lk', 'ssemi', 'sfull'].forEach(mode => {
  ['N', 'Min', 'Max'].forEach(f => {
    $(mode + f).addEventListener('change', () => {
      ui.cfg = ui.cfg || {};
      ui.cfg[mode] = readCfg(mode);
      saveUi();
    });
  });
});

function waitCancelable(ms, mode) {
  return new Promise(res => {
    let t0 = Date.now();
    const iv = setInterval(() => {
      if (auto.stop) { clearInterval(iv); res(); return; }
      // کاربر روی کادر «ریپلای فارسی» در صفحه X کلیک کرده: شمارش متوقف می‌ماند تا کارش تمام شود
      if (isTyping()) {
        t0 += 500;
        auto.text[mode] = 'شمارش متوقف شد؛ ریپلای فارسی‌ات را بنویس و «ترجمه و جایگذاری» را بزن...';
        renderAuto();
        return;
      }
      const left = Math.ceil((ms - (Date.now() - t0)) / 1000);
      if (Date.now() - t0 >= ms) { clearInterval(iv); res(); return; }
      auto.text[mode] = `منتظر ${left} ثانیه تا نفر بعدی...`;
      renderAuto();
    }, 500);
  });
}

// پروفایل را باز می‌کند و منتظر نتیجه فلو می‌ماند. در حالت full تب بعد از پایان بسته می‌شود.
function processUser(name, mode, extra) {
  return new Promise(resolve => {
    chrome.tabs.create({ url: 'https://x.com/' + name, active: true }, tab => {
      if (!tab) { resolve({ ok: false, reason: 'باز کردن تب ممکن نشد' }); return; }
      const key = 'xec_flow_' + tab.id;
      const isFull = mode === 'full' || mode === 'sfull';
      const finish = res => { if (isFull) chrome.tabs.remove(tab.id, () => void chrome.runtime.lastError); resolve(res); };
      chrome.storage.local.set({ [key]: Object.assign({ tabId: tab.id, user: name, step: 'profile', ts: Date.now(), me: orgMeta.me || '', quote: true, full: isFull, auto: true }, extra || {}) }, () => {
        let t0 = Date.now();
        const limit = isFull ? 180000 : 150000;
        const iv = setInterval(() => {
          chrome.storage.local.get(key, r => {
            const f = r[key];
            if (f && f.step === 'done') { clearInterval(iv); finish(f.result || { ok: false, reason: 'نتیجه نامشخص' }); }
            else if (isTyping()) { t0 = Date.now() - 1000; } // کاربر در حال نوشتن ریپلای است؛ مهلت زمانی نگه داشته می‌شود
            else if (Date.now() - t0 > limit) { clearInterval(iv); finish({ ok: false, reason: 'زمان انتظار تمام شد' }); }
            else if (auto.stop) { clearInterval(iv); finish({ ok: false, reason: 'متوقف شد', stopped: true }); }
          });
        }, 1000);
      });
    });
  });
}

async function runAuto(mode) {
  if (mode === 'full' && !fullUnlocked) return; // بخش تمام‌اتوماتیک قفل است
  if (auto.running) { // اگر در وقفه است، ادامه بده
    if (auto.mode === mode && auto.pause) { auto.pause = false; renderAuto(); }
    return;
  }
  const st = $(mode + 'Status');
  if (!gem.key) { st.style.color = '#ff8a8a'; st.textContent = 'اول کلید Gemini را در کشوی بالا وارد کن.'; return; }
  const cfg = readCfg(mode);
  ui.cfg = ui.cfg || {}; ui.cfg[mode] = cfg; saveUi();
  const today = dayStr(new Date());
  const queue = sortedOrgKeys().filter(k => !orgMeta.users[k].off && !orgMeta.users[k].retry && !clickedToday(k)).slice(0, cfg.n); // هنوز سفید نشده
  if (!queue.length) { st.style.color = '#7ee787'; st.textContent = 'همه کاربران امروز سفید شده‌اند.'; return; }

  auto.running = true; auto.mode = mode; auto.stop = false; auto.pause = false;
  let done = 0;
  for (let i = 0; i < queue.length; i++) {
    while (auto.pause && !auto.stop) { auto.text[mode] = 'وقفه؛ برای ادامه «شروع» را بزن.'; renderAuto(); await sleepMs(500); }
    if (auto.stop) break;
    const k = queue[i], u = orgMeta.users[k];
    if (!u) continue;
    auto.text[mode] = `(${i + 1} از ${queue.length}) در حال کار روی @${u.name}...`;
    renderAuto();
    const res = await processUser(u.name, mode);
    if (res.stopped) break;
    done++;
    const type = res.type || (res.ok ? 'ok' : 'fail');
    applyOutcome(k, type);
    if (!res.ok) {
      orgMeta.report = orgMeta.report || [];
      orgMeta.report.push({ name: u.name, reason: ((type === 'dup' || type === 'restricted') ? '(زرد شد) ' : '') + (res.reason || 'نامشخص'), time: Date.now(), mode });
    }
    saveOrg();
    if (i < queue.length - 1 && !auto.stop) await waitCancelable(Math.round(rand(cfg.min, cfg.max)) * 1000, mode);
  }
  const stopped = auto.stop;
  auto.running = false; auto.pause = false; auto.stop = false;
  auto.text[mode] = stopped ? 'متوقف شد.' : `نوبت تمام شد (${done} نفر پردازش شد).`;
  renderAuto();
}

function renderAuto() {
  renderFullLock();
  ['semi', 'full', 'lk', 'ssemi', 'sfull'].forEach(mode => {
    const col = !!ui[mode + 'Collapsed'];
    $(mode + 'Body').hidden = col;
    $(mode + 'Arrow').textContent = col ? '◀' : '▼';
    const c = Object.assign({}, CFG_DEF, (ui.cfg || {})[mode] || {});
    ['N', 'Min', 'Max'].forEach(f => {
      const el = $(mode + f);
      if (document.activeElement !== el) el.value = c[f.toLowerCase()];
    });
    const st = $(mode + 'Status');
    const txt = auto.text[mode];
    if (txt && st.textContent !== txt) { st.style.color = '#aab8c2'; st.textContent = txt; }
  });
  const busyOther = runningSid !== null;
  const running = auto.running;
  $('semiStart').disabled = running || busyOther;
  $('semiStop').disabled = !(running && auto.mode === 'semi');
  $('fullStart').disabled = busyOther || (running && !(auto.mode === 'full' && auto.pause));
  $('fullPause').disabled = !(running && auto.mode === 'full' && !auto.pause);
  $('fullStop').disabled = !(running && auto.mode === 'full');
  $('ssemiStart').disabled = running || busyOther;
  $('ssemiStop').disabled = !(running && auto.mode === 'ssemi');
  $('sfullStart').disabled = busyOther || (running && !(auto.mode === 'sfull' && auto.pause));
  $('sfullPause').disabled = !(running && auto.mode === 'sfull' && !auto.pause);
  $('sfullStop').disabled = !(running && auto.mode === 'sfull');
  $('lkStart').disabled = running || busyOther;
  $('lkStop').disabled = !(running && auto.mode === 'lk');

  // گزارش (بعد از پایان نوبت)، هر یوزر قابل کلیک برای باز کردن پروفایل
  const rep = orgMeta.report || [];
  const box = $('autoReport');
  $('autoReportBox').hidden = running || !rep.length;
  box.innerHTML = '';
  if (running || !rep.length) return;
  rep.forEach(r => {
    const d = document.createElement('div'); d.className = 'orow'; d.style.marginTop = '4px';
    const a = document.createElement('a'); a.className = 'uname'; a.href = 'https://x.com/' + r.name; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = '@' + r.name;
    a.addEventListener('click', ev => { ev.preventDefault(); chrome.tabs.create({ url: 'https://x.com/' + r.name, active: true }); });
    const c = document.createElement('span'); c.className = 'cnt'; c.style.color = '#ff8a8a'; c.style.flex = '1'; c.style.textAlign = 'right';
    c.textContent = r.reason + (r.mode === 'full' ? ' (تمام‌اتوماتیک)' : '');
    d.append(a, c); box.appendChild(d);
  });
  const del = document.createElement('button'); del.className = 'red'; del.style.marginTop = '6px'; del.style.width = '100%';
  del.textContent = 'حذف گزارش';
  del.onclick = () => { orgMeta.report = []; saveOrg(); };
  box.appendChild(del);
}

$('semiArrow').onclick = () => { ui.semiCollapsed = !ui.semiCollapsed; saveUi(); renderAuto(); };
$('fullArrow').onclick = () => { ui.fullCollapsed = !ui.fullCollapsed; saveUi(); renderAuto(); };
$('semiStart').onclick = () => runAuto('semi');
$('semiStop').onclick = () => { auto.stop = true; };
$('fullStart').onclick = () => runAuto('full');
$('fullPause').onclick = () => { auto.pause = true; auto.text.full = 'وقفه بعد از پایان نفر جاری...'; renderAuto(); };
$('fullStop').onclick = () => { auto.stop = true; };

// ---------- خروجی فایل ----------
function download(filename, text, mime) {
  const blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const safeName = t => (t || 'list').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
const csvCell = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';

$('orgExpTxt').onclick = () => {
  const keys = sortedOrgKeys();
  if (!keys.length) return;
  download('organic-list.txt', keys.map(k => orgMeta.users[k].name).join('\r\n'), 'text/plain');
};
$('orgExpCsv').onclick = () => {
  const keys = sortedOrgKeys();
  if (!keys.length) return;
  const wid = weekId(Date.now());
  const rows = [['username', 'link', 'smart', 'stars', 'my_interactions', 'their_comments', 'their_comments_this_week', 'added', 'days_in_list', 'off']];
  keys.forEach(k => {
    const u = orgMeta.users[k];
    rows.push([u.name, 'https://x.com/' + u.name, u.smart ? 'yes' : '', starLevel(u), periodMine(k), periodTheir(k), theirCount(k, wid), dayStr(new Date(u.added)), daysInList(u), u.off ? 'yes' : '']);
  });
  download('organic-list.csv', '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv'); // با Excel باز می‌شود
};
$('orgResort').onclick = () => recomputeOrder();


// ---------- پوشه غیرارگانیک (جدید): ریپلای برای لینک تویت‌ها ----------
function parseTweetLinks(text) {
  const out = [];
  const re = /(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/gi;
  let m;
  while ((m = re.exec(text))) out.push({ user: m[1], tid: m[2], url: 'https://x.com/' + m[1] + '/status/' + m[2] });
  return out;
}
function applyLinkOutcome(o) { // true اگر لیست تغییر کرد
  let ch = false;
  const tid = String(o.tid || '');
  if (!tid) return false;
  if (o.type === 'link_ok' || o.type === 'replied') { // ریپلای ساخته/جایگذاری/ارسال شد: لینک و خطای آن حذف می‌شود
    const n0 = nl.items.length, e0 = nl.errors.length;
    nl.items = nl.items.filter(x => x.tid !== tid);
    nl.errors = nl.errors.filter(x => x.tid !== tid);
    ch = nl.items.length !== n0 || nl.errors.length !== e0;
  } else if (o.type === 'link_fail') {
    const it = nl.items.find(x => x.tid === tid);
    if (it) {
      nl.items = nl.items.filter(x => x.tid !== tid);
      if (!nl.errors.some(x => x.tid === tid)) nl.errors.push({ tid, url: it.url, user: it.user, reason: o.reason || 'نامشخص', ts: Date.now() });
      ch = true;
    }
  }
  return ch;
}

function addLinksFromText(text) {
  const msg = $('lkAddMsg');
  const found = parseTweetLinks(text);
  if (!found.length) { msg.style.color = '#ff8a8a'; msg.textContent = 'لینک تویت معتبری پیدا نشد (باید شامل /status/ باشد).'; return; }
  chrome.storage.local.get('xec_nl', r => {
    const cur = Object.assign({ items: [], errors: [] }, r.xec_nl || {});
    const have = new Set(cur.items.map(x => x.tid));
    let added = 0, dup = 0;
    found.forEach(f => { if (have.has(f.tid)) { dup++; return; } have.add(f.tid); cur.items.push({ tid: f.tid, user: f.user, url: f.url, ts: Date.now() }); added++; });
    chrome.storage.local.set({ xec_nl: cur }, () => {
      msg.style.color = '#7ee787';
      msg.textContent = `${added} لینک اضافه شد` + (dup ? `؛ ${dup} مورد تکراری بود` : '') + `؛ مجموع: ${cur.items.length}`;
    });
  });
}
$('lkAddBtn').onclick = () => { const t = $('lkAdd').value; if (!t.trim()) return; addLinksFromText(t); $('lkAdd').value = ''; };
$('lkAdd').addEventListener('paste', e => {
  const t = (e.clipboardData || window.clipboardData).getData('text');
  if (!t) return;
  e.preventDefault();
  addLinksFromText(t);
});

// اول پروفایل صاحب تویت باز می‌شود، PROFILE_WAIT_MS صبر می‌کند، بعد همان تب به لینک تویت می‌رود
const PROFILE_WAIT_MS = 15000; // ۱۵ ثانیه؛ برای تغییر زمان فقط این عدد را عوض کن
function openTweetAfterProfile(it, flowExtra, cb) {
  chrome.tabs.create({ url: 'https://x.com/' + it.user, active: true }, tab => {
    if (!tab) { cb(null); return; }
    setTimeout(() => {
      chrome.tabs.get(tab.id, t => {
        if (chrome.runtime.lastError || !t) { cb(null); return; } // تب در این فاصله بسته شده
        const key = 'xec_flow_' + tab.id;
        const fl = Object.assign({ tabId: tab.id, step: 'link', kind: 'link', tid: it.tid, user: it.user, url: it.url, ts: Date.now(), me: orgMeta.me || '', quote: true }, flowExtra || {});
        // اول فلو ذخیره می‌شود، بعد تب به تویت می‌رود تا اسکریپت صفحه آن را پیدا کند
        chrome.storage.local.set({ [key]: fl }, () => {
          chrome.tabs.update(tab.id, { url: it.url }, () => { void chrome.runtime.lastError; cb(tab); });
        });
      });
    }, PROFILE_WAIT_MS);
  });
}

// کلیک روی یک لینک: تویت باز می‌شود و ریپلای ساخته می‌شود (ارسال و لایک با خودت)
function openLinkItem(it) {
  openTweetAfterProfile(it, null, () => {});
}

function renderLinks() {
  $('lkCount').textContent = '(' + nl.items.length + ')';
  fill($('lkList'), el => {
    if (!nl.items.length) return empty(el);
    nl.items.forEach((it, i) => {
      const row = document.createElement('div'); row.className = 'lrow';
      const no = document.createElement('span'); no.className = 'no'; no.textContent = (i + 1) + '.';
      const a = document.createElement('a'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = '@' + it.user + ' · …' + it.tid.slice(-6);
      a.title = it.url;
      a.addEventListener('click', ev => { ev.preventDefault(); openLinkItem(it); });
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.title = 'حذف از لیست';
      x.addEventListener('click', () => { nl.items = nl.items.filter(z => z.tid !== it.tid); saveNl(); });
      row.append(no, a, x);
      el.appendChild(row);
    });
  });
  // خطاها: لینک قابل کلیک، و حذف
  $('lkErrBox').hidden = !nl.errors.length;
  fill($('lkErrList'), el => {
    nl.errors.forEach(er => {
      const row = document.createElement('div'); row.className = 'lrow';
      const a = document.createElement('a'); a.href = er.url; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = '@' + er.user + ' · …' + er.tid.slice(-6);
      a.addEventListener('click', ev => { ev.preventDefault(); chrome.tabs.create({ url: er.url, active: true }); });
      const why = document.createElement('span'); why.className = 'why'; why.textContent = er.reason;
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.title = 'حذف این خطا';
      x.addEventListener('click', () => { nl.errors = nl.errors.filter(z => z.tid !== er.tid); saveNl(); });
      row.append(a, why, x);
      el.appendChild(row);
    });
  });
}
$('lkErrDel').onclick = () => { if (!nl.errors.length) return; nl.errors = []; saveNl(); };

// ---- حالت نیمه‌خودکار لینک‌ها
function processLink(it) {
  return new Promise(resolve => {
    openTweetAfterProfile(it, { auto: true }, tab => {
      if (!tab) { resolve({ ok: false, reason: 'باز کردن تب ممکن نشد' }); return; }
      const key = 'xec_flow_' + tab.id;
      let t0 = Date.now();
      const iv = setInterval(() => {
        chrome.storage.local.get(key, r => {
          const f = r[key];
          if (f && f.step === 'done') { clearInterval(iv); resolve(f.result || { ok: false, reason: 'نتیجه نامشخص' }); }
          else if (isTyping()) { t0 = Date.now() - 1000; }
          else if (Date.now() - t0 > 180000) { clearInterval(iv); resolve({ ok: false, reason: 'زمان انتظار تمام شد' }); }
          else if (auto.stop) { clearInterval(iv); resolve({ ok: false, reason: 'متوقف شد', stopped: true }); }
        });
      }, 1000);
    });
  });
}

async function runLinks() {
  if (auto.running) return;
  const st = $('lkStatus');
  if (!gem.key) { st.style.color = '#ff8a8a'; st.textContent = 'اول کلید Gemini را در کشوی بالا وارد کن.'; return; }
  if (!nl.items.length) { st.style.color = '#7ee787'; st.textContent = 'لیست لینک‌ها خالی است.'; return; }
  const cfg = readCfg('lk');
  ui.cfg = ui.cfg || {}; ui.cfg.lk = cfg; saveUi();
  const queue = nl.items.slice(0, cfg.n).map(x => x.tid); // به ترتیب رها شدن
  auto.running = true; auto.mode = 'lk'; auto.stop = false; auto.pause = false;
  let done = 0;
  for (let i = 0; i < queue.length; i++) {
    if (auto.stop) break;
    const it = nl.items.find(x => x.tid === queue[i]);
    if (!it) continue; // قبلاً حذف شده (مثلاً با ارسال دستی ریپلای)
    auto.text.lk = `(${i + 1} از ${queue.length}) در حال ساخت ریپلای برای @${it.user}...`;
    renderAuto();
    const res = await processLink(it);
    if (res.stopped) break;
    done++;
    applyLinkOutcome({ tid: it.tid, type: res.ok ? 'link_ok' : 'link_fail', reason: res.reason });
    saveNl();
    if (i < queue.length - 1 && !auto.stop) await waitCancelable(Math.round(rand(cfg.min, cfg.max)) * 1000, 'lk');
  }
  const stopped = auto.stop;
  auto.running = false; auto.pause = false; auto.stop = false;
  auto.text.lk = stopped ? 'متوقف شد.' : `نوبت تمام شد (${done} لینک پردازش شد).`;
  renderAuto();
}
$('lkArrow').onclick = () => { ui.lkCollapsed = !ui.lkCollapsed; saveUi(); renderAuto(); };
$('lkStart').onclick = () => runLinks();
$('lkStop').onclick = () => { auto.stop = true; };


// =====================================================================
//  پوشه S: محیط کاملاً جدا از بقیه پوشه‌ها
//  - کاربران فقط با رها کردن مستقیم اضافه می‌شوند
//  - رنگ فقط با کلیک روی خودِ کاربر در همین پوشه عوض می‌شود
//  - قبل از هر کامنت چک می‌شود کاربر مرا دنبال می‌کند یا نه (اگر می‌کرد: حذف از لیست و بدون کامنت)
// =====================================================================
function sPeriodEnd() {
  const ps = sMeta.periodStart;
  if (sMeta.periodFirst !== false) {
    const min = ps + 30 * 864e5;
    let b = nextMonthStart(ps);
    while (b < min) b = nextMonthStart(b);
    return b;
  }
  return nextMonthStart(ps);
}
function ensureSPeriod() {
  const now = Date.now();
  if (!sMeta.periodStart) { sMeta.periodStart = now; sMeta.periodFirst = true; saveS(); return; }
  if (now >= sPeriodEnd()) {
    const d = new Date(now);
    sMeta.periodStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    sMeta.periodFirst = false;
    saveS();
  }
}
const sMine = k => { const u = sMeta.users[k]; if (!u) return 0; const from = dayStr(new Date(sMeta.periodStart || 0)); return (u.clickDays || []).filter(d => d >= from).length; };
const sWhite = k => { const u = sMeta.users[k]; if (!u) return false; const t = dayStr(new Date()); return (u.clickDays || []).includes(t) || (u.whiteDays || []).includes(t); };
const sTier = k => { const u = sMeta.users[k]; return (u.off ? 8 : 0) + (u.smart ? 0 : 4) + (3 - starLevel(u)); };
const fmtClock = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); // ساعت سیستم، ۲۴ ساعته
// ساعتی که یک بار خوانده شده ثابت می‌ماند و با گذشت روز و ساعت پاک یا عوض نمی‌شود
const sFirstTs = k => (firstMap[k] && firstMap[k].ts) || 0;
// گروه‌ها: ۰) ساعت دارد ۲) هنوز ساعتی ثبت نشده ۳) خاموش
const sGroup = k => sMeta.users[k].off ? 3 : sFirstTs(k) ? 0 : 2;
const clockMin = ts => { if (!ts) return 0; const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
const sFol = k => { const f = followsOf(k); return f === true ? 0 : f === false ? 2 : 1; };
function sSortedKeys() { // درون هر گروه: اسمارت و ستاره‌ها، بعد تازه‌ترین ساعت، بعد ترتیب افزودن
  const pos = {}; (sMeta.order || []).forEach((k, i) => { pos[k] = i; });
  // فالو دارند اول، بررسی‌نشده وسط، فالو ندارند آخر؛ خاموش‌ها پایین‌ترین
  const fg = k => { const f = followsOf(k); return f === true ? 0 : f === false ? 2 : 1; };
  return Object.keys(sMeta.users).sort((a, b) =>
    (sMeta.users[a].off ? 1 : 0) - (sMeta.users[b].off ? 1 : 0) || fg(a) - fg(b) ||
    !!sMeta.users[a].off - !!sMeta.users[b].off || sFol(a) - sFol(b) || // اول فالوکننده‌ها، بعد نامشخص، آخر بدون فالو
    sGroup(a) - sGroup(b) || sTier(a) - sTier(b) || (clockMin(sFirstTs(b)) - clockMin(sFirstTs(a))) ||
    ((pos[a] === undefined ? 1e9 : pos[a]) - (pos[b] === undefined ? 1e9 : pos[b])));
}
function sRemove(k) { delete sMeta.users[k]; sMeta.order = (sMeta.order || []).filter(x => x !== k); }

function sAddFromText(text) {
  const msg = $('sAddMsg');
  const users = parseLinks(text);
  if (!users.length) { msg.style.color = '#ff8a8a'; msg.textContent = 'یوزرنیم معتبری پیدا نشد.'; return; }
  let added = 0, dup = 0;
  const meL = (sMeta.me || '').toLowerCase();
  users.forEach(u => {
    const k = u.toLowerCase();
    if (k === meL) return;
    if (sMeta.users[k]) { dup++; return; }
    sMeta.users[k] = { name: u, added: Date.now(), smart: false, stars: [false, false, false], clickDays: [], whiteDays: [] };
    sMeta.order.push(k);
    added++;
  });
  saveS();
  msg.style.color = '#7ee787';
  msg.textContent = `${added} کاربر جدید اضافه شد` + (dup ? `؛ ${dup} مورد تکراری بود` : '');
}
$('sAddBtn').onclick = () => { const t = $('sAdd').value; if (!t.trim()) return; sAddFromText(t); $('sAdd').value = ''; };
$('sAdd').addEventListener('paste', e => {
  const t = (e.clipboardData || window.clipboardData).getData('text');
  if (!t) return;
  e.preventDefault();
  sAddFromText(t);
});
$('sMe').addEventListener('change', e => {
  if (creditCheck(e.target.value)) { e.target.value = sMeta.me ? '@' + sMeta.me : ''; return; }
  sMeta.me = cleanUser(e.target.value); saveS();
});
$('sSearch').addEventListener('input', e => { sQuery = e.target.value.trim().replace(/^@/, '').toLowerCase(); sLimit = S_PAGE; renderS(); });

// نتیجه‌ی ساخت ریپلای فقط روی کاربران همین پوشه اثر می‌گذارد
function applyOutcomeS(k, type, reason, follows) {
  const u = sMeta.users[k]; if (!u) return false;
  const today = dayStr(new Date());
  if (type === 'followsme') { u.follows = !!follows; u.followsTs = Date.now(); } // چراغ سبز: این کاربر مرا دنبال می‌کند
  else if (type === 'ok') { u.clickDays = addDayTo(u.clickDays || [], today); u.retry = false; }
  else if (type === 'dup' || type === 'restricted') {
    if (u.retry) { u.whiteDays = addDayTo(u.whiteDays || [], today); u.retry = false; }
    else u.retry = true;
  } else if (type === 'followed') { // کاربر مرا دنبال می‌کند (تیک حذف روشن): از لیست حذف می‌شود و در بایگانی فالوکنندگان می‌ماند تا خروجی‌اش ممکن باشد
    sMeta.followersArchive = sMeta.followersArchive || [];
    if (!sMeta.followersArchive.some(a => a.name.toLowerCase() === k)) sMeta.followersArchive.push({ name: u.name, ts: Date.now() });
    sMeta.report = sMeta.report || [];
    sMeta.report.push({ name: u.name, reason: reason || 'شما را دنبال می‌کند؛ از لیست حذف شد', time: Date.now(), kind: 'followed' });
    sRemove(k);
  } else { u.whiteDays = addDayTo(u.whiteDays || [], today); }
  return true;
}
function sCountClick(k) {
  const u = sMeta.users[k]; if (!u) return;
  u.clickDays = addDayTo(u.clickDays || [], dayStr(new Date()));
  u.retry = false;
  saveS();
}
function sOpenUser(name) {
  const wantQuote = !!(gem.auto && gem.key);
  const k = name.toLowerCase();
  chrome.tabs.create({ url: 'https://x.com/' + name, active: true }, tab => {
    if (!tab) return;
    const skipWhy = !wantQuote ? (!gem.key ? 'کلید Gemini وارد نشده است (کشوی بالای پنل).' : 'تیک «ساخت خودکار ریپلای» خاموش است.') : '';
    chrome.storage.local.set({ ['xec_flow_' + tab.id]: { tabId: tab.id, user: name, step: 'profile', ts: Date.now(), me: sMeta.me || '', quote: wantQuote, skipWhy, folder: 's', checkFollow: true, removeFollowers: sMeta.removeFollowers !== false } });
  });
}

function sArchiveOnly() { return (sMeta.followersArchive || []).filter(a => !sMeta.users[a.name.toLowerCase()]); }
// پوشه S با هزاران کاربر: هر بار فقط یک بخش ساخته می‌شود تا پنل سبک بماند
const S_PAGE = 100;
// منوی کشویی هر ردیف: تیک S، ستاره‌ها، یادداشت، خاموش و حذف. فقط یکی باز است و با بازسازی لیست باز می‌ماند
let openDrw = '';
function drawer(id, u, items) {
  const d = document.createElement('span'); d.className = 'drw' + (openDrw === id ? ' open still' : '');
  d.dataset.id = id; d.append(...items);
  const b = document.createElement('button'); b.className = 'drwb';
  const n = starsOf(u).filter(Boolean).length;
  b.textContent = (u.smart ? 'S ' : '') + (n ? '★' + n + ' ' : '') + (u.cross ? '✕ ' : '') + '⋮';
  b.title = 'منوی این کاربر';
  b.addEventListener('click', () => {
    openDrw = openDrw === id ? '' : id;
    document.querySelectorAll('.drw').forEach(x => { x.classList.remove('still'); x.classList.toggle('open', x.dataset.id === openDrw); });
  });
  return [d, b];
}
// کلیک بیرون از منو آن را می‌بندد
document.addEventListener('click', e => {
  if (!openDrw || !e.target.isConnected || e.target.closest('.drw, .drwb')) return;
  openDrw = '';
  document.querySelectorAll('.drw.open').forEach(x => x.classList.remove('open'));
});
let sLimit = S_PAGE;
function renderS() {
  const meEl = $('sMe'); if (document.activeElement !== meEl) meEl.value = sMeta.me ? '@' + sMeta.me : '';
  const keys = sSortedKeys();
  $('sRemoveFol').checked = sMeta.removeFollowers !== false;
  { // تعداد هر دسته کنار گزینه‌های خروجی
    const arch = sArchiveOnly().length;
    const folN = keys.filter(k => sMeta.users[k].follows === true).length + arch;
    const nonN = keys.filter(k => sMeta.users[k].follows === false).length;
    const o = $('sExpKind').options;
    o[0].textContent = `خروجی از: همه (${keys.length + arch})`;
    o[1].textContent = `خروجی از: فقط فالوکنندگان من (${folN})`;
    o[2].textContent = `خروجی از: فقط کسانی که من را فالو نکرده‌اند (${nonN})`;
  }
  const shown = sQuery ? keys.filter(k => sMeta.users[k].name.toLowerCase().includes(sQuery)) : keys;
  $('sCount').textContent = sQuery ? '(' + shown.length + ' از ' + keys.length + ')' : '(' + keys.length + ')';

  fill($('sList'), el => {
    if (!shown.length) { el.innerHTML = '<div class="empty">' + (sQuery ? 'کاربری با این نام پیدا نشد' : 'موردی نیست') + '</div>'; return; }
    shown.slice(0, sLimit).forEach(k => {
      const u = sMeta.users[k];
      const row = document.createElement('div'); row.className = 'orow' + (u.off ? ' off' : '');

      // ستون اول: ساعتِ اولین توییتِ امروز (ساعت سیستم)؛ اگر امروز توییت نزده، خالی
      const fts = sFirstTs(k);
      const dEl = document.createElement('span');
      dEl.className = 'tm';
      dEl.textContent = fts ? fmtClock(fts) : '';
      dEl.title = (fts ? 'ساعت ثبت‌شده (ثابت): ' + fmtClock(fts) + ' (ساعت سیستم)' : 'هنوز ساعتی ثبت نشده؛ با کلیک بعدی بررسی می‌شود') + ' | ' + daysInList(u) + ' روز در لیست';

      let av;
      if (avatars[k]) { av = document.createElement('img'); av.loading = 'lazy'; av.decoding = 'async'; av.src = avatars[k]; av.alt = ''; } else { av = document.createElement('span'); }
      av.className = 'av';

      const a = document.createElement('a');
      a.className = 'uname ' + nameClass(u);
      a.href = 'https://x.com/' + u.name; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = '@' + u.name;
      a.addEventListener('click', ev => { ev.preventDefault(); if (u.off) return; sOpenUser(u.name); });

      const cnt = document.createElement('span'); cnt.className = 'cnt'; cnt.textContent = 'من ' + sMine(k);
      cnt.title = 'تعامل‌های من در دوره‌ی جاری (۳۰ روز، بعد هر ماه میلادی)';

      const lblS = document.createElement('label'); lblS.title = 'اسمارت';
      const cbS = document.createElement('input'); cbS.type = 'checkbox'; cbS.checked = !!u.smart;
      cbS.addEventListener('change', () => { u.smart = cbS.checked; saveS(); });
      lblS.append(cbS, document.createTextNode('S'));

      const stars = document.createElement('span'); stars.className = 'stars'; stars.title = 'ستاره‌ها';
      const st = starsOf(u);
      for (let i = 0; i < 3; i++) {
        const sEl = document.createElement('span');
        sEl.className = 'star' + (st[i] ? ' on' : ''); sEl.textContent = '★';
        sEl.addEventListener('click', () => { st[i] = !st[i]; u.stars = st; saveS(); });
        stars.appendChild(sEl);
      }

      const lblO = document.createElement('label'); lblO.className = 'offl'; lblO.title = 'خاموش کردن: بدون هیچ تعاملی و به انتهای لیست می‌رود';
      const cbO = document.createElement('input'); cbO.type = 'checkbox'; cbO.checked = !!u.off;
      cbO.addEventListener('change', () => { u.off = cbO.checked; saveS(); });
      lblO.append(cbO, document.createTextNode('⏻'));

      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.title = 'حذف از لیست';
      x.addEventListener('click', () => { if (!confirm(`@${u.name} از لیست S حذف شود؟`)) return; sRemove(k); saveS(); });

      const fd = document.createElement('span');
      const isFol = followsOf(k) === true;
      if (isFol) { fd.className = 'fdot'; fd.title = 'این کاربر شما را دنبال می‌کند' + (u.followsTs ? ' (آخرین بررسی: ' + new Date(u.followsTs).toLocaleDateString('fa-IR') + ')' : ''); }
      row.append(dEl, av, nameCell(a, k), ...(isFol ? [fd] : []), cnt, ...drawer('s:' + k, u, [lblS, stars, lblO, x]));
      el.appendChild(row);
    });
    if (shown.length > sLimit) {
      const more = document.createElement('button'); more.style.width = '100%';
      more.textContent = `نمایش ${Math.min(S_PAGE, shown.length - sLimit)} نفر بعدی (${shown.length - sLimit} مانده)`;
      more.addEventListener('click', () => { sLimit += S_PAGE; renderS(); });
      el.appendChild(more);
    }
  });

  const whiteToday = keys.filter(k => sWhite(k)).length;
  const offN = keys.filter(k => sMeta.users[k].off).length;
  renderedDay = dayStr(new Date());
  $('sCounter').innerHTML = `در لیست: <b>${keys.length}</b> نفر &nbsp;|&nbsp; امروز (سفید): <b>${whiteToday}</b> نفر` + (offN ? ` &nbsp;|&nbsp; خاموش: <b>${offN}</b>` : '');

  // گزارش (بعد از پایان نوبت): خطاها و کسانی که مرا دنبال می‌کردند و حذف شدند
  const rep = sMeta.report || [];
  const rb = $('sReport');
  $('sReportBox').hidden = auto.running || !rep.length;
  rb.innerHTML = '';
  if (!auto.running && rep.length) {
    rep.forEach(r => {
      const d = document.createElement('div'); d.className = 'orow'; d.style.marginTop = '4px';
      const a = document.createElement('a'); a.className = 'uname'; a.href = 'https://x.com/' + r.name; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = '@' + r.name;
      a.addEventListener('click', ev => { ev.preventDefault(); chrome.tabs.create({ url: 'https://x.com/' + r.name, active: true }); });
      const c = document.createElement('span'); c.className = 'cnt'; c.style.color = r.kind === 'followed' ? '#ffb86b' : '#ff8a8a'; c.style.flex = '1'; c.style.textAlign = 'right';
      c.textContent = r.reason;
      d.append(a, c); rb.appendChild(d);
    });
    const del = document.createElement('button'); del.className = 'red'; del.style.marginTop = '6px'; del.style.width = '100%';
    del.textContent = 'حذف گزارش';
    del.onclick = () => { sMeta.report = []; saveS(); };
    rb.appendChild(del);
  }

  renderSWeeks(keys);
}

function renderSWeeks(keys) {
  const curWid = weekId(Date.now());
  const weeks = new Set([curWid]);
  keys.forEach(k => (sMeta.users[k].clickDays || []).forEach(d => weeks.add(weekIdOfDay(d))));
  const list = Array.from(weeks).sort().reverse();
  const box = $('sWeeks');
  box.innerHTML = '';
  list.forEach(wid => {
    const isCur = wid === curWid;
    const key = 's:' + wid;
    const open = ui.weekOpen[key] !== undefined ? ui.weekOpen[key] : isCur;
    const w = document.createElement('div'); w.className = 'week' + (open ? '' : ' collapsed');
    const head = document.createElement('div'); head.className = 'whead';
    const arrow = document.createElement('button'); arrow.className = 'arrow gray'; arrow.textContent = open ? '▼' : '◀';
    arrow.addEventListener('click', () => { ui.weekOpen[key] = !open; saveUi(); });
    const t = document.createElement('span'); t.className = 't'; t.textContent = (isCur ? 'این هفته' : 'هفته') + ' — از ' + fa(wid);
    const del = document.createElement('button'); del.className = 'red fixed'; del.textContent = 'حذف'; del.disabled = isCur;
    del.title = isCur ? 'بعد از پایان هفته قابل حذف است' : 'حذف سوابق این هفته';
    del.addEventListener('click', () => {
      if (!confirm('سوابق این هفته حذف شود؟')) return;
      keys.forEach(k => {
        const u = sMeta.users[k];
        u.clickDays = (u.clickDays || []).filter(d => weekIdOfDay(d) !== wid);
        u.whiteDays = (u.whiteDays || []).filter(d => weekIdOfDay(d) !== wid);
      });
      saveS();
    });
    head.append(arrow, t, del);
    const body = document.createElement('div'); body.className = 'wbody';
    const rows = keys.map(k => ({ k, mine: (sMeta.users[k].clickDays || []).filter(d => weekIdOfDay(d) === wid).length })).filter(r => r.mine).sort((a, b) => b.mine - a.mine);
    if (!rows.length) body.innerHTML = '<div class="empty">سابقه‌ای نیست</div>';
    rows.forEach(r => {
      const d = document.createElement('div'); d.className = 'wrow';
      const n = document.createElement('span'); n.textContent = '@' + sMeta.users[r.k].name;
      const c = document.createElement('span'); c.textContent = `من: ${r.mine}`;
      d.append(n, c); body.appendChild(d);
    });
    w.append(head, body);
    box.appendChild(w);
  });
}

// ---- خروجی (همه / فقط فالوکنندگان / فقط غیرفالوکنندگان)
function sExportRows(kind) {
  const rows = [];
  sSortedKeys().forEach(k => {
    const u = sMeta.users[k];
    const f = u.follows === true ? 'yes' : (u.follows === false ? 'no' : '');
    if (kind === 'all' || (kind === 'fol' && f === 'yes') || (kind === 'non' && f === 'no')) rows.push({ k, u, f });
  });
  if (kind !== 'non') sArchiveOnly().forEach(a => rows.push({ k: null, u: null, name: a.name, f: 'yes', removed: true })); // فالوکنندگانی که با تیک حذف از لیست رفته‌اند
  return rows;
}
const sKindName = { all: 'all', fol: 'followers', non: 'non-followers' };
$('sExpTxt').onclick = () => {
  const kind = $('sExpKind').value;
  const rows = sExportRows(kind);
  if (!rows.length) { alert('در این دسته کاربری وجود ندارد.'); return; }
  download('s-list-' + sKindName[kind] + '.txt', rows.map(r => r.u ? r.u.name : r.name).join('\r\n'), 'text/plain');
};
$('sExpCsv').onclick = () => {
  const kind = $('sExpKind').value;
  const list = sExportRows(kind);
  if (!list.length) { alert('در این دسته کاربری وجود ندارد.'); return; }
  const rows = [['username', 'link', 'follows_me', 'removed_from_list', 'smart', 'stars', 'my_interactions', 'added', 'days_in_list', 'first_tweet_today', 'off']];
  list.forEach(r => {
    if (!r.u) { rows.push([r.name, 'https://x.com/' + r.name, 'yes', 'yes', '', '', '', '', '', '', '']); return; }
    const u = r.u, k = r.k;
    rows.push([u.name, 'https://x.com/' + u.name, r.f, '', u.smart ? 'yes' : '', starLevel(u), sMine(k), dayStr(new Date(u.added)), daysInList(u), sFirstTs(k) ? fmtClock(sFirstTs(k)) : '', u.off ? 'yes' : '']);
  });
  download('s-list-' + sKindName[kind] + '.csv', '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
};
$('sRemoveFol').addEventListener('change', e => { sMeta.removeFollowers = e.target.checked; saveS(); });
$('sClearAll').onclick = () => {
  const n = Object.keys(sMeta.users).length, a = sArchiveOnly().length;
  if (!n && !a) { alert('لیست S خالی است.'); return; }
  if (!confirm(`همه ${n} کاربر پوشه S` + (a ? ` و ${a} فالوکننده‌ی حذف‌شده‌ی بایگانی` : '') + ' حذف شود؟ این کار برگشت‌پذیر نیست؛ اگر خروجی می‌خواهی اول بگیر.')) return;
  sMeta.users = {}; sMeta.order = []; sMeta.followersArchive = []; sMeta.report = [];
  saveS();
};

// ---- کامنت‌گذاری نیمه‌خودکار و تمام‌اتوماتیک پوشه S
async function runAutoS(mode) { // 'ssemi' | 'sfull'
  if (auto.running) { if (auto.mode === mode && auto.pause) { auto.pause = false; renderAuto(); } return; }
  if (mode === 'sfull' && !fullUnlocked) return;
  const st = $(mode + 'Status');
  if (!gem.key) { st.style.color = '#ff8a8a'; st.textContent = 'اول کلید Gemini را در کشوی بالا وارد کن.'; return; }
  const cfg = readCfg(mode);
  ui.cfg = ui.cfg || {}; ui.cfg[mode] = cfg; saveUi();
  const queue = sSortedKeys().filter(k => { const u = sMeta.users[k]; return !u.off && !u.retry && !sWhite(k); }).slice(0, cfg.n);
  if (!queue.length) { st.style.color = '#7ee787'; st.textContent = 'همه کاربران امروز سفید شده‌اند.'; return; }
  auto.running = true; auto.mode = mode; auto.stop = false; auto.pause = false;
  let done = 0;
  for (let i = 0; i < queue.length; i++) {
    while (auto.pause && !auto.stop) { auto.text[mode] = 'وقفه؛ برای ادامه «شروع» را بزن.'; renderAuto(); await sleepMs(500); }
    if (auto.stop) break;
    const k = queue[i], u = sMeta.users[k];
    if (!u) continue;
    auto.text[mode] = `(${i + 1} از ${queue.length}) در حال کار روی @${u.name}...`;
    renderAuto();
    const res = await processUser(u.name, mode, { folder: 's', checkFollow: true, removeFollowers: sMeta.removeFollowers !== false, me: sMeta.me || '' });
    if (res.stopped) break;
    done++;
    const type = res.type || (res.ok ? 'ok' : 'fail');
    const name = u.name;
    applyOutcomeS(k, type, res.reason);
    if (!res.ok && type !== 'followed') {
      sMeta.report = sMeta.report || [];
      sMeta.report.push({ name, reason: ((type === 'dup' || type === 'restricted') ? '(زرد شد) ' : '') + (res.reason || 'نامشخص'), time: Date.now(), kind: 'fail' });
    }
    saveS();
    if (i < queue.length - 1 && !auto.stop) await waitCancelable(Math.round(rand(cfg.min, cfg.max)) * 1000, mode);
  }
  const stopped = auto.stop;
  auto.running = false; auto.pause = false; auto.stop = false;
  auto.text[mode] = stopped ? 'متوقف شد.' : `نوبت تمام شد (${done} نفر پردازش شد).`;
  renderAuto();
  renderS();
}
$('ssemiArrow').onclick = () => { ui.ssemiCollapsed = !ui.ssemiCollapsed; saveUi(); renderAuto(); };
$('sfullArrow').onclick = () => { ui.sfullCollapsed = !ui.sfullCollapsed; saveUi(); renderAuto(); };
$('ssemiStart').onclick = () => runAutoS('ssemi');
$('ssemiStop').onclick = () => { auto.stop = true; };
$('sfullStart').onclick = () => runAutoS('sfull');
$('sfullPause').onclick = () => { auto.pause = true; auto.text.sfull = 'وقفه بعد از پایان نفر جاری...'; renderAuto(); };
$('sfullStop').onclick = () => { auto.stop = true; };

// با گذشت زمان، گروه‌بندی «از یک ساعت پیش به بعد» تغییر می‌کند؛ هر دقیقه پوشه S دوباره مرتب می‌شود
setInterval(() => { if (!document.hidden && ui.tab === 's') renderS(); }, 60000);

// ---------- نسخه و گزارش ریپلای ----------
$('verTag').textContent = 'v' + XEC_VERSION;
chrome.runtime.sendMessage({ type: 'version' }, res => {
  void chrome.runtime.lastError;
  if (!res || res.version !== XEC_VERSION) {
    const b = $('verBanner');
    b.hidden = false;
    b.textContent = 'فایل‌های پنل نسخه ' + XEC_VERSION + ' هستند ولی بخش پس‌زمینه اکستنشن ' + (res && res.version ? 'نسخه ' + res.version : 'قدیمی') +
      ' است. در chrome://extensions روی آیکن Reload (فلش چرخشی) بزن، نه Update؛ بعد صفحه X را Refresh کن.';
  }
});
$('flowLogBtn').onclick = () => {
  chrome.storage.local.get(['xec_flowlog', 'xec_gemini'], r => {
    const g = r.xec_gemini || {};
    const lines = [
      'XEC flow report v' + XEC_VERSION,
      'gemini key set: ' + !!g.key + ' | auto: ' + (g.auto !== false) + ' | model: ' + (g.model || '(default)'),
      'organic me: ' + (orgMeta.me || '(empty)'),
      '--- log ---'
    ].concat(r.xec_flowlog && r.xec_flowlog.length ? r.xec_flowlog : ['(هیچ مرحله‌ای ثبت نشده؛ یعنی اسکریپت صفحه اجرا نشده یا نسخه قدیمی است)']);
    $('flowLogTxt').value = lines.join('\n');
    $('flowLogTxt').select();
    navigator.clipboard.writeText($('flowLogTxt').value).catch(() => {});
  });
};

// ---------- init ----------
load();
setInterval(() => { if (renderedDay && renderedDay !== dayStr(new Date())) renderAll(); }, 30000); // با گذشتن از نیمه‌شب، سفیدی و شمارنده ریست می‌شود
chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
  const tab = tabs[0];
  if (tab && /^https:\/\/(x|twitter)\.com\//.test(tab.url || '')) {
    chrome.tabs.sendMessage(tab.id, { type: 'ping' }, res => {
      void chrome.runtime.lastError;
      if (res && res.scrolling && res.sessionId) { runningSid = res.sessionId; renderAll(); }
    });
  }
});
