// 期限切れの見積もりを送ろうとしたときに出す「直し方」の窓（2026-12-17）
//
// 見積もりカードの「事業所へ送付／再送」・見積書の画面の「PDFを保存して事業所へ送付」・「承諾書を印刷」、
// 合計見積書の「まとめて事業所へ送付」で、期限切れのものを送らずにこの窓を出す。見た目と作法は送付前の確認画面（quote-send-confirm.js）と同じ。
//   1. 純粋関数（expiredModalHtml・groupExpiredModalHtml）… 窓の HTML。Node から単体テストできる（scripts/test-quote-expiry.mjs）
//   2. 画面の部品（openExpiredModal・openGroupExpiredModal）… 窓を出す（DOM が要る）。native の alert / confirm は使わない
import { esc } from "./html-escape.js";
import { ensureStyle } from "./quote-send-confirm.js";
import { SUPERSEDED_MESSAGE } from "./quote-expiry.js";

export const EXPIRED_STEPS = [
  "「内容を変更する」を押す",
  "台数・金額は変えずに、理由（例: 有効期限切れのため改版）を書いて保存する",
  "新しい版（有効期限は今日から30日）が事業所へ届きます。承諾し直していただいてください",
];
export const EXPIRED_INTRO = "有効期限を過ぎた見積書をお送りすると、承諾書をいただいても受注確定にできません。次の手順で新しい版を作って、お送りください。";
export const GROUP_EXPIRED_INTRO = "有効期限を過ぎた見積書が入っているため、まとめては送れません（期限切れの事業所だけ外して送ることもしません）。";
export const GROUP_EXPIRED_HOWTO = "期限切れの事業所それぞれの案件で「内容を変更する」から新しい版を作り（台数・金額は変えずに理由を書いて保存）、そのあと、この画面からまとめて送り直してください。"
  + "新しい版を作るとき「変更後の内容を事業所へメールで知らせる」のチェックを外すと、事業所へは1通ずつ届かず、ここからまとめて送れます。";

// 窓の文は2通り: mode "send"（送付・再送から開いた・既定）と "print"（承諾書を印刷から開いた）
export const EXPIRED_STEPS_PRINT = [
  EXPIRED_STEPS[0],
  EXPIRED_STEPS[1],
  "新しい版（有効期限は今日から30日）ができます。新しい版の承諾書を印刷して、承諾し直していただいてください",
];
export const GROUP_EXPIRED_INTRO_PRINT = "有効期限を過ぎた見積書が入っているため、まとめの承諾書は印刷できません（期限切れの事業所だけ外して印刷することもしません）。";
export const GROUP_EXPIRED_HOWTO_PRINT = "期限切れの事業所それぞれの案件で「内容を変更する」から新しい版を作り（台数・金額は変えずに理由を書いて保存）、そのあと、もう一度「承諾書を印刷」を押してください。";

export function expiredTitle(ymd, mode = "send") {
  return mode === "print"
    ? `この見積もりは有効期限（${ymd}）を過ぎているため、承諾書を印刷できません`
    : `この見積もりは有効期限（${ymd}）を過ぎているため、送れません`;
}
export function groupExpiredTitle(count, mode = "send") {
  return mode === "print"
    ? `有効期限を過ぎた事業所が${count}件あるため、まとめの承諾書は印刷できません`
    : `有効期限を過ぎた事業所が${count}件あるため、まとめては送れません`;
}

/** 1件の窓の HTML。reviseLabel は直し方へ進むボタンの文字（既定「内容を変更する」）。reviseHref があればボタンでなくリンクにする */
export function expiredModalHtml({ ymd, reviseLabel = "内容を変更する", reviseHref = "", mode = "send" } = {}) {
  const steps = mode === "print" ? EXPIRED_STEPS_PRINT : EXPIRED_STEPS;
  const act = reviseHref
    ? `<a class="qsc-btn primary" id="qxRevise" href="${esc(reviseHref)}" style="text-decoration:none;display:inline-flex;align-items:center">${esc(reviseLabel)}</a>`
    : `<button type="button" class="qsc-btn primary" id="qxRevise">${esc(reviseLabel)}</button>`;
  return `
    <div class="qsc-overlay" id="qxOverlay">
      <div class="qsc-modal" role="dialog" aria-modal="true" aria-labelledby="qxTitle">
        <div class="qsc-head"><h3 id="qxTitle">${esc(expiredTitle(ymd, mode))}</h3></div>
        <div class="qsc-body" id="qxBody">
          <p class="qsc-note">${esc(EXPIRED_INTRO)}</p>
          <ol style="margin:0;padding-left:1.4em">${steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
        </div>
        <div class="qsc-foot">
          <button type="button" class="qsc-btn" id="qxClose">閉じる</button>
          ${act}
        </div>
      </div>
    </div>`;
}

/** 古い版を送ろうとしたときの窓の HTML。openHref があれば「案件の見積もりを開く」のリンクを出す */
export function supersededModalHtml({ openHref = "" } = {}) {
  const act = openHref
    ? `<a class="qsc-btn primary" id="qxRevise" href="${esc(openHref)}" style="text-decoration:none;display:inline-flex;align-items:center">案件の見積もりを開く</a>`
    : "";
  return `
    <div class="qsc-overlay" id="qxOverlay">
      <div class="qsc-modal" role="dialog" aria-modal="true" aria-labelledby="qxTitle">
        <div class="qsc-head"><h3 id="qxTitle">新しい版があるため、この版は送れません</h3></div>
        <div class="qsc-body" id="qxBody">
          <p class="qsc-note">${esc(SUPERSEDED_MESSAGE)}</p>
        </div>
        <div class="qsc-foot">
          <button type="button" class="qsc-btn" id="qxClose">閉じる</button>
          ${act}
        </div>
      </div>
    </div>`;
}

/** まとめて送るときの窓の HTML。offices = [{ name, ymd, href }]（href は各事業所の案件へのリンク。無ければ名前だけ） */
export function groupExpiredModalHtml({ offices = [], mode = "send" } = {}) {
  const print = mode === "print";
  const li = (o) => `<li>${o.href ? `<a href="${esc(o.href)}" target="_blank" rel="noopener">${esc(o.name || "（事業所名未登録）")}</a>` : esc(o.name || "（事業所名未登録）")}`
    + `${o.ymd ? `（有効期限 ${esc(o.ymd)}）` : ""}</li>`;
  return `
    <div class="qsc-overlay" id="qxOverlay">
      <div class="qsc-modal" role="dialog" aria-modal="true" aria-labelledby="qxTitle">
        <div class="qsc-head"><h3 id="qxTitle">${esc(groupExpiredTitle(offices.length, mode))}</h3></div>
        <div class="qsc-body" id="qxBody">
          <p class="qsc-note">${esc(print ? GROUP_EXPIRED_INTRO_PRINT : GROUP_EXPIRED_INTRO)}</p>
          <ul id="qxOffices" style="margin:0;padding-left:1.4em">${offices.map(li).join("")}</ul>
          <p class="qsc-note">${esc(print ? GROUP_EXPIRED_HOWTO_PRINT : GROUP_EXPIRED_HOWTO)}</p>
        </div>
        <div class="qsc-foot">
          <button type="button" class="qsc-btn primary" id="qxClose">閉じる</button>
        </div>
      </div>
    </div>`;
}

// ---- ここから下は画面の部品（DOM が要る）----
function mount(html, { onRevise, onClose } = {}) {
  if (document.getElementById("expiredModalHost")) return { close() {} }; // すでに開いていれば二重に開かない
  ensureStyle();
  const prev = document.activeElement;
  const host = document.createElement("div");
  host.id = "expiredModalHost";
  host.innerHTML = html;
  document.body.appendChild(host);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey, true);
    host.remove();
    if (prev && typeof prev.focus === "function" && document.contains(prev)) prev.focus();
  };
  const cancel = () => { close(); if (onClose) onClose(); };
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key === "Tab") {
      const items = [...host.querySelectorAll("button:not([disabled]),a[href]")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener("keydown", onKey, true);
  host.querySelector("#qxClose").addEventListener("click", cancel);
  host.querySelector("#qxOverlay").addEventListener("click", (e) => { if (e.target.id === "qxOverlay") cancel(); });
  const rev = host.querySelector("#qxRevise");
  if (rev && onRevise) rev.addEventListener("click", () => { close(); onRevise(); });
  (rev || host.querySelector("#qxClose")).focus();
  return { close };
}

/** 1件の窓を出す。onRevise … 「内容を変更する」（閉じてから呼ぶ）。reviseHref を渡すとボタンはリンクになる */
export function openExpiredModal({ ymd, onRevise, reviseLabel, reviseHref, onClose, mode } = {}) {
  return mount(expiredModalHtml({ ymd, reviseLabel, reviseHref, mode }), { onRevise, onClose });
}

/** 古い版の窓を出す（見積書の画面から） */
export function openSupersededModal({ openHref, onClose } = {}) {
  return mount(supersededModalHtml({ openHref }), { onClose });
}

/** まとめて送るときの窓を出す */
export function openGroupExpiredModal({ offices, onClose, mode } = {}) {
  return mount(groupExpiredModalHtml({ offices, mode }), { onClose });
}
