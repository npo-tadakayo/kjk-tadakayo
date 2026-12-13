import { esc } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { jstParts, jstMonthKey, shiftMonth } from "./jst-date.js"; // 日付の組み立ての正本（JST固定・2026-12-13 第3段 3-3）
import { yen } from "./money-format.js"; // 円の表示の正本（2026-12-12 CRM改良 2-2b・決定22・23）
import { gateRole, applyViewerMode, hasRole, isAdmin as isAdminRole, ROLE } from "/js/role.js";
import { triageWaitingCases } from "/js/triage-wait.js"; // 振り分け待ち（担当がいない・終わっていない案件。自分が受け持つ県の分・管理者と次田さんは全部・2026-12-14 第1段）
import { homeCardInfo } from "/js/learning-core.js"; // 練習生のホームの育成コースのカード（2026-12-13 U2b）
import { QUIZZES } from "/js/learning-quiz.js";
import { getAuth, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, getProdFirestore, collection, query, orderBy, where, limit, onSnapshot, doc, getDoc, getDocs, setDoc, serverTimestamp }
  from "/js/fs.js";
import { STATUS_LABELS, STATUS_COLORS, SOURCE_LABELS, PHASES, LOST, ENGAGED_STATUSES, DEADLINE, daysUntilDeadline, resolveDeadline, deadlineLabel }
  from "/js/constants.js";
import { matchAssignee, bindPrefSelect, ASSIGNEE_ME } from "/js/assignee-filter.js";
import { todoCounts, TODO_LABELS } from "/js/ship-flow.js";
import { todayYmdJst, todayVisitsSummary, buildUserNames, timeLabel, FORMAT_LABELS } from "/js/schedule-core.js";
import { countStale, resolveStaleConfig } from "/js/case-progress.js"; // 止まっている案件（案件一覧の進み具合の帯と同じ関数・2026-12-13 U2a）
import { countDue, resolveReplyWaitConfig, REPLY_STATE } from "/js/reply-wait.js"; // 返事待ち（印を付けて送った記録のうち、設定の日数を過ぎたもの・2026-12-13 U10）

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const prodDb = getProdFirestore(app); // users（はじめての方へを閉じた記録）は練習モード中も本番

// ファネル用グルーピング（ENGAGED は constants.js の ENGAGED_STATUSES＝SSOT。今日やることカードとも共有）
const ENGAGED = ENGAGED_STATUSES;
const APPLIED = [10, 11, 12, 13];
const ADOPTED = [11, 12, 13];


// ===== 今日やること（先頭カード） =====
// cases / shipments それぞれ「読み込み中」「取得できませんでした」「件数」の3状態を持つ。
let todoCases = null;      // null=読み込み中 / 配列=取得済み
let todoCasesError = false;
let todoShipments = null;
let todoShipmentsError = false;
let myEmail = "";
let amAdmin = false;     // 振り分け待ちの範囲（管理者は全部）
let officesById = null;  // 案件の県を引く（届くまでは null）。振り分け待ちの範囲が「受け持つ県」の人は、届くまで行を出さない
let allCasesCache = []; // 担当の切替で集計し直すために持っておく（対象外を除く）
let appSettings = {};   // appConfig/settings（止まっている案件の日数 stageStale を読む。届くまでは既定値）
let caseOwners = {};    // caseId → 担当。出荷の担当照合用なので対象外の案件も含める（出荷画面と同じ範囲）
let caseById = {};      // caseId → 案件（対象外も含む）。返事待ちの判定（案件の状態が進んだか・対象外か）に使う
let replyWaiting = null; // 返事待ちの印が付いた対応記録（印が waiting のもの）。null=読み込み中
let replyWaitingError = false;
const REPLY_READ_LIMIT = 500; // 返事待ちの印を読む上限（新しい順）。当たったら注記を出す

// 「担当：自分の分」のとき、案件は担当営業が自分のもの、出荷は元の案件の担当営業が自分のものだけを数える。
// 「新しく届いた問い合わせ」「担当営業が決まっていない案件」はまだ誰の担当でもないので、常に全員分を数える。
function mineOnly() { return document.getElementById("assigneeFilter")?.value === ASSIGNEE_ME; }
function myCases(cases) {
  return mineOnly() ? cases.filter((c) => matchAssignee(c.assignedUserId, ASSIGNEE_ME, myEmail)) : cases;
}
function myShipments(ships) {
  if (!mineOnly() || !ships) return ships;
  return ships.filter((s) => matchAssignee(caseOwners[s.caseId], ASSIGNEE_ME, myEmail));
}

function countRow(data, error, fn) {
  if (error) return { state: "error" };
  if (!data) return { state: "loading" };
  return { state: "ok", count: data.filter(fn).length };
}

function todoRowHtml({ icon, label, href, state, count, countText, tone, note }) {
  let right;
  if (state === "loading") right = `<span class="todo-count todo-count-muted">集計中…</span>`;
  else if (state === "error") right = `<span class="todo-count todo-count-error">取得できませんでした</span>`;
  else right = count > 0
    ? `<span class="todo-count ${tone === "warn" ? "todo-count-warn" : "todo-count-active"}">${countText || `${count}件`}</span>`
    : `<span class="todo-count todo-count-zero">なし</span>`;
  return `<div class="todo-row">
    <div class="todo-icon"><i class="ti ${icon}" aria-hidden="true"></i></div>
    <div class="todo-label">${label}${note ? `<div class="todo-hint" data-todo-note>${esc(note)}</div>` : ""}</div>
    ${right}
    <a class="btn btn-secondary todo-open" href="${href}">開く</a>
  </div>`;
}

function renderTodo() {
  const el = document.getElementById("todoList");
  if (!el) return;
  const allTodo = todoCases;
  const todoCasesV = todoCases ? myCases(todoCases) : todoCases;
  const todoShipmentsV = myShipments(todoShipments);
  // 「自分の分」の出荷は案件の担当で判定するので、案件が届くまでは集計中・取れなければ取得失敗にする（0件と誤表示しない）
  const shipPending = mineOnly() && !todoCases && !todoCasesError;
  const shipError = todoShipmentsError || (mineOnly() && todoCasesError);
  // 遷移先が覚えている担当（別の人など）より、ホームで見ている範囲を優先させるため、全員分でも明示する
  const me = mineOnly() ? "assignee=me" : "assignee=all";
  const withMe = (href) => href + (href.includes("?") ? "&" : "?") + me;
  // 出荷の件数は ship-flow.js の todoCounts（状態の分け方を供給管理と同じにする・2026-10-21）
  const shipData = shipPending ? null : todoShipmentsV;
  const shipTc = shipData && !shipError ? todoCounts(shipData) : null;
  const shipRow = (key) => shipError ? { state: "error" } : !shipTc ? { state: "loading" } : { state: "ok", count: shipTc[key] };
  const st = todoCasesV ? countStale(todoCasesV, new Date(), resolveStaleConfig(appSettings)) : null;
  const stale = { icon: "ti-hourglass", label: "止まっている案件", href: "/cases.html?stale=warn",
    ...(todoCasesError ? { state: "error" } : !st ? { state: "loading" }
      : { state: "ok", count: st.total, tone: st.alert > 0 ? "alert" : "warn",
          countText: st.alert > 0 && st.warn > 0 ? `赤${st.alert}件・黄${st.warn}件` : st.alert > 0 ? `赤${st.alert}件` : `黄${st.warn}件` }) };
  // 返事待ち: 印を付けて送ってから設定の日数（既定3日・土日も数える）たったもの。担当は案件の担当（自分の分のときは自分の案件だけ）
  const rcfg = resolveReplyWaitConfig(appSettings);
  const replyRow = { icon: "ti-mail-question", label: `返事待ち（${rcfg.days}日以上）`, href: `/exchanges.html?waiting=1&minDays=${rcfg.days}`, // 一覧も「返事待ち・N日以上」で開く（担当は withMe が同じ範囲にする＝件数が合う）
    ...(replyWaitingError || todoCasesError ? { state: "error" } : !replyWaiting || !todoCases ? { state: "loading" }
      : { state: "ok", tone: "warn",
          count: countDue(replyWaiting, caseById, new Date(), rcfg, { match: (k) => !mineOnly() || matchAssignee(k.assignedUserId, ASSIGNEE_ME, myEmail) }), // 案件ごとに1件
          ...(replyWaiting.length >= REPLY_READ_LIMIT ? { note: `新しい順に最大${REPLY_READ_LIMIT}件までを数えています` } : {}) }) };
  // 振り分け待ち: 0件のときは行を出さない（受け持ちのない人のホームに「なし」を並べない）。県は案件→事業所→住所で決める
  const triageRow = (() => {
    if (todoCasesError) return null;
    if (!todoCases || !officesById) return null;
    const n = triageWaitingCases(todoCases, { settings: appSettings, myEmail, isAdmin: amAdmin, officesById }).length;
    return n > 0 ? { icon: "ti-route", label: "振り分け待ち（担当がまだいない案件）", href: "/cases.html?triage=wait", state: "ok", count: n, tone: "warn" } : null;
  })();
  const rows = [
    { icon: "ti-inbox", label: "新しく届いた問い合わせ", href: "/cases.html?status=1",
      ...countRow(allTodo, todoCasesError, (c) => c.status === 1) },
    ...(triageRow ? [triageRow] : []),
    { icon: "ti-user-question", label: "担当営業が決まっていない案件", href: "/cases.html?assigned=none",
      ...countRow(allTodo, todoCasesError, (c) => ENGAGED.includes(c.status) && !c.assignedUserId) },
    // 止まっている案件: 進み具合の帯で黄・赤のもの。赤があれば赤、黄だけなら黄（案件一覧の ?stale=warn と同じ数）
    stale,
    replyRow,
    { icon: "ti-users", label: "伴走支援待ち", href: "/cases.html?status=7",
      ...countRow(todoCasesV, todoCasesError, (c) => c.status === 7) },
    // リンクは ?todo= でその区分だけを開く（件数と同じ ship-flow.js の todoKeyOf・2026-12-13 2-6c・W5）
    { icon: "ti-file-pencil", label: TODO_LABELS.draft, href: "/supply.html?tab=shipments&todo=draft",
      ...shipRow("draft") },
    // 出荷指示を出して倉庫の発送を待っているもの。発送済は倉庫の担当が押すので、依頼した人は待つだけ
    { icon: "ti-truck-delivery", label: TODO_LABELS.requested, href: "/supply.html?tab=shipments&todo=requested",
      ...shipRow("requested") },
    { icon: "ti-receipt", label: TODO_LABELS.unbilled, href: "/supply.html?tab=shipments&todo=unbilled",
      ...shipRow("unbilled") },
    { icon: "ti-cash", label: TODO_LABELS.unpaid, href: "/supply.html?tab=shipments&todo=unpaid",
      ...shipRow("unpaid") },
    { icon: "ti-receipt-2", label: TODO_LABELS.noReceipt, href: "/supply.html?tab=shipments&todo=noReceipt",
      ...shipRow("noReceipt") },
  ];
  // 新しく届いた問い合わせ・担当が決まっていない案件は、まだ誰の担当でもないので全員分のまま
  const shared = (href) => href.includes("assigned=none") || href.includes("status=1") || href.includes("triage=wait");
  el.innerHTML = rows.map((r) => ({ ...r, href: shared(r.href) ? r.href : withMe(r.href) }))
    .map(todoRowHtml).join("");
}

// ===== 練習生だけ: 育成コースの進み具合（2026-12-13 U2b・決定9） =====
// 練習生はロール（ROLE.TRAINEE）で出し分ける（練習モードかどうかではない）。読むのは本番DBの learningProgress/{自分}。
// 読めない・まだ無いときも STEP1 と次にやることを出す（カードを隠さない）。
// ctx に badge を渡さない: 練習生は本番のバッジを読めず（ルール）、バッジが付くとスタッフに変わるので、練習生に独り立ちは無い。
async function initTraineeCard(email) {
  const card = document.getElementById("traineeCard");
  const body = document.getElementById("traineeBody");
  if (!card || !body) return;
  let progress = null;
  try {
    const snap = await getDoc(doc(prodDb, "learningProgress", email));
    progress = snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn("learningProgress の読み取りに失敗:", e.message);
  }
  const c = homeCardInfo(progress, {}, QUIZZES);
  const head = c.stepNo ? `いまは STEP${c.stepNo}「${c.stepTitle}」` : "すべてのステップが済みました";
  body.innerHTML = `
    <p class="trainee-step">${esc(head)}</p>
    <p class="trainee-meta">${c.reached ? `STEP${c.reached} まで済` : "これから STEP1"} ／ 全${c.total}ステップ（STEP6 は任意）</p>
    <p class="trainee-next"><strong>次にやること：</strong>${esc(c.next)}</p>
    <!-- 練習モードの課題の残りは「次にやること」の文に入っている（nextAction）ので、ここで二重に出さない -->
    <a class="btn btn-primary" href="/learning.html" data-viewer-ok>育成コースを開く</a>`;
  card.style.display = "block";
}

// ===== はじめての方へ（3ステップ・初回のみ表示） =====
// users/{自分のメール} の onboardingDismissedAt が無いときだけ表示する。
// 読み取りに失敗したら表示しない（邪魔にならない側に倒す）。
async function initOnboarding(email) {
  const card = document.getElementById("onboardingCard");
  if (!card) return;
  try {
    const snap = await getDoc(doc(prodDb, "users", email));
    if (snap.exists() && snap.data().onboardingDismissedAt) return;
  } catch (e) {
    return;
  }
  card.style.display = "block";
  const dismissBtn = document.getElementById("onboardingDismissBtn");
  dismissBtn?.addEventListener("click", async () => {
    card.style.display = "none";
    try {
      await setDoc(doc(prodDb, "users", email), { onboardingDismissedAt: serverTimestamp() }, { merge: true });
    } catch (e) {
      console.warn("onboardingDismissedAt の保存に失敗:", e.message);
    }
  });
}

let deadline = DEADLINE;
function updateDeadlineBanner() {
  const days = daysUntilDeadline(deadline);
  const banner = document.getElementById("deadlineBanner");
  banner.style.display = "flex";
  banner.className = days <= 3 ? "deadline-banner danger" : days <= 30 ? "deadline-banner warn" : "deadline-banner safe";
  document.getElementById("deadlineText").textContent =
    `令和8年度 助成金申請受付中（期限: ${deadlineLabel(deadline)} — あと ${days} 日）`;
}

function statCard(icon, num, label, color) {
  return `<div class="stat-card">
    <div class="stat-icon" style="color:${color}"><i class="ti ${icon}" aria-hidden="true"></i></div>
    <div><div class="stat-num">${num}</div><div class="stat-label">${label}</div></div>
  </div>`;
}
function barRow(label, count, total, color) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return `<div class="bar-row">
    <div class="bar-label">${label}</div>
    <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>
    <div class="bar-count">${count}</div>
  </div>`;
}

// 月次の新規案件推移（直近6か月・receivedAt 基準）— B3
function monthlyTrend(cases) {
  const now = jstParts(new Date()); // 月の区切りは JST（端末の時計の地域に左右されない・2026-12-13 3-3）
  const months = [];
  const idx = {};
  for (let i = 5; i >= 0; i--) {
    const t = shiftMonth(now.y, now.m, -i);
    const key = `${t.y}-${String(t.m).padStart(2, "0")}`;
    idx[key] = months.length;
    months.push({ key, label: `${t.m}月`, count: 0 });
  }
  cases.forEach((c) => {
    const ts = c.receivedAt; if (!ts) return;
    const key = jstMonthKey(ts); // ts は Timestamp・Date・ISO 文字列のどれでも読める
    if (key in idx) months[idx[key]].count++;
  });
  return months;
}
function renderTrend(cases) {
  const months = monthlyTrend(cases);
  const max = Math.max(1, ...months.map((m) => m.count));
  const el = document.getElementById("trendChart");
  if (months.every((m) => m.count === 0)) {
    el.innerHTML = `<div class="empty-state" style="padding:20px"><i class="ti ti-chart-bar" aria-hidden="true"></i><p>直近6か月の新規案件はまだありません</p></div>`;
    return;
  }
  el.innerHTML = `<div style="display:flex;align-items:flex-end;gap:10px;height:150px">${months.map((m) => {
    const h = Math.max(2, Math.round((m.count / max) * 120));
    return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;height:100%">
      <div style="font-size:12px;font-weight:600">${m.count}</div>
      <div style="width:100%;max-width:44px;height:${h}px;background:linear-gradient(180deg,#4a86c4,#3a6e9e);border-radius:4px 4px 0 0" title="${m.label} ${m.count}件"></div>
      <div style="font-size:12px;color:var(--color-ink-muted)">${m.label}</div>
    </div>`;
  }).join("")}</div>`;
}

function render(cases) {
  const total = cases.length;
  const cnt = (arr) => cases.filter((c) => arr.includes(c.status)).length;
  const engaged = cnt(ENGAGED);
  const applied = cnt(APPLIED);
  const adopted = cnt(ADOPTED);
  const completed = cases.filter((c) => c.status === 13).length;
  const lost = cases.filter((c) => c.status === LOST).length;

  const subsidyTotal = cases.filter((c) => c.status !== LOST)
    .reduce((s, c) => s + (Number(c.expectedSubsidyAmount) || 0), 0);
  let bt = 0, usb = 0;
  cases.filter((c) => c.status !== LOST).forEach((c) => {
    (c.cardReaders || []).forEach((r) => {
      const q = (Number(r.subsidyQty) || 0) + (Number(r.extraQty) || 0);
      if (r.type === "BT") bt += q; else if (r.type === "USB") usb += q;
    });
  });

  document.getElementById("statGrid").innerHTML = [
    statCard("ti-inbox", total, "総案件数", "#3a6e9e"),
    statCard("ti-checkbox", engaged, "受注（確定以降）", "#238e3a"),
    statCard("ti-file-check", applied, "申請完了以降", "#a21caf"),
    statCard("ti-flag-check", completed, "案件完了", "#065f46"),
    statCard("ti-circle-x", lost, "失注", "#6b7280"),
    statCard("ti-cash", yen(subsidyTotal), "想定補助額合計", "#c87a1f"),
    statCard("ti-device-mobile", `BT ${bt} / USB ${usb}`, "カードリーダー台数", "#3a6e9e"),
  ].join("");

  // ファネル
  const funnel = [
    ["問い合わせ・見積もり", total, "#3a6e9e"],
    ["受注確定以降", engaged, "#238e3a"],
    ["申請完了以降", applied, "#a21caf"],
    ["採択以降", adopted, "#be185d"],
    ["案件完了", completed, "#065f46"],
  ];
  document.getElementById("funnelEl").innerHTML =
    funnel.map(([l, n, c]) => barRow(l, n, total, c)).join("");

  // フェーズ別（5フェーズ＋失注）— A1
  const phaseRows = PHASES.map((p) =>
    barRow(p.label, cases.filter((c) => p.statuses.includes(c.status)).length, total, p.color));
  phaseRows.push(barRow(STATUS_LABELS[LOST], lost, total, STATUS_COLORS[LOST]));
  document.getElementById("statusBreakdown").innerHTML = phaseRows.join("");

  // 流入元別
  const sources = ["lp_inquiry", "mitsumori_quote", "manual"];
  const srcColors = { lp_inquiry: "#3a6e9e", mitsumori_quote: "#238e3a", manual: "#9a8e78" };
  document.getElementById("sourceBreakdown").innerHTML =
    sources.map((s) => barRow(SOURCE_LABELS[s], cases.filter((c) => c.source === s).length, total, srcColors[s])).join("");

  renderTrend(cases);
}

// ===== 今日の訪問カード（cases の購読結果から作る。追加の読み込みは users の1回だけ）=====
let usersList = [];
let visitCases = null;   // 最後に描いた案件（日付が変わったときに、読み直さずに描き直すため）
let visitDay = "";       // 最後に描いた JST の日付
// ホームを開いたまま JST の 0 時を越えても、前日の訪問が残らないようにする（1分ごと・タブに戻ったとき）
function refreshVisitsIfDayChanged() {
  if (visitCases && visitDay !== todayYmdJst()) renderVisits(visitCases);
}
setInterval(refreshVisitsIfDayChanged, 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshVisitsIfDayChanged(); });
function renderVisits(cases) {
  visitCases = cases;
  visitDay = todayYmdJst();
  const r = todayVisitsSummary(cases, visitDay, myEmail, buildUserNames(usersList, cases));
  document.getElementById("visitTitle").textContent = `今日の訪問 ${r.all}件`;
  document.getElementById("visitMineLink").style.display = r.mine > 0 ? "" : "none";
  const body = document.getElementById("visitBody");
  if (!r.all) {
    body.innerHTML = `<p class="todo-hint">今日の訪問予定はありません。訪問が決まったら、案件詳細の「訪問予定日」を入れると、ここと「予定」画面に出ます。</p>`;
    return;
  }
  // 予定の担当名は schedule-core の assigneeNameOf が users 優先で解決済み（担当なしの予定だけ「担当未割当」）
  body.innerHTML = `<p class="todo-hint"><strong>あなたの訪問 ${r.mine}件</strong> ／ 全体 ${r.all}件</p>
    <div class="todo-list">${r.rows.map((e) => `
      <div class="todo-row">
        <div class="todo-icon"><i class="ti ${e.format === "online" ? "ti-video" : e.format === "onsite" ? "ti-building" : "ti-calendar-event"}" aria-hidden="true"${e.format ? ` title="${FORMAT_LABELS[e.format]}"` : ""}></i></div>
        <div class="todo-label"><strong style="font-variant-numeric:tabular-nums">${esc(timeLabel(e.timeFrom, e.timeTo))}</strong>
          ${e.format ? `<span style="font-size:12px;color:var(--color-ink-muted)">（${FORMAT_LABELS[e.format]}）</span>` : ""}
          <a href="/case-detail.html?id=${esc(e.id)}" data-viewer-ok>${esc([e.corpName, e.officeName].filter(Boolean).join(" ") || "（事業所名なし）")}</a>
          <span style="font-size:12px;color:var(--color-ink-muted)">${e.mine ? "あなた" : esc(e.assignedUserName || "担当未割当")}</span></div>
      </div>`).join("")}</div>
    ${r.more ? `<p class="todo-hint" style="margin-top:8px">ほか ${r.more}件（「カレンダーで見る」で全部見られます）</p>` : ""}`;
}

onAuthStateChanged(auth, async (user) => {
  if (!user || !user.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  const myRole = await gateRole(db, user);
  if (!myRole) return;
  applyViewerMode(myRole);
  document.getElementById("userEmail").textContent = user.displayName || user.email;
  document.getElementById("logoutBtn").addEventListener("click",
    () => signOut(auth).then(() => location.href = "/index.html"));
  // 練習生には「はじめての方へ」の代わりに育成コースの進み具合を出す。スタッフ以上は今までどおり
  if (hasRole(myRole, ROLE.TRAINEE)) initTraineeCard(user.email); else initOnboarding(user.email);
  myEmail = user.email;
  amAdmin = isAdminRole(myRole);
  // 統計とファネルも「自分の分」に合わせる（担当営業が決まっていない案件の行だけは全員分）
  // 一度も選んだことがない人は「自分の分」で始める。選んだ人は今までどおり覚えた値（loadPref の既定値が ME になる）
  const assigneeSel = document.getElementById("assigneeFilter");
  if (assigneeSel) assigneeSel.value = ASSIGNEE_ME;
  bindPrefSelect(assigneeSel, "home.assignee", () => {
    if (todoCases) render(myCases(allCasesCache));
    renderTodo();
  });
  updateDeadlineBanner();
  try { const ss = await getDoc(doc(db, "appConfig", "settings")); if (ss.exists()) { appSettings = ss.data(); deadline = resolveDeadline(appSettings); updateDeadlineBanner(); renderTodo(); } } catch (_) {}

  // 担当者名の補完用（読めなければ案件の名前だけで補う）
  try { usersList = (await getDocs(collection(db, "users"))).docs.map((d) => ({ _id: d.id, ...d.data() })); } catch (_) { usersList = []; }
  // 事業所（案件の都道府県を引く。振り分け待ちの範囲に使う）。読めなければ県は不明として数える（全部の範囲の人には影響しない）
  onSnapshot(collection(db, "offices"), (snap) => {
    officesById = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    renderTodo();
  }, () => { officesById = {}; renderTodo(); });
  const q = query(collection(db, "cases"), orderBy("receivedAt", "desc"));
  onSnapshot(q, (snap) => {
    const everyCase = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    caseOwners = Object.fromEntries(everyCase.map((c) => [c._id, c.assignedUserId]));
    caseById = Object.fromEntries(everyCase.map((c) => [c._id, c]));
    const cases = everyCase.filter((c) => !c.archived);
    document.getElementById("loadingEl").style.display = "none";
    document.getElementById("dashContent").style.display = "block";
    allCasesCache = cases;
    render(myCases(cases));
    todoCases = cases;
    todoCasesError = false;
    renderTodo();
    renderVisits(cases);
  }, () => {
    todoCasesError = true;
    document.getElementById("visitBody").innerHTML = `<p class="todo-hint">今日の訪問を取得できませんでした</p>`;
    renderTodo();
  });

  // 返事待ち（印が waiting の対応記録。新しい順に最大500件。日数・案件の状態の判定は画面で行う＝reply-wait.js）
  onSnapshot(query(collection(db, "activities"), where("awaitReply", "==", true), where("replyState", "==", REPLY_STATE.WAITING), orderBy("occurredAt", "desc"), limit(REPLY_READ_LIMIT)), (snap) => {
    replyWaiting = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    replyWaitingError = false;
    renderTodo();
  }, () => {
    replyWaitingError = true;
    renderTodo();
  });

  // 出荷（今日やることカードの下4行のみで使用。統計カードは触らない）
  onSnapshot(collection(db, "shipments"), (snap) => {
    todoShipments = snap.docs.map((d) => d.data()).filter((s) => s.status !== "canceled");
    todoShipmentsError = false;
    renderTodo();
  }, () => {
    todoShipmentsError = true;
    renderTodo();
  });
});
