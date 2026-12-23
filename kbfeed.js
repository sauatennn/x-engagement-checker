// وقتی تیک «کیبورد» روشن است، کلیدهای زده‌شده در صفحه‌ی X برای پنجره‌ی جدای بالن فرستاده می‌شود (ذخیره نمی‌شود)
(() => {
  let on = false;
  const read = s => { on = !!(s && s.kbMode); };
  chrome.storage.local.get('xec_settings', r => read(r.xec_settings));
  chrome.storage.onChanged.addListener(ch => { if (ch.xec_settings) read(ch.xec_settings.newValue); });
  window.addEventListener('keydown', e => {
    if (!on || !e.isTrusted) return;
    if (e.composedPath().some(n => n && (n.id === 'xec-flow-box' || n.id === 'xec-tip' || n.type === 'password'))) return;
    try {
      const p = chrome.runtime.sendMessage({ type: 'xec_key', key: e.key, code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
      if (p && p.catch) p.catch(() => {});
    } catch (err) {}
  }, true);
})();
