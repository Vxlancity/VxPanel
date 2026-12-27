(function () {
  'use strict';

  var body = document.body;
  var rail = document.getElementById('rail');
  var scrim = document.querySelector('[data-rail-close]');
  var toggles = Array.prototype.slice.call(document.querySelectorAll('[data-rail-toggle]'));
  var lastTrigger = null;

  function setRail(open, trigger) {
    body.classList.toggle('rail-open', open);
    toggles.forEach(function (button) {
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    if (open) {
      lastTrigger = trigger || null;
      if (rail) {
        var first = rail.querySelector('a[href], button');
        if (first && first.focus) first.focus();
      }
    } else if (lastTrigger && lastTrigger.focus) {
      lastTrigger.focus();
      lastTrigger = null;
    }
  }

  toggles.forEach(function (button) {
    button.addEventListener('click', function () {
      setRail(!body.classList.contains('rail-open'), button);
    });
  });

  if (scrim) {
    scrim.addEventListener('click', function () {
      setRail(false);
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && body.classList.contains('rail-open')) setRail(false);
  });

  if (rail) {
    rail.querySelectorAll('a[href]').forEach(function (link) {
      link.addEventListener('click', function () {
        if (body.classList.contains('rail-open')) setRail(false);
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
