// 選抜用スコアシステム 分析の部品（画面から切り離して、ほかのシステムからも使えるようにする）
// 使い方：const db = STA.build(rawData, master);  const res = STA.analyze(db, subject, filter);
const STA = (function () {
  const SHOTS = [['sy', 'シュート'], ['Lo', 'ロビング'], ['tw', 'ツイスト'], ['AT', 'アタック'], ['Fo', 'フォロー'], ['v', 'ボレー'], ['Hv', 'ハイボレー'], ['Lv', 'ローボレー'], ['sm', 'スマッシュ']];
  const COURSES = [['X', 'クロス'], ['／', '逆クロス'], ['C', 'センター'], ['R', '右ストレート'], ['L', '左ストレート']];
  const MISSES = [['N', 'ネット'], ['Bo', 'バックアウト'], ['Ro', '右サイドアウト'], ['Lo', '左サイドアウト'], ['Ci', 'チップ']];
  const FOULS = [['DF', 'ダブルフォルト'], ['NO', 'ネットオーバー'], ['NT', 'ネットタッチ'], ['Dr', 'ドリブル'], ['DR', 'ダイレクト'], ['IF', 'インターフェア']];
  const FORMS = ['雁行陣', '守備型並行陣', '攻撃型並行陣'];
  const RALLY = [['s', '短い（1〜4本）', 1, 4], ['m', '中くらい（5〜10本）', 5, 10], ['l', '長い（11本〜）', 11, 999]];
  /** ラリー本数（数字、またはスマホ入力の「1-4」「5-10」「11-」）から区切りを決める */
  function bandOf(v) {
    const t = String(v == null ? '' : v).trim();
    if (!t) return '';
    const m = t.match(/^(\d+)-(\d*)$/);
    const n = m ? Number(m[1]) : Number(t);
    if (!(n > 0)) return '';
    const r = RALLY.filter(function (x) { return n >= x[2] && n <= x[3]; })[0];
    return r ? r[0] : '';
  }
  const SLOTS = ['自A', '自B', '相A', '相B'];

  function unpack(p) {
    if (!p) return [];
    if (Array.isArray(p)) return p;
    return p.r.map(function (r) { const o = {}; p.h.forEach(function (h, i) { o[h] = r[i]; }); return o; });
  }
  const other = function (side) { return side === '自' ? '相' : '自'; };
  const normDate = function (d) { return String(d || '').replace(/-/g, '/'); };

  /** GASから受け取ったデータを、分析しやすい形にまとめる */
  function build(raw, master) {
    const players = {};
    ((master && master.players) || []).forEach(function (p) { players[p['選手ID']] = p; });
    const tours = {};
    ((master && master.tournaments) || []).forEach(function (t) { tours[t['大会ID']] = t; });
    const games = {}, points = {};
    unpack(raw.games).forEach(function (g) { (games[g['試合ID']] = games[g['試合ID']] || []).push(g); });
    unpack(raw.points).forEach(function (p) { (points[p['試合ID']] = points[p['試合ID']] || []).push(p); });

    const matches = unpack(raw.matches).filter(function (m) { return m['状態'] !== '入力中'; }).map(function (r) {
      const id = r['試合ID'];
      const single = r['種目'] === 'シングルス';
      const m = {
        id: id, row: r, date: normDate(r['日付']), tourId: r['大会ID'],
        tourName: tours[r['大会ID']] ? tours[r['大会ID']]['大会名'] : (r['大会名'] || ''),
        tourType: tours[r['大会ID']] ? tours[r['大会ID']]['種別'] : '',
        round: r['回戦'] || '', gender: r['性別'] || '', single: single, maxG: Number(r['試合形式']) || 0,
        result: r['結果'], score: r['ゲームカウント'], oppTeam: '', ownForm: r['自_陣形'] || '', oppForm: r['相_陣形'] || '',
        slots: {}, games: [], points: []
      };
      SLOTS.forEach(function (s) {
        const pid = r[s + '_選手ID'];
        if (!pid) return;
        const p = players[pid] || {};
        m.slots[s] = { id: pid, pos: r[s + '_ポジション'] || '', name: p['氏名'] || r[s + '_氏名'] || '', team: p['所属'] || r[s + '_所属'] || '', no: p['番号'] || '' };
      });
      // チーム内の試合：相手側も自チームの名簿の選手
      m.internal = !!(m.slots['相A'] && players[m.slots['相A'].id] && players[m.slots['相A'].id]['区分'] === '選抜');
      m.oppTeam = m.internal ? 'チーム内' : (m.slots['相A'] ? m.slots['相A'].team : '');
      m.games = (games[id] || []).slice().sort(function (a, b) { return Number(a['ゲーム番号']) - Number(b['ゲーム番号']); });
      const finals = {};
      m.games.forEach(function (g) { finals[g['ゲーム番号']] = !!g['ファイナル']; });
      // ゲームごとに、そのポイントの前のスコアを付ける
      const pts = (points[id] || []).slice().sort(function (a, b) {
        return (Number(a['ゲーム番号']) - Number(b['ゲーム番号'])) || (Number(a['ポイント番号']) - Number(b['ポイント番号']));
      });
      let gno = null, j = 0, a = 0;
      pts.forEach(function (p) {
        if (p['ゲーム番号'] !== gno) { gno = p['ゲーム番号']; j = 0; a = 0; }
        const final = !!finals[gno];
        const q = {
          game: Number(gno), no: Number(p['ポイント番号']), final: final, target: final ? 7 : 4,
          server: p['サーバー'], first: p['1st'] === '○', slot: p['選手枠'], col: p['欄'],
          rally: Number(p['ラリー本数']) || 0, band: bandOf(p['ラリー本数']), fb: p['フォアバック'], shot: p['打球'], course: p['コース'], miss: p['ミスの種類'],
          special: p['記号のみ'], rm: p['レシーブミス'], winner: p['得点側'], raw: p['記入どおり'], memo: p['メモ'],
          preJ: j, preA: a
        };
        if (q.winner === '自') j++; else a++;
        m.points.push(q);
      });
      return m;
    });
    matches.sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
    return { matches: matches, players: players, tours: tours };
  }

  /** 対象が、その試合のどちら側のどの枠にいるか */
  function resolve(subject, m) {
    const ids = subject.ids || [];
    const sideSlots = function (side) { return (m.single ? [side + 'A'] : [side + 'A', side + 'B']).filter(function (s) { return m.slots[s]; }); };
    if (subject.kind === 'player') {
      const s = SLOTS.filter(function (s) { return m.slots[s] && m.slots[s].id === ids[0]; })[0];
      return s ? { side: s[0], slots: [s] } : null;
    }
    if (subject.kind === 'pair') {
      if (m.single) return null;
      for (const side of ['自', '相']) {
        const got = sideSlots(side).map(function (s) { return m.slots[s].id; });
        if (got.length === 2 && ids.every(function (id) { return got.indexOf(id) >= 0; })) return { side: side, slots: sideSlots(side) };
      }
      return null;
    }
    if (subject.kind === 'group') {
      let best = null, sides = 0;
      ['自', '相'].forEach(function (side) {
        const ss = sideSlots(side).filter(function (s) { return ids.indexOf(m.slots[s].id) >= 0; });
        if (ss.length) sides++;
        if (ss.length && (!best || ss.length > best.slots.length)) best = { side: side, slots: ss };
      });
      // チーム内の試合で、グループの選手が両側にいるときは数えない
      return m.internal && sides > 1 ? null : best;
    }
    // チーム全体・対戦相手の集計には、チーム内の試合を入れない
    if (m.internal) return null;
    if (subject.kind === 'own') return { side: '自', slots: sideSlots('自') };
    if (subject.kind === 'oppAll') return { side: '相', slots: sideSlots('相') };
    if (subject.kind === 'oppTeam') return m.oppTeam === subject.name ? { side: '相', slots: sideSlots('相') } : null;
    return null;
  }

  /** 期間と絞り込みに合う試合か */
  function passFilter(m, ent, f) {
    f = f || {};
    const per = f.period || { mode: 'all' };
    if (per.mode === 'tours' && (per.tours || []).indexOf(m.tourId) < 0) return false;
    if (per.mode === 'range') {
      if (per.from && m.date < normDate(per.from)) return false;
      if (per.to && m.date > normDate(per.to)) return false;
    }
    if (f.kinds && f.kinds.length && f.kinds.indexOf(m.tourType || '') < 0) return false;
    if (f.type === 'D' && m.single) return false;
    if (f.type === 'S' && !m.single) return false;
    if (f.gender && m.gender !== f.gender) return false;
    if (f.scope === 'ext' && m.internal) return false;
    if (f.scope === 'int' && !m.internal) return false;
    const oppSide = other(ent.side);
    if (f.oppTeam) {
      const t = m.internal ? 'チーム内' : (m.slots[oppSide + 'A'] ? m.slots[oppSide + 'A'].team : '');
      if (t !== f.oppTeam) return false;
    }
    if (f.oppPlayer) {
      const has = [oppSide + 'A', oppSide + 'B'].some(function (s) { return m.slots[s] && m.slots[s].id === f.oppPlayer; });
      if (!has) return false;
    }
    if (f.pos && !ent.slots.every(function (s) { return m.slots[s].pos === f.pos; })) return false;
    if (f.form) {
      const form = ent.side === '自' ? m.ownForm : m.oppForm;
      if (form !== f.form) return false;
    }
    return true;
  }

  const wt = function () { return { w: 0, t: 0 }; };
  const add = function (o, won) { o.t++; if (won) o.w++; };

  /** 対象１つ分の集計 */
  function analyze(db, subject, filter) {
    const st = {
      subject: subject, matches: [], win: 0, lose: 0, abort: 0,
      games: wt(), finals: wt(), points: wt(), sideServe: wt(), sideRecv: wt(), serveFirst: wt(), serveSecond: wt(), recvFirst: wt(), recvSecond: wt(),
      zen: { t: 0, P: 0, M: 0 }, zenBy: {},
      served: 0, firstIn: 0, wonFirst: wt(), wonSecond: wt(), DF: 0, SA: 0, RA: 0, Rm1: 0, Rm2: 0,
      P: 0, M: 0, bare: 0, bareLost: 0, oppMiss: 0, oppP: 0, mateP: 0, mateM: 0,
      shotP: {}, shotM: {}, fbP: { F: 0, B: 0 }, fbM: { F: 0, B: 0 }, course: {}, miss: {}, fouls: {},
      rally: { s: wt(), m: wt(), l: wt(), e: wt(), t: wt() }, rallyKnown: 0, missE: 0, miss34: 0,
      deuce: wt(), gpFor: wt(), gpAgainst: wt(),
      people: {}, forms: {}, oppForms: {}, byTour: {}, tourOrder: []
    };
    db.matches.forEach(function (m) {
      const ent = resolve(subject, m);
      if (!ent || !passFilter(m, ent, filter)) return;
      const side = ent.side, mine = ent.slots;
      const ownWin = m.result === '勝', abort = m.result === '打ち切り';
      const won = abort ? null : (side === '自' ? ownWin : !ownWin);
      st.matches.push({ m: m, side: side, slots: mine, won: won });
      if (abort) st.abort++; else if (won) st.win++; else st.lose++;

      if (!st.byTour[m.tourId]) { st.byTour[m.tourId] = { name: m.tourName || '（大会なし）', date: m.date, win: 0, lose: 0, points: wt(), served: 0, firstIn: 0, P: 0, M: 0 }; st.tourOrder.push(m.tourId); }
      const bt = st.byTour[m.tourId];
      if (won === true) bt.win++; else if (won === false) bt.lose++;

      const form = side === '自' ? m.ownForm : m.oppForm, oform = side === '自' ? m.oppForm : m.ownForm;
      if (!m.single) {
        if (form) { const f = st.forms[form] = st.forms[form] || { win: 0, lose: 0, points: wt() }; if (won === true) f.win++; else if (won === false) f.lose++; }
        if (oform) { const f = st.oppForms[oform] = st.oppForms[oform] || { win: 0, lose: 0, points: wt() }; if (won === true) f.win++; else if (won === false) f.lose++; }
      }

      m.games.forEach(function (g) {
        const taken = g['取得側'];
        if (!taken) return;
        add(st.games, taken === side);
        if (g['ファイナル']) add(st.finals, taken === side);
      });

      mine.forEach(function (s) {
        const id = m.slots[s].id;
        if (!st.people[id]) st.people[id] = { id: id, name: m.slots[s].name, P: 0, M: 0, pos: {} };
        const pp = st.people[id];
        pp.pos[m.slots[s].pos || '―'] = (pp.pos[m.slots[s].pos || '―'] || 0) + 1;
      });

      // その試合の、対象の側の前衛（ダブルスで前衛が１人に決まっているときだけ）
      const zens = m.single ? [] : [side + 'A', side + 'B'].filter(function (s) { return m.slots[s] && m.slots[s].pos === '前衛'; });
      const zenSlot = zens.length === 1 ? zens[0] : '';
      // 前衛の選手ごとの内訳（後衛のレポートで、組んだ前衛ごとの数字を出す）
      let zb = null;
      if (zenSlot) {
        const zid = m.slots[zenSlot].id;
        zb = st.zenBy[zid] = st.zenBy[zid] || { id: zid, name: m.slots[zenSlot].name, n: 0, win: 0, lose: 0, t: 0, P: 0, M: 0 };
        zb.n++;
        if (won === true) zb.win++; else if (won === false) zb.lose++;
      }

      m.points.forEach(function (p) {
        const w = p.winner === side;
        // サーブ・レシーブで決まった・終わったポイント（SA・DF・RA・Rm・2Rm）
        const srv = p.special === 'SA' || p.special === 'DF' || p.special === 'RA' || !!p.rm;
        if (zenSlot) {
          st.zen.t++; zb.t++;
          // 前衛の記号からは除く
          if (p.slot === zenSlot && !srv && p.col === 'P') { st.zen.P++; zb.P++; }
          if (p.slot === zenSlot && !srv && p.col === 'M') { st.zen.M++; zb.M++; }
        }
        add(st.points, w); add(bt.points, w);
        if (form && !m.single) add(st.forms[form].points, w);
        if (oform && !m.single) add(st.oppForms[oform].points, w);
        const serverSide = p.server ? p.server[0] : '';
        if (serverSide === side) { add(st.sideServe, w); add(p.first ? st.serveFirst : st.serveSecond, w); }
        else if (serverSide) { add(st.sideRecv, w); add(p.first ? st.recvFirst : st.recvSecond, w); }

        // 対象の選手がサーブしたポイント
        if (mine.indexOf(p.server) >= 0) {
          st.served++; bt.served++;
          if (p.first) { st.firstIn++; bt.firstIn++; add(st.wonFirst, w); } else add(st.wonSecond, w);
        }
        // 場面
        const a = side === '自' ? p.preJ : p.preA, b = side === '自' ? p.preA : p.preJ, T = p.target;
        if (a >= T - 1 && b >= T - 1 && a === b) add(st.deuce, w);
        if (a >= T - 1 && a - b >= 1) add(st.gpFor, w);
        if (b >= T - 1 && b - a >= 1) add(st.gpAgainst, w);
        // ラリー
        // ラリー（1〜4本は、１・２本目＝サーブ・レシーブで決まったものと、３・４本目に分ける）
        const band = p.band || (srv ? 's' : '');
        if (band) {
          st.rallyKnown++;
          add(st.rally[band], w);
          if (band === 's') {
            const early = srv || (p.rally >= 1 && p.rally <= 2);
            add(early ? st.rally.e : st.rally.t, w);
            if (p.col === 'M' && mine.indexOf(p.slot) >= 0) { if (early) st.missE++; else st.miss34++; }
          }
        }
        // 記号
        if (!p.slot) { if (w) st.bare++; else st.bareLost++; return; }
        if (mine.indexOf(p.slot) >= 0) {
          const pp = st.people[m.slots[p.slot].id];
          if (p.col === 'P') {
            st.P++; bt.P++; pp.P++;
            if (p.special === 'SA') st.SA++;
            if (p.special === 'RA') st.RA++;
            if (p.shot) st.shotP[p.shot] = (st.shotP[p.shot] || 0) + 1;
            if (p.fb) st.fbP[p.fb]++;
            if (p.course) st.course[p.course] = (st.course[p.course] || 0) + 1;
          } else if (p.col === 'M') {
            st.M++; bt.M++; pp.M++;
            if (p.special) st.fouls[p.special] = (st.fouls[p.special] || 0) + 1;
            if (p.special === 'DF') st.DF++;
            if (p.rm === '1st') st.Rm1++;
            if (p.rm === '2nd') st.Rm2++;
            if (p.shot) st.shotM[p.shot] = (st.shotM[p.shot] || 0) + 1;
            if (p.fb) st.fbM[p.fb]++;
            if (p.miss) st.miss[p.miss] = (st.miss[p.miss] || 0) + 1;
          }
        } else if (p.slot[0] === side) {
          // パートナー（対象に入っていない味方）の記号
          if (p.col === 'P') st.mateP++;
          if (p.col === 'M') st.mateM++;
        } else if (p.slot[0] === other(side)) {
          // 相手の記号
          if (p.col === 'M') st.oppMiss++;
          if (p.col === 'P') st.oppP++;
        }
      });
    });
    st.tourOrder.sort(function (x, y) { return st.byTour[x].date < st.byTour[y].date ? -1 : 1; });
    return st;
  }

  // ---------- 表示用 ----------
  function pct(w, t) { return t ? Math.round(w / t * 100) + '%' : '―'; }
  function rate(o) { return o && o.t ? Math.round(o.w / o.t * 100) + '%（' + o.w + '/' + o.t + '）' : '―'; }
  function ratio(w, t) { return t ? Math.round(w / t * 100) + '%（' + w + '/' + t + '）' : '―'; }

  /** 比較表の行（どの対象でも同じ指標） */
  const ROWS = [
    ['試合', null],
    ['試合数', function (s) { return String(s.matches.length); }],
    ['勝敗', function (s) { return s.win + '勝' + s.lose + '敗' + (s.abort ? '（打ち切り' + s.abort + '）' : ''); }],
    ['勝率', function (s) { return ratio(s.win, s.win + s.lose); }],
    ['ゲーム取得率', function (s) { return rate(s.games); }],
    ['ファイナルゲームの勝率', function (s) { return rate(s.finals); }],
    ['ポイント', null],
    ['ポイント取得率', function (s) { return rate(s.points); }],
    ['サーブ側のとき', function (s) { return rate(s.sideServe); }],
    ['レシーブ側のとき', function (s) { return rate(s.sideRecv); }],
    ['サーブ・レシーブ別の得点率', null],
    ['①1stサービス時の得点率（攻め）', function (s) { return rate(s.serveFirst); }],
    ['②2ndサービス時の得点率（守り）', function (s) { return rate(s.serveSecond); }],
    ['③1stレシーブ時の得点率（守り）', function (s) { return rate(s.recvFirst); }],
    ['④2ndレシーブ時の得点率（攻め）', function (s) { return rate(s.recvSecond); }],
    ['前衛（ペアの前衛の欄の記号。サーブ・レシーブで決まったポイントは除く）', null],
    ['前衛率', function (s) { return ratio(s.zen.P + s.zen.M, s.zen.t); }],
    ['前衛得点率', function (s) { return ratio(s.zen.P, s.zen.P + s.zen.M); }],
    ['サーブ（対象の選手が打ったもの）', null],
    ['1stサーブが入った割合', function (s) { return ratio(s.firstIn, s.served); }],
    ['1stが入ったときの得点率', function (s) { return rate(s.wonFirst); }],
    ['2ndのときの得点率', function (s) { return rate(s.wonSecond); }],
    ['ダブルフォルト', function (s) { return String(s.DF); }],
    ['サービスエース（SA）', function (s) { return String(s.SA); }],
    ['レシーブ', null],
    ['レシーブエース（RA）', function (s) { return String(s.RA); }],
    ['レシーブミス（Rm）', function (s) { return String(s.Rm1); }],
    ['セカンドレシーブミス（2Rm）', function (s) { return String(s.Rm2); }],
    ['決め球とミス', null],
    ['決め球（P）', function (s) { return String(s.P); }],
    ['ミス（M）', function (s) { return String(s.M); }],
    ['P−M', function (s) { const d = s.P - s.M; return (d > 0 ? '+' : '') + d; }],
    ['１試合あたりのP', function (s) { return s.matches.length ? (s.P / s.matches.length).toFixed(1) : '―'; }],
    ['１試合あたりのM', function (s) { return s.matches.length ? (s.M / s.matches.length).toFixed(1) : '―'; }],
    ['場面', null],
    ['デュースでの取得率', function (s) { return rate(s.deuce); }],
    ['ゲームポイントを握ったとき', function (s) { return rate(s.gpFor); }],
    ['ゲームポイントを握られたとき', function (s) { return rate(s.gpAgainst); }],
    ['ラリーの長さ別の取得率（本数を記入したポイントのみ）', null],
    ['短い（1〜4本）', function (s) { return rate(s.rally.s); }],
    ['　１・２本目（サーブ・レシーブで決まった）', function (s) { return rate(s.rally.e); }],
    ['　３・４本目', function (s) { return rate(s.rally.t); }],
    ['中くらい（5〜10本）', function (s) { return rate(s.rally.m); }],
    ['長い（11本〜）', function (s) { return rate(s.rally.l); }],
    ['ミスの数：１・２本目（サーブ・レシーブ）', function (s) { return String(s.missE); }],
    ['ミスの数：３・４本目', function (s) { return String(s.miss34); }]
  ];

  /** 内訳の表：[見出し, [[記号, 名前, 対象ごとの値を返す関数]]] */
  function breakdowns() {
    return [
      ['打球別の決め球（P）とミス（M）', SHOTS.map(function (x) { return [x[0], x[1], function (s) { return (s.shotP[x[0]] || 0) + ' / ' + (s.shotM[x[0]] || 0); }]; }).concat([
        ['F', 'フォア', function (s) { return s.fbP.F + ' / ' + s.fbM.F; }], ['B', 'バック', function (s) { return s.fbP.B + ' / ' + s.fbM.B; }]])],
      ['決め球のコース', COURSES.map(function (x) { return [x[0], x[1], function (s) { const n = s.course[x[0]] || 0, t = Object.keys(s.course).reduce(function (a, k) { return a + s.course[k]; }, 0); return n + (t ? '（' + Math.round(n / t * 100) + '%）' : ''); }]; })],
      ['ミスの種類', MISSES.map(function (x) { return [x[0], x[1], function (s) { return String(s.miss[x[0]] || 0); }]; })],
      ['反則など（M欄の記号だけのもの）', FOULS.map(function (x) { return [x[0], x[1], function (s) { return String(s.fouls[x[0]] || 0); }]; })]
    ];
  }

  return {
    build: build, analyze: analyze, resolve: resolve, unpack: unpack,
    pct: pct, rate: rate, ratio: ratio, ROWS: ROWS, breakdowns: breakdowns,
    SHOTS: SHOTS, COURSES: COURSES, MISSES: MISSES, FOULS: FOULS, FORMS: FORMS, RALLY: RALLY
  };
})();
if (typeof module !== 'undefined') module.exports = STA;
