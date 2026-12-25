// 選抜用スコアシステム 団体戦の部品
// 団体戦の試合は、「回戦」に「岩手ブルー ２の③」（２つ目の対戦の３試合目）の形で入れておく。シートの列は増やさない
const TIE = (function () {
  const zen = (n) => n >= 0 && n < 10 ? String.fromCharCode(0xFF10 + Number(n)) : String(n);
  const circ = (n) => n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + Number(n) - 1) : '（' + n + '）';
  /** 岩手ブルー・岩手レッド。どちらでもなければ空 */
  function teamOf(s) {
    s = String(s || '').normalize('NFKC');
    if (/ブル|blue|青/i.test(s)) return '岩手ブルー';
    if (/レッ|red|赤/i.test(s)) return '岩手レッド';
    return '';
  }
  /** 「岩手ブルー ２の③」「2の3」「２③」を読む。団体戦の書き方でなければ null */
  function parse(round) {
    const s = String(round || '').replace(/[\u2460-\u2473]/g, (c) => '<' + (c.charCodeAt(0) - 0x245F) + '>').normalize('NFKC').replace(/\s/g, '');
    const m = s.match(/^(岩手ブルー|岩手レッド|岩手)?(?:団体戦?)?第?(\d{1,2})(?:[のノ之]第?[<(]?(\d{1,2})[>)]?|<(\d{1,2})>)(?:試合目?)?$/);
    if (!m) return null;
    const tie = Number(m[2]), no = Number(m[3] || m[4]);
    return tie >= 1 && tie <= 20 && no >= 1 && no <= 20 ? { team: m[1] || '', tie, no } : null;
  }
  const format = (t) => t.team + ' ' + zen(t.tie) + 'の' + circ(t.no);
  /** その大会で選べるチーム。四県対抗は２チームで出る */
  const teams = (tourName) => /四県/.test(tourName || '') ? ['岩手ブルー', '岩手レッド'] : ['岩手', '岩手ブルー', '岩手レッド'];
  /** ２点先取で③を行わないことがある大会 */
  const stopsAtTwo = (tourName) => /都道府県対抗/.test(tourName || '');
  /** 公式戦に数えるか：大会の種別が公式戦で、団体戦なら①〜③だけ */
  const official = (type, round, internal) => { if (type !== '公式戦' || internal) return false; const t = parse(round); return !t || t.no <= 3; };
  const normDate = (d) => String(d || '').replace(/-/g, '/');
  /** 取ったゲームが多い方を○数字にする */
  function scoreText(score, result) {
    const p = String(score || '').split('-').map(Number);
    if (p.length !== 2 || isNaN(p[0]) || isNaN(p[1])) return String(score || '');
    if (result === '打ち切り' || p[0] === p[1]) return zen(p[0]) + '－' + zen(p[1]);
    return p[0] > p[1] ? circ(p[0]) + '－' + zen(p[1]) : zen(p[0]) + '－' + circ(p[1]);
  }

  /** 記録済みの試合と、入力中の試合のうち、団体戦の分 */
  async function load(tourId) {
    const got = await Promise.all([api('listMatches', { tournamentId: tourId }), api('listProgress')]);
    const o = [];
    got[0].forEach((r) => {
      const t = parse(r['回戦']);
      if (t) o.push({ id: r['試合ID'], team: t.team, tie: t.tie, no: t.no, gender: r['性別'], date: normDate(r['日付']), own: [r['自A_氏名'], r['自B_氏名']].filter(Boolean), opp: [r['相A_氏名'], r['相B_氏名']].filter(Boolean),
        oppTeam: r['相A_所属'] || '', ids: [r['自A_選手ID'], r['自B_選手ID']].filter(Boolean), score: r['ゲームカウント'], result: r['結果'], src: r['入力元'], by: r['記録者'], live: false });
    });
    got[1].forEach((p) => {
      const t = parse(p.round);
      if (t && p.tournamentId === tourId && !o.some((x) => x.id === p.id)) o.push({ id: p.id, team: t.team, tie: t.tie, no: t.no, gender: p.gender, date: normDate(p.date), own: p.own || [], opp: [], oppTeam: p.oppTeam || '', ids: p.ids || [], score: '', result: '', src: 'スマホ', by: p.scorer, live: true });
    });
    return o;
  }
  const same = (x, t, gender, date) => x.team === t.team && x.tie === t.tie && x.gender === gender && x.date === normDate(date);
  /** ①〜③の勝ち負け。３つとも終わったか、２勝（２敗）したかも分かる */
  function count(list) {
    const c = { win: 0, lose: 0, has: {} };
    list.forEach((x) => { c.has[x.no] = (c.has[x.no] || 0) + 1; if (x.no > 3 || x.live) return; if (x.result === '勝') c.win++; else if (x.result !== '打ち切り') c.lose++; });
    return c;
  }
  /** 次に入れる試合の案。no が 0 のときは、対戦が終わっているので選んでもらう */
  function suggest(all, team, gender, date, tourName) {
    const mine = all.filter((x) => x.team === team && x.gender === gender && x.date === normDate(date));
    if (!mine.length) return { team, tie: 1, no: 1, oppTeam: '' };
    const tie = Math.max.apply(null, mine.map((x) => x.tie)), now = mine.filter((x) => x.tie === tie), c = count(now);
    let no = 1; while (c.has[no]) no++;
    const over = no > 3 || (stopsAtTwo(tourName) && (c.win >= 2 || c.lose >= 2));
    return { team, tie, no: over ? 0 : no, oppTeam: (now.filter((x) => x.oppTeam)[0] || {}).oppTeam || '', next: no };
  }

  /**
   * 試合の準備の画面に「試合の種類」と団体戦の欄を付ける。
   * ctx：setup（共有の設定）, tour(), date(), redraw(), brief（用紙の取り込みで使う短い表示）
   */
  function mount(host, ctx) {
    const setup = ctx.setup, el = (id) => document.getElementById(id);
    Object.assign(setup, { kind: 'solo', tie: { team: '', tie: 1, no: 1 }, compact: false });
    let all = [], loaded = '', touched = false;
    const home = el('sOppTeamBox').parentNode, mark = el('sOppTeamBox').nextSibling;
    host.innerHTML = '<div class="stack">' +
      '<div id="tKindBox"><span class="label">試合の種類</span><div class="seg" id="sKind" style="grid-template-columns:repeat(2,minmax(0,1fr))"><button data-v="solo" class="on">個人戦・そのほか</button><button data-v="team">団体戦</button></div></div>' +
      '<div class="card stack hidden" id="tCard" style="border:2px solid var(--own)"><div><span class="label">チーム</span><div class="seg" id="tTeams"></div></div>' +
      '<div class="tierow"><div id="tOppSlot"></div><div><span class="label">何番目の対戦</span><div class="tiestep"><button class="icon-btn" id="tDown" aria-label="１つ前の対戦">−</button><b id="tTie"></b><button class="icon-btn" id="tUp" aria-label="１つ後の対戦">＋</button></div></div></div>' +
      '<div><span class="label">何試合目</span><div class="seg tienos" id="tNos"></div><div class="muted" style="margin-top:6px">④からは練習試合扱い。チームの勝敗に入れません。</div></div></div>' +
      '<div class="card stack hidden" id="tCompact" style="border:2px solid var(--own)"></div><div class="hidden" id="tNextBox"></div></div>';
    const name = () => (ctx.tour() || {})['大会名'] || '';
    const here = () => all.filter((x) => same(x, setup.tie, setup.gender, ctx.date()));

    function draw() {
      const team = setup.kind === 'team', t = setup.tie, comp = team && setup.compact, list = team ? here() : [], c = count(list);
      document.querySelectorAll('#sKind button').forEach((b) => b.classList.toggle('on', b.dataset.v === setup.kind));
      if (team) el('tOppSlot').appendChild(el('sOppTeamBox')); else home.insertBefore(el('sOppTeamBox'), mark);
      el('tKindBox').classList.toggle('hidden', comp && !ctx.brief);
      el('tCard').classList.toggle('hidden', !team || comp);
      el('tCompact').classList.toggle('hidden', !comp);
      el('sRoundBox').classList.toggle('hidden', team);
      el('sScopeBox').classList.toggle('hidden', team); el('sOppTitle').classList.toggle('hidden', !team);
      (ctx.hide || []).forEach((id) => el(id).classList.toggle('hidden', comp));
      if (!team) { el('tNextBox').classList.add('hidden'); return; }
      const ts = teams(name());
      if (t.team && ts.indexOf(t.team) < 0) t.team = '';
      el('tTeams').style.gridTemplateColumns = ts.length === 2 ? 'repeat(2,minmax(0,1fr))' : '.7fr 1fr 1fr';
      el('tTeams').innerHTML = ts.map((x) => '<button data-v="' + x + '" class="' + (x === t.team ? 'on' : '') + '">' + x + '</button>').join('');
      el('tTeams').querySelectorAll('button').forEach((b) => { b.onclick = () => { t.team = b.dataset.v; propose(); draw(); ctx.redraw(); }; });
      el('tTie').textContent = zen(t.tie);
      el('tNos').innerHTML = [1, 2, 3, 4].map((n) => '<button data-n="' + n + '" class="' + (t.no === n ? 'on' : '') + (c.has[n] ? ' used' : '') + '" aria-label="' + zen(n) + '試合目' + (c.has[n] ? '（入力済み）' : '') + '">' + circ(n) + '</button>' + (n === 3 ? '<span></span>' : '')).join('') +
        '<button data-n="5" class="' + (t.no >= 5 ? 'on' : '') + '" aria-label="５試合目から">' + (t.no >= 5 ? circ(t.no) : circ(5) + '〜') + '</button>';
      el('tNos').querySelectorAll('button').forEach((b) => { b.onclick = () => { const n = Number(b.dataset.n); touched = true; t.no = n < 5 ? n : t.no >= 5 && t.no < 20 ? t.no + 1 : 5; draw(); ctx.redraw(); }; });
      if (comp) compact(list, c);
      el('tNextBox').classList.toggle('hidden', !comp || !!ctx.brief);
    }
    function compact(list, c) {
      const t = setup.tie, opp = el('sOppTeam').value.trim(), at = (n) => list.filter((x) => x.no === n)[0];
      const head = '<div class="tiehead"><div style="min-width:0">' + (ctx.brief ? '<div style="font-size:12px;font-weight:700;color:var(--own)">団体戦</div>' : '') + '<div style="font-size:18px;font-weight:700">' + esc(t.team) + ' 対 ' + esc(opp || '（相手チーム名なし）') + '</div>' +
        (ctx.brief ? '<div>' + zen(t.tie) + 'つ目の対戦の<b>' + circ(t.no) + '</b>' + (t.no > 3 ? '（練習試合扱い）' : '') + '</div>' : '<div class="muted">' + esc([name(), setup.gender, zen(setup.maxG) + 'ゲーム', zen(t.tie) + 'つ目の対戦'].join('　')) + '</div>') + '</div><button class="btn small" id="tFix">直す</button></div>';
      if (ctx.brief) {
        const got = Object.keys(c.has).map(Number).sort((a, b) => a - b).filter((n) => n !== t.no).map(circ).join('');
        el('tCompact').innerHTML = head + '<div class="muted">' + (got ? 'この対戦は、' + got + 'が入っています。' : 'この対戦の、はじめての記録です。') + '</div>';
      } else {
        const nos = [1, 2, 3].concat(list.map((x) => x.no).filter((n) => n > 3), t.no > 3 ? [t.no] : []).filter((n, i, a) => a.indexOf(n) === i).sort((a, b) => a - b);
        const row = (n) => {
          const x = at(n), cur = n === t.no;
          const main = x ? esc(x.own.join('・')) + (x.live ? '' : '　<span class="num">' + esc(scoreText(x.score, x.result)) + '</span>　' + (x.result === '打ち切り' ? '打切' : x.result === '勝' ? '勝' : '負')) : cur ? 'この試合' : 'まだ';
          const sub = x ? (x.live ? esc(x.by || 'ほかの人') + 'のスマホで入力中' : '記録済み') : cur ? '選手を選ぶと始められます' + (n > 3 ? '（練習試合扱い）' : '') : '';
          return '<div class="tieslot' + (cur ? ' cur' : '') + '"><b>' + circ(n) + '</b><div><div style="font-weight:700;font-size:14px">' + main + '</div>' + (sub ? '<div class="muted" style="font-size:12px">' + sub + '</div>' : '') + '</div></div>';
        };
        el('tCompact').innerHTML = head + nos.map(row).join('') + (t.no ? '' : '<div style="font-weight:700">' + (loaded ? 'この対戦は終わりました。次はどちらですか。' : '記録を確かめています…') + '</div>');
        el('tNextBox').innerHTML = '<div class="stack"><button class="btn' + (t.no ? '' : ' main') + '" id="tNext">' + (t.no ? 'この対戦は終わり。次の対戦へ' : '次の対戦へ') + '</button>' + (t.no ? '' : '<button class="btn" id="tMore">同じ相手と、練習試合扱いで続ける</button>') + '</div>';
        el('tNext').onclick = () => { setup.tie = { team: t.team, tie: t.tie + 1, no: 1 }; touched = true; setup.compact = false; el('sOppTeam').value = ''; draw(); ctx.redraw(); el('sOppTeam').focus(); };
        if (el('tMore')) el('tMore').onclick = () => { let n = 4; while (c.has[n]) n++; t.no = n; touched = true; draw(); ctx.redraw(); };
      }
      el('tFix').onclick = () => { setup.compact = false; if (!t.no) t.no = 1; draw(); ctx.redraw(); };
    }
    /** 記録済みの試合から、対戦と番号の案を入れる */
    function propose(keepTie) {
      const t = setup.tie;
      if (!t.team) return;
      if (keepTie) {
        const c = count(here()); let n = 1; while (c.has[n]) n++;
        t.no = n > 3 || (stopsAtTwo(name()) && (c.win >= 2 || c.lose >= 2)) ? 0 : n;
        return;
      }
      const s = suggest(all, t.team, setup.gender, ctx.date(), name());
      if (s.no) { t.tie = s.tie; t.no = s.no; if (s.oppTeam) el('sOppTeam').value = s.oppTeam; }
      else { t.tie = s.tie + 1; t.no = 1; el('sOppTeam').value = ''; }
    }
    async function refresh(force) {
      const tour = ctx.tour(); if (!tour) return;
      if (loaded === tour['大会ID'] && !force) return;
      all = await load(tour['大会ID']); loaded = tour['大会ID'];
    }
    async function update() {
      if (setup.kind !== 'team') return;
      try { await refresh(true); } catch (e) { if (setup.compact && !setup.tie.no) { setup.compact = false; setup.tie.no = 1; draw(); } return; }
      if (!touched && !ctx.brief) propose(setup.compact);
      draw(); ctx.redraw();
    }
    document.querySelectorAll('#sKind button').forEach((b) => { b.onclick = () => {
      if (setup.kind === b.dataset.v) return;
      setup.kind = b.dataset.v; setup.compact = false; touched = false;
      if (setup.kind === 'team') { setup.internal = false; setup.type = 'D'; setup.maxG = '5'; ctx.sync(); const ts = teams(name()); if (ts.length > 2 && !setup.tie.team) setup.tie.team = '岩手'; }
      draw(); ctx.redraw(); update();
    }; });
    el('tDown').onclick = () => { if (setup.tie.tie > 1) { setup.tie.tie--; touched = true; draw(); ctx.redraw(); } };
    el('tUp').onclick = () => { if (setup.tie.tie < 20) { setup.tie.tie++; touched = true; draw(); ctx.redraw(); } };
    return {
      draw, update, reset: () => { touched = false; },
      set: (o) => { Object.assign(setup, { kind: 'team', compact: !!o.compact, internal: false }); setup.tie = { team: o.team, tie: o.tie, no: o.no }; touched = !!o.fixed; draw(); },
      solo: () => { setup.kind = 'solo'; setup.compact = false; draw(); },
      /** 同じ対戦の①〜③に、もう出ている選手（①〜③を入れるときだけ） */
      busy: () => setup.kind === 'team' && setup.tie.no >= 1 && setup.tie.no <= 3 ? [].concat.apply([], here().filter((x) => x.no <= 3 && x.no !== setup.tie.no).map((x) => x.ids)) : [],
      /** 入力の確認。よければ空文字 */
      check: () => { if (setup.kind !== 'team') return ''; if (!setup.tie.team) return 'チーム（岩手ブルー／岩手レッド）を選んでください'; if (!setup.tie.no) return '次の対戦へ進むか、続けるかを選んでください'; return ''; },
      round: () => format(setup.tie),
      /** 同じ番号の試合がもう入っていれば返す。通信できないときは null */
      clash: async () => { try { await refresh(true); } catch (e) { return null; } return here().filter((x) => x.no === setup.tie.no)[0] || null; }
    };
  }
  return { zen, circ, teamOf, parse, format, teams, stopsAtTwo, official, scoreText, load, count, suggest, same, mount };
})();
