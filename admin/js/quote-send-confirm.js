// 見積書を事業所へメールで送る前の確認画面（2026-12-13 画面の改良 第3弾 U8）
//
// 見積もりカードの「事業所へ送付／再送」（quote-admin.js）と、見積書の画面の「PDFを保存して事業所へ送付」（quote-print.html）で
// 同じ確認を出す。押したらすぐ送らず、「誰に・何という件名で・何を添えて送るか」と見積の要点を見せ、「この内容で送る」で初めて送る。
//
// 2つに分ける:
//   1. 純粋関数（confirmSummary・mailSubject）… 確認の中身を作る。Node から単体テストできる（scripts/test-quote-send-confirm.mjs）
//   2. 画面の部品（openSendConfirm）… 確認の画面を出す。ブラウザだけで動く（DOM を使う）
//
// 送る処理そのもの（メール・対応記録・二重送信の防止）はサーバー（resendQuoteMail・saveQuotePdf）が今のまま行う。ここは確認を1回挟むだけ。
// 「詳細を見る」は、サーバーの resendQuoteMail に dryRun を付けて本文の全文を取り寄せる（送らない・記録を書かない・回数に数えない）。
import { esc } from "./html-escape.js";
import { normalizeEmail } from "./normalize.js"; // 宛先の整え方はサーバー（functions/normalize.js）と同じ
import { yen } from "./money-format.js";
import { PLAN_LABELS } from "./service-types.js";

const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NO_EMAIL_REASON = "連絡先のメールが未登録のため送れません。『連絡先を直す』から入れてください。";
export const BAD_EMAIL_REASON = "連絡先のメールの形が正しくないため送れません。『連絡先を直す』から直してください。";
// 「PDFを保存して送付」（pdf フロー）は見積もり自身の宛先に送る。案件のメールを直しただけでは、送付済みでない見積もりは
// 直す操作のあとに開き直すまで反映されないので、その案内にする（2026-12-13）
export const PDF_NO_EMAIL_REASON = "見積もりに宛先のメールがありません。案件詳細の『連絡先を直す』で入れてから、この画面を開き直してください。";
export const PDF_BAD_EMAIL_REASON = "見積もりの宛先のメールの形が正しくありません。案件詳細の『連絡先を直す』で直してから、この画面を開き直してください。";
// 「詳細を見る」で取り寄せに失敗したとき（2文）
export const DETAIL_ERROR_TEXT = "本文を取り出せませんでした。通信を確かめて、もう一度「詳細を見る」を押してください。";

// functions/quote-mail-guard.js の oneLine と同じ（件名の見積番号を1行・40文字に整える）。写しなので、同じ答えになることをテストで確かめる
function oneLine(s, max) {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
  return Array.from(t).slice(0, max).join("");
}

/** 送る件名。functions/index.js の quoteMailText と同じ（再送は頭に【再送】）。同じ文字になることを scripts/test-quote-send-confirm.mjs が確かめる */
export function mailSubject(estNo, resend) {
  return `${resend ? "【再送】" : ""}【NPO法人タダカヨ】お見積書（${oneLine(estNo, 40)}）をお送りします`;
}

/**
 * 確認の画面に出す中身。
 *   quote … 見積もり（estNo・version・amounts.totalIncl・planLabel/plan・contactEmail・mailedAt）
 *   kase  … 案件（contactEmail）。再送のときの宛先は、案件のいまのメール（「連絡先を直す」で直したあとに、見積もりに残る旧メールへ送らないため）
 *   opts.flow   … "resend"（既定。保存済みPDFの送付・再送）／"pdf"（PDFを保存して初回に送る。サーバーは見積もりの contactEmail に送る）
 *   opts.resend … 再送か。省くと resend フローは「送付済み（mailedAt）か」、pdf フローは false
 * 戻り値 { to, subject, attachmentName, estNo, version, total, planLabel, canSend, reason }
 */
export function confirmSummary(quote, kase, opts = {}) {
  const q = quote || {};
  const flow = opts.flow === "pdf" ? "pdf" : "resend";
  const resend = typeof opts.resend === "boolean" ? opts.resend : (flow === "resend" && !!q.mailedAt);
  const raw = flow === "pdf" ? q.contactEmail : ((kase && kase.contactEmail) || q.contactEmail);
  const to = normalizeEmail(raw); // サーバーの宛先と同じ整え方（全角→半角・空白除去。大文字小文字はそのまま）
  let canSend = true, reason = "";
  if (!to) { canSend = false; reason = flow === "pdf" ? PDF_NO_EMAIL_REASON : NO_EMAIL_REASON; }
  else if (!MAIL_RE.test(to)) { canSend = false; reason = flow === "pdf" ? PDF_BAD_EMAIL_REASON : BAD_EMAIL_REASON; }
  return {
    to,
    subject: mailSubject(q.estNo, resend),
    attachmentName: `${q.estNo}.pdf`,
    estNo: q.estNo || "",
    version: q.version,
    total: yen(q.amounts?.totalIncl),
    planLabel: q.planLabel || PLAN_LABELS[q.plan] || "",
    resend,
    canSend,
    reason,
  };
}

// ---- ここから下は画面の部品（DOM が要る）----
const STYLE = `
.qsc-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1000;display:flex;align-items:center;justify-content:center;padding:12px}
.qsc-modal{background:#fff;color:#2C2416;border-radius:12px;width:min(560px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,.25);font-size:13.5px;line-height:1.7}
.qsc-head{padding:14px 18px;border-bottom:1px solid #E8E4DC}
.qsc-head h3{margin:0;font-size:15px}
.qsc-body{padding:14px 18px;overflow:auto;display:grid;gap:10px}
.qsc-dl{display:grid;grid-template-columns:5.5em 1fr;gap:4px 10px;margin:0}
.qsc-dl dt{color:#6a5e48}
.qsc-dl dd{margin:0;word-break:break-all}
.qsc-reason{color:#c02828;margin:0}
.qsc-foot{padding:12px 18px;border-top:1px solid #E8E4DC;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;align-items:center}
.qsc-btn{border:1px solid #E8E4DC;background:#fff;color:#2C2416;border-radius:8px;padding:10px 18px;font-size:14px;cursor:pointer;min-height:44px}
.qsc-btn.primary{background:#c02828;border-color:#c02828;color:#fff}
.qsc-btn:disabled{opacity:.5;cursor:not-allowed}
.qsc-link{background:none;border:none;color:#c02828;text-decoration:underline;cursor:pointer;font-size:13px;padding:6px 2px;min-height:44px;margin-right:auto}
.qsc-detail-btn{background:none;border:none;color:#2C2416;text-decoration:underline;cursor:pointer;font-size:13px;padding:4px 0;justify-self:start;min-height:36px}
.qsc-pre{margin:0;padding:10px 12px;background:#FAFAF8;border:1px solid #E8E4DC;border-radius:8px;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-all;font-size:12.5px;line-height:1.7;font-family:inherit}
.qsc-detail-btn:disabled{opacity:.5;cursor:not-allowed}
.qsc-note{margin:0;font-size:12.5px;color:#6a5e48}
`;

export function ensureStyle() {
  if (typeof document === "undefined" || document.getElementById("qscStyle")) return;
  const el = document.createElement("style");
  el.id = "qscStyle";
  el.textContent = STYLE;
  document.head.appendChild(el);
}

/** 確認の画面の HTML（テストから読める形に分けてある）
 *  summary に次を足すと、その行だけ差し替える（まとめて事業所へ送付 U9c: 宛先の選択・件名と添付が複数）。どれも**エスケープ済みの HTML**を渡す:
 *    title … 見出し ／ toHtml … 宛先の行 ／ subjectHtml … 件名の行 ／ attachHtml … 添付の行 ／ estHtml … 見積の行 ／ noteHtml … 注意書き */
export function confirmHtml(s, { hasFix = false } = {}) {
  const row = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
  return `
    <div class="qsc-overlay" id="qscOverlay">
      <div class="qsc-modal" role="dialog" aria-modal="true" aria-labelledby="qscTitle">
        <div class="qsc-head"><h3 id="qscTitle">${s.title ? esc(s.title) : (s.resend ? "見積書を再送します" : "見積書を送ります")}</h3></div>
        <div class="qsc-body">
          <p class="qsc-note">${s.noteHtml || "送る前に、宛先と内容をご確認ください。送った記録は対応記録に残り、取り消せません。"}</p>
          <dl class="qsc-dl" id="qscSummary">
            ${row("宛先", s.toHtml != null ? s.toHtml : (s.to ? `<b id="qscTo">${esc(s.to)}</b>` : `<b id="qscTo" style="color:#c02828">未登録</b>`))}
            ${row("件名", s.subjectHtml != null ? s.subjectHtml : `<span id="qscSubject">${esc(s.subject)}</span>`)}
            ${row("添付", s.attachHtml != null ? s.attachHtml : `<span id="qscAttach">${esc(s.attachmentName)}</span>`)}
            ${row("見積", s.estHtml != null ? s.estHtml : `${esc(s.estNo)}（第${esc(s.version)}版）／合計 ${esc(s.total)}（税込）／${esc(s.planLabel || "プラン未設定")}`)}
          </dl>
          ${s.canSend ? "" : `<p class="qsc-reason" id="qscReason" role="alert">${esc(s.reason)}</p>`}
          <button type="button" class="qsc-detail-btn" id="qscDetailBtn" aria-expanded="false" aria-controls="qscDetail" ${s.canSend ? "" : "disabled"}>詳細を見る</button>
          <div id="qscDetail" hidden></div>
        </div>
        <div class="qsc-foot">
          ${hasFix ? `<button type="button" class="qsc-link" id="qscFix">連絡先を直す</button>` : ""}
          <button type="button" class="qsc-btn" id="qscCancel">やめる</button>
          <button type="button" class="qsc-btn primary" id="qscSend" ${s.canSend ? "" : "disabled"}>この内容で送る</button>
        </div>
      </div>
    </div>`;
}

/**
 * 確認の画面を出す。
 *   summary     … confirmSummary の結果
 *   loadPreview … 「詳細を見る」で呼ぶ（1回だけ。サーバーの resendQuoteMail dryRun）。{ subject, text, to, cc, attachmentName } を返す Promise
 *                 宛先をラジオで選ぶ確認（name="qscTo"）では、選んだ宛先 { to } を渡して呼ぶ。選び直したら取り寄せ直す
 *   onSend      … 「この内容で送る」。閉じてから呼ぶ（送る処理は呼び出し側の今のまま）。宛先をラジオで選ぶ確認では { to } を渡す
 *   onFixContact … 「連絡先を直す」。閉じてから呼ぶ。無ければ fixHref のリンクにする
 *   fixHref     … onFixContact が無いときの移動先
 *   onCancel    … やめた・Esc・外側を押したとき
 * 戻り値 { close }。フォーカスは「この内容で送る」（押せないときは「やめる」）。Esc で閉じる。閉じたら元のフォーカスへ戻す
 */
export function openSendConfirm({ summary, loadPreview, onSend, onFixContact, fixHref, onCancel } = {}) {
  ensureStyle();
  const prev = document.activeElement;
  const host = document.createElement("div");
  host.id = "sendConfirmHost";
  const hasFix = !!(onFixContact || fixHref);
  host.innerHTML = confirmHtml(summary, { hasFix });
  document.body.appendChild(host);
  const $ = (id) => host.querySelector("#" + id);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey, true);
    host.remove();
    if (prev && typeof prev.focus === "function" && document.contains(prev)) prev.focus();
  };
  const cancel = () => { close(); if (onCancel) onCancel(); };
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key === "Tab") { // 画面の外へフォーカスが出ないように、中で回す
      const items = [...host.querySelectorAll("button:not([disabled])")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener("keydown", onKey, true);

  $("qscCancel").addEventListener("click", cancel);
  $("qscOverlay").addEventListener("click", (e) => { if (e.target.id === "qscOverlay") cancel(); });
  // 宛先をラジオで選ぶ確認（まとめて事業所へ送付）では、選んだアドレス。無い確認（今までの確認）では ""
  const chosenTo = () => { const r = host.querySelector('input[name="qscTo"]:checked'); return r ? r.value : ""; };
  $("qscSend").addEventListener("click", () => { if (!summary.canSend) return; const ctx = { to: chosenTo() }; close(); if (onSend) onSend(ctx); });
  const fix = $("qscFix");
  if (fix) fix.addEventListener("click", () => {
    close();
    if (onFixContact) onFixContact();
    else if (fixHref) location.href = fixHref;
  });

  // 詳細を見る: 開くとき1回だけサーバーに下見を頼む（閉じて開き直しても取り寄せ直さない。失敗したときだけ、押し直しで取り寄せ直す）
  const detailBtn = $("qscDetailBtn"), detail = $("qscDetail");
  let loaded = false, loading = false, open = false;
  async function loadDetail() {
    if (loaded || loading) return;
    if (typeof loadPreview !== "function") return;
    loading = true;
    detail.innerHTML = `<p class="qsc-note" role="status">本文を読み込み中...</p>`;
    try {
      const p = await loadPreview({ to: chosenTo() });
      detail.innerHTML = `<dl class="qsc-dl"><dt>cc</dt><dd>${esc(p.cc || "")}</dd></dl>`
        + `<pre class="qsc-pre" id="qscBody" tabindex="0" aria-label="メール本文">${esc(p.text)}</pre>`;
      loaded = true;
    } catch (_) {
      detail.innerHTML = `<p class="qsc-reason" id="qscDetailError" role="alert">${esc(DETAIL_ERROR_TEXT)}</p>`;
      // 押し直しで取り寄せ直せるよう、ボタンは「詳細を見る」に戻す（エラーの文は出したまま）
      open = false;
      detailBtn.setAttribute("aria-expanded", "false");
      detailBtn.textContent = "詳細を見る";
    } finally { loading = false; }
  }
  detailBtn.addEventListener("click", async () => {
    if (!summary.canSend) return; // 送れない（宛先なし・不正）ときは下見も頼まない
    open = !open;
    detail.hidden = !open;
    detailBtn.setAttribute("aria-expanded", String(open));
    detailBtn.textContent = open ? "詳細を閉じる" : "詳細を見る";
    if (open) await loadDetail();
  });
  // 宛先を選び直したら、取り寄せ済みの本文は古いので捨てる（開いていれば取り寄せ直す）
  host.addEventListener("change", (e) => {
    if (!e.target || e.target.name !== "qscTo") return;
    loaded = false;
    if (open && !loading) loadDetail();
  });

  ($("qscSend").disabled ? $("qscCancel") : $("qscSend")).focus();
  return { close };
}
