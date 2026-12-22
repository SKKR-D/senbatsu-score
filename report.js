// 分析結果を表にする部品（分析画面と大会ダッシュボードで共用）
const REP = (function () {
  const team = function () { return localStorage.getItem(TEAM_KEY) || '自チーム'; };

  /** データを読み込む（マスターと試合・ポイント） */
  async function load() {
    const [mr, raw] = await Promise.all([api('master'), api('analysisData')]);
    const master = mr.data || mr;
    if (master.team) localStorage.setItem(TEAM_KEY, master.team);
    localStorage.setItem('stsc_master', JSON.stringify(master));
    return { master: master, db: STA.build(raw, master) };
  }

  function th(subjects) {
    return '<thead><tr><th></th>' + subjects.map(function (s) { return '<th class="n">' + esc(s.label) + '</th>'; }).join('') + '</tr></thead>';
  }

  /** 比較表（対象を横に並べる） */
  function compare(stats) {
    const subs = stats.map(function (s) { return s.subject; });
    let h = '<div class="tablebox"><table class="tbl cmp">' + th(subs) + '<tbody>';
    STA.ROWS.forEach(function (r) {
      if (!r[1]) { h += '<tr class="sec"><td colspan="' + (subs.length + 1) + '">' + esc(r[0]) + '</td></tr>'; return; }
      h += '<tr><td>' + esc(r[0]) + '</td>' + stats.map(function (s) { return '<td class="n">' + esc(r[1](s)) + '</td>'; }).join('') + '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  function breakdowns(stats) {
    const subs = stats.map(function (s) { return s.subject; });
    return STA.breakdowns().map(function (b) {
      let h = '<div class="card"><b>' + esc(b[0]) + '</b>' + (b[0].indexOf('打球') === 0 ? '<div class="muted">左が決め球（P）、右がミス（M）の回数</div>' : '') +
        '<div class="tablebox"><table class="tbl">' + th(subs) + '<tbody>';
      b[1].forEach(function (r) {
        h += '<tr><td><b>' + esc(r[0]) + '</b>　' + esc(r[1]) + '</td>' + stats.map(function (s) { return '<td class="n">' + esc(r[2](s)) + '</td>'; }).join('') + '</tr>';
      });
      return h + '</tbody></table></div></div>';
    }).join('');
  }

  /** 得点・失点への関与（選手ごと） */
  function involvement(st) {
    const won = st.points.w, lost = st.points.t - st.points.w;
    const people = Object.keys(st.people).map(function (k) { return st.people[k]; });
    let h = '<div class="tablebox"><table class="tbl"><thead><tr><th>選手</th><th>ポジション</th><th class="n">決め球（P）</th><th class="n">得点に占める割合</th><th class="n">ミス（M）</th><th class="n">失点に占める割合</th></tr></thead><tbody>';
    people.forEach(function (p) {
      const pos = Object.keys(p.pos).map(function (k) { return k + (Object.keys(p.pos).length > 1 ? p.pos[k] : ''); }).join('・');
      h += '<tr><td>' + esc(p.name) + '</td><td>' + esc(pos) + '</td><td class="n">' + p.P + '</td><td class="n">' + STA.ratio(p.P, won) + '</td><td class="n">' + p.M + '</td><td class="n">' + STA.ratio(p.M, lost) + '</td></tr>';
    });
    if (st.mateP || st.mateM) h += '<tr><td>パートナー</td><td></td><td class="n">' + st.mateP + '</td><td class="n">' + STA.ratio(st.mateP, won) + '</td><td class="n">' + st.mateM + '</td><td class="n">' + STA.ratio(st.mateM, lost) + '</td></tr>';
    h += '<tr><td>相手のミスによる得点</td><td></td><td class="n">' + st.oppMiss + '</td><td class="n">' + STA.ratio(st.oppMiss, won) + '</td><td class="n">' + st.oppP + '（相手の決め球）</td><td class="n">' + STA.ratio(st.oppP, lost) + '</td></tr>';
    h += '<tr><td colspan="2" class="muted">記号なしで記録した得点・失点</td><td class="n">' + st.bare + '</td><td class="n">' + STA.ratio(st.bare, won) + '</td><td class="n">' + st.bareLost + '</td><td class="n">' + STA.ratio(st.bareLost, lost) + '</td></tr>';
    return h + '</tbody></table></div>';
  }

  function forms(st) {
    const row = function (name, f) { return '<tr><td>' + esc(name) + '</td><td class="n">' + (f ? f.win + '勝' + f.lose + '敗' : '―') + '</td><td class="n">' + (f ? STA.rate(f.points) : '―') + '</td></tr>'; };
    const tbl = function (title, src) {
      const names = STA.FORMS.filter(function (n) { return src[n]; });
      if (!names.length) return '';
      return '<div><div class="muted" style="font-weight:700">' + title + '</div><table class="tbl"><thead><tr><th>陣形</th><th class="n">勝敗</th><th class="n">ポイント取得率</th></tr></thead><tbody>' + names.map(function (n) { return row(n, src[n]); }).join('') + '</tbody></table></div>';
    };
    const a = tbl('自分たちの陣形', st.forms), b = tbl('相手の陣形', st.oppForms);
    return a || b ? '<div class="grid2">' + a + b + '</div>' : '<div class="muted">陣形が登録された試合がありません</div>';
  }

  function trend(st) {
    if (st.tourOrder.length < 2) return '';
    let h = '<div class="tablebox"><table class="tbl"><thead><tr><th>大会</th><th class="n">勝敗</th><th class="n">ポイント取得率</th><th class="n">1stが入った割合</th><th class="n">P</th><th class="n">M</th></tr></thead><tbody>';
    st.tourOrder.forEach(function (k) {
      const t = st.byTour[k];
      h += '<tr><td>' + esc(t.name) + '<div class="muted">' + esc(t.date) + '</div></td><td class="n">' + t.win + '勝' + t.lose + '敗</td><td class="n">' + STA.rate(t.points) + '</td><td class="n">' + STA.ratio(t.firstIn, t.served) + '</td><td class="n">' + t.P + '</td><td class="n">' + t.M + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  function sideNames(m, side) {
    return [side + 'A', side + 'B'].filter(function (s) { return m.slots[s]; }).map(function (s) { return m.slots[s].name; }).join('・');
  }

  function matchList(st) {
    if (!st.matches.length) return '<div class="muted">対象の試合がありません</div>';
    let h = '<div class="tablebox"><table class="tbl"><thead><tr><th>日付</th><th>大会・回戦</th><th>対戦</th><th class="n">結果</th></tr></thead><tbody>';
    st.matches.slice().reverse().forEach(function (x) {
      const m = x.m, os = x.side === '自' ? '相' : '自';
      const g = m.score.split('-'), sc = x.side === '自' ? m.score : (g[1] + '-' + g[0]);
      const opTeam = m.internal ? 'チーム内' : (os === '相' ? m.oppTeam : team());
      h += '<tr><td class="n">' + esc(m.date) + '</td><td>' + esc(m.tourName) + ' ' + esc(m.round) + '</td><td><a href="matches.html?id=' + encodeURIComponent(m.id) + '">' + esc(sideNames(m, x.side)) + '</a> 対 ' + esc(sideNames(m, os)) + '（' + esc(opTeam) + '）</td>' +
        '<td class="n" style="color:' + (x.won === true ? 'var(--own)' : x.won === false ? 'var(--opp)' : 'var(--dim)') + ';font-weight:700">' + esc(sc) + ' ' + (x.won === null ? '打切' : x.won ? '勝' : '負') + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  // ---------- CSV ----------
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function download(name, rows) {
    const text = '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function summaryCsv(stats, name) {
    const rows = [['項目'].concat(stats.map(function (s) { return s.subject.label; }))];
    STA.ROWS.forEach(function (r) { rows.push([r[0]].concat(r[1] ? stats.map(function (s) { return r[1](s); }) : [])); });
    STA.breakdowns().forEach(function (b) {
      rows.push([b[0]]);
      b[1].forEach(function (r) { rows.push([r[0] + ' ' + r[1]].concat(stats.map(function (s) { return r[2](s); }))); });
    });
    download(name, rows);
  }
  function pointsCsv(stats, name) {
    const seen = {};
    const rows = [['日付', '大会', '回戦', '試合ID', '自A', '自B', '相A', '相B', '相手チーム', 'ゲーム', 'ファイナル', 'ポイント', 'サーバー', '1st', '選手枠', '選手', '欄', 'ラリー本数', 'フォアバック', '打球', 'コース', 'ミスの種類', '記号のみ', 'レシーブミス', '得点側', 'ポイント前のスコア（自-相）', '記入どおり', 'メモ']];
    stats.forEach(function (st) {
      st.matches.forEach(function (x) {
        const m = x.m;
        if (seen[m.id]) return;
        seen[m.id] = true;
        const nm = function (s) { return m.slots[s] ? m.slots[s].name : ''; };
        m.points.forEach(function (p) {
          rows.push([m.date, m.tourName, m.round, m.id, nm('自A'), nm('自B'), nm('相A'), nm('相B'), m.oppTeam, p.game, p.final ? 'はい' : '', p.no, p.server, p.first ? '○' : '×', p.slot, p.slot ? nm(p.slot) : '', p.col,
            p.rally || '', p.fb, p.shot, p.course, p.miss, p.special, p.rm === '2nd' ? '2Rm' : p.rm === '1st' ? 'Rm' : '', p.winner, p.preJ + '-' + p.preA, p.raw, p.memo]);
        });
      });
    });
    download(name, rows);
  }

  return { load: load, compare: compare, breakdowns: breakdowns, involvement: involvement, forms: forms, trend: trend, matchList: matchList, summaryCsv: summaryCsv, pointsCsv: pointsCsv, team: team, sideNames: sideNames };
})();
