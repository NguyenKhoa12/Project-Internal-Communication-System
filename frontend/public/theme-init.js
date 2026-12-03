try {
  document.documentElement.dataset.theme = localStorage.getItem('app_theme') === 'dark' ? 'dark' : 'light';
} catch {
  document.documentElement.dataset.theme = 'light';
}
