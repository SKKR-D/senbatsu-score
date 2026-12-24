// 紙のスコアシートの読み取り結果を、試合データに組み立てる部品
// 行データ：{ sheet, line, sep, count, cells: { jA_1st, jA_P, jA_M, jB_1st, ... aB_M } }
const PAPER = (function () {
  const SLOTS = ['jA', 'jB', 'aA', 'aB'];
  const LABEL = { jA: '自A', jB: '自B', aA: '相A', aB: '相B' };
  const SHOT = ['sy', 'Lo', 'tw', 'AT', 'Fo', 'v', 'sm', 'Hv', 'Lv'];
  const COURSE = ['X', '／', 'C', 'R', 'L'];
  const MISS = ['N', 'Bo', 'Ro', 'Lo', 'Ci'];
  const P_ONLY = ['SA', 'RA'];
  const M_ONLY = ['DF', 'NO', 'NT', 'Dr', 'DR', 'IF'];
  const canon = function (list, v) { v = String(v || ''); return list.filter(function (x) { return x.toLowerCase() === v.toLowerCase(); })[0] || ''; };
  const sideOf = function (slot) { return slot[0] === 'j' ? '自' : '相'; };
  const other = function (s) { return s === '自' ? '相' : '自'; };

  /** 全角や似た文字をそろえる */
  function norm(t) {
    return String(t == null ? '' : t)
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[\/⁄∕]/g, '／')
      .replace(/[ｘ✕✖]/g, 'X')
      .trim();
  }
  function normFirst(t) {
    t = norm(t);
    if (!t) return '';
    if (/^[○〇◯oO0]$/.test(t)) return '○';
    if (/^[×xX✕✖]$/.test(t)) return '×';
    return '?';
  }

  /** １つのマスの記号を読む（col：P か M） */
  function parseCell(text, col) {
    const raw = String(text == null ? '' : text).trim();
    const out = { raw: raw, rally: 0, fb: '', shot: '', course: '', miss: '', special: '', rm: '', memo: '', ok: true, warn: '', note: '' };
    if (!raw) { out.ok = false; return out; }
    let t = norm(raw).replace(/\s+/g, '');
    let m;
    const notes = [];
    // 記号の前に書いたメモ（例：「オーバーアウト FRm(Bo)」）
    let pre = '';
    if ((m = t.match(/^([^\x21-\x7E]+)([\x21-\x7E].*)$/))) { pre = m[1]; t = m[2]; }
    // 昔の書き方を今の記号に読み替える（FRm→Rm F、2FRm→2Rm F、FRA→RA F、st→sy）
    const t0 = t;
    t = t.replace(/^(\d{0,2})([FB])(2?Rm|RA)/i, '$1$3$2').replace(/^((?:\d{0,2}|2?Rm|RA)[FB]?)st(?![a-z])/i, '$1sy');
    if (t !== t0) notes.push('昔の書き方を読み替えました（' + t0 + ' → ' + t + '）');
    const finish = function () {
      if (pre) out.memo = pre + (out.memo ? ' ' + out.memo : '');
      out.note = notes.join(' ');
      return out;
    };
    if ((m = t.match(/^(SA|RA|DF|NO|NT|Dr|DR|IF)(.*)$/))) {
      out.special = m[1];
      out.memo = m[2];
      // RA には、フォア・バック、打球、コースを続けて書ける（例：RA F AT (X)）
      if (m[1] === 'RA') {
        out.rally = 2;
        const r = m[2].match(/^([FB](?!o))?(sy|Lo|tw|AT|Fo|v|sm|Hv|Lv)?(?:\(([^)]*)\)|(X|／|C|R|L)(?![a-z]))?(.*)$/i);
        if (r) {
          out.fb = (r[1] || '').toUpperCase();
          out.shot = canon(SHOT, r[2]);
          const inner = r[3] != null ? r[3] : (r[4] || '');
          if (inner) {
            const v = canon(COURSE, inner);
            if (v) out.course = v;
            else if (/^st$/i.test(inner)) notes.push('コース「' + inner + '」（ストレート）は左右が分からないので外しました');
            else if (!out.shot && canon(SHOT, inner)) { out.shot = canon(SHOT, inner); notes.push('かっこの中の「' + inner + '」を打球として読みました'); }
            else out.warn = '「' + inner + '」はコースの記号ではありません';
          }
          out.memo = r[5] || '';
        }
      }
      if (col === 'P' && M_ONLY.indexOf(m[1]) >= 0) out.warn = m[1] + ' はミス（M欄）の記号です';
      if (col === 'M' && P_ONLY.indexOf(m[1]) >= 0) out.warn = m[1] + ' はポイント（P欄）の記号です';
      return finish();
    }
    // レシーブミス：Rm（2Rm）のあとに、フォア・バック、打球、ミスの種類を書ける（例：2Rm B tw (N)、Rm(Bo)）
    if ((m = t.match(/^(2Rm|Rm)([FB](?!o))?(sy|Lo|tw|AT|Fo|v|sm|Hv|Lv)?(?:\((N|Bo|Ro|Lo|Ci)\)|(N|Bo|Ro|Lo|Ci)(?![a-z]))?(.*)$/i))) {
      out.rm = /^2/.test(m[1]) ? '2nd' : '1st';
      out.fb = (m[2] || '').toUpperCase();
      out.shot = canon(SHOT, m[3]);
      out.miss = canon(MISS, m[4] || m[5] || '');
      // 「RmLo」は左サイドアウトとして読む（打球のロビングではない）
      if (out.shot === 'Lo' && !out.miss && !m[6]) { out.shot = ''; out.miss = 'Lo'; }
      out.rally = 2;
      out.memo = m[6];
      if (col === 'P') out.warn = 'レシーブミスはM欄の記号です';
      return finish();
    }
    m = t.match(/^(\d{1,2})?([FB](?!o))?(sy|Lo|tw|AT|Fo|v|sm|Hv|Lv)?(?:\(([^)]*)\)|(Bo|Ro|Lo|Ci|X|／|C|R|L|N)(?![a-z]))?(.*)$/i);
    if (m) {
      out.rally = m[1] ? Number(m[1]) : 0;
      out.fb = (m[2] || '').toUpperCase();
      out.shot = canon(SHOT, m[3]);
      const inner = m[4] != null ? m[4] : (m[5] || '');
      if (inner) {
        if (col === 'P') {
          const v = canon(COURSE, inner);
          if (v) out.course = v;
          else if (/^st$/i.test(inner)) notes.push('コース「' + inner + '」（ストレート）は左右が分からないので外しました');
          else out.warn = '「' + inner + '」はコースの記号ではありません';
        } else {
          const v = canon(MISS, inner);
          if (v) out.miss = v; else out.warn = '「' + inner + '」はミスの種類の記号ではありません';
        }
      }
      out.memo = m[6] || '';
      if (!out.rally && !out.fb && !out.shot && !inner) { out.ok = false; out.memo = raw; out.warn = '記号を読み取れません'; return out; }
    }
    return finish();
  }

  /** ポイントカウントを読む。ゲームが決まったときの丸数字（例：④-2、(4)-2、○4-2）も数字として読む */
  function parseCount(t) {
    const u = norm(t).replace(/[⓪①-⑳]/g, function (c) { return c === '⓪' ? '0' : String(c.charCodeAt(0) - 0x2460 + 1); })
      .replace(/[○〇◯]\s*(?=\d)/g, '').replace(/\((\d{1,2})\)/g, '$1');
    const m = u.match(/^(\d{1,2})\s*[-－ー―‐‑−~〜]\s*(\d{1,2})$/);
    return m ? [Number(m[1]), Number(m[2])] : null;
  }

  function slotsFor(type) { return type === 'S' ? ['jA', 'aA'] : SLOTS; }

  function rowEmpty(r, type) {
    if (parseCount(r.count)) return false;
    return !slotsFor(type).some(function (s) { return ['1st', 'P', 'M'].some(function (k) { return norm(r.cells[s + '_' + k]); }); });
  }

  /**
   * 行を試合に組み立てる
   * info：{ type: 'D'|'S', maxG: 5|7|9 }
   * 返り値：{ games, rowsOut: [{key, flags, point, gameNo, score}], flags, gameCount }
   */
  function build(rows, info) {
    const type = info.type, maxG = Number(info.maxG) || 7, winG = (maxG + 1) / 2;
    const slots = slotsFor(type);
    const games = [];
    const rowsOut = [];
    const won = { '自': 0, '相': 0 };
    let g = null, finished = false;
    const newGame = function () {
      const final = won['自'] === winG - 1 && won['相'] === winG - 1;
      g = { n: games.length + 1, final: final, target: final ? 7 : 4, serveSide: '', order: { '自': [], '相': [] }, points: [], done: false, sc: { '自': 0, '相': 0 } };
      games.push(g);
    };
    rows.forEach(function (r) {
      const out = { key: r.sheet + ':' + r.line, sheet: r.sheet, line: r.line, flags: [], point: null, gameNo: 0, score: '' };
      rowsOut.push(out);
      if (r.sep || rowEmpty(r, type)) { out.empty = true; return; }
      const flag = function (code, msg, level) { out.flags.push({ code: code, msg: msg, level: level || 'warn' }); };
      if (finished) { flag('after_end', '試合が終わったあとに記入があります', 'error'); return; }
      if (!g || g.done) newGame();

      // サーバーと1st
      let server = '', first = true;
      const firsts = slots.filter(function (s) { return norm(r.cells[s + '_1st']); });
      if (firsts.length > 1) flag('multi_first', '1st欄に２人分の記入があります', 'error');
      if (firsts.length) {
        server = firsts[0];
        const f = normFirst(r.cells[server + '_1st']);
        if (f === '?') flag('first_unknown', '1st欄の「' + norm(r.cells[server + '_1st']) + '」を○×として読めません', 'error');
        first = f !== '×';
      } else {
        // 書かれていないとき：同じゲームで直前のサーバーが１本だけ打っていれば同じ人
        const pts = g.points;
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        if (last && last.server && (!prev || prev.server !== last.server) && type !== 'S') { server = last.server; flag('first_guess', '1st欄が空なので、サーバーを ' + LABEL[server] + '、1stは○として扱いました'); }
        else if (last && last.server && type === 'S' && !g.final) { server = last.server; flag('first_guess', '1st欄が空なので、サーバーを ' + LABEL[server] + '、1stは○として扱いました'); }
        else flag('server_unknown', 'サーバーが分かりません（1st欄が空）', 'error');
      }

      // 記号
      const marks = [];
      slots.forEach(function (s) {
        ['P', 'M'].forEach(function (c) {
          const t = r.cells[s + '_' + c];
          if (norm(t)) marks.push({ slot: s, col: c, cell: parseCell(t, c) });
        });
      });
      const cnt = parseCount(r.count);
      let winner = '';
      // 記号のない文字だけのマス（メモ）は、もう１つの記号のメモとして扱う
      if (marks.length > 1) {
        const memoOnly = (x) => !x.cell.ok && /^[^\x21-\x7E]+$/.test(norm(x.cell.raw).replace(/\s+/g, ''));
        const real = marks.filter((x) => !memoOnly(x)), memos = marks.filter(memoOnly);
        if (real.length === 1 && memos.length) {
          const txt = memos.map((x) => x.cell.raw).join(' ');
          real[0].cell.memo = txt + (real[0].cell.memo ? ' ' + real[0].cell.memo : '');
          flag('memo_moved', '「' + txt + '」は ' + LABEL[real[0].slot] + ' ' + real[0].col + '欄の記号のメモとして扱いました', 'info');
          marks.length = 0; marks.push(real[0]);
        }
      }
      if (marks.length > 1) flag('multi_mark', '記号が２か所以上にあります', 'error');
      const mk = marks[0];
      if (mk) {
        winner = mk.col === 'P' ? sideOf(mk.slot) : other(sideOf(mk.slot));
        if (!mk.cell.ok) flag('unreadable', LABEL[mk.slot] + ' ' + mk.col + '欄：' + (mk.cell.warn || '記号を読み取れません'), 'error');
        else if (mk.cell.warn) flag('symbol', LABEL[mk.slot] + ' ' + mk.col + '欄：' + mk.cell.warn, 'error');
        if (mk.cell.note) flag('note', mk.cell.note, 'info');
      } else if (cnt) {
        // 記号なし：カウントの増えた方
        const dj = cnt[0] - g.sc['自'], da = cnt[1] - g.sc['相'];
        if (dj === 1 && da === 0) winner = '自'; else if (da === 1 && dj === 0) winner = '相';
        if (winner) flag('bare', '記号がないので、ポイントカウントから ' + winner + ' の得点としました', 'info');
      }
      if (!winner) { flag('no_winner', 'どちらの得点か分かりません', 'error'); return; }

      // 記号と立場の食い違い
      if (mk && mk.cell.ok) {
        const c = mk.cell;
        if (server) {
          const serveSide = sideOf(server);
          if (c.special === 'SA' && mk.slot !== server) flag('sa', 'SA（サービスエース）はサーバーの記号ですが、サーバーは ' + LABEL[server] + ' です');
          if (c.special === 'DF' && mk.slot !== server) flag('df', 'DFはサーバーの記号ですが、サーバーは ' + LABEL[server] + ' です');
          if ((c.special === 'RA' || c.rm) && sideOf(mk.slot) === serveSide) flag('recv', (c.rm ? 'レシーブミス' : 'RA') + 'はレシーブ側の記号ですが、' + LABEL[mk.slot] + ' はサーブ側です');
          if (c.rm === '2nd' && first) flag('rm2', '2Rm（セカンドレシーブミス）ですが、1st欄は○です');
          if (c.rm === '1st' && !first) flag('rm1', 'Rm（1stのレシーブミス）ですが、1st欄は×です。2Rmかもしれません');
        }
        if (c.special === 'DF') first = false;
      }

      if (!g.serveSide && server) g.serveSide = sideOf(server);
      if (server && g.order[sideOf(server)].indexOf(server) < 0) g.order[sideOf(server)].push(server);
      const c = mk && mk.cell ? mk.cell : {};
      const p = {
        slot: mk ? mk.slot : '', col: mk ? mk.col : '', winner: winner, server: server, first: first,
        rally: c.rally || '', fb: c.fb || '', shot: c.shot || '', course: c.course || '', miss: c.miss || '', special: c.special || '', rm: c.rm || '',
        memo: c.memo || '', raw: mk ? mk.cell.raw : '', at: ''
      };
      g.points.push(p);
      g.sc[winner]++;
      out.point = p; out.gameNo = g.n; out.score = g.sc['自'] + '-' + g.sc['相'];
      if (cnt && (cnt[0] !== g.sc['自'] || cnt[1] !== g.sc['相'])) {
        flag('count', 'ポイントカウント「' + norm(r.count) + '」と記号から数えたスコア「' + out.score + '」が合いません', 'error');
        // 書かれたカウントが１ポイント分の進み方なら、次の行からはそのカウントに合わせる（間違いが後ろの行に広がらないように）
        const before = g.sc['自'] + g.sc['相'] - 1;
        if (cnt[0] + cnt[1] === before + 1) { g.sc['自'] = cnt[0]; g.sc['相'] = cnt[1]; }
      }
      // ゲームの終わり
      const a = g.sc['自'], b = g.sc['相'], T = g.target;
      if ((a >= T || b >= T) && Math.abs(a - b) >= 2) {
        g.done = true;
        won[a > b ? '自' : '相']++;
        if (won['自'] === winG || won['相'] === winG) finished = true;
      }
    });

    const flags = [];
    if (g && !g.done) flags.push({ code: 'game_open', msg: '第' + g.n + 'ゲームが終わっていません（' + g.sc['自'] + '-' + g.sc['相'] + '）', level: 'error' });
    else if (!finished && games.length) flags.push({ code: 'match_open', msg: '試合が終わっていません（ゲームカウント ' + won['自'] + '-' + won['相'] + '）', level: 'error' });
    // サーブの順番をそろえる（片方しか分からないときはパートナーを足す）
    const partner = { jA: 'jB', jB: 'jA', aA: 'aB', aB: 'aA' };
    games.forEach(function (gm) {
      ['自', '相'].forEach(function (sd) {
        const o = gm.order[sd];
        if (type === 'S') { gm.order[sd] = [sd === '自' ? 'jA' : 'aA']; return; }
        if (o.length === 1) o.push(partner[o[0]]);
        if (!o.length) gm.order[sd] = sd === '自' ? ['jA', 'jB'] : ['aA', 'aB'];
      });
      if (!gm.serveSide) gm.serveSide = '自';
    });
    return {
      games: games.map(function (gm) { return { n: gm.n, final: gm.final, serveSide: gm.serveSide, order: gm.order, points: gm.points, done: gm.done }; }),
      rowsOut: rowsOut, flags: flags, gameCount: won['自'] + '-' + won['相'], finished: finished
    };
  }

  /** 読み取った「まとめ」と、記号から数えた合計を比べる */
  function compareSummary(summary, built, type) {
    if (!summary) return [];
    const out = [];
    const tally = {};
    slotsFor(type).forEach(function (s) { tally[s] = { P: 0, M: 0, o: 0, x: 0 }; });
    built.games.forEach(function (g) {
      g.points.forEach(function (p) {
        if (p.slot && tally[p.slot]) tally[p.slot][p.col]++;
        if (p.server && tally[p.server]) tally[p.server][p.first ? 'o' : 'x']++;
      });
    });
    const num = function (v) { const n = parseInt(norm(v), 10); return isNaN(n) ? null : n; };
    slotsFor(type).forEach(function (s) {
      const sm = summary[s] || {};
      [['P', 'P'], ['M', 'M'], ['o', '1st○'], ['x', '1st×']].forEach(function (k) {
        const v = num(sm[k[0]]);
        if (v != null && v !== tally[s][k[0]]) out.push(LABEL[s] + ' の「まとめ」の ' + k[1] + ' は ' + v + ' 回ですが、記号から数えると ' + tally[s][k[0]] + ' 回です');
      });
    });
    const gc = parseCount(summary.gameCount);
    if (gc && gc.join('-') !== built.gameCount) out.push('「まとめ」のゲームカウントは ' + gc.join('-') + ' ですが、記号から数えると ' + built.gameCount + ' です');
    return out;
  }

  return { parseCell: parseCell, parseCount: parseCount, build: build, compareSummary: compareSummary, norm: norm, normFirst: normFirst, SLOTS: SLOTS, LABEL: LABEL, slotsFor: slotsFor };
})();
if (typeof module !== 'undefined') module.exports = PAPER;
