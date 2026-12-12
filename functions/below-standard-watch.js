// 標準額より安い伴走支援費の出荷の見張り（2026-12-12 決定19・ズレ一覧 R3・CRM改良 2-1b）。
//
// 止めない。「確認待ち」の状態も足さない（決定19。保存をサーバー経由に作り替えるのは、実際に起きたと分かってから）。
// 画面（admin/js/supply.js の manualValidation → belowStandardCheck）は今まで通り、管理者以外が標準額より下げる保存を止める。
// ここでは画面の外から書いた場合などを拾う: 管理者以外の職員が、任意の伴走支援費の行（sku "support-fee"・manual:true）を
// 標準額（助成区分の上限 − 先方が購入したカードリーダー費用 − この出荷のカードリーダー代）より安くして保存したら、
//   1. 記録を残す（_belowStandardLog。Functions だけが書く・管理者だけが読む・自動削除しない）
//   2. 管理者に Chat で知らせる（PM の投稿先。空・停止なら CRM 通知の投稿先＝dailyAuthDomainCheck と同じ）
//   3. 同じ出荷・同じ金額なら1回だけ（記録の文書ID「<出荷ID>_<金額>」を create で作れたときだけ知らせる）
// 何もしないとき: Functions（Admin SDK＝service_account）・system の書き込み、管理者の書き込み、出荷の削除、
//   任意の伴走支援費の行が無い、標準額以上、前から同じ額・同じ先方購入費（画面の unchanged と同じ）、標準額が決まらない（区分が無い）。
//
// 判定は manual-support-fee.mjs（正本 admin/js/manual-support-fee.js のバイト単位のコピー・scripts/check-shared-sync.sh）。
// 標準額の材料（画面の supply.js と同じものを、出荷の文書から組み立てる）:
//   planLimit   … 画面は「助成区分」の選択（shipManualPlan）＝保存すると出荷の subsidyCategory。その区分の上限（estimate-pricing.js の PLANS）。
//                 出荷に区分が無い・読めないとき（画面からは保存できない＝画面の外の書き込み）は、案件の subsidyCategory で決める
//                 （画面の助成区分の初期値も案件の区分＝supply.js defaultManualPlan）。どちらにも無ければ標準額は決まらない（何もしない）
//   readerSkus  … 画面と同じ（estimate-pricing.js の SKU の BT・USB_A・USB_C）
//   readerCost  … この出荷の明細のうち、その行以外のカードリーダー代（readerCostOf。保存時の検査 checkSupportFeeRows と同じ）
//   先方購入費   … 行の priorBuyerReaderCost
//   unchanged   … 書き込む前の出荷の任意の行と、金額・先方購入費が同じ（画面は修正で開いた出荷と比べる）
// appConfig は使わない（区分の上限・品番は estimate-pricing.js が正本）。
//
// 記録・通知に利用者の個人情報（氏名・被保険者証番号）は入れない。通知の本文は事業所名・出荷番号・金額・だれ、まで。
// index.js から require("./below-standard-watch")(deps) で作る（db・投稿先を共有するため。金額の整形は money-format.js）。テスト: scripts/test-below-standard-emu.mjs
"use strict";

const { yen } = require("./money-format"); // 円の表示（正本 admin/js/money-format.js の写し・2026-12-12 CRM改良 2-2b）
const Pricing = require("./estimate-pricing");
const Flow = require("./accept-flow");

let _msf;
const loadMsf = () => (_msf ||= import("./manual-support-fee.mjs"));

const LOG_COLLECTION = "_belowStandardLog";
const READER_SKUS = [Pricing.SKU.BT, Pricing.SKU.USB_A, Pricing.SKU.USB_C];
// 書いた人を見ない（Functions・基盤の書き込み）
const SERVER_AUTH_TYPES = ["service_account", "system"];

/** 助成区分 → 上限（無い・知らない区分は null） */
function planLimitOf(key) {
  const k = String(key || "");
  if (!k || !Object.prototype.hasOwnProperty.call(Pricing.PLANS, k)) return null;
  const p = Pricing.PLANS[k];
  return p && Number(p.limit) > 0 ? Number(p.limit) : null;
}

/**
 * 出荷の書き込み（前・後）から、標準額より安い任意の伴走支援費の行を探す（画面の belowStandardCheck と同じ判定）。
 * @param {object} msf  manual-support-fee.mjs
 * @param {{before:object|null, after:object|null, planLimit:number|null, readerSkus?:string[]}} p
 * @returns {{amount:number, standard:number, prior:number|null, readerCost:number, memo:string, manualBy:string}[]}
 */
function findBelowStandard(msf, { before, after, planLimit, readerSkus = READER_SKUS } = {}) {
  if (!after) return [];
  const items = Array.isArray(after.items) ? after.items : [];
  const rows = msf.supportFeeRows(items).filter((r) => r.manual);
  if (!rows.length) return [];
  const old = before ? msf.manualFormFromItems(before.items) : null;
  const out = [];
  for (const r of rows) {
    const prior = r.priorBuyerReaderCost ?? "";
    // 画面（supply.js manualValidation）の unchanged と同じ比べ方
    const unchanged = !!old && Number(old.amount) === msf.parseYen(r.unitPrice)
      && String(old.priorBuyerReaderCost) === String(prior).trim();
    const readerCost = msf.readerCostOf(items.filter((i) => i !== r), readerSkus);
    const b = msf.belowStandardCheck({ amount: r.unitPrice, priorBuyerReaderCost: prior, planLimit, readerCost,
      isAdmin: false, memo: r.manualMemo, unchanged });
    if (!b.below || unchanged) continue;
    const p = String(prior).trim() === "" ? null : msf.parseYen(prior);
    out.push({
      amount: msf.parseYen(r.unitPrice), standard: b.standard,
      prior: Number.isNaN(p) ? null : p, readerCost,
      memo: String(r.manualMemo || ""), manualBy: String(r.manualBy || ""),
    });
  }
  return out;
}

module.exports = function makeBelowStandardWatch(deps) {
  const { db, admin, getWebhook, postChatText, maskUrl, authEmailOf } = deps;

  async function userOf(email) {
    const e = String(email || "").trim();
    if (!e) return null;
    let s = await db.collection("users").doc(e).get();
    if (!s.exists && e.toLowerCase() !== e) s = await db.collection("users").doc(e.toLowerCase()).get();
    return s.exists ? s.data() : null;
  }

  // 書いた人（authId が Firebase Auth の uid なら Auth でメールを引く。メールならそのまま）。
  // 引けないときは「不明」として扱う（止めずに記録・通知する＝見落とさない側）
  async function writerOf(event) {
    const authType = String(event.authType || "");
    const authId = String(event.authId || "");
    let email = "";
    if (authId.includes("@")) email = authId;
    else if (authId && typeof authEmailOf === "function") {
      try { email = String((await authEmailOf(authId)) || ""); } catch (e) {
        console.warn("onShipmentBelowStandard: 書いた人のメールを引けませんでした", authType, maskUrl(e));
      }
    }
    let user = null;
    try { user = await userOf(email); } catch (e) { console.warn("onShipmentBelowStandard: users を読めませんでした", maskUrl(e)); }
    return { authType, authId, email, role: user ? String(user.role || "") : "", isAdmin: Flow.roleAllows(user, "admin") };
  }

  function noticeText({ officeName, soNumber, amount, standard, email, authType }) {
    return [
      "【要確認】標準額より安い伴走支援費の出荷（管理者以外の保存・止めてはいません）",
      `事業所: ${officeName || "—"}`,
      `出荷: ${soNumber || "—"}`,
      `金額: ${yen(amount)}（標準額 ${yen(standard)}）`,
      `保存した人: ${email || `不明（${authType || "—"}・管理者かどうか分かりません。Functions のサービスアカウントに firebaseauth.viewer があるか確かめてください）`}`,
      "意図した値引きか確かめてください（記録は管理者だけが見られる _belowStandardLog に残しています）。",
    ].join("\n");
  }

  async function handleShipmentWrite(event) {
    const authType = String(event.authType || "");
    if (SERVER_AUTH_TYPES.includes(authType)) return { skipped: "server" };
    const afterSnap = event.data && event.data.after;
    if (!afterSnap || !afterSnap.exists) return { skipped: "deleted" };
    const after = afterSnap.data() || {};
    const msf = await loadMsf();
    // 任意の伴走支援費の行が無い書き込み（ほとんど）は、何も読まずに終わる
    if (!msf.hasManualSupportFee(after.items)) return { skipped: "no-manual" };
    const beforeSnap = event.data.before;
    const before = beforeSnap && beforeSnap.exists ? beforeSnap.data() : null;
    const shipId = String(event.params && event.params.shipId || "");

    const caseId = after.caseId ? String(after.caseId) : "";
    let kase;
    const readCase = async () => {
      if (kase !== undefined) return kase;
      kase = null;
      if (caseId && !caseId.includes("/")) {
        try { const s = await db.collection("cases").doc(caseId).get(); kase = s.exists ? s.data() : null; } catch (e) {
          console.warn("onShipmentBelowStandard: 案件を読めませんでした", caseId, maskUrl(e));
        }
      }
      return kase;
    };
    let planKey = String(after.subsidyCategory || ""), planSource = "shipment";
    let planLimit = planLimitOf(planKey);
    if (planLimit == null) {
      const k = await readCase();
      const ck = k ? String(k.subsidyCategory || "") : "";
      if (planLimitOf(ck) != null) { planKey = ck; planLimit = planLimitOf(ck); planSource = "case"; }
    }
    const findings = findBelowStandard(msf, { before, after, planLimit });
    if (!findings.length) return { skipped: "not-below" };

    const who = await writerOf(event);
    if (who.isAdmin) return { skipped: "admin" };
    const k = await readCase();
    const caseNumber = k && k.caseNumber != null ? k.caseNumber : (after.caseNumber ?? null);
    const now = admin.firestore.FieldValue.serverTimestamp();
    const out = [];
    for (const f of findings) {
      const logId = `${shipId}_${f.amount}`;
      const ref = db.collection(LOG_COLLECTION).doc(logId);
      try {
        await ref.create({
          kind: "belowStandard", at: now,
          byEmail: who.email, byRole: who.role, authType: who.authType,
          shipmentId: shipId, soNumber: String(after.soNumber || ""), caseId, caseNumber,
          amount: f.amount, standard: f.standard, priorBuyerReaderCost: f.prior, readerCost: f.readerCost,
          planKey, planSource, memo: f.memo, manualBy: f.manualBy,
          notify: "running", eventId: String(event.id || ""),
        });
      } catch (e) {
        if (e && (e.code === 6 || e.code === "already-exists" || /ALREADY_EXISTS/.test(String(e.message)))) {
          out.push({ logId, duplicate: true });
          continue; // 同じ出荷・同じ金額は知らせ済み
        }
        throw e;
      }
      let notify = "posted", notifyError = "";
      try {
        const url = (await getWebhook("pm")) || (await getWebhook("crm"));
        if (!url) notify = "no-webhook";
        else await postChatText(url, noticeText({ officeName: after.officeName, soNumber: after.soNumber || shipId,
          amount: f.amount, standard: f.standard, email: who.email, authType: who.authType }));
      } catch (e) {
        notify = "error"; notifyError = maskUrl(e);
        console.error("onShipmentBelowStandard: Chat に知らせられませんでした", notifyError);
      }
      await ref.update({ notify, ...(notifyError ? { notifyError } : {}), notifiedAt: admin.firestore.FieldValue.serverTimestamp() })
        .catch((e) => console.error("onShipmentBelowStandard: 記録の更新に失敗", maskUrl(e)));
      out.push({ logId, notify });
    }
    return { results: out };
  }

  return { handleShipmentWrite };
};
module.exports.findBelowStandard = findBelowStandard;
module.exports.planLimitOf = planLimitOf;
module.exports.LOG_COLLECTION = LOG_COLLECTION;
