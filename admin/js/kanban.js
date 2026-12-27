import { esc as escHtml } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { gateRole, applyViewerMode, isAdmin } from "/js/role.js";
import { getAuth, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, orderBy, onSnapshot,
  doc, getDoc, getDocs, where, updateDoc, addDoc, serverTimestamp }
  from "/js/fs.js";
import {
  STATUS_LABELS, STATUS_COLORS, SOURCE_LABELS_SHORT, PHASES, LOST,
  phaseOf, phaseEntryStatus, STALE_DAYS, TERMINAL, ACTIVE_PRE_APPLY,
  DEADLINE, daysUntilDeadline, daysSince, resolveDeadline, deadlineLabel,
  referralLabel, LOST_REASONS, lostReasonLabel,
} from "/js/constants.js";
import { visitShort } from "/js/schedule-core.js";
import { serviceTypeBadge } from "/js/service-types.js"; // 事業種別のラベル（2026-11-01）
import { askLostReason } from "/js/case-detail-util.js";
// 手で「受注確定」にしたときの受注日の補い（設計書 CRM改善_設計書_20261110 §3 点検10・2026-11-10）
import { orderedAtFillNeeded, ORDERED_AT_FILLED_NOTE } from "/js/record-gaps.js";
import { orderConsentNoticeOf } from "/js/record-gaps.js"; // 承諾書の取り直し（2026-11-12）
// 見積もり必須・承諾書のサイン＝発注（2026-11-12・設定 appConfig/settings.orderByConsent がオンのときだけ）
import { orderByConsentOn, statusChangeGuard, blockedStatusOptions, manualStatusNote } from "/js/order-consent.js";
import { matchAssignee, fillAssigneeSelect, bindPrefSelect, toMs } from "/js/assignee-filter.js";
import { assigneeLabel, userNameMap } from "/js/assignee-label.js"; // 担当の名前は ID からユーザー一覧で引く（2026-12-13 U2a）
// 完了(13)にするときの警告（案件詳細と同じ判定。設計 §6 W）
import { matchesSearch, caseSearchFields } from "/js/search-rules.js"; // 文字のゆれを吸収する検索（2026-12-13 2-5b・S5・S6）
import { attachSelectFilterById } from "/js/select-filter.js"; // 打って絞れる入力欄（2-5b・S7）
import { areaOf } from "/js/area.js"; // 市町村で探すため（住所からの推測も案件一覧と同じ・2-5b レビュー中4）
import { completionWarnings } from "/js/case-complete-check.js";
import { isCompleting, completionConfirmText, completionActivityNote,
  isFinishingSupport, invoicePending, invoicePromptText, invoicePromptUrl, invoicePromptNote } from "/js/screen-rules.js";
import { handoverNeeded, askReaderHandover, handoverUrl, handoverNote, handoverPatch } from "/js/reader-handover.js"; // カードリーダーをどうしたか（2026-12-27）
import { statusChangePatch } from "/js/case-progress.js"; // 状態を変えた日時（進み具合の帯・2026-11-12）

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// カンバン列 = 5フェーズ ＋ 失注（別枠）
const COLUMNS = [
  ...PHASES.map((p) => ({ key: `p${p.id}`, label: p.label, color: p.color, statuses: p.statuses, lost: false })),
  { key: "lost", label: STATUS_LABELS[LOST], color: STATUS_COLORS[LOST], statuses: [LOST], lost: true },
];
function columnOf(status) {
  if (Number(status) === LOST) return "lost";
  const ph = phaseOf(status);
  return ph ? `p${ph.id}` : null;
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.style.display = "block";
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.display = "none"; }, 2500);
}

// 読み込みに失敗したときの知らせ（2026-12-12 CRM改良 2-3・ズレ一覧 W1）。「読み込み中」のまま止めない。
// 案件そのもの（what が "案件"）: 一度も読めていなければ読み込み中の表示を知らせに差し替え、一覧を描かない（casesLoadFailed）。
//   一度読めたあとの失敗は、表示が古いままであることを知らせる。それ以外（事業所・重複の確定）は案内だけ出す
let casesLoadedOnce = false, casesLoadFailed = false;
function showLoadFailed(what, e) {
  const reason = (e && (e.code || e.message)) || "不明なエラー";
  console.error(`${what}の読み込みに失敗`, e);
  if (what === "案件" && !casesLoadedOnce) {
    casesLoadFailed = true;
    const el = document.getElementById("loadingEl");
    el.style.display = "block";
    el.setAttribute("role", "alert");
    el.setAttribute("aria-busy", "false");
    el.innerHTML = `<p style="margin:12px 0;color:#8a1c1c;font-weight:600">案件を読み込めませんでした。画面を読み込み直してください（${escHtml(reason)}）</p>`;
  } else if (what === "案件") {
    toast("案件の更新を読み込めませんでした（表示は古いままです）。画面を読み込み直してください");
  } else {
    toast(`${what}を読み込めませんでした（一部の表示が欠けます）。画面を読み込み直してください`);
  }
}

// appConfig/settings（紹介元の一覧などを持つ）
let appSettings = {};
let deadline = DEADLINE;
function updateDeadlineBanner() {
  const days = daysUntilDeadline(deadline);
  const banner = document.getElementById("deadlineBanner");
  const text = document.getElementById("deadlineText");
  banner.style.display = "flex";
  if (days <= 3) { banner.className = "deadline-banner danger";
    text.textContent = `申請期限まで残り ${days} 日！今すぐ対応が必要な案件を確認してください`; }
  else if (days <= 30) { banner.className = "deadline-banner warn";
    text.textContent = `申請期限まで残り ${days} 日。未申請の案件を優先してください`; }
  else { banner.className = "deadline-banner safe";
    text.textContent = `令和8年度 助成金申請受付中（期限: ${deadlineLabel(deadline)} — あと ${days} 日）`; }
}

let allCases = [];
let userNames = new Map(); // 担当の表示名（users から）
let officesById = {}; // 検索で事業所番号・電話・市町村を見るため（2026-12-13 2-5b・S6）
let currentUser = null;
let isAdminUser = false; // 承諾書のサイン＝発注の例外（理由を書けば受注前の案件を進められる）は管理者だけ
const orderOn = () => orderByConsentOn(appSettings);

function isStale(c) {
  if (TERMINAL.includes(c.status)) return false;
  const d = daysSince(c.updatedAt);
  return d !== null && d >= STALE_DAYS;
}

// 担当の絞り込み（自分・未割当・人）。上の件数（停滞・未申請）もこれに合わせる。
// 「未割当の新規案件」は担当で絞ると意味が無くなるので、常に全体の件数を出す。
function assigneeCases() {
  const v = document.getElementById("assigneeFilter").value;
  return allCases.filter((c) => matchAssignee(c.assignedUserId, v, currentUser?.email));
}

function renderAlerts() {
  const mine = assigneeCases();
  const unassigned = allCases.filter((c) => c.status === 1 && !c.assignedUserId).length;
  const stale = mine.filter(isStale).length;
  const deadlineNear = daysUntilDeadline(deadline) <= 30
    ? mine.filter((c) => ACTIVE_PRE_APPLY.includes(c.status)).length : 0;
  const chips = [
    { cls: unassigned > 0 ? "warn" : "info", icon: "ti-user-question", num: unassigned, label: "未割当の新規案件" },
    { cls: deadlineNear > 0 ? "danger" : "info", icon: "ti-clock-exclamation", num: deadlineNear, label: "未申請（期限対応が必要）" },
    { cls: stale > 0 ? "warn" : "info", icon: "ti-alert-triangle", num: stale, label: `停滞案件（${STALE_DAYS}日以上 未更新）` },
  ];
  document.getElementById("alertBar").innerHTML = chips.map((c) => `
    <div class="alert-chip ${c.cls}"><i class="ti ${c.icon}" aria-hidden="true"></i>
      <div><div class="alert-num">${c.num}</div><div class="alert-label">${c.label}</div></div></div>`).join("");
}

function filteredCases() {
  const search = document.getElementById("searchInput").value.trim();
  const sourceFilter = document.getElementById("sourceFilter").value;
  return assigneeCases().filter((c) => {
    // 案件一覧と同じ対象・同じ決まりで探す（2026-12-13 2-5b・S5・S6）
    const ms = !search || matchesSearch(caseSearchFields({ ...c, _area: areaOf(c, officesById) }, officesById[c.officeId]), search);
    const mo = !sourceFilter || c.source === sourceFilter;
    return ms && mo;
  });
}

// フェーズ内に複数サブ状態 → セレクトで変更可。単一 → ラベルチップ。
function substatusControl(c, col) {
  if (col.statuses.length > 1) {
    // 受注前（1・2）の案件は、スイッチがオンなら 3 を選べなくする（管理者は選べて理由を聞く・発5）
    const blocked = new Set(blockedStatusOptions({ from: c.status, orderByConsent: orderOn(), isAdmin: isAdminUser, caseData: c }));
    const opts = col.statuses.map((s) =>
      `<option value="${s}" ${s === c.status ? "selected" : ""}${blocked.has(s) ? " disabled" : ""}>${escHtml(STATUS_LABELS[s])}${blocked.has(s) ? "（承諾書の受け取りで進みます）" : ""}</option>`).join("");
    return `<select class="substatus" data-id="${c._id}" title="サブ状態を変更"
      onpointerdown="event.stopPropagation()" onmousedown="event.stopPropagation()">${opts}</select>`;
  }
  return `<span class="substatus-chip" style="--c:${col.color}">${escHtml(STATUS_LABELS[c.status] || "")}</span>`;
}

function cardHtml(c, col) {
  const since = daysSince(c.updatedAt);
  const stale = isStale(c);
  const src = SOURCE_LABELS_SHORT[c.source];
  const referral = referralLabel(c.referralSource, appSettings); // 紹介元（流入元とは別）
  const visit = visitShort(c.visitDate, c.visitTimeFrom);
  const lostInfo = Number(c.status) === LOST
    ? `<div class="kanban-card-sub" style="font-size:12px;color:var(--color-ink-muted)">理由: ${escHtml(lostReasonLabel(c))}</div>` : "";
  return `
    <div class="kanban-card ${stale ? "stale" : ""}" draggable="true" data-id="${c._id}" data-status="${c.status}">
      <div class="kanban-card-num">#${c.caseNumber || "—"}${src ? " · " + src : ""}</div>
      <div class="kanban-card-office">${escHtml(c.officeName || "—")}</div>
      <div class="kanban-card-sub" style="margin-top:2px">${serviceTypeBadge(c, escHtml)}</div>
      <div class="kanban-card-sub">${substatusControl(c, col)}</div>
      ${lostInfo}
      ${orderConsentNoticeOf(c) ? `<div class="kanban-card-sub" style="font-size:12px;color:#8a5a1f"><i class="ti ti-alert-triangle" aria-hidden="true"></i> 承諾書の取り直しが要ります</div>` : ""}
      <div class="kanban-card-meta">
        <span><i class="ti ti-user" aria-hidden="true"></i> ${escHtml(assigneeLabel(c, userNames))}</span>
        ${visit ? `<span title="訪問予定日 ${escHtml(c.visitDate)}"><i class="ti ti-calendar-event" aria-hidden="true"></i> 訪問 ${visit}</span>` : ""}
        ${referral ? `<span><i class="ti ti-share" aria-hidden="true"></i> ${escHtml(referral)}</span>` : ""}
        ${since !== null ? `<span class="${stale ? "stale-flag" : ""}">${stale ? "停滞 " : ""}${since}日前</span>` : ""}
      </div>
    </div>`;
}

// 列の中の並び順。同じ値のときは案件番号の新しい順（下の renderBoard で足す）
const SORTS = {
  default: (a, b) => a.status - b.status,
  stale: (a, b) => toMs(a.updatedAt) - toMs(b.updatedAt),
  updatedDesc: (a, b) => toMs(b.updatedAt) - toMs(a.updatedAt),
  receivedDesc: (a, b) => toMs(b.receivedAt || b.createdAt) - toMs(a.receivedAt || a.createdAt),
  receivedAsc: (a, b) => toMs(a.receivedAt || a.createdAt) - toMs(b.receivedAt || b.createdAt),
  office: (a, b) => String(a.officeName || "").localeCompare(String(b.officeName || ""), "ja"),
};

function renderBoard() {
  const cases = filteredCases();
  const byCol = {};
  COLUMNS.forEach((col) => { byCol[col.key] = []; });
  cases.forEach((c) => { const k = columnOf(c.status); if (k && byCol[k]) byCol[k].push(c); });
  const cmp = SORTS[document.getElementById("sortSelect").value] || SORTS.default;
  COLUMNS.forEach((col) => byCol[col.key].sort((a, b) => cmp(a, b) || ((b.caseNumber || 0) - (a.caseNumber || 0))));

  const board = document.getElementById("kanbanBoard");
  board.classList.add("phase-view");
  board.innerHTML = COLUMNS.map((col) => {
    const cards = byCol[col.key] || [];
    return `
    <div class="kanban-col ${col.lost ? "is-lost" : ""}" data-col="${col.key}">
      <div class="kanban-col-header">
        <span class="kanban-col-title"><span class="dot" style="background:${col.color}"></span>${escHtml(col.label)}</span>
        <span class="kanban-col-count">${cards.length}</span>
      </div>
      <div class="kanban-col-body" data-col="${col.key}">${cards.map((c) => cardHtml(c, col)).join("")}</div>
    </div>`;
  }).join("");
  wireInteractions();
}

let draggedId = null;
function wireInteractions() {
  document.querySelectorAll(".kanban-card").forEach((card) => {
    card.addEventListener("dragstart", (e) => {
      draggedId = card.dataset.id; card.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", card.dataset.id);
    });
    card.addEventListener("dragend", () => { card.classList.remove("dragging"); draggedId = null; });
    card.addEventListener("click", (e) => {
      if (e.target.closest(".substatus")) return; // セレクト操作は遷移しない
      location.href = `/case-detail.html?id=${card.dataset.id}`;
    });
  });
  document.querySelectorAll(".substatus").forEach((sel) => {
    sel.addEventListener("change", () => changeStatus(sel.dataset.id, Number(sel.value)));
  });
  document.querySelectorAll(".kanban-col").forEach((col) => {
    col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drag-over"); });
    col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove("drag-over"); });
    col.addEventListener("drop", (e) => {
      e.preventDefault(); col.classList.remove("drag-over");
      const id = draggedId || e.dataTransfer.getData("text/plain");
      if (!id) return;
      const c = allCases.find((x) => x._id === id);
      if (!c) return;
      const key = col.dataset.col;
      if (columnOf(c.status) === key) return; // 同フェーズ内はサブ状態セレクトで変更
      const target = key === "lost" ? LOST : phaseEntryStatus(Number(key.slice(1)));
      if (target) changeStatus(id, target);
    });
    col.querySelector(".kanban-col-body").addEventListener("dragover", (e) => e.preventDefault());
  });
}

async function changeStatus(id, newStatus) {
  const c = allCases.find((x) => x._id === id);
  if (!c || c.status === newStatus) return;
  const prev = c.status;
  // 承諾書のサイン＝発注（発5・スイッチがオンのとき）: 受注前の案件を手で 3〜12 に進めない。管理者は理由を書けば変えられる
  let manualNote = "";
  const guard = statusChangeGuard({ from: prev, to: newStatus, orderByConsent: orderOn(), isAdmin: isAdminUser, caseData: c });
  if (guard.kind === "blocked") { alert(`#${c.caseNumber || "—"} ${c.officeName || ""}\n\n${guard.message}`); renderBoard(); return; }
  if (guard.kind === "reason") {
    const reason = (prompt(`#${c.caseNumber || "—"} ${c.officeName || ""}\n\n${guard.message}`, "") || "").trim();
    if (!reason) { renderBoard(); return; }
    manualNote = manualStatusNote(reason);
  }
  // 失注にするときは理由を聞く（キャンセルなら何も変えない）。失注から戻すときは理由を消す
  // 進み具合の帯の「この段階に何日」（2026-11-12・case-progress.js）のため、変えた日時と変更先も書く
  const patch = { status: newStatus, updatedAt: serverTimestamp(), ...statusChangePatch(newStatus, serverTimestamp()) };
  // 手で受注確定(3)にしたとき、受注日が無ければこの操作の日時を受注日にする（すでにあれば上書きしない・2026-11-10 点検10）
  const fillOrderedAt = orderedAtFillNeeded(prev, newStatus, c);
  if (fillOrderedAt) patch.orderedAt = serverTimestamp();
  let lostNote = "";
  if (newStatus === LOST) {
    const r = await askLostReason(LOST_REASONS);
    if (!r) { renderBoard(); return; } // セレクトの表示を元に戻す
    patch.lostReason = r.reason; patch.lostReasonNote = r.note || null;
    lostNote = `失注の理由: ${LOST_REASONS[r.reason]}${r.note ? `（${r.note}）` : ""}`;
  } else if (prev === LOST) {
    patch.lostReason = null; patch.lostReasonNote = null;
  }
  // 完了(13)にするときは、この案件の出荷と申請情報を読んで取りこぼしを確認（止めずに確認だけ）。
  // キャンセルならカードの位置・セレクトの表示を元に戻して何もしない
  let warnNote = "";
  if (isCompleting(prev, newStatus)) {
    let warnings;
    try {
      const [shipSnap, saSnap] = await Promise.all([
        getDocs(query(collection(db, "shipments"), where("caseId", "==", id))),
        getDoc(doc(db, "subsidyApplications", id)),
      ]);
      warnings = completionWarnings({
        shipments: shipSnap.docs.map((d) => ({ _id: d.id, ...d.data() })),
        subsidy: saSnap.exists() ? saSnap.data() : null,
      });
    } catch (e) {
      warnings = [`出荷・申請情報を読み込めず、確認できませんでした（${e.message || e}）`];
    }
    const msg = completionConfirmText(warnings);
    if (msg && !confirm(`#${c.caseNumber || "—"} ${c.officeName || ""}\n\n${msg}`)) { renderBoard(); return; }
    warnNote = completionActivityNote(warnings);
    patch.completedAt = serverTimestamp();
  }
  // 伴走支援実施済(8)以降にしたときは、請求書を出していない出荷を知らせる（止めない・2026-11-08）。
  // 出荷を読めなかったときは知らせずに進める（ステータス変更を止めないため）
  let invUrl = "";
  if (isFinishingSupport(prev, newStatus)) {
    try {
      const shipSnap = await getDocs(query(collection(db, "shipments"), where("caseId", "==", id)));
      const ships = shipSnap.docs.map((d) => ({ _id: d.id, ...d.data() }));
      // まだ発送していない出荷（または出荷の登録なし）があれば、カードリーダーをどうしたかを必ず選ぶ（2026-12-27）。やめたら変えない
      const need = handoverNeeded(ships);
      if (need) {
        const choice = await askReaderHandover(need, { heading: `#${c.caseNumber || "—"} ${c.officeName || ""}`, initial: c.readerHandover?.choice });
        if (!choice) { renderBoard(); return; }
        warnNote = handoverNote(choice, need);
        Object.assign(patch, handoverPatch(choice, currentUser, serverTimestamp()));
        invUrl = handoverUrl(choice, need, id) || (choice === "own" ? `/case-detail.html?id=${encodeURIComponent(id)}` : "");
      }
      const pend = invoicePending(ships);
      const msg = need ? "" : invoicePromptText(pend);
      if (msg) {
        const ok = confirm(`#${c.caseNumber || "—"} ${c.officeName || ""}\n\n${msg}`);
        warnNote = invoicePromptNote(pend, ok);
        if (ok) invUrl = invoicePromptUrl(pend);
      }
    } catch (e) { console.warn("請求書の確認を読めませんでした", e); }
  }
  try {
    await updateDoc(doc(db, "cases", id), patch);
    await addDoc(collection(db, "activities"), {
      caseId: id, type: "memo", occurredAt: serverTimestamp(),
      userId: currentUser.uid, userName: currentUser.displayName || currentUser.email,
      subject: `ステータス変更 ${STATUS_LABELS[prev]} → ${STATUS_LABELS[newStatus]}`,
      body: "（カンバンで変更）" + (manualNote ? `\n${manualNote}` : "") + (lostNote ? `\n${lostNote}` : "") + (warnNote ? `\n${warnNote}` : "")
        + (fillOrderedAt ? `\n${ORDERED_AT_FILLED_NOTE}` : ""), attachmentUrls: [],
    });
    toast(`#${c.caseNumber} ${c.officeName} → ${STATUS_LABELS[newStatus]}`);
    // 読み込みを待ったあとなので新しいタブは止められることがある。止められたらこの画面で開く
    if (invUrl && !window.open(invUrl, "_blank")) location.href = invUrl;
  } catch (e) {
    toast(`変更に失敗しました: ${e.message}`);
  }
}

// 初期化
onAuthStateChanged(auth, async (user) => {
  if (!user || !user.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  const myRole = await gateRole(db, user);
  if (!myRole) return;
  applyViewerMode(myRole);
  currentUser = user;
  isAdminUser = isAdmin(myRole);
  document.getElementById("userEmail").textContent = user.displayName || user.email;
  document.getElementById("logoutBtn").addEventListener("click",
    () => signOut(auth).then(() => location.href = "/index.html"));
  document.getElementById("searchInput").addEventListener("input", renderBoard);
  attachSelectFilterById("assigneeFilter"); // 選択肢が10件以上のとき打って絞れる（2-5b・S7）
  document.getElementById("sourceFilter").addEventListener("change", renderBoard);
  bindPrefSelect(document.getElementById("assigneeFilter"), "kanban.assignee", () => { renderAlerts(); renderBoard(); });
  bindPrefSelect(document.getElementById("sortSelect"), "kanban.sort", renderBoard);
  updateDeadlineBanner();
  try {
    const ss = await getDoc(doc(db, "appConfig", "settings"));
    if (ss.exists()) { appSettings = ss.data(); deadline = resolveDeadline(appSettings); updateDeadlineBanner(); }
  } catch (_) {}

  // 担当の表示名（users。読めなければ案件の写しの名前で出す）。待たずに読み、届いたら描き直す
  getDocs(collection(db, "users")).then((s) => {
    userNames = userNameMap(s.docs.map((d) => ({ _id: d.id, ...d.data() })));
    if (allCases.length) { fillAssigneeSelect(document.getElementById("assigneeFilter"), allCases, user.email, userNames); renderBoard(); }
  }).catch(() => { userNames = new Map(); });

  // 事業所（検索の対象を足すためだけ・読めなくても案件は出す）
  onSnapshot(collection(db, "offices"), (snap) => {
    officesById = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    if (document.getElementById("searchInput").value.trim()) renderBoard();
  }, (e) => showLoadFailed("事業所（検索の事業所番号・電話・市町村）", e)); // 決まり W1: 読めなければ知らせる・案件は出したまま
  const q = query(collection(db, "cases"), orderBy("receivedAt", "desc"));
  onSnapshot(q, (snap) => {
    casesLoadedOnce = true; casesLoadFailed = false;
    allCases = snap.docs.map((d) => ({ _id: d.id, ...d.data() })).filter((c) => !c.archived);
    document.getElementById("loadingEl").style.display = "none";
    document.getElementById("kanbanBoard").style.display = "flex";
    fillAssigneeSelect(document.getElementById("assigneeFilter"), allCases, user.email, userNames);
    renderAlerts();
    renderBoard();
  }, (e) => showLoadFailed("案件", e));
});
