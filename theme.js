(() => {
  const root = document.documentElement;
  const toggle = document.getElementById('themeToggle');
  const buttons = [...document.querySelectorAll('#themeToggle [data-theme-choice]')];
  const button = document.getElementById('theme');
  const label = document.getElementById('themeLabel');
  const icon = button?.querySelector('use');
  const themes = ['dark', 'light', 'system'];
  const names = { dark: 'Dark', light: 'Light', system: 'Auto' };
  const icons = { dark: '#i-moon', light: '#i-sun', system: '#i-auto' };
  const query = matchMedia('(prefers-color-scheme: light)');

  const resolve = (choice) =>
    choice === 'light' || (choice === 'system' && query.matches) ? 'light' : 'dark';

  function render(choice) {
    root.dataset.themeChoice = choice;
    root.dataset.theme = resolve(choice);

    if (toggle && buttons.length) {
      for (const item of buttons) {
        item.setAttribute(
          'aria-pressed',
          String(item.dataset.themeChoice === root.dataset.theme),
        );
      }
    }

    if (label) label.textContent = names[choice];
    if (icon) icon.setAttribute('href', icons[choice]);
    if (button) {
      button.title = `Theme: ${names[choice]} (click to change)`;
      button.setAttribute('aria-label', `Theme: ${names[choice]}. Change theme`);
    }
  }

  function choose(choice) {
    if (!themes.includes(choice)) choice = 'dark';
    render(choice);
    try {
      localStorage.setItem('diffusers-theme', choice);
    } catch (e) {}
  }

  render(themes.includes(root.dataset.themeChoice) ? root.dataset.themeChoice : 'dark');

  for (const item of buttons) {
    item.addEventListener('click', () => choose(item.dataset.themeChoice));
  }

  button?.addEventListener('click', () => {
    const current = root.dataset.themeChoice || 'dark';
    choose(themes[(themes.indexOf(current) + 1) % themes.length]);
  });

  query.addEventListener?.('change', () => {
    if ((root.dataset.themeChoice || 'dark') === 'system') render('system');
  });
})();
