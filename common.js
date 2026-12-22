// 選抜用スコアシステム 共通部品
// ★GASのウェブアプリURLを、ここに１か所だけ貼る
const GAS_URL = 'https://script.google.com/macros/s/AKfycbz33K6Dgec_ZYX6A3z9R9saIDPd-SQNRDhp-MKMSzFHo7bn_NlwNuMmopysYgiK_kQ/exec';

const PASS_KEY = 'stsc_pass';
const TEAM_KEY = 'stsc_team';

function getPass() { try { return localStorage.getItem(PASS_KEY) || ''; } catch (e) { return ''; } }
function setPass(v) { try { localStorage.setItem(PASS_KEY, v); } catch (e) {} }
function clearPass() { try { localStorage.removeItem(PASS_KEY); } catch (e) {} }

/** GASへ送る。成功なら data（または全体）を返し、失敗なら Error を投げる */
async function api(action, payload) {
  const body = Object.assign({ action: action, pass: getPass() }, payload || {});
  let res;
  try {
    res = await fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  } catch (e) {
    const err = new Error('通信できませんでした。電波の届く所でもう一度試してください。');
    err.offline = true;
    throw err;
  }
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('サーバーの返事を読み取れませんでした'); }
  if (j.auth === false) {
    clearPass();
    const err = new Error(j.error || 'パスコードが違います');
    err.auth = true;
    throw err;
  }
  if (!j.ok) throw new Error(j.error || '処理できませんでした');
  return j.data !== undefined ? j.data : j;
}

/** パスコードがなければトップへ戻す */
function requirePass() {
  if (!getPass()) { location.href = 'index.html'; return false; }
  return true;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function toast(msg, ms) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = 'show';
  clearTimeout(t._h);
  t._h = setTimeout(function () { t.className = ''; }, ms || 2200);
}

function today() {
  const d = new Date();
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate());
}

/** 試合の準備で最初に選んでおく大会：今日を含む大会 → いちばん近い過去の大会 → いちばん近い先の大会 */
function defaultTour(list) {
  const t = today().replace(/-/g, '/');
  const d = (x) => String(x || '').replace(/-/g, '/');
  const on = list.filter((x) => d(x['開始日']) <= t && t <= (d(x['終了日']) || d(x['開始日'])));
  if (on.length) return on[0];
  const past = list.filter((x) => d(x['開始日']) <= t).sort((a, b) => d(b['開始日']).localeCompare(d(a['開始日'])));
  if (past.length) return past[0];
  const next = list.slice().sort((a, b) => d(a['開始日']).localeCompare(d(b['開始日'])));
  return next[0] || null;
}
