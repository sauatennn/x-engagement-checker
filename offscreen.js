// سند پنهان: فقط برای ساخت آدرس Blob از فایل پشتیبان (service worker نمی‌تواند Blob URL بسازد)
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.target !== 'offscreen' || msg.type !== 'xec-blob') return;
  try {
    reply({ url: URL.createObjectURL(new Blob([msg.json], { type: 'application/json' })) });
  } catch (e) { reply({ error: String((e && e.message) || e) }); }
});
