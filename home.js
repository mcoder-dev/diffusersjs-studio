(() => {
  const create = document.getElementById('homeCreate');
  create?.addEventListener('click', () => {
    document.getElementById('prompt')?.focus();
  });

  // Clean select for the lyrics language: a real listbox synced with #language.
  const select = document.getElementById('language');
  const wrap = document.getElementById('languageSelect');
  const trigger = document.getElementById('languageTrigger');
  const menu = document.getElementById('languageMenu');
  const valueLabel = document.getElementById('languageValue');

  if (select && wrap && trigger && menu && valueLabel) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    const getNativeValue = descriptor?.get;
    const setNativeValue = descriptor?.set;
    let isOpen = false;
    let typeahead = '';
    let typeaheadTimer = 0;

    const items = () => [...menu.querySelectorAll('.select-option')];
    const itemAt = (index) => items()[index];

    function sync() {
      const option = select.options[select.selectedIndex];
      valueLabel.textContent = option ? option.textContent : '';
      const current = getNativeValue ? getNativeValue.call(select) : select.value;
      for (const item of items()) {
        item.setAttribute('aria-selected', String(item.dataset.value === current));
      }
    }

    function populate() {
      const options = [...select.options];
      menu.replaceChildren(
        ...options.map((option, index) => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'select-option';
          item.id = `language-option-${index}`;
          item.dataset.value = option.value;
          item.setAttribute('role', 'option');
          item.innerHTML = '<svg class="icon check" aria-hidden="true"><use href="#i-check"/></svg><span></span>';
          item.querySelector('span').textContent = option.textContent;
          item.addEventListener('click', () => choose(option.value, true));
          return item;
        }),
      );
      sync();
    }

    function close(focusTrigger = false) {
      if (!isOpen) return;
      isOpen = false;
      wrap.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.hidden = true;
      if (focusTrigger) trigger.focus();
    }

    function open(startAt = 'selected') {
      if (isOpen) return;
      if (!items().length) populate();
      isOpen = true;
      wrap.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.hidden = false;

      const active =
        startAt === 'last'
          ? itemAt(items().length - 1)
          : items().find((item) => item.getAttribute('aria-selected') === 'true') ?? itemAt(0);
      active?.focus();
    }

    function choose(next, notify) {
      const current = getNativeValue ? getNativeValue.call(select) : select.value;
      if (current !== String(next)) {
        if (setNativeValue) setNativeValue.call(select, String(next));
        else select.value = String(next);
        if (notify) select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync();
      close(true);
    }

    // Keep the custom trigger in sync when the app sets #language.value directly.
    try {
      Object.defineProperty(select, 'value', {
        configurable: true,
        enumerable: true,
        get() {
          return getNativeValue ? getNativeValue.call(this) : '';
        },
        set(next) {
          if (setNativeValue) setNativeValue.call(this, next == null ? '' : String(next));
          sync();
        },
      });
    } catch (error) {}

    trigger.addEventListener('click', () => {
      if (isOpen) close();
      else open();
    });

    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!isOpen) open(event.key === 'ArrowUp' ? 'last' : 'selected');
      } else if (event.key === 'Escape') {
        close();
      }
    });

    menu.addEventListener('keydown', (event) => {
      const options = items();
      if (!options.length) return;
      const current = options.indexOf(document.activeElement);

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = current < 0 ? 0 : (current + step + options.length) % options.length;
        options[next].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      } else if (event.key === 'Tab') {
        close();
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        typeahead += event.key.toLowerCase();
        window.clearTimeout(typeaheadTimer);
        typeaheadTimer = window.setTimeout(() => {
          typeahead = '';
        }, 600);
        const match = options.find((option) =>
          option.textContent.trim().toLowerCase().startsWith(typeahead),
        );
        if (match) match.focus();
      }
    });

    document.addEventListener('pointerdown', (event) => {
      if (isOpen && !wrap.contains(event.target)) close();
    });

    wrap.addEventListener('focusout', () => {
      window.setTimeout(() => {
        if (isOpen && !wrap.contains(document.activeElement)) close();
      }, 0);
    });

    window.addEventListener('resize', () => close());
    document.getElementById('home')?.addEventListener('scroll', () => close(), { passive: true });

    populate();
    let scheduled = 0;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        populate();
      });
    }).observe(select, { childList: true });
  }
})();
