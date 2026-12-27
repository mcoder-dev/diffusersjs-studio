(() => {
  // Glowing segmented control: slide the thumb under the active item.
  const modes = document.getElementById('modes');
  const thumb = document.getElementById('modesThumb');
  if (!modes || !thumb) return;

  const items = [...modes.querySelectorAll('[data-mode]')];
  let frame = 0;
  let ready = false;

  const measure = () => {
    const active = items.find((item) => item.getAttribute('aria-pressed') === 'true');
    if (!active) return;

    const group = modes.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    thumb.style.width = item.width + 'px';
    thumb.style.height = item.height + 'px';
    thumb.style.transform = `translate(${item.left - group.left}px, ${item.top - group.top}px)`;

    if (!ready) {
      ready = true;
      requestAnimationFrame(() => modes.classList.add('is-ready'));
    }
  };

  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  };

  const observer = new MutationObserver(schedule);
  for (const item of items) {
    observer.observe(item, { attributes: true, attributeFilter: ['aria-pressed'] });
  }

  new ResizeObserver(schedule).observe(modes);
  window.addEventListener('resize', schedule);
  document.fonts?.ready.then(schedule);
  measure();
})();
