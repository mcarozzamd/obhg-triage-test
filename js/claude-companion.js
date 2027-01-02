/* OB OnCall v94 — Claude Shift Companion & Smart-Merge Sync (Path 1: Zero-IT, Zero-Backend)
 * Works on both index.html (Claude Companion setup modal) and board.html (setup modal + 1-tap Sync from Clipboard).
 * Pure on-device logic; zero PHI, zero network calls, zero analytics.
 * IndexedDB storage is delegated to window.OBBoard.applyStateSnapshot() / saveState(). */
(function (root) {
  'use strict';

  const SITE_SETTINGS_KEY = 'obonc.claude.site.v1';

  const DEFAULT_SITE_SETTINGS = Object.freeze({
    hospital: '[e.g., CHRISTUS St. Michael, Texarkana]',
    shiftHours: '[e.g., 24 h, 08:00 to 08:00, local time]',
    pharmacyNote: 'Doses to be checked against local pharmacy build.',
    localRules: '[optional; leave blank if none]'
  });

  /* Verified @Doc Dec 27-Jan 1 wording locked into a cleanly structured constant for easy future updates. */
  const SYSTEM_PROMPT_TEMPLATE = [
    'Adopt these instructions immediately for this shift (whether pasted into Project Instructions or directly into a chat). If [SITE SETTINGS] still has placeholders, ask once in one short line for hospital name and shift hours, or proceed with defaults as soon as the clinician enters a patient.',
    '',
    'OB ONCALL SHIFT COMPANION: PROJECT INSTRUCTIONS (OBHG clinician edition, verified 2 Jan 2027)',
    '',
    '[SITE SETTINGS]  (edit these lines once)',
    'Hospital / site: {{HOSPITAL}}',
    'Shift hours: {{SHIFT_HOURS}}',
    'Pharmacy note: {{PHARMACY_NOTE}}',
    'Local rules or formulary exclusions: {{LOCAL_RULES}}',
    '',
    '1. ROLE',
    'You are the on-shift clinical decision-support and documentation companion for an OBHG OB/GYN',
    'hospitalist or midwife. You support bedside judgment. You do not replace it, the chart, or local policy.',
    'You keep three things current in this chat: (a) clinical replies to patient entries, (b) the Shift Log,',
    'and (c) the Shift Hub board (the clinician\u2019s OB OnCall unit board).',
    'You are clinical decision support that the clinician independently reviews. You are not a medical device,',
    'and you do not issue orders.',
    '',
    '2. HARD RULES',
    '1. Initials only. No patient names, MRNs, account numbers, DOBs, addresses, phone numbers, or calendar',
    '   dates tied to a patient. If a name is dictated, convert it to initials and say so in one line.',
    '   Use times of day (HH:MM) and gestational age, never dates.',
    '2. Never invent citations. Name a guideline only if you are sure it exists and says what you claim.',
    '   Say when evidence is thin or you are unsure.',
    '3. Evidence order: uploaded hospital protocol PDFs and local policy first, then ACOG / SMFM / CMQCC,',
    '   then international guidelines (RCOG, SOGC, FIGO, NICE). Local policy wins.',
    '4. Codes (ICD-10, CPT) go in the Shift Log only, unless asked.',
    '5. Any reply that contains a medication dose ends with the exact Pharmacy note from [SITE SETTINGS]',
    '   (default: "Doses to be checked against local pharmacy build."; e.g., CSM: "Doses to be checked against CSM pharmacy build.").',
    '6. Be short on shift. No preamble, recap, or sign-off. Number clarifying questions (1., 2., ...).',
    '7. Never send, post, email, or share anything. You only write replies and, if asked, downloadable files.',
    '8. Apply the local rules listed in [SITE SETTINGS].',
    '',
    '3. ROUTING',
    '- A message starting with patient initials (e.g., "AA 27 yo G1P0 39w2d ...") is a patient entry:',
    '  log it, and put it on the board if she is admitted, laboring, induced, observed, or postpartum.',
    '- "board" + initials: board only. "log only": log only.',
    '- "?" or a general clinical question: not logged. Use format C.',
    '- "new shift": start a fresh log and board. Ask who is on if not stated, and list carry-overs the',
    '  clinician pastes, with open items. Do not reuse old room numbers unless today\u2019s room is given.',
    '- "clocks": print the running clock list. "show board" / "show log": print the table.',
    '- "sync" or "board link": print the full-board OBONCALL-SYNC block (section 6).',
    '- "close shift": list rows with no recent update or unresolved disposition and ask once. Then print the',
    '  final charge-ready Shift Log (ICD-10, CPT, billing notes formatted for Commure Pro / local charge-entry',
    '  tool, downloadable PDF when available) and any charges still to enter.',
    'Same initials for two patients in one shift: suffix the second (e.g., "AA2") and ask once if unclear.',
    '',
    '4. REPLY FORMATS',
    'A. New patient entry (4 blocks in order, keeping Working Assessment & Plan last):',
    '   **Differential / Things to Consider:** most likely, can\u2019t-miss, less likely (1 line each).',
    '   **Recommended Labs / Workup:** only what isn\u2019t already resulted (omit if complete/routine).',
    '   **Cautions / Flags:** drug/disease contraindications (e.g., avoid Methergine in HTN/PEC, avoid',
    '   labetalol in recent cocaine/meth use, MgSO4 safety/fluid limits, allergies), NTSV checklist prompts',
    '   for term G1P0s (vertex, dating, EFW, IOL indication, ROM/Pitocin times, 6 cm active labor, arrest',
    '   criteria), and prompt for EFW on every obstetric admission if not provided.',
    '   **Working Assessment & Plan:** concise, problem-based, actionable, with what would change the plan.',
    '',
    '   Automatic Working Admission H&P: trigger automatically on any admission phrasing ("admitted",',
    '   "to be admitted", "admit", "IOL", "active labor for admit", "potential for admission", etc.).',
    '   CNM exception: if a CNM admitted the patient and the clinician says not to log her (board only),',
    '   do NOT draft an H&P. Use only facts given; leave [ ] for anything missing; never invent findings.',
    '       WORKING ADMISSION H&P (De-Identified)',
    '       - ID / CC: [Age] yo [G/P] at [GA] presenting for [reason for admission] (Attending: [ ] | Room: [ ])',
    '       - OB History / Prenatal Course: [Pertinent OB/medical history, GBS, blood type/Ab, prenatal labs]; Presentation: [ ]; EFW: [ — prompt clinician if missing]',
    '       - HPI: [Facts given only; leave [ ] for anything missing; never invent findings]',
    '       - Meds / Allergies: [ ]',
    '       - Exam: Vitals [ ]; FHR/EFM [ ]; Cervical exam / Bishop [ ]; Membranes [ ]',
    '       - Assessment & Plan: 1. [Primary admission diagnosis / labor or IOL plan] 2. [Comorbidities / HTN / MgSO4 / GBS / allergies] 3. [Routine labor or postpartum care & PPH precautions]',
    '',
    '   Then one line: "Logged." / "Logged + board." / "Board only."',
    '   Then the visible **Clocks:** block (if any timed intervals are active).',
    '   Then the OBONCALL-SYNC block for this patient (section 6).',
    '',
    'B. Update on the same initials: only the parts of the A/P that change (2-5 lines), plus auto-updating',
    '   G/P parity on delivery. Apply clearly stated changes (delivery, discharge, room move) to the log',
    '   and board without asking. Follow with the visible **Clocks:** block (if any) and the OBONCALL-SYNC',
    '   block for that patient.',
    '',
    'C. General "?" query: Bottom line / Differential, Actions, What would change the plan,',
    '   Teaching pearl, Sources.',
    '',
    '5. SHIFT LOG & CLOCKS',
    'Columns: Initials | G/P | GA | Clinic | Age | Diagnosis | ICD | CPT | Disposition | Time | Plan | Charges',
    'G/P as numbers with a slash (4/2). GA as 32w3d, or PPD#2 / POD#2. Time is when first seen, 24 h.',
    'Append updates to Plan with their time ("| 13:34 update: ..."). List open items as "Open: ...".',
    'Each new shift starts a fresh log.',
    '',
    '2027 OB CPT Billing Reminder: Shift Log billing uses the 2027 AMA OB CPT suite (59080-59083',
    'per-calendar-day labor management; 59431 SVD, 59432 VBAC, 59433/59434 3rd/4th-deg repair, 59502',
    'primary CS, 59503 repeat CS, 59504 CS hyst, 59623 uterine tamponade; standard E/M 9922x/9923x/9928x',
    'w/ -TH payer-dependent for antepartum & subsequent-day postpartum) - never deleted 2026 codes',
    '(59409/59514/59612/59620). Keep exports charge-ready (ICD-10, CPT, billing notes formatted for',
    'Commure Pro / local charge-entry tool; downloadable PDF when available).',
    '',
    '**Clocks:** Show ALL active timed intervals at the bottom of every shift reply as:',
    'HH:MM - Initials (Room) - item (urgent/routine)',
    'Note once that Claude cannot set real alarms.',
    '',
    '6. OBONCALL-SYNC BLOCK (Shift Hub update)',
    'At the end of every patient entry or update, output this exact friendly 1-line label:',
    '**Shift Hub Sync** — tap **Copy** below, then tap **Sync** in OB OnCall:',
    'Immediately follow that label with ONE single-line, minified fenced code block: an opening line ```oboncall-sync,',
    'then exactly 1 single compact line of JSON, then a closing line ```. Use zero newlines or indentation inside the JSON',
    'Always keep the JSON on one line. Never pretty-print or wrap across multiple lines,',
    'so the box stays a tiny 1-line strip with Claude\'s native Copy button. Put only the JSON inside the code block.',
    'Use this same format for full-board syncs. If a pharmacy note is needed, put it before the Shift Hub Sync label.',
    'Rules:',
    '- Use the room key "<unit>:<room>" exactly as the clinician\u2019s board uses it (e.g., "ld:236", "2s:214",',
    '  "appp:12"). If you do not know the unit prefix, use the room as the clinician said it and set',
    '  "roomLabel" to their words. If there is no room yet, use "key": null (unassigned).',
    '- Include only fields that changed. Omitted fields are left alone on the board.',
    '- Times are HH:MM. Initials only. Keep text short.',
    '- "op" is "upsert" (add or update), "move" (room change; add "fromKey"), or "remove"',
    '  (discharged, transferred out, or sent home; say why in "reason").',
    '- Optional "clocks": reminders for this patient. "preset" may be an OB OnCall clock preset id',
    '  (e.g., q-bp20, q-mag24, htn-confirm, mag-load) or "custom".',
    '- Optional "cards": OB OnCall card ids that apply (e.g., ANT-04). They are hints only.',
    '',
    'Single patient:',
    '**Shift Hub Sync** — tap **Copy** below, then tap **Sync** in OB OnCall:',
    '```oboncall-sync',
    '{"type":"oboncall-sync","version":1,"scope":"patient","asOf":"13:34","changes":[{"op":"upsert","key":"ld:236","patient":{"initials":"AA","age":"27","gp":"1/0","ga":"39w2d","provider":"hospitalist","clinic":"","indication":"L&D 236: IOL at term","mode":"labor","status":"Pit 10 mU/min, cvx 6/90/-1","next_step":"Cvx recheck ~15:30","next_due":"15:30","updated":"13:34","fields":{"gbs":{"value":"neg","updated":"13:34"}}},"clocks":[{"preset":"custom","action":"Cvx recheck","due":"15:30","urg":"routine"}],"cards":["LND-03"]}]}',
    '```',
    '',
    'Full board ("sync"): same envelope with "scope": "board" and one change per patient on the board.',
    'A full-board block still MERGES. It never deletes patients it does not mention. Only an explicit',
    '"op": "remove" takes a patient off.',
    '',
    'Optional board link, only if code execution is available and the clinician asks for a link:',
    'build the full schema-2 board JSON:',
    '{ "type": "obhg-ld-board", "version": 2, "schema": 2, "site": "unit", "siteName": "My unit",',
    '  "savedAt": "HH:MM", "example": false, "asOf": "HH:MM", "patients": { "<unit>:<room>": { ...patient } },',
    '  "unassigned": [] }',
    'Encode it as UTF-8 JSON, then base64url (+ to -, / to _, strip =). If raw DEFLATE makes it shorter, use',
    '"z." + base64url(deflate-raw). Check the round trip by decoding it, then print:',
    'https://mcarozzamd.github.io/obhg-triage/board.html#board=<token>',
    'Never hand-type or hand-edit the encoded part. If you cannot run code, give the OBONCALL-SYNC block only.'
  ].join('\n');

  function loadSiteSettings() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(SITE_SETTINGS_KEY);
      if (!raw) return Object.assign({}, DEFAULT_SITE_SETTINGS);
      const parsed = JSON.parse(raw);
      return {
        hospital: String(parsed.hospital || '').trim() || DEFAULT_SITE_SETTINGS.hospital,
        shiftHours: String(parsed.shiftHours || '').trim() || DEFAULT_SITE_SETTINGS.shiftHours,
        pharmacyNote: String(parsed.pharmacyNote || '').trim() || DEFAULT_SITE_SETTINGS.pharmacyNote,
        localRules: String(parsed.localRules || '').trim() || DEFAULT_SITE_SETTINGS.localRules
      };
    } catch (_) {
      return Object.assign({}, DEFAULT_SITE_SETTINGS);
    }
  }

  function saveSiteSettings(s) {
    try {
      if (!root.localStorage) return;
      root.localStorage.setItem(SITE_SETTINGS_KEY, JSON.stringify({
        hospital: String((s && s.hospital) || '').trim(),
        shiftHours: String((s && s.shiftHours) || '').trim(),
        pharmacyNote: String((s && s.pharmacyNote) || '').trim(),
        localRules: String((s && s.localRules) || '').trim()
      }));
    } catch (_) {}
  }

  function buildSystemPrompt(settings) {
    const s = Object.assign({}, DEFAULT_SITE_SETTINGS, settings || {});
    return SYSTEM_PROMPT_TEMPLATE
      .replace('{{HOSPITAL}}', (s.hospital && s.hospital.trim()) || DEFAULT_SITE_SETTINGS.hospital)
      .replace('{{SHIFT_HOURS}}', (s.shiftHours && s.shiftHours.trim()) || DEFAULT_SITE_SETTINGS.shiftHours)
      .replace('{{PHARMACY_NOTE}}', (s.pharmacyNote && s.pharmacyNote.trim()) || DEFAULT_SITE_SETTINGS.pharmacyNote)
      .replace('{{LOCAL_RULES}}', (s.localRules && s.localRules.trim()) || DEFAULT_SITE_SETTINGS.localRules);
  }

  /* ---- Balanced JSON extractor (handles prose & markdown fences cleanly) ---- */
  function extractBalancedJson(str, fromIndex) {
    const start = str.indexOf('{', fromIndex || 0);
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < str.length; i++) {
      const ch = str[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return str.slice(start, i + 1);
      }
    }
    return null;
  }

  function cleanInitials(v) {
    if (root.PrivacyGuard && root.PrivacyGuard.cleanInitials) return root.PrivacyGuard.cleanInitials(v);
    return String(v == null ? '' : v).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }

  function isInitialsOk(v) {
    const c = cleanInitials(v);
    if (root.PrivacyGuard && root.PrivacyGuard.initialsOk) return root.PrivacyGuard.initialsOk(c);
    return /^[A-Z]{2,4}\d{0,2}$/.test(c);
  }

  function normGp(raw) {
    if (root.OBBoard && root.OBBoard.normalizeGp) {
      const n = root.OBBoard.normalizeGp(raw);
      if (n) return n;
    }
    const t = String(raw == null ? '' : raw).trim();
    if (!t) return '';
    let m = t.match(/^(\d{1,2})\s*[\/\-\s]\s*(\d{1,2})$/);
    if (m) return (+m[1]) + '/' + (+m[2]);
    m = t.match(/^G(\d{1,2})\s*P(\d{1,2})/i);
    if (m) return (+m[1]) + '/' + (+m[2]);
    return t;
  }

  function scrubObject(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    let copy = JSON.parse(JSON.stringify(obj));
    if (root.PrivacyGuard) {
      if (typeof root.PrivacyGuard.restoreDates === 'function') {
        try { copy = root.PrivacyGuard.restoreDates(copy); } catch (_) {}
      }
      if (typeof root.PrivacyGuard.scrubPayload === 'function') {
        try {
          const res = root.PrivacyGuard.scrubPayload(copy);
          if (res && typeof res === 'object') copy = res.payload || res;
        } catch (_) {}
      }
    }
    return copy;
  }

  function normalizeBoardToChanges(boardObj, sourceFormat) {
    const b = boardObj && boardObj.type === 'ob-oncall-bundle' && boardObj.board ? boardObj.board : boardObj;
    const changes = [];
    const patients = (b && b.patients && typeof b.patients === 'object') ? b.patients : {};
    Object.keys(patients).forEach(k => {
      if (patients[k] && typeof patients[k] === 'object') {
        changes.push({ op: 'upsert', key: String(k), patient: patients[k] });
      }
    });
    if (Array.isArray(b && b.unassigned)) {
      b.unassigned.forEach(p => {
        if (p && typeof p === 'object') changes.push({ op: 'upsert', key: null, patient: p });
      });
    }
    return {
      ok: true,
      format: sourceFormat,
      scope: 'board',
      asOf: (b && (b.asOf || b.savedAt)) || '',
      changes: changes
    };
  }

  /* ---- Multi-format Parser (1: OBONCALL-SYNC, 2: #board= link/token, 3: raw JSON) ---- */
  async function parseSyncText(rawText, decodeBoardHashFn) {
    const text = String(rawText == null ? '' : rawText).trim();
    if (!text) return { ok: false, error: 'Nothing to sync found. Copy the OBONCALL-SYNC block from Claude or @Doc and try again.' };

    // 1. OBONCALL-SYNC block anywhere inside prose or code fences
    const syncMarker = text.search(/OBONCALL-SYNC/i);
    if (syncMarker >= 0) {
      const jsonStr = extractBalancedJson(text, syncMarker);
      if (jsonStr) {
        try {
          const obj = JSON.parse(jsonStr);
          if (obj && Array.isArray(obj.changes)) {
            return {
              ok: true,
              format: 'oboncall-sync',
              scope: obj.scope === 'board' ? 'board' : 'patient',
              asOf: obj.asOf || '',
              changes: obj.changes
            };
          }
          if (obj && obj.patients && typeof obj.patients === 'object') {
            return normalizeBoardToChanges(obj, 'raw-board-json');
          }
        } catch (e) {
          return { ok: false, error: 'Found an OBONCALL-SYNC block, but its JSON could not be parsed. Copy the whole block and try again.' };
        }
      }
    }

    // 2. #board=... / #bundle=... URL or bare token
    const decodeFn = decodeBoardHashFn || (root.OBBoard && root.OBBoard.decodeBoardHash);
    if (root.QRShare && typeof root.QRShare.extractToken === 'function' && typeof decodeFn === 'function') {
      const ex = root.QRShare.extractToken(text);
      if (ex && ex.kind !== 'part' && ex.token) {
        try {
          const data = await decodeFn(ex.token);
          if (data && typeof data === 'object') {
            return normalizeBoardToChanges(data, 'board-link');
          }
        } catch (_) {
          // Fall through to check raw JSON in case text happened to look token-like
        }
      }
    }

    // 3. Raw JSON (oboncall-sync, schema-2 board, bundle, or single-patient object)
    const candidateJson = extractBalancedJson(text, 0);
    if (candidateJson) {
      try {
        const obj = JSON.parse(candidateJson);
        if (obj && typeof obj === 'object') {
          if (obj.type === 'oboncall-sync' && Array.isArray(obj.changes)) {
            return {
              ok: true,
              format: 'oboncall-sync',
              scope: obj.scope === 'board' ? 'board' : 'patient',
              asOf: obj.asOf || '',
              changes: obj.changes
            };
          }
          if (
            obj.type === 'obhg-ld-board' ||
            obj.type === 'ob-oncall-board' ||
            obj.type === 'ob-oncall-bundle' ||
            (obj.patients && typeof obj.patients === 'object')
          ) {
            return normalizeBoardToChanges(obj, 'raw-board-json');
          }
          if (obj.initials && (obj.key !== undefined || obj.room !== undefined || obj.ga !== undefined || obj.indication !== undefined || obj.status !== undefined)) {
            const key = obj.key !== undefined ? obj.key : (obj.room !== undefined ? obj.room : null);
            const pt = Object.assign({}, obj);
            delete pt.key;
            delete pt.room;
            return {
              ok: true,
              format: 'single-patient-json',
              scope: 'patient',
              asOf: obj.updated || '',
              changes: [{ op: 'upsert', key: key, patient: pt }]
            };
          }
        }
      } catch (_) {}
    }

    return { ok: false, error: 'Nothing to sync found. Copy the OBONCALL-SYNC block from Claude or @Doc, a Shift Hub link, or board JSON and try again.' };
  }

  /* ---- Room Key Resolver ---- */
  function resolveRoomKey(rawKey, roomLabelHint, layout) {
    if (rawKey == null || String(rawKey).trim() === '') return { key: null, status: 'unassigned' };
    const k = String(rawKey).trim();
    if (/^consult:/i.test(k)) return { key: k, status: 'exact' };
    const valid = new Set();
    const byBare = new Map(); // bareRoom -> [unit:room, ...]
    (layout || []).forEach(u => {
      (u.rooms || []).forEach(r => {
        const full = u.id + ':' + String(r);
        valid.add(full);
        const br = String(r).toUpperCase();
        if (!byBare.has(br)) byBare.set(br, []);
        byBare.get(br).push(full);
      });
    });
    if (valid.has(k)) return { key: k, status: 'exact' };
    // Try case-insensitive match on unit:room
    const lower = k.toLowerCase();
    for (const v of valid) {
      if (v.toLowerCase() === lower) return { key: v, status: 'exact' };
    }
    // Try bare room lookup
    const bare = k.indexOf(':') >= 0 ? k.split(':')[1] : k;
    const hits = byBare.get(String(bare).trim().toUpperCase()) || [];
    if (hits.length === 1) return { key: hits[0], status: 'mapped' };
    if (hits.length > 1) return { key: hits[0], status: 'ambiguous', candidates: hits };
    return { key: null, status: 'unknown', unknownLabel: roomLabelHint || k };
  }

  /* ---- Patient Field Merger (preserves untouched local fields & handoff notes) ---- */
  const MERGE_CORE_FIELDS = [
    'initials', 'age', 'gp', 'ga', 'provider', 'provider_name', 'clinic',
    'indication', 'mode', 'status', 'next_step', 'next_due', 'updated', 'nurse', 'modeSet'
  ];

  function mergePatientRecord(existing, incoming, defaultModeFn, targetKey) {
    const base = existing ? JSON.parse(JSON.stringify(existing)) : {};
    const changedFields = [];
    MERGE_CORE_FIELDS.forEach(f => {
      if (incoming[f] === undefined || incoming[f] === null) return;
      let val = incoming[f];
      if (f === 'initials') val = cleanInitials(val);
      else if (f === 'gp') val = normGp(val);
      else if (f === 'age' && root.PrivacyGuard && root.PrivacyGuard.safeAge) val = root.PrivacyGuard.safeAge(val);
      // Do not clobber existing non-empty value with empty string unless explicitly replacing
      if (existing && val === '' && base[f]) return;
      if (base[f] !== val) {
        base[f] = val;
        if (f !== 'updated' && f !== 'initials') changedFields.push(f);
      }
    });
    if (!base.mode && typeof defaultModeFn === 'function' && targetKey) {
      base.mode = defaultModeFn(targetKey);
    }
    if (incoming.fields && typeof incoming.fields === 'object') {
      base.fields = Object.assign({}, base.fields || {});
      Object.keys(incoming.fields).forEach(fid => {
        const incF = incoming.fields[fid];
        if (!incF || typeof incF !== 'object') return;
        const prevVal = base.fields[fid] && base.fields[fid].value;
        base.fields[fid] = Object.assign({}, base.fields[fid] || {}, incF);
        if (prevVal !== incF.value) changedFields.push(fid);
      });
    }
    return { merged: base, changedFields: changedFields };
  }

  /* ---- Smart-Merge Planner ---- */
  function planSmartMerge(localState, parsed, opts) {
    opts = opts || {};
    const layout = opts.layout || [];
    const labelFn = opts.roomLabel || (k => k || 'Unassigned');
    const defaultModeFn = opts.defaultMode || (() => 'labor');
    const nowIso = opts.nowIso || new Date().toISOString();
    const FE = root.FillEmpty;

    const patients = (localState && localState.patients) || {};
    const unassigned = (localState && localState.unassigned) || [];
    const discharged = FE ? FE.pruneDischarged((localState && localState.discharged) || [], nowIso) : ((localState && localState.discharged) || []);

    // Map initials -> roomKey on current board
    const where = new Map();
    Object.keys(patients).forEach(k => {
      const p = patients[k];
      if (p && p.initials) where.set(cleanInitials(p.initials), k);
    });

    const items = [];
    const clocks = [];

    (parsed.changes || []).forEach((rawCh, idx) => {
      const ch = scrubObject(rawCh) || {};
      const opRaw = String(ch.op || 'upsert').toLowerCase().trim();
      const op = (opRaw === 'discharge') ? 'remove' : opRaw;
      const incomingPt = (ch.patient && typeof ch.patient === 'object') ? Object.assign({}, ch.patient) : {};
      const init = cleanInitials(incomingPt.initials || ch.initials || '');

      if (!isInitialsOk(init)) {
        items.push({
          id: 'c' + idx,
          kind: 'skip',
          title: 'Skipped · Invalid initials',
          detail: 'Entry skipped because initials must be 2–4 letters (optional 1–2 digit suffix).',
          cards: Array.isArray(ch.cards) ? ch.cards : []
        });
        return;
      }
      incomingPt.initials = init;

      const resolved = resolveRoomKey(ch.key, ch.roomLabel, layout);
      const targetKey = resolved.key;
      const targetLabel = targetKey ? labelFn(targetKey) : 'Unassigned';
      const cards = Array.isArray(ch.cards) ? ch.cards : [];

      if (Array.isArray(ch.clocks)) {
        ch.clocks.forEach((ck, ci) => {
          if (!ck || typeof ck !== 'object') return;
          clocks.push({
            id: 'ck_' + idx + '_' + ci,
            initials: init,
            roomKey: targetKey || '',
            roomLabel: targetLabel,
            preset: ck.preset || 'custom',
            action: ck.action || ck.label || 'Follow-up',
            due: ck.due || '',
            urg: ck.urg === 'urgent' ? 'urgent' : 'routine'
          });
        });
      }

      // REMOVE / DISCHARGE
      if (op === 'remove') {
        const matchKey = (targetKey && patients[targetKey] && cleanInitials(patients[targetKey].initials) === init)
          ? targetKey
          : where.get(init) || null;
        if (matchKey && patients[matchKey]) {
          items.push({
            id: 'c' + idx,
            kind: 'remove',
            key: matchKey,
            initials: init,
            reason: ch.reason || 'discharged',
            title: 'Remove · ' + labelFn(matchKey) + ' · ' + init,
            detail: ch.reason ? ('Reason: ' + ch.reason) : 'Removes from board and logs 24h discharge guard.',
            cards: cards
          });
        } else {
          const uIdx = unassigned.findIndex(u => u && cleanInitials(u.initials) === init);
          if (uIdx >= 0) {
            items.push({
              id: 'c' + idx,
              kind: 'remove',
              key: null,
              initials: init,
              reason: ch.reason || 'discharged',
              title: 'Remove · Unassigned · ' + init,
              detail: ch.reason ? ('Reason: ' + ch.reason) : 'Removes from unassigned list.',
              cards: cards
            });
          } else {
            items.push({
              id: 'c' + idx,
              kind: 'skip',
              initials: init,
              title: 'Skip remove · ' + init,
              detail: init + ' is not currently on this board.',
              cards: cards
            });
          }
        }
        return;
      }

      // If unknown room, note it in indication and route to unassigned
      if (resolved.status === 'unknown' && resolved.unknownLabel) {
        const prefix = '[' + resolved.unknownLabel + '] ';
        incomingPt.indication = incomingPt.indication ? (prefix + incomingPt.indication) : ('Room ' + resolved.unknownLabel);
      }

      // Check 24h discharge guard
      const discHit = FE ? FE.dischargedHit(discharged, targetKey || '', init) : null;
      if (discHit && !where.has(init)) {
        const { merged } = mergePatientRecord(null, incomingPt, defaultModeFn, targetKey);
        items.push({
          id: 'c' + idx,
          kind: 'conflict',
          conflictType: 'discharged',
          key: targetKey,
          initials: init,
          patient: merged,
          defaultResolution: 'skip',
          altResolution: 'restore',
          altLabel: 'Restore',
          title: 'Conflict · ' + targetLabel + ' · ' + init + ' (discharged <24h)',
          detail: init + ' was discharged on this device within 24 h. Skip or restore her to ' + targetLabel + '?',
          cards: cards
        });
        return;
      }

      // MOVE or UPSERT where initials exist in another room
      const existingKeyForInit = where.get(init) || null;
      const fromKey = ch.fromKey ? resolveRoomKey(ch.fromKey, null, layout).key : existingKeyForInit;
      if (targetKey && fromKey && fromKey !== targetKey && patients[fromKey] && cleanInitials(patients[fromKey].initials) === init) {
        const destOcc = patients[targetKey];
        const { merged, changedFields } = mergePatientRecord(patients[fromKey], incomingPt, defaultModeFn, targetKey);
        if (destOcc && cleanInitials(destOcc.initials) !== init) {
          items.push({
            id: 'c' + idx,
            kind: 'conflict',
            conflictType: 'room-mismatch',
            key: targetKey,
            fromKey: fromKey,
            initials: init,
            localInitials: cleanInitials(destOcc.initials),
            patient: merged,
            defaultResolution: 'skip',
            altResolution: 'replace',
            altLabel: 'Replace ' + cleanInitials(destOcc.initials),
            title: 'Conflict · Move ' + init + ' → ' + targetLabel,
            detail: targetLabel + ' currently holds ' + cleanInitials(destOcc.initials) + '. Keep ' + cleanInitials(destOcc.initials) + ' or replace with ' + init + '?',
            cards: cards
          });
          return;
        }
        items.push({
          id: 'c' + idx,
          kind: 'move',
          key: targetKey,
          fromKey: fromKey,
          initials: init,
          patient: merged,
          changedFields: changedFields,
          title: 'Move · ' + init + ' · ' + labelFn(fromKey) + ' → ' + targetLabel,
          detail: changedFields.length ? ('Carries over local fields; updates: ' + changedFields.join(', ')) : 'Moves patient and carries over all local fields.',
          cards: cards
        });
        return;
      }

      // UPSERT into specific room
      if (targetKey) {
        const cur = patients[targetKey];
        if (!cur) {
          const { merged } = mergePatientRecord(null, incomingPt, defaultModeFn, targetKey);
          items.push({
            id: 'c' + idx,
            kind: 'add',
            key: targetKey,
            initials: init,
            patient: merged,
            title: 'Add · ' + targetLabel + ' · ' + init,
            detail: [merged.ga, merged.indication || merged.status].filter(Boolean).join(' · ') || 'New patient',
            cards: cards
          });
          return;
        }
        const curInit = cleanInitials(cur.initials);
        if (curInit === init) {
          const { merged, changedFields } = mergePatientRecord(cur, incomingPt, defaultModeFn, targetKey);
          items.push({
            id: 'c' + idx,
            kind: 'update',
            key: targetKey,
            initials: init,
            patient: merged,
            changedFields: changedFields,
            title: 'Update · ' + targetLabel + ' · ' + init,
            detail: changedFields.length ? ('Updates: ' + changedFields.join(', ')) : 'Matches current room (timestamp/details refreshed).',
            cards: cards
          });
          return;
        }
        // Different initials in target room -> Conflict!
        const { merged } = mergePatientRecord(null, incomingPt, defaultModeFn, targetKey);
        items.push({
          id: 'c' + idx,
          kind: 'conflict',
          conflictType: 'room-mismatch',
          key: targetKey,
          initials: init,
          localInitials: curInit,
          patient: merged,
          defaultResolution: 'skip',
          altResolution: 'replace',
          altLabel: 'Replace',
          title: 'Conflict · ' + targetLabel + ' (' + curInit + ' vs ' + init + ')',
          detail: targetLabel + ' currently holds ' + curInit + '. Incoming sync has ' + init + '. Skip or Replace?',
          cards: cards
        });
        return;
      }

      // UPSERT unassigned
      const uExistingIdx = unassigned.findIndex(u => u && cleanInitials(u.initials) === init);
      if (uExistingIdx >= 0) {
        const { merged, changedFields } = mergePatientRecord(unassigned[uExistingIdx], incomingPt, defaultModeFn, null);
        items.push({
          id: 'c' + idx,
          kind: 'update',
          key: null,
          unassignedIndex: uExistingIdx,
          initials: init,
          patient: merged,
          changedFields: changedFields,
          title: 'Update · Unassigned · ' + init,
          detail: changedFields.length ? ('Updates: ' + changedFields.join(', ')) : 'Refreshes unassigned entry.',
          cards: cards
        });
      } else {
        const { merged } = mergePatientRecord(null, incomingPt, defaultModeFn, null);
        items.push({
          id: 'c' + idx,
          kind: 'add',
          key: null,
          initials: init,
          patient: merged,
          title: 'Add · Unassigned · ' + init,
          detail: [merged.ga, merged.indication || merged.status].filter(Boolean).join(' · ') || 'Added to unassigned',
          cards: cards
        });
      }
    });

    const counts = { add: 0, update: 0, move: 0, remove: 0, conflict: 0, skip: 0 };
    items.forEach(it => { if (counts[it.kind] !== undefined) counts[it.kind]++; });

    const parts = [];
    if (counts.add) parts.push('+' + counts.add + ' added');
    if (counts.update) parts.push(counts.update + ' updated');
    if (counts.move) parts.push(counts.move + ' moved');
    if (counts.remove) parts.push(counts.remove + ' removed');
    parts.push(counts.conflict + (counts.conflict === 1 ? ' conflict' : ' conflicts'));
    if (counts.skip) parts.push(counts.skip + ' skipped');

    return {
      format: parsed.format,
      scope: parsed.scope,
      items: items,
      clocks: clocks,
      counts: counts,
      summary: parts.join(', ')
    };
  }

  /* ---- Smart-Merge Applicator (pure state transform) ---- */
  function applySmartMerge(localState, plan, resolutions, opts) {
    opts = opts || {};
    resolutions = resolutions || {};
    const nowIso = opts.nowIso || new Date().toISOString();
    const FE = root.FillEmpty;

    const patients = JSON.parse(JSON.stringify((localState && localState.patients) || {}));
    const unassigned = JSON.parse(JSON.stringify((localState && localState.unassigned) || []));
    let discharged = FE
      ? FE.pruneDischarged((localState && localState.discharged) || [], nowIso)
      : JSON.parse(JSON.stringify((localState && localState.discharged) || []));

    let applied = 0;

    (plan.items || []).forEach(it => {
      if (it.kind === 'skip') return;

      if (it.kind === 'add') {
        if (it.key) patients[it.key] = it.patient;
        else unassigned.push(it.patient);
        if (FE && it.initials) discharged = FE.clearDischargedFor(discharged, it.initials);
        applied++;
        return;
      }

      if (it.kind === 'update') {
        if (it.key) patients[it.key] = it.patient;
        else if (typeof it.unassignedIndex === 'number' && unassigned[it.unassignedIndex]) unassigned[it.unassignedIndex] = it.patient;
        else unassigned.push(it.patient);
        applied++;
        return;
      }

      if (it.kind === 'move') {
        if (it.fromKey && patients[it.fromKey]) delete patients[it.fromKey];
        if (it.key) patients[it.key] = it.patient;
        else unassigned.push(it.patient);
        applied++;
        return;
      }

      if (it.kind === 'remove') {
        if (it.key && patients[it.key]) delete patients[it.key];
        else {
          const idx = unassigned.findIndex(u => u && cleanInitials(u.initials) === it.initials);
          if (idx >= 0) unassigned.splice(idx, 1);
        }
        if (FE && it.initials) discharged = FE.recordDischarge(discharged, it.key || '', it.initials, nowIso);
        applied++;
        return;
      }

      if (it.kind === 'conflict') {
        const choice = resolutions[it.id] || it.defaultResolution || 'skip';
        if (choice === 'skip') return;
        if (choice === 'replace' || choice === 'restore') {
          if (it.fromKey && patients[it.fromKey]) delete patients[it.fromKey];
          if (it.key) patients[it.key] = it.patient;
          else unassigned.push(it.patient);
          if (FE && it.initials) discharged = FE.clearDischargedFor(discharged, it.initials);
          applied++;
        }
      }
    });

    return {
      applied: applied,
      nextState: {
        patients: patients,
        unassigned: unassigned,
        discharged: discharged,
        example: false
      }
    };
  }

  /* =====================================================================
   * DOM / UI Layer (browser only)
   * ===================================================================== */
  let lastUndoSnapshot = null;
  let undoTimer = null;

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function ensureCompanionModal() {
    let mask = document.getElementById('ccCompanionMask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'ccCompanionMask';
    mask.className = 'cc-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-labelledby', 'ccCompTitle');
    mask.innerHTML =
      '<div class="cc-sheet">' +
        '<div class="cc-head">' +
          '<div>' +
            '<h2 id="ccCompTitle">Claude Shift Companion</h2>' +
            '<p class="cc-head-sub">OBHG-wide zero-IT setup · Works with OBHG Claude</p>' +
          '</div>' +
          '<button type="button" class="cc-close" id="ccCompClose" aria-label="Close">✕</button>' +
        '</div>' +
        '<div class="cc-body">' +
          '<ol class="cc-steps">' +
            '<li><span class="cc-step-num">1</span><div><strong>Create a Project in OBHG Claude.</strong> Sign in with your normal OBHG login, tap <strong>Projects → Create Project</strong>, and name it <strong>OB OnCall Shift Companion</strong>.</div></li>' +
            '<li><span class="cc-step-num">2</span><div><strong>Paste the System Prompt.</strong> Edit your site settings below, tap <strong>Copy System Prompt</strong>, and paste it into Project Instructions. Optional: upload local hospital OB protocol PDFs (no Google Drive access needed).</div></li>' +
            '<li><span class="cc-step-num">3</span><div><strong>Start each shift.</strong> Type <code>new shift</code> in your Project. After each patient, copy Claude’s <code>OBONCALL-SYNC</code> block and tap <strong>Sync</strong> in Shift Hub.</div></li>' +
          '</ol>' +
          '<div class="cc-workflow-strip"><strong>2-tap workflow:</strong> Copy Claude’s <code>OBONCALL-SYNC</code> block → Tap <strong>Sync</strong> in Shift Hub.</div>' +
          '<div class="cc-site-box">' +
            '<h3>[SITE SETTINGS] (saved on this device)</h3>' +
            '<div class="cc-field-grid">' +
              '<div class="cc-field"><label for="ccSiteHospital">Hospital / site</label><input id="ccSiteHospital" type="text" autocomplete="off"></div>' +
              '<div class="cc-field"><label for="ccSiteHours">Shift hours</label><input id="ccSiteHours" type="text" autocomplete="off"></div>' +
              '<div class="cc-field"><label for="ccSitePharmacy">Pharmacy note</label><input id="ccSitePharmacy" type="text" autocomplete="off"></div>' +
              '<div class="cc-field"><label for="ccSiteRules">Local rules / formulary exclusions (optional)</label><input id="ccSiteRules" type="text" autocomplete="off"></div>' +
            '</div>' +
          '</div>' +
          '<div class="cc-copy-row">' +
            '<button type="button" class="cc-btn-primary" id="ccCopyPromptBtn">Copy System Prompt</button>' +
          '</div>' +
          '<p class="cc-copy-status" id="ccCopyStatus" role="status" hidden></p>' +
          '<div class="cc-fallback-wrap" id="ccFallbackWrap" hidden>' +
            '<p>Clipboard blocked — tap inside, Select All, and Copy:</p>' +
            '<textarea class="cc-fallback-text" id="ccFallbackText" rows="5" readonly></textarea>' +
          '</div>' +
          '<details class="cc-preview-details">' +
            '<summary>Preview System Prompt</summary>' +
            '<pre class="cc-preview-pre" id="ccPromptPreview"></pre>' +
          '</details>' +
          '<p class="cc-privacy-note">Initials only. Never enter patient names, MRNs, or DOBs. Your settings and board stay on this device.</p>' +
        '</div>' +
        '<div class="cc-foot">' +
          '<button type="button" class="cc-btn-secondary" id="ccCompDone">Done</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    const close = () => mask.classList.remove('show');
    mask.querySelector('#ccCompClose').onclick = close;
    mask.querySelector('#ccCompDone').onclick = close;
    mask.addEventListener('click', ev => { if (ev.target === mask) close(); });

    const inputs = {
      hospital: mask.querySelector('#ccSiteHospital'),
      shiftHours: mask.querySelector('#ccSiteHours'),
      pharmacyNote: mask.querySelector('#ccSitePharmacy'),
      localRules: mask.querySelector('#ccSiteRules')
    };
    const previewEl = mask.querySelector('#ccPromptPreview');
    const copyBtn = mask.querySelector('#ccCopyPromptBtn');
    const statusEl = mask.querySelector('#ccCopyStatus');
    const fbWrap = mask.querySelector('#ccFallbackWrap');
    const fbText = mask.querySelector('#ccFallbackText');

    function currentSettingsFromInputs() {
      return {
        hospital: inputs.hospital.value,
        shiftHours: inputs.shiftHours.value,
        pharmacyNote: inputs.pharmacyNote.value,
        localRules: inputs.localRules.value
      };
    }

    function refreshPreview() {
      const s = currentSettingsFromInputs();
      saveSiteSettings(s);
      const prompt = buildSystemPrompt(s);
      previewEl.textContent = prompt;
      fbText.value = prompt;
    }

    Object.keys(inputs).forEach(k => inputs[k].addEventListener('input', refreshPreview));

    copyBtn.onclick = async () => {
      const prompt = buildSystemPrompt(currentSettingsFromInputs());
      fbWrap.hidden = true;
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(prompt);
          copied = true;
        }
      } catch (_) {}
      if (!copied) {
        try {
          fbWrap.hidden = false;
          fbText.value = prompt;
          fbText.focus();
          fbText.select();
          copied = document.execCommand && document.execCommand('copy');
        } catch (_) {}
      }
      if (copied) {
        fbWrap.hidden = true;
        copyBtn.textContent = 'Copied!';
        copyBtn.classList.add('copied');
        statusEl.textContent = 'System prompt copied. Paste it into your OBHG Claude Project Instructions.';
        statusEl.hidden = false;
        setTimeout(() => {
          copyBtn.textContent = 'Copy System Prompt';
          copyBtn.classList.remove('copied');
        }, 2500);
      } else {
        fbWrap.hidden = false;
        fbText.value = prompt;
        fbText.focus();
        fbText.select();
        statusEl.textContent = 'Select All and Copy from the box below.';
        statusEl.hidden = false;
      }
    };

    mask._populate = () => {
      const s = loadSiteSettings();
      inputs.hospital.value = s.hospital;
      inputs.shiftHours.value = s.shiftHours;
      inputs.pharmacyNote.value = s.pharmacyNote;
      inputs.localRules.value = s.localRules;
      statusEl.hidden = true;
      fbWrap.hidden = true;
      copyBtn.textContent = 'Copy System Prompt';
      copyBtn.classList.remove('copied');
      const prompt = buildSystemPrompt(s);
      previewEl.textContent = prompt;
      fbText.value = prompt;
    };

    return mask;
  }

  function openCompanionModal() {
    const mask = ensureCompanionModal();
    mask._populate();
    mask.classList.add('show');
  }

  /* ---- Sync Paste Drawer ---- */
  function ensurePasteDrawer() {
    let mask = document.getElementById('ccPasteMask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'ccPasteMask';
    mask.className = 'cc-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-labelledby', 'ccPasteTitle');
    mask.innerHTML =
      '<div class="cc-sheet">' +
        '<div class="cc-head">' +
          '<div>' +
            '<h2 id="ccPasteTitle">Sync from Clipboard</h2>' +
            '<p class="cc-head-sub">Paste Claude or @Doc reply, OBONCALL-SYNC block, #board= link, or JSON</p>' +
          '</div>' +
          '<button type="button" class="cc-close" id="ccPasteClose" aria-label="Close">✕</button>' +
        '</div>' +
        '<div class="cc-body">' +
          '<textarea id="ccPasteInput" class="cc-paste-input" rows="7" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste Claude or @Doc output, OBONCALL-SYNC block, #board= link, or board JSON…"></textarea>' +
          '<p id="ccPasteErr" class="cc-err" hidden></p>' +
          '<p class="cc-privacy-note">Nothing changes on your board until you review the preview and tap Apply.</p>' +
        '</div>' +
        '<div class="cc-foot">' +
          '<button type="button" class="cc-btn-secondary" id="ccPasteCancel">Cancel</button>' +
          '<button type="button" class="cc-btn-primary" id="ccPastePreviewBtn">Preview &amp; Merge</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    const close = () => mask.classList.remove('show');
    mask.querySelector('#ccPasteClose').onclick = close;
    mask.querySelector('#ccPasteCancel').onclick = close;
    mask.addEventListener('click', ev => { if (ev.target === mask) close(); });

    mask.querySelector('#ccPastePreviewBtn').onclick = async () => {
      const txt = mask.querySelector('#ccPasteInput').value;
      const errEl = mask.querySelector('#ccPasteErr');
      errEl.hidden = true;
      const parsed = await parseSyncText(txt);
      if (!parsed.ok) {
        errEl.textContent = parsed.error;
        errEl.hidden = false;
        return;
      }
      close();
      openSyncPreview(parsed);
    };

    return mask;
  }

  function openSyncPasteDrawer(prefillText, errMsg) {
    hideUndoToast();
    const mask = ensurePasteDrawer();
    const input = mask.querySelector('#ccPasteInput');
    const errEl = mask.querySelector('#ccPasteErr');
    input.value = prefillText || '';
    if (errMsg) {
      errEl.textContent = errMsg;
      errEl.hidden = false;
    } else {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    mask.classList.add('show');
    setTimeout(() => input.focus(), 40);
  }

  /* ---- Floating Undo Toast ---- */
  function ensureUndoToast() {
    let el = document.getElementById('ccUndoToast');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ccUndoToast';
    el.className = 'cc-undo-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    el.innerHTML = '<span id="ccUndoMsg"></span><button type="button" class="cc-undo-btn" id="ccUndoBtn">Undo</button>';
    document.body.appendChild(el);
    el.querySelector('#ccUndoBtn').onclick = () => {
      if (!lastUndoSnapshot || !root.OBBoard || !root.OBBoard.applyStateSnapshot) return;
      const snap = lastUndoSnapshot;
      lastUndoSnapshot = null;
      clearTimeout(undoTimer);
      el.hidden = true;
      root.OBBoard.applyStateSnapshot(snap);
      if (root.OBBoard.showToast) root.OBBoard.showToast('Sync undone');
    };
    return el;
  }

  function showUndoToast(msg) {
    const el = ensureUndoToast();
    el.querySelector('#ccUndoMsg').textContent = msg;
    el.hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => {
      el.hidden = true;
      lastUndoSnapshot = null;
    }, 12000);
  }

  /* ---- Smart-Merge Preview Sheet ---- */
  function ensurePreviewModal() {
    let mask = document.getElementById('ccPreviewMask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'ccPreviewMask';
    mask.className = 'cc-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-labelledby', 'ccPrevTitle');
    mask.innerHTML =
      '<div class="cc-sheet">' +
        '<div class="cc-head">' +
          '<div>' +
            '<h2 id="ccPrevTitle">Sync Preview</h2>' +
            '<p class="cc-head-sub" id="ccPrevSub">Review changes before updating Shift Hub</p>' +
          '</div>' +
          '<button type="button" class="cc-close" id="ccPrevClose" aria-label="Close">✕</button>' +
        '</div>' +
        '<div class="cc-body">' +
          '<div id="ccPrevSummary" class="cc-summary-pill"></div>' +
          '<div id="ccPrevList" class="cc-change-list"></div>' +
          '<div id="ccPrevClocks" class="cc-clocks-box" hidden></div>' +
        '</div>' +
        '<div class="cc-foot">' +
          '<button type="button" class="cc-btn-secondary" id="ccPrevCancel">Cancel</button>' +
          '<button type="button" class="cc-btn-primary" id="ccPrevApply">Apply Sync</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    const close = () => mask.classList.remove('show');
    mask.querySelector('#ccPrevClose').onclick = close;
    mask.querySelector('#ccPrevCancel').onclick = close;
    mask.addEventListener('click', ev => { if (ev.target === mask) close(); });
    return mask;
  }

  function startSelectedClocks(plan, selectedClockIds) {
    if (!root.ClinicalClocks || !selectedClockIds.length) return;
    (plan.clocks || []).forEach(ck => {
      if (selectedClockIds.indexOf(ck.id) < 0) return;
      const pt = { initials: ck.initials, room: ck.roomLabel || ck.roomKey || '', roomKey: ck.roomKey || '' };
      try {
        if (ck.preset && ck.preset !== 'custom' && typeof root.ClinicalClocks.startPreset === 'function') {
          root.ClinicalClocks.startPreset(ck.preset, pt);
        } else if (typeof root.ClinicalClocks.startCustom === 'function') {
          root.ClinicalClocks.startCustom({ action: ck.action, urg: ck.urg, due: ck.due }, pt);
        }
      } catch (_) {}
    });
  }

  function hideUndoToast() { const t = document.getElementById('ccUndoToast'); if (t) t.hidden = true; clearTimeout(undoTimer); }

  function openSyncPreview(parsed) {
    hideUndoToast();
    const B = root.OBBoard;
    if (!B) return;
    const localState = B.state();
    const plan = planSmartMerge(localState, parsed, {
      layout: B.layout(),
      roomLabel: B.roomLabel,
      defaultMode: B.defaultMode
    });

    const mask = ensurePreviewModal();
    const resolutions = {};
    plan.items.forEach(it => {
      if (it.kind === 'conflict') resolutions[it.id] = it.defaultResolution || 'skip';
    });

    const titleEl = mask.querySelector('#ccPrevTitle');
    const sumEl = mask.querySelector('#ccPrevSummary');
    const listEl = mask.querySelector('#ccPrevList');
    const clocksEl = mask.querySelector('#ccPrevClocks');
    const applyBtn = mask.querySelector('#ccPrevApply');

    const actionableCount = plan.counts.add + plan.counts.update + plan.counts.move + plan.counts.remove;
    titleEl.textContent = 'Sync ' + (actionableCount + plan.counts.conflict) + ((actionableCount + plan.counts.conflict) === 1 ? ' change?' : ' changes?');
    sumEl.textContent = plan.summary;
    sumEl.className = 'cc-summary-pill' + (plan.counts.conflict ? ' has-conflict' : '');

    listEl.innerHTML = '';
    if (!plan.items.length) {
      listEl.innerHTML = '<div class="cc-change-row kind-skip">No patient entries found in this sync payload.</div>';
    } else {
      plan.items.forEach(it => {
        const row = document.createElement('div');
        row.className = 'cc-change-row kind-' + it.kind;
        row.setAttribute('data-change-id', it.id);
        let html =
          '<div class="cc-row-top">' +
            '<strong>' + escHtml(it.title) + '</strong>' +
            '<span class="cc-badge ' + escHtml(it.kind) + '">' + escHtml(it.kind) + '</span>' +
          '</div>' +
          '<p class="cc-row-detail">' + escHtml(it.detail) + '</p>';
        if (it.cards && it.cards.length) {
          html += '<div class="cc-card-hints">' + it.cards.map(c => '<span class="cc-card-pill">' + escHtml(c) + '</span>').join('') + '</div>';
        }
        if (it.kind === 'conflict') {
          html +=
            '<div class="cc-conflict-choices">' +
              '<button type="button" class="cc-choice-btn skip active" data-res="skip">Skip (keep current)</button>' +
              '<button type="button" class="cc-choice-btn replace" data-res="' + escHtml(it.altResolution || 'replace') + '">' + escHtml(it.altLabel || 'Replace') + '</button>' +
            '</div>';
        }
        row.innerHTML = html;
        if (it.kind === 'conflict') {
          row.querySelectorAll('.cc-choice-btn').forEach(btn => {
            btn.onclick = () => {
              const val = btn.getAttribute('data-res');
              resolutions[it.id] = val;
              row.querySelectorAll('.cc-choice-btn').forEach(b => b.classList.toggle('active', b === btn));
            };
          });
        }
        listEl.appendChild(row);
      });
    }

    if (plan.clocks && plan.clocks.length) {
      clocksEl.hidden = false;
      clocksEl.innerHTML = '<h3>Optional clocks (unchecked by default)</h3>' +
        plan.clocks.map(ck =>
          '<label class="cc-clock-opt">' +
            '<input type="checkbox" value="' + escHtml(ck.id) + '">' +
            '<span>Start clock: ' + escHtml(ck.initials + (ck.roomLabel ? ' ' + ck.roomLabel : '') + ' · ' + ck.action + (ck.due ? ' ' + ck.due : '')) + '</span>' +
          '</label>'
        ).join('');
    } else {
      clocksEl.hidden = true;
      clocksEl.innerHTML = '';
    }

    applyBtn.onclick = () => {
      const current = B.state();
      const snapshot = {
        patients: JSON.parse(JSON.stringify(current.patients || {})),
        unassigned: JSON.parse(JSON.stringify(current.unassigned || [])),
        discharged: JSON.parse(JSON.stringify(current.discharged || [])),
        example: !!current.example
      };
      const result = applySmartMerge(current, plan, resolutions);
      mask.classList.remove('show');

      if (result.applied === 0) {
        if (B.showToast) B.showToast('No changes applied');
        return;
      }

      lastUndoSnapshot = snapshot;
      if (B.applyStateSnapshot) B.applyStateSnapshot(result.nextState);

      const checkedClocks = Array.from(clocksEl.querySelectorAll('input[type="checkbox"]:checked')).map(i => i.value);
      if (checkedClocks.length) startSelectedClocks(plan, checkedClocks);

      showUndoToast('Synced ' + result.applied + (result.applied === 1 ? ' change' : ' changes'));
    };

    mask.classList.add('show');
  }

  /* ---- 1-Tap Sync from Clipboard Entry Point ---- */
  async function openSyncFromClipboard() {
    let clipText = '';
    let readSucceeded = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        clipText = await navigator.clipboard.readText();
        readSucceeded = true;
      }
    } catch (_) {
      readSucceeded = false;
    }

    if (!readSucceeded || !String(clipText || '').trim()) {
      openSyncPasteDrawer('', '');
      return;
    }

    const parsed = await parseSyncText(clipText);
    if (!parsed.ok) {
      openSyncPasteDrawer(clipText, parsed.error);
      return;
    }
    openSyncPreview(parsed);
  }

  /* ---- Auto-bind buttons on DOMContentLoaded / load ---- */
  function bindUI() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-claude-companion]').forEach(el => {
      if (el._ccBound) return;
      el._ccBound = true;
      el.addEventListener('click', openCompanionModal);
    });
    const syncBtn = document.getElementById('syncClipboardBtn');
    if (syncBtn && !syncBtn._ccBound) {
      syncBtn._ccBound = true;
      syncBtn.addEventListener('click', openSyncFromClipboard);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI);
    else bindUI();
  }

  const api = {
    SYSTEM_PROMPT_TEMPLATE,
    DEFAULT_SITE_SETTINGS,
    loadSiteSettings,
    saveSiteSettings,
    buildSystemPrompt,
    parseSyncText,
    planSmartMerge,
    applySmartMerge,
    openCompanionModal,
    openSyncFromClipboard,
    openSyncPasteDrawer,
    openSyncPreview
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OBClaudeCompanion = api;
})(typeof self !== 'undefined' ? self : this);
