import { setLanguage } from './i18n.js';

export function initPreferences(onLanguageChange) {
  const root = document.documentElement,
    footer = document.querySelector('.site-footer'),
    modes = footer.querySelectorAll('[data-theme-choice]'),
    languages = footer.querySelectorAll('[data-language-choice]'),
    themeColor = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme) {
    root.dataset.theme = theme;
    themeColor.content = getComputedStyle(root).getPropertyValue('--bg').trim();
    for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
  }

  function applyLanguage(language) {
    setLanguage(language);
    for (const button of languages)
      button.setAttribute('aria-pressed', String(button.dataset.languageChoice === language));
    onLanguageChange();
  }

  let language = 'zh-CN',
    theme = root.dataset.theme === 'light' ? 'light' : 'dark';
  try {
    if (localStorage.getItem('rigslots.language') === 'en') language = 'en';
    if (localStorage.getItem('rigslots.theme') === 'light') theme = 'light';
  } catch {
    // The controls also work when storage is unavailable.
  }
  applyTheme(theme);
  applyLanguage(language);
  footer.hidden = false;

  function save(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Keep the selection for the current page.
    }
  }

  for (const button of modes) {
    button.addEventListener('click', () => {
      const theme = button.dataset.themeChoice;
      applyTheme(theme);
      save('rigslots.theme', theme);
    });
  }
  for (const button of languages) {
    button.addEventListener('click', () => {
      const language = button.dataset.languageChoice;
      applyLanguage(language);
      save('rigslots.language', language);
    });
  }
}
