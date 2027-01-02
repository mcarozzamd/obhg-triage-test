'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('/workspace/obhg-triage-test-deploy/site/node_modules/playwright');

const SITE = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json'
};

const srv = http.createServer((req, res) => {
  const rel = (req.url || '/').split('?')[0].split('#')[0];
  const fp = path.join(SITE, rel === '/' ? '/index.html' : rel);
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  } else {
    res.writeHead(404);
    res.end('not found');
  }
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await playwright.chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    serviceWorkers: 'block',
    hasTouch: true,
    deviceScaleFactor: 3,
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/goatcounter|gc\.zgo\.at/i.test(m.text())) {
      errors.push('CONSOLE: ' + m.text());
    }
  });

  // 1. Test index.html: zero errors + Claude Companion modal + Copy System Prompt
  await page.goto(base + '/index.html?skipgc=1', { waitUntil: 'networkidle' });
  await page.waitForSelector('#start-claude-companion');
  await page.click('#start-claude-companion');
  await page.waitForSelector('#ccCompanionMask.show');

  await page.fill('#ccSiteHospital', 'Test Regional Medical Center');
  const promptPreview = await page.textContent('#ccPromptPreview');
  assert.ok(promptPreview.includes('Test Regional Medical Center'), 'Site hospital injected');
  assert.ok(promptPreview.includes('**Differential / Things to Consider:**'), 'Verified block 1 present');
  assert.ok(promptPreview.includes('**Recommended Labs / Workup:**'), 'Verified block 2 present');
  assert.ok(promptPreview.includes('**Cautions / Flags:**'), 'Verified block 3 present');
  assert.ok(promptPreview.includes('**Working Assessment & Plan:**'), 'Verified block 4 present');
  assert.ok(promptPreview.includes('WORKING ADMISSION H&P (De-Identified)'), 'Verified H&P template present');
  assert.ok(promptPreview.includes('59080-59083'), '2027 OB CPT reminder present');
  assert.ok(promptPreview.includes('**Clocks:**'), 'Visible Clocks block instruction present');

  await page.click('#ccCopyPromptBtn');
  await page.waitForTimeout(100);
  const btnText = await page.textContent('#ccCopyPromptBtn');
  assert.equal(btnText.trim(), 'Copied!', 'Copy button shows Copied! confirmation');
  await page.click('#ccCompDone');
  await page.waitForTimeout(50);
  console.log('PASS 1: index.html Claude Companion modal & Copy System Prompt');

  // 2. Test board.html: zero errors, no analytics, clear example state first
  await page.goto(base + '/board.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#syncClipboardBtn');
  await page.waitForSelector('#claudeCompanionBtn');

  const hasAnalytics = await page.evaluate(() => !!document.querySelector('script[src*="goatcounter"], script[src*="gc.zgo.at"]'));
  assert.equal(hasAnalytics, false, 'No analytics on board.html');

  // Start with a clean empty board
  await page.evaluate(() => {
    window.OBBoard.applyStateSnapshot({ patients: {}, unassigned: [], discharged: [], example: false });
  });

  // Open Claude Companion modal from Shift Hub toolbar
  await page.click('#claudeCompanionBtn');
  await page.waitForSelector('#ccCompanionMask.show');
  await page.click('#ccCompClose');
  console.log('PASS 2: board.html loaded cleanly, zero analytics, modal opens from Shift Hub');

  // 3. Test (a): Full Claude-style prose reply with OBONCALL-SYNC block -> adds AA in ld:236 and BB in 2s:214
  // First clear clipboard so Sync opens the Paste Drawer fallback seamlessly
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.click('#syncClipboardBtn');
  await page.waitForSelector('#ccPasteMask.show');

  const claudeProseReply = [
    '**Differential / Things to Consider:** Term IOL vs latent labor.',
    '**Working Assessment & Plan:** Continue oxytocin titration.',
    'Logged + board.',
    '',
    '```',
    'OBONCALL-SYNC',
    JSON.stringify({
      type: 'oboncall-sync',
      version: 1,
      scope: 'board',
      asOf: '13:34',
      changes: [
        {
          op: 'upsert',
          key: 'ld:236',
          patient: {
            initials: 'AA', age: '27', gp: 'G1P0', ga: '39w2d',
            provider: 'hospitalist', indication: 'IOL at term', mode: 'labor',
            status: 'Pit 10 mU/min, cvx 6/90/-1', next_step: 'Cvx recheck 15:30',
            next_due: '15:30', updated: '13:34',
            fields: { gbs: { value: 'neg', updated: '13:34' } }
          },
          clocks: [{ preset: 'custom', action: 'Cvx recheck', due: '15:30', urg: 'routine' }],
          cards: ['LND-03']
        },
        {
          op: 'upsert',
          key: '2s:214',
          patient: {
            initials: 'BB', age: '31', gp: '2/2', ga: 'PPD#1',
            provider: 'hospitalist', indication: 's/p SVD', mode: 'postpartum',
            status: 'VSS, lochia normal', next_step: 'AM discharge check',
            updated: '13:34'
          }
        }
      ]
    }, null, 2),
    '```',
    'Doses to be checked against local pharmacy build.'
  ].join('\n');

  await page.fill('#ccPasteInput', claudeProseReply);
  await page.click('#ccPastePreviewBtn');
  await page.waitForSelector('#ccPreviewMask.show');
  const sumA = await page.textContent('#ccPrevSummary');
  assert.ok(sumA.includes('+2 added') && sumA.includes('0 conflicts'), 'Summary shows +2 added, 0 conflicts: ' + sumA);
  await page.click('#ccPrevApply');
  await page.waitForSelector('#ccUndoToast:not([hidden])');

  const stateA = await page.evaluate(() => window.OBBoard.state());
  assert.equal(stateA.patients['ld:236'].initials, 'AA');
  assert.equal(stateA.patients['ld:236'].gp, '1/0', 'G1P0 normalized to 1/0');
  assert.equal(stateA.patients['ld:236'].fields.gbs.value, 'neg');
  assert.equal(stateA.patients['2s:214'].initials, 'BB');
  console.log('PASS 3 (a): Prose-wrapped OBONCALL-SYNC added AA & BB via Paste Drawer');

  // 4. Test (b): Direct 1-tap clipboard read updates AA in ld:236 in place without wiping BB or AA's GBS/GP/GA
  const updateBlock = 'OBONCALL-SYNC\n' + JSON.stringify({
    type: 'oboncall-sync',
    version: 1,
    scope: 'patient',
    asOf: '15:30',
    changes: [{
      op: 'upsert',
      key: 'ld:236',
      patient: {
        initials: 'AA',
        status: 'Complete, pushing',
        next_step: 'Delivery imminent',
        updated: '15:30',
        fields: { exam: { value: '10/100/+1', updated: '15:30' } }
      }
    }]
  });
  await page.evaluate(txt => navigator.clipboard.writeText(txt), updateBlock);
  await page.click('#syncClipboardBtn');
  await page.waitForSelector('#ccPreviewMask.show');
  const sumB = await page.textContent('#ccPrevSummary');
  assert.ok(sumB.includes('1 updated') && sumB.includes('0 conflicts'), 'Summary shows 1 updated: ' + sumB);
  await page.click('#ccPrevApply');

  const stateB = await page.evaluate(() => window.OBBoard.state());
  assert.equal(stateB.patients['ld:236'].status, 'Complete, pushing', 'Status updated in place');
  assert.equal(stateB.patients['ld:236'].gp, '1/0', 'Untouched gp preserved');
  assert.equal(stateB.patients['ld:236'].fields.gbs.value, 'neg', 'Untouched field gbs preserved');
  assert.equal(stateB.patients['ld:236'].fields.exam.value, '10/100/+1', 'New field exam merged');
  assert.equal(stateB.patients['2s:214'].initials, 'BB', 'Other room BB untouched');
  console.log('PASS 4 (b): 1-tap clipboard Sync updated AA in place without wiping BB or untouched fields');

  // 5. Test (c): Conflicting initials in ld:236 (ZZ vs AA) -> flags conflict, default Skip keeps AA; Replace overwrites
  const conflictBlock = 'OBONCALL-SYNC\n' + JSON.stringify({
    type: 'oboncall-sync',
    version: 1,
    scope: 'patient',
    asOf: '16:00',
    changes: [{
      op: 'upsert',
      key: 'ld:236',
      patient: { initials: 'ZZ', ga: '38w0d', indication: 'Scheduled CS', mode: 'labor', updated: '16:00' }
    }]
  });
  await page.evaluate(txt => navigator.clipboard.writeText(txt), conflictBlock);
  await page.click('#syncClipboardBtn');
  await page.waitForSelector('#ccPreviewMask.show');
  const sumC = await page.textContent('#ccPrevSummary');
  assert.ok(sumC.includes('1 conflict'), 'Conflict flagged in summary: ' + sumC);

  // Default is Skip -> Apply should keep AA
  await page.click('#ccPrevApply');
  const stateCSkip = await page.evaluate(() => window.OBBoard.state());
  assert.equal(stateCSkip.patients['ld:236'].initials, 'AA', 'Default Skip preserved AA');

  // Now re-open and choose Replace
  await page.click('#syncClipboardBtn');
  await page.waitForSelector('#ccPreviewMask.show');
  await page.click('#ccPrevList .cc-choice-btn.replace');
  await page.click('#ccPrevApply');
  const stateCReplace = await page.evaluate(() => window.OBBoard.state());
  assert.equal(stateCReplace.patients['ld:236'].initials, 'ZZ', 'Explicit Replace updated room to ZZ');
  console.log('PASS 5 (c): Conflict flagged clearly; Skip preserved AA and Replace updated to ZZ');

  // 6. Test (d): #board=z... link import via Sync -> merges CC into ld:240 without wiping ZZ or BB
  const boardLink = await page.evaluate(async () => {
    const payload = {
      type: 'obhg-ld-board',
      version: 2,
      schema: 2,
      site: 'unit',
      siteName: 'My unit',
      savedAt: '16:15',
      example: false,
      asOf: '16:15',
      patients: {
        'ld:240': {
          initials: 'CC', age: '29', gp: '3/2', ga: '37w4d',
          provider: 'hospitalist', indication: 'PEC w/o SF', mode: 'labor',
          status: 'IOL started', next_step: 'BP q1h', updated: '16:15'
        }
      },
      unassigned: []
    };
    const tok = await window.OBBoard.encodeBoardHash(payload);
    return 'https://mcarozzamd.github.io/obhg-triage-test/board.html#board=' + tok;
  });
  assert.ok(boardLink.includes('#board='), 'Encoded board link created');

  await page.evaluate(txt => navigator.clipboard.writeText(txt), boardLink);
  await page.click('#syncClipboardBtn');
  await page.waitForSelector('#ccPreviewMask.show');
  const sumD = await page.textContent('#ccPrevSummary');
  assert.ok(sumD.includes('+1 added'), 'Board link parsed and planned +1 added: ' + sumD);
  await page.click('#ccPrevApply');
  await page.waitForSelector('#ccUndoToast:not([hidden])');

  const stateD = await page.evaluate(() => window.OBBoard.state());
  assert.equal(stateD.patients['ld:240'].initials, 'CC', 'CC merged from #board= link');
  assert.equal(stateD.patients['ld:236'].initials, 'ZZ', 'ZZ kept');
  assert.equal(stateD.patients['2s:214'].initials, 'BB', 'BB kept');
  console.log('PASS 6 (d): #board= link decoded and smart-merged CC without wiping existing rooms');

  // 7. Test (e): 1-tap Undo restores exact prior board state (removes CC, keeps ZZ & BB)
  await page.click('#ccUndoBtn');
  await page.waitForTimeout(100);
  const stateUndo = await page.evaluate(() => window.OBBoard.state());
  assert.equal(stateUndo.patients['ld:240'], undefined, 'Undo removed CC');
  assert.equal(stateUndo.patients['ld:236'].initials, 'ZZ', 'Undo kept ZZ');
  assert.equal(stateUndo.patients['2s:214'].initials, 'BB', 'Undo kept BB');
  console.log('PASS 7 (e): 1-tap Undo restored exact prior board state');

  assert.equal(errors.length, 0, 'Expected zero console/page errors, got: ' + errors.join(' | '));
  console.log('ALL PLAYWRIGHT CHECKS PASSED (0 console errors, 0 page errors)');

  await browser.close();
  srv.close();
})().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
