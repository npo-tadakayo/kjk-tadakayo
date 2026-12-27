// 支援の記録を確定するとき・伴走支援実施済にするときに、カードリーダーをどうしたかを必ず選ぶ（2026-12-27 次田さん決定）。
// 背景: 支援は終わったのに出荷が下書きのままで、請求書が出ていない案件が続いた。
// 出荷を先に必須にする案は、事業所が自分で購入した案件と、支援のあとに発送する案件があるため採らず、選んでもらう形にした。
//
// 在庫を引く処理はここに持たない。「渡した」は、出荷の画面の「すでに発送済（記録のみ）」をそのまま開く（supply.js の openRecordFromUrl）。
// 選んだ結果は cases.readerHandover = { choice, at, byEmail, byName } に残す（毎朝の通知 functions/notify-text.mjs も読む）。
// 判定は純関数（scripts/test-reader-handover.mjs）。窓だけが DOM を触る。

import { shipStatusOf, shipQtySummary } from "./ship-flow.js";

export const HANDOVER_CHOICES = {
  handed: "今日渡した・もう渡してある",
  later: "あとで送る",
  own: "事業所が自分で購入した",
};
export const isHandoverChoice = (v) => Object.hasOwn(HANDOVER_CHOICES, String(v ?? ""));

/**
 * 選んでもらう必要があるか。必要なら { shipments（まだ発送していない出荷）, noShipment }、要らなければ null。
 * 要らない: 発送していない出荷が無い（発送済・請求済・入金済だけ）／残っているのが物の無い出荷（伴走支援費だけ）
 * 出荷の登録が1件も無いときも聞く（渡したのに登録が無いまま終わるのを防ぐ）
 */
export function handoverNeeded(shipments) {
  const live = (shipments || []).filter((s) => s && shipStatusOf(s) !== "canceled");
  if (!live.length) return { shipments: [], done: [], notInvoiced: [], noShipment: true };
  const goods = (s) => shipQtySummary(s.items).total > 0;
  const isWait = (s) => ["draft", "requested"].includes(shipStatusOf(s));
  const wait = live.filter((s) => isWait(s) && goods(s));
  if (!wait.length) return null;
  return { shipments: wait, noShipment: false,
    done: live.filter((s) => !isWait(s) && goods(s)),                  // もう発送済・請求済のもの（重複の登録を疑う）
    notInvoiced: live.filter((s) => shipStatusOf(s) === "shipped") };
}

/** 「当日の記録を確定」のとき: 一度選んであれば聞き直さない（訪問が2日に分かれることがあるため） */
export function askAtConfirm(caseDoc, shipments) {
  if (isHandoverChoice(caseDoc?.readerHandover?.choice)) return null;
  return handoverNeeded(shipments);
}

/** 重複した登録かもしれない（未発送が2件以上・発送済の出荷が別にある）。このときは記録の窓を自動で開かない（在庫と請求が二重になるため） */
export const maybeDuplicate = (need) => !!need && (need.shipments.length > 1 || (need.shipments.length > 0 && need.done.length > 0));

const soNos = (list) => list.map((s) => s.soNumber || "番号なし").join("・");

/** 選んだあとに開く画面。開くものが無ければ "" */
export function handoverUrl(choice, need, caseId) {
  if (!need) return "";
  if (choice === "handed") {
    if (need.noShipment) return `/supply.html?tab=shipments&ship=${encodeURIComponent(caseId)}`;
    const so = need.shipments[0].soNumber;
    return so ? `/supply.html?tab=shipments&so=${encodeURIComponent(so)}${maybeDuplicate(need) ? "" : "&do=record"}` : "/supply.html?tab=shipments";
  }
  if (choice === "later") {
    if (need.noShipment) return `/supply.html?tab=shipments&ship=${encodeURIComponent(caseId)}`;
    // 依頼がまだの下書きがあれば、その行を開く（依頼済だけなら倉庫の発送待ちなので開かない）
    const draft = need.shipments.find((s) => shipStatusOf(s) === "draft" && s.soNumber);
    return draft ? `/supply.html?tab=shipments&so=${encodeURIComponent(draft.soNumber)}` : "";
  }
  return "";
}

/** それぞれの選択肢の下に出す、このあとの動き */
export function handoverHint(choice, need) {
  const none = !!need?.noShipment;
  if (choice === "handed") {
    if (none) return "出荷の画面が開くので、「すでに発送済として登録」にチェックを入れて登録してください。";
    if (maybeDuplicate(need)) return "この案件には出荷が複数あります"
      + (need.done.length ? `（発送済・請求済: ${soNos(need.done)}）` : "")
      + "。出荷の画面で確かめて、重複した登録は「キャンセルにする」、渡した分は「すでに発送済（記録のみ）」を押してください。";
    return "出荷の画面が開きます。渡した日と保管場所を入れてください。支援が済んでいれば、続けて請求書の画面が開きます。";
  }
  if (choice === "later") return none
    ? "出荷の画面が開くので、出荷を登録して依頼してください。"
    : "依頼がまだなら、出荷の画面で「出荷を依頼する」を押してください。支援が済んだあとは、発送されるまで毎朝の通知でお知らせします。";
  if (choice === "own") return none
    ? "伴走支援費だけを請求するときは、出荷の画面の新規出荷で「伴走支援費を任意の金額で入れる」を使います。"
    : (need?.shipments.some((s) => shipStatusOf(s) === "requested") ? "出荷を依頼済みなので、先に出荷の画面の「その他」→「依頼を取り消す」を押してください。そのあと、" : "")
      + "見積もりの「内容を変更する」で、カードリーダーを「事業所が購入」に直してください。出荷は自動で「出荷なし」になり、伴走支援費の請求書を出せます。";
  return "";
}

/** 対応記録に残す1行 */
export function handoverNote(choice, need) {
  if (!isHandoverChoice(choice)) return "";
  const sos = need && need.shipments.length ? `（${soNos(need.shipments)}）` : "（出荷の登録なし）";
  return `カードリーダー: ${HANDOVER_CHOICES[choice]}${sos}`;
}

/** cases に書く項目 */
export function handoverPatch(choice, user, at) {
  return { readerHandover: { choice, at, byEmail: user?.email || "", byName: user?.displayName || user?.email || "" } };
}

/** 選ぶ窓。選んだ値（handed / later / own）、やめたら null。initial … 前に選んだ値（はじめから選んでおく） */
export function askReaderHandover(need, { heading = "", initial = "" } = {}) {
  return new Promise((resolve) => {
    document.getElementById("readerHandoverModal")?.remove();
    const ov = document.createElement("div");
    ov.className = "modal-overlay";
    ov.id = "readerHandoverModal";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-labelledby", "readerHandoverTitle");
    const el = (tag, props = {}, style = "") => { const e = Object.assign(document.createElement(tag), props); if (style) e.style.cssText = style; return e; };
    const modal = el("div", { className: "modal" });
    const head = el("div", { className: "modal-header" });
    head.append(el("h2", { id: "readerHandoverTitle", textContent: "カードリーダーは、どうしましたか" }));
    const body = el("div", { className: "modal-body" });
    if (heading) body.append(el("p", { textContent: heading }, "font-size:13px;font-weight:600;margin-bottom:6px"));
    body.append(el("p", { textContent: need.noShipment
      ? "この案件には、出荷の登録がありません。1つ選ぶと、記録を進められます。"
      : `まだ「発送済」になっていない出荷があります（${soNos(need.shipments)}）。1つ選ぶと、記録を進められます。` },
    "font-size:13px;color:var(--color-ink-muted);margin-bottom:12px"));
    if (need.notInvoiced.length) body.append(el("p", { textContent: `発送済で、請求書がまだの出荷もあります: ${soNos(need.notInvoiced)}` }, "font-size:13px;margin-bottom:12px"));
    const group = el("div");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-labelledby", "readerHandoverTitle");
    for (const [key, label] of Object.entries(HANDOVER_CHOICES)) {
      const row = el("label", {}, "display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--color-line);border-radius:8px;margin-bottom:8px;cursor:pointer");
      const radio = el("input", { type: "radio", name: "readerHandover", value: key, checked: key === initial }, "margin-top:3px;flex:none");
      const text = el("span");
      text.append(el("span", { textContent: label }, "display:block;font-size:14px;font-weight:600"),
        el("span", { textContent: handoverHint(key, need) }, "display:block;font-size:13px;color:var(--color-ink-muted);margin-top:2px"));
      row.append(radio, text);
      group.append(row);
    }
    const err = el("span", { textContent: "1つ選んでください" }, "display:none;font-size:13px;color:var(--color-danger)");
    err.setAttribute("role", "alert");
    body.append(group, err);
    const foot = el("div", { className: "modal-footer" });
    const cancel = el("button", { type: "button", className: "btn btn-secondary", textContent: "キャンセル" });
    cancel.setAttribute("data-tip", "記録を進めずに、元の状態に戻します。");
    const ok = el("button", { type: "button", className: "btn btn-primary", id: "readerHandoverOk", textContent: "この内容で進める" });
    ok.setAttribute("data-tip", "選んだ内容を対応記録に残して、記録を進めます。");
    foot.append(cancel, ok);
    modal.append(head, body, foot);
    ov.append(modal);
    const back = document.activeElement;
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); done(null); } };
    const done = (v) => {
      document.removeEventListener("keydown", onKey, true);
      ov.remove();
      if (back && typeof back.focus === "function") back.focus();
      resolve(v);
    };
    ok.addEventListener("click", () => {
      const v = ov.querySelector("input[name=readerHandover]:checked")?.value;
      if (!isHandoverChoice(v)) { err.style.display = "inline"; return; }
      done(v);
    });
    cancel.addEventListener("click", () => done(null));
    ov.addEventListener("click", (e) => { if (e.target === ov) done(null); });
    document.addEventListener("keydown", onKey, true);
    document.body.append(ov);
    ov.classList.add("open");
    (ov.querySelector("input[name=readerHandover]:checked") || ov.querySelector("input[name=readerHandover]")).focus();
  });
}
