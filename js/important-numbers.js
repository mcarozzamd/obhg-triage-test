/* OB OnCall v94 — 1-Tap Important Hospital Numbers Site Pack Drawer (zero-PHI, CSP-safe) */
(function (root) {
  'use strict';

  let maskEl = null;
  let lastTrigger = null;

  function activeSite() {
    if (root.OBSites && typeof root.OBSites.current === 'function') {
      return root.OBSites.current();
    }
    if (root.OB_SITES && root.OB_SITES.length) {
      return root.OB_SITES[0];
    }
    return null;
  }

  function formatTel(item) {
    if (item && item.tel) {
      return item.tel.indexOf('tel:') === 0 ? item.tel : 'tel:' + item.tel;
    }
    const digits = String((item && item.phone) || '').replace(/[^0-9+]/g, '');
    if (!digits) return '#';
    if (digits.indexOf('+') === 0) return 'tel:' + digits;
    if (digits.length === 10) return 'tel:+1' + digits;
    return 'tel:' + digits;
  }

  function ensureModal() {
    if (maskEl) return maskEl;
    const mask = document.createElement('div');
    mask.id = 'importantNumbersMask';
    mask.className = 'in-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-labelledby', 'importantNumbersTitle');
    mask.hidden = true;

    const sheet = document.createElement('div');
    sheet.className = 'in-sheet';

    const head = document.createElement('div');
    head.className = 'in-head';

    const headLeft = document.createElement('div');
    const title = document.createElement('h2');
    title.id = 'importantNumbersTitle';
    title.textContent = 'Important Numbers';
    const sub = document.createElement('p');
    sub.id = 'importantNumbersSite';
    sub.className = 'in-head-sub';
    headLeft.appendChild(title);
    headLeft.appendChild(sub);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'in-close';
    closeBtn.id = 'importantNumbersClose';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', closeDrawer);

    head.appendChild(headLeft);
    head.appendChild(closeBtn);

    const body = document.createElement('div');
    body.id = 'importantNumbersBody';
    body.className = 'in-body';

    sheet.appendChild(head);
    sheet.appendChild(body);
    mask.appendChild(sheet);

    mask.addEventListener('click', function (ev) {
      if (ev.target === mask) closeDrawer();
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && maskEl && maskEl.classList.contains('show')) {
        closeDrawer();
      }
    });

    document.body.appendChild(mask);
    maskEl = mask;
    return maskEl;
  }

  function renderDirectory() {
    const mask = ensureModal();
    const site = activeSite();
    const siteEl = mask.querySelector('#importantNumbersSite');
    const bodyEl = mask.querySelector('#importantNumbersBody');

    siteEl.textContent = site && site.name ? site.name : 'Hospital Directory';
    bodyEl.textContent = '';

    if (!site || !Array.isArray(site.importantNumbers) || !site.importantNumbers.length) {
      const empty = document.createElement('p');
      empty.className = 'in-empty';
      empty.textContent = 'No hospital numbers configured for this site yet.';
      bodyEl.appendChild(empty);
      return;
    }

    if (site.importantNumbersNote) {
      const note = document.createElement('p');
      note.className = 'in-note' + (site.isDemoNumbers ? ' is-demo' : '');
      note.textContent = site.importantNumbersNote;
      bodyEl.appendChild(note);
    }

    site.importantNumbers.forEach(function (group) {
      const sec = document.createElement('section');
      sec.className = 'in-group';

      const h3 = document.createElement('h3');
      h3.className = 'in-group-title';
      h3.textContent = group.group || 'Unit Numbers';
      sec.appendChild(h3);

      const list = document.createElement('div');
      list.className = 'in-list';

      (group.items || []).forEach(function (item) {
        const row = document.createElement('div');
        row.className = 'in-row';

        const info = document.createElement('div');
        info.className = 'in-info';

        const lbl = document.createElement('div');
        lbl.className = 'in-label';
        lbl.textContent = item.label || '';
        info.appendChild(lbl);

        const meta = document.createElement('div');
        meta.className = 'in-meta';

        const num = document.createElement('span');
        num.className = 'in-num';
        num.textContent = item.phone || '';
        meta.appendChild(num);

        if (item.ext) {
          const ext = document.createElement('span');
          ext.className = 'in-ext';
          ext.textContent = 'In-house ' + item.ext;
          meta.appendChild(ext);
        }

        info.appendChild(meta);
        row.appendChild(info);

        const callLink = document.createElement('a');
        callLink.className = 'in-call';
        callLink.href = formatTel(item);
        callLink.setAttribute('aria-label', 'Call ' + (item.label || '') + ' at ' + (item.phone || ''));
        callLink.textContent = 'Call';
        row.appendChild(callLink);

        list.appendChild(row);
      });

      sec.appendChild(list);
      bodyEl.appendChild(sec);
    });
  }

  function openDrawer(triggerEl) {
    lastTrigger = triggerEl || document.activeElement || null;
    renderDirectory();
    const mask = ensureModal();
    mask.hidden = false;
    mask.classList.add('show');
    const closeBtn = mask.querySelector('#importantNumbersClose');
    if (closeBtn) closeBtn.focus();
  }

  function closeDrawer() {
    if (!maskEl) return;
    maskEl.classList.remove('show');
    maskEl.hidden = true;
    if (lastTrigger && typeof lastTrigger.focus === 'function') {
      try { lastTrigger.focus(); } catch (e) {}
    }
  }

  function bindTriggers() {
    document.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-important-numbers]') : null;
      if (!btn) return;
      ev.preventDefault();
      openDrawer(btn);
    });
    const sel = document.getElementById('programSite');
    if (sel) {
      sel.addEventListener('change', function () {
        if (maskEl && maskEl.classList.contains('show')) {
          renderDirectory();
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTriggers);
  } else {
    bindTriggers();
  }

  root.OBImportantNumbers = {
    open: openDrawer,
    close: closeDrawer,
    render: renderDirectory
  };
})(typeof self !== 'undefined' ? self : this);
