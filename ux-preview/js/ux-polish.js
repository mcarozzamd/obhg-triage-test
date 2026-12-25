/* OB OnCall UX & Marketability Polish Pass (v78-ux)
 * - Executive "About / Clinical Overview" modal on Start view (off by default, 1 tap from header)
 * - 1-tap "Load Demo Shift / Clear Demo" toggle on Unit Board (100% fictional DEMO cases,
 *   safe backup & restore of real board + active Clinical Clocks, zero PHI)
 * - Empty-board quick-start CTA (Demo Shift / Scan Epic Sheet)
 */
(function () {
  'use strict';

  const DEMO_ACTIVE_KEY = 'obhg_ux_demo_active_v1';
  const DEMO_BACKUP_KEY = 'obhg_ux_demo_backup_v1';

  /* =====================================================================
     1. START SCREEN: "About" Glass Pill + Clinical Overview & Demo Modal
     ===================================================================== */
  function initStartOverview() {
    const hdr = document.querySelector('header.hdr');
    if (!hdr || document.getElementById('aboutObBtn')) return;

    // Pair About pill cleanly beside the Clocks header pill (zero extra header height)
    const tools = document.createElement('div');
    tools.className = 'hdr-tools';
    const aboutBtn = document.createElement('button');
    aboutBtn.type = 'button';
    aboutBtn.id = 'aboutObBtn';
    aboutBtn.className = 'hdr-about-btn';
    aboutBtn.setAttribute('aria-haspopup', 'dialog');
    aboutBtn.setAttribute('aria-label', 'About OB OnCall clinical overview');
    aboutBtn.innerHTML = '<span aria-hidden="true">ⓘ</span><span>About</span>';
    tools.appendChild(aboutBtn);
    hdr.appendChild(tools);

    // Move #clkHeaderPill into tools once clocks.js renders it so they never overlap
    const adoptClockPill = () => {
      const cp = document.getElementById('clkHeaderPill');
      if (cp && cp.parentElement !== tools) tools.insertBefore(cp, aboutBtn);
    };
    adoptClockPill();
    setTimeout(adoptClockPill, 150);
    setTimeout(adoptClockPill, 600);
    new MutationObserver(adoptClockPill).observe(hdr, { childList: true });

    // Build modal (hidden by default so returning clinicians are never slowed down)
    const mask = document.createElement('div');
    mask.id = 'uxAboutMask';
    mask.className = 'ux-modal-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-labelledby', 'uxAboutTitle');
    mask.hidden = true;
    mask.innerHTML =
      '<div class="ux-modal">' +
        '<div class="ux-modal-hdr">' +
          '<div>' +
            '<div class="ux-modal-kicker">Clinical Decision Support · Bedside PWA</div>' +
            '<h2 id="uxAboutTitle">OB OnCall — Overview</h2>' +
            '<p class="ux-modal-sub">Built for OB hospitalists, L&amp;D nurses, and rotating residents.</p>' +
          '</div>' +
          '<button type="button" class="ux-modal-close" id="uxAboutClose" aria-label="Close overview">&times;</button>' +
        '</div>' +
        '<div class="ux-modal-body">' +
          '<div class="ux-stat-grid">' +
            '<div class="ux-stat"><div class="ux-stat-val">78 Clinical Tools</div><div class="ux-stat-lbl">27 algorithms · 51 quick cards</div></div>' +
            '<div class="ux-stat"><div class="ux-stat-val">106 Triage Rules</div><div class="ux-stat-lbl">Deterministic HPI routing + codes</div></div>' +
            '<div class="ux-stat"><div class="ux-stat-val">100% Offline</div><div class="ux-stat-lbl">Zero cloud · works in dead Wi-Fi</div></div>' +
            '<div class="ux-stat"><div class="ux-stat-val">MD · RN · Resident</div><div class="ux-stat-lbl">14 Nurse cards + Resident Mode</div></div>' +
          '</div>' +
          '<ul class="ux-pillars">' +
            '<li><strong>Instant Bedside Triage &amp; Guidelines:</strong> Type a one-line HPI for immediate visual algorithms, red-flag alerts, draft A&amp;P, and 2027-ready CPT/ICD-10 coding suggestions.</li>' +
            '<li><strong>Live Unit Board &amp; Clinical Clocks:</strong> Track 2N/2S rooms by initials only, run escalation timers (Cook, Pitocin, Severe HTN, JADA), dictate updates, or scan printed Epic sheets &amp; Haiku screenshots on-device.</li>' +
            '<li><strong>Shift-End Handoff &amp; Notes:</strong> Generate structured shift handoffs, QR board transfers, and 28 clinical note templates in seconds.</li>' +
          '</ul>' +
          '<div class="ux-privacy-box">' +
            '<strong>Zero-PHI Architecture:</strong> All board data, shift logs, and Epic OCR run 100% locally in this browser. Patient Name columns are masked white on-device before OCR reads a row; nothing is uploaded or stored on any external server.' +
          '</div>' +
          '<div class="ux-modal-actions">' +
            '<a class="ux-btn-primary" href="board.html?demo=1">Launch Live Unit Board Demo &rarr;</a>' +
            '<button type="button" class="ux-btn-secondary" id="uxAboutDone">Close</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    const open = () => { mask.hidden = false; const c = document.getElementById('uxAboutClose'); if (c) c.focus(); };
    const close = () => { mask.hidden = true; aboutBtn.focus(); };

    aboutBtn.addEventListener('click', open);
    document.getElementById('uxAboutClose').addEventListener('click', close);
    document.getElementById('uxAboutDone').addEventListener('click', close);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !mask.hidden) close(); });
  }

  /* =====================================================================
     2. UNIT BOARD: 1-Tap "Load Demo Shift / Clear Demo" + Empty-State CTA
     ===================================================================== */
  function buildFictionalDemoRows(layout) {
    // Pick real room keys dynamically from the active board layout so Demo Shift works on CSM or any site!
    const roomsFromUnit = (u, count, used) => {
      const keys = [];
      if (!u || !Array.isArray(u.rooms)) return keys;
      for (const r of u.rooms) {
        if (keys.length >= count) break;
        const rn = String(r);
        if (/tr\s*\d/i.test(rn)) continue;
        const k = u.id + ':' + rn;
        if (used.has(k)) continue;
        used.add(k);
        keys.push({ key: k, label: (u.code ? u.code + ' ' : '') + rn });
      }
      return keys;
    };
    const used = new Set();
    const ldUnit = (layout || []).find(x => x.kind === 'ld' || /north|l&d|labor/i.test(x.name || '')) || (layout || [])[0];
    const ppUnit = (layout || []).find(x => x !== ldUnit && (x.kind === 'pp' || x.kind === 'postpartum' || /south|postpartum|mother/i.test(x.name || ''))) || (layout || []).find(x => x !== ldUnit) || ldUnit;
    const ldRooms = roomsFromUnit(ldUnit, 3, used);
    const ppRooms = roomsFromUnit(ppUnit, 3, used);
    const allFallback = [];
    for (const u of (layout || [])) {
      for (const r of (u.rooms || [])) {
        allFallback.push({ key: u.id + ':' + String(r), label: (u.code ? u.code + ' ' : '') + String(r) });
      }
    }
    const rAt = (arr, idx, fbIdx) => arr[idx] || allFallback[fbIdx] || { key: '', label: 'Unassigned' };

    const r1 = rAt(ldRooms, 0, 0);
    const r2 = rAt(ldRooms, 1, 1);
    const r3 = rAt(ldRooms, 2, 2);
    const r4 = rAt(ppRooms, 0, 3);
    const r5 = rAt(ppRooms, 1, 4);
    const r6 = rAt(ppRooms, 2, 5);

    const rows = [
      {
        key: r1.key, roomRaw: r1.label, initials: 'DM1', age: '27', gp: '1/0', ga: '39w2d', gbs: 'neg',
        mode: 'labor', include: true,
        summary: 'DEMO — IOL for gestational HTN; Cook balloon in place, 3 cm / 70% / -2; reassuring Cat I'
      },
      {
        key: r2.key, roomRaw: r2.label, initials: 'DM2', age: '31', gp: '2/1', ga: '40w1d', gbs: 'pos',
        mode: 'labor', include: true,
        summary: 'DEMO — Active labor, SROM clear, epidural in place, 6 cm / 90% / -1; PCN G q4h'
      },
      {
        key: r3.key, roomRaw: r3.label, initials: 'DM3', age: '25', gp: '3/0020', ga: '33w4d', gbs: 'unknown',
        mode: 'antepartum', include: true,
        summary: 'DEMO — PPROM observation, latency abx day 2, betamethasone complete, TID NST'
      },
      {
        key: r4.key, roomRaw: r4.label, initials: 'DM4', age: '29', gp: '2/2', ga: '', gbs: '',
        mode: 'postpartum', include: true,
        summary: 'DEMO — PPD 1 SVD, preeclampsia w/ severe features, PO labetalol, repeat BP check'
      },
      {
        key: r5.key, roomRaw: r5.label, initials: 'DM5', age: '34', gp: '3/3', ga: '', gbs: '',
        mode: 'postpartum', include: true,
        summary: 'DEMO — POD 1 repeat LTCS, QBL 650 mL, ambulating, pain controlled, Hgb stable'
      },
      {
        key: r6.key, roomRaw: r6.label, initials: 'DM6', age: '23', gp: '1/1', ga: '', gbs: '',
        mode: 'postpartum', include: true,
        summary: 'DEMO — PPD 1 SVD w/ 2nd-deg laceration, breastfeeding well, AM discharge planning'
      }
    ];
    return { rows, clockRooms: [r1, r2, r4] };
  }

  function seedDemoClocks(clockRooms) {
    const CC = window.ClinicalClocks;
    if (!CC || !CC.KEY) return;
    try {
      localStorage.setItem(CC.KEY, JSON.stringify({ v: 1, clocks: [], sound: false }));
      if (typeof CC.startCustom === 'function') {
        CC.startCustom({ initials: 'DM4', room: clockRooms[2].label, roomKey: clockRooms[2].key }, { action: 'Severe HTN BP recheck (DEMO)', inMin: 12, urg: 'urgent' });
        CC.startCustom({ initials: 'DM1', room: clockRooms[0].label, roomKey: clockRooms[0].key }, { action: 'Cook balloon removal (DEMO)', inMin: 35, urg: 'routine' });
        CC.startCustom({ initials: 'DM2', room: clockRooms[1].label, roomKey: clockRooms[1].key }, { action: 'Cervical exam recheck (DEMO)', inMin: 75, urg: 'routine' });
      }
      if (typeof CC.renderAll === 'function') CC.renderAll();
    } catch (e) {}
  }

  function initBoardPolish() {
    const topLinks = document.querySelector('header.top .top-links');
    if (!topLinks || document.getElementById('demoShiftBtn')) return;

    // 1. Add prominent sticky Demo Shift banner (hidden until active)
    const banner = document.createElement('div');
    banner.id = 'demoShiftBanner';
    banner.className = 'demo-shift-banner';
    banner.setAttribute('role', 'status');
    banner.hidden = true;
    banner.innerHTML =
      '<div class="demo-shift-banner-txt">' +
        '<span class="demo-pill-tag">DEMO SHIFT</span>' +
        '<span>100% fictional cases — your real board is safely paused.</span>' +
      '</div>' +
      '<button type="button" class="demo-clear-btn" id="demoBannerClear">Clear Demo &amp; Restore</button>';
    document.body.insertBefore(banner, document.body.firstChild);

    // 2. Add 1-tap Demo Shift toggle button in header toolbar
    const demoBtn = document.createElement('button');
    demoBtn.type = 'button';
    demoBtn.id = 'demoShiftBtn';
    demoBtn.className = 'board-link demo-shift-btn';
    demoBtn.textContent = 'Demo Shift';
    const backBtn = document.getElementById('backToRooms');
    if (backBtn && backBtn.parentElement === topLinks) topLinks.insertBefore(demoBtn, backBtn);
    else topLinks.appendChild(demoBtn);

    const isDemoActive = () => {
      try { return localStorage.getItem(DEMO_ACTIVE_KEY) === '1'; } catch (e) { return false; }
    };

    const syncDemoUi = () => {
      const active = isDemoActive();
      banner.hidden = !active;
      demoBtn.classList.toggle('is-active', active);
      demoBtn.textContent = active ? 'Clear Demo' : 'Demo Shift';
      demoBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    };

    const loadDemoShift = () => {
      const B = window.OBBoard;
      if (!B || typeof B.state !== 'function' || typeof B.layout !== 'function') return;
      const st = B.state();

      // Snapshot real board + real clocks ONCE before entering Demo Shift
      if (!isDemoActive()) {
        const CC = window.ClinicalClocks;
        const backup = {
          patients: JSON.parse(JSON.stringify(st.patients || {})),
          unassigned: JSON.parse(JSON.stringify(st.unassigned || [])),
          clocks: (CC && CC.KEY) ? localStorage.getItem(CC.KEY) : null
        };
        try { localStorage.setItem(DEMO_BACKUP_KEY, JSON.stringify(backup)); } catch (e) {}
      }

      const { rows, clockRooms } = buildFictionalDemoRows(B.layout());
      const validKeys = [];
      for (const u of (B.layout() || [])) {
        for (const r of (u.rooms || [])) validKeys.push(u.id + ':' + String(r));
      }
      B.importRows(rows, 'replace', validKeys);
      seedDemoClocks(clockRooms);

      try { localStorage.setItem(DEMO_ACTIVE_KEY, '1'); } catch (e) {}
      const occBtn = document.getElementById('viewOcc');
      if (occBtn) occBtn.click();
      syncDemoUi();
      if (typeof B.showToast === 'function') B.showToast('Demo Shift loaded (6 fictional cases + 3 active clocks)');
    };

    const clearDemoShift = () => {
      const B = window.OBBoard;
      const CC = window.ClinicalClocks;
      let backup = null;
      try { backup = JSON.parse(localStorage.getItem(DEMO_BACKUP_KEY) || 'null'); } catch (e) {}

      if (B && typeof B.state === 'function') {
        const st = B.state();
        st.patients = (backup && backup.patients) ? backup.patients : {};
        st.unassigned = (backup && Array.isArray(backup.unassigned)) ? backup.unassigned : [];
        st.example = false;
        if (typeof B.saveState === 'function') B.saveState();
        if (typeof B.render === 'function') B.render();
      }
      if (CC && CC.KEY) {
        try {
          if (backup && typeof backup.clocks === 'string') localStorage.setItem(CC.KEY, backup.clocks);
          else localStorage.removeItem(CC.KEY);
          if (typeof CC.renderAll === 'function') CC.renderAll();
        } catch (e) {}
      }
      try {
        localStorage.removeItem(DEMO_ACTIVE_KEY);
        localStorage.removeItem(DEMO_BACKUP_KEY);
      } catch (e) {}
      syncDemoUi();
      if (B && typeof B.showToast === 'function') B.showToast('Demo cleared — real board restored');
    };

    demoBtn.addEventListener('click', () => {
      if (isDemoActive()) clearDemoShift();
      else loadDemoShift();
    });
    document.getElementById('demoBannerClear').addEventListener('click', clearDemoShift);

    // 3. Empty-board quick-start CTA (shown only when 0 occupied rooms & no search query)
    const emptyCta = document.createElement('section');
    emptyCta.id = 'uxEmptyCta';
    emptyCta.className = 'ux-empty-cta';
    emptyCta.setAttribute('aria-label', 'Quick start');
    emptyCta.hidden = true;
    emptyCta.innerHTML =
      '<h3>Ready for shift — or giving a quick demo?</h3>' +
      '<p>Load 6 fictional demo cases with live Clinical Clocks, or scan a printed Epic sheet / Haiku screenshot on-device.</p>' +
      '<div class="ux-empty-cta-btns">' +
        '<button type="button" class="ux-empty-demo-btn" id="uxEmptyDemoBtn">Load Demo Shift</button>' +
        '<button type="button" class="ux-empty-scan-btn" id="uxEmptyScanBtn">Scan / Import Epic Sheet</button>' +
      '</div>';
    const boardEl = document.getElementById('board');
    if (boardEl && boardEl.parentElement) boardEl.parentElement.insertBefore(emptyCta, boardEl);

    document.getElementById('uxEmptyDemoBtn').addEventListener('click', loadDemoShift);
    document.getElementById('uxEmptyScanBtn').addEventListener('click', () => {
      const imp = document.getElementById('boardImportBtn');
      if (imp) imp.click();
    });

    const syncEmptyCta = () => {
      const B = window.OBBoard;
      const st = (B && typeof B.state === 'function') ? B.state() : null;
      const occCount = st ? Object.keys(st.patients || {}).length + (st.unassigned || []).length : 0;
      const q = (document.getElementById('boardSearch') || {}).value || '';
      emptyCta.hidden = !(occCount === 0 && !q.trim() && !isDemoActive());
    };

    const onBoardReady = () => {
      syncDemoUi();
      syncEmptyCta();
      if (boardEl) new MutationObserver(syncEmptyCta).observe(boardEl, { childList: true, subtree: false });
      const searchEl = document.getElementById('boardSearch');
      if (searchEl) searchEl.addEventListener('input', syncEmptyCta);

      // Auto-launch Demo Shift if linked via board.html?demo=1
      try {
        const sp = new URLSearchParams(location.search);
        if (sp.get('demo') === '1') {
          loadDemoShift();
          sp.delete('demo');
          const qs = sp.toString();
          history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
        }
      } catch (e) {}
    };

    if (window.OBBoardReady) onBoardReady();
    else document.addEventListener('obboard-ready', onBoardReady, { once: true });
    setTimeout(syncEmptyCta, 400);

    window.OBUXDemo = { loadDemoShift, clearDemoShift, isDemoActive };
  }

  function boot() {
    if (document.getElementById('view-start')) initStartOverview();
    if (document.getElementById('boardImportBtn')) initBoardPolish();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
