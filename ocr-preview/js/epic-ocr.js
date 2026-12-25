/* On-device Grid-Aware Epic OB Hospitalist Sheet OCR (v78 test prototype)
 * 100% local in-browser processing using self-hosted Tesseract.js v5 in assets/ocr/.
 * Zero remote OCR calls, zero image uploads, zero image persistence.
 * Automatically detects the Epic table grid and masks the Patient Name column
 * BEFORE any patient row OCR runs.
 */
(function (root) {
  'use strict';

  const CANONICAL_COLS = [
    'room', 'patient_name', 'attending', 'age_gender', 'hx', 'ga',
    'problem', 'del_date', 'blood_type', 'del_type', 'bp', 'wbc',
    'hgb', 'bmi', 'summary', 'blank'
  ];

  const HEADER_MATCHERS = [
    { key: 'room', re: /\b(?:room|bed)\b/i },
    { key: 'patient_name', re: /\b(?:patient|name)\b/i },
    { key: 'attending', re: /\battending\b/i },
    { key: 'age_gender', re: /\b(?:age|gender)\b/i },
    { key: 'hx', re: /\bhx\b/i },
    { key: 'ga', re: /\bga\b/i },
    { key: 'problem', re: /\bproblem\b/i },
    { key: 'del_date', re: /\bdel\.?\s*date\b|\bdate\b/i },
    { key: 'blood_type', re: /\bblood\b/i },
    { key: 'del_type', re: /\b(?:del\s*type|maternal)\b/i },
    { key: 'bp', re: /\bbp\b/i },
    { key: 'wbc', re: /\bwbc\b/i },
    { key: 'hgb', re: /\bhgb\b/i },
    { key: 'bmi', re: /\bbmi\b/i },
    { key: 'summary', re: /\bsummary\b/i },
    { key: 'blank', re: /\bblank\b/i }
  ];

  let workerPromise = null;
  let tesseractScriptPromise = null;

  function resolveAssetUrl(rel) {
    try {
      return new URL(rel, (typeof location !== 'undefined' && location.href) ? location.href : 'http://localhost/').href;
    } catch (e) {
      return rel;
    }
  }

  function loadTesseractScript() {
    if (typeof self !== 'undefined' && self.Tesseract) return Promise.resolve(self.Tesseract);
    if (tesseractScriptPromise) return tesseractScriptPromise;
    tesseractScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = resolveAssetUrl('assets/ocr/tesseract.min.js');
      s.async = true;
      s.onload = () => {
        if (self.Tesseract) resolve(self.Tesseract);
        else reject(new Error('Tesseract failed to initialize'));
      };
      s.onerror = () => {
        tesseractScriptPromise = null;
        reject(new Error('Could not load local OCR engine (assets/ocr/tesseract.min.js)'));
      };
      document.head.appendChild(s);
    });
    return tesseractScriptPromise;
  }

  async function getWorker(onProgress) {
    if (workerPromise) return workerPromise;
    workerPromise = (async () => {
      if (onProgress) onProgress(0.05, 'Loading on-device OCR engine...');
      const Tesseract = await loadTesseractScript();
      const workerPath = resolveAssetUrl('assets/ocr/worker.min.js');
      const corePath = resolveAssetUrl('assets/ocr/');
      const langPath = resolveAssetUrl('assets/ocr/lang');
      const worker = await Tesseract.createWorker('eng', 1, {
        workerPath: workerPath,
        corePath: corePath,
        langPath: langPath,
        workerBlobURL: false,
        logger: m => {
          if (!onProgress || !m) return;
          if (m.status === 'loading tesseract core') onProgress(0.10, 'Loading on-device OCR core...');
          else if (m.status === 'loading language traineddata') onProgress(0.16, 'Loading offline English model...');
          else if (m.status === 'initializing api') onProgress(0.22, 'Starting on-device OCR...');
        }
      });
      await worker.setParameters({
        tessedit_pageseg_mode: '6',
        preserve_interword_spaces: '1'
      });
      return worker;
    })().catch(err => {
      workerPromise = null;
      throw err;
    });
    return workerPromise;
  }

  function toGrayscale(imageData) {
    const d = imageData.data;
    const n = imageData.width * imageData.height;
    const gray = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    }
    return gray;
  }

  function boxMean(gray, w, h, r) {
    const stride = w + 1;
    const integ = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const srcOff = y * w;
      const dstOff = (y + 1) * stride;
      const prevOff = y * stride;
      for (let x = 0; x < w; x++) {
        rowSum += gray[srcOff + x];
        integ[dstOff + x + 1] = integ[prevOff + x + 1] + rowSum;
      }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h, y + r + 1);
      const r0 = y0 * stride;
      const r1 = y1 * stride;
      const dy = y1 - y0;
      const dstOff = y * w;
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w, x + r + 1);
        const sum = integ[r1 + x1] - integ[r0 + x1] - integ[r1 + x0] + integ[r0 + x0];
        out[dstOff + x] = sum / (dy * (x1 - x0));
      }
    }
    return out;
  }

  function groupPeaks(proj, threshold, gap) {
    const groups = [];
    for (let i = 0; i < proj.length; i++) {
      if (proj[i] > threshold) {
        if (!groups.length || i - groups[groups.length - 1].end > gap) {
          groups.push({ start: i, end: i, best: i, score: proj[i] });
        } else {
          const g = groups[groups.length - 1];
          g.end = i;
          if (proj[i] > g.score) { g.score = proj[i]; g.best = i; }
        }
      }
    }
    return groups;
  }

  function findPaperBounds(gray, w, h) {
    const rowMean = new Float32Array(h);
    const colMean = new Float32Array(w);
    const xLo = Math.floor(w * 0.12), xHi = Math.floor(w * 0.88);
    const yLo = Math.floor(h * 0.12), yHi = Math.floor(h * 0.88);
    for (let y = 0; y < h; y++) {
      let s = 0;
      const off = y * w;
      for (let x = xLo; x < xHi; x++) s += gray[off + x];
      rowMean[y] = s / (xHi - xLo);
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = yLo; y < yHi; y++) s += gray[y * w + x];
      colMean[x] = s / (yHi - yLo);
    }
    const midY = Math.floor(h * 0.5), midX = Math.floor(w * 0.5);
    let centerSum = 0, centerCnt = 0;
    for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y += 4) {
      for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x += 4) {
        centerSum += gray[y * w + x];
        centerCnt++;
      }
    }
    const paperBright = centerSum / Math.max(1, centerCnt);
    const thresh = Math.min(130, paperBright * 0.72);
    let top = 0, bot = h - 1, left = 0, right = w - 1;
    while (top < midY && rowMean[top] < thresh) top++;
    while (bot > midY && rowMean[bot] < thresh) bot--;
    while (left < midX && colMean[left] < thresh) left++;
    while (right > midX && colMean[right] < thresh) right--;
    const padX = Math.min(25, Math.floor((right - left) * 0.015));
    const padY = Math.min(25, Math.floor((bot - top) * 0.015));
    return {
      left: Math.min(midX - 50, left + padX),
      right: Math.max(midX + 50, right - padX),
      top: Math.min(midY - 50, top + padY),
      bottom: Math.max(midY + 50, bot - padY)
    };
  }

  function detectGrid(gray, bg, w, h) {
    const paper = findPaperBounds(gray, w, h);
    const dark = new Uint8Array(w * h);
    for (let i = 0; i < dark.length; i++) {
      dark[i] = (bg[i] - gray[i]) > 10 ? 1 : 0;
    }

    const x0 = paper.left + Math.floor((paper.right - paper.left) * 0.06);
    const x1 = paper.right - Math.floor((paper.right - paper.left) * 0.06);
    const spanX = Math.max(1, x1 - x0);
    const hProj = new Float32Array(h);
    for (let y = paper.top; y <= paper.bottom; y++) {
      let hits = 0;
      const yA = Math.max(0, y - 1), yB = Math.min(h - 1, y + 1);
      for (let x = x0; x < x1; x++) {
        if (dark[y * w + x] || dark[yA * w + x] || dark[yB * w + x]) hits++;
      }
      hProj[y] = hits / spanX;
    }
    let hGroups = groupPeaks(hProj, 0.42, 10)
      .filter(g => (g.end - g.start) <= 22)
      .filter(g => g.best > paper.top + 8 && g.best < paper.bottom - 8);

    if (hGroups.length < 3) {
      hGroups = groupPeaks(hProj, 0.32, 10)
        .filter(g => (g.end - g.start) <= 25)
        .filter(g => g.best > paper.top + 8 && g.best < paper.bottom - 8);
    }

    const hLines = hGroups.map(g => g.best);
    if (hLines.length < 3) {
      return { ok: false, reason: 'Could not find table horizontal rows', paper: paper, hLines: hLines, vLines: [] };
    }

    const yTop = hLines[0];
    const yBot = hLines[hLines.length - 1];
    const tableH = Math.max(1, yBot - yTop);

    const vProj = new Float32Array(w);
    for (let x = paper.left; x <= paper.right; x++) {
      let hits = 0;
      const xa = Math.max(0, x - 3), xb = Math.min(w - 1, x + 3);
      for (let y = yTop; y <= yBot; y++) {
        const off = y * w;
        let any = 0;
        for (let k = xa; k <= xb; k++) {
          if (dark[off + k]) { any = 1; break; }
        }
        hits += any;
      }
      vProj[x] = hits / tableH;
    }
    let vGroups = groupPeaks(vProj, 0.45, 10)
      .filter(g => (g.end - g.start) <= 55)
      .filter(g => g.best > paper.left + 4 && g.best < paper.right - 4);

    if (vGroups.length < 8) {
      vGroups = groupPeaks(vProj, 0.35, 10)
        .filter(g => (g.end - g.start) <= 55)
        .filter(g => g.best > paper.left + 4 && g.best < paper.right - 4);
    }

    const qH = Math.max(40, Math.floor(tableH * 0.25));
    const yQ1 = yTop + Math.floor(qH / 2);
    const yQ2 = yBot - Math.floor(qH / 2);
    const vLines = vGroups.map(g => {
      const xc = g.best;
      const refine = (ya, yb) => {
        let bestX = xc, bestScore = -1;
        const lo = Math.max(paper.left, xc - 14), hi = Math.min(paper.right, xc + 14);
        for (let x = lo; x <= hi; x++) {
          let s = 0;
          for (let y = ya; y <= yb; y++) {
            const off = y * w;
            if (dark[off + x]) s += 2;
            if (x > 0 && dark[off + x - 1]) s += 1;
            if (x + 1 < w && dark[off + x + 1]) s += 1;
          }
          if (s > bestScore) { bestScore = s; bestX = x; }
        }
        return bestX;
      };
      const xQ1 = refine(yTop, Math.min(yBot, yTop + qH));
      const xQ2 = refine(Math.max(yTop, yBot - qH), yBot);
      const slope = (xQ2 - xQ1) / Math.max(1, yQ2 - yQ1);
      const xTop = xQ1 - slope * (yQ1 - yTop);
      const xBot = xQ2 + slope * (yBot - yQ2);
      return { x: xc, xTop: xTop, xBot: xBot, score: g.score };
    });

    if (vLines.length < 6) {
      return { ok: false, reason: 'Could not find table columns', paper: paper, hLines: hLines, vLines: vLines };
    }

    const cleanH = [hLines[0]];
    for (let i = 1; i < hLines.length; i++) {
      if (hLines[i] - cleanH[cleanH.length - 1] >= 18) cleanH.push(hLines[i]);
    }

    return {
      ok: true,
      paper: paper,
      hLines: cleanH,
      vLines: vLines,
      yTop: cleanH[0],
      yBot: cleanH[cleanH.length - 1],
      xLeft: vLines[0].x,
      xRight: vLines[vLines.length - 1].x
    };
  }

  function colXAtY(vLine, y, yTop, yBot) {
    const t = Math.max(0, Math.min(1, (y - yTop) / Math.max(1, yBot - yTop)));
    return Math.round(vLine.xTop + (vLine.xBot - vLine.xTop) * t);
  }

  function renderCleanCell(gray, bg, w, h, x0, y0, x1, y1, scale) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0);
    x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    const rawW = x1 - x0, rawH = y1 - y0;
    if (rawW < 6 || rawH < 8) return null;

    // Strip any residual vertical gridline pixel on the extreme left/right 2px if it runs >65% of cell height
    while (x1 - x0 > 10) {
      let colHits = 0;
      for (let y = y0; y < y1; y++) if ((bg[y * w + x0] - gray[y * w + x0]) > 14) colHits++;
      if (colHits / rawH > 0.65) x0++; else break;
    }
    while (x1 - x0 > 10) {
      let colHits = 0;
      for (let y = y0; y < y1; y++) if ((bg[y * w + (x1 - 1)] - gray[y * w + (x1 - 1)]) > 14) colHits++;
      if (colHits / rawH > 0.65) x1--; else break;
    }

    // Find tight bounding box of actual ink pixels so tall sparse cells don't have huge blank voids
    let inkPixels = 0, minX = x1, maxX = x0, minY = y1, maxY = y0;
    for (let y = y0; y < y1; y++) {
      const off = y * w;
      for (let x = x0; x < x1; x++) {
        if ((bg[off + x] - gray[off + x]) > 18) {
          inkPixels++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (inkPixels < 10 || minX > maxX || minY > maxY) return null;

    // Pad 3px around tight ink bbox (clamped to cell interior)
    const bx0 = Math.max(x0, minX - 3);
    const by0 = Math.max(y0, minY - 3);
    const bx1 = Math.min(x1, maxX + 4);
    const by1 = Math.min(y1, maxY + 4);
    const cw = Math.max(1, bx1 - bx0);
    const ch = Math.max(1, by1 - by0);

    const srcC = document.createElement('canvas');
    srcC.width = cw;
    srcC.height = ch;
    const sCtx = srcC.getContext('2d');
    const imgD = sCtx.createImageData(cw, ch);
    const out = imgD.data;
    for (let y = 0; y < ch; y++) {
      const off = (by0 + y) * w;
      for (let x = 0; x < cw; x++) {
        const idx = off + bx0 + x;
        const diff = bg[idx] - gray[idx];
        let v;
        if (diff <= 4) v = 255;
        else v = Math.max(0, Math.round(255 - (diff - 4) * 4.4));
        const p = (y * cw + x) * 4;
        out[p] = out[p + 1] = out[p + 2] = v;
        out[p + 3] = 255;
      }
    }
    sCtx.putImageData(imgD, 0, 0);

    if (scale <= 1) return srcC;
    const dstC = document.createElement('canvas');
    dstC.width = Math.round(cw * scale);
    dstC.height = Math.round(ch * scale);
    const dCtx = dstC.getContext('2d');
    dCtx.fillStyle = '#ffffff';
    dCtx.fillRect(0, 0, dstC.width, dstC.height);
    dCtx.imageSmoothingEnabled = true;
    dCtx.imageSmoothingQuality = 'high';
    dCtx.drawImage(srcC, 0, 0, dstC.width, dstC.height);
    srcC.width = 1; srcC.height = 1;
    return dstC;
  }

  function buildVerticalMontage(cellCanvases, padX, padY) {
    let maxW = 0, totalH = padY;
    const slots = [];
    for (const item of cellCanvases) {
      if (item.canvas.width > maxW) maxW = item.canvas.width;
      slots.push({
        colKey: item.colKey,
        colIdx: item.colIdx,
        y0: totalH,
        y1: totalH + item.canvas.height
      });
      totalH += item.canvas.height + padY;
    }
    const c = document.createElement('canvas');
    c.width = maxW + padX * 2;
    c.height = totalH;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < cellCanvases.length; i++) {
      ctx.drawImage(cellCanvases[i].canvas, padX, slots[i].y0);
      cellCanvases[i].canvas.width = 1;
      cellCanvases[i].canvas.height = 1;
    }
    return { canvas: c, slots: slots };
  }

  function extractSlotTexts(ocrData, slots) {
    const out = {};
    for (const s of slots) out[s.colKey] = [];
    const lines = (ocrData && ocrData.lines) ? ocrData.lines : [];
    for (const line of lines) {
      const txt = String(line.text || '').replace(/\s+/g, ' ').trim();
      if (!txt || !line.bbox) continue;
      const cy = (line.bbox.y0 + line.bbox.y1) / 2;
      for (const s of slots) {
        if (cy >= s.y0 - 8 && cy <= s.y1 + 8) {
          out[s.colKey].push(txt);
          break;
        }
      }
    }
    const joined = {};
    for (const s of slots) {
      joined[s.colKey] = out[s.colKey].join('\n').trim();
    }
    return joined;
  }

  function mapColumns(colCount, headerTexts) {
    const keys = new Array(colCount).fill(null);
    const used = new Set();

    for (let c = 0; c < colCount; c++) {
      const t = headerTexts['col_' + c] || '';
      if (!t) continue;
      for (const m of HEADER_MATCHERS) {
        if (!used.has(m.key) && m.re.test(t)) {
          keys[c] = m.key;
          used.add(m.key);
          break;
        }
      }
    }

    if (colCount >= 14 && colCount <= 17) {
      for (let c = 0; c < colCount; c++) {
        if (!keys[c] && c < CANONICAL_COLS.length && !used.has(CANONICAL_COLS[c])) {
          keys[c] = CANONICAL_COLS[c];
          used.add(CANONICAL_COLS[c]);
        }
      }
    }

    if (colCount >= 3 && keys[0] === 'room' && keys[1] !== 'attending' && keys[1] !== 'age_gender') {
      keys[1] = 'patient_name';
    }

    for (let c = 0; c < colCount; c++) {
      if (!keys[c]) keys[c] = 'col_' + c;
    }
    return keys;
  }

  function cleanOneLine(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function cleanRoom(s) {
    let t = cleanOneLine(s).toUpperCase().replace(/\s+/g, '');
    t = t.replace(/^25(\d{3})/, '2S$1').replace(/^2\$(\d{3})/, '2S$1').replace(/^([12]?[NS])O(\d{2})/, '$10$2');
    const m = t.match(/([12]?[NS])?(\d{3})(?:[\/\-]?(\d{2}))?/);
    if (!m) return t;
    const prefix = m[1] || '';
    const num = m[2];
    const bed = m[3] ? '/' + m[3] : '';
    return prefix + num + bed;
  }

  function cleanAttending(s) {
    const t = cleanOneLine(s).replace(/^[^A-Za-z]+/, '').replace(/\b(?:MD|DO|CNM|NP|PA)\b\.?/gi, '').replace(/,+$/, '').trim();
    const m = t.match(/^([A-Za-z][A-Za-z'\-]{1,20})\s*,/);
    const out = m ? m[1] : (t.split(/\s+/)[0] || '').replace(/[^A-Za-z'\-]/g, '');
    return out.length >= 3 ? out : '';
  }

  function cleanAge(s) {
    const t = cleanOneLine(s);
    const m = t.match(/(?:^|[^\d])(\d{2})(?=\s*(?:y|yo|y\.o|yr|\/|\.|,|$))/i) || t.match(/\b(\d{2})\b/);
    if (!m) return '';
    const n = parseInt(m[1], 10);
    if (n < 10 || n > 99) return '';
    const PG = root.OBPrivacyGuard;
    return PG ? PG.safeAge(String(n)) : String(n);
  }

  function cleanGP(s) {
    let t = cleanOneLine(s).toUpperCase().replace(/\s+/g, '');
    t = t.replace(/O/g, '0').replace(/Q/g, '0');
    const m = t.match(/G(\d{1,2})P(\d{1,4})/);
    if (m) {
      let pNum = m[2];
      if (pNum === '00') pNum = '0';
      return m[1] + '/' + pNum;
    }
    return '';
  }

  function cleanGA(s) {
    let t = cleanOneLine(s).toLowerCase().replace(/\s+/g, '');
    t = t.replace(/o/g, '0').replace(/([234]\d)wa([d]?)/, '$1w4$2').replace(/^j([234]\d)/, '$1');
    const m = t.match(/(\d{2})\s*w\s*([0-6])\s*d?/);
    if (m) return m[1] + 'w' + m[2] + 'd';
    const m2 = t.match(/(\d{2})\s*[+\-\/]\s*([0-6])/);
    if (m2) return m2[1] + 'w' + m2[2] + 'd';
    return '';
  }

  function cleanBloodType(s) {
    let t = cleanOneLine(s).toUpperCase();
    t = t.replace(/^0\b/, 'O').replace(/\bP0S\b/, 'POS');
    const m = t.match(/\b(AB|A|B|O)\s*(POS|NEG|\+|\-)\b/);
    if (!m) return '';
    const rh = (m[2] === '+' || m[2] === 'POS') ? 'POS' : 'NEG';
    return m[1] + ' ' + rh;
  }

  function cleanBP(s) {
    const t = cleanOneLine(s);
    const m = t.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
    if (!m) return '';
    const note = /NOTIF/i.test(t) ? ' (RN notified)' : '';
    return m[1] + '/' + m[2] + note;
  }

  function cleanWBC(s) {
    let t = cleanOneLine(s).replace(/10\s*[*^°x×]\s*3\s*\/?\s*u?L/gi, '').replace(/^[!|iIl1]\s+(?=\d)/, '');
    const m = t.match(/(\d{1,2}\.\d)/) || t.match(/(\d{1,2})/);
    if (!m) return '';
    const val = parseFloat(m[1]);
    if (val > 45 && m[1].length >= 3) {
      const fixed = m[1].slice(1);
      if (parseFloat(fixed) >= 2 && parseFloat(fixed) <= 40) return fixed;
    }
    return (val >= 1 && val <= 45) ? m[1] : '';
  }

  function cleanHgb(s) {
    const t = cleanOneLine(s);
    const m = t.match(/(\d{1,2}\.\d)/);
    if (m) {
      const val = parseFloat(m[1]);
      if (val >= 4 && val <= 20) return m[1];
    }
    // Handle dropped decimal dot on 7pt print (e.g. "109 g/dL" -> "10.9", "98 g/dL" -> "9.8")
    const m2 = t.match(/\b(\d{2,3})\s*g\s*\/?\s*d?L/i);
    if (m2) {
      const v = parseInt(m2[1], 10) / 10;
      if (v >= 5 && v <= 19.5) return v.toFixed(1);
    }
    return '';
  }

  function cleanBMI(s) {
    const t = cleanOneLine(s);
    const m = t.match(/(\d{2}\.\d{1,2})/);
    if (m) {
      const val = parseFloat(m[1]);
      if (val >= 14 && val <= 85) return m[1];
    }
    // Handle dropped decimal dot (e.g. "2571" -> "25.71", "262" -> "26.2")
    const m4 = t.match(/\b(\d{2})(\d{2})\b/);
    if (m4 && parseInt(m4[1], 10) >= 15 && parseInt(m4[1], 10) <= 75) return m4[1] + '.' + m4[2];
    const m3 = t.match(/\b(\d{2})(\d)\b/);
    if (m3 && parseInt(m3[1], 10) >= 15 && parseInt(m3[1], 10) <= 75) return m3[1] + '.' + m3[2];
    const m2 = t.match(/\b(\d{2})\b/);
    if (m2 && parseInt(m2[1], 10) >= 15 && parseInt(m2[1], 10) <= 75) return m2[1];
    return '';
  }

  function cleanDelType(s) {
    const t = cleanOneLine(s);
    if (!t || !/[A-Za-z]{2,}/.test(t)) return '';
    if (/c[\-\s]?section|section|transver|ltcs|cesarean/i.test(t)) return 'C-Section';
    if (/vaginal|nsvd|svd/i.test(t)) return 'Vaginal';
    return '';
  }

  function cleanProblem(s) {
    let t = cleanOneLine(s);
    t = t.replace(/\(HC\s*Category\)/gi, '').replace(/\bJUGR\b/g, 'IUGR').replace(/\blUGR\b/g, 'IUGR');
    return t.replace(/\s{2,}/g, ' ').trim();
  }

  function cleanSummary(s) {
    let t = String(s || '')
      .replace(/\blUGR\b/g, 'IUGR')
      .replace(/\bJUGR\b/g, 'IUGR')
      .replace(/\s*\n\s*/g, '; ')
      .replace(/;{2,}/g, ';')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const PG = root.OBPrivacyGuard;
    if (PG && typeof PG.scrubFreeText === 'function') {
      t = PG.scrubFreeText(t);
    } else if (root.OBBoardImport && typeof root.OBBoardImport.stripIdentifiers === 'function') {
      t = root.OBBoardImport.stripIdentifiers(t, {});
    }
    return t;
  }

  function extractGBSFromText(s) {
    const t = String(s || '');
    if (/\bgbs\s*(?:\+|pos(?:itive)?)\b/i.test(t)) return 'pos';
    if (/\bgbs\s*(?:\-|neg(?:ative)?)\b/i.test(t)) return 'neg';
    if (/\bgbs\s*(?:unk(?:nown)?|pend(?:ing)?)\b/i.test(t)) return 'unknown';
    return '';
  }

  function mapRoomToKey(roomRaw, ctx) {
    const BI = root.OBBoardImport;
    if (BI && typeof BI.takeRoom === 'function' && ctx) {
      const norm = roomRaw.replace(/\/\d+$/, '').replace(/^([12]?[NS])(\d{3})$/, '$1 $2');
      const rr = BI.takeRoom(norm, ctx, null);
      if (rr && rr.key) return rr.key;
    }
    return '';
  }

  function inferRowMode(row, key) {
    const blob = [row.delDate, row.delType, row.problem, row.summary].join(' ');
    if (/postpartum|ppd\s*#?\d|\bnsvd\s+at\b|deliv/i.test(blob) || (row.delDate && /\d/.test(row.delDate))) {
      return 'postpartum';
    }
    if (key && key.startsWith('2s:')) return 'postpartum';
    if (/antepartum|observation|primary\s+ltcs|tid\s+nst|oligo/i.test(blob)) return 'antepartum';
    if (/induction|iol\b|cook'?s?\s*balloon|srom|pitocin|labor/i.test(blob)) return 'labor';
    return (key && key.startsWith('ld:')) ? 'labor' : 'antepartum';
  }

  function buildBoardRow(rawCells, ctx) {
    const roomRaw = cleanRoom(rawCells.room);
    const attending = cleanAttending(rawCells.attending);
    const age = cleanAge(rawCells.age_gender);
    let gp = cleanGP(rawCells.hx);
    let ga = cleanGA(rawCells.ga);
    const problem = cleanProblem(rawCells.problem);
    const delDate = cleanOneLine(rawCells.del_date).replace(/[^\d\/\-]/g, '');
    const bloodType = cleanBloodType(rawCells.blood_type);
    const delType = cleanDelType(rawCells.del_type);
    const bp = cleanBP(rawCells.bp);
    const wbc = cleanWBC(rawCells.wbc);
    const hgb = cleanHgb(rawCells.hgb);
    const bmi = cleanBMI(rawCells.bmi);
    const summaryRaw = cleanSummary(rawCells.summary);
    const gbs = extractGBSFromText(summaryRaw);

    if (!gp) {
      const m = summaryRaw.match(/\bG\s*(\d{1,2})\s*,?\s*P\s*(\d(?:-\d-\d-\d|\d{0,3}))/i);
      if (m) gp = m[1] + '/' + m[2].replace(/-/g, '');
    }
    if (!ga) {
      const m = summaryRaw.match(/\b(\d{2})\s*[\-\/w]\s*([0-6])(?:\/7|d)?\b/i);
      if (m) ga = m[1] + 'w' + m[2] + 'd';
    }

    const key = mapRoomToKey(roomRaw, ctx);
    const mode = inferRowMode({ delDate, delType, problem, summary: summaryRaw }, key);

    const vitals = [];
    if (attending) vitals.push('Attg: ' + attending);
    if (bloodType) vitals.push(bloodType);
    if (bp) vitals.push('BP ' + bp);
    if (hgb) vitals.push('Hgb ' + hgb);
    if (wbc) vitals.push('WBC ' + wbc);
    if (bmi) vitals.push('BMI ' + bmi);
    if (delType) vitals.push(delType);

    const parts = [];
    if (problem) parts.push(problem);
    if (vitals.length) parts.push(vitals.join(' | '));
    if (summaryRaw) parts.push(summaryRaw);
    const summary = parts.join(' — ');

    const notes = ['Patient Name column masked (zero PHI) — replace PT with initials if desired'];
    if (!key && roomRaw) notes.push('Room ' + roomRaw + ' not matched on this board; set to Unassigned.');

    return {
      key: key,
      roomRaw: roomRaw,
      initials: 'PT',
      age: age,
      gp: gp,
      ga: ga,
      gbs: gbs,
      mode: mode,
      summary: summary,
      include: true,
      notes: notes,
      occupiedBy: '',
      dup: false,
      epic: {
        room: roomRaw,
        attending: attending,
        age: age,
        hx: gp ? ('G' + gp.replace('/', 'P')) : '',
        ga: ga,
        problem: problem,
        delDate: delDate,
        bloodType: bloodType,
        delType: delType,
        bp: bp,
        wbc: wbc,
        hgb: hgb,
        bmi: bmi,
        gbs: gbs,
        summary: summaryRaw
      }
    };
  }

  function buildMaskedPreviewDataUrl(srcCanvas, grid, nameColIdx) {
    const maxW = 900;
    const scale = Math.min(1, maxW / srcCanvas.width);
    const pw = Math.round(srcCanvas.width * scale);
    const ph = Math.round(srcCanvas.height * scale);
    const prev = document.createElement('canvas');
    prev.width = pw;
    prev.height = ph;
    const pCtx = prev.getContext('2d');
    pCtx.drawImage(srcCanvas, 0, 0, pw, ph);

    if (grid && grid.ok && nameColIdx >= 0 && nameColIdx + 1 < grid.vLines.length) {
      const vl = grid.vLines[nameColIdx];
      const vr = grid.vLines[nameColIdx + 1];
      const xL = Math.min(vl.xTop, vl.xBot) * scale - 2;
      const xR = Math.max(vr.xTop, vr.xBot) * scale + 2;
      const yT = grid.hLines[1] * scale;
      const yB = grid.yBot * scale;
      pCtx.fillStyle = '#0f172a';
      pCtx.fillRect(xL, yT, Math.max(12, xR - xL), Math.max(12, yB - yT));
      pCtx.save();
      pCtx.translate((xL + xR) / 2, (yT + yB) / 2);
      pCtx.rotate(-Math.PI / 2);
      pCtx.fillStyle = '#f8fafc';
      pCtx.font = 'bold 13px -apple-system, BlinkMacSystemFont, sans-serif';
      pCtx.textAlign = 'center';
      pCtx.textBaseline = 'middle';
      pCtx.fillText('PATIENT NAME MASKED (NOT READ)', 0, 0);
      pCtx.restore();
    }
    const url = prev.toDataURL('image/jpeg', 0.72);
    prev.width = 1; prev.height = 1;
    return url;
  }

  async function loadImageToCanvas(file) {
    let bmp = null;
    let objUrl = null;
    try {
      if (typeof self.createImageBitmap === 'function') {
        bmp = await self.createImageBitmap(file);
      } else {
        objUrl = URL.createObjectURL(file);
        bmp = await new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error('Could not decode image'));
          im.src = objUrl;
        });
      }
      const natW = bmp.width || bmp.naturalWidth;
      const natH = bmp.height || bmp.naturalHeight;
      let targetW = natW;
      if (natW > 2500) targetW = 2400;
      else if (natW < 1800) targetW = Math.min(2200, Math.round(natW * 1.5));
      const scale = targetW / natW;
      const targetH = Math.round(natH * scale);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, targetW, targetH);
      return canvas;
    } finally {
      if (bmp && typeof bmp.close === 'function') { try { bmp.close(); } catch (e) {} }
      if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch (e) {} }
    }
  }

  async function scanEpicPhoto(file, boardCtx, onProgress) {
    const t0 = performance.now();
    let workCanvas = null;
    let gray = null;
    let bg = null;

    try {
      if (onProgress) onProgress(0.03, 'Preparing photo on device...');
      workCanvas = await loadImageToCanvas(file);
      const w = workCanvas.width, h = workCanvas.height;
      const ctx2d = workCanvas.getContext('2d', { willReadFrequently: true });

      if (onProgress) onProgress(0.08, 'Detecting Epic table grid...');
      const imgData = ctx2d.getImageData(0, 0, w, h);
      gray = toGrayscale(imgData);
      bg = boxMean(gray, w, h, 15);
      const grid = detectGrid(gray, bg, w, h);

      const worker = await getWorker(onProgress);

      if (!grid.ok) {
        throw new Error('Could not detect the Epic table grid (' + grid.reason + '). Make sure the full printed table is flat and well-lit.');
      }

      const colCount = grid.vLines.length - 1;
      const rowCount = grid.hLines.length - 2;

      if (onProgress) onProgress(0.28, 'Reading table headers & locating Patient Name column...');
      const hy0 = grid.hLines[0] + 2;
      const hy1 = grid.hLines[1] - 2;
      const hyMid = (hy0 + hy1) / 2;
      const headerCells = [];
      for (let c = 0; c < colCount; c++) {
        const x0 = colXAtY(grid.vLines[c], hyMid, grid.yTop, grid.yBot) + 3;
        const x1 = colXAtY(grid.vLines[c + 1], hyMid, grid.yTop, grid.yBot) - 3;
        if (x1 - x0 < 12) continue;
        const cellC = renderCleanCell(gray, bg, w, h, x0, hy0, x1, hy1, 2.0);
        if (cellC) headerCells.push({ colKey: 'col_' + c, colIdx: c, canvas: cellC });
      }
      let headerTexts = {};
      if (headerCells.length) {
        const hm = buildVerticalMontage(headerCells, 24, 24);
        const hRes = await worker.recognize(hm.canvas);
        headerTexts = extractSlotTexts(hRes.data, hm.slots);
        hm.canvas.width = 1; hm.canvas.height = 1;
      }

      const colKeys = mapColumns(colCount, headerTexts);
      const nameColIdx = colKeys.indexOf('patient_name');

      // IMMEDIATELY MASK THE PATIENT NAME COLUMN BEFORE ANY ROW OCR
      if (nameColIdx >= 0 && nameColIdx + 1 < grid.vLines.length) {
        const vl = grid.vLines[nameColIdx];
        const vr = grid.vLines[nameColIdx + 1];
        const mx0 = Math.max(0, Math.min(vl.xTop, vl.xBot) - 2);
        const mx1 = Math.min(w, Math.max(vr.xTop, vr.xBot) + 2);
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(mx0, grid.hLines[1], mx1 - mx0, grid.yBot - grid.hLines[1]);
        for (let y = grid.hLines[1]; y < grid.yBot; y++) {
          const off = y * w;
          for (let x = mx0; x < mx1; x++) {
            gray[off + x] = 255;
            bg[off + x] = 255;
          }
        }
      }

      const maskedPreviewUrl = buildMaskedPreviewDataUrl(workCanvas, grid, nameColIdx);

      const rows = [];
      for (let r = 0; r < rowCount; r++) {
        const ry0 = grid.hLines[r + 1] + 2;
        const ry1 = grid.hLines[r + 2] - 2;
        if (ry1 - ry0 < 14) continue;
        const ryMid = (ry0 + ry1) / 2;

        if (onProgress) {
          const pct = 0.34 + 0.62 * (r / Math.max(1, rowCount));
          onProgress(pct, 'Reading row ' + (r + 1) + ' of ' + rowCount + ' (Patient Name skipped)...');
        }

        const cellTexts = {};
        let anyCell = false;
        await worker.setParameters({ tessedit_pageseg_mode: '6' });
        for (let c = 0; c < colCount; c++) {
          const key = colKeys[c];
          if (key === 'patient_name' || key === 'blank') continue;
          const isWide = (key === 'summary' || key === 'problem');
          const yRef = isWide ? ryMid : Math.min(ry1, ry0 + 18);
          let x0 = colXAtY(grid.vLines[c], yRef, grid.yTop, grid.yBot) + 1;
          let x1 = colXAtY(grid.vLines[c + 1], yRef, grid.yTop, grid.yBot) - 1;
          if (key === 'room') x1 = Math.min(x1, x0 + Math.round((x1 - x0) * 0.72));
          if (x1 - x0 < 10) continue;
          const scale = isWide ? 2.0 : 3.0;
          const cellY1 = (isWide || key === 'del_type' || key === 'bp' || key === 'wbc' || key === 'attending') ? ry1 : Math.min(ry1, ry0 + 48);
          const cellC = renderCleanCell(gray, bg, w, h, x0, ry0, x1, cellY1, scale);
          if (!cellC) continue;
          anyCell = true;
          const pad = 22;
          const padded = document.createElement('canvas');
          padded.width = cellC.width + pad * 2;
          padded.height = cellC.height + pad * 2;
          const pCtx = padded.getContext('2d');
          pCtx.fillStyle = '#ffffff';
          pCtx.fillRect(0, 0, padded.width, padded.height);
          pCtx.drawImage(cellC, pad, pad);
          cellC.width = 1; cellC.height = 1;

          const rCell = await worker.recognize(padded);
          padded.width = 1; padded.height = 1;
          cellTexts[key] = String((rCell && rCell.data && rCell.data.text) || '').trim();
        }
        if (!anyCell) continue;

        const rowObj = buildBoardRow(cellTexts, boardCtx);
        if (rowObj.roomRaw || rowObj.gp || rowObj.ga || rowObj.summary) {
          rows.push(rowObj);
        }
      }

      if (onProgress) onProgress(1.0, 'Done! Parsed ' + rows.length + ' rows on device.');

      const elapsedMs = Math.round(performance.now() - t0);
      return {
        rows: rows,
        colKeys: colKeys,
        nameColMasked: nameColIdx >= 0,
        maskedPreviewUrl: maskedPreviewUrl,
        elapsedMs: elapsedMs,
        banner: 'On-device Epic Grid OCR: Patient Name column masked & never read (' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + ' parsed in ' + (elapsedMs / 1000).toFixed(1) + 's). Review below before applying.'
      };
    } finally {
      if (workCanvas) {
        try {
          const c2 = workCanvas.getContext('2d');
          if (c2) c2.clearRect(0, 0, workCanvas.width, workCanvas.height);
          workCanvas.width = 1;
          workCanvas.height = 1;
        } catch (e) {}
      }
      gray = null;
      bg = null;
    }
  }

  const api = {
    scanEpicPhoto: scanEpicPhoto,
    detectGrid: detectGrid,
    cleanRoom: cleanRoom,
    cleanGP: cleanGP,
    cleanGA: cleanGA,
    cleanBloodType: cleanBloodType,
    cleanBP: cleanBP,
    cleanWBC: cleanWBC,
    cleanHgb: cleanHgb,
    cleanBMI: cleanBMI
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OBEpicOCR = api;
})(typeof self !== 'undefined' ? self : this);
