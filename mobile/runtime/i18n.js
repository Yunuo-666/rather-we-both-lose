const storagePrefix = document.querySelector('meta[name="doubleloss-storage"]')?.content === 'mobile'
  ? 'doubleLoss.mobile.' : 'doubleLoss.';
const mobilePresentation = storagePrefix === 'doubleLoss.mobile.';
const storageKey = suffix => storagePrefix + suffix;
const languageKey = storageKey('language');
const urlLanguage = new URL(location.href).searchParams.get('lang');
const supportedLanguage = value => value === 'zh' || value === 'en';
let language = 'zh';
try {
  const saved = localStorage.getItem(languageKey);
  if (supportedLanguage(saved)) language = saved;
} catch { /* Use the default when storage is unavailable. */ }
if (supportedLanguage(urlLanguage)) language = urlLanguage;

// Messages keep their parameters so switching language only updates the DOM.
const msg = (key, ...args) => ({ key, args });
function translate(value) {
  if (typeof value !== 'object') return String(value);
  const template = (mobilePresentation && mobileMessages[value.key] || messages[value.key])[language];
  return template.replace(/\{(coin:)?(\d+)\}/g, (_, unit, i) => {
    const argument = value.args[i];
    if (unit) return messages[Number(argument) === 1 ? 'oneCoin' : 'coins'][language];
    return translate(argument);
  });
}

const textBindings = new WeakMap();
const attributeBindings = new WeakMap();
function localText(value) {
  const node = document.createTextNode(translate(value));
  if (typeof value === 'object') textBindings.set(node, value);
  return node;
}
function localAttribute(element, name, value) {
  const attrs = attributeBindings.get(element) || {};
  attrs[name] = value;
  attributeBindings.set(element, attrs);
  element.setAttribute(name, translate(value));
}
function applyLanguage() {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (textBindings.has(node)) node.data = translate(textBindings.get(node));
    for (const [name, value] of Object.entries(attributeBindings.get(node) || {})) {
      node.setAttribute(name, translate(value));
    }
  }
  for (const button of document.querySelectorAll('[data-language]')) {
    button.setAttribute('aria-pressed', String(language === button.dataset.language));
  }
  try { localStorage.setItem(languageKey, language); } catch { /* Keep this visit's choice. */ }
}

// Bind static text in place, preserving inline controls, links and output nodes.
function bindPageText() {
  for (const element of document.querySelectorAll('[data-i18n]')) {
    const nodes = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.data.trim());
    element.dataset.i18n.split(' ').forEach((key, i) => {
      if (key === '-') return;
      const node = nodes[i];
      const leading = node.data.match(/^\s*/)[0];
      const trailing = node.data.match(/\s*$/)[0];
      textBindings.set(node, msg('padded', leading, msg(key), trailing));
    });
  }
  for (const name of ['alt', 'aria-label']) {
    for (const element of document.querySelectorAll('[data-i18n-' + name + ']')) {
      localAttribute(element, name, msg(element.getAttribute('data-i18n-' + name)));
    }
  }
}
bindPageText();
applyLanguage();
document.querySelector('.language-switch').addEventListener('click', event => {
  const button = event.target.closest('[data-language]');
  if (!button) return;
  language = button.dataset.language;
  const url = new URL(location.href);
  url.searchParams.set('lang', language);
  history.replaceState(history.state, '', url);
  applyLanguage();
});
