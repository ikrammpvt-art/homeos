const themeButton = document.querySelector('[data-theme-toggle]');
let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

try {
  const saved = localStorage.getItem('homeos_theme');
  if (saved === 'light' || saved === 'dark') theme = saved;
} catch {}

function renderTheme() {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  if (themeButton) {
    themeButton.textContent = theme === 'dark' ? 'Use light theme' : 'Use dark theme';
    themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
    themeButton.hidden = false;
  }
}

themeButton?.addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  renderTheme();
  try { localStorage.setItem('homeos_theme', theme); } catch {}
});

renderTheme();
