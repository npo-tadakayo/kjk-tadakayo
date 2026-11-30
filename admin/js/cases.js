import { normalizeEmail, normalizePhone } from "/js/normalize.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, orderBy, onSnapshot,
  addDoc, setDoc, serverTimestamp, doc, getDoc, runTransaction }
  from "/js/fs.js";
import { gateRole, applyViewerMode } from "/js/role.js";
import {
  STATUS_LABELS, SOURCE_LABELS, PHASES, LOST, ENGAGED_STATUSES,
  DEADLINE, daysUntilDeadline, resolveDeadline, deadlineLabel,
  ARCHIVE_REASONS, computeDuplicateGroups, pairKey,
  referralOptions, referralLabel, INQUIRY_INTENT_LABELS,
  LOST_REASONS, lostReasonLabel,
} from "/js/constants.js";
import { matchAssignee, fillAssigneeSelect, bindPrefSelect, savePref, loadPref } from "/js/assignee-filter.js";
import { areaOf, REGIONS } from "/js/area.js";
import { visitFull, FORMAT_LABELS } from "/js/schedule-core.js";
import { countBusinessDaysOver, FIRST_CONTACT_LIMIT } from "/js/first-contact.js";
// 事業種別（cases.serviceType・2026-11-01）。同じ事業所の案件が並んだとき、どの事業かをラベルで見分ける
import { serviceTypeBadge, serviceTypeOptionsHtml, planHintText, isServiceType } from "/js/service-types.js";
// 進み具合の帯（2026-11-12・CRM改善2 §3.5）。一覧は案件の文書の値だけで出す（出荷・対応記録は読まない）
import { caseProgress, stageSince, stageDays, staleLevel, resolveStaleConfig, staleFilterMatch,
  progressDotsHtml, progressAriaLabel, statusChangePatch } from "/js/case-progress.js";
import { orderByConsentOn } from "/js/order-consent.js"; // 「発注（承諾書）」の名前（スイッチがオンのとき）
// 次にやること（2026-11-30）。分け方は「申し込みの整理一覧」（build_moushikomi_list.py）と同じ。出荷（shipments）を読むだけで、書き込みはしない
import { NEXT_ACTIONS, classifyAll, countByAction, countTodoByAssignee, isTodoAction, hasAssignee,
  assignedLateOf, duplicateCandidates, nextActionCsvRows, NEXT_ACTION_CSV_HEADERS, toCsv, todayJst,
  MAIL_FLAGS, mailFlagsOf } from "/js/next-action.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

function toast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg; t.style.display = "block";
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.display = "none"; }, 2500);
}

function formatDate(ts) {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit" });
}

// ステータス絞り込みをフェーズ別 optgroup で生成（C1/A1）
function populateStatusFilter() {
  const sel = document.getElementById("statusFilter");
  const groups = PHASES.map((p) =>
    `<optgroup label="${p.label}">` +
    p.statuses.map((s) => `<option value="${s}">${STATUS_LABELS[s]}</option>`).join("") +
    `</optgroup>`).join("");
  sel.innerHTML = `<option value="">すべてのステータス</option>${groups}` +
    `<optgroup label="その他"><option value="${LOST}">${STATUS_LABELS[LOST]}</option></optgroup>`;
}

// appConfig/settings（紹介元の一覧などを持つ）。読み込み前は既定値で動く。
let appSettings = {};
const REFERRAL_NONE = "__none__"; // 絞り込みの「未設定」

// 紹介元の絞り込みを設定内容から生成（未設定も選べる）
function populateReferralFilter() {
  const sel = document.getElementById("referralFilter");
  if (!sel) return;
  const cur = sel.value;
  const opts = referralOptions(appSettings)
    .map((r) => `<option value="${escHtml(r.id)}">${escHtml(r.name)}</option>`).join("");
  sel.innerHTML = `<option value="">すべての紹介元</option>${opts}` +
    `<option value="${REFERRAL_NONE}">未設定</option>`;
  sel.value = cur;
}

// 失注の理由の絞り込み（理由なしの失注は「未記入」）
function populateLostFilter() {
  const sel = document.getElementById("lostFilter");
  if (!sel) return;
  sel.innerHTML = `<option value="">失注の理由（すべて）</option>`
    + Object.entries(LOST_REASONS).map(([k, v]) => `<option value="${escHtml(k)}">${escHtml(v)}</option>`).join("")
    + `<option value="${REFERRAL_NONE}">未記入</option>`;
}

let deadline = DEADLINE;
function updateDeadlineBanner() {
  const days = daysUntilDeadline(deadline);
  const banner = document.getElementById("deadlineBanner");
  const text = document.getElementById("deadlineText");
  banner.style.display = "flex";
  if (days <= 3) { banner.className = "deadline-banner danger";
    text.textContent = `申請期限まで残り ${days} 日！今すぐ対応が必要な案件を確認してください`; }
  else if (days <= 14) { banner.className = "deadline-banner warn";
    text.textContent = `申請期限まで残り ${days} 日。再申請の余裕がなくなります。早めの申請を`; }
  else if (days <= 30) { banner.className = "deadline-banner warn";
    text.textContent = `申請期限まで残り ${days} 日。書類は揃っていますか？`; }
  else { banner.className = "deadline-banner safe";
    text.textContent = `令和8年度 助成金申請受付中（期限: ${deadlineLabel(deadline)} — あと ${days} 日）`; }
}

let allCases = [];
// 次にやること（2026-11-30）: 出荷の一覧と、案件ごとの分類（caseId → {key,label,todo,pastShipDate}）・重複の候補
let allShipments = [];
let shipmentsLoaded = false;
let nextActions = new Map();
let nameDups = new Map();
function recomputeNextActions() {
  nextActions = shipmentsLoaded ? classifyAll(allCases, allShipments, { today: todayJst() }) : new Map();
  nameDups = duplicateCandidates(allCases);
}
// 「次にやること」の絞り込みの特別な値
const NA_TODO = "__todo";      // 要対応（①〜⑦）すべて
const NA_LATE = "__late";      // 後から担当を登録した案件
const NA_DUP = "__dup";        // 重複の候補（同じ法人名・事業所名）
function nextActionMatch(c, selected) {
  if (!selected) return true;
  if (selected === NA_LATE) return !!assignedLateOf(c);
  if (selected === NA_DUP) return nameDups.has(c._id);
  if (selected.startsWith("mail:")) return mailFlagsOf(c).includes(selected.slice(5)); // メールの印（2026-11-30）
  const r = nextActions.get(c._id);
  if (!r) return false;
  if (selected === NA_TODO) return isTodoAction(r.key);
  return r.key === selected;
}
const NA_ORDER = Object.fromEntries(NEXT_ACTIONS.map((a, i) => [a.key, i]));
let sortState = { field: "receivedAt", dir: "desc" };
let myEmail = ""; // 「担当：自分」の照合に使う（ログイン中の人のアドレス）

// URLパラメータでの初期絞り込み（ダッシュボード「今日やること」からの遷移用）。
// ?status=N は既存の statusFilter セレクトへそのまま反映（init 内）。
// ?assigned=none は「担当営業が決まっていない案件」＝ステータス3〜13（失注除く）かつ assignedUserId 未設定。
// 対応するプルダウンUIは無いため、既存の絞り込みセレクトは増やさず表示側だけを絞り込む。
const urlParams = new URLSearchParams(location.search);
const urlAssignedNone = urlParams.get("assigned") === "none";
function matchAssignedNone(c) {
  return !urlAssignedNone || (ENGAGED_STATUSES.includes(Number(c.status)) && !c.assignedUserId);
}

// 事業所（offices）の辞書。案件には住所が無く officeId しか持たないため、
// 都道府県・地域・市町村はここから引く（住所の分解は area.js）。
// cases と offices はどちらが先に届くか決まらないので、両方が届くたびに付け直す。
let officesById = {};
function applyAreas() {
  allCases.forEach((c) => { c._area = areaOf(c, officesById); });
}

const NUMERIC_FIELDS = ["caseNumber", "status", "nextAction"];
const AREA_FIELDS = ["prefecture", "region", "city"];
const DATE_FIELDS = ["receivedAt", "updatedAt"];
function sortValue(c, f) {
  if (DATE_FIELDS.includes(f)) { const v = c[f]; return v?.toMillis ? v.toMillis() : (v ? new Date(v).getTime() : 0); }
  if (f === "nextAction") { const r = nextActions.get(c._id); return r ? NA_ORDER[r.key] : 99; }
  if (NUMERIC_FIELDS.includes(f)) return Number(c[f]) || 0;
  if (f === "source") return SOURCE_LABELS[c.source] || c.source || "";
  if (f === "referralSource") return referralLabel(c.referralSource, appSettings) || "";
  if (f === "assignedUserName") return c.assignedUserName || "";
  // 住所系は案件の項目ではなく事業所から導出した値（_area）で並べる。
  // 未登録は空文字なので、昇順なら先頭・降順なら末尾に固まる（意図どおり）。
  if (AREA_FIELDS.includes(f)) return c._area?.[f] || "";
  return (c[f] || "").toString();
}
function sortCases(arr) {
  const { field, dir } = sortState;
  const m = dir === "asc" ? 1 : -1;
  return [...arr].sort((a, b) => {
    const va = sortValue(a, field), vb = sortValue(b, field);
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * m;
    return String(va).localeCompare(String(vb), "ja") * m;
  });
}
function updateSortIndicators() {
  document.querySelectorAll("th.sortable").forEach((th) => {
    const ind = th.querySelector(".sort-ind");
    if (!ind) return;
    ind.textContent = th.dataset.sort === sortState.field ? (sortState.dir === "asc" ? "▲" : "▼") : "";
  });
}

function currentFilters() {
  return {
    search: document.getElementById("searchInput").value.toLowerCase(),
    statusFilter: document.getElementById("statusFilter").value,
    sourceFilter: document.getElementById("sourceFilter").value,
    quoteFilter: document.getElementById("quoteFilter")?.value || "",
    intentFilter: document.getElementById("intentFilter")?.value || "",
    referralFilter: document.getElementById("referralFilter")?.value || "",
    lostFilter: document.getElementById("lostFilter")?.value || "",
    showArchived: !!document.getElementById("showArchived")?.checked,
    regionFilter: document.getElementById("regionFilter")?.value || "",
    prefFilter: document.getElementById("prefFilter")?.value || "",
    cityFilter: document.getElementById("cityFilter")?.value || "",
    assigneeFilter: document.getElementById("assigneeFilter")?.value || "",
    staleFilter: document.getElementById("staleFilter")?.value || "",
    nextActionFilter: document.getElementById("nextActionFilter")?.value || "",
  };
}

// 住所が未登録の案件を選べるようにする値（空文字だと「すべて」と区別できないため）
const AREA_NONE = "__none__";
function areaMatch(value, selected) {
  if (!selected) return true;
  return selected === AREA_NONE ? !value : value === selected;
}
// 見積もり・申し込みの状態（計画書 §4.4）。latestQuoteId / orderedVia は Functions が
// 見積もり作成・Web申込のときに案件へ書く値。手動で注文ステータスにした案件は orderedVia を持たない。
function quoteMatch(c, selected) {
  if (!selected) return true;
  if (selected === "none") return !c.latestQuoteId;
  if (selected === "ordered_web") return c.orderedVia === "web";
  if (selected === "issued") return !!c.latestQuoteId && !c.orderedAt;
  return true;
}
// ご希望（inquiryIntent）。未設定は空欄扱いなので「未設定」を選べるようにする。
const INTENT_NONE = "__none__";
function intentMatch(c, selected) {
  if (!selected) return true;
  return selected === INTENT_NONE ? !c.inquiryIntent : c.inquiryIntent === selected;
}
function matchFilters(c, { search, statusFilter, sourceFilter, quoteFilter, intentFilter, referralFilter, lostFilter, showArchived,
                          regionFilter, prefFilter, cityFilter, assigneeFilter, nextActionFilter }) {
  // 対象外（テスト/重複/スパム/採用しない）は既定で非表示。チェック時のみ表示。
  if (c.archived && !showArchived) return false;
  const matchSearch = !search ||
    (c.officeName || "").toLowerCase().includes(search) ||
    (c.corpName || "").toLowerCase().includes(search) ||
    (c.contactName || "").toLowerCase().includes(search) ||
    (c.serviceType || "").toLowerCase().includes(search);
  const matchStatus = !statusFilter || String(c.status) === statusFilter;
  const matchSource = !sourceFilter || c.source === sourceFilter;
  // 紹介元（referralSource）。SOURCE_LABELS の流入元とは別物。
  const matchReferral = !referralFilter ||
    (referralFilter === REFERRAL_NONE ? !c.referralSource : c.referralSource === referralFilter);
  // 失注の理由（失注案件だけが対象。理由なしは「未記入」で選べる）
  const matchLost = !lostFilter || (Number(c.status) === LOST
    && (lostFilter === REFERRAL_NONE ? !LOST_REASONS[c.lostReason] : c.lostReason === lostFilter));
  const a = c._area || {};
  const matchArea = areaMatch(a.region, regionFilter)
    && areaMatch(a.prefecture, prefFilter)
    && areaMatch(a.city, cityFilter);
  return matchSearch && matchStatus && matchSource && quoteMatch(c, quoteFilter)
    && intentMatch(c, intentFilter) && matchReferral && matchLost && matchArea
    && matchAssignee(c.assignedUserId, assigneeFilter, myEmail)
    && nextActionMatch(c, nextActionFilter);
}

// 地域→都道府県→市町村の順に絞り込む。上位を選ぶと、下位の選択肢は
// その範囲に実際に案件がある値だけに減る（存在しない組み合わせを選ばせないため）。
function populateAreaFilters() {
  const region = document.getElementById("regionFilter");
  const pref = document.getElementById("prefFilter");
  const city = document.getElementById("cityFilter");
  if (!region || !pref || !city) return;

  const rows = allCases.filter((c) => c.archived ? document.getElementById("showArchived")?.checked : true);
  const hasBlank = rows.some((c) => !c._area?.prefecture);

  const fill = (sel, values, allLabel, noneLabel) => {
    const keep = sel.value;
    sel.innerHTML = `<option value="">${allLabel}</option>`
      + values.map((v) => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join("")
      + (hasBlank ? `<option value="${AREA_NONE}">${noneLabel}</option>` : "");
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
  };

  // 地域は8地方区分の固定順（データに無い地域も並べると選べてしまうので、あるものだけ）
  const regionsPresent = REGIONS.filter((r) => rows.some((c) => c._area?.region === r));
  fill(region, regionsPresent, "すべての地域", "住所が未登録");

  const inRegion = (c) => (!region.value || region.value === AREA_NONE)
    ? true : c._area?.region === region.value;
  const prefs = [...new Set(rows.filter(inRegion).map((c) => c._area?.prefecture).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ja"));
  fill(pref, prefs, "すべての都道府県", "住所が未登録");

  const inPref = (c) => (!pref.value || pref.value === AREA_NONE)
    ? true : c._area?.prefecture === pref.value;
  const cities = [...new Set(rows.filter(inRegion).filter(inPref).map((c) => c._area?.city).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ja"));
  fill(city, cities, "すべての市町村", "住所が未登録");
}

// 初期連絡（申込から5営業日以内・土日祝と12/29〜1/3は数えない）の超過。「新規受信」(status 1) のまま・対象外でない案件だけが対象。
// 申込日は receivedAt（一覧の「受付日」と同じ。無ければ createdAt）。画面表示のみで通知は作らない。
let firstContactOnly = false; // 「超過のみ」の絞り込み（URL・保存はしない）
function firstContactOver(c, now = new Date()) {
  if (Number(c.status) !== 1 || c.archived) return 0;
  return countBusinessDaysOver(c.receivedAt || c.createdAt, now);
}
function updateFirstContactBanner(overCount) {
  const el = document.getElementById("firstContactBanner");
  if (!el) return;
  el.style.display = overCount > 0 || firstContactOnly ? "flex" : "none";
  document.getElementById("firstContactText").textContent = `初期連絡の超過: ${overCount}件`;
  const btn = document.getElementById("firstContactToggle");
  btn.textContent = firstContactOnly ? "すべて表示に戻す" : "超過のみ表示";
  btn.setAttribute("aria-pressed", firstContactOnly ? "true" : "false");
}

// 進み具合（一覧の小さな帯）。日数は案件の statusChangedAt だけで数える（無ければ「—」・色なし）
function progressOf(c, now) {
  const cfg = resolveStaleConfig(appSettings);
  try {
    const p = caseProgress(c, { orderByConsent: orderByConsentOn(appSettings) });
    const since = stageSince(c);
    const days = since.at ? stageDays(since.at, now) : null;
    const level = staleLevel(c.status, days, cfg);
    return { p, days, level, cfg };
  } catch (e) { // 帯を出せなくても一覧は出す
    console.warn("進み具合を出せませんでした", c && c._id, e);
    return { p: null, days: null, level: "unknown", cfg };
  }
}

// ===== 次にやること（2026-11-30）: 件数の帯と絞り込みの選択肢 =====
function renderNextActionSummary() {
  const box = document.getElementById("nextActionSummary");
  const sel = document.getElementById("nextActionFilter");
  if (!box || !sel) return;
  const active = allCases.filter((c) => !c.archived);
  const cnt = countByAction(nextActions);
  const todoN = NEXT_ACTIONS.filter((a) => isTodoAction(a.key)).reduce((s, a) => s + cnt[a.key], 0);
  const lateN = active.filter((c) => assignedLateOf(c)).length;
  const dupN = active.filter((c) => nameDups.has(c._id)).length;
  const mailN = Object.fromEntries(MAIL_FLAGS.map((f) => [f.key, active.filter((c) => mailFlagsOf(c).includes(f.key)).length]));
  const loading = !shipmentsLoaded;
  const n = (k) => (loading ? "…" : k);
  // 絞り込みの選択肢（今の値は保つ）
  const keep = sel.value;
  sel.innerHTML = `<option value="">次にやること（すべて）</option>`
    + `<option value="${NA_TODO}">要対応（①〜⑦）すべて（${n(todoN)}）</option>`
    + `<optgroup label="分類">` + NEXT_ACTIONS.map((a) => `<option value="${a.key}">${escHtml(a.label)}（${n(cnt[a.key])}）</option>`).join("") + `</optgroup>`
    + `<optgroup label="印">`
    + `<option value="${NA_LATE}">後から担当を登録（${lateN}）</option>`
    + `<option value="${NA_DUP}">重複の候補（同じ法人名・事業所名）（${dupN}）</option></optgroup>`
    + `<optgroup label="メール">` + MAIL_FLAGS.map((f) => `<option value="mail:${f.key}">${escHtml(f.label)}（${mailN[f.key]}）</option>`).join("") + `</optgroup>`;
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
  const cur = sel.value;
  const chip = (val, label, count, cls = "") =>
    `<button type="button" class="na-chip ${cls}${count === 0 ? " is-zero" : ""}" data-na="${escHtml(val)}" aria-pressed="${cur === val ? "true" : "false"}">${escHtml(label)}<b>${count}</b></button>`;
  document.getElementById("naChips").innerHTML = loading
    ? `<span class="na-note">出荷の記録を読み込み中…</span>`
    : chip(NA_TODO, "要対応 ①〜⑦", todoN, "is-todo")
      + NEXT_ACTIONS.map((a) => chip(a.key, a.label, cnt[a.key], isTodoAction(a.key) ? "is-todo" : "")).join("")
      + chip(NA_LATE, "後から担当を登録", lateN) + chip(NA_DUP, "重複の候補", dupN)
      + MAIL_FLAGS.map((f) => chip(`mail:${f.key}`, f.label, mailN[f.key], mailN[f.key] ? "is-todo" : "")).join("");
  // 担当者別（要対応 ①〜⑦）。押すと「要対応」＋その担当で絞る。（未定）は担当：未割当
  const ids = new Map(active.filter(hasAssignee).map((c) => [c.assignedUserName || c.assignedUserId, c.assignedUserId || ""]));
  const asel = document.getElementById("assigneeFilter");
  const byWho = loading ? [] : countTodoByAssignee(active, nextActions);
  document.getElementById("naAssignees").innerHTML = byWho.length
    ? byWho.map(([who, k]) => {
      const id = (ids.get(who) || "").toLowerCase();
      const val = who === "（未定）" ? "__none" : (id && id === String(myEmail || "").toLowerCase() ? "__me" : id);
      const pressed = cur === NA_TODO && asel && asel.value === val;
      return `<button type="button" class="na-chip is-todo" data-na-who="${escHtml(val)}" aria-pressed="${pressed ? "true" : "false"}"${val ? "" : " disabled title=\"担当の ID が無いので絞り込めません\""}>${escHtml(who)}<b>${k}</b></button>`;
    }).join("")
    : `<span class="na-note">${loading ? "読み込み中…" : "要対応の案件はありません"}</span>`;
  box.style.display = "block";
}

// 次にやることの列（分類＋やること＋印）
function nextActionCell(c) {
  const r = nextActions.get(c._id);
  const late = assignedLateOf(c);
  const dup = nameDups.get(c._id);
  let h = "";
  if (r) {
    h += `<span class="na-cell-label${isTodoAction(r.key) ? " is-todo" : ""}">${escHtml(r.label)}</span>`;
    if (r.todo) h += `<div class="na-cell-todo">${escHtml(r.todo)}</div>`;
  } else if (!c.archived) {
    h += `<span class="na-cell-todo">${shipmentsLoaded ? "—" : "読み込み中…"}</span>`;
  } else {
    h += "—";
  }
  if (r?.pastShipDate) h += `<span class="na-mark na-mark-past">出荷日を過ぎている</span>`;
  if (late) h += `<span class="na-mark na-mark-late" title="${escHtml(late.reason || "")}">後から担当を登録${late.at ? `（${escHtml(late.at.slice(5).replace("-", "/"))}）` : ""}</span>`
    + (late.reason ? `<div class="na-cell-todo">理由: ${escHtml(late.reason)}</div>` : "");
  for (const k of mailFlagsOf(c)) {
    const label = MAIL_FLAGS.find((f) => f.key === k)?.label || k;
    const tip = k === "mailBounced" ? `宛先 ${c.mailBounce?.to || ""}：${c.mailBounce?.reason || ""}`
      : (k === "checkReply" ? `${c.lastReplyFrom || ""}：${c.lastReplySubject || ""}` : (c.replyFlagWords || []).join("・"));
    h += `<span class="na-mark na-mark-mail" title="${escHtml(tip)}">${escHtml(label)}</span>`;
  }
  if (dup) h += `<span class="na-mark na-mark-dup" title="同じ法人名・事業所名の案件があります。統合は案件詳細の「重複を統合」から">重複の候補 ${dup.map((n) => `#${escHtml(n)}`).join(" ")}</span>`;
  return h;
}

function renderCases() {
  renderNextActionSummary();
  const f = currentFilters();
  const now = new Date();
  // 件数は他の絞り込み条件に関わらず、全案件のうちの超過数（見落とし防止）
  updateFirstContactBanner(allCases.filter((c) => firstContactOver(c, now) > 0).length);
  const filtered = sortCases(allCases.filter((c) => matchFilters(c, f) && matchAssignedNone(c)
    && (!firstContactOnly || firstContactOver(c, now) > 0)
    && (!f.staleFilter || (!c.archived && staleFilterMatch(progressOf(c, now).level, f.staleFilter)))));

  const tbody = document.getElementById("casesBody");
  const table = document.getElementById("casesTable");
  const empty = document.getElementById("emptyEl");
  document.getElementById("loadingEl").style.display = "none";

  if (filtered.length === 0) {
    table.style.display = "none";
    empty.style.display = "block";
    tbody.innerHTML = ""; // 前回の行を残すと、絞り込みで0件のとき古い行がDOMに居座る
    // B1: 「条件に合致しない」と「そもそも0件」を区別
    const hasFilter = !!(f.search || f.statusFilter || f.sourceFilter || f.quoteFilter || f.intentFilter || f.referralFilter || f.lostFilter
      || f.regionFilter || f.prefFilter || f.cityFilter || urlAssignedNone || firstContactOnly || f.staleFilter || f.nextActionFilter);
    const msg = empty.querySelector("p");
    if (msg) msg.textContent = hasFilter
      ? "条件に合う案件がありません（検索・絞り込みを変えてみてください）"
      : (allCases.length === 0 ? "案件がまだ登録されていません" : "案件がありません");
    return;
  }

  table.style.display = "table";
  empty.style.display = "none";

  tbody.innerHTML = filtered.map((c) => {
    const over = firstContactOver(c, now);
    const pg = progressOf(c, now);
    const rowStyle = c.archived ? "opacity:.55" : (over > 0 ? "background:#FFF4F6;box-shadow:inset 4px 0 0 #c02828" : "");
    return `
    <tr tabindex="0" role="link" data-href="/case-detail.html?id=${c._id}" aria-label="案件 #${c.caseNumber || ""} ${escHtml(c.officeName || "")} の詳細を開く。${escHtml(progressAriaLabel(pg.p, pg.days, pg.level))}${over > 0 ? `（初期連絡 超過${over}日）` : ""}"${rowStyle ? ` style="${rowStyle}"` : ""}>
      <td><strong>#${c.caseNumber || "—"}</strong></td>
      <td class="col-office">
        <div style="font-weight:500">${escHtml(c.officeName || "—")}${c.archived ? archivedBadge(c) : ""}</div>
        ${c.corpName ? `<div style="font-size:12px;color:var(--color-ink-muted)">${escHtml(c.corpName)}</div>` : ""}
        <div style="margin-top:2px">${serviceTypeBadge(c, escHtml)}</div>
      </td>
      <td>${escHtml(c.contactName || "") || "—"}</td>
      <td>${escHtml(c._area?.region || "") || areaBlank()}</td>
      <td>${escHtml(c._area?.prefecture || "") || areaBlank()}</td>
      <td>${escHtml(c._area?.city || "") || areaBlank()}</td>
      <td>${SOURCE_LABELS[c.source] || c.source || "—"}${intentBadge(c)}</td>
      <td>${escHtml(referralLabel(c.referralSource, appSettings)) || "—"}</td>
      <td><span class="badge badge-${c.status}"${Number(c.status) === LOST ? ` title="失注の理由: ${escHtml(lostReasonLabel(c))}${c.lostReasonNote ? `（${escHtml(c.lostReasonNote)}）` : ""}"` : ""}>${STATUS_LABELS[c.status] || "—"}</span>${Number(c.status) === LOST ? `<div style="font-size:11px;color:var(--color-ink-muted);margin-top:2px">${escHtml(lostReasonLabel(c))}</div>` : ""}${over > 0 ? ` <span style="display:inline-block;font-size:11px;font-weight:700;color:#fff;background:#c02828;border-radius:10px;padding:1px 8px;white-space:nowrap" title="申込から${FIRST_CONTACT_LIMIT}営業日を超えています">初期連絡 超過${over}日</span>` : ""}${progressDotsHtml(pg.p, pg.days, pg.level, pg.cfg)}</td>
      <td class="col-next">${nextActionCell(c)}</td>
      <td>${escHtml(c.assignedUserName || "未割当")}</td>
      <td>${c.visitDate ? escHtml(visitFull(c.visitDate, c.visitTimeFrom)) : "—"}</td>
      <td>${formatDate(c.receivedAt)}</td>
      <td>${formatDate(c.updatedAt)}</td>
    </tr>
  `; }).join("");
}

// 住所が事業所に登録されていないと空になる。「—」だけだと項目自体が無いように見えるので、
// 未登録であることが分かる表示にする（申込フォームが住所を聞いていないため実際に多い）。
function areaBlank() {
  return '<span style="color:var(--color-ink-muted);font-size:12px">未登録</span>';
}

// 「ご希望」（inquiryIntent）を流入元の隣に小さく出す。未設定は何も出さない。
// 「正式に申込みたい」は他より目立たせる（既存の badge-1 の赤系トーンを流用）。
function intentBadge(c) {
  if (!c.inquiryIntent) return "";
  const label = INQUIRY_INTENT_LABELS[c.inquiryIntent] || c.inquiryIntent;
  const cls = c.inquiryIntent === "order" ? "badge-1" : "badge-2";
  return ` <span class="badge ${cls}" style="font-size:11px">${escHtml(label)}</span>`;
}

function archivedBadge(c) {
  const label = ARCHIVE_REASONS[c.archivedReason] || "対象外";
  return ` <span style="font-size:11px;font-weight:600;color:#8a6d3b;background:#FCF3E6;border:1px solid #e6cfa0;border-radius:10px;padding:1px 7px;margin-left:6px">対象外・${escHtml(label)}</span>`;
}

// 「重複ではない」と確定したペアキーの集合（notDuplicates 購読で更新）
let dismissedPairs = new Set();

// 重複候補バナー（アクティブ案件のみ・「重複ではない」確定組は除外）
function renderDuplicateBanner() {
  const banner = document.getElementById("dupBanner");
  if (!banner) return;
  const groups = computeDuplicateGroups(allCases.filter((c) => !c.archived), dismissedPairs);
  if (!groups.length) { banner.style.display = "none"; return; }
  const n = groups.reduce((s, g) => s + g.length, 0);
  banner.style.display = "flex";
  document.getElementById("dupBannerText").textContent =
    `重複の可能性がある案件が ${groups.length} 組（計 ${n} 件）あります。統合は各案件の詳細画面から、別事業所なら「重複ではない」で解除できます。`;
  banner._groups = groups;
}

function openDupModal() {
  const groups = document.getElementById("dupBanner")?._groups || [];
  const body = document.getElementById("dupModalBody");
  body.innerHTML = groups.map((g, i) => `
    <div style="border:1px solid var(--color-line);border-radius:8px;padding:10px 12px;margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <span style="font-weight:600;font-size:13px;flex:1">重複候補 ${i + 1}（${g.length}件）</span>
        <button type="button" class="btn btn-ghost not-dup-btn" data-ids="${g.map((c) => c._id).join(",")}" style="font-size:12px;white-space:nowrap">
          <i class="ti ti-circle-x" aria-hidden="true"></i>重複ではない
        </button>
      </div>
      ${g.map((c) => `
        <a href="/case-detail.html?id=${c._id}" style="display:flex;gap:10px;align-items:center;padding:6px 4px;text-decoration:none;color:inherit;border-top:1px solid var(--color-line)">
          <strong style="min-width:46px">#${c.caseNumber || "—"}</strong>
          <span style="flex:1">${escHtml(c.officeName || "—")}${c.corpName ? ` <span style="color:var(--color-ink-muted);font-size:12px">${escHtml(c.corpName)}</span>` : ""} ${serviceTypeBadge(c, escHtml)}</span>
          <span style="font-size:12px;color:var(--color-ink-muted)">${SOURCE_LABELS[c.source] || c.source || ""}</span>
          <span class="badge badge-${c.status}" style="font-size:11px">${STATUS_LABELS[c.status] || ""}</span>
        </a>`).join("")}
    </div>`).join("");
  body.querySelectorAll(".not-dup-btn").forEach((btn) => {
    btn.addEventListener("click", () => markNotDuplicate(btn.dataset.ids.split(",")));
  });
  document.getElementById("dupModal").classList.add("open");
}
function closeDupModal() { document.getElementById("dupModal").classList.remove("open"); }

// グループ内の全ペアを「重複ではない」として記録（以後この組は重複候補に出ない）
async function markNotDuplicate(ids) {
  if (!Array.isArray(ids) || ids.length < 2) return;
  const user = auth.currentUser;
  try {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        await setDoc(doc(db, "notDuplicates", pairKey(ids[i], ids[j])), {
          a: ids[i], b: ids[j],
          dismissedBy: user?.displayName || user?.email || "",
          dismissedAt: serverTimestamp(),
        });
      }
    }
    toast("「重複ではない」として記録しました");
    closeDupModal();
  } catch (e) {
    toast(`記録に失敗しました: ${e.message}`);
  }
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// 案件行（tr[data-href]）をマウス／キーボード両方で開けるように（WCAG 2.1.1 キーボード操作）
document.addEventListener("click", (e) => {
  const tr = e.target.closest('tr[data-href]');
  if (tr) location.href = tr.dataset.href;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    const tr = e.target.closest('tr[data-href]');
    if (tr && document.activeElement === tr) { e.preventDefault(); location.href = tr.dataset.href; }
  }
});

function getFilteredCases() {
  const f = currentFilters();
  return allCases.filter((c) => matchFilters(c, f));
}

// 次にやることの CSV（2026-11-30）: 画面に出ている（絞り込んだ）案件を、表示の並びのまま出す
function exportNextActionCsv() {
  if (!shipmentsLoaded) { toast("出荷の記録を読み込み中です。少し待ってからもう一度押してください"); return; }
  const f = currentFilters();
  const now = new Date();
  const rows = sortCases(allCases.filter((c) => matchFilters(c, f) && matchAssignedNone(c)
    && (!firstContactOnly || firstContactOver(c, now) > 0)
    && (!f.staleFilter || (!c.archived && staleFilterMatch(progressOf(c, now).level, f.staleFilter)))));
  if (rows.length === 0) { toast("出力対象の案件がありません"); return; }
  const csv = toCsv(NEXT_ACTION_CSV_HEADERS, nextActionCsvRows(rows, nextActions, { statusLabels: STATUS_LABELS, dups: nameDups }));
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `次にやること_${todayJst().replace(/-/g, "")}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function fmtFull(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function exportCsv() {
  const rows = getFilteredCases();
  if (rows.length === 0) { toast("出力対象の案件がありません"); return; }
  const headers = ["案件番号","事業所名","法人名","担当者","地域","都道府県","市町村","電話","メール","流入元","ご希望","紹介元",
    "ステータス","失注の理由","担当営業","訪問予定日","訪問開始","訪問終了","訪問形式","補助金区分","想定補助額","受信日時","最終更新","事業種別"];
  const lines = [headers.join(",")];
  rows.forEach((c) => {
    lines.push([
      c.caseNumber || "", c.officeName || "", c.corpName || "", c.contactName || "",
      c._area?.region || "", c._area?.prefecture || "", c._area?.city || "",
      c.contactPhone || "", c.contactEmail || "", SOURCE_LABELS[c.source] || c.source || "",
      INQUIRY_INTENT_LABELS[c.inquiryIntent] || c.inquiryIntent || "",
      referralLabel(c.referralSource, appSettings),
      STATUS_LABELS[c.status] || "", Number(c.status) === LOST ? lostReasonLabel(c) + (c.lostReasonNote ? `（${c.lostReasonNote}）` : "") : "",
      c.assignedUserName || "未割当", c.visitDate || "",
      c.visitTimeFrom || "", c.visitTimeTo || "", FORMAT_LABELS[c.visitFormat] || "",
      c.subsidyCategory || "", c.expectedSubsidyAmount || "",
      fmtFull(c.receivedAt), fmtFull(c.updatedAt),
      c.serviceType || "", // 事業種別は既存の列の並びを変えないよう最後に足す（2026-11-01）
    ].map(csvCell).join(","));
  });
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const today = new Date().toLocaleDateString("ja-JP").replace(/\//g, "");
  a.href = url; a.download = `案件一覧_${today}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function getNextCaseNumber() {
  const counterRef = doc(db, "_counters", "cases");
  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    const next = (snap.exists() ? snap.data().value : 0) + 1;
    tx.set(counterRef, { value: next });
    return next;
  });
}

function setFieldError(id, msg) {
  const el = document.getElementById(id + "Err");
  if (el) el.textContent = msg || "";
  const input = document.getElementById(id);
  if (input) input.classList.toggle("has-error", !!msg);
}

async function createCase(user) {
  const officeName = document.getElementById("officeName").value.trim();
  setFieldError("officeName", "");
  if (!officeName) {
    setFieldError("officeName", "事業所名を入力してください");
    document.getElementById("officeName").focus();
    return;
  }

  const btn = document.getElementById("saveNewCaseBtn");
  btn.disabled = true;
  btn.textContent = "登録中...";

  try {
    const now = serverTimestamp();
    const corpName = document.getElementById("corpName").value.trim();
    const newServiceType = document.getElementById("newServiceType")?.value || "";
    const officeRef = await addDoc(collection(db, "offices"), {
      corpName, officeName,
      phone: normalizePhone(document.getElementById("contactPhone").value),
      createdAt: now, updatedAt: now,
    });
    const caseNumber = await getNextCaseNumber();
    const caseRef = await addDoc(collection(db, "cases"), {
      caseNumber, officeId: officeRef.id, officeName, corpName,
      contactName: document.getElementById("contactName").value.trim(),
      contactEmail: normalizeEmail(document.getElementById("contactEmail").value),
      contactPhone: normalizePhone(document.getElementById("contactPhone").value),
      source: "manual", status: 1, assignedUserId: null, assignedUserName: null,
      ...statusChangePatch(1, now), // 進み具合の帯の日数は作った日から（2026-11-12）
      referralSource: null, // 紹介元は未設定で作る（案件詳細で選ぶ。決め打ちしない）
      serviceType: isServiceType(newServiceType) ? newServiceType : null, // 事業種別（任意。未設定なら案件詳細で選ぶ）
      receivedAt: now, updatedAt: now, cardReaders: [],
      subsidyCategory: null, expectedSubsidyAmount: null, lostReason: null,
      orderedAt: null, completedAt: null,
    });
    const memo = document.getElementById("newCaseMemo").value.trim();
    if (memo) {
      await addDoc(collection(db, "activities"), {
        caseId: caseRef.id, type: "memo", occurredAt: now,
        userId: user.uid, userName: user.displayName || user.email,
        subject: "初回メモ", body: memo, attachmentUrls: [],
      });
    }
    location.href = `/case-detail.html?id=${caseRef.id}`;
  } catch (e) {
    toast(`登録に失敗しました: ${e.message}`);
    btn.disabled = false;
    btn.innerHTML = '<i class="ti ti-check"></i>登録する';
  }
}

function openModal() {
  document.getElementById("newCaseModal").classList.add("open");
  document.getElementById("officeName").focus();
}
function closeModal() {
  document.getElementById("newCaseModal").classList.remove("open");
  setFieldError("officeName", "");
  ["corpName","officeName","contactName","contactPhone","contactEmail","newCaseMemo","newServiceType"]
    .forEach((id) => { const el = document.getElementById(id); if (el) el.value = ""; });
  const hint = document.getElementById("newServicePlanHint"); if (hint) hint.textContent = "";
}

// 初期化
onAuthStateChanged(auth, async (user) => {
  if (!user || !user.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  const myRole = await gateRole(db, user);
  if (!myRole) return;
  applyViewerMode(myRole);

  document.getElementById("userEmail").textContent = user.displayName || user.email;
  // 全角で入れたメール・電話は、欄を離れたときに半角へ直して見せる（保存時にも直す）
  [["contactEmail", normalizeEmail], ["contactPhone", normalizePhone]].forEach(([id, fn]) => {
    const el = document.getElementById(id);
    el?.addEventListener("change", () => { const v = fn(el.value); if (v !== el.value) el.value = v; });
    el?.addEventListener("blur", () => { const v = fn(el.value); if (v !== el.value) el.value = v; });
  });
  populateStatusFilter();
  // ?status=N（ダッシュボード「今日やること」からの遷移）を既存のステータス絞り込みへ反映
  const urlStatus = urlParams.get("status");
  if (urlStatus) {
    const sel = document.getElementById("statusFilter");
    if (sel.querySelector(`option[value="${urlStatus}"]`)) sel.value = urlStatus;
  }

  document.getElementById("logoutBtn").addEventListener("click", () => signOut(auth).then(() => location.href = "/index.html"));
  document.getElementById("newCaseBtn").addEventListener("click", openModal);
  const svcSel = document.getElementById("newServiceType");
  if (svcSel) {
    svcSel.innerHTML = serviceTypeOptionsHtml("", escHtml, { emptyLabel: "未設定（あとで案件詳細で選べます）" });
    svcSel.addEventListener("change", () => { document.getElementById("newServicePlanHint").textContent = planHintText(svcSel.value); });
  }
  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  document.getElementById("cancelModalBtn").addEventListener("click", closeModal);
  document.getElementById("saveNewCaseBtn").addEventListener("click", () => createCase(user));
  document.getElementById("newCaseModal").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  document.getElementById("searchInput").addEventListener("input", renderCases);
  document.getElementById("firstContactToggle")?.addEventListener("click", () => {
    firstContactOnly = !firstContactOnly; renderCases();
  });
  document.getElementById("statusFilter").addEventListener("change", renderCases);
  document.getElementById("staleFilter")?.addEventListener("change", renderCases);
  document.getElementById("sourceFilter").addEventListener("change", renderCases);
  document.getElementById("quoteFilter")?.addEventListener("change", renderCases);
  document.getElementById("intentFilter")?.addEventListener("change", renderCases);
  document.getElementById("referralFilter")?.addEventListener("change", renderCases);
  populateLostFilter();
  document.getElementById("lostFilter")?.addEventListener("change", renderCases);
  document.getElementById("showArchived")?.addEventListener("change", () => { populateAreaFilters(); renderCases(); });
  // 上位を変えたら下位の選択肢を作り直す（存在しない組み合わせを残さない）
  document.getElementById("regionFilter")?.addEventListener("change", () => { populateAreaFilters(); renderCases(); });
  document.getElementById("prefFilter")?.addEventListener("change", () => { populateAreaFilters(); renderCases(); });
  document.getElementById("cityFilter")?.addEventListener("change", renderCases);
  document.getElementById("exportCsvBtn").addEventListener("click", exportCsv);
  document.getElementById("exportNextCsvBtn")?.addEventListener("click", exportNextActionCsv);
  // 次にやること（2026-11-30）: 絞り込みのセレクトと、件数の帯のボタン
  const naSel = document.getElementById("nextActionFilter");
  const urlNext = urlParams.get("next");
  naSel?.addEventListener("change", renderCases);
  document.getElementById("nextActionSummary")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-na], button[data-na-who]");
    if (!b || !naSel) return;
    if (b.dataset.na !== undefined) {
      const v = b.dataset.na;
      const opt = [...naSel.options].find((o) => o.value === v);
      naSel.value = naSel.value === v || !opt ? "" : v; // もう一度押すと解除
    } else {
      const asel = document.getElementById("assigneeFilter");
      const v = b.dataset.naWho;
      const same = naSel.value === NA_TODO && asel.value === v;
      naSel.value = same ? "" : NA_TODO;
      if (![...asel.options].some((o) => o.value === v)) return;
      asel.value = same ? "" : v; asel.dataset.pref = asel.value; savePref("cases.assignee", asel.value);
    }
    renderCases();
  });
  document.getElementById("dupCheckBtn")?.addEventListener("click", openDupModal);
  document.getElementById("dupModalClose")?.addEventListener("click", closeDupModal);
  document.getElementById("dupModal")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeDupModal(); });
  document.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => {
    const f = th.dataset.sort;
    if (sortState.field === f) sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
    else sortState = { field: f, dir: DATE_FIELDS.includes(f) || NUMERIC_FIELDS.includes(f) ? "desc" : "asc" };
    syncSortSelect();
    updateSortIndicators();
    renderCases();
  }));
  // 並び替えのボタン（見出しを押すのと同じ。見出しで並べると「見出しで指定中」になる）
  const sortSel = document.getElementById("sortSelect");
  const syncSortSelect = () => {
    const v = `${sortState.field}:${sortState.dir}`;
    sortSel.value = [...sortSel.options].some((o) => o.value === v && !o.hidden) ? v : "custom";
    savePref("cases.sort", v);
  };
  {
    const saved = loadPref("cases.sort", "");
    const [f, d] = saved.split(":");
    if (f && (d === "asc" || d === "desc")) sortState = { field: f, dir: d };
    syncSortSelect();
  }
  sortSel.addEventListener("change", () => {
    if (sortSel.value === "custom") return;
    const [f, d] = sortSel.value.split(":");
    sortState = { field: f, dir: d };
    syncSortSelect();
    updateSortIndicators();
    renderCases();
  });
  // 担当の絞り込み。ホームの「担当営業が決まっていない案件」など URL で来たときは、
  // 覚えている「自分」と重なって0件にならないよう、その回だけ「全員」で開く（覚え直さない）
  myEmail = user.email;
  const assigneeSel = document.getElementById("assigneeFilter");
  bindPrefSelect(assigneeSel, "cases.assignee", renderCases);
  // ホームを「自分の分」で見ていたときは ?assignee=me が付いてくる
  const urlAssignee = urlParams.get("assignee") === "me" ? "__me" : "";
  if (urlAssignee || urlParams.get("assignee") === "all" || urlAssignedNone || urlStatus) { assigneeSel.value = urlAssignee; assigneeSel.dataset.pref = urlAssignee; }
  updateSortIndicators();
  updateDeadlineBanner();
  populateReferralFilter();
  try {
    const ss = await getDoc(doc(db, "appConfig", "settings"));
    if (ss.exists()) {
      appSettings = ss.data();
      deadline = resolveDeadline(appSettings); updateDeadlineBanner();
      populateReferralFilter();
      if (allCases.length) renderCases(); // 一覧描画後に届いた場合だけ再描画
    }
  } catch (_) {}

  // 「重複ではない」確定ペアを購読（重複候補から除外する）
  onSnapshot(collection(db, "notDuplicates"), (snap) => {
    dismissedPairs = new Set(snap.docs.map((d) => d.id));
    renderDuplicateBanner();
  });

  // 住所は事業所側にあるので一緒に購読する（案件だけでは都道府県が出せない）
  onSnapshot(collection(db, "offices"), (snap) => {
    officesById = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    if (allCases.length) { applyAreas(); populateAreaFilters(); renderCases(); }
  });

  // 出荷（次にやることの分類に使う。読むだけ・2026-11-30）。読めなくても一覧は出す
  onSnapshot(collection(db, "shipments"), (snap) => {
    allShipments = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    shipmentsLoaded = true;
    recomputeNextActions();
    if (allCases.length) renderCases();
  }, (e) => {
    console.warn("出荷を読めませんでした（次にやることは出せません）", e);
  });
  // ?next=<分類> で開いたら、その分類で絞り込む（ホーム等からのリンク用）
  if (urlNext && naSel) { naSel.innerHTML += `<option value="${escHtml(urlNext)}"></option>`; naSel.value = urlNext; }

  const q = query(collection(db, "cases"), orderBy("receivedAt", "desc"));
  onSnapshot(q, (snap) => {
    allCases = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    recomputeNextActions();
    fillAssigneeSelect(assigneeSel, allCases, myEmail);
    applyAreas();
    populateAreaFilters();
    renderCases();
    renderDuplicateBanner();
  });
});
