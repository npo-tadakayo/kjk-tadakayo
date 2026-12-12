// admin/js/learning.js — 育成コース（/learning.html）
// 仕様: docs/伴走支援者育成プログラム_提案_20261024.md §3〜§4（次田さん了承 2026-10-24）
//   - 本人の画面: 7ステップを縦に並べ、いまのステップを開く。動画はその場で再生（video-player.js）、
//     確認テストもその場で受ける（learning-quiz.js）。STEP1 は「約束します」、STEP5 は練習モードの課題を判定
//   - トレーナー・管理者の画面（同じページの下）: メンバーの一覧（育成 → 独り立ち → トレーナー → トレーナーコース・
//     伴走支援の実施記録・次にやること。絞り込みと CSV。2026-11-22 広げた）
//   - 進み具合は本番DBの learningProgress/{メール}。練習モード中でも getProdFirestore で読み書きする
//     （練習DBは毎晩3時・ログアウトで消えるため）。練習課題の判定だけ練習DB（getFirestore）を読む
//   - 練習生は本番の supportBadges・users・appConfig を読めない。読めなければ黙って表示を省く
//   - 判定・採点・更新値の組み立ては learning-core.js（scripts/test-learning-core.mjs）
//   - 担当トレーナー（2026-11-22）: 一覧で割り当てる／引き受ける／外す（Callable trainerAssign・判定は trainer-rules.js の buildAssign）。
//     本人の画面には、OJTに入れる段階で担当の名前（未定なら「調整中」）を出す（Callable trainerMyAssignment。練習生は appConfig を読めないため）
//   - 伺える地域（2026-12-03 次田さん決定）: 上のカードで本人が都道府県を選んで保存（users/{メール}.serviceAreas・serviceAreasUpdatedAt）。
//     練習生を含む全ロール・練習モード中でも本番DB（prod）に書く（firestore.rules の users の本人用の道）。判定と表示は service-areas.js。
//     一覧には「伺える地域」の列・都道府県の絞り込み（ボタンの絞り込みと併用）・CSV の列を足した
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, getProdFirestore, isPracticeMode, doc, getDoc, getDocs, setDoc, runTransaction, collection, query, where, serverTimestamp }
  from "/js/fs.js";
import { gateRole, applyViewerMode, isAdmin, hasRole, ROLE } from "/js/role.js";
import { setPracticeMode } from "/js/mode.js";
import { mountVideo } from "/js/video-player.js";
import { findVideo } from "/js/video-catalog.js";
import { STEPS, PRACTICE_TASKS, PLEDGE_ITEMS } from "/js/learning-catalog.js";
import { QUIZZES } from "/js/learning-quiz.js";
import { ITEMS } from "/js/support-evaluation.js";
import * as L from "/js/learning-core.js";
import * as T from "/js/trainer-rules.js";
import { sortPeople } from "/js/people-pick.js"; // 人の並び「自分→名前順」（2026-12-13 2-4a・P7）
import { getFunctions, httpsCallable } from "/js/fn.js";
import * as SA from "/js/service-areas.js";
// 自分の担当を読むだけの Callable は、練習モード中でも本物を呼ぶ（書き込みが無く、本人の画面は本番の進み具合を出しているため。settings.js と同じ前例）
import { httpsCallable as realCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);        // 練習モード中は練習DB（練習課題の判定にだけ使う）
const prod = getProdFirestore(app);  // 進み具合・バッジ・名簿は常に本番DB
const fns = getFunctions(app, "asia-northeast1");

const $ = (id) => document.getElementById(id);
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function toast(m, ms = 2600) { const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(t._t); t._t = setTimeout(() => { t.style.display = "none"; }, ms); }

let me = { email: "", name: "" };
let myRole = null;
let progress = null;      // 自分の learningProgress（無ければ null）
let badge = null;         // 自分のバッジ（supportBadges。読めなければ null）
let lastJudge = null;     // 今回の画面で押した「判定する」の結果
const open = new Set();   // 開いているステップ
const quizState = {};     // { S1: { choices: {問題ID: [{index,text}]}, answers: {}, result } }
let saved = null;        // サーバーに書けたと確かめた進み具合（画面の progress とは分ける。未保存分の送り直しの基準）
let playSeq = 0;         // 動画の読み込みの通し番号（古い読み込みを捨てるため）
let playing = null;       // { stepId, videoId, video, last: { maxPos, at } }
let myTrainer = { loaded: false, a: null }; // 自分の担当トレーナー（trainerMyAssignment。読めなければ loaded のまま false＝何も出さない）
let myAreas = { loaded: false, areas: null, at: null }; // 自分の伺える地域（users.serviceAreas。areas が null＝未入力）
let areaFormOpen = false;  // 入力済みの人が「変える」で開いているか

// ---------- 伺える地域（2026-12-03） ----------
function renderAreaCard() {
  const card = $("areaCard");
  if (!myAreas.loaded) { card.hidden = true; return; }
  card.hidden = false;
  const entered = SA.hasEnteredAreas(myAreas.areas);
  card.classList.toggle("is-missing", !entered);
  const at = myAreas.at ? L.fmtDateTime(myAreas.at) : "";
  $("areaStatus").innerHTML = entered
    ? `保存済み：<strong>${esc(SA.areasText(myAreas.areas))}</strong>${at ? `<br><small style="color:var(--color-ink-muted)">（${esc(at)} に保存）</small>` : ""}`
    : '<span class="sa-missing"><i class="ti ti-alert-triangle" aria-hidden="true"></i> まだ選ばれていません。</span>伺える都道府県を選んで「伺える地域を保存する」を押してください（どこにも伺えない場合は、何も選ばずに保存してください）。';
  const open = !entered || areaFormOpen;
  const edit = $("areaEditBtn");
  edit.hidden = !entered;
  edit.setAttribute("aria-expanded", String(open));
  edit.innerHTML = open ? '<i class="ti ti-chevron-up" aria-hidden="true"></i>閉じる' : '<i class="ti ti-pencil" aria-hidden="true"></i>変える';
  $("areaForm").hidden = !open;
  if (open && !$("areaChecks").childElementCount) $("areaChecks").innerHTML = SA.areaCheckboxesHtml(myAreas.areas || [], { cls: "sa-pref", idPrefix: "my-area" });
}
async function saveMyAreas(btn) {
  const list = SA.readCheckedAreas($("areaChecks"));
  const msg = $("areaMsg"); msg.textContent = "";
  if (!list.length && !confirm("どの都道府県も選ばれていません。\n「伺える地域なし」として保存します。よろしいですか？")) return;
  btn.disabled = true;
  try {
    // 練習モード中でも本番DB（prod）に書く。ルールで serviceAreas と serviceAreasUpdatedAt だけ・都道府県名だけを許している
    await setDoc(doc(prod, "users", me.email), SA.areasPatch(list, serverTimestamp), { merge: true });
    myAreas = { loaded: true, areas: list, at: Date.now() };
    areaFormOpen = false;
    $("areaChecks").innerHTML = "";
    renderAreaCard();
    toast(list.length ? `伺える地域を保存しました（${list.length}都道府県）` : "「伺える地域なし」として保存しました");
    // 一覧を出している人は、自分の行も直す
    const row = rows.find((r) => lowMail(r.email) === lowMail(me.email));
    if (row) { row.serviceAreas = list; if (!$("trainerSec").hidden) renderTrainer(); }
    const u = users.find((x) => lowMail(x._id) === lowMail(me.email)); if (u) u.serviceAreas = list;
    if (!$("areaEditBtn").hidden) $("areaEditBtn").focus(); // 描き直しで保存ボタンが隠れるので、フォーカスを「変える」へ
  } catch (e) {
    console.warn("[learning] serviceAreas", e);
    msg.textContent = e && e.code === "permission-denied"
      ? "保存できませんでした（この画面から保存する権限がありません）。管理者にお問い合わせください。"
      : "保存できませんでした。通信状態をご確認のうえ、もう一度お試しください。";
  } finally { btn.disabled = false; }
}
$("areaCard").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.areaRegion != null) { SA.toggleRegion($("areaChecks"), b); return; }
  if (b.id === "areaEditBtn") {
    areaFormOpen = b.getAttribute("aria-expanded") !== "true";
    if (!areaFormOpen) $("areaChecks").innerHTML = ""; // 閉じたら選びかけを捨てる（開き直すと保存済みの状態から）
    renderAreaCard();
    if (areaFormOpen) { const f = $("areaChecks").querySelector("input"); if (f) f.focus(); }
    return;
  }
  if (b.id === "areaSaveBtn") saveMyAreas(b);
});

// ---------- 保存（本番DB・変わったところだけ merge） ----------
async function save(r) {
  if (!r || r.error || !r.patch) return false;
  try {
    // サーバーの最新の記録を読んで、達成が減らない形に直してから書く（ほかのタブの合格を古い状態で消さない）
    const ref = doc(prod, "learningProgress", me.email);
    let merged = null;
    await runTransaction(prod, async (tx) => {
      const snap = await tx.get(ref);
      const cur = snap.exists() ? snap.data() : {};
      const g = L.guardPatch(cur, r.patch);
      tx.set(ref, { ...g, updatedAt: serverTimestamp() }, { merge: true });
      merged = L.mergePatch(cur, g);
    });
    saved = merged;
    // 書けてから画面の状態に入れる（失敗したのに「済」に見えて、やり直せなくなるのを防ぐ）。
    // 手元にだけある視聴位置（まだ保存していない分）は残す
    progress = L.mergePatch(merged, { videos: Object.fromEntries(Object.entries(progress?.videos || {})
      .filter(([id, v]) => (Number(v?.maxPos) || 0) > (Number(merged?.videos?.[id]?.maxPos) || 0))) });
    return true;
  } catch (e) {
    console.warn("[learning] save failed", e);
    toast("進み具合を保存できませんでした。通信状態をご確認のうえ、もう一度お試しください。", 4000);
    return false;
  }
}

// ---------- 上の「次にやること」・進み具合のメーター ----------
function states() { return L.stepStates(progress, { badge }, QUIZZES); }

function renderTop() {
  const st = states();
  $("nextAction").textContent = L.nextAction(progress, { badge }, QUIZZES);
  const mt = $("myTrainer");
  const mtText = !badge && myTrainer.loaded ? T.assignmentText(myTrainer.a, L.isReadyForOjt(progress, QUIZZES)) : "";
  mt.textContent = mtText; mt.hidden = !mtText;
  $("meter").innerHTML = st.map((s) => `<span class="${s.state}"></span>`).join("");
  const n = L.reachedStep(st);
  const ready = L.isReadyForOjt(progress, QUIZZES);
  $("meterText").textContent = badge ? "7つのステップがすべて済みました（独り立ち）"
    : `${n ? `STEP${n} まで済` : "これから STEP1"} ／ 全7ステップ（STEP6 は任意）${ready ? "・OJTに入れます" : ""}`;
  const solo = $("solo");
  if (badge) {
    solo.hidden = false;
    solo.innerHTML = `<i class="ti ti-award" aria-hidden="true"></i><div><strong>独り立ち（伴走支援者バッジ）</strong><br>付与日 ${esc(L.fmtDate(badge.grantedDate) || badge.grantedDate)} ／ 認定したトレーナー ${esc(badge.grantedByName || "")}</div>`;
  } else solo.hidden = true;
}

const STATE_LABEL = { done: "済", current: "いまここ", todo: "まだ", optional: "任意" };

function renderHeads() {
  for (const s of states()) {
    const sec = $(`step-${s.step.id}`);
    if (!sec) continue;
    sec.className = `ls-step is-${s.state}`;
    sec.querySelector(".ls-no").innerHTML = s.state === "done" ? '<i class="ti ti-check" aria-hidden="true"></i><span class="ls-sr">済</span>' : String(s.step.no);
    sec.querySelector(".ls-state").textContent = s.state === "done" && s.at ? `済 ${L.fmtDate(s.at)}` : STATE_LABEL[s.state];
  }
}

// ---------- ステップの中身 ----------
function videoRowsHtml(step, info) {
  if (!step.videos?.length) return "";
  return `<div class="ls-h4"><i class="ti ti-video" aria-hidden="true"></i>動画（最後まで見ると済になります）</div>
    <div class="ls-vlist">${info.videos.map((v) => {
      const meta = findVideo(v.id);
      const st = v.done ? '<span class="vs done"><i class="ti ti-circle-check-filled" aria-hidden="true"></i> 見ました</span>'
        : v.pct ? `<span class="vs">${v.pct}%</span>` : '<span class="vs" style="color:var(--color-ink-muted)">まだ</span>';
      const now = playing && playing.videoId === v.id;
      return `<div class="ls-v">
        <div class="vt">${esc(meta ? `${meta.label}　${meta.title}` : v.id)}<small>${esc(meta?.duration || "")}</small></div>
        ${st}
        <button type="button" class="btn btn-secondary" data-play="${esc(v.id)}" data-step="${esc(step.id)}" aria-label="${esc(meta ? `${meta.label} ${meta.title}` : v.id)} を再生する">
          <i class="ti ti-player-play" aria-hidden="true"></i>${now ? "再生中" : "再生する"}</button>
      </div>`;
    }).join("")}</div>`;
}

function quizHtml(step, info) {
  if (!step.quiz) return "";
  const quiz = QUIZZES[step.quiz];
  const head = `<div class="ls-h4"><i class="ti ti-checklist" aria-hidden="true"></i>確認テスト</div>`;
  if (!L.hasQuestions(quiz)) return `${head}<p class="ls-note">確認テストは準備中です。問題ができしだい、ここで受けられます。</p>`;
  const rec = progress?.quizzes?.[step.quiz];
  const status = info.quiz.passed
    ? `<p><span class="ls-ok"><i class="ti ti-circle-check-filled" aria-hidden="true"></i> 合格しました</span>（${esc(L.fmtDate(rec.passedAt))}・最高 ${esc(rec.best)}%・${esc(rec.attempts)}回）。何度でも受け直せます。</p>`
    : `<p>${esc(quiz.questions.length)}問・${esc(L.passRuleText(quiz))}。何度でも受け直せます。${rec ? `（これまで ${esc(rec.attempts)}回・最高 ${esc(rec.best)}%）` : ""}</p>`;
  const qs = quizState[step.quiz];
  if (!qs) return `${head}${status}<div class="ls-row"><button type="button" class="btn btn-primary" data-quiz-start="${esc(step.quiz)}"><i class="ti ti-pencil" aria-hidden="true"></i>確認テストを受ける</button></div>`;
  const res = qs.result;
  const byId = Object.fromEntries((res?.results || []).map((r) => [r.id, r]));
  const body = quiz.questions.map((q, i) => {
    const r = byId[q.id];
    const choices = qs.choices[q.id].map((c) => {
      const chosen = qs.answers[q.id] === c.index;
      const cls = r ? (c.index === q.answer ? " right" : chosen ? " wrong" : "") : "";
      return `<label class="ls-c${cls}"><input type="radio" name="q-${esc(step.quiz)}-${esc(q.id)}" value="${c.index}" data-quiz="${esc(step.quiz)}" data-q="${esc(q.id)}" ${chosen ? "checked" : ""} ${r ? "disabled" : ""}><span>${esc(c.text)}</span></label>`;
    }).join("");
    const why = r ? `<p class="ls-why" role="note">${r.correct ? '<strong class="ls-ok">正解</strong>' : '<strong style="color:#9b1f1f">不正解</strong>'}　${esc(q.why || "")}</p>` : "";
    return `<fieldset class="ls-q"><legend>問${i + 1}　${esc(q.q)}${q.safety ? '<span class="tag">個人情報・安全</span>' : ""}</legend>${choices}${why}</fieldset>`;
  }).join("");
  const foot = res
    ? `<p class="ls-result" role="status">${res.passed ? '<span class="ls-ok">合格です</span>' : "もう少しです"}　${res.correct}／${res.total}問 正解（${res.score}%）${!res.passed && res.safetyMissed.length ? "・個人情報・安全の問題は全問正解が必要です" : ""}</p>
       <div class="ls-row"><button type="button" class="btn btn-secondary" data-quiz-start="${esc(step.quiz)}"><i class="ti ti-refresh" aria-hidden="true"></i>もう一度受ける</button>
       <button type="button" class="btn btn-secondary" data-quiz-close="${esc(step.quiz)}">閉じる</button></div>`
    : `<div class="ls-row"><button type="button" class="btn btn-primary" data-quiz-grade="${esc(step.quiz)}"><i class="ti ti-check" aria-hidden="true"></i>答え合わせ</button>
       <span id="qmsg-${esc(step.quiz)}" role="alert" style="font-size:13px;color:var(--color-danger)"></span></div>`;
  return `${head}${status}<div class="ls-quiz">${body}${foot}</div>`;
}

function pledgeHtml(step, info) {
  if (!step.pledge) return "";
  const list = `<ol class="ls-pledge">${PLEDGE_ITEMS.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
  const head = `<div class="ls-h4"><i class="ti ti-shield-check" aria-hidden="true"></i>伴走支援者の約束（10項目）</div>`;
  if (info.pledge.done) return `${head}${list}<p><span class="ls-ok"><i class="ti ti-circle-check-filled" aria-hidden="true"></i> 約束しました</span>（${esc(L.fmtDateTime(progress.pledgeAt))}）</p>`;
  const can = L.canPledge(progress, QUIZZES);
  return `${head}${list}
    <p>${can ? "上の10の約束を守ることを確かめて、「約束します」を押してください。押した日時を記録します。" : "STEP1 の動画3本を見て、確認テストに合格すると押せます。"}</p>
    <div class="ls-row"><button type="button" class="btn btn-primary" data-pledge ${can ? "" : "disabled"}><i class="ti ti-heart-handshake" aria-hidden="true"></i>約束します</button></div>`;
}

function practiceHtml(step, info) {
  if (!step.practice) return "";
  const items = info.practice.items;
  const list = `<ul class="ls-tasks">${PRACTICE_TASKS.map((t) => `<li class="${items[t.key] ? "ok" : "ng"}">
      <i class="ti ${items[t.key] ? "ti-circle-check-filled" : "ti-circle"}" aria-hidden="true"></i>
      <span>${esc(t.label)}${items[t.key] ? '<span class="ls-sr">（できました）</span>' : ""}<small>${esc(t.hint)}</small></span></li>`).join("")}</ul>`;
  const checked = info.practice.checkedAt ? `<p style="font-size:12.5px;color:var(--color-ink-muted)">前回の判定：${esc(L.fmtDateTime(info.practice.checkedAt))}${lastJudge ? `（今回：担当の案件 ${lastJudge.cases}件・この判定でできた課題 ${lastJudge.done}／${lastJudge.total}）` : ""}</p>` : "";
  const head = `<div class="ls-h4"><i class="ti ti-list-check" aria-hidden="true"></i>練習の課題（6つ）</div>`;
  if (info.practice.passed) return `${head}${list}${checked}<p><span class="ls-ok"><i class="ti ti-circle-check-filled" aria-hidden="true"></i> 6つの課題がすべてできました</span></p>`;
  if (!isPracticeMode()) {
    return `${head}${list}${checked}
      <div class="ls-warn">いまは<strong>本番</strong>の画面です。練習モードに入ると「あなたの担当」の練習用の案件が2件用意されます。そこで課題をこなしてから、この画面に戻って「判定する」を押してください。</div>
      <div class="ls-row"><button type="button" class="btn btn-secondary" data-practice-enter><i class="ti ti-school" aria-hidden="true"></i>練習モードに入る</button></div>`;
  }
  return `${head}${list}${checked}
    <div class="ls-warn"><strong>ログアウトの前に「判定する」を押してください。</strong>練習のデータはログアウトすると消えます（判定の結果は本番に残ります）。一度できた課題は、あとで練習のデータが消えても「できた」のままです。</div>
    <div class="ls-row">
      <a class="btn btn-secondary" href="/cases.html"><i class="ti ti-layout-list" aria-hidden="true"></i>練習用の案件を開く</a>
      <button type="button" class="btn btn-primary" data-practice-judge><i class="ti ti-zoom-check" aria-hidden="true"></i>判定する</button>
      <span id="pmsg" role="status" aria-live="polite" style="font-size:13px"></span>
    </div>`;
}

function ojtHtml(step) {
  if (!step.ojt) return "";
  const ready = L.isReadyForOjt(progress, QUIZZES);
  const items = `<ol class="ls-pledge">${ITEMS.map((i) => `<li>${esc(i.label)}${i.n === 4 ? "（◎が必要）" : ""}</li>`).join("")}</ol>`;
  let st;
  if (badge) st = `<p><span class="ls-ok"><i class="ti ti-award" aria-hidden="true"></i> 独り立ち</span>（付与日 ${esc(L.fmtDate(badge.grantedDate) || badge.grantedDate)}・認定したトレーナー ${esc(badge.grantedByName || "")}）</p>`;
  else if (ready) {
    const who = !myTrainer.loaded ? "トレーナーと、支援先でのOJTの日程を決めてください。"
      : myTrainer.a ? `担当トレーナーは <strong>${esc(myTrainer.a.trainerName)} さん</strong>です。担当トレーナーと、支援先でのOJTの日程を決めてください。`
        : "担当トレーナーを調整中です。決まったらお知らせします。";
    st = `<div class="ls-warn" style="background:#e8f5ec;border-left-color:#3d7a2a"><strong>OJTに入れます。</strong><span class="ls-ojt-who">${who}</span></div>`;
  }
  else st = `<p class="ls-note">STEP1〜5 が済むと「OJTに入れます」になります（評価シートの入力は、STEP1〜5 が済む前でもトレーナーが行えます）。</p>`;
  return `<div class="ls-h4"><i class="ti ti-clipboard-check" aria-hidden="true"></i>評価シートの8つの観点（◎ひとりでできる／○助言があればできる／△要練習／×未実施）</div>${items}
    <p>独り立ち可の基準は「④個人情報・安全が◎、ほかがすべて○以上、OJTで1回でも合格」です。トレーナーが立ち会わないOJT・見学は評価の対象になりません。バッジは、トレーナーのうち1名が付与します（バッジは単独で伴走支援を担当できる資格です）。</p>${st}`;
}

function restHtml(step, info) {
  let h = "";
  if (step.reading?.length) h += `<div class="ls-h4"><i class="ti ti-book" aria-hidden="true"></i>読むもの</div><ul class="ls-pledge">${step.reading.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="ls-note">${esc(step.readingWhere || "")}</p>`;
  h += quizHtml(step, info) + pledgeHtml(step, info) + practiceHtml(step, info) + ojtHtml(step);
  return h;
}

function stepInfoOf(id) { return states().find((s) => s.step.id === id); }

function renderStepParts(id) {
  const s = stepInfoOf(id);
  if (!s) return;
  const v = $(`vids-${id}`); if (v) v.innerHTML = videoRowsHtml(s.step, s);
  const r = $(`rest-${id}`); if (r) r.innerHTML = restHtml(s.step, s);
}
// 再生中は動画の行だけ描き直す（テストの回答中の選択を消さない）
function renderVids(id) {
  const s = stepInfoOf(id);
  const v = $(`vids-${id}`); if (s && v) v.innerHTML = videoRowsHtml(s.step, s);
}

function buildSteps() {
  const st = states();
  $("steps").innerHTML = st.map((s) => {
    const id = s.step.id;
    const isOpen = open.has(id);
    return `<section class="ls-step is-${s.state}" id="step-${id}" aria-labelledby="head-${id}">
      <button type="button" class="ls-head" id="head-${id}" aria-expanded="${isOpen}" aria-controls="body-${id}" data-toggle="${id}">
        <span class="ls-no"></span>
        <span class="ls-ht"><span class="ls-title">STEP${s.step.no}　${esc(s.step.title)}</span><span class="ls-sub">${s.step.optional ? "必須ではありません" : `目安 ${esc(s.step.time)}`}</span></span>
        <span class="ls-state"></span>
        <i class="ti ti-chevron-down ls-chev" aria-hidden="true"></i>
      </button>
      <div class="ls-body" id="body-${id}" ${isOpen ? "" : "hidden"}>
        <p>${esc(s.step.desc)}</p>
        ${s.step.note ? `<p class="ls-note">${esc(s.step.note)}</p>` : ""}
        <div id="vids-${id}"></div>
        <div class="ls-player" id="player-${id}" hidden></div>
        <div id="rest-${id}"></div>
      </div>
    </section>`;
  }).join("");
  for (const s of st) renderStepParts(s.step.id);
  renderHeads();
}

function refresh(ids) {
  renderTop();
  renderHeads();
  (ids || STEPS.map((s) => s.id)).forEach(renderStepParts);
}

// ---------- 動画（最大位置を記録・保存しすぎない） ----------
async function flushVideo(force = true) {
  if (!playing) return;
  const rec = progress?.videos?.[playing.videoId];
  if (L.shouldSaveVideo(playing.last, rec, { force, now: Date.now() })) {
    const p = playing, prev = p.last;
    p.last = { maxPos: rec.maxPos, at: Date.now() };
    if (!(await save(L.applyVideo(progress, me, p.videoId, rec, Date.now(), QUIZZES)))) p.last = prev; // 失敗したら次の機会に送り直す
  }
}

async function play(stepId, videoId) {
  if (playing) {
    try { playing.video?.pause(); } catch (_) {}
    await flushVideo(true);
    const prevBox = $(`player-${playing.stepId}`);
    if (prevBox && playing.stepId !== stepId) { prevBox.innerHTML = ""; prevBox.hidden = true; }
  }
  const box = $(`player-${stepId}`);
  box.hidden = false;
  // 読み込みのたびに新しい入れ物と通し番号を使う。読み込み中に別の動画を選んだとき、
  // 古い読み込みが後から終わっても、いまの動画の表示を上書きしない（古い入れ物はもう画面に無い）
  const seq = ++playSeq;
  box.innerHTML = "";
  const slot = document.createElement("div");
  box.appendChild(slot);
  // 基準は「保存できた位置」。画面にだけある未保存の位置を基準にすると、通信が戻っても送り直さない（Codex 指摘）
  const startMax = Number(saved?.videos?.[videoId]?.maxPos) || 0;
  playing = { stepId, videoId, video: null, last: { maxPos: startMax, at: Date.now() } };
  renderVids(stepId);
  const video = await mountVideo(slot, videoId, { autoplay: true });
  if (seq !== playSeq) {
    if (video) { try { video.pause(); video.removeAttribute("src"); video.querySelectorAll("source").forEach((x) => x.remove()); video.load(); } catch (_) {} }
    slot.remove();
    return;
  }
  if (!video || !playing || playing.videoId !== videoId) return;
  playing.video = video;
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  video.addEventListener("timeupdate", () => {
    if (!playing || playing.video !== video) return;
    const now = Date.now();
    const r = L.nextVideoRecord(progress?.videos?.[videoId], video.currentTime, video.duration, now);
    if (!r.changed) return;
    if (L.shouldSaveVideo(playing.last, r.rec, { justDone: r.justDone, now })) {
      const p = playing, prev = p.last;
      p.last = { maxPos: r.rec.maxPos, at: now };
      progress = L.mergePatch(progress, { videos: { [videoId]: r.rec } }); // 画面の中の視聴位置は先に進める（保存は下で）
      save(L.applyVideo(progress, me, videoId, r.rec, now, QUIZZES)).then((ok) => {
        if (!ok) { p.last = prev; return; } // 失敗したら、止めたとき・次の区切りで送り直す
        if (r.justDone) { toast("動画を最後まで見ました（済）"); refresh(); }
      });
      if (!r.justDone) renderVids(stepId);
    } else {
      progress = L.mergePatch(progress, { videos: { [videoId]: r.rec } }); // 画面の中だけ（次の保存でまとめて書く）
    }
  });
  video.addEventListener("pause", () => { flushVideo(true).then(() => renderVids(stepId)); });
  video.addEventListener("ended", () => { flushVideo(true).then(() => refresh()); });
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushVideo(true); });
window.addEventListener("pagehide", () => { flushVideo(true); });

// ---------- テスト ----------
function startQuiz(key) {
  const quiz = QUIZZES[key];
  if (!L.hasQuestions(quiz)) return;
  quizState[key] = { choices: Object.fromEntries(quiz.questions.map((q) => [q.id, L.shuffleChoices(q)])), answers: {}, result: null };
}
async function gradeQuiz(key, stepId) {
  const qs = quizState[key];
  const res = L.gradeQuiz(QUIZZES[key], qs.answers);
  if (res.status === "incomplete") {
    const m = $(`qmsg-${key}`); if (m) m.textContent = `まだ答えていない問題があります（${res.unanswered.length}問）`;
    return;
  }
  if (res.status !== "graded") return;
  qs.result = res;
  const ok = await save(L.applyQuiz(progress, me, key, res, Date.now(), QUIZZES));
  if (!ok) qs.result = null; // 保存できなかったら、答えはそのままで「答え合わせ」に戻して送り直してもらう
  refresh();
  if (!ok) { const m = $(`qmsg-${key}`); if (m) m.textContent = "結果を保存できませんでした。通信状態をご確認のうえ、もう一度「答え合わせ」を押してください。"; return; }
  const sec = $(`rest-${stepId}`)?.querySelector(".ls-result");
  if (sec) sec.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---------- 練習課題の判定（練習DBを読んで、結果だけ本番に書く） ----------
async function judge() {
  const msg = $("pmsg");
  if (!isPracticeMode()) return;
  if (msg) msg.textContent = "判定しています…";
  try {
    const cs = await getDocs(query(collection(db, "cases"), where("assignedUserId", "==", me.email)));
    const cases = cs.docs.map((d) => ({ _id: d.id, ...d.data() }));
    const activities = [], supportChecklists = {}, documentChecklists = {};
    await Promise.all(cases.map(async (c) => {
      const [a, s, dc] = await Promise.all([
        getDocs(query(collection(db, "activities"), where("caseId", "==", c._id))),
        getDoc(doc(db, "supportChecklists", c._id)),
        getDoc(doc(db, "documentChecklists", c._id)),
      ]);
      a.docs.forEach((x) => activities.push({ ...x.data(), caseId: c._id }));
      if (s.exists()) supportChecklists[c._id] = s.data();
      if (dc.exists()) documentChecklists[c._id] = dc.data();
    }));
    lastJudge = L.judgePractice({ email: me.email, cases, activities, supportChecklists, documentChecklists });
    const ok = await save(L.applyPractice(progress, me, lastJudge, Date.now(), QUIZZES));
    refresh();
    if (!ok) {
      // 保存できなかったことを隠さない（練習のデータはログアウトで消えるので、ここで送り直してもらう）
      const m = $("pmsg");
      if (m) m.textContent = "判定の結果を保存できませんでした。ログアウトせずに、もう一度「判定する」を押してください。";
      return;
    }
    toast(L.practicePassed(progress) ? "6つの課題がすべてできました（STEP5 済）" : `判定しました（できた課題 ${PRACTICE_TASKS.filter((t) => progress.practice.items[t.key]).length}／6）`);
  } catch (e) {
    console.warn("[learning] judge failed", e);
    if (msg) msg.textContent = "判定できませんでした。時間をおいてもう一度押してください。";
  }
}

// ---------- 画面の操作 ----------
function focusEl(sel) {
  const el = document.querySelector(sel);
  if (!el) return false;
  if (!el.matches("button, input, a, [tabindex]")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: false });
  return true;
}
document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t || !$("doc").contains(t)) return;
  if (t.dataset.toggle) {
    const id = t.dataset.toggle;
    const isOpen = t.getAttribute("aria-expanded") === "true";
    t.setAttribute("aria-expanded", String(!isOpen));
    $(`body-${id}`).hidden = isOpen;
    if (isOpen) open.delete(id); else open.add(id);
    return;
  }
  if (t.dataset.play) { play(t.dataset.step, t.dataset.play); return; }
  // 描き直すと押したボタンが消えるので、キーボードで続けられるよう次に使う所へフォーカスを移す（独立検証の所見）
  if (t.dataset.quizStart) { const k = t.dataset.quizStart; startQuiz(k); renderStepParts(stepOfQuiz(k)); focusEl(`input[data-quiz="${k}"]`); return; }
  if (t.dataset.quizClose) { const k = t.dataset.quizClose; delete quizState[k]; renderStepParts(stepOfQuiz(k)); focusEl(`[data-quiz-start="${k}"]`); return; }
  if (t.dataset.quizGrade) {
    const k = t.dataset.quizGrade;
    t.disabled = true; await gradeQuiz(k, stepOfQuiz(k)); t.disabled = false;
    focusEl(`#rest-${stepOfQuiz(k)} .ls-result`) || focusEl(`[data-quiz-grade="${k}"]`);
    return;
  }
  if (t.hasAttribute("data-pledge")) {
    t.disabled = true;
    const r = L.applyPledge(progress, me, Date.now(), QUIZZES);
    if (r.error) { toast(r.error); t.disabled = false; return; }
    if (await save(r)) toast("約束しました。STEP1 が済みました");
    refresh();
    return;
  }
  if (t.hasAttribute("data-practice-judge")) { t.disabled = true; await judge(); t.disabled = false; return; }
  if (t.hasAttribute("data-practice-enter")) {
    if (!confirm("練習モードに入ります。\n練習用のデータに切り替わり、メール・Chat などは送られません。\n（ログアウトすると、練習中に自分が作ったデータは消えます）")) return;
    if (!setPracticeMode(true)) { alert("このブラウザでは設定を保存できないため、切り替えられませんでした（プライベートウィンドウなど）。"); return; }
    location.reload();
    return;
  }
  if (t.dataset.who) { toggleDetail(t); return; }
  if (t.dataset.asg) { await doAssign(t); return; }
});
document.addEventListener("change", (e) => {
  const r = e.target;
  if (r && r.dataset && r.dataset.quiz && quizState[r.dataset.quiz]) {
    quizState[r.dataset.quiz].answers[r.dataset.q] = Number(r.value);
    const m = $(`qmsg-${r.dataset.quiz}`); if (m) m.textContent = "";
  }
});
const stepOfQuiz = (key) => (STEPS.find((s) => s.quiz === key) || {}).id;

// ---------- トレーナー・管理者の一覧（育成 → 独り立ち → トレーナー → トレーナーコース。2026-11-22） ----------
// 行の組み立て・絞り込み・CSV は learning-core.js の memberRows・MEMBER_FILTERS・memberCsv（scripts/test-learning-core.mjs）。
// 読むだけ（本番DB）。Chat の DM はアプリからは送らない（CSV を Claude が読み、次田さんの名前で送る運用）。
let rows = [];
let progressOf = new Map();   // 小文字のメール → learningProgress（「見る」の中身に使う）
let badgeOf = new Map();      // 小文字のメール → supportBadges（同上）
let filterKey = "all";
let areaKey = SA.AREA_FILTER_ALL;  // 都道府県の絞り込み（"" ＝すべて・"__none__" ＝未入力の人・都道府県名）
const areaRows = () => rows.filter((r) => (r.noUser ? !areaKey : SA.matchesAreaFilter(r.serviceAreas, areaKey)));
const lowMail = (s) => String(s || "").toLowerCase();
function detailHtml(row) {
  // 育成（STEP1〜5）が済んでいない人は、独り立ち済でも STEP7 を済にしない（表の「次にやること」とそろえる）
  const b = row.training.status === "done" ? badgeOf.get(lowMail(row.email)) || null : null;
  const st = L.stepStates(progressOf.get(lowMail(row.email)) || null, { badge: b }, QUIZZES);
  return `<ul class="ls-mini">${st.map((s) => {
    const ic = s.state === "done" ? "ti-circle-check-filled" : s.state === "current" ? "ti-player-play" : s.state === "optional" ? "ti-circle-dashed" : "ti-circle";
    const q = s.quiz && s.quiz.best != null ? `・テスト最高 ${s.quiz.best}%` : "";
    return `<li><i class="ti ${ic}" aria-hidden="true" style="color:${s.state === "done" ? "#2f6420" : "var(--color-ink-muted)"}"></i><span>STEP${s.step.no} ${esc(s.step.title)}：${esc(STATE_LABEL[s.state])}${s.at ? ` ${esc(L.fmtDate(s.at))}` : ""}${esc(q)}</span></li>`;
  }).join("")}</ul>`;
}
function toggleDetail(btn) {
  const tr = $(`detail-${btn.dataset.who}`);
  if (!tr) return;
  const isOpen = btn.getAttribute("aria-expanded") === "true";
  btn.setAttribute("aria-expanded", String(!isOpen));
  btn.innerHTML = isOpen ? '<i class="ti ti-chevron-down" aria-hidden="true"></i>見る' : '<i class="ti ti-chevron-up" aria-hidden="true"></i>閉じる';
  tr.hidden = isOpen;
}
const MANUAL = '<small class="ls-manual">管理者の操作で済み</small>';
function trainingCell(t) {
  if (t.status === "done") return `<span class="ls-chip"><i class="ti ti-check" aria-hidden="true"></i> 完了${t.at ? ` ${esc(L.fmtDate(t.at))}` : ""}</span>${t.manual ? MANUAL : ""}`;
  if (t.status === "none") return '<span class="ls-chip no">未開始</span>';
  return `<span class="ls-chip mid">${esc(t.label)}</span>`;
}
function badgeCell(b) {
  if (!b) return '<span class="ls-chip no">まだ</span>';
  return `<span class="ls-chip badge"><i class="ti ti-award" aria-hidden="true"></i> ${esc(L.fmtDate(b.at) || "済")}</span><small class="ls-sub">${esc(b.by)}・${esc(b.basis)}</small>`;
}
function courseCell(c) {
  const cls = c.status === "done" ? "" : c.status === "partial" ? " mid" : " no";
  return `<span class="ls-chip${cls}">${esc(c.label)}</span>${c.manual ? MANUAL : ""}`;
}
function supportCell(r) {
  const s = r.support;
  const parts = [`単独 ${s.solo}`, `見守り付き（トレーニング） ${s.training}`, `見学 ${s.observe}`];
  return `<span class="ls-nums">${parts.map(esc).join("<br>")}</span>${r.assignedDone ? `<small class="ls-sub">担当の案件（伴走支援実施済以降）${r.assignedDone}件</small>` : ""}`;
}
// ---------- 担当トレーナー（2026-11-22） ----------
// 出す操作は trainer-rules.js の buildAssign と同じ権限（最後はサーバーが判定する）。練習モード中は本番の一覧を見ているので操作は出さない
let users = [], rosterIds = null;
const meIsAdmin = () => isAdmin(myRole);
const meIsTrainer = () => T.isTrainerId(me.email, users, rosterIds);
function trainerOptions(exclude) {
  const list = T.trainerIds(users, rosterIds)
    .map((id) => users.find((u) => lowMail(u._id) === lowMail(id)))
    .filter((u) => u && T.isCandidateUser(u) && !exclude.includes(lowMail(u._id)));
  return sortPeople(list, me.email).map((u) => ({ id: u._id, name: u.name || u._id }));
}
function assignControls(r) {
  if (isPracticeMode() || r.badge || !["", "staff", "admin", "trainee"].includes(r.role) || lowMail(r.email) === lowMail(me.email)) return "";
  if (r.roleLabel === "（ユーザー管理にいない）") return "";
  const a = r.assignment, has = L.hasTrainer(r);
  const isCur = has && lowMail(a.trainerId) === lowMail(me.email);
  const key = esc(r.email), nm = esc(r.name);
  const sel = (label) => {
    const opts = trainerOptions([lowMail(r.email), ...(has ? [lowMail(a.trainerId)] : [])]);
    if (!opts.length) return "";
    return `<span class="ls-asg-row"><select data-asg-sel="${key}" aria-label="${nm}さんの担当にするトレーナー"><option value="">トレーナーを選ぶ</option>${opts.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select>
      <button type="button" class="btn btn-secondary" data-asg="assign" data-asg-user="${key}" aria-label="${nm}さんに、選んだトレーナーを${label}">${label}</button></span>`;
  };
  const release = `<button type="button" class="btn btn-secondary" data-asg="release" data-asg-user="${key}" aria-label="${nm}さんの担当トレーナーを外す">外す</button>`;
  const take = `<button type="button" class="btn btn-primary" data-asg="take" data-asg-user="${key}" aria-label="${nm}さんの担当を引き受ける"><i class="ti ti-hand-stop" aria-hidden="true"></i>引き受ける</button>`;
  const parts = [];
  if (meIsTrainer() && !has) parts.push(take);
  if (meIsAdmin()) { parts.push(sel(has ? "付け替える" : "割り当てる")); if (a) parts.push(release); }
  else if (isCur) { parts.push(sel("付け替える")); parts.push(release); }
  return parts.filter(Boolean).length ? `<div class="ls-asg-ops" data-viewer-lock>${parts.join("")}</div>` : ""; // 割り当ては書き込み（閲覧のみなら止める・role.js）
}
function assignCell(r) {
  const a = r.assignment;
  let h;
  if (!a) h = r.badge ? '<span class="ls-dash">—</span>' : '<span class="ls-chip no">未定</span>';
  else {
    h = `<strong>${esc(a.trainerName)}</strong>${a.stale ? '<small class="ls-sub" style="color:#9b1f1f">名簿にいない（担当なしと同じ）</small>' : ""}`
      + `<small class="ls-sub">${esc(L.fmtDate(a.at) || "")}${a.byName ? `・${esc(a.byName)}` : ""}</small>${a.note ? `<small class="ls-sub">${esc(a.note)}</small>` : ""}`;
  }
  return h + assignControls(r);
}
async function doAssign(btn) {
  const email = btn.dataset.asgUser, action = btn.dataset.asg;
  const row = rows.find((x) => x.email === email);
  if (!row) return;
  const data = { action, userId: email };
  if (action === "assign") {
    const sel = [...document.querySelectorAll("[data-asg-sel]")].find((x) => x.dataset.asgSel === email);
    if (!sel || !sel.value) { toast("担当にするトレーナーを選んでください"); sel?.focus(); return; }
    data.trainerId = sel.value;
    const tname = sel.options[sel.selectedIndex].text;
    if (!confirm(`${row.name}さんの担当トレーナーを ${tname} さんにします。\n（Chat などでの連絡は自動では送られません）`)) return;
  } else if (action === "take") {
    if (!confirm(`${row.name}さんの担当トレーナーを引き受けます。\n${row.name}さんの画面に、あなたの名前が担当として出ます。`)) return;
  } else if (!confirm(`${row.name}さんの担当トレーナー（${row.assignment?.trainerName || ""} さん）を外します。\n${row.name}さんの画面は「担当トレーナーを調整中です」に戻ります。`)) return;
  btn.disabled = true;
  try {
    const res = (await httpsCallable(fns, "trainerAssign")(data)).data;
    row.assignment = res.assignment ? { ...res.assignment, stale: false } : null;
    toast(action === "release" ? `${row.name}さんの担当を外しました` : `${row.name}さんの担当トレーナーを ${res.assignment.trainerName} さんにしました`);
    renderTrainer();
    focusAfterAssign(email);
  } catch (e) {
    console.warn("[learning] trainerAssign", e);
    alert((e && e.message) || "保存できませんでした。時間をおいてもう一度お試しください。");
    // 先にほかの人が操作していた場合に備えて、その方の割り当てを読み直す（レビュー低1）
    try {
      const d = await getDoc(doc(prod, "appConfig", "trainerProgram", "assignments", email));
      const a = T.assignmentOf(d.exists() ? d.data() : null);
      row.assignment = a ? { ...a, stale: T.assignmentStale(a, users, rosterIds) } : null;
      renderTrainer();
      focusAfterAssign(email);
    } catch (_) { btn.disabled = false; }
  }
}
// 描き直すと押したボタンが消えるので、同じ方の操作へ。絞り込みから外れたら一覧の見出しへ（レビュー低2）
function focusAfterAssign(email) {
  const el = document.querySelector(`[data-asg-user="${CSS.escape(email)}"]`) || document.querySelector(`[data-asg-sel="${CSS.escape(email)}"]`);
  if (el) { el.focus(); return; }
  const h = $("trainerTitle"); h.setAttribute("tabindex", "-1"); h.focus();
}

function renderFilters() {
  const box = $("memberFilters");
  box.innerHTML = L.MEMBER_FILTERS.map((f) => {
    const n = L.filterMembers(areaRows(), f.key).length; // 都道府県の絞り込みと併用（件数も絞り込んだ後の数）
    return `<button type="button" class="ls-filter" data-filter="${esc(f.key)}" aria-pressed="${f.key === filterKey}"${f.hint ? ` title="${esc(f.hint)}"` : ""}>${esc(f.label)} <b>${n}</b></button>`;
  }).join("");
  const f = L.MEMBER_FILTERS.find((x) => x.key === filterKey);
  $("memberHint").textContent = f && f.hint ? `「${f.label}」＝${f.hint}` : "";
  const sel = $("memberAreaFilter");
  if (!sel.options.length) sel.innerHTML = SA.areaFilterOptions().map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
  sel.value = areaKey;
}
function areaCell(r) {
  if (r.noUser) return `<span class="sa-cell sa-none">—</span>`; // ユーザー管理にいない（本人が入力できない）
  const entered = SA.hasEnteredAreas(r.serviceAreas);
  return `<span class="sa-cell${entered && r.serviceAreas.length ? "" : " sa-none"}">${esc(SA.areasText(r.serviceAreas))}</span>`;
}
function renderTrainer() {
  renderFilters();
  const body = $("trainerBody");
  const list = L.filterMembers(areaRows(), filterKey);
  $("memberCsvBtn").disabled = !list.length;
  if (!rows.length) { body.innerHTML = `<p class="ls-note">まだ対象の方はいません。</p>`; return; }
  if (!list.length) { body.innerHTML = `<p class="ls-note">この絞り込みに当てはまる方はいません。</p>`; return; }
  const practiceNote = isPracticeMode() ? '<p class="ls-note">いまは練習モードです。担当トレーナーの割り当ては、本番に戻すとできます（一覧は本番の記録です）。</p>' : "";
  body.innerHTML = `${practiceNote}<div class="ls-tbl-wrap"><table class="ls-tbl"><thead><tr><th scope="col">名前</th><th scope="col">伺える地域</th><th scope="col">ロール</th><th scope="col">育成（STEP1〜5）</th><th scope="col">独り立ち</th><th scope="col">担当トレーナー</th><th scope="col">トレーナー</th><th scope="col">トレーナーコース</th><th scope="col">伴走支援の実施記録</th><th scope="col">最後に進んだ日</th><th scope="col">次にやること</th><th scope="col"><span class="ls-sr">進み具合</span></th></tr></thead><tbody>
    ${list.map((r, i) => `<tr>
      <td class="who"><strong>${esc(r.name)}</strong><small>${esc(r.email)}</small></td>
      <td data-k="伺える地域" class="ls-areas">${areaCell(r)}</td>
      <td data-k="ロール">${esc(r.roleLabel)}</td>
      <td data-k="育成">${trainingCell(r.training)}</td>
      <td data-k="独り立ち">${badgeCell(r.badge)}</td>
      <td data-k="担当トレーナー" class="ls-asg">${assignCell(r)}</td>
      <td data-k="トレーナー">${r.trainer ? '<span class="ls-chip">○<span class="ls-sr">トレーナー</span></span>' : '<span class="ls-dash">—</span>'}</td>
      <td data-k="トレーナーコース">${courseCell(r.course)}</td>
      <td data-k="伴走支援の実施記録">${supportCell(r)}</td>
      <td data-k="最後に進んだ日">${r.lastAt ? esc(L.fmtDate(r.lastAt)) : "—"}</td>
      <td data-k="次にやること" class="ls-next-cell">${esc(r.next)}</td>
      <td><button type="button" class="btn btn-secondary" data-who="${i}" aria-expanded="false" aria-controls="detail-${i}" aria-label="${esc(r.name)}さんの進み具合を見る"><i class="ti ti-chevron-down" aria-hidden="true"></i>見る</button></td>
    </tr>
    <tr class="ls-detail" id="detail-${i}" hidden><td colspan="12">${detailHtml(r)}</td></tr>`).join("")}
    </tbody></table></div>`;
}
function downloadCsv() {
  const list = L.filterMembers(areaRows(), filterKey);
  if (!list.length) return;
  const f0 = L.MEMBER_FILTERS.find((x) => x.key === filterKey) || L.MEMBER_FILTERS[0];
  // 都道府県でも絞っているときは、ファイル名と案内にその県（未入力）を足す
  const f = areaKey ? { ...f0, label: `${f0.label}_${areaKey === SA.AREA_FILTER_NONE ? "伺える地域未入力" : areaKey}` } : f0;
  const ymd = L.fmtDate(Date.now()).split("/").map((x) => x.padStart(2, "0")).join("");
  const url = URL.createObjectURL(new Blob([L.memberCsv(list)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `育成の一覧_${ymd}_${f.label}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`${list.length}人分を書き出しました（${f.label}）`);
}

async function loadTrainer(grants) {
  const safe = async (label, fn, fallback) => { try { return await fn(); } catch (e) { console.warn(`[learning] ${label}`, e.message); return fallback; } };
  const docsOf = (s) => s.docs.map((d) => ({ _id: d.id, ...d.data() }));
  const [progs, courses, checks, cases, asgs] = await Promise.all([
    safe("list", async () => docsOf(await getDocs(collection(prod, "learningProgress"))), []),
    safe("course", async () => docsOf(await getDocs(collection(prod, "appConfig", "trainerProgram", "course"))), []),
    safe("checklists", async () => docsOf(await getDocs(query(collection(prod, "supportChecklists"), where("performance.mode", "in", L.SUPPORT_MODES)))), []),
    safe("cases", async () => docsOf(await getDocs(query(collection(prod, "cases"), where("status", "in", L.STATUSES_FROM_DONE_SUPPORT)))), []),
    safe("assignments", async () => docsOf(await getDocs(collection(prod, "appConfig", "trainerProgram", "assignments"))), []),
  ]);
  progressOf = new Map(progs.map((p) => [lowMail(p._id), p]));
  badgeOf = L.earliestBadges(grants);
  rows = L.memberRows({
    users, progresses: Object.fromEntries(progs.map((p) => [p._id, p])), badges: grants, rosterIds,
    courses: Object.fromEntries(courses.map((c) => [c._id, c])),
    checklists: Object.fromEntries(checks.map((c) => [c._id, c])),
    cases: cases.map((c) => ({ _id: c._id, status: c.status, assignedUserId: c.assignedUserId || "" })),
    assignments: Object.fromEntries(asgs.map((x) => [x._id, x])),
  }, QUIZZES);
  renderTrainer();
}
$("memberFilters").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filter]");
  if (!b) return;
  filterKey = b.dataset.filter;
  renderTrainer();
  const again = $("memberFilters").querySelector(`[data-filter="${filterKey}"]`); if (again) again.focus();
});
$("memberCsvBtn").addEventListener("click", downloadCsv);
$("memberAreaFilter").addEventListener("change", (e) => { areaKey = e.target.value; renderTrainer(); });

// ---------- はじまり ----------
onAuthStateChanged(auth, async (user) => {
  if (!user || !user.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  myRole = await gateRole(db, user);
  if (!myRole) return;
  applyViewerMode(myRole);
  me = { email: user.email, name: myRole.name || user.displayName || user.email };
  const ue = $("userEmail"); if (ue) ue.textContent = user.displayName || user.email;
  $("logoutBtn").addEventListener("click", () => signOut(auth).then(() => location.href = "/index.html"));

  try {
    const s = await getDoc(doc(prod, "learningProgress", me.email));
    progress = s.exists() ? s.data() : null;
    saved = progress;
  } catch (e) { console.warn("[learning] progress", e.message); progress = null; }
  // 練習生は本番のバッジ・名簿・設定を読めない（ルール）。読めなければ表示を省く
  let grants = [];
  try { const s = await getDocs(collection(prod, "supportBadges")); grants = s.docs.map((d) => ({ _id: d.id, ...d.data() })); } catch (_) {}
  badge = grants.find((g) => g.userId === me.email) || null;

  // 自分の伺える地域（本人は自分の users を読める＝練習生も読める）。読めなければカードを出さない
  try {
    const s = await getDoc(doc(prod, "users", me.email));
    const d = s.exists() ? s.data() : {};
    myAreas = { loaded: true, areas: Array.isArray(d.serviceAreas) ? SA.normalizeAreas(d.serviceAreas) : null, at: d.serviceAreasUpdatedAt || null };
  } catch (e) { console.warn("[learning] my serviceAreas", e.message); }

  const cur = states().find((s) => s.state === "current");
  if (cur) open.add(cur.step.id);
  $("gate").style.display = "none";
  $("doc").style.display = "block";
  renderTop();
  renderAreaCard();
  buildSteps();
  // 自分の担当トレーナー（独り立ち前の人だけ。読めなければ何も出さない）
  if (!badge) {
    realCallable(fns, "trainerMyAssignment")({}).then((r) => {
      myTrainer = { loaded: true, a: r.data && r.data.assignment ? r.data.assignment : null };
      renderTop();
      // OJT の段は担当の1文だけ書き換える（ほかの部分を描き直さない・レビュー低3）
      const ojt = STEPS.find((x) => x.ojt);
      const box = ojt && $(`rest-${ojt.id}`)?.querySelector(".ls-ojt-who");
      if (box) { const tmp = document.createElement("div"); tmp.innerHTML = restHtml(ojt, stepInfoOf(ojt.id)); const n = tmp.querySelector(".ls-ojt-who"); if (n) box.innerHTML = n.innerHTML; }
    }).catch((e) => console.warn("[learning] trainerMyAssignment", e && e.message));
  }

  // トレーナー（appConfig/supportTrainers・users の氏名）と管理者には一覧を出す
  if (hasRole(myRole, ROLE.TRAINEE)) return;
  try { const s = await getDocs(collection(prod, "users")); users = s.docs.map((d) => ({ _id: d.id, ...d.data() })); } catch (_) {}
  try { const d = await getDoc(doc(prod, "appConfig", "supportTrainers")); if (d.exists()) rosterIds = d.data().ids || null; } catch (_) {}
  if (isAdmin(myRole) || T.isTrainerId(me.email, users, rosterIds)) { // 大文字小文字を区別しない（操作の判定とそろえる）
    $("trainerSec").hidden = false;
    await loadTrainer(grants);
  }
});

