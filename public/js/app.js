(function () {
  'use strict';

  var body = document.body;
  var toggle = document.querySelector('[data-sidebar-toggle]');
  var scrim = document.querySelector('[data-sidebar-close]');
  var sidebar = document.getElementById('sidebar');

  function setSidebar(open) {
    body.classList.toggle('sidebar-open', open);
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && sidebar) {
      var first = sidebar.querySelector('a, button');
      if (first && first.focus) first.focus();
    } else if (!open && toggle) {
      toggle.focus();
    }
  }

  if (toggle) {
    toggle.addEventListener('click', function () {
      setSidebar(!body.classList.contains('sidebar-open'));
    });
  }
  if (scrim) {
    scrim.addEventListener('click', function () {
      setSidebar(false);
    });
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && body.classList.contains('sidebar-open')) setSidebar(false);
  });
  if (sidebar) {
    sidebar.querySelectorAll('a[href]').forEach(function (link) {
      link.addEventListener('click', function () {
        if (body.classList.contains('sidebar-open')) {
          body.classList.remove('sidebar-open');
          if (toggle) toggle.setAttribute('aria-expanded', 'false');
        }
      });
    });
  }

  // Ask before a form runs a destructive action.
  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      var message = form.getAttribute('data-confirm') || 'Are you sure?';
      if (!window.confirm(message)) event.preventDefault();
    });
  });

  // Copy buttons (API key reveal).
  document.querySelectorAll('[data-copy]').forEach(function (button) {
    button.addEventListener('click', function () {
      var target = document.querySelector(button.getAttribute('data-copy'));
      if (!target) return;
      var text = target.textContent || '';
      var done = function () {
        var old = button.innerHTML;
        button.textContent = 'Copied';
        window.setTimeout(function () {
          button.innerHTML = old;
        }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {});
      } else {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        try {
          document.execCommand('copy');
          done();
        } catch (err) {
          /* Nothing to do. The key is visible and can be copied by hand. */
        }
        area.remove();
      }
    });
  });
})();
