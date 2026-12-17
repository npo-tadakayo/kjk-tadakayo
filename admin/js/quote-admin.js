// 見積もりカード — 案件詳細（対応記録タブの先頭）
//
// できること:
//   ・その案件に紐づく見積もり（quotes）を版が新しい順に一覧表示
//   ・見積もりが無い案件で、スタッフが最初の見積もりを作る（staffCreateQuote）
//   ・各版の「見積書を表示」から /quote-print.html を開き、閲覧・印刷・PDF保存・事業所へ送付ができる
//   ・PDFを開く（保存済みの場合）
//   ・事業所へ再送（Cloud Functions の resendQuoteMail を呼ぶ。Storage の保存済みPDFを添付して送る）
//   ・電話・メール・FAX で受けた申込を「受注確定」にする（staffAcceptQuote。設計 §5 A）
//   ・承諾書のサイン＝発注（2026-11-12・スイッチ orderByConsent がオンのとき）: 上の「受注確定にする」の代わりに
//     「承諾書を印刷」「署名済みの承諾書を受け取った（受注確定にする）」を出す。受注後に見積もりを直して
//     承諾書の取り直しが要る案件（cases.orderConsentStale）には「取り直した承諾書を受け取った」を出す
//
// 設計の要:
//   ・見積もりは事業所側（mitsumori.html）でも、スタッフ（このカード）でも作れる。
//     どちらで作っても quotes の形は同じ（createdVia が "web" / "staff" で区別）
//   ・金額はこの画面では計算しない（サーバの staffCreateQuote / reviseQuote が正）。
//     一覧・見積書はすべて quotes.amounts をそのまま表示する
//   ・quotes は caseId で onSnapshot 購読し、version 降順（新しい版が先頭）で並べる
//   ・品番→表示名は products コレクション（doc id = sku）を一度だけ読み込み、name と
//     connectionLabel(product) を併記する。取得できない品番はそのまま sku を出す

import { esc } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import { normalizeEmail } from "/js/normalize.js";
import { yen } from "./money-format.js"; // 円の表示の正本（2026-12-12 CRM改良 2-2b・決定22・23）
import { confirmSummary, openSendConfirm } from "./quote-send-confirm.js"; // 送る前の確認画面（2026-12-13 U8・見積書の画面と共通）
// 期限切れの見積もりは事業所へ送らない（2026-12-17）。判定は quote-expiry.js（サーバーも同じ）、直し方の窓は quote-expired-modal.js
import { isQuoteExpired, validUntilYmd, EXPIRED_LINE, EXPIRED_REVISE_REASON } from "./quote-expiry.js";
import { openExpiredModal, openGroupExpiredModal } from "./quote-expired-modal.js";
// 1件ずつ作った見積もりを「まとめ見積もり」に入れる・外す（2026-12-13 U9a）。判定は quote-group-join-rules.js（サーバーも同じ）
import { judgeQuoteState, judgeCreateState, canLeaveState, groupOf } from "./quote-group-join-rules.js";
import { hasSameCorpCases, loadGroupMates, openJoinModal, openLeaveConfirm, JOIN_BUTTON_LABEL, LEAVE_BUTTON_LABEL } from "./quote-group-join-ui.js";
// 同じ法人の事業所の見積もりをまとめて作る（2026-12-13 U9b）。ステップ形式の画面。サーバーは staffCreateQuoteGroup
import { openCreateModal } from "./quote-group-create-ui.js";
import { CREATE_BUTTON_LABEL, PLAN_MAX, qtyOptions } from "./quote-group-create-model.js"; // 台数の選択肢・プランの最大台数は「まとめて作る」と同じ部品（1か所）
// 案件の事業種別 → プランの既定値（2026-12-04・#539。見積もりページと同じ区分。スタッフが手で変える道は残す）
import { planOfServiceType, PLAN_LABELS, serviceTypeOptionsHtml, needsServiceTypeBeforeQuote, officeInfoMissing } from "/js/service-types.js";
import {
  collection, query, where, onSnapshot, getDocs, doc, getDoc, setDoc, isPracticeMode, isPracticeRef,
} from "/js/fs.js";
import { httpsCallable } from "/js/fn.js";
import { connectionLabel, findProduct } from "/js/product-label.js";
import { todayYmdJst, ACCEPT_CHANNELS, PAY_METHODS, buildGroupChoices, buildAcceptPayload,
  summarizeAcceptResult, acceptMailTo } from "/js/screen-rules.js";
// ご案内メール・見積書PDFの送付の記録（設計書 CRM改善_設計書_20261110 §3 点検8・2026-11-10）
import { quoteMailNotesOf } from "/js/record-gaps.js";
import { orderConsentNoticeOf } from "/js/record-gaps.js"; // 承諾書の取り直し（2026-11-12）
// 見積もり必須・承諾書のサイン＝発注（2026-11-12・設定 appConfig/settings.orderByConsent がオンのときだけ画面が変わる）
import { RECEIVED_VIA_OPTIONS, buildPaperConsentPayload, buildOrderConsentPrintHtml, orderConsentLine,
  PAPER_MAIL_LABEL, PAPER_MAIL_NOTE, orderConfirmFollowupText } from "/js/order-consent.js";
import { CONSENT_DOCUMENT } from "/js/consent-document.js";
// 伴走支援費の PM 値引き（2026-11-13・管理者だけ。判定の正本は pm-discount.js、書き込みはサーバーの setQuoteDiscount）
import { standardFeeOfAmounts, validatePmDiscount, FLOOR, MAX_REASON, PM_DISCOUNT_NAME } from "/js/pm-discount.js";
// カードリーダーは事業所が自分で購入（0台・伴走支援費だけを請求）の見積もり（2026-11-28）。金額はサーバーの calcFromInput が出す
import { ownReaderNoteText } from "/js/support-fee-names.js";
// 署名済みの承諾書のファイル（PDF・画像）を保存・一覧・開く（2026-12-04・承諾書 v1.2 §7 の保管）
import { SIGNED_FILE_ACCEPT, NO_FILE_NOTE, FILE_HELP, PRACTICE_NOTE, MISSING_FILE_TEXT, validateSignedFiles, signedFileLine } from "/js/consent-signed-files-rules.js";
import { loadSignedFiles, uploadSignedFiles, openSignedFile } from "/js/consent-signed-files.js";


let ctx = null;         // { db, caseId, getCase, saveServiceType?: (v) => Promise, toast, userName, functions, orderByConsent?: () => boolean, onSettingsChanged?: () => void, isAdmin?: () => boolean, storage?, userEmail?, userId?, canEdit?: () => boolean }
let orderConsentRec = null; // この案件の発注の承諾書（cases.orderConsentToken が指す consentRequests。無ければ null）
let signedFiles = [];       // 署名済みの承諾書のファイル（consentSignedFiles。新しい順）
let signedFilesError = "";  // 一覧を読めなかったとき
let signedFilesBusy = false; // 追加の処理中
let signedFilesMsg = null;   // 追加の結果 { ok:boolean, text }
let quotes = [];        // この案件の quotes（version 降順）
let products = [];      // products コレクション全件（一度だけ取得。キャッシュ）
let unsub = null;
const sendingIds = new Set(); // 二重押し防止（再送中の quoteId）

// PLAN_LABELS は service-types.js から import（#122 で import を足した際にここの重複宣言を消し忘れ、
// SyntaxError で案件詳細ページ全体が止まっていた。2026-12-05 修正）

const STATUS_META = {
  issued:     { label: "発行済み",     bg: "#E9EEF5", fg: "#2F5878" },
  accepted:   { label: "申し込み済み", bg: "#E8F3EC", fg: "#1F7A4F" },
  superseded: { label: "旧版",         bg: "#F1EEE7", fg: "#7d715b" },
  expired:    { label: "期限切れ",     bg: "#F1EEE7", fg: "#7d715b" },
};

function statusBadge(status) {
  const m = STATUS_META[status] || { label: status || "—", bg: "#F1EEE7", fg: "#7d715b" };
  return `<span class="badge" style="background:${m.bg};color:${m.fg}">${esc(m.label)}</span>`;
}

function ymdJst(ts) {
  try {
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  } catch { return ""; }
}


// 品番1件 → 「CIR415A（Bluetooth／USB Type-C）」等の表示名（products に無ければ sku のまま）
function productDisplayName(sku) {
  const p = findProduct(sku, products);
  if (!p) return esc(sku);
  const label = connectionLabel(p);
  const name = p.name || sku;
  return label ? `${esc(name)}（${esc(label)}）` : esc(name);
}

function itemsLine(items, amounts, basis = "") {
  const own = Number(amounts?.ownReaderIncl) || 0;
  if (own > 0) return `${esc(ownReaderNoteText(own))}・伴走支援費のみ（タダカヨから出すカードリーダーは0台）`
    + (basis ? `<div style="font-size:12px;color:var(--color-ink-muted)">購入額の根拠: ${esc(basis)}</div>` : "");
  if (!Array.isArray(items) || !items.length) return "—";
  const noAcc = amounts?.noAccompany === true; // 伴走支援費なし（カードリーダーのみ・2026-12-10）
  return items.map((it) => {
    const subsidyQty = Number(it?.subsidyQty) || 0;
    const extraQty = Number(it?.extraQty) || 0;
    return `${productDisplayName(it?.sku)}：補助対象 ${subsidyQty}台＋追加 ${extraQty}台`;
  }).join("、") + (noAcc ? "（伴走支援費なし・カードリーダーのみ）" : "");
}

function pdfCell(q) {
  if (q.pdfUrl) {
    return `<a class="btn btn-secondary" href="${esc(q.pdfUrl)}" data-tip="保存済みの見積書 PDF を新しいタブで開きます。" target="_blank" rel="noopener"><i class="ti ti-file-text" aria-hidden="true"></i> PDFを開く</a>`;
  }
  return `<span style="font-size:12px;color:var(--color-ink-muted)">PDF未保存（下の「見積書を表示」からPDFを作れます）</span>`;
}

function quoteDocBtn(q) {
  return `<a class="btn btn-secondary" href="/quote-print.html?quote=${esc(q._id)}" target="_blank" rel="noopener" data-tip="見積書を新しいタブで開きます。印刷・PDF の保存・事業所への送付は、その画面で行います。">
    <i class="ti ti-file-description" aria-hidden="true"></i> 見積書を表示
  </a>`;
}

// メール送付の記録（ご案内メール・見積書PDF）。どの画面にも出ていなかった（2026-11-10 点検8）
function mailNotesLine(q) {
  const notes = quoteMailNotesOf(q);
  if (!notes.length) return "";
  return `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:6px">${notes.map((n) =>
    `<span style="font-size:12px;color:${n.warn ? "var(--color-danger)" : "var(--color-ink-muted)"}"><i class="ti ti-mail${n.warn ? "-x" : "-check"}" aria-hidden="true"></i> ${esc(n.text)}</span>`).join("")}</div>`;
}

function createdMetaLine(q) {
  const via = q.createdVia === "staff" ? "スタッフ作成" : q.createdVia === "web" ? "Web作成" : (q.createdVia || "—");
  const by = q.createdVia === "staff" && q.createdBy ? `（${esc(q.createdBy)}）` : "";
  return `<span style="font-size:12px;color:var(--color-ink-muted)">作成: ${esc(via)}${by}</span>`;
}

// 「内容を変更する」ボタン。出荷が下書きのうちだけ出す（確定後は供給管理の「出荷の修正」で直す）
function reviseBtn(q, isLatest) {
  if (!isLatest) return "";
  if (q.status === "superseded" || q.status === "expired") return "";
  return `<button class="btn btn-secondary" data-revise-id="${esc(q._id)}" data-tip="台数・機種を変える画面を開きます。保存すると新しい版になり、前の版は記録として残ります。">
    <i class="ti ti-edit" aria-hidden="true"></i> 内容を変更する
  </button>`;
}

// 伴走支援費の PM 値引き（2026-11-13）。管理者（myRole.role === "admin"）だけ・最新の生きている版だけに出す
function isAdminNow() { return !!(ctx && typeof ctx.isAdmin === "function" && ctx.isAdmin()); }
function pmDiscountBtn(q, isLatest) {
  if (!isLatest || !isAdminNow()) return "";
  if (q.status !== "issued" && q.status !== "accepted") return "";
  const has = Number(q.amounts?.pmDiscount) > 0;
  return `<button class="btn btn-secondary" data-pm-discount-id="${esc(q._id)}" data-viewer-lock data-tip="接続サポート等経費（伴走支援費）から値引きします（管理者だけ）。保存すると新しい版になり、前の版は記録として残ります。出荷の下書きも作り直します。">
    <i class="ti ti-discount" aria-hidden="true"></i> ${has ? "値引きを直す" : "値引きを入れる"}
  </button>`;
}
function pmDiscountLine(q) {
  const pm = Number(q.amounts?.pmDiscount) || 0;
  if (!pm) return "";
  const r = q.pmDiscount || {};
  const warn = r.belowFloor ? ` <span style="color:#8a5a1f">⚠ 報酬の下限 ${yen(FLOOR)} を下回る値引き</span>` : "";
  return `<div style="font-size:12.5px;margin-bottom:8px;color:#c02828">${esc(PM_DISCOUNT_NAME)} −${yen(pm)}`
    + `<span style="color:var(--color-ink-muted)">（標準 ${yen(r.standardFee)} → ${yen(r.feeAfter)}${r.byName ? `・判断: ${esc(r.byName)}` : ""}${r.reason ? `・理由: ${esc(r.reason)}` : ""}）</span>${warn}</div>`;
}

// 事業所へ送付する操作。PDFが無いと送りようがないので、無いときは「見積書を表示」へ誘導する
// 古い版（最新でない行・status "superseded"）には送付の導線を出さない（2026-12-17 次田さん決定）。見積書を開く・PDFを開くは今までどおり
function resendBtn(q, isLatest = true) {
  if (!isLatest || q.status === "superseded") return "";
  if (!q.pdfPath) {
    return `<a class="btn btn-secondary" href="/quote-print.html?quote=${esc(q._id)}" target="_blank" rel="noopener" data-tip="見積書を新しいタブで開きます。PDF の保存と事業所への送付は、その画面で行います。">
      <i class="ti ti-send" aria-hidden="true"></i> 見積書を表示してPDFを送付
    </a>`;
  }
  const busy = sendingIds.has(q._id);
  const label = q.mailedAt ? "事業所へ再送" : "事業所へ送付";
  return `<button class="btn btn-secondary" data-resend-id="${esc(q._id)}" data-viewer-lock data-tip="保存済みの見積書 PDF を、案件のメール宛てに事務局から送ります。送った記録は対応記録に残り、取り消せません。" ${busy ? "disabled" : ""}>
    <i class="ti ti-send" aria-hidden="true"></i> ${busy ? "送信中..." : label}
  </button>${expiredLineHtml(q)}`;
}

// スイッチ（appConfig/settings.orderByConsent）。練習モードでは練習DBの設定（case-detail.js が読んだ appSettings）
function orderOn() { return !!(ctx && typeof ctx.orderByConsent === "function" && ctx.orderByConsent()); }

// 期限切れ（発行中で有効期限が今以前）の見積もりのボタンの横に出す1行。押すと送らずに直し方の窓を出す（2026-12-17）
function expiredLineHtml(q) {
  return isQuoteExpired(q) ? `<span data-expired-line style="font-size:12px;color:#8a5a1f">${esc(EXPIRED_LINE)}</span>` : "";
}
// 直し方の窓。「内容を変更する」で、その見積もりの改版の窓を開く（理由の欄は EXPIRED_REVISE_REASON を入れる。空文字なら入れない）
// mode … "send"（送付・再送）／"print"（承諾書を印刷。窓の見出しと手順3が印刷向けになる）
function showExpiredModal(q, mode = "send") {
  openExpiredModal({
    mode,
    ymd: validUntilYmd(q),
    onRevise: () => openRevise(q._id, { reason: EXPIRED_REVISE_REASON }),
  });
}

function isExpired(q) {
  const d = q.validUntil?.toDate ? q.validUntil.toDate() : (q.validUntil ? new Date(q.validUntil) : null);
  return !!(d && !Number.isNaN(d.getTime()) && d.getTime() < Date.now());
}

// 「受注確定にする」ボタン。最新版で発行済み（issued）のときだけ出す。
// 文言に「確定」を含むので、閲覧のみ（viewer）の人には role.js の applyViewerMode が自動で無効化する。
function acceptBtn(q, isLatest) {
  if (orderOn()) return consentBtns(q, isLatest);
  if (!isLatest || q.status !== "issued") return "";
  const expiredNote = isExpired(q)
    ? `<span style="font-size:12px;color:#8a5a1f">有効期限を過ぎています。申込を受けた日（受付日）が有効期限内のときだけ確定できます</span>`
    : "";
  return `<button class="btn btn-primary" data-accept-id="${esc(q._id)}" data-tip="電話・メール・FAX などで受けた申込を記録する画面を開きます。そこで確定すると出荷の下書きができ、Chat に知らせが出ます。" type="button">
    <i class="ti ti-circle-check" aria-hidden="true"></i> 受注確定にする（電話・メールで申込を受けた）
  </button>${expiredNote}`;
}

// 承諾書のサイン＝発注（スイッチがオンのとき）。発行中の最新版: 「承諾書を印刷」「署名済みの承諾書を受け取った（受注確定にする）」。
// 受注後に直して取り直しが要る最新版（承諾済み）: 「承諾書を印刷（取り直し）」「取り直した承諾書を受け取った」。
// 文言に「受注確定」「受け取った」を含むので、閲覧のみ（viewer）の人には role.js の applyViewerMode が無効化する（「確定」を含む）。
function consentBtns(q, isLatest) {
  if (!isLatest) return "";
  const kase = ctx.getCase ? ctx.getCase() : {};
  if (q.status === "issued") {
    const expiredNote = isExpired(q)
      ? `<span style="font-size:12px;color:#8a5a1f">有効期限を過ぎています。承諾書を受け取った日が有効期限内のときだけ確定できます</span>`
      : "";
    return `<button class="btn btn-secondary" data-print-consent-id="${esc(q._id)}" type="button" data-tip="この見積もりの見積番号・版・品目・台数・金額を載せた承諾書（発注書を兼ねます）を新しいタブで開きます。まとめ見積もりは全事業所を1枚に載せます。印刷してもデータは変わりません。">
      <i class="ti ti-printer" aria-hidden="true"></i> 承諾書を印刷
    </button>
    <button class="btn btn-primary" data-paper-accept-id="${esc(q._id)}" type="button" data-tip="署名済みの承諾書を受け取ったときに使います。署名者のお名前・受け取った日・受け取り方を入れる画面を開き、そこで確定すると承諾書の記録と受注確定が同時に入ります（出荷の下書きができ、Chat に知らせが出ます）。">
      <i class="ti ti-circle-check" aria-hidden="true"></i> 署名済みの承諾書を受け取った（受注確定にする）
    </button>${expiredNote}`;
  }
  if (q.status === "accepted" && kase && kase.orderConsentStale === true) {
    return `<button class="btn btn-secondary" data-print-consent-id="${esc(q._id)}" data-reconsent="1" type="button" data-tip="直したあとの見積もり（この版）で、承諾書を新しいタブで開きます。印刷してもデータは変わりません。">
      <i class="ti ti-printer" aria-hidden="true"></i> 承諾書を印刷（取り直し）
    </button>
    <button class="btn btn-primary" data-reconsent-id="${esc(q._id)}" type="button" data-tip="取り直した承諾書（この版）の署名者のお名前・受け取った日を記録します。前の承諾書は記録として残り、出荷・受注は変わりません。">
      <i class="ti ti-file-check" aria-hidden="true"></i> 取り直した承諾書を受け取った（記録する）
    </button>`;
  }
  return "";
}

function rowHtml(q, isLatest) {
  const plan = PLAN_LABELS[q.plan] || q.plan || "—";
  const expiredTag = isExpired(q) && q.status !== "superseded"
    ? `<span class="badge" style="background:#FFF3E0;color:#8a5a1f">期限切れ</span>` : "";
  return `
    <div style="padding:14px 0;border-top:1px solid var(--color-border);${isLatest ? "" : "opacity:.75"}">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
        <strong style="font-size:13.5px">v${esc(q.version ?? "—")}</strong>
        <span style="font-size:13px;color:var(--color-ink-muted)">${esc(q.estNo || "")}</span>
        ${statusBadge(q.status)}
        ${expiredTag}
        <span style="font-size:12px;color:var(--color-ink-muted)">発行日 ${esc(ymdJst(q.createdAt)) || "—"}</span>
        <span style="font-size:12px;color:var(--color-ink-muted)">プラン: ${esc(plan)}</span>
      </div>
      <div style="font-size:13px;margin-bottom:8px">${itemsLine(q.items, q.amounts, q.ownReaderBasis || "")}</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:13px;margin-bottom:8px">
        <span>合計（税込） <strong>${yen(q.amounts?.totalIncl)}</strong></span>
        <span>自己負担 <strong>${yen(q.amounts?.selfPay)}</strong></span>
        <span style="color:var(--color-ink-muted)">有効期限 ${esc(ymdJst(q.validUntil)) || "—"}</span>
      </div>
      ${pmDiscountLine(q)}
      ${mailNotesLine(q)}
      <div style="margin-bottom:10px">${createdMetaLine(q)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${quoteDocBtn(q)}
        ${pdfCell(q)}
        ${resendBtn(q, isLatest)}
        ${reviseBtn(q, isLatest)}
        ${pmDiscountBtn(q, isLatest)}
        ${acceptBtn(q, isLatest)}
      </div>
    </div>`;
}

// 「見積もりを作る」ボタン。見積もりが1件も無い案件では主ボタンとして目立たせる
function createQuoteBtn(prominent) {
  return prominent
    ? `<button class="btn btn-primary" id="createQuoteBtn" data-viewer-lock data-tip="台数・機種を選んで、この案件の見積もりを作る画面を開きます。" type="button" style="font-size:13.5px">
        <i class="ti ti-file-plus" aria-hidden="true"></i> 見積もりを作る
      </button>`
    : `<button class="btn btn-secondary" id="createQuoteBtn" data-viewer-lock data-tip="台数・機種を選んで、この案件の見積もりを作る画面を開きます。" type="button">
        <i class="ti ti-file-plus" aria-hidden="true"></i> 見積もりを作る
      </button>`;
}

// 同一法人の複数事業所を「まとめて」見積もった案件では、法人あての合計見積書を開くボタンを出す。
// 所属は案件（quoteGroupId）で判定し、無ければ見積もり側の groupId（Web作成時に焼き込まれる）
function groupDocBtn(latest) {
  const gid = ctx?.getCase?.()?.quoteGroupId || latest?.groupId || "";
  if (!gid) return "";
  const caseParam = ctx?.caseId ? `&case=${encodeURIComponent(ctx.caseId)}` : "";
  return `<a class="btn btn-secondary" href="/quote-group-print.html?group=${encodeURIComponent(gid)}${caseParam}" target="_blank" rel="noopener"
             data-tip="同じ法人の事業所ぶんをまとめた合計見積書を、新しいタブで開きます。">
    <i class="ti ti-building-community" aria-hidden="true"></i> 合計見積書（法人まとめ）
  </a>`;
}

function render() {
  const host = document.getElementById("quoteCard");
  if (!host) return;

  const latest = quotes[0] || null;
  const bodyHtml = quotes.length
    ? quotes.map((q, i) => rowHtml(q, i === 0)).join("")
    : `<p style="font-size:13px;color:var(--color-ink-muted);margin:0 0 12px">見積もりはまだありません。電話などで受けた相談から、ここで最初の見積もりを作れます。</p>`;

  host.innerHTML = `
    <div class="card" style="margin-bottom:var(--space-4)">
      <div class="card-header" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span style="font-weight:600;font-size:14px">見積もり</span>
        ${latest ? statusBadge(latest.status) : ""}
        <span style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <span id="groupJoinSlot" style="display:contents"></span>
          ${quotes.length ? groupDocBtn(latest) : ""}
          ${quotes.length && latest?.status !== "accepted" ? createQuoteBtn(false) : ""}
        </span>
      </div>
      <div class="card-body">
        ${orderConsentHtml()}
        ${practiceToggleHtml()}
        ${!quotes.length ? createQuoteBtn(true) : ""}
        ${bodyHtml}
      </div>
    </div>`;

  wire();
  refreshGroupJoinSlot();
}

// ---- まとめ見積もりに入れる・外す（2026-12-13 U9a）----
// 基準の案件の材料（判定の入力）。見積もりは画面で購読している全版
function joinBaseEntry() {
  const k = ctx.getCase ? ctx.getCase() : {};
  return {
    caseId: ctx.caseId, corpName: k.corpName || "", officeName: k.officeName || "", caseNumber: k.caseNumber || "",
    quoteGroupId: k.quoteGroupId || "", latestQuoteId: k.latestQuoteId || "", quotes,
    officeId: k.officeId || "", serviceType: typeof k.serviceType === "string" ? k.serviceType : "", archived: !!k.archived,
  };
}
let joinSlotSeq = 0;
// 「同じ法人の事業所とまとめる」は、いま入れられる状態の最新の見積もりがあり、同じ法人の他の案件がある（編集できる人）ときだけ。
// 「まとめから外す」は、まとめに入っていて、申し込み済みでないときだけ。同じ法人の検索は非同期なので、描いたあとで差し込む
async function refreshGroupJoinSlot() {
  const mySeq = ++joinSlotSeq;
  const slot = document.getElementById("groupJoinSlot");
  if (!slot || !canEditFiles()) return;
  const base = joinBaseEntry();
  const g = groupOf(base);
  let html = "";
  if (quotes.length && !g.conflict && g.id && canLeaveState(base).ok) {
    // まとめのどこかに申し込み済みの事業所があれば外せない（押せない状態で理由を出す）。読めなければ押せる状態にして、サーバーが最終判断する
    let mates = [];
    try { mates = await loadGroupMates(ctx.db, base); } catch (e) { console.warn("group leave: mates load failed", e.message); }
    const lv = canLeaveState(base, mates);
    if (lv.ok) {
      html += `<button class="btn btn-secondary" id="groupLeaveBtn" data-viewer-lock type="button" data-tip="この事業所をまとめ見積もりから外します。見積もりの版・金額は変わらず、メールも送りません。">
        <i class="ti ti-unlink" aria-hidden="true"></i> ${esc(LEAVE_BUTTON_LABEL)}</button>`;
    } else {
      html += `<button class="btn btn-secondary" id="groupLeaveBtn" data-viewer-lock type="button" disabled aria-describedby="groupLeaveWhy" data-tip="${esc(lv.reason)}">
        <i class="ti ti-unlink" aria-hidden="true"></i> ${esc(LEAVE_BUTTON_LABEL)}</button>
        <span id="groupLeaveWhy" style="font-size:12px;color:#7d715b">${esc(lv.reason)}</span>`;
    }
  }
  const sameCorp = !g.conflict && (await hasSameCorpCases(ctx.db, base)); // 同じ法人の他の案件があるか（読んだ結果は60秒だけ覚えている）
  // 「まとめて見積もる」は、新しい見積もりを作れる案件（申し込み済みの版が無い）なら、見積もりがまだ無くても出す
  if (sameCorp && judgeCreateState(base).ok) {
    html = `<button class="btn btn-secondary" id="groupCreateBtn" data-viewer-lock type="button" data-tip="同じ法人の事業所の見積もりを、1つのまとめ見積もり（合計見積書）として一度に作ります。メールは送りません。">
      <i class="ti ti-building-plus" aria-hidden="true"></i> ${esc(CREATE_BUTTON_LABEL)}</button>` + html;
  }
  if (quotes.length && judgeQuoteState(base, Date.now()).ok && sameCorp) {
    html = `<button class="btn btn-secondary" id="groupJoinBtn" data-viewer-lock type="button" data-tip="同じ法人の別の事業所の見積もりを、作り直さずにまとめ見積もり（合計見積書）に入れます。版・金額は変わらず、メールも送りません。">
      <i class="ti ti-building-community" aria-hidden="true"></i> ${esc(JOIN_BUTTON_LABEL)}</button>` + html;
  }
  if (mySeq !== joinSlotSeq) return; // 読んでいる間に描き直された
  const now = document.getElementById("groupJoinSlot");
  if (!now) return;
  now.innerHTML = html;
  document.getElementById("groupJoinBtn")?.addEventListener("click", () => {
    openJoinModal({ ctx, base: joinBaseEntry() }).catch((e) => ctx.toast(`まとめる画面を開けませんでした: ${(e && e.message) || e}`));
  });
  document.getElementById("groupCreateBtn")?.addEventListener("click", () => {
    openCreateModal({ ctx, base: joinBaseEntry(), planDefault: createPlanDefault }).catch((e) => ctx.toast(`まとめて見積もる画面を開けませんでした: ${(e && e.message) || e}`));
  });
  document.getElementById("groupLeaveBtn")?.addEventListener("click", () => openLeaveConfirm({ ctx, caseId: ctx.caseId }));
}

// 発注の承諾書（署名者・日付・方法・見積番号と版）と、取り直しのお知らせ。スイッチが切れていても、記録があれば出す
function orderConsentHtml() {
  const kase = ctx.getCase ? ctx.getCase() : {};
  const notice = orderConsentNoticeOf(kase);
  const line = orderConsentLine(orderConsentRec);
  if (!line && !notice) return "";
  const url = kase?.orderConsentToken ? `/consent?t=${encodeURIComponent(kase.orderConsentToken)}${isPracticeMode() ? "&p=1" : ""}` : "";
  return `<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px">
    ${line ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13px;background:#E8F3EC;border-radius:8px;padding:8px 10px">
      <span><i class="ti ti-signature" aria-hidden="true"></i> <strong>発注の承諾書</strong> ${esc(line.displayNo)}${line.retake ? "（取り直し）" : ""}</span>
      <span style="color:var(--color-ink-muted)">${esc(line.text)}</span>
      ${url ? `<a class="btn btn-secondary" href="${esc(url)}" target="_blank" rel="noopener" data-tip="発注の承諾書（署名済み）を新しいタブで開きます。印刷もできます。データは変わりません。" style="margin-left:auto"><i class="ti ti-external-link" aria-hidden="true"></i> 承諾書を開く</a>` : ""}
    </div>` : ""}
    ${line ? signedFilesHtml() : ""}
    ${notice ? `<div role="status" style="font-size:12.5px;color:#8a5a1f;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;padding:8px 10px"><i class="ti ti-alert-triangle" aria-hidden="true"></i> ${esc(notice.text)}</div>` : ""}
  </div>`;
}

// ---- 署名済みの承諾書のファイル（2026-12-04）----
// 発注の承諾書の記録の下に、保存したファイルの一覧（ファイル名・追加した人・日時）と「追加」を出す。開けるのは職員だけ（Storage のルール）。
// お客様向けのリンク・メールは出さない。ファイルの URL はどこにも保存しない（開くたびに読み出す）。
const canEditFiles = () => (ctx && typeof ctx.canEdit === "function" ? ctx.canEdit() !== false : true);
function signedFilesHtml() {
  const rows = signedFiles.map((r, i) => {
    const l = signedFileLine(r);
    return `<li style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:4px 0;border-top:1px dashed var(--color-border)">
      <button type="button" class="btn btn-secondary" data-signed-file="${i}" data-viewer-ok data-tip="保存した承諾書のファイルを開きます（職員だけが開けます）。データは変わりません。" style="font-size:12.5px">
        <i class="ti ti-file${l.kind === "PDF" ? "-type-pdf" : l.kind === "画像" ? "-type-jpg" : ""}" aria-hidden="true"></i> ${esc(l.name)} を開く
      </button>
      <span style="font-size:12px;color:var(--color-ink-muted)">${esc(l.kind)}${l.sizeText ? `・${esc(l.sizeText)}` : ""}／追加 ${esc(l.by)}／${esc(l.at)}</span>
      ${l.missing ? `<span role="alert" style="font-size:12px;color:var(--color-primary-dark);font-weight:600"><i class="ti ti-alert-triangle" aria-hidden="true"></i> ${esc(MISSING_FILE_TEXT)}</span>` : ""}
    </li>`;
  }).join("");
  const msg = signedFilesMsg
    ? `<p role="${signedFilesMsg.ok ? "status" : "alert"}" style="font-size:12.5px;margin:4px 0 0;white-space:pre-wrap;color:${signedFilesMsg.ok ? "#1F7A4F" : "var(--color-primary-dark)"}">${esc(signedFilesMsg.text)}</p>` : "";
  const add = canEditFiles()
    ? (isPracticeMode()
      ? `<span style="font-size:12px;color:var(--color-ink-muted)">${esc(PRACTICE_NOTE)}</span>`
      : `<label class="btn btn-secondary" style="font-size:12.5px;cursor:pointer${signedFilesBusy ? ";opacity:.5;pointer-events:none" : ""}" data-tip="署名済みの承諾書（スキャンした PDF や写真）を、この承諾書の記録として保存します。保存したファイルは消したり差し替えたりできません。">
          <i class="ti ti-paperclip" aria-hidden="true"></i> ${signedFilesBusy ? "保存中…" : "ファイルを追加"}
          <input type="file" id="signedFileAdd" accept="${esc(SIGNED_FILE_ACCEPT)}" multiple style="display:none" ${signedFilesBusy ? "disabled" : ""}>
        </label>`)
    : "";
  return `<div style="font-size:13px;border:1px solid var(--color-border);border-radius:8px;padding:8px 10px">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <strong><i class="ti ti-files" aria-hidden="true"></i> 署名済みの承諾書のファイル</strong>
      <span style="font-size:12px;color:var(--color-ink-muted)">${signedFiles.length ? `${signedFiles.length}件` : "まだありません"}</span>
      <span style="margin-left:auto">${add}</span>
    </div>
    ${signedFilesError ? `<p role="alert" style="font-size:12.5px;color:var(--color-primary-dark);margin:4px 0 0">${esc(signedFilesError)}</p>` : ""}
    ${rows ? `<ul style="list-style:none;margin:6px 0 0;padding:0">${rows}</ul>` : ""}
    ${canEditFiles() && !isPracticeMode() ? `<p style="font-size:12px;color:var(--color-ink-muted);margin:4px 0 0">${esc(FILE_HELP)}</p>` : ""}
    ${msg}
  </div>`;
}

async function loadSignedFilesState(tokenOverride) {
  const kase = ctx.getCase ? ctx.getCase() : {};
  const token = tokenOverride || kase?.orderConsentToken || "";
  signedFilesError = "";
  try {
    signedFiles = await loadSignedFiles(ctx.db, { caseId: ctx.caseId, token, storage: ctx.storage });
  } catch (e) {
    signedFiles = [];
    signedFilesError = `保存したファイルの一覧を読めませんでした: ${e.message || e}`;
  }
}

// 保存したあと、承諾書の記録とファイルの一覧を読み直して描き直す
async function refreshSignedFiles(token) {
  await loadOrderConsent(token);
  await loadSignedFilesState(token);
  render();
}

// 見積もりカードの「ファイルを追加」（受注確定のあと）
async function addSignedFilesFromCard(fileList) {
  if (signedFilesBusy) return;
  const kase = ctx.getCase ? ctx.getCase() : {};
  const token = (orderConsentRec && orderConsentRec._id) || kase?.orderConsentToken || "";
  const v = validateSignedFiles(fileList);
  if (v.error) { signedFilesMsg = { ok: false, text: v.error }; render(); return; }
  if (!v.files.length) return;
  signedFilesBusy = true; signedFilesMsg = null; render();
  const res = await uploadSignedFiles({
    db: ctx.db, storage: ctx.storage, caseId: ctx.caseId, token, files: fileList,
    email: ctx.userEmail, userName: ctx.userName, userId: ctx.userId, displayNo: orderConsentRec?.displayNo || "",
  });
  signedFilesBusy = false;
  signedFilesMsg = res.error
    ? { ok: false, text: `${res.saved.length ? `${res.saved.length}件を保存しました。` : ""}${res.error}` }
    : { ok: true, text: `${res.saved.length}件を保存しました（対応記録にも残しました）` };
  if (res.saved.length) ctx.toast(`承諾書のファイルを${res.saved.length}件保存しました`);
  await refreshSignedFiles(token);
}

// 練習モードだけ: 新しい流れ（承諾書のサイン＝発注）を練習DBの設定で入れたり切ったりする。本番の設定は読まない・変えない
function practiceToggleHtml() {
  if (!isPracticeMode()) return "";
  const on = orderOn();
  return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12.5px;background:#FFF4C2;border:1px solid #C99A00;border-radius:8px;padding:6px 10px;margin-bottom:10px">
    <span>練習：承諾書のサイン＝発注の流れは <strong>${on ? "オン" : "オフ"}</strong>（練習用の設定。本番の設定とは別です）</span>
    <button class="btn btn-secondary" id="practiceOrderToggle" type="button" style="margin-left:auto" data-tip="練習用の設定だけを切り替えて、画面を読み込み直します。本番の設定は変わりません。練習DBを初期化すると切れた状態に戻ります。">${on ? "練習の流れを切る" : "練習で新しい流れを試す"}</button>
  </div>`;
}

async function togglePracticeOrder() {
  if (!isPracticeMode()) return;
  const ref = doc(ctx.db, "appConfig", "settings");
  if (!isPracticeRef(ref)) { alert("練習DBではないため、切り替えませんでした。練習用の画面で開き直してください。"); return; } // 本番の設定は変えない
  const on = !orderOn();
  try {
    await setDoc(ref, { orderByConsent: on, orderByConsentFrom: on ? todayYmdJst() : null }, { merge: true });
    ctx.toast(on ? "練習用の設定で、新しい流れ（承諾書のサイン＝発注）を入れました" : "練習用の設定で、新しい流れを切りました");
    setTimeout(() => location.reload(), 500);
  } catch (e) { alert(`切り替えできませんでした。通信を確かめて、もう一度押してください。（${e.message || e}）`); }
}

async function loadOrderConsent(tokenOverride) {
  const kase = ctx.getCase ? ctx.getCase() : {};
  const token = tokenOverride || kase?.orderConsentToken;
  orderConsentRec = null;
  if (!token) return;
  try {
    const snap = await getDoc(doc(ctx.db, "consentRequests", String(token)));
    orderConsentRec = snap.exists() ? { _id: snap.id, ...snap.data() } : null;
  } catch (e) { console.warn("quote card: order consent load failed", e.message); }
}

function wire() {
  const host = document.getElementById("quoteCard");
  if (!host) return;
  host.querySelectorAll("[data-resend-id]").forEach((btn) => {
    btn.addEventListener("click", () => confirmResend(btn.getAttribute("data-resend-id")));
  });
  host.querySelectorAll("[data-revise-id]").forEach((btn) => {
    btn.addEventListener("click", () => openRevise(btn.getAttribute("data-revise-id")));
  });
  host.querySelectorAll("[data-pm-discount-id]").forEach((btn) => {
    btn.addEventListener("click", () => openPmDiscount(btn.getAttribute("data-pm-discount-id")));
  });
  host.querySelectorAll("[data-accept-id]").forEach((btn) => {
    btn.addEventListener("click", () => openAccept(btn.getAttribute("data-accept-id")));
  });
  host.querySelectorAll("[data-print-consent-id]").forEach((btn) => {
    btn.addEventListener("click", () => printConsent(btn.getAttribute("data-print-consent-id"), btn.hasAttribute("data-reconsent")));
  });
  host.querySelectorAll("[data-paper-accept-id]").forEach((btn) => {
    btn.addEventListener("click", () => openAccept(btn.getAttribute("data-paper-accept-id"), { paper: true }));
  });
  host.querySelectorAll("[data-reconsent-id]").forEach((btn) => {
    btn.addEventListener("click", () => openAccept(btn.getAttribute("data-reconsent-id"), { paper: true, reconsent: true }));
  });
  document.getElementById("practiceOrderToggle")?.addEventListener("click", togglePracticeOrder);
  host.querySelectorAll("[data-signed-file]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rec = signedFiles[Number(btn.getAttribute("data-signed-file"))];
      if (!rec) return;
      openSignedFile(ctx.storage, rec).catch((e) => alert(e.message || String(e)));
    });
  });
  document.getElementById("signedFileAdd")?.addEventListener("change", (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = "";
    addSignedFilesFromCard(list);
  });
  const cancel = document.getElementById("reviseCancel");
  if (cancel) cancel.addEventListener("click", closeRevise);
  const submit = document.getElementById("reviseSubmit");
  if (submit) submit.addEventListener("click", submitRevise);
  const createBtn = document.getElementById("createQuoteBtn");
  if (createBtn) createBtn.addEventListener("click", openCreate);
}

// 「事業所へ送付／再送」を押したら、すぐ送らずに確認の画面を出す（2026-12-13 U8）。「この内容で送る」で初めて resend する
function confirmResend(quoteId) {
  if (!quoteId || sendingIds.has(quoteId)) return;
  const q = quotes.find((x) => x._id === quoteId);
  if (!q) return;
  if (q.status === "superseded") return; // 古い版は送らない（ボタンも出さないが、念のため）
  if (isQuoteExpired(q)) { showExpiredModal(q); return; } // 期限切れは確認画面を出さず、直し方の窓（2026-12-17）
  const kase = ctx.getCase ? ctx.getCase() : {};
  const summary = confirmSummary(q, kase, { flow: "resend" });
  openSendConfirm({
    summary,
    // 「詳細を見る」: 本文の全文はサーバーに下見を頼む（dryRun＝送らない・記録を書かない）。宛先は送るときと同じく案件のいまのメール
    loadPreview: async () => {
      const fn = httpsCallable(ctx.functions, "resendQuoteMail");
      const r = await fn(summary.to ? { quoteId, to: summary.to, dryRun: true } : { quoteId, dryRun: true });
      return r.data;
    },
    onSend: () => resend(quoteId),
    // 連絡先を直す: 送らずに閉じて、案件の「連絡先を直す」画面を開く
    onFixContact: () => {
      if (ctx && typeof ctx.openEditContact === "function") ctx.openEditContact();
      else document.getElementById("editContactBtn")?.click();
    },
  });
}

async function resend(quoteId) {
  if (!quoteId || sendingIds.has(quoteId)) return;
  sendingIds.add(quoteId);
  render();
  try {
    const resendQuoteMail = httpsCallable(ctx.functions, "resendQuoteMail");
    // 宛先は案件のいまのメールを渡す（「連絡先を直す」で直したあとに、見積もりに残る旧メールへ送らないため。2026-11-02）
    const to = (ctx.getCase ? ctx.getCase() : {})?.contactEmail || "";
    await resendQuoteMail(to ? { quoteId, to } : { quoteId });
    ctx.toast("見積書を送りました");
  } catch (e) {
    // サーバーが断った（期限切れなど・failed-precondition）ときは、通信の問題ではないので、その理由をそのまま出す
    if (e && /failed-precondition$/.test(String(e.code || "")) && e.message) alert(e.message);
    else alert(`送信できませんでした。通信を確かめて、もう一度押してください。（${e.message || e}）`);
  } finally {
    sendingIds.delete(quoteId);
    render();
  }
}

// 「メールで知らせる」のチェックの下に出す宛先の1行（2026-12-13 U8・別の確認画面は出さない。今の画面が確認の役）。
// 作成は案件のメール、改版・値引きは「変更前の見積もりに残っているメール」へサーバーが送る（reviseQuote・setQuoteDiscount・staffCreateQuote）。ここはその宛先をそのまま見せるだけ
function mailToLineHtml(email) {
  const to = normalizeEmail(email);
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to);
  return `<p class="mail-to-line" data-mail-to style="font-size:12.5px;margin:-6px 0 0;line-height:1.7;color:${ok ? "var(--color-ink-muted)" : "var(--color-primary-dark)"}">${ok ? `宛先: <b>${esc(to)}</b>` : "宛先が未登録です"}</p>`;
}

// ---- 内容の変更（改版）----
let revising = null;

// ---- 「カードリーダーは事業所が自分で購入（0台）」の入力欄（作る・変更するの両方で使う・2026-11-28）----
// 金額はこの画面では計算しない（伴走支援費＝助成区分の上限 − 入れた金額 は、保存時にサーバーの calcFromInput が出す）。
// チェックを入れると台数の欄を0台にして止め、金額の欄を出す
function ownReaderBlockHtml(prefix, own, basis = "") {
  const on = Number(own) > 0;
  return `
          <div style="border:1px solid var(--color-border);border-radius:8px;padding:10px 12px;display:grid;gap:8px">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
              <input type="checkbox" id="${prefix}Own" ${on ? "checked" : ""}> カードリーダーは事業所が自分で購入（0台・伴走支援費だけを請求）
            </label>
            <div id="${prefix}OwnBody" style="display:${on ? "grid" : "none"};gap:6px">
              <label class="form-label" for="${prefix}OwnAmt" style="margin:0">事業所が購入したカードリーダーの金額（税込・円）<span style="color:var(--color-primary-dark)">必須</span></label>
              <input class="form-control" id="${prefix}OwnAmt" inputmode="numeric" placeholder="例: 11800" value="${on ? esc(own) : ""}">
              <label class="form-label" for="${prefix}OwnBasis" style="margin:0">購入額の根拠<span id="${prefix}OwnBasisReq" style="color:var(--color-ink-muted)">（任意）</span></label>
              <input class="form-control" id="${prefix}OwnBasis" maxlength="200" placeholder="例: 自費で購入 11,800円・領収書あり" value="${esc(on ? basis : "")}">
              <p id="${prefix}OwnFloor" role="status" style="display:none;font-size:12.5px;color:#8a5a1f;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;padding:8px 10px;margin:0;line-height:1.7"></p>
              <p style="font-size:12px;color:var(--color-ink-muted);margin:0;line-height:1.7">
                伴走支援費 ＝ 助成区分の上限 − この金額（保存時にサーバーで計算します）。自己負担は0円です。<br>
                申し込むと、出荷は「物の出荷なし」として登録され（倉庫への依頼・在庫の動きはありません）、そのまま請求書を出せます。
              </p>
            </div>
          </div>`;
}
// ---- 「伴走支援費なし（カードリーダーのみ・訪問支援なし）」の入力欄（作る・変更するの両方で使う・2026-12-10）----
// 同じ法人の別の事業所で伴走支援を済ませ、カードリーダーだけを受け取る事業所の見積もり。伴走支援費は0円。
// 金額はこの画面では計算しない（保存時にサーバーの calcFromInput が出す）。補助対象外の追加台数は付けられないので0台に固定する
function noAccompanyBlockHtml(prefix, on) {
  return `
          <div style="border:1px solid var(--color-border);border-radius:8px;padding:10px 12px;display:grid;gap:6px">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
              <input type="checkbox" id="${prefix}NoAcc" ${on ? "checked" : ""}> 伴走支援費なし（カードリーダーのみ・訪問支援なし）
            </label>
            <p style="font-size:12px;color:var(--color-ink-muted);margin:0;line-height:1.7">
              伴走支援（接続サポート）を別の見積もりで済ませている事業所向け。上の補助対象の台数だけで見積もります（伴走支援費は0円）。<br>
              合計は助成金の交付額（1,000円未満切り捨て）にそろえ、端数は「金額調整」で落とします（自己負担は0円）。補助対象外の追加台数は付けられません。
            </p>
          </div>`;
}
function wireNoAccompany(prefix, extraIds) {
  const cb = document.getElementById(`${prefix}NoAcc`);
  const own = document.getElementById(`${prefix}Own`);
  if (!cb) return;
  const apply = () => {
    for (const id of extraIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (cb.checked) el.value = "0";
      el.disabled = cb.checked || (own && own.checked);
    }
  };
  cb.addEventListener("change", () => {
    if (cb.checked && own && own.checked) { own.checked = false; own.dispatchEvent(new Event("change")); }
    apply();
  });
  // 「事業所が購入」を入れたら、こちらは外す（同時には選べない）
  if (own) own.addEventListener("change", () => { if (own.checked && cb.checked) cb.checked = false; });
  apply();
}
function wireOwnReader(prefix, qtyIds) {
  const cb = document.getElementById(`${prefix}Own`);
  const apply = () => {
    const on = cb.checked;
    document.getElementById(`${prefix}OwnBody`).style.display = on ? "grid" : "none";
    for (const id of qtyIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (on && el.tagName === "SELECT" && id !== `${prefix}Conn`) el.value = "0";
      el.disabled = on;
    }
  };
  cb.addEventListener("change", apply);
  apply();
  // 伴走支援費が ¥15,000 を下回るときの注意（管理者だけ・根拠必須）。判定は料金の正本（estimate-pricing.js）と同じ関数。最終判断はサーバー
  const planEl = document.getElementById(`${prefix}Plan`);
  const upd = () => updateOwnReaderFloor(prefix);
  document.getElementById(`${prefix}OwnAmt`).addEventListener("input", upd);
  if (planEl) planEl.addEventListener("change", upd);
  cb.addEventListener("change", upd);
  upd();
}
// 入れた購入額で伴走支援費が下限（¥15,000）を下回るか。下回るなら注意を出し、根拠の欄を「必須」にする。戻り値は判定（無ければ null）
function ownReaderFloorState(prefix) {
  const EP = typeof window !== "undefined" ? window.EstimatePricing : null;
  const cb = document.getElementById(`${prefix}Own`);
  const amt = ownReaderAmountOf(prefix);
  const plan = (document.getElementById(`${prefix}Plan`) || {}).value;
  if (!EP || typeof EP.calcFromInput !== "function" || !cb || !cb.checked || amt == null) return null;
  const ci = EP.calcFromInput(plan, { ownReader: true, ownReaderIncl: amt });
  if (!ci.ok) return null;
  return { fee: ci.calc.accFeeIncl, below: ci.calc.accFeeIncl < EP.OWN_READER_FLOOR, floor: EP.OWN_READER_FLOOR };
}
function updateOwnReaderFloor(prefix) {
  const st = ownReaderFloorState(prefix);
  const box = document.getElementById(`${prefix}OwnFloor`), req = document.getElementById(`${prefix}OwnBasisReq`);
  if (!box || !req) return;
  if (st && st.below) {
    box.style.display = "block";
    box.textContent = `伴走支援費は ${yen(st.fee)} になり、${yen(st.floor)} を下回ります。この見積もりは管理者だけが作成・変更できます（購入額の根拠が必須）。`
      + (isAdminNow() ? "" : "購入額をもう一度確かめるか、管理者に依頼してください。");
    req.textContent = "必須"; req.style.color = "var(--color-primary-dark)";
  } else {
    box.style.display = "none"; box.textContent = "";
    req.textContent = "（任意）"; req.style.color = "var(--color-ink-muted)";
  }
}
// 送る前の確認（画面）。サーバー（staffCreateQuote・reviseQuote の checkOwnReaderPolicy）と同じ条件。問題が無ければ ""
function ownReaderFloorError(prefix) {
  const st = ownReaderFloorState(prefix);
  if (!st || !st.below) return "";
  if (!isAdminNow()) return `伴走支援費が ${yen(st.floor)} を下回る見積もり（伴走支援費 ${yen(st.fee)}）は、管理者だけが作成・変更できます。購入額をもう一度確かめるか、管理者に依頼してください`;
  if (!String(document.getElementById(`${prefix}OwnBasis`).value || "").trim()) return `伴走支援費が ${yen(st.floor)} を下回るため、購入額の根拠（例: 自費で購入 11,800円・領収書あり）を入れてください`;
  return "";
}
// 入力の形だけ確かめる（1円以上の整数）。読めなければ null
function ownReaderAmountOf(prefix) {
  const raw = String(document.getElementById(`${prefix}OwnAmt`).value || "").trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，円¥￥\s]/g, "");
  return /^\d{1,9}$/.test(raw) && Number(raw) >= 1 ? Number(raw) : null;
}


// opts.reason … 理由の欄に最初から入れる文字（期限切れの直し方の窓から来たとき。空なら入れない）
function openRevise(quoteId, opts = {}) {
  const q = quotes.find((x) => x._id === quoteId);
  if (!q) return;
  revising = q;
  // 品番から今の構成を読み戻す（BT / USB と、USBの口の形）
  let bt = 0, btx = 0, usb = 0, usbx = 0, connector = "";
  for (const it of (q.items || [])) {
    if (it.sku === "cir415a-01") { bt = Number(it.subsidyQty) || 0; btx = Number(it.extraQty) || 0; }
    else { usb = Number(it.subsidyQty) || 0; usbx = Number(it.extraQty) || 0; connector = it.connector || (it.sku === "cir315a-04" ? "C" : "A"); }
  }
  const host = document.getElementById("reviseModalHost");
  host.innerHTML = `
    <div class="modal-overlay open" id="reviseModal">
      <div class="modal" style="width:min(520px,95vw)">
        <div class="modal-header">
          <h3 style="font-size:15px;margin:0">見積もりの内容を変更（${esc(q.estNo)} v${esc(q.version)} → v${Number(q.version) + 1}）</h3>
        </div>
        <div class="modal-body" style="display:grid;gap:14px">
          <p style="font-size:12.5px;color:var(--color-ink-muted);line-height:1.8;margin:0">
            支援の調整で台数や機種が変わったときに使います。前の版は記録として残ります。
            出荷の下書きがあれば、同じ内容に作り直します。<b>変更後の金額は事業所へメールでお知らせします。</b>
          </p>
          ${Number(q.amounts?.pmDiscount) > 0 ? `<p role="status" style="font-size:12.5px;color:#8a5a1f;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;padding:8px 10px;margin:0;line-height:1.7">
            この版には伴走支援費の値引き（−${yen(q.amounts.pmDiscount)}）が入っています。台数・区分を変えると<b>値引きは外れます</b>（標準額が変わるため）。必要なら、変更のあとで管理者が入れ直してください。</p>` : ""}
          <div>
            <label class="form-label" for="rvPlan">プラン</label>
            <select class="form-control" id="rvPlan">
              <option value="houmon"${q.plan === "houmon" ? " selected" : ""}>訪問・通所・短期滞在系（最大3台）</option>
              <option value="kyojyu"${q.plan === "kyojyu" ? " selected" : ""}>居住・入所系（最大2台）</option>
              <option value="other"${q.plan === "other" ? " selected" : ""}>その他（最大1台）</option>
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label class="form-label" for="rvBt">CIR415A（Bluetooth）補助対象</label>
              <select class="form-control" id="rvBt">${qtyOptions(3, bt)}</select>
            </div>
            <div>
              <label class="form-label" for="rvBtx">同・追加（自己負担）</label>
              <select class="form-control" id="rvBtx">${qtyOptions(10, btx)}</select>
            </div>
            <div>
              <label class="form-label" for="rvUsb">CIR315A（USB）補助対象</label>
              <select class="form-control" id="rvUsb">${qtyOptions(3, usb)}</select>
            </div>
            <div>
              <label class="form-label" for="rvUsbx">同・追加（自己負担）</label>
              <select class="form-control" id="rvUsbx">${qtyOptions(10, usbx)}</select>
            </div>
          </div>
          ${ownReaderBlockHtml("rv", q.amounts?.ownReaderIncl, q.ownReaderBasis || "")}
          ${noAccompanyBlockHtml("rv", q.amounts?.noAccompany === true)}
          <div>
            <label class="form-label" for="rvConn">USBの口の形</label>
            <select class="form-control" id="rvConn">
              <option value=""${!connector ? " selected" : ""}>未定（Type-A で手配）</option>
              <option value="A"${connector === "A" ? " selected" : ""}>Type-A（四角い口）</option>
              <option value="C"${connector === "C" ? " selected" : ""}>Type-C（小さい楕円）</option>
            </select>
          </div>
          <div>
            <label class="form-label" for="rvReason">変更の理由<span style="color:var(--color-primary-dark)">必須</span></label>
            <input class="form-control" id="rvReason" placeholder="例: 支援日程の相談でUSB Type-Cへ変更（〇月〇日 電話）" value="${esc(opts.reason || "")}">
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
            <input type="checkbox" id="rvMail" checked> 変更後の内容を事業所へメールで知らせる
          </label>
          ${mailToLineHtml(q.contactEmail)}
          <p id="rvError" style="display:none;color:var(--color-primary-dark);font-size:12.5px;margin:0;line-height:1.7"></p>
        </div>
        <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn btn-secondary" id="reviseCancel" data-tip="やめて閉じます。見積もりは変わりません。">やめる</button>
          <button class="btn btn-primary" id="reviseSubmit" data-tip="新しい版の見積もりを作り、前の版は旧版として残します。出荷の下書きがあれば同じ内容に作り直し、チェックを入れていれば事業所へメールで知らせます。">この内容で変更する</button>
        </div>
      </div>
    </div>`;
  wireOwnReader("rv", ["rvBt", "rvBtx", "rvUsb", "rvUsbx", "rvConn"]);
  wireNoAccompany("rv", ["rvBtx", "rvUsbx"]);
  document.getElementById("reviseCancel").addEventListener("click", closeRevise);
  document.getElementById("reviseSubmit").addEventListener("click", submitRevise);
  document.getElementById("reviseModal").addEventListener("click", (e) => {
    if (e.target.id === "reviseModal") closeRevise();
  });
}

function closeRevise() {
  const host = document.getElementById("reviseModalHost");
  if (host) host.innerHTML = "";
  revising = null;
}

async function submitRevise() {
  if (!revising) return;
  const err = document.getElementById("rvError");
  const show = (m) => { err.textContent = m; err.style.display = "block"; };
  const num = (id) => Number(document.getElementById(id).value) || 0;
  const plan = document.getElementById("rvPlan").value;
  const bt = num("rvBt"), usb = num("rvUsb");
  const reason = (document.getElementById("rvReason").value || "").trim();
  if (!reason) { show("変更の理由をご入力ください（あとから経緯を追えるようにするためです）"); return; }
  const own = document.getElementById("rvOwn").checked;
  const noAcc = !own && document.getElementById("rvNoAcc").checked; // 伴走支援費なし（カードリーダーのみ・2026-12-10）
  const ownAmt = own ? ownReaderAmountOf("rv") : null;
  if (own && ownAmt == null) { show("事業所が購入したカードリーダーの金額（税込）を、1円以上の整数で入れてください"); return; }
  if (own && ownReaderFloorError("rv")) { show(ownReaderFloorError("rv")); return; }
  if (!own && bt + usb < 1) { show("補助対象のカードリーダーを1台以上にしてください（事業所が自分で購入した場合は、上のチェックを入れてください）"); return; }
  if (!own && bt + usb > (PLAN_MAX[plan] || 1)) { show(`このプランの補助対象は最大${PLAN_MAX[plan]}台です`); return; }
  const btn = document.getElementById("reviseSubmit");
  btn.disabled = true; btn.textContent = "変更中...";
  try {
    const fn = httpsCallable(ctx.functions, "reviseQuote");
    const r = await fn({
      quoteId: revising._id, plan,
      ...(own ? { btQty: 0, usbQty: 0, btExtra: 0, usbExtra: 0, usbConnector: null, ownReader: true, ownReaderIncl: ownAmt,
        ownReaderBasis: String(document.getElementById("rvOwnBasis").value || "").trim() }
        : noAcc ? { btQty: bt, usbQty: usb, btExtra: 0, usbExtra: 0, usbConnector: document.getElementById("rvConn").value || null, noAccompany: true }
        : { btQty: bt, usbQty: usb, btExtra: num("rvBtx"), usbExtra: num("rvUsbx"), usbConnector: document.getElementById("rvConn").value || null }),
      reason, sendMail: document.getElementById("rvMail").checked,
    });
    const d = r.data || {};
    closeRevise();
    ctx.toast(`見積もりを v${d.version} に変更しました`
      + (d.shipmentUpdated ? "（出荷の下書きも更新）" : "")
      + (d.mailed ? "。事業所へメールを送りました" : ""));
  } catch (e) {
    show(e.message || String(e));
    btn.disabled = false; btn.textContent = "この内容で変更する";
  }
}

// ---- 伴走支援費の PM 値引き（2026-11-13・管理者だけ）----
// 金額の判定は pm-discount.js（サーバーの setQuoteDiscount も同じ判定）。値引き後が報酬の下限を下回るときは、
// 「報酬を下回ることを承知で入れる」のチェックが入るまで送れない（サーバーは止めずに belowFloor を記録する）
let pmEditing = null;
function openPmDiscount(quoteId) {
  const q = quotes.find((x) => x._id === quoteId);
  if (!q || !isAdminNow()) return;
  pmEditing = q;
  const a = q.amounts || {};
  const std = standardFeeOfAmounts(a);
  const cur = Number(a.pmDiscount) || 0;
  const host = document.getElementById("reviseModalHost");
  host.innerHTML = `
    <div class="modal-overlay open" id="pmModal">
      <div class="modal" style="width:min(520px,95vw)">
        <div class="modal-header">
          <h3 style="font-size:15px;margin:0">伴走支援費の値引き（${esc(q.estNo)} v${esc(q.version)} → v${Number(q.version) + 1}）</h3>
        </div>
        <div class="modal-body" style="display:grid;gap:12px">
          <p style="font-size:12.5px;color:var(--color-ink-muted);line-height:1.8;margin:0">
            接続サポート等経費（伴走支援費）の標準額は <b>${yen(std)}</b> です（上限 − 機器代）。標準額は変えずに、値引きを別の行で引きます。
            保存すると新しい版になり、前の版は記録として残ります。出荷の下書きがあれば作り直します。管理者だけが入れられます。
          </p>
          <div>
            <label class="form-label" for="pmAmount">値引きの額（税込・円）</label>
            <input class="form-control" id="pmAmount" inputmode="numeric" value="${cur || ""}" placeholder="例: 5500">
          </div>
          <div id="pmPreview" style="font-size:13px"></div>
          <div>
            <label class="form-label" for="pmReason">理由<span style="color:var(--color-primary-dark)">必須</span></label>
            <textarea class="form-control" id="pmReason" rows="3" maxlength="${MAX_REASON}" placeholder="例: 同一法人で3事業所まとめての導入のため（11/19 PM 判断）"></textarea>
          </div>
          <label id="pmAckWrap" style="display:none;align-items:center;gap:8px;font-size:13px;min-height:44px;color:#8a5a1f">
            <input type="checkbox" id="pmAck"> 報酬の下限（${yen(FLOOR)}）を下回ることを承知で入れる
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
            <input type="checkbox" id="pmMail"> 変更後の金額を事業所へメールで知らせる
          </label>
          ${mailToLineHtml(q.contactEmail)}
          <p id="pmError" role="alert" style="display:none;color:var(--color-primary-dark);font-size:12.5px;margin:0;line-height:1.7;white-space:pre-wrap"></p>
        </div>
        <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
          ${cur ? `<button class="btn btn-secondary" id="pmRemove" data-viewer-lock data-tip="値引きを外した新しい版を作ります（理由が要ります）。" style="margin-right:auto">値引きを外す</button>` : ""}
          <button class="btn btn-secondary" id="pmCancel" data-tip="やめて閉じます。見積もりは変わりません。">やめる</button>
          <button class="btn btn-primary" id="pmSubmit" data-viewer-lock data-tip="値引きを入れた新しい版の見積もりを作ります。前の版は旧版として残ります。">この額で値引きする</button>
        </div>
      </div>
    </div>`;
  const upd = () => pmPreview(std);
  document.getElementById("pmAmount").addEventListener("input", upd);
  document.getElementById("pmReason").addEventListener("input", upd);
  document.getElementById("pmAck").addEventListener("change", upd);
  document.getElementById("pmCancel").addEventListener("click", closePmDiscount);
  document.getElementById("pmSubmit").addEventListener("click", () => submitPmDiscount(false));
  document.getElementById("pmRemove")?.addEventListener("click", () => submitPmDiscount(true));
  document.getElementById("pmModal").addEventListener("click", (e) => { if (e.target.id === "pmModal") closePmDiscount(); });
  upd();
}
function pmPreview(std) {
  const raw = String(document.getElementById("pmAmount").value || "").replace(/[,，円¥￥\s]/g, "")
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const v = validatePmDiscount({ amount: raw === "" ? NaN : Number(raw), reason: document.getElementById("pmReason").value, standardFee: std });
  const amtOk = !v.errors.some((m) => /値引きの額|超えて/.test(m));
  document.getElementById("pmPreview").innerHTML = amtOk
    ? `伴走支援費: 標準 ${yen(v.standardFee)} → <b>${yen(v.feeAfter)}</b>`
      + (v.belowFloor ? `<div style="color:#8a5a1f;margin-top:4px">⚠ 値引き後の伴走支援費が、報酬の下限 ${yen(FLOOR)} を下回ります。</div>` : "")
    : "";
  document.getElementById("pmAckWrap").style.display = amtOk && v.belowFloor ? "flex" : "none";
  const ackNeeded = amtOk && v.belowFloor && !document.getElementById("pmAck").checked;
  document.getElementById("pmSubmit").disabled = !v.ok || ackNeeded;
  return { v, ackNeeded };
}
function closePmDiscount() {
  const host = document.getElementById("reviseModalHost");
  if (host) host.innerHTML = "";
  pmEditing = null;
}
async function submitPmDiscount(remove) {
  const q = pmEditing; if (!q) return;
  const err = document.getElementById("pmError");
  const show = (m) => { err.textContent = m; err.style.display = "block"; };
  const reason = (document.getElementById("pmReason").value || "").trim();
  if (!reason) { show("理由を入れてください（値引きを外すときも要ります）"); return; }
  const std = standardFeeOfAmounts(q.amounts || {});
  let amount = 0;
  if (!remove) {
    const { v, ackNeeded } = pmPreview(std);
    if (!v.ok) { show(v.errors.join("\n")); return; }
    if (ackNeeded) { show(`報酬の下限（${yen(FLOOR)}）を下回ります。承知のうえで入れるときはチェックを入れてください`); return; }
    amount = v.amount;
  } else if (!confirm(`伴走支援費の値引き（−${yen(q.amounts?.pmDiscount)}）を外した新しい版を作ります。よろしいですか？`)) return;
  const btns = ["pmSubmit", "pmRemove", "pmCancel"].map((id) => document.getElementById(id)).filter(Boolean);
  btns.forEach((b) => { b.disabled = true; });
  try {
    const fn = httpsCallable(ctx.functions, "setQuoteDiscount");
    const r = await fn(remove ? { quoteId: q._id, remove: true, reason, sendMail: document.getElementById("pmMail").checked }
      : { quoteId: q._id, amount, reason, sendMail: document.getElementById("pmMail").checked });
    const d = r.data || {};
    closePmDiscount();
    ctx.toast(`見積もりを v${d.version} にしました（${remove ? "値引きを外しました" : `伴走支援費から −${yen(d.pmDiscount)}`}）`
      + (d.shipmentUpdated ? "。出荷の下書きも更新" : "") + (d.mailed ? "。事業所へメールを送りました" : ""));
  } catch (e) {
    show(e.message || String(e));
    btns.forEach((b) => { b.disabled = false; });
    pmPreview(std);
  }
}

// ---- 見積もりを作る（スタッフが電話等で受けた相談から最初の見積もりを作成）----
// フォームは改版モーダルと同じ構成を再利用する（プラン・BT/USB台数・USB接続口・メモ・メール送付）。
// 金額はここでは計算しない（サーバの staffCreateQuote が計算し、結果をトーストで返す）。
function openCreate() {
  const kase = ctx.getCase ? ctx.getCase() : {};
  const contactEmail = normalizeEmail(kase?.contactEmail || kase?.email);
  const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail);
  const svcType = typeof kase?.serviceType === "string" ? kase.serviceType.trim() : "";
  const defPlan = createPlanDefault(svcType);
  const needSvc = needsServiceTypeBeforeQuote(svcType); // 事業種別が空なら、先にここで選んでもらう（2026-12-13 U6）
  const sel = (k) => (k === defPlan.plan ? " selected" : "");
  const host = document.getElementById("reviseModalHost");
  host.innerHTML = `
    <div class="modal-overlay open" id="createModal">
      <div class="modal" style="width:min(520px,95vw)">
        <div class="modal-header">
          <h3 style="font-size:15px;margin:0">見積もりを作る</h3>
        </div>
        <div class="modal-body" style="display:grid;gap:14px">
          <p style="font-size:12.5px;color:var(--color-ink-muted);line-height:1.8;margin:0">
            電話などで受けたご相談から、最初の見積もりを作ります。金額はこの画面では計算せず、確定額は保存時にサーバで計算します。
          </p>
          ${needSvc ? `<div id="cqSvcBox" style="border:1px solid var(--color-primary);border-radius:6px;padding:10px 12px">
            <label class="form-label" for="cqSvcType">事業種別を選んでください（プランの区分が決まります）</label>
            <select class="form-control" id="cqSvcType" required data-viewer-lock>${serviceTypeOptionsHtml("", esc, { emptyLabel: "選んでください" })}</select>
            <p id="cqSvcMsg" style="font-size:12px;margin:6px 0 0;line-height:1.7;color:var(--color-ink-muted)">選ぶと案件の「事業種別」に保存されます。</p>
          </div>` : ""}
          <p id="cqOfficeNote" style="display:none;font-size:12px;margin:0;line-height:1.7;color:var(--color-ink-muted)">
            事業所番号・都道府県が未登録です（金額には関係しません）。
            <a href="https://www.kaigokensaku.mhlw.go.jp/" target="_blank" rel="noopener">介護サービス情報公表システム</a>で確かめられます。
            <a href="/offices.html">事業所の画面</a>
          </p>
          <div>
            <label class="form-label" for="cqPlan">プラン</label>
            <select class="form-control" id="cqPlan">
              <option value="houmon"${sel("houmon")}>訪問・通所・短期滞在系（最大3台）</option>
              <option value="kyojyu"${sel("kyojyu")}>居住・入所系（最大2台）</option>
              <option value="other"${sel("other")}>その他（最大1台）</option>
            </select>
            <p id="cqPlanHint" style="font-size:12px;margin:6px 0 0;line-height:1.7;color:${defPlan.warn ? "var(--color-primary-dark)" : "var(--color-ink-muted)"}">${esc(defPlan.hint)}</p>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label class="form-label" for="cqBt">CIR415A（Bluetooth）補助対象</label>
              <select class="form-control" id="cqBt">${qtyOptions(3, 1)}</select>
            </div>
            <div>
              <label class="form-label" for="cqBtx">同・追加（自己負担）</label>
              <select class="form-control" id="cqBtx">${qtyOptions(10, 0)}</select>
            </div>
            <div>
              <label class="form-label" for="cqUsb">CIR315A（USB）補助対象</label>
              <select class="form-control" id="cqUsb">${qtyOptions(3, 0)}</select>
            </div>
            <div>
              <label class="form-label" for="cqUsbx">同・追加（自己負担）</label>
              <select class="form-control" id="cqUsbx">${qtyOptions(10, 0)}</select>
            </div>
          </div>
          ${ownReaderBlockHtml("cq", 0)}
          ${noAccompanyBlockHtml("cq", false)}
          <div>
            <label class="form-label" for="cqConn">USBの口の形</label>
            <select class="form-control" id="cqConn">
              <option value="" selected>未定（Type-A で手配）</option>
              <option value="A">Type-A（四角い口）</option>
              <option value="C">Type-C（小さい楕円）</option>
            </select>
          </div>
          <div>
            <label class="form-label" for="cqNote">メモ（任意）</label>
            <input class="form-control" id="cqNote" placeholder="例: 〇月〇日 電話でのご相談を受けて作成">
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
            <input type="checkbox" id="cqMail" ${hasEmail ? "checked" : "disabled"}> 見積もりの内容を事業所へメールで知らせる
          </label>
          ${mailToLineHtml(kase?.contactEmail || kase?.email)}
          ${!hasEmail ? `<p style="font-size:12.5px;color:var(--color-primary-dark);margin:0">案件にメールアドレスがありません（送付するには先に案件へ登録してください）</p>` : ""}
          <p id="cqError" style="display:none;color:var(--color-primary-dark);font-size:12.5px;margin:0;line-height:1.7"></p>
        </div>
        <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn btn-secondary" id="createCancel" data-tip="やめて閉じます。見積もりは作りません。">やめる</button>
          <button class="btn btn-primary" id="createSubmit" data-viewer-lock${needSvc ? " disabled" : ""} data-tip="見積もりを作り、対応記録に残します。チェックを入れていれば、内容を事業所へメールで知らせます（PDF はまだ作りません）。">この内容で見積もりを作る</button>
        </div>
      </div>
    </div>`;
  wireOwnReader("cq", ["cqBt", "cqBtx", "cqUsb", "cqUsbx", "cqConn"]);
  wireNoAccompany("cq", ["cqBtx", "cqUsbx"]);
  document.getElementById("createCancel").addEventListener("click", closeCreate);
  document.getElementById("createSubmit").addEventListener("click", submitCreate);
  if (needSvc) wireCreateServiceType();
  showOfficeNote(kase);
  document.getElementById("createModal").addEventListener("click", (e) => {
    if (e.target.id === "createModal") closeCreate();
  });
}

// 事業種別が空のときの選択欄（2026-12-13 U6）。保存は案件詳細の事業種別の欄と同じ関数（ctx.saveServiceType＝対応記録も同じ）。
// 保存に失敗したら作成ボタンは止めたまま。成功したらプランを自動で選び直してボタンを使えるようにする。
function wireCreateServiceType() {
  const sel = document.getElementById("cqSvcType");
  const btn = document.getElementById("createSubmit");
  const msg = document.getElementById("cqSvcMsg");
  sel.addEventListener("change", async () => {
    const v = sel.value;
    btn.disabled = true;
    if (!v) { msg.style.color = "var(--color-ink-muted)"; msg.textContent = "選ぶと案件の「事業種別」に保存されます。"; return; }
    sel.disabled = true;
    // 保存は「案件の更新」→「対応記録」の順（case-detail の saveServiceType）。更新が通って記録だけ失敗したときは、
    // 事業種別は保存済みなので「保存できませんでした」とは言わず、作成ボタンも使えるようにする（記録できなかったことだけ添える）
    let logError = null;
    try {
      if (!ctx.saveServiceType) throw new Error("保存の道がありません");
      try {
        await ctx.saveServiceType(v);
      } catch (e) {
        const saved = ((ctx.getCase ? ctx.getCase() : {}) || {}).serviceType === v;
        if (!saved) throw e;
        logError = e;
      }
      const d = createPlanDefault(v);
      document.getElementById("cqPlan").value = d.plan;
      const hint = document.getElementById("cqPlanHint");
      hint.textContent = d.hint;
      hint.style.color = d.warn ? "var(--color-primary-dark)" : "var(--color-ink-muted)";
      msg.style.color = "var(--color-ink-muted)";
      msg.textContent = `案件の事業種別を「${v}」にしました。` + (logError ? "（対応記録は書けませんでした。あとで案件詳細から確かめてください）" : "");
      btn.disabled = false;
    } catch (e) {
      msg.style.color = "var(--color-primary-dark)";
      msg.textContent = `保存できませんでした。通信を確かめて、もう一度選んでください。（${e.message || e}）`;
      sel.value = "";
    } finally {
      sel.disabled = false;
    }
  });
}

// 事業所番号・都道府県が未登録なら1行の案内を出す（止めない・金額には関係しない・2026-12-13 U6）。事業所が読めないときは出さない
async function showOfficeNote(kase) {
  try {
    if (!kase?.officeId) return;
    const snap = await getDoc(doc(ctx.db, "offices", kase.officeId));
    if (!snap.exists() || !officeInfoMissing(snap.data())) return;
    const el = document.getElementById("cqOfficeNote");
    if (el) el.style.display = "block";
  } catch (_) { /* 読めなければ出さない */ }
}

// 見積もりを作るときのプランの既定値（案件の事業種別から・2026-12-04）。
// 事業種別が入っていて区分が分かれば、その区分を選んでおく。未設定・区分の分からない種別は従来どおり houmon にして、注意を出す。
export function createPlanDefault(serviceType) {
  const p = serviceType ? planOfServiceType(serviceType) : null;
  // 「その他」は区分の目安が other だが、中身が分からない（住宅改修・市町村特別給付・一覧に無いサービス）ので確かめてもらう（独立レビュー 低-2）
  if (serviceType === "その他") return { plan: "other", warn: true, hint: "案件の事業種別が「その他」なので「その他」を選んでいます。助成金の対象か・どの区分かを確かめてください（区分を確かめてください）。" };
  if (p) return { plan: p, warn: false, hint: `案件の事業種別「${serviceType}」から「${PLAN_LABELS[p]}」を選んでいます。違うときだけ変えてください。` };
  if (serviceType) return { plan: "houmon", warn: true, hint: `案件の事業種別「${serviceType}」からはプランが決まりません。助成金の対象か・どの区分かを確かめて選んでください。` };
  return { plan: "houmon", warn: true, hint: "案件の事業種別が未設定です。先に案件の「事業種別」を入れると、プランが自動で選ばれます（区分の取り違えに注意）。" };
}

function closeCreate() {
  const host = document.getElementById("reviseModalHost");
  if (host) host.innerHTML = "";
}

async function submitCreate() {
  const err = document.getElementById("cqError");
  const show = (m) => { err.textContent = m; err.style.display = "block"; };
  const num = (id) => Number(document.getElementById(id).value) || 0;
  const plan = document.getElementById("cqPlan").value;
  const bt = num("cqBt"), usb = num("cqUsb");
  const own = document.getElementById("cqOwn").checked;
  const noAcc = !own && document.getElementById("cqNoAcc").checked; // 伴走支援費なし（カードリーダーのみ・2026-12-10）
  const ownAmt = own ? ownReaderAmountOf("cq") : null;
  if (own && ownAmt == null) { show("事業所が購入したカードリーダーの金額（税込）を、1円以上の整数で入れてください"); return; }
  if (own && ownReaderFloorError("cq")) { show(ownReaderFloorError("cq")); return; }
  if (!own && bt + usb < 1) { show("補助対象のカードリーダーを1台以上にしてください（事業所が自分で購入した場合は、上のチェックを入れてください）"); return; }
  if (!own && bt + usb > (PLAN_MAX[plan] || 1)) { show(`このプランの補助対象は最大${PLAN_MAX[plan]}台です`); return; }
  const btn = document.getElementById("createSubmit");
  btn.disabled = true; btn.textContent = "作成中...";
  try {
    const fn = httpsCallable(ctx.functions, "staffCreateQuote");
    const r = await fn({
      caseId: ctx.caseId, plan,
      ...(own ? { btQty: 0, usbQty: 0, btExtra: 0, usbExtra: 0, usbConnector: null, ownReader: true, ownReaderIncl: ownAmt,
        ownReaderBasis: String(document.getElementById("cqOwnBasis").value || "").trim() }
        : noAcc ? { btQty: bt, usbQty: usb, btExtra: 0, usbExtra: 0, usbConnector: document.getElementById("cqConn").value || null, noAccompany: true }
        : { btQty: bt, usbQty: usb, btExtra: num("cqBtx"), usbExtra: num("cqUsbx"), usbConnector: document.getElementById("cqConn").value || null }),
      note: (document.getElementById("cqNote").value || "").trim(),
      sendMail: document.getElementById("cqMail").checked,
    });
    const d = r.data || {};
    closeCreate();
    ctx.toast(`見積もり ${d.estNo || ""} を作成しました`
      + (d.mailed ? "。事業所へメールを送りました" : ""));
  } catch (e) {
    show(e.message || String(e));
    btn.disabled = false; btn.textContent = "この内容で見積もりを作る";
  }
}

// ---- 受注確定（電話・メール・FAX で受けた申込）----
// サーバの staffAcceptQuote が正（拒否条件は functions/accept-rules.js の checkStaffAccept）。
// 画面では入力の形だけ確かめ、サーバのエラー文はそのまま見せる。
let accepting = null;      // モーダルを開いている見積もり
let acceptBusy = false;    // 二重押し防止

// 同じグループの見積もりは「選んだ見積もりの groupId」で引く（2026-10-21 レビュー指摘）。
// 案件の quoteGroupId は別の版・別のグループを指していることがあるので使わない。groupId が無ければ一覧を出さない
async function loadGroupChoices(q) {
  const gid = q.groupId || "";
  if (!gid) return [];
  try {
    const snap = await getDocs(query(collection(ctx.db, "quotes"), where("groupId", "==", gid)));
    return buildGroupChoices(snap.docs.map((d) => ({ _id: d.id, ...d.data() })), q);
  } catch (e) {
    console.warn("quote card: group quotes load failed", e.message);
    return null;   // 読めなかった（一覧は出さず、その旨を表示）
  }
}

let acceptMode = { paper: false, reconsent: false }; // 承諾書の受け取り（スイッチがオンのとき）か、従来の受注確定か

async function openAccept(quoteId, opts = {}) {
  const q = quotes.find((x) => x._id === quoteId);
  if (!q) return;
  accepting = q;
  acceptBusy = false;
  acceptMode = { paper: !!opts.paper, reconsent: !!opts.reconsent };
  if (acceptMode.paper) { await openPaperAccept(q); return; }
  const kase = ctx.getCase ? ctx.getCase() : {};
  // 確認メールの宛先はサーバと同じ規則（案件の contactEmail → 無ければ見積もりの contactEmail）
  const hasEmail = !!acceptMailTo(kase?.contactEmail, q.contactEmail);
  const today = todayYmdJst();
  const host = document.getElementById("reviseModalHost");
  host.innerHTML = `
    <div class="modal-overlay open" id="acceptModal">
      <div class="modal" style="width:min(560px,95vw)">
        <div class="modal-header">
          <h3 style="font-size:15px;margin:0">受注確定にする（${esc(q.estNo || "")} v${esc(q.version ?? "—")}）</h3>
        </div>
        <div class="modal-body" style="display:grid;gap:14px" id="acBody">
          <p style="font-size:12.5px;color:var(--color-ink-muted);line-height:1.8;margin:0">
            電話・メール・FAX などで、この見積もりへのお申し込みを受けたときに使います。
            Web でのお申し込みと同じく、出荷の下書きを作ります（同意のチェックは記録しません）。
          </p>
          ${isExpired(q) ? `<p style="font-size:12.5px;color:#8a5a1f;margin:0;line-height:1.7">この見積もりは有効期限（${esc(ymdJst(q.validUntil))}）を過ぎています。受付日が有効期限内のときだけ確定できます。</p>` : ""}
          <div>
            <label class="form-label" for="acName">申込者のお名前<span style="color:var(--color-primary-dark)">必須</span></label>
            <input class="form-control" id="acName" placeholder="例: 山田 花子（管理者）" maxlength="100">
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label class="form-label" for="acChannel">受付方法</label>
              <select class="form-control" id="acChannel">
                ${ACCEPT_CHANNELS.map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="form-label" for="acDate">受付日</label>
              <input class="form-control" id="acDate" type="date" value="${today}" max="${today}">
            </div>
            <div>
              <label class="form-label" for="acPay">お支払い</label>
              <select class="form-control" id="acPay">
                ${PAY_METHODS.map((p) => `<option value="${p.value}">${esc(p.label)}</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="form-label" for="acPreferred">ご希望日（任意）</label>
              <input class="form-control" id="acPreferred" type="date">
            </div>
          </div>
          <div>
            <label class="form-label" for="acNote">メモ（任意）</label>
            <input class="form-control" id="acNote" placeholder="例: 10/21 電話で管理者さまから申込。発送先は事業所あて">
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
            <input type="checkbox" id="acMail" ${hasEmail ? "checked" : "disabled"}> お申し込みの確認メールを事業所へ送る
          </label>
          ${!hasEmail ? `<p style="font-size:12.5px;color:var(--color-ink-muted);margin:0">案件・見積もりにメールアドレスがないため、確認メールは送れません。</p>` : ""}
          <div id="acGroup"></div>
          <p id="acError" role="alert" style="display:none;color:var(--color-primary-dark);font-size:12.5px;margin:0;line-height:1.7;white-space:pre-wrap"></p>
        </div>
        <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end" id="acFooter">
          <button class="btn btn-secondary" id="acceptCancel" data-tip="やめて閉じます。受注確定にはしません。" type="button">やめる</button>
          <button class="btn btn-primary" id="acceptSubmit" data-tip="見積もりを申し込み済みにして出荷の下書きを作り、状態が受注前なら受注確定にします。Chat に知らせが出て、チェックを入れていれば確認メールも送ります。" type="button">受注確定にする</button>
        </div>
      </div>
    </div>`;
  document.getElementById("acceptCancel").addEventListener("click", closeAccept);
  document.getElementById("acceptSubmit").addEventListener("click", submitAccept);
  document.getElementById("acceptModal").addEventListener("click", (e) => {
    if (e.target.id === "acceptModal" && !acceptBusy) closeAccept();
  });

  // 同じグループ（法人まとめ）の他の事業所。既定は全部オン
  const gwrap = document.getElementById("acGroup");
  if (q.groupId) {
    gwrap.innerHTML = `<p style="font-size:12px;color:var(--color-ink-muted);margin:0"><i class="ti ti-loader-2 ti-spin" aria-hidden="true"></i> 同じ法人の事業所を確認しています...</p>`;
    const choices = await loadGroupChoices(q);
    if (accepting !== q) return;   // 読み込み中に閉じられた
    if (choices === null) {
      gwrap.innerHTML = `<p style="font-size:12px;color:var(--color-primary-dark);margin:0">同じ法人の事業所を読み込めませんでした。この事業所だけを確定します。</p>`;
    } else if (!choices.length) {
      gwrap.innerHTML = "";
    } else {
      gwrap.innerHTML = `
        <fieldset style="border:1px solid var(--color-border);border-radius:8px;padding:10px 12px;margin:0">
          <legend style="font-size:13px;font-weight:600;padding:0 4px">同じ法人の事業所もまとめて確定する</legend>
          ${choices.map((c) => `
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:40px">
              <input type="checkbox" class="ac-group" value="${esc(c.quoteId)}" ${c.checked ? "checked" : ""}> ${esc(c.label)}
            </label>`).join("")}
          <p style="font-size:12px;color:var(--color-ink-muted);margin:4px 0 0">発行済みで最新の版の見積もりだけを出しています。外した事業所は確定しません。</p>
        </fieldset>`;
    }
  }
}

// ---- 署名済みの承諾書を受け取った（受注確定にする）／取り直した承諾書を受け取った（2026-11-12）----
// サーバーの staffAcceptQuote が承諾書の記録と受注確定を1つの処理で作る（判定は functions/accept-rules.js の checkOrderConsent）。
async function openPaperAccept(q) {
  const kase = ctx.getCase ? ctx.getCase() : {};
  const re = acceptMode.reconsent;
  const hasEmail = !!acceptMailTo(kase?.contactEmail, q.contactEmail);
  const today = todayYmdJst();
  const submitTip = re
    ? "取り直した承諾書を記録し、承諾書の取り直しのお知らせを消します。出荷・受注は変わりません。対応記録に残ります。"
    : "承諾書の記録と受注確定を同時に入れます（見積もりを申し込み済みにし、出荷の下書きを作り、受注前なら状態を受注確定に）。Chat に知らせが出て、チェックを入れていれば確認メールも送ります。どちらか片方だけが入ることはありません。";
  const host = document.getElementById("reviseModalHost");
  host.innerHTML = `
    <div class="modal-overlay open" id="acceptModal">
      <div class="modal" style="width:min(560px,95vw)">
        <div class="modal-header">
          <h3 style="font-size:15px;margin:0">${re ? "取り直した承諾書を受け取った" : "署名済みの承諾書を受け取った（受注確定にする）"}（${esc(q.estNo || "")} v${esc(q.version ?? "—")}）</h3>
        </div>
        <div class="modal-body" style="display:grid;gap:14px" id="acBody">
          <p style="font-size:12.5px;color:var(--color-ink-muted);line-height:1.8;margin:0">
            ${re
              ? "受注のあとで見積もりを直したため、この版で承諾書を取り直したときに使います。前の承諾書は記録として残ります。出荷・受注の内容は変わりません。"
              : "「承諾書を印刷」で渡した承諾書（発注書を兼ねます）に、事業所の方が署名して戻してくださったときに使います。承諾書の記録と受注確定を同時に入れ、出荷の下書きを作ります。"}
            承諾書に書かれた見積番号・版が、この見積もり（${esc(q.estNo || "")} 第${esc(q.version ?? "—")}版）と同じか確かめてください。
          </p>
          ${!re && isExpired(q) ? `<p style="font-size:12.5px;color:#8a5a1f;margin:0;line-height:1.7">この見積もりは有効期限（${esc(ymdJst(q.validUntil))}）を過ぎています。承諾書を受け取った日が有効期限内のときだけ確定できます。</p>` : ""}
          <div>
            <label class="form-label" for="acName">承諾書に署名した方のお名前<span style="color:var(--color-primary-dark)">必須</span></label>
            <input class="form-control" id="acName" placeholder="例: 山田 花子（管理者）" maxlength="100">
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label class="form-label" for="acDate">承諾書を受け取った日<span style="color:var(--color-primary-dark)">必須</span></label>
              <input class="form-control" id="acDate" type="date" value="${today}" max="${today}">
            </div>
            <div>
              <label class="form-label" for="acVia">受け取り方</label>
              <select class="form-control" id="acVia">
                ${RECEIVED_VIA_OPTIONS.map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join("")}
              </select>
            </div>
            ${re ? "" : `<div>
              <label class="form-label" for="acPay">お支払い</label>
              <select class="form-control" id="acPay">
                ${PAY_METHODS.map((p) => `<option value="${p.value}">${esc(p.label)}</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="form-label" for="acPreferred">ご希望日（任意）</label>
              <input class="form-control" id="acPreferred" type="date">
            </div>`}
          </div>
          ${re ? "" : `<div>
            <label class="form-label" for="acNote">メモ（任意）</label>
            <input class="form-control" id="acNote" placeholder="例: 11/12 FAXで受領。発送先は事業所あて">
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px">
            <input type="checkbox" id="acMail" ${hasEmail ? "checked" : "disabled"}> ${esc(PAPER_MAIL_LABEL)}
          </label>
          <p style="font-size:12.5px;color:var(--color-ink-muted);margin:0;line-height:1.7">${esc(PAPER_MAIL_NOTE)}</p>
          ${!hasEmail ? `<p style="font-size:12.5px;color:var(--color-ink-muted);margin:0">案件・見積もりにメールアドレスがないため、確認メールは送れません。</p>` : ""}`}
          <div>
            <label class="form-label" for="acFiles">署名済みの承諾書のファイル（任意・PDF か画像）</label>
            ${isPracticeMode()
              ? `<p style="font-size:12.5px;color:var(--color-ink-muted);margin:0">${esc(PRACTICE_NOTE)}</p>`
              : `<input class="form-control" id="acFiles" type="file" accept="${esc(SIGNED_FILE_ACCEPT)}" multiple>
            <p style="font-size:12px;color:var(--color-ink-muted);margin:4px 0 0;line-height:1.7">${esc(FILE_HELP)}</p>
            <p id="acFilesNote" style="font-size:12px;color:var(--color-ink-muted);margin:2px 0 0;line-height:1.7">${esc(NO_FILE_NOTE)}</p>`}
          </div>
          <div id="acGroup"></div>
          <p id="acError" role="alert" style="display:none;color:var(--color-primary-dark);font-size:12.5px;margin:0;line-height:1.7;white-space:pre-wrap"></p>
        </div>
        <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end" id="acFooter">
          <button class="btn btn-secondary" id="acceptCancel" data-tip="やめて閉じます。何も記録しません。" type="button">やめる</button>
          <button class="btn btn-primary" id="acceptSubmit" type="button" data-tip="${esc(submitTip)}">${re ? "記録する" : "受注確定にする"}</button>
        </div>
      </div>
    </div>`;
  document.getElementById("acceptCancel").addEventListener("click", closeAccept);
  document.getElementById("acceptSubmit").addEventListener("click", submitAccept);
  document.getElementById("acceptModal").addEventListener("click", (e) => {
    if (e.target.id === "acceptModal" && !acceptBusy) closeAccept();
  });
  // 添付の有無で案内を変える（無ければ「あとから追加できます」、あれば選んだ件数）
  document.getElementById("acFiles")?.addEventListener("change", (e) => {
    const note = document.getElementById("acFilesNote");
    if (!note) return;
    const n = (e.target.files || []).length;
    const v = validateSignedFiles(e.target.files);
    note.textContent = v.error ? v.error : n ? `${n}件のファイルを、確定のあとに保存します。` : NO_FILE_NOTE;
    note.style.color = v.error ? "var(--color-primary-dark)" : "var(--color-ink-muted)";
  });
  if (re || !q.groupId) return;
  // まとめ見積もり（発6）: 承諾書1枚で全事業所を受注確定にする。既定は全部オン
  const gwrap = document.getElementById("acGroup");
  gwrap.innerHTML = `<p style="font-size:12px;color:var(--color-ink-muted);margin:0"><i class="ti ti-loader-2 ti-spin" aria-hidden="true"></i> 同じ法人の事業所を確認しています...</p>`;
  const choices = await loadGroupChoices(q);
  if (accepting !== q) return;
  if (choices === null) {
    gwrap.innerHTML = `<p style="font-size:12px;color:var(--color-primary-dark);margin:0">同じ法人の事業所を読み込めませんでした。この事業所だけを確定します。</p>`;
  } else if (!choices.length) {
    gwrap.innerHTML = "";
  } else {
    gwrap.innerHTML = `
      <fieldset style="border:1px solid var(--color-border);border-radius:8px;padding:10px 12px;margin:0">
        <legend style="font-size:13px;font-weight:600;padding:0 4px">承諾書に載っている同じ法人の事業所</legend>
        ${choices.map((c) => `
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;min-height:40px">
            <input type="checkbox" class="ac-group" value="${esc(c.quoteId)}" ${c.checked ? "checked" : ""}> ${esc(c.label)}
          </label>`).join("")}
        <p style="font-size:12px;color:var(--color-ink-muted);margin:4px 0 0">承諾書1枚に載っている事業所をすべて選んでください。選んだ事業所は1回でまとめて受注確定になります（1件でも確認に通らなければ、どれも確定しません）。</p>
      </fieldset>`;
  }
}

// 承諾書を印刷（見積番号・版・品目・台数・金額入り。まとめ見積もりは全事業所を1枚に）。データは変えない
async function printConsent(quoteId, reconsent = false) {
  const q = quotes.find((x) => x._id === quoteId);
  if (!q) return;
  if (!reconsent && isQuoteExpired(q)) { showExpiredModal(q, "print"); return; } // 期限切れの承諾書は印刷しない（取り直しは承諾済みの版なので対象外・2026-12-17）
  const w = window.open("", "_blank"); // ポップアップを止められないよう、押したその場で開く
  if (!w) { alert("新しいタブを開けませんでした。ブラウザでこのサイトのポップアップを許可して、もう一度押してください。"); return; }
  let list = [q];
  if (!reconsent && q.groupId) {
    try {
      const snap = await getDocs(query(collection(ctx.db, "quotes"), where("groupId", "==", q.groupId)));
      const others = buildGroupChoices(snap.docs.map((d) => ({ _id: d.id, ...d.data() })), q).map((c) => c.quoteId);
      const byId = new Map(snap.docs.map((d) => [d.id, { _id: d.id, ...d.data() }]));
      list = [q, ...others.map((id) => byId.get(id)).filter(Boolean)];
      // まとめの他の事業所に期限切れが1つでもあれば、印刷せずにまとめ用の窓（決定2と同じ・2026-12-17）
      const expiredOthers = list.slice(1).filter((x) => isQuoteExpired(x));
      if (expiredOthers.length) {
        w.close();
        openGroupExpiredModal({
          mode: "print",
          offices: expiredOthers.map((x) => ({
            name: x.officeName, ymd: validUntilYmd(x),
            href: x.caseId ? `/case-detail.html?id=${encodeURIComponent(x.caseId)}&reviseQuote=${encodeURIComponent(x._id)}` : "",
          })),
        });
        return;
      }
    } catch (e) { console.warn("quote card: group quotes for consent print failed", e.message); }
  }
  const nameOf = (sku) => { const p = findProduct(sku, products); return (p && p.name) || sku; };
  w.document.open();
  w.document.write(buildOrderConsentPrintHtml({ document: CONSENT_DOCUMENT, quotes: list, printedYmd: todayYmdJst(), nameOf, practice: isPracticeMode() }));
  w.document.close();
}

function closeAccept() {
  if (acceptBusy) return;
  const host = document.getElementById("reviseModalHost");
  if (host) host.innerHTML = "";
  accepting = null;
}

async function submitAccept() {
  if (!accepting || acceptBusy) return;
  const err = document.getElementById("acError");
  const show = (m) => { err.textContent = m; err.style.display = "block"; };
  err.style.display = "none";
  const val = (id) => (document.getElementById(id)?.value || "");
  const built = acceptMode.paper ? buildPaperConsentPayload({
    quoteId: accepting._id,
    reconsent: acceptMode.reconsent,
    signedName: val("acName"),
    receivedDate: val("acDate"),
    receivedVia: val("acVia"),
    payMethod: val("acPay"),
    preferredDate: val("acPreferred"),
    note: val("acNote"),
    sendMail: !!document.getElementById("acMail")?.checked,
    groupQuoteIds: [...document.querySelectorAll("#acGroup .ac-group:checked")].map((x) => x.value),
  }, todayYmdJst()) : buildAcceptPayload({
    quoteId: accepting._id,
    acceptedName: val("acName"),
    channel: val("acChannel"),
    receivedDate: val("acDate"),
    payMethod: val("acPay"),
    preferredDate: val("acPreferred"),
    note: val("acNote"),
    sendMail: !!document.getElementById("acMail")?.checked,
    groupQuoteIds: [...document.querySelectorAll("#acGroup .ac-group:checked")].map((x) => x.value),
  }, todayYmdJst());
  if (built.error) { show(built.error); return; }
  // 署名済みの承諾書のファイル（任意）。形が違えば、確定する前に止める
  const pickedFiles = acceptMode.paper ? Array.from(document.getElementById("acFiles")?.files || []) : [];
  const fileCheck = validateSignedFiles(pickedFiles);
  if (fileCheck.error) { show(fileCheck.error); return; }

  const btn = document.getElementById("acceptSubmit");
  const cancel = document.getElementById("acceptCancel");
  acceptBusy = true;
  btn.disabled = true; btn.textContent = "確定中...";
  if (cancel) cancel.disabled = true;
  try {
    const fn = httpsCallable(ctx.functions, "staffAcceptQuote");
    const r = await fn(built.payload);
    // 承諾書の記録ができたら、選んだファイルをその承諾書に保存する（受注確定は先に済んでいる。失敗しても受注は戻さない）
    let fileRes = null;
    const cToken = r.data && r.data.consentToken;
    if (acceptMode.paper && cToken && fileCheck.files.length) {
      btn.textContent = "ファイルを保存中...";
      fileRes = await uploadSignedFiles({
        db: ctx.db, storage: ctx.storage, caseId: ctx.caseId, token: cToken, files: pickedFiles,
        email: ctx.userEmail, userName: ctx.userName, userId: ctx.userId, displayNo: r.data.displayNo || "",
        onProgress: (i, n) => { btn.textContent = `ファイルを保存中... ${i}/${n}`; },
      });
    }
    if (acceptMode.paper && cToken) refreshSignedFiles(cToken).catch((e) => console.warn("signed files refresh:", e.message));
    if (acceptMode.reconsent) {
      acceptBusy = false;
      showReconsentResult(r.data || {}, fileRes);
      ctx.toast("取り直した承諾書を記録しました");
      return;
    }
    const sum = summarizeAcceptResult(r.data, { sendMail: built.payload.sendMail });
    if (r.data && r.data.displayNo) sum.consentNo = r.data.displayNo;
    acceptBusy = false;
    showAcceptResult(sum, acceptMode.paper ? (fileRes || { saved: [], none: true }) : null);
    if (sum.ok) {
      ctx.toast(`受注確定にしました（出荷番号 ${sum.soNumbers.join("・") || "—"}）`
        + (sum.mail === "sent" ? "。確認メールを送りました" : sum.mail === "failed" ? "。確認メールは送れませんでした" : ""));
    }
  } catch (e) {
    // サーバの拒否理由（期限切れ・受理済みなど）はそのまま見せる
    acceptBusy = false;
    show(e.message || String(e));
    btn.disabled = false; btn.textContent = acceptMode.reconsent ? "記録する" : "受注確定にする";
    if (cancel) cancel.disabled = false;
  }
}

// 署名済みの承諾書のファイルの保存結果（受け取りのダイアログの結果に出す）。fileRes が null なら何も出さない
function signedFilesResultHtml(fileRes) {
  if (!fileRes) return "";
  if (fileRes.none) {
    return `<p style="font-size:13px;margin:0;line-height:1.8;color:var(--color-ink-muted)"><i class="ti ti-paperclip" aria-hidden="true"></i> ${esc(isPracticeMode() ? PRACTICE_NOTE : NO_FILE_NOTE)}</p>`;
  }
  const ok = fileRes.saved.length ? `<p style="font-size:13px;margin:0;line-height:1.8"><i class="ti ti-paperclip" aria-hidden="true"></i> 署名済みの承諾書のファイルを${fileRes.saved.length}件保存しました（対応記録にも残しました）</p>` : "";
  const ng = fileRes.error ? `<div role="alert" style="font-size:13px;line-height:1.8;color:#8a5a1f;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;padding:10px 12px;white-space:pre-wrap"><strong>ファイルの保存でうまくいかなかったことがあります</strong>（受注確定・承諾書の記録はできています）<br>${esc(fileRes.error)}<br>見積もりカードの「署名済みの承諾書のファイル」から、もう一度追加してください。</div>` : "";
  return ok + ng;
}

function showReconsentResult(d, fileRes = null) {
  const body = document.getElementById("acBody");
  const footer = document.getElementById("acFooter");
  if (!body || !footer) return;
  body.innerHTML = `
    <p style="font-size:14px;font-weight:600;margin:0;color:#1F7A4F"><i class="ti ti-circle-check" aria-hidden="true"></i> 取り直した承諾書を記録しました</p>
    <p style="font-size:13px;margin:0;line-height:1.8">承諾書: ${esc(d.displayNo || "")}。承諾書の取り直しのお知らせは消えます（画面を読み込み直すと反映されます）。</p>
    ${signedFilesResultHtml(fileRes || { saved: [], none: true })}`;
  footer.innerHTML = `<button class="btn btn-secondary" id="acceptClose" data-tip="結果の表示を閉じ、画面を読み込み直します。" type="button">閉じる</button>`;
  document.getElementById("acceptClose").addEventListener("click", () => { closeAccept(); location.reload(); });
}

// 結果をモーダルの中に出す（出荷番号と、次にやること）。閉じるボタンだけにする
function showAcceptResult(sum, fileRes = null) {
  const body = document.getElementById("acBody");
  const footer = document.getElementById("acFooter");
  if (!body || !footer) return;
  const soLinks = sum.soNumbers.map((so) =>
    `<a href="/supply.html?tab=shipments&so=${encodeURIComponent(so)}">${esc(so)}</a>`).join("・");
  body.innerHTML = `
    ${sum.ok ? `
      <p style="font-size:14px;font-weight:600;margin:0;color:#1F7A4F"><i class="ti ti-circle-check" aria-hidden="true"></i> 受注確定にしました</p>
      <p style="font-size:13px;margin:0;line-height:1.8">出荷番号: ${soLinks || "—"}</p>
      ${sum.consentNo ? `<p style="font-size:13px;margin:0;line-height:1.8"><i class="ti ti-signature" aria-hidden="true"></i> 承諾書の記録: ${esc(sum.consentNo)}（受注確定と同時に入れました。画面を読み込み直すと、見積もりカードの上に出ます）</p>` : ""}
      ${sum.consentNo ? signedFilesResultHtml(fileRes) : ""}
      ${orderConfirmFollowupText(sum) ? `<div role="alert" style="font-size:13px;line-height:1.8;color:#8a5a1f;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;padding:10px 12px"><strong><i class="ti ti-phone" aria-hidden="true"></i> 受注確認のご連絡がまだです</strong><br>${esc(orderConfirmFollowupText(sum))}</div>` : ""}
      ${sum.noGoods
        ? `<p style="font-size:13px;margin:0;line-height:1.8"><strong>物の出荷はありません（カードリーダーは事業所で購入済み）。</strong>出荷は「出荷なし」として登録しました（倉庫への依頼・在庫の動きはありません）。供給管理の出荷の行の「請求済にする」から請求書を出してください。</p>`
        : `<p style="font-size:13px;margin:0;line-height:1.8"><strong>供給管理で出荷を依頼してください。</strong>（出荷の下書きができています）</p>`}
      ${sum.mail === "sent" ? `<p style="font-size:13px;margin:0;line-height:1.8"><i class="ti ti-mail-check" aria-hidden="true"></i> 事業所へ確認メールを送りました</p>` : ""}
      ${sum.mail === "failed" ? `
        <div id="acMailWarn" role="alert" style="font-size:13px;line-height:1.8;color:#8a5a1f;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;padding:10px 12px">
          <strong><i class="ti ti-alert-triangle" aria-hidden="true"></i> 確認メールは送れていません</strong><br>${esc(sum.mailWarning)}
        </div>` : ""}`
    : `<p style="font-size:14px;font-weight:600;margin:0;color:var(--color-primary-dark)">受注確定にできませんでした</p>`}
    ${sum.errors.length ? `
      <div style="font-size:12.5px;color:var(--color-primary-dark);line-height:1.7">
        ${sum.partial ? "一部の事業所は確定できませんでした:<br>" : ""}
        ${sum.errors.map((m) => `・${esc(m)}`).join("<br>")}
      </div>` : ""}`;
  footer.innerHTML = `<button class="btn btn-secondary" id="acceptClose" data-tip="結果の表示を閉じます。何も変わりません。" type="button">閉じる</button>`;
  document.getElementById("acceptClose").addEventListener("click", closeAccept);
}

async function loadProducts() {
  try {
    const snap = await getDocs(collection(ctx.db, "products"));
    products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.warn("quote card: products load failed", e.message);
    products = [];
  }
}

// ---- 初期化（case-detail.js から呼ぶ）----
export async function initQuoteCard(options) {
  ctx = options;
  const timeline = document.getElementById("tab-timeline");
  if (!timeline) return;
  // 対応記録タブの先頭にカードの器を差し込む
  let host = document.getElementById("quoteCard");
  if (!host) {
    host = document.createElement("div");
    host.id = "quoteCard";
    timeline.insertBefore(host, timeline.firstChild);
  }

  if (!document.getElementById("reviseModalHost")) {
    const mh = document.createElement("div");
    mh.id = "reviseModalHost";
    document.body.appendChild(mh);
  }

  await loadProducts();
  await loadOrderConsent();
  if (orderConsentRec) await loadSignedFilesState(); // 署名済みの承諾書のファイル（2026-12-04）

  if (unsub) { unsub(); unsub = null; }
  const q = query(collection(ctx.db, "quotes"), where("caseId", "==", ctx.caseId));
  // 見積書の画面（quote-print.html）の期限切れの窓から来たとき（?reviseQuote=<見積もりID>）、最初の読み込みで改版の窓を開く（2026-12-17）
  let pendingRevise = new URLSearchParams(location.search).get("reviseQuote") || "";
  unsub = onSnapshot(q, (qs) => {
    quotes = qs.docs
      .map((d) => ({ _id: d.id, ...d.data() }))
      .sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
    render();
    if (pendingRevise) {
      const target = quotes.find((x) => x._id === pendingRevise);
      pendingRevise = "";
      try { // 使ったら URL から消す（再読み込みで窓がまた開かないように）
        const u = new URL(location.href); u.searchParams.delete("reviseQuote");
        history.replaceState(history.state, "", u.pathname + u.search + u.hash);
      } catch (_) { /* 消せなくても動作に影響しない */ }
      if (target && isQuoteExpired(target) && quotes[0] && quotes[0]._id === target._id) openRevise(target._id, { reason: EXPIRED_REVISE_REASON });
    }
  }, (e) => console.warn("quote card: onSnapshot error", e.message));
}
