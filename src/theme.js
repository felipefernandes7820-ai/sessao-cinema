export const THEMES = ['dark', 'light', 'system'];
export function resolveTheme(preference, lightSystem) {
  return preference === 'system' ? (lightSystem ? 'light' : 'dark') : THEMES.includes(preference) ? preference : 'dark';
}

export function initTheme() {
  const media = matchMedia('(prefers-color-scheme: light)');
  const key = 'sessao-theme';
  let preference = 'dark';
  try { preference = localStorage.getItem(key) || 'dark'; } catch {}
  const button = document.querySelector('#theme-toggle');
  const labels = { dark: 'Escuro', light: 'Claro', system: 'Sistema' };
  const paths = {
    dark: 'M20 15a8 8 0 0 1-11-11 8.5 8.5 0 1 0 11 11z',
    light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2',
    system: 'M3 4h18v13H3zM8 21h8m-4-4v4'
  };
  function apply() {
    if (!THEMES.includes(preference)) preference = 'dark';
    document.documentElement.dataset.theme = resolveTheme(preference, media.matches);
    document.documentElement.style.colorScheme = document.documentElement.dataset.theme;
    if (button) {
      button.setAttribute('aria-label', 'Tema atual ' + labels[preference] + '. Alterar tema');
      button.title = 'Tema atual ' + labels[preference];
      button.querySelector('path').setAttribute('d', paths[preference]);
    }
  }
  button?.addEventListener('click', () => {
    preference = THEMES[(THEMES.indexOf(preference) + 1) % THEMES.length];
    try { localStorage.setItem(key, preference); } catch {}
    apply();
  });
  media.addEventListener('change', apply);
  apply();
}
