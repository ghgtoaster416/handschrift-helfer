// Colour themes. The colours themselves live in styles.css ([data-theme='…'] blocks);
// index.html sets the stored theme before the first paint (same storage key and ids as here).

export const THEMES = [
  { id: 'klassisch', name: 'Klassisch' },
  { id: 'papier', name: 'Papier' },
  { id: 'salbei', name: 'Salbei' },
  { id: 'lavendel', name: 'Lavendel' },
  { id: 'nacht', name: 'Nacht' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
/** 'auto' follows the iPad: Klassisch by day, Nacht in dark mode */
export type ThemeChoice = ThemeId | 'auto';

const KEY = 'hh.theme';
const dark = () => window.matchMedia('(prefers-color-scheme: dark)');

export function storedTheme(): ThemeChoice {
  const t = localStorage.getItem(KEY);
  return t === 'auto' || THEMES.some((x) => x.id === t) ? (t as ThemeChoice) : 'klassisch';
}

const resolve = (c: ThemeChoice): ThemeId => (c === 'auto' ? (dark().matches ? 'nacht' : 'klassisch') : c);

let switching: ReturnType<typeof setTimeout> | undefined;

function apply(c: ThemeChoice, animate: boolean) {
  const root = document.documentElement;
  const id = resolve(c);
  if (root.dataset.theme === id) return;
  if (animate) {
    // colours glide over for a moment (see html.theme-switching in styles.css)
    root.classList.add('theme-switching');
    clearTimeout(switching);
    switching = setTimeout(() => root.classList.remove('theme-switching'), 450);
  }
  root.dataset.theme = id;
  // the browser bar takes the page colour, so it blends in
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#f4f6fa');
}

/** at start: the stored theme, and follow the iPad's light/dark switch when on 'auto' */
export function initTheme() {
  apply(storedTheme(), false);
  dark().addEventListener('change', () => storedTheme() === 'auto' && apply('auto', true));
}

export function setTheme(c: ThemeChoice) {
  localStorage.setItem(KEY, c);
  apply(c, true);
}
