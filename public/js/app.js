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

  // Loading state: show the cut-corner skeleton while the next page loads.
  var navigating = false;
  var navTimer = null;

  function startNavigating() {
    if (navigating) return;
    navigating = true;
    body.classList.add('is-navigating');
    body.setAttribute('aria-busy', 'true');
    navTimer = window.setTimeout(stopNavigating, 8000);
  }

  function stopNavigating() {
    if (navTimer) window.clearTimeout(navTimer);
    navTimer = null;
    navigating = false;
    body.classList.remove('is-navigating');
    body.removeAttribute('aria-busy');
  }

  window.addEventListener('pageshow', stopNavigating);

  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link) return;
    if (link.target && link.target !== '_self') return;
    if (link.hasAttribute('download')) return;
    var href = link.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#' || /^(mailto:|tel:|javascript:)/i.test(href)) return;
    if (link.origin !== window.location.origin) return;
    if (link.pathname === window.location.pathname && link.search === window.location.search) return;
    if (link.closest('[data-palette]')) return;
    startNavigating();
  });

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || event.defaultPrevented || form.target) return;
    startNavigating();
  });

  // Command palette: Ctrl+K (Cmd+K on a Mac) or the search button in the strip.
  var palette = document.querySelector('[data-palette]');
  if (palette) {
    var paletteInput = palette.querySelector('[data-palette-input]');
    var paletteList = palette.querySelector('[data-palette-list]');
    var paletteEmpty = palette.querySelector('[data-palette-empty]');
    var paletteDataNode = document.getElementById('vx-palette-data');
    var paletteItems = [];
    try {
      paletteItems = JSON.parse(paletteDataNode ? paletteDataNode.textContent : '[]') || [];
    } catch (err) {
      paletteItems = [];
    }
    var paletteResults = [];
    var paletteIndex = -1;
    var paletteReturn = null;

    var paintPaletteActive = function () {
      var items = paletteList.querySelectorAll('.palette-item');
      Array.prototype.forEach.call(items, function (item, index) {
        var on = index === paletteIndex;
        item.classList.toggle('is-active', on);
        item.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on && item.scrollIntoView) item.scrollIntoView({ block: 'nearest' });
      });
      if (paletteIndex >= 0) paletteInput.setAttribute('aria-activedescendant', 'palette-item-' + paletteIndex);
      else paletteInput.removeAttribute('aria-activedescendant');
    };

    var closePalette = function () {
      if (palette.hidden) return;
      palette.hidden = true;
      body.classList.remove('palette-shown');
      if (paletteReturn && paletteReturn.focus) paletteReturn.focus();
      paletteReturn = null;
    };

    var openPaletteItem = function (index) {
      var item = paletteResults[index];
      if (!item) return;
      closePalette();
      if (item.href === window.location.pathname + window.location.search) return;
      startNavigating();
      window.location.href = item.href;
    };

    var renderPalette = function () {
      var words = String(paletteInput.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      paletteResults = paletteItems.filter(function (item) {
        var haystack = (item.label + ' ' + item.hint).toLowerCase();
        return words.every(function (word) {
          return haystack.indexOf(word) !== -1;
        });
      });
      paletteList.textContent = '';
      paletteIndex = paletteResults.length ? 0 : -1;
      paletteResults.forEach(function (item, index) {
        var li = document.createElement('li');
        li.className = 'palette-item';
        li.id = 'palette-item-' + index;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        var link = document.createElement('a');
        link.href = item.href;
        link.tabIndex = -1;
        var label = document.createElement('span');
        label.className = 'palette-item-label';
        label.textContent = item.label;
        var hint = document.createElement('span');
        hint.className = 'palette-item-hint mono';
        hint.textContent = item.hint;
        link.appendChild(label);
        link.appendChild(hint);
        li.appendChild(link);
        li.addEventListener('mousemove', function () {
          if (paletteIndex !== index) {
            paletteIndex = index;
            paintPaletteActive();
          }
        });
        li.addEventListener('click', function () {
          openPaletteItem(index);
        });
        paletteList.appendChild(li);
      });
      paletteEmpty.hidden = paletteResults.length !== 0;
      paintPaletteActive();
    };

    var openPalette = function () {
      paletteReturn = document.activeElement;
      palette.hidden = false;
      body.classList.add('palette-shown');
      paletteInput.value = '';
      renderPalette();
      window.setTimeout(function () {
        paletteInput.focus();
      }, 0);
    };

    Array.prototype.forEach.call(document.querySelectorAll('[data-palette-open]'), function (button) {
      button.addEventListener('click', openPalette);
    });
    Array.prototype.forEach.call(palette.querySelectorAll('[data-palette-close]'), function (button) {
      button.addEventListener('click', closePalette);
    });

    paletteInput.addEventListener('input', renderPalette);
    paletteInput.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (paletteResults.length) paletteIndex = (paletteIndex + 1) % paletteResults.length;
        paintPaletteActive();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (paletteResults.length) paletteIndex = (paletteIndex - 1 + paletteResults.length) % paletteResults.length;
        paintPaletteActive();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        openPaletteItem(paletteIndex);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closePalette();
      } else if (event.key === 'Tab') {
        event.preventDefault();
      }
    });

    document.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && String(event.key).toLowerCase() === 'k') {
        event.preventDefault();
        if (palette.hidden) openPalette();
        else closePalette();
      } else if (event.key === 'Escape' && !palette.hidden) {
        closePalette();
      }
    });
  }

  // Console preview: level/text filter, local command history and the vxpanel easter egg.
  Array.prototype.forEach.call(document.querySelectorAll('[data-console]'), function (root) {
    var consoleBody = root.querySelector('[data-console-body]');
    var consoleForm = root.querySelector('[data-console-form]');
    var consoleInput = root.querySelector('#console-cmd');
    var consoleSearch = root.querySelector('[data-console-search]');
    var consoleEmpty = root.querySelector('[data-console-empty]');
    var levelButtons = Array.prototype.slice.call(root.querySelectorAll('[data-console-level]'));
    if (!consoleBody || !consoleForm || !consoleInput) return;
    var activeLevel = 'all';
    var history = [];
    var historyAt = 0;

    var applyConsoleFilter = function () {
      var query = String((consoleSearch && consoleSearch.value) || '').trim().toLowerCase();
      var visible = 0;
      Array.prototype.forEach.call(consoleBody.querySelectorAll('.log-line'), function (line) {
        var level = line.getAttribute('data-level') || 'info';
        var text = (line.textContent || '').toLowerCase();
        var show = (activeLevel === 'all' || level === activeLevel) && (!query || text.indexOf(query) !== -1);
        line.hidden = !show;
        if (show) visible += 1;
      });
      if (consoleEmpty) consoleEmpty.hidden = visible !== 0;
    };

    var timeNow = function () {
      var now = new Date();
      var pad = function (n) {
        return String(n).padStart(2, '0');
      };
      return pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    };

    var appendConsoleLine = function (level, src, text) {
      var line = document.createElement('p');
      line.className = 'log-line log-line--' + level;
      line.setAttribute('data-level', level);
      [['log-ts', timeNow()], ['log-level', level], ['log-src', src], ['log-msg', text]].forEach(function (pair) {
        var span = document.createElement('span');
        span.className = pair[0];
        span.textContent = pair[1];
        line.appendChild(span);
      });
      consoleBody.insertBefore(line, consoleEmpty || null);
      applyConsoleFilter();
      consoleBody.scrollTop = consoleBody.scrollHeight;
    };

    var appendConsoleTemplate = function (id) {
      var template = document.getElementById(id);
      if (!template) return;
      Array.prototype.forEach.call(template.content.querySelectorAll('span[data-msg]'), function (span) {
        appendConsoleLine(span.getAttribute('data-level') || 'info', span.getAttribute('data-src') || '[vxpanel]', span.getAttribute('data-msg') || '');
      });
    };

    if (consoleSearch) consoleSearch.addEventListener('input', applyConsoleFilter);
    levelButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        activeLevel = button.getAttribute('data-console-level') || 'all';
        levelButtons.forEach(function (other) {
          var on = other === button;
          other.classList.toggle('is-active', on);
          other.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        applyConsoleFilter();
      });
    });

    var runConsoleCommand = function () {
      var command = consoleInput.value.trim();
      if (!command) return;
      if (history[history.length - 1] !== command) history.push(command);
      historyAt = history.length;
      consoleInput.value = '';
      appendConsoleLine('info', '[you]', '> ' + command);
      if (command === 'vxpanel --help') appendConsoleTemplate('console-boot');
      else if (command === 'vxpanel --version') appendConsoleTemplate('console-version');
      else appendConsoleLine('warn', '[vxpanel]', 'No server is connected. "' + command + '" was not sent. Type vxpanel --help for the preview commands.');
    };

    consoleForm.addEventListener('submit', function (event) {
      event.preventDefault();
      runConsoleCommand();
    });

    consoleInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        // The real Send button stays disabled, so Enter runs the preview command here.
        event.preventDefault();
        runConsoleCommand();
      } else if (event.key === 'ArrowUp') {
        if (!history.length) return;
        event.preventDefault();
        if (historyAt > 0) historyAt -= 1;
        consoleInput.value = history[historyAt] || '';
      } else if (event.key === 'ArrowDown') {
        if (!history.length) return;
        event.preventDefault();
        if (historyAt < history.length) historyAt += 1;
        consoleInput.value = historyAt === history.length ? '' : history[historyAt] || '';
      } else if (event.key === 'Escape') {
        consoleInput.value = '';
      }
    });
  });

  // Admin area (small screens): the admin sidebar slides in like a drawer.
  var adminToggles = Array.prototype.slice.call(document.querySelectorAll('[data-admin-toggle]'));
  var adminScrim = document.querySelector('[data-admin-close]');

  function setAdminNav(open) {
    body.classList.toggle('admin-open', open);
    adminToggles.forEach(function (button) {
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    if (open) {
      var side = document.getElementById('admin-nav');
      var first = side ? side.querySelector('a[href], button') : null;
      if (first && first.focus) first.focus();
    }
  }

  adminToggles.forEach(function (button) {
    button.addEventListener('click', function () {
      setAdminNav(!body.classList.contains('admin-open'));
    });
  });

  if (adminScrim) {
    adminScrim.addEventListener('click', function () {
      setAdminNav(false);
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && body.classList.contains('admin-open')) setAdminNav(false);
  });

  // Panel updater: check and update run in the background, the page polls the status endpoint.
  var updater = document.querySelector('[data-updater]');
  if (updater) {
    var statusUrl = updater.getAttribute('data-status-url') || '/admin/update/status';
    var pollTimer = null;
    var tokenInput = updater.querySelector('input[name="_csrf"]');
    var csrfToken = tokenInput ? tokenInput.value : '';

    var setText = function (selector, text) {
      var el = document.querySelector(selector);
      if (el) el.textContent = text;
    };

    var renderUpdate = function (payload) {
      if (!payload || !payload.summary) return;
      var s = payload.summary;
      var pill = document.querySelector('[data-update-pill]');
      if (pill) {
        pill.className = 'badge badge--' + s.tone + ' update-pill';
        pill.textContent = s.statusLabel;
      }
      setText('[data-update-message]', s.message);
      setText('[data-update-installed]', s.installedLine);
      setText('[data-update-latest]', s.latestLine);
      setText('[data-update-release]', s.releaseLine);
      setText('[data-update-checked]', s.checkedLine);
      setText('[data-update-log]', s.logText);
      setText('[data-update-channel-value]', s.channelLabel);
      setText('[data-update-channel-label]', s.channelLabel);
      Array.prototype.forEach.call(document.querySelectorAll('[data-update-channel]'), function (button) {
        var on = button.getAttribute('data-update-channel') === s.channel;
        button.classList.toggle('is-active', on);
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      var channelHint = document.querySelector('[data-update-channel-hint]');
      if (channelHint) {
        channelHint.hidden = s.channel !== 'nightly';
        var hintText = channelHint.querySelector('[data-update-channel-hint-text]');
        if (hintText && s.channelNote) hintText.textContent = s.channelNote;
      }
      var restart = document.querySelector('[data-update-restart]');
      if (restart) {
        restart.hidden = !payload.restartRequired;
        if (payload.restartText) setText('[data-update-restart-text]', payload.restartText);
        var code = restart.querySelector('code');
        if (code && payload.restartCommand) code.textContent = payload.restartCommand;
      }
      var checkBtn = document.querySelector('[data-update-check-btn]');
      if (checkBtn) checkBtn.disabled = !s.canCheck;
      var applyBtn = document.querySelector('[data-update-apply-btn]');
      if (applyBtn) applyBtn.disabled = !s.canApply;
    };

    var pollUpdate = function () {
      window.clearTimeout(pollTimer);
      window
        .fetch(statusUrl, { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' })
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (payload) {
          if (!payload) return;
          renderUpdate(payload);
          if (payload.summary && payload.summary.busy) pollTimer = window.setTimeout(pollUpdate, 900);
        })
        .catch(function () {
          pollTimer = window.setTimeout(pollUpdate, 2500);
        });
    };

    var postUpdate = function (url, extra) {
      var form = new URLSearchParams({ _csrf: csrfToken });
      if (extra) {
        Object.keys(extra).forEach(function (key) {
          form.set(key, extra[key]);
        });
      }
      window
        .fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          credentials: 'same-origin',
          body: form,
        })
        .then(function (res) {
          return res
            .json()
            .catch(function () {
              return null;
            });
        })
        .then(function (payload) {
          if (payload && payload.state) renderUpdate(payload.state);
          if (payload && payload.error) setText('[data-update-message]', payload.error);
          if (payload && payload.busy) setText('[data-update-message]', 'An update task is already running. Wait until it finishes.');
          pollUpdate();
        })
        .catch(function () {
          setText('[data-update-message]', 'The panel could not be reached. Reload the page and try again.');
        });
    };

    Array.prototype.forEach.call(document.querySelectorAll('[data-update-channel]'), function (button) {
      button.addEventListener('click', function (event) {
        event.preventDefault();
        var channel = button.getAttribute('data-update-channel') || 'stable';
        if (button.getAttribute('aria-pressed') === 'true') return;
        if (channel === 'nightly') {
          var form = button.closest('[data-update-channel-form]');
          var warning = (form && form.getAttribute('data-nightly-warning')) || 'Nightly contains unfinished test builds. Things can break, stop working or change without notice.';
          if (!window.confirm(warning)) return;
          postUpdate('/admin/update/channel', { channel: channel, confirm: '1' });
          return;
        }
        postUpdate('/admin/update/channel', { channel: channel });
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-update-check]'), function (form) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        postUpdate(form.getAttribute('action') || '/admin/update/check');
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-update-apply]'), function (form) {
      form.addEventListener('submit', function (event) {
        // The shared data-confirm handler above already asked; stop when it was cancelled.
        if (event.defaultPrevented) return;
        event.preventDefault();
        postUpdate(form.getAttribute('action') || '/admin/update/apply');
      });
    });

    // The page was opened while a task was running: keep the status fresh.
    var initialPill = document.querySelector('[data-update-pill]');
    if (initialPill && /^(Checking|Downloading|Installing)$/.test(initialPill.textContent || '')) pollUpdate();
  }
})();
