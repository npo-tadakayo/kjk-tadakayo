import { esc as escHtml } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import { normalizeEmail, normalizePhone } from "/js/normalize.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, orderBy, onSnapshot,
  addDoc, setDoc, serverTimestamp, doc, getDoc, getDocs, runTransaction, isPracticeMode }
  from "/js/fs.js";
import { gateRole, applyViewerMode, isAdmin as isAdminRole, isViewer } from "/js/role.js";
import { triageWaitingCases } from "/js/triage-wait.js"; // 振り分け待ち（2026-12-14 第1段）
import {
  STATUS_LABELS, SOURCE_LABELS, PHASES, LOST, ENGAGED_STATUSES,
  DEADLINE, daysUntilDeadline, resolveDeadline, deadlineLabel,
  ARCHIVE_REASONS, computeDuplicateGroups, pairKey,
  referralOptions, referralLabel, INQUIRY_INTENT_LABELS,
  LOST_REASONS, lostReasonLabel,
} from "/js/constants.js";
import { matchWork, workInfo } from "/js/work-filters.js";
import { matchAssignee, fillAssigneeSelect, bindPrefSelect, savePref, loadPref } from "/js/assignee-filter.js";
import { assigneeLabel, triagedLabel, userNameMap } from "/js/assignee-label.js"; // 担当の名前は ID からユーザー一覧で引く（2026-12-13 U2a）
import { PURPOSE, peopleChoices } from "/js/people-pick.js"; // 担当営業の候補の決まり（案件の画面と同じ・2026-12-20）
import { attachAssigneePicker, assigneePickerButtonHtml } from "/js/assignee-picker.js"; // 担当営業を打って絞り込んで選ぶ（2026-12-20）
import { saveAssigneeToCase, assigneeToastText, practiceUsers } from "/js/assignee-save.js"; // 担当営業の保存の正本（案件の画面と共通）
import { areaOf, PREFECTURES } from "/js/area.js";
import { validateNewCaseInput, newCaseOfficeAddress } from "/js/case-copy.js"; // 新規案件登録の入力の確かめ（2026-12-13 P1）
import { visitFull, FORMAT_LABELS } from "/js/schedule-core.js";
import { countBusinessDaysOver, FIRST_CONTACT_LIMIT } from "/js/first-contact.js";
// 事業種別（cases.serviceType・2026-11-01）。同じ事業所の案件が並んだとき、どの事業かをラベルで見分ける
import { serviceTypeBadge, serviceTypeOptionsHtml, planHintText } from "/js/service-types.js";
// 進み具合の帯（2026-11-12・CRM改善2 §3.5）。一覧は案件の文書の値だけで出す（出荷・対応記録は読まない）
import { caseProgress, caseStaleLevel, resolveStaleConfig, staleFilterMatch,
  progressDotsHtml, progressAriaLabel, statusChangePatch } from "/js/case-progress.js";
import { matchesSearch, caseSearchFields } from "/js/search-rules.js"; // 文字のゆれを吸収する検索（2026-12-13 2-5b・S5・S6）
import { attachSelectFilterById } from "/js/select-filter.js"; // 打って絞れる入力欄（2-5b・S7）
import { AREA_NONE, areaMatch, areaFilterState, placeLabel, comparePlace, officeCodeOf } from "/js/case-area.js"; // 住所の絞り込み・所在地（2026-12-22）
import { isPrepay, prepayBadgeHtml } from "/js/prepay.js"; // 「前払い」の印（2026-12-28）
import { orderByConsentOn } from "/js/order-consent.js"; // 「発注（承諾書）」の名前（スイッチがオンのとき）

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

function formatDate(ts) {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });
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
let sortState = { field: "receivedAt", dir: "desc" };
let myEmail = ""; // 「担当：自分」の照合に使う（ログイン中の人のアドレス）
let amAdmin = false; // 振り分け待ちの範囲（管理者は全部）に使う
let userNames = new Map(); // 担当の表示名（users から。読めなければ空で、案件の写しの名前を使う）
let usersList = []; // 担当営業の候補の元（users。練習モードは練習用の名簿）
let canChangeAssignee = false; // 一覧から担当を変えられるか（閲覧のみは名前を見るだけ・案件の画面と同じ）
let currentAuthUser = null; // 保存の assignedBy などに使うログイン中の人

// URLパラメータでの初期絞り込み（ダッシュボード「今日やること」からの遷移用）。
// ?status=N は既存の statusFilter セレクトへそのまま反映（init 内）。
// ?assigned=none は「担当営業が決まっていない案件」＝ステータス3〜13（失注除く）かつ assignedUserId 未設定。
// 対応するプルダウンUIは無いため、既存の絞り込みセレクトは増やさず表示側だけを絞り込む。
const urlParams = new URLSearchParams(location.search);
let urlAssignedNone = urlParams.get("assigned") === "none";
function matchAssignedNone(c) {
  return !urlAssignedNone || (ENGAGED_STATUSES.includes(Number(c.status)) && !c.assignedUserId);
}

// ?work=（メニューの業務の区分・work-filters.js）。解除ボタンで URL から外して描き直す（2026-12-13 U1）
let workKey = workInfo(urlParams.get("work")) ? urlParams.get("work") : "";
function updateWorkBanner() {
  const bn = document.getElementById("workBanner");
  if (!bn) return;
  const w = workInfo(workKey);
  bn.style.display = w ? "" : "none";
  if (w) document.getElementById("workText").textContent = `絞り込み中: ${w.label}（${w.desc}）`;
}
function clearWork() {
  workKey = "";
  const u = new URL(location.href);
  u.searchParams.delete("work");
  history.replaceState(null, "", u.pathname + u.search + u.hash);
  updateWorkBanner();
  // メニューの強調も「案件一覧（すべて）」へ戻す
  if (window.renderCrmNav) window.renderCrmNav();
  renderCases();
}

// 事業所（offices）の辞書。案件には住所が無く officeId しか持たないため、
// 都道府県・地域・市町村はここから引く（住所の分解は area.js）。
// cases と offices はどちらが先に届くか決まらないので、両方が届くたびに付け直す。
let officesById = {};
function applyAreas() {
  allCases.forEach((c) => { c._area = areaOf(c, officesById); });
}

const NUMERIC_FIELDS = ["caseNumber", "status"];
const DATE_FIELDS = ["receivedAt", "updatedAt"];
function sortValue(c, f) {
  if (DATE_FIELDS.includes(f)) { const v = c[f]; return v?.toMillis ? v.toMillis() : (v ? new Date(v).getTime() : 0); }
  if (NUMERIC_FIELDS.includes(f)) return Number(c[f]) || 0;
  if (f === "source") return SOURCE_LABELS[c.source] || c.source || "";
  if (f === "referralSource") return referralLabel(c.referralSource, appSettings) || "";
  // 担当が決まっていない案件は空文字（今までどおり昇順で先頭・降順で末尾に固まる）。名前は users から引く
  if (f === "assignedUserName") return c.assignedUserId ? assigneeLabel(c, userNames) : "";
  // 振り分けた人も名前で並べる（いない案件は空文字・2026-12-21 決定2）
  if (f === "triagedByName") return triagedLabel(c, userNames);
  return (c[f] || "").toString();
}
function sortCases(arr) {
  const { field, dir } = sortState;
  const m = dir === "asc" ? 1 : -1;
  return [...arr].sort((a, b) => {
    // 所在地は案件の項目ではなく事業所から導出した値（_area）で並べる（北から・昇順は未登録が末尾）
    if (field === "prefecture") {
      // 都道府県が空の案件は、昇順でも降順でも末尾にまとめる（向きを変えても先頭に空が並ばないように）
      const na = !a._area?.prefecture, nb = !b._area?.prefecture;
      if (na !== nb) return na ? 1 : -1;
      return comparePlace(a._area, b._area) * m;
    }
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
    search: document.getElementById("searchInput").value.trim(),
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
    triageFilter: document.getElementById("triageFilter")?.value || "",
  };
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
                          regionFilter, prefFilter, cityFilter, assigneeFilter }) {
  // 対象外（テスト/重複/スパム/採用しない）は既定で非表示。チェック時のみ表示。
  if (c.archived && !showArchived) return false;
  // 事業所名・法人名・担当者名・種別・案件番号・電話・事業所番号・市町村で、文字のゆれを吸収して探す（2-5b・S5・S6）
  const matchSearch = !search || matchesSearch(caseSearchFields(c, officesById[c.officeId]), search);
  const matchStatus = !statusFilter || String(c.status) === statusFilter;
  const matchSource = !sourceFilter || c.source === sourceFilter;
  // 紹介元（referralSource）。SOURCE_LABELS の流入元とは別物。
  const matchReferral = !referralFilter ||
    (referralFilter === REFERRAL_NONE ? !c.referralSource : c.referralSource === referralFilter);
  // 失注の理由（失注案件だけが対象。理由なしは「未記入」で選べる）
  const matchLost = !lostFilter || (Number(c.status) === LOST
    && (lostFilter === REFERRAL_NONE ? !LOST_REASONS[c.lostReason] : c.lostReason === lostFilter));
  const matchArea = areaMatch(c._area, { region: regionFilter, pref: prefFilter, city: cityFilter });
  return matchSearch && matchStatus && matchSource && quoteMatch(c, quoteFilter)
    && intentMatch(c, intentFilter) && matchReferral && matchLost && matchArea
    && matchAssignee(c.assignedUserId, assigneeFilter, myEmail);
}

// 地域→都道府県→市町村の順に絞り込む。上位を選ぶと、下位の選択肢は
// その範囲に実際に案件がある値だけに減る（存在しない組み合わせを選ばせないため）。決まりは case-area.js。
function populateAreaFilters(changed = "") {
  const region = document.getElementById("regionFilter");
  const pref = document.getElementById("prefFilter");
  const city = document.getElementById("cityFilter");
  if (!region || !pref || !city) return;

  const rows = allCases.filter((c) => c.archived ? document.getElementById("showArchived")?.checked : true);
  const st = areaFilterState(rows.map((c) => c._area), { region: region.value, pref: pref.value, city: city.value }, changed);

  const fill = (sel, values, allLabel, value, extra = "") => {
    sel.innerHTML = `<option value="">${allLabel}</option>`
      + values.map((v) => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join("") + extra;
    sel.value = value;
  };
  fill(region, st.regions, "すべての地域", st.values.region);
  fill(pref, st.prefs, "すべての都道府県", st.values.pref,
    st.hasBlank ? `<option value="${AREA_NONE}">住所が未登録</option>` : "");
  fill(city, st.cities, "すべての市町村", st.values.city);
  city.disabled = st.cityDisabled;
}

// 0件のときの「絞り込みを全部外す」。検索・選択欄・超過のみ・URL 由来の絞り込みを外す（並び順と「対象外も表示」はそのまま）
function clearAllFilters() {
  document.getElementById("searchInput").value = "";
  ["statusFilter", "staleFilter", "triageFilter", "sourceFilter", "quoteFilter", "intentFilter", "referralFilter",
    "lostFilter", "regionFilter", "prefFilter", "cityFilter"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const assigneeSel = document.getElementById("assigneeFilter");
  // 担当の「打って絞り込み」の欄に残った文字も消す（選択肢を元に戻す）
  const assigneeTyped = assigneeSel.previousElementSibling;
  if (assigneeTyped && assigneeTyped.classList.contains("select-filter") && assigneeTyped.value) {
    assigneeTyped.value = ""; assigneeTyped.dispatchEvent(new Event("input"));
  }
  if (assigneeSel.value) { // 手で「全員」に選び直したのと同じく覚え直す
    assigneeSel.value = ""; assigneeSel.dataset.pref = ""; savePref("cases.assignee", "");
  }
  firstContactOnly = false;
  urlAssignedNone = false;
  const u = new URL(location.href);
  ["assigned", "assignee", "status", "stale", "triage"].forEach((k) => u.searchParams.delete(k));
  history.replaceState(null, "", u.pathname + u.search + u.hash);
  populateAreaFilters();
  clearWork(); // ?work= を外して描き直す
  document.getElementById("searchInput").focus();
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
    const { days, level } = caseStaleLevel(c, now, cfg); // ホームの「止まっている案件」と同じ関数
    return { p, days, level, cfg };
  } catch (e) { // 帯を出せなくても一覧は出す
    console.warn("進み具合を出せませんでした", c && c._id, e);
    return { p: null, days: null, level: "unknown", cfg };
  }
}

function renderCases() {
  if (casesLoadFailed) return; // 案件を一度も読めていない: 「読み込めませんでした」を残す（「0件」に見せない・W1）
  const f = currentFilters();
  const now = new Date();
  // 件数は他の絞り込み条件に関わらず、全案件のうちの超過数（見落とし防止）
  updateFirstContactBanner(allCases.filter((c) => firstContactOver(c, now) > 0).length);
  const filtered = sortCases(visibleCases(f, now));

  const tbody = document.getElementById("casesBody");
  const table = document.getElementById("casesTable");
  const empty = document.getElementById("emptyEl");
  document.getElementById("loadingEl").style.display = "none";

  // キャラクターの絵は、案件が1件も無いときだけ。絞り込みで0件のときは表の見出しを残して中で知らせる（2026-12-22）
  if (allCases.length === 0) {
    table.style.display = "none";
    empty.style.display = "block";
    tbody.innerHTML = "";
    const msg = empty.querySelector("p");
    if (msg) msg.textContent = "案件がまだ登録されていません";
    return;
  }

  table.style.display = "table";
  empty.style.display = "none";

  if (filtered.length === 0) {
    const cols = table.querySelectorAll("thead th").length;
    // 絞り込みが何も無いのに0件＝全部が対象外。外すボタンでは出てこないので、「対象外も表示」を案内する
    const anyFilter = !!(f.search || f.statusFilter || f.sourceFilter || f.quoteFilter || f.intentFilter || f.referralFilter || f.lostFilter
      || f.regionFilter || f.prefFilter || f.cityFilter || f.assigneeFilter || urlAssignedNone || !!workKey || firstContactOnly || f.staleFilter || f.triageFilter);
    tbody.innerHTML = anyFilter
      ? `<tr class="no-match-row"><td colspan="${cols}" data-viewer-ok>
      <div class="no-match"><span>条件に合う案件がありません</span>
      <button type="button" class="btn btn-ghost" data-clear-filters>絞り込みを全部外す</button></div></td></tr>`
      : `<tr class="no-match-row"><td colspan="${cols}" data-viewer-ok>
      <div class="no-match"><span>表示できる案件がありません（対象外の案件だけがあります。「対象外も表示」に印を付けると出ます）</span></div></td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((c) => {
    const over = firstContactOver(c, now);
    const pg = progressOf(c, now);
    const rowStyle = c.archived ? "opacity:.55" : (over > 0 ? "background:#FFF4F6;box-shadow:inset 4px 0 0 #c02828" : "");
    return `
    <tr tabindex="0" role="link" data-href="/case-detail.html?id=${c._id}" aria-label="案件 #${c.caseNumber || ""} ${escHtml(c.officeName || "")} の詳細を開く。${escHtml(progressAriaLabel(pg.p, pg.days, pg.level))}${isPrepay(c) ? "（前払い）" : ""}${over > 0 ? `（初期連絡 超過${over}日）` : ""}"${rowStyle ? ` style="${rowStyle}"` : ""}>
      <td><strong>#${c.caseNumber || "—"}</strong></td>
      <td class="col-office">
        <div style="font-weight:500">${escHtml(c.officeName || "—")}${c.archived ? archivedBadge(c) : ""}</div>
        ${c.corpName ? `<div style="font-size:12px;color:var(--color-ink-muted)">${escHtml(c.corpName)}</div>` : ""}
        ${officeCodeHtml(c)}
        <div style="margin-top:2px">${serviceTypeBadge(c, escHtml)}</div>
      </td>
      <td>${escHtml(placeLabel(c._area)) || areaBlank()}</td>
      <td><span class="badge badge-${c.status}"${Number(c.status) === LOST ? ` title="失注の理由: ${escHtml(lostReasonLabel(c))}${c.lostReasonNote ? `（${escHtml(c.lostReasonNote)}）` : ""}"` : ""}>${STATUS_LABELS[c.status] || "—"}</span>${Number(c.status) === LOST ? `<div style="font-size:11px;color:var(--color-ink-muted);margin-top:2px">${escHtml(lostReasonLabel(c))}</div>` : ""}${over > 0 ? ` <span style="display:inline-block;font-size:11px;font-weight:700;color:#fff;background:#c02828;border-radius:10px;padding:1px 8px;white-space:nowrap" title="申込から${FIRST_CONTACT_LIMIT}営業日を超えています">初期連絡 超過${over}日</span>` : ""}${prepayCellHtml(c)}${progressDotsHtml(pg.p, pg.days, pg.level, pg.cfg)}</td>
      <td class="col-assignee">${assigneeCellHtml(c)}</td>
      <td class="col-triage">${escHtml(triagedLabel(c, userNames)) || "—"}</td>
      <td>${escHtml(c.contactName || "") || "—"}</td>
      <td>${SOURCE_LABELS[c.source] || c.source || "—"}${intentBadge(c)}</td>
      <td>${escHtml(referralLabel(c.referralSource, appSettings)) || "—"}</td>
      <td>${c.visitDate ? escHtml(visitFull(c.visitDate, c.visitTimeFrom)) : "—"}</td>
      <td>${formatDate(c.receivedAt)}</td>
      <td>${formatDate(c.updatedAt)}</td>
    </tr>
  `; }).join("");
}

// ステータスの下の「前払い」の印（前払いの案件だけ）。一覧では出荷を読まないので、案件の記録だけで決める
function prepayCellHtml(c) {
  const b = prepayBadgeHtml(c);
  return b ? `<div style="margin-top:4px">${b}</div>` : "";
}

// 事業所名の下の事業所番号（無ければ何も出さない）
function officeCodeHtml(c) {
  const code = officeCodeOf(c, officesById[c.officeId]);
  return code ? `<div style="font-size:12px;color:var(--color-ink-muted)">事業所番号 ${escHtml(code)}</div>` : "";
}

// 担当営業のセル。変えられる人には打って絞り込めるボタン、閲覧のみには名前だけ（案件の画面と同じ決まり・2026-12-20）
function assigneeCellHtml(c) {
  const label = assigneeLabel(c, userNames);
  return canChangeAssignee ? assigneePickerButtonHtml(c._id, label, c.assignedUserId || "") : escHtml(label);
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
  return ` <span style="font-size:11px;font-weight:600;color:#6f5420;background:#FCF3E6;border:1px solid #e6cfa0;border-radius:10px;padding:1px 7px;margin-left:6px">対象外・${escHtml(label)}</span>`;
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
        <button type="button" class="btn btn-ghost not-dup-btn" data-viewer-lock data-ids="${g.map((c) => c._id).join(",")}" style="font-size:12px;white-space:nowrap">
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


// 案件行（tr[data-href]）をマウス／キーボード両方で開けるように（WCAG 2.1.1 キーボード操作）
// 担当営業の選び（[data-assignee-picker]）を押したときは案件を開かない
document.addEventListener("click", (e) => {
  if (e.target.closest('[data-assignee-picker]')) return;
  const tr = e.target.closest('tr[data-href]');
  if (tr) location.href = tr.dataset.href;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    if (e.target.closest('[data-assignee-picker]')) return;
    const tr = e.target.closest('tr[data-href]');
    if (tr && document.activeElement === tr) { e.preventDefault(); location.href = tr.dataset.href; }
  }
});

// 一覧から担当営業を選んだとき。確認は出さずすぐ保存し、そのセルだけ描き直す（失敗したら知らせて元のまま）
async function saveAssigneeFromList(btn, id) {
  const caseId = btn.dataset.caseId;
  const c = allCases.find((x) => x._id === caseId);
  if (!c) return;
  const td = btn.closest("td");
  try {
    const r = await saveAssigneeToCase({ db, caseId, case: c, users: usersList, currentUser: currentAuthUser, value: id });
    toast(assigneeToastText(r.name));
  } catch (err) {
    alert(`担当営業を保存できませんでした。通信を確かめて、もう一度選んでください。（${err.message || err}）`);
  } finally {
    // 保存すると一覧がすぐ描き直される（onSnapshot）ので、ボタンは探し直してから焦点を戻す（レビュー重3）
    if (td && td.isConnected) td.innerHTML = assigneeCellHtml(c);
    document.querySelector(`#casesBody [data-assignee-picker][data-case-id="${CSS.escape(caseId)}"]`)?.focus();
  }
}

// 画面に出す案件（絞り込みの帯・URL の ?work= ?assigned= ?stale=・超過のみ表示を含む）。CSV も同じ範囲を出す（2026-12-13 U1 レビュー）
function visibleCases(f, now = new Date()) {
  return allCases.filter((c) => matchFilters(c, f) && matchAssignedNone(c) && matchWork(c, workKey)
    && (!firstContactOnly || firstContactOver(c, now) > 0)
    && (!f.staleFilter || (!c.archived && staleFilterMatch(progressOf(c, now).level, f.staleFilter)))
    && (!f.triageFilter || triageIds().has(c._id)));
}
// 振り分け待ち（担当がいない・終わっていない案件。範囲はホームのカードと同じ＝自分が受け持つ県の分・管理者は全部）。選んだときだけ数える
let triageIdsCache = null;
function triageIds() {
  if (!triageIdsCache || triageIdsCache.src !== allCases || triageIdsCache.settings !== appSettings || triageIdsCache.offices !== officesById) {
    triageIdsCache = { src: allCases, settings: appSettings, offices: officesById,
      ids: new Set(triageWaitingCases(allCases, { settings: appSettings, myEmail, isAdmin: amAdmin, officesById }).map((c) => c._id)) };
  }
  return triageIdsCache.ids;
}
function getFilteredCases() {
  return sortCases(visibleCases(currentFilters())); // 並び順も画面と同じ
}

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function fmtFull(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function exportCsv() {
  const rows = getFilteredCases();
  if (rows.length === 0) { toast("出力対象の案件がありません"); return; }
  const headers = ["案件番号","事業所名","法人名","担当者","地域","都道府県","市町村","電話","メール","流入元","ご希望","紹介元",
    "ステータス","失注の理由","担当営業","振り分け","訪問予定日","訪問開始","訪問終了","訪問形式","補助金区分","想定補助額","受信日時","最終更新","事業種別","事業所番号"];
  const lines = [headers.join(",")];
  rows.forEach((c) => {
    lines.push([
      c.caseNumber || "", c.officeName || "", c.corpName || "", c.contactName || "",
      c._area?.region || "", c._area?.prefecture || "", c._area?.city || "",
      c.contactPhone || "", c.contactEmail || "", SOURCE_LABELS[c.source] || c.source || "",
      INQUIRY_INTENT_LABELS[c.inquiryIntent] || c.inquiryIntent || "",
      referralLabel(c.referralSource, appSettings),
      STATUS_LABELS[c.status] || "", Number(c.status) === LOST ? lostReasonLabel(c) + (c.lostReasonNote ? `（${c.lostReasonNote}）` : "") : "",
      assigneeLabel(c, userNames), triagedLabel(c, userNames), c.visitDate || "",
      c.visitTimeFrom || "", c.visitTimeTo || "", FORMAT_LABELS[c.visitFormat] || "",
      c.subsidyCategory || "", c.expectedSubsidyAmount || "",
      fmtFull(c.receivedAt), fmtFull(c.updatedAt),
      c.serviceType || "", // 事業種別は既存の列の並びを変えないよう最後に足す（2026-11-01）
      officeCodeOf(c, officesById[c.officeId]), // 事業所番号も同じ理由で最後に足す（2026-12-22）
    ].map(csvCell).join(","));
  });
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).replace(/-/g, "");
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
  const newServiceType = document.getElementById("newServiceType")?.value || "";
  const prefecture = document.getElementById("newPrefecture")?.value || "";
  const city = document.getElementById("newCity")?.value || "";
  // 事業所名・都道府県・事業種別は必須（2026-12-13 P1）。空なら欄の下に理由を出して止める
  const checked = validateNewCaseInput({ officeName, prefecture, serviceType: newServiceType });
  ["officeName", "newPrefecture", "newServiceType"].forEach((id) => setFieldError(id, ""));
  if (!checked.ok) {
    const e = checked.errors;
    if (e.officeName) setFieldError("officeName", e.officeName);
    if (e.prefecture) setFieldError("newPrefecture", e.prefecture);
    if (e.serviceType) setFieldError("newServiceType", e.serviceType);
    document.getElementById(e.officeName ? "officeName" : e.prefecture ? "newPrefecture" : "newServiceType").focus();
    return;
  }

  const btn = document.getElementById("saveNewCaseBtn");
  btn.disabled = true;
  btn.textContent = "登録中...";

  try {
    const now = serverTimestamp();
    const corpName = document.getElementById("corpName").value.trim();
    const officeRef = await addDoc(collection(db, "offices"), {
      corpName, officeName,
      ...newCaseOfficeAddress({ prefecture, city }), // 都道府県・市区町村・address（地域は都道府県から決まる）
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
      serviceType: newServiceType, // 事業種別（必須。上の確かめで一覧の正式名だと確認済み）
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
  ["officeName", "newPrefecture", "newServiceType"].forEach((id) => setFieldError(id, ""));
  ["corpName","officeName","contactName","contactPhone","contactEmail","newCaseMemo","newServiceType","newPrefecture","newCity"]
    .forEach((id) => { const el = document.getElementById(id); if (el) el.value = ""; });
  const hint = document.getElementById("newServicePlanHint"); if (hint) hint.textContent = "";
}

// 初期化
onAuthStateChanged(auth, async (user) => {
  if (!user || !user.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  const myRole = await gateRole(db, user);
  if (!myRole) return;
  applyViewerMode(myRole);
  amAdmin = isAdminRole(myRole);
  canChangeAssignee = !isViewer(myRole);
  currentAuthUser = user;
  // 練習モードでは、自分と架空の担当者を候補にする（練習DBに users は置かない・案件の画面と同じ）
  if (isPracticeMode()) usersList = practiceUsers(user);
  attachAssigneePicker(document.getElementById("casesBody"), {
    getContext: (btn) => {
      const c = allCases.find((x) => x._id === btn.dataset.caseId);
      if (!c) return null;
      return { currentId: c.assignedUserId || "", choices: peopleChoices(usersList, PURPOSE.ASSIGNEE, {
        myId: myEmail, practice: isPracticeMode(), selectedId: c.assignedUserId || "", fallbackName: c.assignedUserName || "" }) };
    },
    onChoose: saveAssigneeFromList,
  });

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
  // ?stale=warn|alert（ホーム「止まっている案件」からの遷移）を既存の「止まり具合」の選択欄へ反映
  const urlStale = urlParams.get("stale");
  if (urlStale) {
    const sel = document.getElementById("staleFilter");
    if (sel && sel.querySelector(`option[value="${urlStale}"]`)) sel.value = urlStale;
  }

  // ?triage=wait（ホーム「振り分け待ち」からの遷移）を「振り分け待ち」の選択欄へ反映
  const urlTriage = urlParams.get("triage");
  if (urlTriage) {
    const sel = document.getElementById("triageFilter");
    if (sel && sel.querySelector(`option[value="${urlTriage}"]`)) sel.value = urlTriage;
  }

  document.getElementById("logoutBtn").addEventListener("click", () => signOut(auth).then(() => location.href = "/index.html"));
  document.getElementById("newCaseBtn").addEventListener("click", openModal);
  const prefSel = document.getElementById("newPrefecture"); // 47都道府県（北から順・事業所の画面の新規登録と同じ area.js の一覧）
  if (prefSel) prefSel.innerHTML = `<option value="">選んでください</option>` + PREFECTURES.map((p) => `<option value="${escHtml(p)}">${escHtml(p)}</option>`).join("");
  const svcSel = document.getElementById("newServiceType");
  if (svcSel) {
    svcSel.innerHTML = serviceTypeOptionsHtml("", escHtml, { emptyLabel: "選んでください" });
    svcSel.addEventListener("change", () => { document.getElementById("newServicePlanHint").textContent = planHintText(svcSel.value); });
  }
  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  document.getElementById("cancelModalBtn").addEventListener("click", closeModal);
  document.getElementById("saveNewCaseBtn").addEventListener("click", () => createCase(user));
  document.getElementById("newCaseModal").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  document.getElementById("searchInput").addEventListener("input", renderCases);
  attachSelectFilterById("assigneeFilter"); // 選択肢が10件以上のとき打って絞れる（2-5b・S7）
  attachSelectFilterById("cityFilter");
  document.getElementById("firstContactToggle")?.addEventListener("click", () => {
    firstContactOnly = !firstContactOnly; renderCases();
  });
  document.getElementById("statusFilter").addEventListener("change", renderCases);
  document.getElementById("staleFilter")?.addEventListener("change", renderCases);
  document.getElementById("triageFilter")?.addEventListener("change", renderCases);
  document.getElementById("sourceFilter").addEventListener("change", renderCases);
  document.getElementById("quoteFilter")?.addEventListener("change", renderCases);
  document.getElementById("intentFilter")?.addEventListener("change", renderCases);
  document.getElementById("referralFilter")?.addEventListener("change", renderCases);
  populateLostFilter();
  document.getElementById("lostFilter")?.addEventListener("change", renderCases);
  document.getElementById("showArchived")?.addEventListener("change", () => { populateAreaFilters(); renderCases(); });
  // 上位を変えたら下位の選択肢を作り直す（存在しない組み合わせを残さない）
  document.getElementById("regionFilter")?.addEventListener("change", () => { populateAreaFilters("region"); renderCases(); });
  document.getElementById("prefFilter")?.addEventListener("change", () => { populateAreaFilters("pref"); renderCases(); });
  document.getElementById("cityFilter")?.addEventListener("change", renderCases);
  document.getElementById("casesBody").addEventListener("click", (e) => {
    if (e.target.closest("[data-clear-filters]")) clearAllFilters();
  });
  document.getElementById("exportCsvBtn").addEventListener("click", exportCsv);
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
    let [f, d] = saved.split(":");
    if (f === "region" || f === "city") f = "prefecture"; // 列をまとめる前に覚えた並び順（2026-12-22）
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
  if (urlAssignee || urlParams.get("assignee") === "all" || urlAssignedNone || urlStatus || urlStale || urlTriage || workKey) { assigneeSel.value = urlAssignee; assigneeSel.dataset.pref = urlAssignee; }
  document.getElementById("workClear")?.addEventListener("click", clearWork);
  updateWorkBanner();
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

  // 担当の表示名（users は登録職員なら読める。練習モードの DB には無いので、その間は案件の写しの名前を使う）
  // 一覧の表示を待たせないよう、待たずに読んで届いたら描き直す
  getDocs(collection(db, "users")).then((s) => {
    const list = s.docs.map((d) => ({ _id: d.id, ...d.data() }));
    userNames = userNameMap(list);
    if (!isPracticeMode()) usersList = list;
    if (allCases.length) { fillAssigneeSelect(document.getElementById("assigneeFilter"), allCases, myEmail, userNames); renderCases(); }
  }).catch(() => { userNames = new Map(); });

  // 「重複ではない」確定ペアを購読（重複候補から除外する）
  onSnapshot(collection(db, "notDuplicates"), (snap) => {
    dismissedPairs = new Set(snap.docs.map((d) => d.id));
    renderDuplicateBanner();
  }, (e) => showLoadFailed("重複ではない組の記録", e));

  // 住所は事業所側にあるので一緒に購読する（案件だけでは都道府県が出せない）
  onSnapshot(collection(db, "offices"), (snap) => {
    officesById = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    if (allCases.length) { applyAreas(); populateAreaFilters(); renderCases(); }
  }, (e) => showLoadFailed("事業所（都道府県・地域）", e));

  const q = query(collection(db, "cases"), orderBy("receivedAt", "desc"));
  onSnapshot(q, (snap) => {
    casesLoadedOnce = true; casesLoadFailed = false;
    allCases = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    fillAssigneeSelect(assigneeSel, allCases, myEmail, userNames);
    applyAreas();
    populateAreaFilters();
    renderCases();
    renderDuplicateBanner();
  }, (e) => showLoadFailed("案件", e));
});
