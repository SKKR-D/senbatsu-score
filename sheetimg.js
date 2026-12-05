// スコアシートの写真・PDFを、決まった大きさの画像にそろえる部品
// 用紙の左上・左下・右下の黒い四角（位置合わせの印）を見つけて、傾きと大きさを直す
const SHEETIMG = (function () {
  // 150dpi で描いたときの用紙上の位置（px）
  const REF = { tl: [79.5, 92.5], bl: [79.5, 1666], br: [1141.5, 1666] };
  const PAGE = [1241, 1754];
  const ROW_TOP = 372, ROW_H = (1566 - 372) / 45; // 45行
  const HEAD = [348, 372];                         // 「P(ポイント) M(ミス)」の行
  const AI_CROP = [40, 70, 1200, 1652];            // 画像AIに送る範囲（上の欄から表の下まで）
  const SCALE = 2;                                 // 300dpi 相当にそろえる
  // 列の左右（150dpi のときの x）
  const COLS = {
    jA_1st: [61, 93], jA_P: [93, 206], jA_M: [206, 317], jB_1st: [317, 349], jB_P: [349, 462], jB_M: [462, 573], count: [573, 663],
    aA_1st: [663, 695], aA_P: [695, 808], aA_M: [808, 919], aB_1st: [919, 951], aB_P: [951, 1064], aB_M: [1064, 1175]
  };
  const REVIEW_BOX = [40, HEAD[0], 1200, 1652];

  /** ファイル（画像・PDF）を、ページごとの画像（canvas）にする */
  async function load(file) {
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) return loadPdf(file);
    const bmp = await createImageBitmap(file);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    return [c];
  }

  let pdfjs = null;
  function loadScript(src) {
    return new Promise(function (ok, ng) {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = function () { ng(new Error('PDFを読む部品を読み込めませんでした')); };
      document.head.appendChild(s);
    });
  }
  async function loadPdf(file) {
    if (!pdfjs) {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
      pdfjs = window.pdfjsLib;
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 2600 / Math.max(v1.width, v1.height) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      out.push(c);
    }
    return out;
  }

  /** 位置合わせの印を探す。見つからなければ null */
  function detect(src) {
    const k = Math.min(1, 1000 / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(src, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    // まわりの明るさ（積分画像）
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
    }
    const r = Math.max(8, Math.round(Math.max(w, h) / 30));
    const mean = function (x, y) {
      const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
      return (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    };
    const dark = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = g[y * w + x]; if (v < 150 && v < 0.62 * mean(x, y)) dark[y * w + x] = 1; }
    const seen = new Uint8Array(w * h);
    const find = function (x0, y0, x1, y1, cx, cy) {
      let best = null;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        if (!dark[i] || seen[i]) continue;
        // つながった黒い部分
        const stack = [i]; seen[i] = 1;
        let n = 0, minx = x, maxx = x, miny = y, maxy = y, sx = 0, sy = 0;
        while (stack.length) {
          const j = stack.pop(), jx = j % w, jy = (j - jx) / w;
          n++; sx += jx; sy += jy;
          if (jx < minx) minx = jx; if (jx > maxx) maxx = jx; if (jy < miny) miny = jy; if (jy > maxy) maxy = jy;
          if (n > 20000) break;
          const nb = [j - 1, j + 1, j - w, j + w];
          for (let q = 0; q < 4; q++) {
            const t = nb[q];
            if (t < 0 || t >= w * h) continue;
            if ((q === 0 && jx === 0) || (q === 1 && jx === w - 1)) continue;
            if (dark[t] && !seen[t]) { seen[t] = 1; stack.push(t); }
          }
        }
        const bw = maxx - minx + 1, bh = maxy - miny + 1;
        const size = Math.max(w, h);
        if (bw < 5 || bh < 5 || bw > size * 0.06 || bh > size * 0.06) continue;
        if (bw / bh < 0.6 || bw / bh > 1.66) continue;
        if (n / (bw * bh) < 0.72) continue;
        const mx = sx / n, my = sy / n;
        const d = Math.hypot(mx - cx, my - cy);
        if (!best || d < best.d) best = { d: d, x: mx, y: my };
      }
      return best;
    };
    const tl = find(0, 0, Math.round(w * 0.35), Math.round(h * 0.3), 0, 0);
    const bl = find(0, Math.round(h * 0.7), Math.round(w * 0.35), h, 0, h);
    const br = find(Math.round(w * 0.65), Math.round(h * 0.7), w, h, w, h);
    if (!tl || !bl || !br) return null;
    const m = { tl: [tl.x / k, tl.y / k], bl: [bl.x / k, bl.y / k], br: [br.x / k, br.y / k] };
    return check(m) ? m : null;
  }

  /** 印の位置が用紙の形として自然か */
  function check(m) {
    const ux = m.br[0] - m.bl[0], uy = m.br[1] - m.bl[1], vx = m.tl[0] - m.bl[0], vy = m.tl[1] - m.bl[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (!lu || !lv) return false;
    const ratio = lu / lv, cos = (ux * vx + uy * vy) / (lu * lv);
    return ratio > 0.5 && ratio < 0.85 && Math.abs(cos) < 0.35;
  }

  /** 見つからないときの初めの位置（画像の端から少し内側） */
  function guess(src) {
    const w = src.width, h = src.height;
    return { tl: [w * 0.06, h * 0.05], bl: [w * 0.06, h * 0.95], br: [w * 0.94, h * 0.95] };
  }

  /** 印の位置から、決まった大きさの用紙画像を作る */
  function warp(src, m, scale) {
    scale = scale || SCALE;
    const u = [(m.br[0] - m.bl[0]) / (REF.br[0] - REF.bl[0]), (m.br[1] - m.bl[1]) / (REF.br[0] - REF.bl[0])];
    const v = [(m.bl[0] - m.tl[0]) / (REF.bl[1] - REF.tl[1]), (m.bl[1] - m.tl[1]) / (REF.bl[1] - REF.tl[1])];
    const det = u[0] * v[1] - v[0] * u[1];
    const a = v[1] / det, c = -v[0] / det, b = -u[1] / det, d = u[0] / det;
    const e = REF.tl[0] - (a * m.tl[0] + c * m.tl[1]), f = REF.tl[1] - (b * m.tl[0] + d * m.tl[1]);
    const out = document.createElement('canvas');
    out.width = Math.round(PAGE[0] * scale); out.height = Math.round(PAGE[1] * scale);
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale);
    ctx.drawImage(src, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return out;
  }

  function crop(page, box, quality, maxW) {
    const s = page.width / PAGE[0];
    const x = box[0] * s, y = box[1] * s, w = (box[2] - box[0]) * s, h = (box[3] - box[1]) * s;
    const k = maxW && w > maxW ? maxW / w : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(page, x, y, w, h, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality || 0.85);
  }

  /** 画像AIに送る部分（用紙の上の欄から表の下まで）。Claude には、縮められずに読める大きさ（約4,700トークン）で送る */
  function aiImage(page, kind) {
    if (kind === 'sonnet' || kind === 'opus') {
      const s = page.width / PAGE[0], w = (AI_CROP[2] - AI_CROP[0]) * s, h = (AI_CROP[3] - AI_CROP[1]) * s;
      const k = Math.min(1, Math.sqrt(4700 * 28 * 28 / (w * h)));
      return crop(page, AI_CROP, 0.9, Math.floor(w * k));
    }
    return crop(page, AI_CROP, 0.85);
  }
  /** ドライブに残す用紙全体 */
  function saveImage(page) { return crop(page, [0, 0, PAGE[0], PAGE[1]], 0.8, 1860); }
  /** 確認画面で使う、表の部分の画像（REVIEW_BOX の範囲） */
  function reviewImage(page) { return { src: crop(page, REVIEW_BOX, 0.85, 2320) }; }
  function lineY(k) { const t = ROW_TOP + (k - 1) * ROW_H; return [t, t + ROW_H]; }

  /** 確認用の画像の一部を canvas に描く（x・y は 150dpi のときの用紙上の位置） */
  function drawPart(ctx, img, x0, x1, y0, y1, dx, dy, dw, dh) {
    const k = img.naturalWidth / (REVIEW_BOX[2] - REVIEW_BOX[0]);
    ctx.drawImage(img, (x0 - REVIEW_BOX[0]) * k, (y0 - REVIEW_BOX[1]) * k, (x1 - x0) * k, (y1 - y0) * k, dx, dy, dw, dh);
  }

  return { load: load, detect: detect, guess: guess, check: check, warp: warp, aiImage: aiImage, saveImage: saveImage, reviewImage: reviewImage, drawPart: drawPart, lineY: lineY, COLS: COLS, HEAD: HEAD, REF: REF, PAGE: PAGE };
})();
