export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'localdoc-theme';

/** Dark is the default. The choice is stored only in this browser's localStorage. */
export function getInitialTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage unavailable: keep the theme for this session only.
  }
}
