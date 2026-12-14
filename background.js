// X Engagement Checker — Creators: @NewsTeleC & Claude (Anthropic)
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

const FIXED = `
You write ONE reply (a comment answering the post) to the post given by the user, strictly following the rules above.
Respond ONLY with a JSON object, no markdown, in this exact shape:
{"ok": boolean, "quote": string, "fa": string, "summary": string, "reason": string}
- quote: the exact text to publish as the reply, at most 270 characters.
- fa: a natural Persian translation of quote.
- Do not guess the author's gender. Never address them with gendered words such as sir, madam, maam, bro, dude, girl, queen, king. If you address them directly, use the word friend, and only when it fits naturally.
- summary: a Persian summary of the original post in at most 5 short lines (separate the lines with a newline) that covers its key points: the main claim, important facts, numbers, names and the conclusion.
- reason: if ok is false, a short Persian explanation of why a quote could not be written (rules forbid it, post is an ad, no meaningful content, etc.). Otherwise an empty string.`;

// ---- چند مدل Gemini: از اولین مدل لیست شروع می‌شود و با هر خطا به مدل بعدی می‌رود ----
const DEFAULT_MODELS = 'gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-2.5-flash, gemini-2.5-flash-lite';
function parseModels(m) {
  const l = String(m || '').split(/[,\n;،]+/).map(s => s.trim()).filter(Boolean);
  return l.length ? l : DEFAULT_MODELS.split(',').map(s => s.trim());
}
async function postGemini(key, model, body) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data.error && data.error.message) || ('HTTP ' + res.status);
      // کلید نامعتبر/ممنوع: امتحان مدل‌های دیگر فایده‌ای ندارد
      const fatal = res.status === 401 || res.status === 403 || /API key (not valid|expired)|API_KEY_INVALID/i.test(msg);
      return { error: msg, fatal };
    }
    return { data };
  } catch (e) {
    return { error: e && e.name === 'AbortError' ? 'زمان پاسخ تمام شد' : String((e && e.message) || e) };
  } finally { clearTimeout(timer); }
}
const jsonFrom = data => {
  const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
  const text = parts.map(p => p.text || '').join('').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(text); } catch (e) { return null; }
};
// parse(json) → نتیجه یا null؛ اگر null باشد مدل بعدی امتحان می‌شود
async function withModels(key, modelStr, body, parse) {
  const models = parseModels(modelStr);
  const errs = [];
  for (const m of models) {
    const r = await postGemini(key, m, body);
    if (r.error) { errs.push(`${m}: ${String(r.error).slice(0, 90)}`); if (r.fatal) break; continue; }
    const j = jsonFrom(r.data);
    const out = j && parse(j);
    if (out) { out.model = m; return out; }
    errs.push(`${m}: پاسخ قابل خواندن نبود`);
  }
  return { error: (errs.length > 1 ? 'همه مدل‌ها خطا دادند — ' : '') + errs.join(' | ') };
}

// قوانین ظاهری که با کد هم اعمال می‌شوند (علاوه بر درخواست از مدل): حروف کوچک، بدون خط تیره
function enforceRules(text, rules) {
  let t = String(text || '');
  const r = String(rules || '');
  if (!r.trim()) return t;
  if (/(lower\s*case|حروف\s*کوچک)/i.test(r)) t = t.toLowerCase();
  const noDash = /(no|without|avoid|don'?t use|never use|not use)[^.\n]{0,20}(dash|hyphen)/i.test(r)
    || /(بدون|نداشته\s*باشد|نگذار|نزن|استفاده\s*نکن|نباشد)[^.\n]{0,25}(خط\s*تیره|دش)/.test(r)
    || /(خط\s*تیره|دش)[^.\n]{0,25}(نداشته|نگذار|نزن|استفاده\s*نکن|نباشد|ممنوع)/.test(r);
  if (noDash) t = t.replace(/\s*[—–―]\s*/g, ', ').replace(/\s+-\s+/g, ', ').replace(/(\p{L}|\d)-(\p{L}|\d)/gu, '$1 $2');
  return t.replace(/[ \t]{2,}/g, ' ').trim();
}

// برای ریپلایی که خود Gemini می‌سازد: خطاب جنسیت‌دار (sir / madam / bro ...) به friend تبدیل می‌شود چون جنسیت طرف مقابل معلوم نیست
const ADDR = "sir|madam|ma'?am|maam|mam|bro|brother|sis|sister|dude|man|girl|queen|king|lady|boss|mate|buddy|pal|friends?";
function neutralizeAddress(text) {
  return String(text || '')
    .replace(new RegExp('[,;:]\\s*(?:' + ADDR + ')\\s*(?=[.!?]|$|\\n)', 'gi'), ' friend')                  // "..., sir."
    .replace(new RegExp('\\b(?:my|dear)\\s+(?:' + ADDR + ')\\b(?=\\s*(?:[,.!?;:]|$))', 'gi'), 'friend')   // "thanks my friend."
    .replace(new RegExp('\\b(hey|hi|hello|yo|thanks|thank you|thx|cheers)\\s*,?\\s+(?:' + ADDR + ')\\b', 'gi'), '$1 friend'); // "hey bro"
}

// ترجمه‌ی ریپلای فارسیِ من: فقط حروف کوچک، بدون خط تیره و هیچ علامتی؛ فقط علامت سؤال برای جمله‌های پرسشی مجاز است.
// خطابی که خودم نوشته‌ام (اسم، داداش، برادر، خانم، عزیزم ...) دست‌نخورده می‌ماند؛ خطاب عمومی با کلمه‌ی کامل friend می‌آید (نه fr)
function cleanPlain(text) {
  let t = String(text || '').toLowerCase();
  t = t.replace(/\bfr\b/g, 'friend');                 // اگر مدل اشتباهاً fr نوشت
  t = t.replace(/['’`]/g, '');                         // dont ، im
  t = t.replace(/[؟？]/g, '?');                        // علامت سؤال فارسی/عریض ← ?
  t = t.replace(/[^\p{L}\p{N}\s?]/gu, ' ');            // خط تیره، نقطه، ویرگول، ایموجی و ... حذف می‌شوند (فقط ? می‌ماند)
  t = t.replace(/\s*\?[\s?]*/g, '? ');                // «word ?» ← «word?» ، «??» ← «?»
  t = t.replace(/^\?\s*/, '');                        // علامت سؤالِ تنها در ابتدای متن بی‌معنی است
  return t.replace(/\s+/g, ' ').trim();
}

async function callGemini({ key, model, rules, tweet }) {
  if (!key) return { error: 'کلید Gemini وارد نشده است.' };
  const body = {
    systemInstruction: { parts: [{ text: ((rules || '').trim() || 'Write a short, thoughtful reply.') + '\n' + FIXED }] },
    contents: [{ role: 'user', parts: [{ text: `Post author: @${tweet.author}\nPosted at: ${tweet.time || 'unknown'}\nPost text:\n${tweet.text}` }] }],
    generationConfig: { temperature: 0.8, responseMimeType: 'application/json' }
  };
  return withModels(key, model, body, j => ({ ok: !!j.ok, quote: enforceRules(neutralizeAddress(String(j.quote || '').trim()), rules), fa: String(j.fa || '').trim(), summary: String(j.summary || '').trim(), reason: String(j.reason || '').trim() }));
}

// کارهای کوتاه: خلاصه فارسی تویت، ترجمه فارسی کامنت، و تبدیل متن فارسی من به انگلیسیِ اصلاح‌شده
const TASKS = {
  summary: 'You summarize a post for a Persian reader. Respond ONLY with a JSON object {"fa": string}. fa = a Persian summary in at most 5 short lines (separate the lines with a newline) that covers the key points of the post: the main claim, important facts, numbers, names and the conclusion. Do not add hashtags or your own opinion.',
  translate: 'Translate the given comment into natural Persian. Respond ONLY with a JSON object {"fa": string}.',
  polish: 'The user wrote a short reply in Persian. Translate it into natural English, staying as close as possible to the user\'s own wording, meaning, sentence structure and tone. Only fix grammar and spelling; do not add, remove or invent ideas, greetings or extra sentences. Write ONLY in lowercase letters. Do not use any punctuation or symbols, with one exception: when a sentence is a question, end that sentence with a question mark (?). Use no other punctuation at all: no dashes, no hyphens, no commas, no periods, no exclamation marks, no quotes, no apostrophes, no emojis, no hashtags. Use only letters, numbers, spaces and the question mark for questions (never put a question mark after a statement). Addressing the other person: if the user wrote a name or an explicit term of address (for example a name, brother, sister, sir, madam, lady, dear, my dear), keep it faithfully and do NOT replace it with friend. Only when the user addresses the other person in a generic way without any name or gendered term (for example the Persian words for friend or buddy) write the full word friend. Never use the abbreviation fr. Do not add any address the user did not write. For a third person whose gender is unknown use they. Respond ONLY with a JSON object {"en": string}.'
};
async function geminiTask({ key, model, kind, text }) {
  if (!key) return { error: 'کلید Gemini وارد نشده است.' };
  let sys = TASKS[kind];
  if (!sys) return { error: 'نوع کار نامعتبر است.' };
  const body = {
    systemInstruction: { parts: [{ text: sys }] },
    contents: [{ role: 'user', parts: [{ text: String(text || '') }] }],
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json' }
  };
  return withModels(key, model, body, j => (j.fa || j.en) ? { fa: String(j.fa || '').trim(), en: kind === 'polish' ? cleanPlain(String(j.en || '').trim()) : String(j.en || '').trim() } : null);
}

async function listModels(key) {
  if (!key) return { error: 'کلید Gemini وارد نشده است.' };
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', { headers: { 'x-goog-api-key': key } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: (data.error && data.error.message) || ('HTTP ' + res.status) };
  const names = (data.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''));
  return { models: names };
}

const XEC_VERSION = chrome.runtime.getManifest().version; // همیشه همان شماره‌ی manifest.json

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'version') { reply({ version: XEC_VERSION }); return; }
  if (msg.type === 'whoami') { reply({ tabId: sender.tab ? sender.tab.id : null }); return; }
  if (msg.type === 'gemini') { callGemini(msg).then(reply, e => reply({ error: String((e && e.message) || e) })); return true; }
  if (msg.type === 'gemini_task') { geminiTask(msg).then(reply, e => reply({ error: String((e && e.message) || e) })); return true; }
  if (msg.type === 'gemini_models') { listModels(msg.key).then(reply, e => reply({ error: String((e && e.message) || e) })); return true; }
});
