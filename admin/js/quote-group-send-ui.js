// 合計見積書の画面の「まとめて事業所へ送付」（2026-12-13 第4弾 U9c）。画面の部品（PDF を作る・確認を出す・通ごとに送る）。
// 確認の中身は quote-group-send-model.js、判定は quote-group-send-rules.js（サーバー staffSendQuoteGroupMail も同じ判定。最終判断はサーバー）。
//
// 流れ: ボタン → 各事業所の見積書と合計見積書をPDFにする（「PDFを作っています（2/5）」）→ 確認の画面（宛先を選ぶ・件名・添付・要点・「詳細を見る」）
//       → 「この内容で送る」で1通目から順に送る（1通は10事業所まで・多ければ2通以上）→ 通ごとの結果を出す。
// 送っている間・PDFを作っている間はボタンを押せない（二重送信を防ぐ）。
import { getDocs, collection } from "/js/fs.js";
import { renderQuoteDocHtml, quoteDocPrintableClone } from "/js/quote-doc.js";
import { openSendConfirm } from "/js/quote-send-confirm.js";
import { loadQuoteGroupData } from "/js/quote-group-doc.js"; // 送る前に読み直す（別のタブで改版して戻ったときも最新で判定する・2026-12-17）
import { buildSendPlan, groupConfirmSummary, officesFromRows } from "/js/quote-group-send-model.js";
import { openGroupExpiredModal } from "/js/quote-expired-modal.js"; // 期限切れの事業所があるとき、送らずに直し方の窓を出す（2026-12-17）

const PDF_OPT = { margin: 0, image: { type: "jpeg", quality: 0.95 }, html2canvas: { scale: 2, useCORS: true },
  jsPDF: { unit: "mm", format: "a4", orientation: "portrait" }, pagebreak: { mode: ["avoid-all", "css"] } };

async function waitHtml2pdf() {
  for (let i = 0; i < 20 && typeof window.html2pdf !== "function"; i++) await new Promise((r) => setTimeout(r, 250));
  if (typeof window.html2pdf !== "function") throw new Error("PDFライブラリの読み込みに失敗しました");
}
async function waitImages(el) {
  await Promise.all([...el.querySelectorAll("img")].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
}
// 画面に出している要素（#id）を、A4の1ページに収めたPDFにする（見積書の画面 quote-print.html の buildPdfBase64 と同じ作り方）
async function pdfOfHost(hostId) {
  const { clone, cleanup } = quoteDocPrintableClone(hostId);
  try {
    const dataUri = await window.html2pdf().set(PDF_OPT).from(clone).outputPdf("datauristring");
    return String(dataUri).split(",")[1] || "";
  } finally { cleanup(); }
}
// 事業所1件の見積書を画面の外で組み立ててPDFにする。見積書の画面と同じ renderQuoteDocHtml を使う
async function officePdf(row, products, settings, settingsError) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:fixed;left:-20000px;top:0;width:230mm;";
  const host = document.createElement("div");
  host.id = "qgsOfficeHost";
  host.innerHTML = renderQuoteDocHtml({ quote: row.quote, kase: row.kase, office: row.office, products, settings, settingsError });
  wrap.appendChild(host);
  document.body.appendChild(wrap);
  try {
    if (!host.querySelector(".qdoc")) throw new Error(`${row.quote.officeName || "事業所"}の見積書を作れません（担当が決まっていません）`);
    await waitImages(host);
    return await pdfOfHost("qgsOfficeHost");
  } finally { wrap.remove(); }
}

/**
 * 「まとめて事業所へ送付」を始める。
 *   ctx.db / ctx.data（loadQuoteGroupData の結果）/ ctx.groupId / ctx.send（Callable staffSendQuoteGroupMail）/ ctx.setInfo(msg, tone)
 *   ctx.button … 押したボタン（押せなくする・表示を変える）／ ctx.fixHref … 連絡先を直す移動先
 *   ctx.makeGroupPdf … 合計見積書のPDFを作る関数（画面の #docHost から）
 */
export async function startGroupSend(ctx) {
  const { button, setInfo } = ctx;
  if (button.dataset.busy === "1") return; // 二重に押されない
  // まとめを読み直す。別のタブで改版して戻ってきても、最新の版で判定する。画面（合計見積書の表示）も描き直す（ctx.onRefresh）。
  // 読み直せなかったときは、いま持っているデータで進む（サーバーが最終判断する）
  button.dataset.busy = "1"; button.disabled = true;
  try {
    const fresh = await loadQuoteGroupData(ctx.db, ctx.groupId);
    if (fresh && fresh.rows && fresh.rows.length) { ctx.data = fresh; if (typeof ctx.onRefresh === "function") ctx.onRefresh(fresh); }
  } catch (_) { /* 古いデータのまま進む */ }
  button.dataset.busy = ""; button.disabled = false;
  const data = ctx.data;
  const offices = officesFromRows(data.rows);
  const rowOf = new Map(data.rows.filter((r) => r && r.quote).map((r) => [r.quote._id || r.quote.id, r]));
  let plan = buildSendPlan(offices);
  const orig = button.innerHTML;
  const setBusy = (on, label) => {
    button.dataset.busy = on ? "1" : "";
    button.disabled = !!on;
    button.innerHTML = on ? `<i class="ti ti-loader-2 ti-spin" aria-hidden="true"></i> ${label}` : orig;
  };
  setInfo("");
  // 1事業所でも期限切れがあれば、まとめ全体を送らない。PDFも作らずに、期限切れの事業所の一覧と直し方を出す
  if (plan.expired.length) {
    openGroupExpiredModal({
      offices: plan.expired.map((e) => ({
        name: e.office.officeName, ymd: e.ymd,
        href: e.office.caseId ? `/case-detail.html?id=${encodeURIComponent(e.office.caseId)}&reviseQuote=${encodeURIComponent(e.office.quote.id)}` : "",
      })),
    });
    setInfo("有効期限を過ぎた事業所があるため、送っていません。", "error");
    return;
  }
  if (!plan.count) { setInfo("送れる見積書がありません（申し込み済みなどの事業所は送りません）。", "error"); return; }

  setBusy(true, "PDFを作っています");
  let pdfs = [], totalPdf = "";
  try {
    await waitHtml2pdf();
    let products = [];
    try { products = (await getDocs(collection(ctx.db, "products"))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch (_) { products = []; }
    const n = plan.send.length + 1;
    for (let i = 0; i < plan.send.length; i++) {
      setBusy(true, `PDFを作っています（${i + 1}/${n}）`);
      const o = plan.send[i];
      const row = rowOf.get(o.quote.id);
      const b64 = await officePdf(row, products, data.settings || {}, data.settingsError || "");
      if (!b64) throw new Error("PDFの生成に失敗しました");
      pdfs.push({ quoteId: o.quote.id, pdfBase64: b64 });
    }
    setBusy(true, `PDFを作っています（${n}/${n}）`);
    totalPdf = await ctx.makeGroupPdf();
    if (!totalPdf) throw new Error("合計見積書のPDFの生成に失敗しました");
  } catch (e) {
    setBusy(false);
    setInfo(`PDFを作れませんでした（何も送っていません）: ${e.message || e}`, "error");
    return;
  }
  setBusy(false);
  // 1通のPDFの合計が10MBを超えるときは、通を自動で分け直す（サーバーの上限は変えない。分けても超える1事業所は、送るときにサーバーが断る）
  const byQuote = new Map(pdfs.map((p) => [p.quoteId, p.pdfBase64]));
  plan = buildSendPlan(offices, undefined, { sizeOf: (o) => (byQuote.get(o.quote.id) || "").length, totalLen: totalPdf.length });
  button.dataset.busy = "1"; button.disabled = true; // 確認の画面を出している間も押せない
  const release = () => { button.dataset.busy = ""; button.disabled = false; };

  const callPart = (part, to, dryRun) => ctx.send({
    groupId: ctx.groupId, to, part: part.part, parts: part.parts, dryRun: !!dryRun,
    pdfs: part.offices.map((o) => ({ quoteId: o.quote.id, ...(dryRun ? {} : { pdfBase64: byQuote.get(o.quote.id) }) })),
    ...(dryRun ? {} : { groupPdfBase64: totalPdf }),
  });

  openSendConfirm({
    summary: groupConfirmSummary(plan),
    // 「詳細を見る」: 通ごとに、サーバーに本文を作らせる（送らない・記録を書かない）。選んだ宛先で取り寄せる
    loadPreview: async ({ to }) => {
      const rs = [];
      for (const part of plan.parts) rs.push((await callPart(part, to, true)).data);
      return {
        cc: rs[0] && rs[0].cc,
        text: rs.map((r, i) => (plan.parts.length > 1 ? `── ${i + 1}通目 ──\n` : "") + `件名: ${r.subject}\n添付: ${(r.attachmentNames || []).join("、")}\n\n${r.text}`).join("\n\n\n"),
      };
    },
    onSend: ({ to }) => sendParts(ctx, plan, to, callPart, release),
    fixHref: !plan.candidates.length ? ctx.fixHref : "",
    onCancel: () => { release(); setInfo("送らずにやめました。"); },
  });
}

async function sendParts(ctx, plan, to, callPart, release) {
  const { setInfo, button } = ctx;
  const orig = button.innerHTML;
  const results = [];
  const show = (tone) => setInfo(results.join("　"), tone);
  try {
    for (const part of plan.parts) {
      button.innerHTML = `<i class="ti ti-loader-2 ti-spin" aria-hidden="true"></i> 送っています（${part.part}/${plan.parts.length}）`;
      try {
        await callPart(part, to, false);
        results.push(`${plan.parts.length > 1 ? `${part.part}通目` : "メール"}: 送りました（${part.offices.length}事業所）。`);
        for (const o of part.offices) { const r = ctx.data.rows.find((x) => x.quote && (x.quote._id || x.quote.id) === o.quote.id); if (r) r.quote.mailedAt = r.quote.mailedAt || new Date(); }
        show("ok");
      } catch (e) {
        results.push(`${plan.parts.length > 1 ? `${part.part}通目` : "メール"}: 送れませんでした（${e.message || e}）。`);
        const rest = plan.parts.length - part.part;
        if (plan.parts.length > 1) results.push(`${part.part - 1}通目までは送信済みです。${rest > 0 ? `残り${rest > 1 ? `${rest}通` : ""}は送っていません。` : ""}もう一度ボタンを押すと、送った通は【再送】として送り直しになるのでご注意ください。`);
        show("error");
        return;
      }
    }
    results.push("各事業所の対応記録に残しました。");
    show("ok");
  } finally {
    button.innerHTML = orig;
    release();
  }
}
