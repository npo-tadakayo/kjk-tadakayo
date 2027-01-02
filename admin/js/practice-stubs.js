// ===== 練習モードの「送ったことにする」代役（2026-10-20） =====
// 練習中は Cloud Functions を一切呼ばない（fn.js が httpsCallable をここへ差し替える）。
// 代役は、本番の Functions が成功したときに Firestore へ残す記録（送付日・活動記録・状態）を
// 練習DBに同じ形で書き、「練習のため送っていません」と知らせる。メール・Chat・PDF保存・AI は動かさない。
//
// 本番の Functions の書き込み内容は functions/index.js の同名の関数に合わせてある。
// 本番側を変えたら、ここも合わせること（練習の画面が本番と違う動きにならないように）。
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { jstYmd, jstMidnightMs } from "./jst-date.js"; // 日付の組み立ての正本（JST固定・2026-12-13 第3段 3-3）
import { yen } from "./money-format.js"; // 円の表示の正本（2026-12-12 CRM改良 2-2b・決定22・23）
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, query, where, addDoc, updateDoc,
  writeBatch, runTransaction, serverTimestamp, arrayUnion, increment, deleteField, Timestamp }
  from "/js/fs.js";
import { deliveryModeOf, canPickup, shipStatusOf, senderForLabel, warehouseActionable, projectForWarehouse, orderLocations, defaultLocationIdOf, validateWarehouseNote, ISSUE_REASONS, stockShortage } from "/js/warehouse-rules.js";
// 発送の5段（2026-11-12）。本物は functions/ship-steps.js（判定は同じ ship-steps-rules）
import { stepOf, finalConfirmOn, requestMissing, requestMissingText, validateAccept, acceptPatchOf, canAccept, canComplete,
  completeBlockedText, sortByDesired, PACK_TYPES, packTypeOf, readerQty, ACCEPT_DECISIONS, isNewFlow } from "/js/ship-steps-rules.js";
import { validatePatch, composeOfficeAddress, resolveKeep, buildAliases, checkMerge, pickRestorable, canRestoreTo, shipmentSyncPlan, shipmentSyncActivity, shipmentSyncActivityId } from "/js/office-merge.js";
import { groupOf as joinGroupOf, pickLatest as joinPickLatest, checkJoinCandidates, planGroupAssignment, planLeave, canLeaveState, MAX_GROUP_SIZE as JOIN_MAX, TOO_MANY as JOIN_TOO_MANY, checkCreateCandidates, groupSizeAfterCreate, planCreateAssignment, carryGroupFields, isStamped as joinIsStamped } from "/js/quote-group-join-rules.js"; // まとめ見積もりに入れる・外す（2026-12-13 U9a・本物は functions/index.js の staffJoinQuoteGroup / staffLeaveQuoteGroup）
import { sendBlockOf, sendBlockMessage } from "/js/quote-expiry.js"; // 期限切れの見積もりは送らない（2026-12-17・本物は functions/index.js の resendQuoteMail・saveQuotePdf）
import { checkSendRequest as sendCheckRequest, groupMailSubject as sendGroupSubject, isResendMail as sendIsResend } from "/js/quote-group-send-rules.js"; // まとめて事業所へ送付の判定（2026-12-13 U9c・本物は functions/index.js の staffSendQuoteGroupMail）
import { ratesFrom as rewardRatesFrom, buildMonthlyReport as buildRewardReport, buildClaimRows } from "/js/reward-core.js"; // 伴走実績・報酬の数え方（本物の getRewardReport と同じ正本・2026-12-14）
import { replyMarkForSend } from "/js/reply-wait.js";
import { addActivityWithMark } from "/js/reply-wait-ui.js"; // 見積メールの対応記録に付ける「返事待ち」の印（2026-12-13 U10・本物は functions/index.js の replyMarkFor）
import { TRAINER_PRACTICE_STUBS } from "/js/practice-stubs-trainer.js"; // トレーナー認定の代役（2026-11-12・別ファイル）
// 承諾書のサイン＝発注（2026-11-12）。判定は本番（functions/accept-rules.js）の写し、条文は現行の版（functions/consent-document.js と同じ）
import { orderByConsentOn, checkOrderConsent, checkOrderReconsent, buildOrderConsentRecord, orderConsentStaleAfterRevise, reviseConsentStale,
  ORDER_RECEIVED_VIA, channelOfReceivedVia, cleanSignedName } from "/js/order-consent-rules.js";
import { CONSENT_DOCUMENT as ORDER_CONSENT_DOCUMENT } from "/js/consent-document.js";
import { statusChangePatch } from "/js/case-progress.js"; // 進み具合の帯（状態を変えたら2項目を書く）
// 伴走支援費の PM 値引き（2026-11-13）。判定は本番（functions/pm-discount.mjs）と同じ正本
import * as PM from "/js/pm-discount.js";
import { supportFeeItemName, SUPPORT_FEE_LABEL } from "/js/support-fee-names.js"; // 伴走支援費の行の品名（本番と同じ・2026-11-15）
import { orderOnWarehouseDone } from "/js/order-ship-rules.js"; // 倉庫の発送完了での受注の扱い（本物の warehouseComplete と同じ・2026-11-15）
import { getProdFirestore } from "/js/fs.js";
import { isAdmin as isAdminRole } from "/js/role-rules.js"; // ロールの判定の正本（2026-12-12 2-1d）
import { accountingReportDestOf, ACCOUNTING_MONTHLY_NOTE } from "/js/supply-rules.js"; // 経理への報告先の判定（出荷の画面と同じ・2026-11-30）

function db() { return getFirestore(getApp()); } // 練習モード中なので練習DB
function me() {
  const u = getAuth(getApp()).currentUser;
  return { uid: u?.uid || "", email: u?.email || "", name: u?.displayName || u?.email || "" };
}
function todayJst() {
  return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
}
const isMail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || ""));
const PRACTICE_NOTE = "【練習モード：実際には送信していません】";

/** 画面の下に「送っていません」を出す（各画面のトーストとは別に、取り違えないよう必ず出す） */
export function showPracticeNotice(text) {
  try {
    let el = document.getElementById("practiceNotice");
    if (!el) {
      el = document.createElement("div");
      el.id = "practiceNotice";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.style.cssText = "position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:10001;"
        + "background:#FFF4C2;border:2px solid #C99A00;color:#2C2416;padding:10px 16px;border-radius:8px;"
        + "font-size:14px;font-weight:700;max-width:min(92vw,560px);box-shadow:0 4px 12px rgba(0,0,0,.15);"
        + "font-family:'Hiragino Sans','Noto Sans JP',system-ui,sans-serif";
      document.body.appendChild(el);
    }
    el.textContent = `練習モード：${text}`;
    el.style.display = "block";
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.display = "none"; }, 6000);
  } catch (_) {}
}

/** 送るはずだった内容の控え（練習DBの practiceSent）。練習のふり返り用 */
async function logSent(kind, detail) {
  try {
    await addDoc(collection(db(), "practiceSent"), {
      kind, ...detail, sentAt: serverTimestamp(), by: me().email,
    });
  } catch (e) { console.warn("[practice] log", e.message); }
}

async function activity(caseId, type, subject, body, attachmentUrls, extra) {
  if (!caseId) return;
  const u = me();
  await addActivityWithMark(db(), { // 印が付くときは、同じ案件の古い返事待ちを閉じる（本物の addActivityMarked と同じ）
    caseId, type, occurredAt: serverTimestamp(), userId: u.uid, userName: u.email,
    subject, body, attachmentUrls: attachmentUrls || [], ...(extra || {}),
  });
}
// 見積メールの記録に付ける「返事待ち」の印（本物の replyMarkFor と同じ項目。kind は reply-wait.js の SEND_KINDS）。案件のいまの状態を読む
async function quoteMark(kind, caseId) {
  let st = null, gid = null;
  try { const cs = await getDoc(doc(db(), "cases", caseId)); if (cs.exists()) { st = cs.data().status; gid = cs.data().quoteGroupId || null; } } catch (_) { /* 状態なしの印にする */ }
  return replyMarkForSend(kind, st, gid);
}

function fail(msg) { const e = new Error(msg); e.code = "failed-precondition"; return e; }

// 本物の requireStaff(request, {allow:"admin"}) と同じ: ロールは本番の users で決まる（練習DBには users が無い）
async function practiceAdmin() {
  const u = me();
  let user = null;
  try { const snap = await getDoc(doc(getProdFirestore(getApp()), "users", u.email)); user = snap.exists() ? snap.data() : null; }
  catch (_) { user = null; }
  if (!isAdminRole(user)) {
    const e = new Error("この操作は管理者だけができます"); e.code = "permission-denied"; throw e;
  }
  return { ...u, name: user.name || u.name };
}

// ===== 事業所の編集・統合（updateOffice / mergeOffices / unmergeOffice）の共通部品 =====
// 本物は functions/index.js の同名の Callable。本番側を変えたらここも合わせる。
const OFFICE_REF_COLLS = ["cases", "quotes", "shipments", "leadTokens"]; // officeId で事業所を指す4つ
const OFFICE_EDIT_FIELDS = ["officeName", "corpName", "address", "phone", "postalCode"];
const OFFICE_CASE_CHUNK = 150;   // 案件は「案件の更新＋対応記録」の2書き込み
const OFFICE_BATCH_LIMIT = 400;
const OFFICE_MERGE_MAX_REFS = 5000;
function oErr(code, msg) { const e = new Error(msg); e.code = code; return e; }
async function idsByOffice(coll, officeId) {
  const s = await getDocs(query(collection(db(), coll), where("officeId", "==", officeId)));
  return s.docs.map((d) => d.id);
}
// 事業所を直したとき、まだ出していない出荷の届け先の写しも直す（本物は functions/index.js の syncOfficeShipments・2-2d・N6・決定26・27）。
// 下書きは書き換えて対応記録、依頼済みは書かずに対応記録で知らせる。出荷ごとに読み直して判定する
async function syncOfficeShipmentsPractice(officeId, before, after) {
  const out = { updated: [], toCheck: [] };
  const ts = before.updatedAt;
  const stamp = ts && typeof ts.toMillis === "function" ? String(ts.toMillis()) : String(ts || "");
  const changed = OFFICE_EDIT_FIELDS.some((k) => String(before[k] || "").trim() !== String(after[k] || "").trim());
  if (!changed) return out;
  const docs = new Map();
  const caseIds = await idsByOffice("cases", officeId);
  for (let i = 0; i < caseIds.length; i += 30) {
    const s = await getDocs(query(collection(db(), "shipments"), where("caseId", "in", caseIds.slice(i, i + 30))));
    s.docs.forEach((d) => docs.set(d.id, d));
  }
  (await getDocs(query(collection(db(), "shipments"), where("officeId", "==", officeId)))).docs.forEach((d) => docs.set(d.id, d));
  const u = me();
  for (const d of docs.values()) {
    if (shipmentSyncPlan(before, after, d.data()).action === "none") continue;
    const done = await runTransaction(db(), async (tx) => {
      const cur = await tx.get(d.ref);
      if (!cur.exists()) return null;
      const sd = cur.data(), plan = shipmentSyncPlan(before, after, sd);
      if (plan.action === "none") return null;
      const actRef = doc(db(), "activities", shipmentSyncActivityId(cur.id, plan, stamp));
      const already = (await tx.get(actRef)).exists(); // 読みは書きより前に
      if (plan.action === "update") tx.update(d.ref, { ...plan.patch, updatedAt: serverTimestamp(), updatedBy: u.email });
      const t = shipmentSyncActivity(sd.soNumber, plan, u.name);
      if (sd.caseId && !already) {
        tx.set(actRef, {
          caseId: sd.caseId, type: "memo", occurredAt: serverTimestamp(), userId: u.uid, userName: u.name,
          subject: t.subject, body: t.body, attachmentUrls: [],
        });
      }
      return { action: plan.action, no: sd.soNumber || cur.id };
    });
    if (done) (done.action === "update" ? out.updated : out.toCheck).push(done.no);
  }
  out.updated.sort(); out.toCheck.sort();
  return out;
}
/** 案件の対応記録（本番と同じ文面。type は memo） */
function officeActivity(batch, caseId, subject, body) {
  const u = me();
  batch.set(doc(collection(db(), "activities")), {
    caseId, type: "memo", occurredAt: serverTimestamp(), userId: u.uid, userName: u.name,
    subject, body, attachmentUrls: [],
  });
}
// 住所 → 都道府県・市区町村（functions/index.js の regionFromAddress / splitOfficeAddress と同じ。
// 画面の area.js の parseAddress とは別物なので、本番に合わせてここに写してある）
function regionFromAddress(addr) {
  const a = String(addr || "").replace(/^\s*〒?\s*\d{3}-?\d{4}\s*/, "").replace(/\s+/g, "");
  const m = /^(東京都|北海道|(?:京都|大阪)府|.{2,3}?県)/.exec(a);
  if (!m) return {};
  const rest = a.slice(m[1].length);
  const iShi = rest.indexOf("市"), iGun = rest.indexOf("郡");
  let city = "";
  if (iGun > 0 && (iShi < 0 || iGun < iShi)) {
    const g = /^.+?郡(.+?[町村])/.exec(rest);
    if (g && !g[1].includes("市")) city = g[1];
  }
  if (!city) {
    const c = /^(.+?市.+?区|.+?[市区町村])/.exec(rest);
    if (c) city = c[1];
    if (/^.+?市.+?区$/.test(city) && !/^(札幌|仙台|さいたま|千葉|横浜|川崎|相模原|新潟|静岡|浜松|名古屋|京都|大阪|堺|神戸|岡山|広島|北九州|福岡|熊本)市/.test(city)) {
      city = city.replace(/^(.+?市).*$/, "$1");
    }
  }
  return { prefecture: m[1], city };
}
function splitOfficeAddress(address) {
  const raw = String(address || "").trim();
  const r = regionFromAddress(raw);
  if (!r.prefecture) return { prefecture: "", city: "", addressDetail: raw };
  const a = raw.replace(/^\s*〒?\s*\d{3}-?\d{4}\s*/, "").replace(/\s+/g, "");
  const head = r.prefecture + (r.city || "");
  if (r.city && a.startsWith(head)) return { prefecture: r.prefecture, city: r.city, addressDetail: a.slice(head.length) };
  return { prefecture: r.prefecture, city: "", addressDetail: a.slice(r.prefecture.length) };
}
const OFFICE_ADDR_PARTS = ["prefecture", "city", "addressDetail"];
const OFFICE_LOCK_MS = 5 * 60 * 1000;
const OFFICE_LOCK_BUSY = "ほかの人がこの事業所を更新中です。少し待ってからもう一度お試しください";
function pickOfficeFields(o, fields) {
  const out = {};
  for (const f of fields) out[f] = o && o[f] != null ? String(o[f]) : "";
  return out;
}
// 事業所ごとの作業中の印（本物の lockOffices と同じ。5分で切れる）。check は同じトランザクションの中で状態を確かめ、
// 印と一緒に書く内容 {id: 更新内容} を返してよい
async function lockOffices(ids, kind, check) {
  const lockId = newToken();
  const refs = [...new Set(ids)].sort().map((id) => doc(db(), "offices", id));
  const datas = await runTransaction(db(), async (tx) => {
    const snaps = [];
    for (const r of refs) snaps.push(await tx.get(r));
    const out = {};
    for (const sn of snaps) {
      if (!sn.exists()) { out[sn.id] = null; continue; }
      const L = sn.data().opLock;
      const at = L && L.at && typeof L.at.toMillis === "function" ? L.at.toMillis() : 0;
      if (L && Date.now() - at < OFFICE_LOCK_MS) throw oErr("failed-precondition", OFFICE_LOCK_BUSY);
      out[sn.id] = sn.data();
    }
    const extra = (check ? await check(out, tx) : null) || {};
    const lock = { id: lockId, kind, by: me().email, at: Timestamp.now() };
    for (const sn of snaps) if (sn.exists()) tx.update(sn.ref, { ...(extra[sn.id] || {}), opLock: lock });
    return out;
  });
  return { lockId, datas };
}
async function unlockOffices(ids, lockId) {
  for (const id of [...new Set(ids)]) {
    const ref = doc(db(), "offices", id);
    try {
      await runTransaction(db(), async (tx) => {
        const sn = await tx.get(ref);
        if (sn.exists() && sn.data().opLock && sn.data().opLock.id === lockId) tx.update(ref, { opLock: deleteField() });
      });
    } catch (e) { console.warn("[practice] unlock", e.message); }
  }
}

// 価格の計算（公開ページ・Functions と同じ estimate-pricing.js）。ES module から読めないので script で読む
let pricingPromise = null;
function loadPricing() {
  if (window.EstimatePricing) return Promise.resolve(window.EstimatePricing);
  if (!pricingPromise) {
    pricingPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/js/estimate-pricing.js";
      s.onload = () => window.EstimatePricing ? resolve(window.EstimatePricing) : reject(new Error("価格の計算を読み込めませんでした"));
      s.onerror = () => reject(new Error("価格の計算を読み込めませんでした"));
      document.head.appendChild(s);
    });
  }
  return pricingPromise;
}

function daysFromNow(n) { return Timestamp.fromDate(new Date(Date.now() + n * 864e5)); }
function newToken() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// functions/index.js の PRODUCT_NAMES / CONNECTION_LABELS / shipmentItemsFromQuote と同じ。
// 以前は品名を見積の表示名（P.BT_LABEL / P.USB_LABEL）にしていて、受注確定で作る出荷の下書きの品名が本番と違っていた
// （USB の Type-A と Type-C が同じ名前になり、宛名の台数のまとめ〔shipQtySummary〕の短い名前も変わる）。
// 2026-11-10 設計書 §3 点検7 で本番の文字列にそろえた。functions/index.js を変えたらここも合わせる
// （scripts/test-record-gaps.mjs が両方の中身の一致を確かめる）。
const PRODUCT_NAMES = {
  "cir415a-01": "介護情報基盤 汎用カードリーダ CIR415A",
  "cir315a-02": "介護情報基盤 汎用カードリーダ CIR315A（Type-A）",
  "cir315a-04": "介護情報基盤 汎用カードリーダ CIR315A（Type-C）",
};
const CONNECTION_LABELS = {
  "cir415a-01": "Bluetooth／USB Type-C",
  "cir315a-02": "USB Type-A",
  "cir315a-04": "USB Type-C",
};
function shipmentItemsFromQuote(P, q) {
  const NAMES = PRODUCT_NAMES;
  const CONN = CONNECTION_LABELS;
  const items = [];
  for (const it of (q.items || [])) {
    const qty = (Number(it.subsidyQty) || 0) + (Number(it.extraQty) || 0);
    if (qty <= 0) continue;
    const unitPrice = it.sku === P.SKU.BT ? P.BT_PRICE : P.USB_PRICE;
    items.push({ sku: it.sku, name: NAMES[it.sku] || it.sku, qty, unitPrice, connection: CONN[it.sku] || "" });
  }
  const fee = Number(q.amounts?.accompanyFee) || 0;
  const ownReader = Number(q.amounts?.ownReaderIncl) || 0;
  if (fee > 0 && ownReader > 0) {
    // カードリーダーは事業所が自分で購入（0台・2026-11-28）: 本番の ownReaderSupportItem と同じ形（任意の金額の伴走支援費の行）
    items.push({ sku: "support-fee", name: SUPPORT_FEE_LABEL, qty: 1, unitPrice: fee, nonStock: true,
      manual: true, manualBy: String(q.createdBy || "見積もり"), manualAt: new Date().toISOString(),
      priorBuyerReaderCost: ownReader,
      ...(String(q.ownReaderBasis || "").trim() ? { manualMemo: `購入額の根拠: ${String(q.ownReaderBasis).trim().slice(0, 200)}` } : {}), ownReader: true });
  } else if (fee > 0) {
    const n = (q.items || []).reduce((a, i) => a + (Number(i.subsidyQty) || 0), 0);
    items.push({ sku: "support-fee", name: supportFeeItemName(n), qty: 1, unitPrice: fee, nonStock: true });
  }
  const discount = Number(q.amounts?.discount) || 0;
  if (discount > 0) items.push({ sku: "discount", name: "金額調整", qty: 1, unitPrice: -discount, nonStock: true, ...(q.amounts?.noAccompany === true ? { noAccompany: true } : {}) }); // 伴走支援費なし（2026-12-10）は本番と同じ印
  // 伴走支援費の PM 値引き（本番と同じ・2026-11-13）。記録（q.pmDiscount）の無い値引きの行は作らない（レビュー低-3）
  const pmDiscount = Number(q.amounts?.pmDiscount) > 0 && q.pmDiscount && Number(q.pmDiscount.amount) === Number(q.amounts.pmDiscount)
    ? Number(q.amounts.pmDiscount) : 0;
  if (pmDiscount > 0) items.push(PM.pmDiscountRow(pmDiscount));
  return items;
}

async function quoteCalc(planKey, d) {
  const P = await loadPricing();
  // 本番と同じ calcFromInput（0台＋事業所が購入した金額の見積もりも・2026-11-28）
  const ci = P.calcFromInput(planKey, d);
  if (!ci.ok) throw fail(ci.error);
  const calc = ci.calc;
  // 0台で伴走支援費が ¥15,000 を下回るときは管理者だけ・購入額の根拠が必須（本番の checkOwnReaderPolicy と同じ・2026-11-28）
  let isAdm = false;
  if (ci.ownReader && calc.accFeeIncl < P.OWN_READER_FLOOR) { try { await practiceAdmin(); isAdm = true; } catch (_) { isAdm = false; } }
  const pol = P.checkOwnReaderPolicy({ calc, isAdmin: isAdm, basis: d.ownReaderBasis });
  if (!pol.ok) throw fail(pol.error);
  const basis = ci.ownReader ? pol.basis : "";
  const connector = ["A", "C"].includes(d.usbConnector) && !ci.ownReader ? d.usbConnector : null;
  const items = ci.ownReader ? [] : P.buildItems({ btQty: d.btQty, usbQty: d.usbQty, btExtra: d.btExtra, usbExtra: d.usbExtra, usbConnector: connector });
  const amounts = P.quoteAmounts(calc);
  const cardReaders = [];
  const bt = Number(d.btQty) || 0, usb = Number(d.usbQty) || 0, btx = Number(d.btExtra) || 0, usbx = Number(d.usbExtra) || 0;
  if (bt > 0 || btx > 0) cardReaders.push({ type: "BT", subsidyQty: bt, extraQty: btx });
  if (usb > 0 || usbx > 0) cardReaders.push({ type: "USB", subsidyQty: usb, extraQty: usbx, connector });
  return { P, calc, connector, items, amounts, cardReaders, basis };
}

async function nextQuoteNumber() {
  const year = todayJst().slice(0, 4);
  const ref = doc(db(), "_counters", `quotes_${year}`);
  const n = await runTransaction(db(), async (tx) => {
    const d = await tx.get(ref);
    const v = (d.exists() ? d.data().value : 0) + 1;
    tx.set(ref, { value: v });
    return v;
  });
  return `EST-${year}-${String(n).padStart(4, "0")}`;
}

// functions/accept-flow.js の subsidyQtyFromItems と同じ（補助対象の台数。BT 以外は USB に数える）
function subsidyQtyFromItems(items, btSku) {
  const list = Array.isArray(items) ? items : [];
  const sum = (arr) => arr.reduce((a, i) => a + (Number(i && i.subsidyQty) || 0), 0);
  return { bt: sum(list.filter((i) => i && i.sku === btSku)), usb: sum(list.filter((i) => i && i.sku !== btSku)) };
}

// ===== 電話・メールの受注確定（staffAcceptQuote）の判定。functions/accept-rules.js・accept-flow.js と同じ =====
// 本番を変えたらここも合わせる（scripts/test-practice-mode.mjs が文言の一致を一部検査する）
const STAFF_ACCEPT_CHANNELS = { phone: "電話", email: "メール", fax: "FAX", other: "その他" };
const CHANNEL_LABEL = { phone: "電話", email: "メール", fax: "FAX", other: "その他の方法" };
const PAY_LABELS = { after: "伴走支援の後にお支払い", before: "先にお支払い（前払い）" };
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
function isValidYmd(v) {
  const m = YMD.exec(String(v || ""));
  if (!m) return false;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === v;
}
function jstYmdOf(v) { // 日時 → JST の YYYY-MM-DD（"YYYY-MM-DD" の文字列はそのまま・読めなければ ""）。正本は jst-date.js
  return jstYmd(v);
}
function checkStaffAccept({ quote, siblings, kase, shipments, receivedDate, todayYmd, acceptedName, channel }) {
  const ng = (code, message) => ({ ok: false, code, message });
  if (!quote) return ng("quote_not_found", "見積もりが見つかりません");
  if (quote.status === "accepted") return ng("already_accepted", "この見積もりはすでに受注確定（お申し込み済み）です");
  if (quote.status !== "issued") return ng("not_issued", "この見積もりは受注確定にできません（発行中の見積もりではありません）");
  const myVer = Number(quote.version) || 0;
  if ((siblings || []).some((x) => x && x.id !== quote.id && (Number(x.version) || 0) > myVer)) return ng("old_version", "新しい版の見積もりがあります。最新の版で受注確定にしてください");
  if (!isValidYmd(receivedDate)) return ng("invalid_received_date", "受付日を正しく入れてください（YYYY-MM-DD）");
  if (receivedDate > todayYmd) return ng("future_received_date", "受付日が未来の日付になっています");
  const until = jstYmdOf(quote.validUntil);
  if (until && receivedDate > until) return ng("expired", `受付日（${receivedDate}）が見積もりの有効期限（${until}）を過ぎています`);
  if (!String(acceptedName || "").trim()) return ng("no_name", "申込者のお名前を入れてください");
  if (!Object.prototype.hasOwnProperty.call(STAFF_ACCEPT_CHANNELS, channel)) return ng("invalid_channel", "受付方法（電話・メール・FAX・その他）を選んでください");
  if (!kase) return ng("case_not_found", "案件が見つかりません");
  const live = (shipments || []).filter((x) => x && (x.status || "shipped") !== "canceled");
  if (live.length) {
    const pre = live.every((x) => x.status === "draft" || x.status === "requested");
    const nos = live.map((x) => x.soNumber).filter(Boolean).join("・");
    return pre
      ? ng("draft_exists", `この案件にはすでに出荷の下書き・依頼${nos ? `（${nos}）` : ""}があります。重複していないか確かめてください`)
      : ng("shipped_exists", `この案件はすでに発送済みの出荷${nos ? `（${nos}）` : ""}があります。受注確定は二重になります`);
  }
  return { ok: true };
}
// 案件の状態: 1・2 → 3／4（失注）・13（完了）→ 再申込として 3 に戻す／それ以外は据え置き（accept-flow.js caseStatusOnAccept）
function caseStatusOnAccept(status) {
  const st = Number(status) || 1;
  if (st === 4 || st === 13) return { status: 3, reopenedFrom: st };
  if (st === 1 || st === 2) return { status: 3, reopenedFrom: null };
  return { status: null, reopenedFrom: null };
}
function reopenLabel(from) {
  return Number(from) === 4 ? "再申込で再開（失注から）" : Number(from) === 13 ? "再申込で再開（完了から）" : "";
}

// ===== 倉庫画面（warehouseList ほか5つ）の共通部品（2026-10-24） =====
// 本物は functions/ の同名の Callable。W（倉庫に返す形）は warehouse-rules.js の projectForWarehouse が正本。
const WH_DONE_DAYS = 30;
const WH_REASONS = ["shortage", "address", "other"];
function whMs(t) {
  if (!t) return 0;
  if (typeof t === "number") return t;
  if (typeof t.toMillis === "function") return t.toMillis();
  if (t.seconds != null) return t.seconds * 1000;
  // projectForWarehouse は Timestamp を ISO 文字列にして返すので、文字列も読む（2026-10-24 ブラウザ検証 B3）
  if (typeof t === "string") { const ms = Date.parse(t); return Number.isFinite(ms) ? ms : 0; }
  return 0;
}
async function whLocations() {
  const snap = await getDocs(collection(db(), "locations"));
  return orderLocations(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); // 並びは本物と同じ（warehouse-rules）
}
function whDefaultLocationId(locs) { return defaultLocationIdOf(locs); }
function whShipLocation(s, defId) { return s.originLocationId || defId; }
function whWire(id, s) {
  const w = projectForWarehouse({ ...s, id });
  for (const k of ["requestedAt", "handedOverAt", "warehouseConfirmedAt", "canceledAt"]) if (w[k]) w[k] = whMs(w[k]);
  if (w.warehouseIssue && w.warehouseIssue.at) w.warehouseIssue = { ...w.warehouseIssue, at: whMs(w.warehouseIssue.at) };
  return { ...w, id };
}
async function whLoadShipment(tx, shipmentId) {
  const ref = doc(db(), "shipments", String(shipmentId || ""));
  const snap = await tx.get(ref);
  if (!snap.exists()) throw fail("この出荷は見つかりません。画面を更新してください");
  return { ref, cur: snap.data() };
}
// 練習DBの設定（最終確認を行うか・2026-11-12）
async function whSettings() {
  try { const ss = await getDoc(doc(db(), "appConfig", "settings")); return ss.exists() ? ss.data() : {}; } catch (_) { return {}; }
}
const shippedMsOf = (s) => whMs(s && (s.shippedAt || s.handedOverAt));
const shippedRecently = (s) => { const ms = shippedMsOf(s); return !!ms && Date.now() - ms <= 24 * 3600e3; };
// 発送完了の知らせの代役（本物の notifyShipDone と同じ: 1回だけ・案件の対応記録に1行・Chat は送らない）
async function whNotifyDone(shipmentId) {
  const ref = doc(db(), "shipments", String(shipmentId || ""));
  const snap = await getDoc(ref);
  if (!snap.exists()) return { notified: false, skipped: "not-found" };
  const s = snap.data();
  if (stepOf(s) !== "done") return { notified: false, skipped: "not-done" };
  if (s.shipDoneNotifiedAt) return { notified: false, skipped: "already" };
  if (!shippedRecently(s)) return { notified: false, skipped: "old" }; // 本物と同じ: 発送済にしてから24時間以内だけ
  await updateDoc(ref, { shipDoneNotifiedAt: serverTimestamp() });
  const pickup = deliveryModeOf(s) === "pickup" && s.fulfillment !== "direct";
  const packLabel = PACK_TYPES[packTypeOf(s)] || "";
  const u = me();
  await activity(s.caseId, "memo", `${pickup ? "受け渡し済" : "発送完了"}（${s.soNumber || ""}）`,
    pickup ? `${PRACTICE_NOTE}\n出荷 ${s.soNumber || ""} を受け渡しました（受け渡し日 ${s.shipDate || ""}・${u.name}）。`
      : `${PRACTICE_NOTE}\n出荷 ${s.soNumber || ""} を発送しました（発送日 ${s.shipDate || ""}・種別 ${packLabel}${s.trackingNumber ? `・問い合わせ番号 ${s.trackingNumber}` : ""}・${u.name}）。`);
  await logSent("shipDone", { shipmentId, soNumber: s.soNumber || "", to: s.requestedByEmail || "" });
  return { notified: true };
}
// 在庫を引いて発送済・受け渡し済にする（supply.js の「発送済にする」と同じ書き込み）
async function whMarkShipped(shipmentId, expectMode, extra) {
  const u = me();
  const fc = finalConfirmOn(await whSettings());
  const locs = await whLocations();
  const defId = whDefaultLocationId(locs);
  let soNumber = "", caseId = "";
  await runTransaction(db(), async (tx) => {
    const { ref, cur } = await whLoadShipment(tx, shipmentId);
    if (cur.status !== "requested") throw fail("この出荷はすでに処理されています。画面を更新してください");
    if (deliveryModeOf(cur) !== expectMode) throw fail(expectMode === "pickup" ? "この出荷は持ち出しではありません" : "この出荷は発送ではなく持ち出しです");
    if (expectMode === "pickup" && !canPickup(cur)) throw fail("直送（AB Circleから直接）の出荷は持ち出しにできません"); // 本物と同じく直送は倉庫で扱わない
    if (!canComplete(cur, { finalConfirm: fc })) throw fail(completeBlockedText(cur, { finalConfirm: fc })); // 発送準備の段だけ（本物と同じ）
    soNumber = cur.soNumber || ""; caseId = cur.caseId || "";
    const locId = whShipLocation(cur, defId);
    const need = {};
    if ((cur.fulfillment || "warehouse") !== "direct") {
      for (const i of cur.items || []) if (i && !i.nonStock && Number(i.qty) > 0 && !["support-fee", "discount"].includes(String(i.sku || ""))) need[i.sku] = (need[i.sku] || 0) + Number(i.qty);
    }
    const skus = Object.keys(need);
    const prods = {};
    for (const sku of skus) {
      prods[sku] = (await tx.get(doc(db(), "products", sku))).data() || {};
      const have = Number((prods[sku].stockByLocation || {})[locId]) || 0;
      if (have < need[sku]) throw fail(`在庫が足りません: ${prods[sku].name || sku}（いま ${have} / 必要 ${need[sku]}）`);
    }
    const locName = (locs.find((l) => l.id === locId) || {}).name || "";
    // 受注（認定パートナーから）にひも付く出荷なら、受注も「出荷済」にする（本物の warehouseComplete と同じ・2026-11-10 点検7）。
    // 読み取りは書き込みより前に済ませる（Firestore トランザクションの決まり）
    const po = cur.partnerOrderId ? await tx.get(doc(db(), "partnerOrders", String(cur.partnerOrderId))) : null;
    // 受付済・受注確定のときだけ（キャンセル済みは書き換えず、出荷に partnerOrderNote を残す・本物と同じ 2026-11-15）
    const poAct = po && po.exists() ? orderOnWarehouseDone(po.data()) : { action: "keep", note: "" };
    tx.update(ref, {
      status: "shipped", confirmedAt: serverTimestamp(),
      ...(skus.length ? { originLocationId: locId, originLocationName: locName } : {}),
      shippedBy: u.name, shippedByEmail: u.email, shippedAt: serverTimestamp(), dueRule: "net14",
      warehouseIssue: deleteField(),
      ...(poAct.note ? { partnerOrderNote: poAct.note } : {}),
      ...extra, updatedAt: serverTimestamp(),
    });
    for (const sku of skus) {
      tx.update(doc(db(), "products", sku), { stock: increment(-need[sku]), [`stockByLocation.${locId}`]: increment(-need[sku]) });
      tx.set(doc(collection(db(), "inventoryMovements")), {
        sku, delta: -need[sku], reason: "shipment", refNo: soNumber, locationId: locId, locationName: locName,
        createdAt: serverTimestamp(), userName: u.name,
      });
    }
    if (po && po.exists() && poAct.action === "set") tx.update(po.ref, { status: "shipped", updatedAt: serverTimestamp() });
  });
  return { soNumber, caseId };
}

// ===== 承諾書のサイン＝発注（staffAcceptQuote・reviseQuote の練習の代役。functions/index.js と同じ記録・2026-11-12）=====
// スイッチは練習DBの appConfig/settings.orderByConsent（見積もりカードの「練習で新しい流れを試す」で入れる）。本番の設定は読まない
async function practiceOrderOn() {
  try { const s = await getDoc(doc(db(), "appConfig", "settings")); return orderByConsentOn(s.exists() ? s.data() : {}); }
  catch (_) { return false; }
}
// 本番の acceptTxWrite（スタッフの受注）と同じ書き込み。consent があれば承諾書の印を足す
function stubAcceptWrite(tx, { q, qRef, kase, caseRef, dl, P, u, name, channel, receivedDate, payKey, preferredDate, memo, n, setCounter = true, consent = null }) {
  const cRef = doc(db(), "_counters", "shipments");
  const soNumber = `SH-${todayJst().slice(0, 4)}-${String(n).padStart(4, "0")}`;
  const now = serverTimestamp();
  const shipRef = doc(collection(db(), "shipments"));
  if (setCounter) tx.set(cRef, { value: n });
  const shipItems = shipmentItemsFromQuote(P, q);
  // 物の出荷なし（カードリーダーは事業所が自分で購入・2026-11-28）は本番の acceptTxWrite と同じく、その場で発送済（出荷なし）にする
  const noGoods = shipItems.length > 0 && shipItems.every((i) => i && i.nonStock);
  tx.set(shipRef, {
    soNumber, status: "draft", shipType: "direct", partnerEmail: "", partnerName: "", caseId: q.caseId,
    caseNumber: q.caseNumber || null, quoteId: q.id, estNo: q.estNo || "",
    company: dl.company, officeName: dl.officeName, postal: dl.postalCode, address: dl.address,
    contactName: dl.contactName, phone: dl.phone, items: shipItems,
    ...(Number(q.amounts?.pmDiscount) > 0 && q.pmDiscount && Number(q.pmDiscount.amount) === Number(q.amounts.pmDiscount) ? { pmDiscount: q.pmDiscount } : {}),
    subsidyCategory: q.plan || null, subsidyQty: subsidyQtyFromItems(q.items, P.SKU.BT),
    preferredDate: preferredDate || "", payMethod: payKey, orderNote: memo,
    shippingMethod: "manual", shippingFee: 0, shippingLabel: "", shipDate: todayJst(),
    createdAt: now, createdBy: `staff（${CHANNEL_LABEL[channel] || "その他の方法"}の申込）: ${u.email}`,
    ...(noGoods ? {
      status: "shipped", noGoods: true, deliveryMode: "ship", shippingMethod: "none", originLocationId: "", originLocationName: "",
      shippedBy: u.name || u.email, shippedByEmail: u.email, shippedAt: now, dueRule: "net14", confirmedAt: now,
      shipNotifyStatus: "skipped", shipNotifySkippedBy: u.name || u.email, shipNotifySkippedAt: now,
    } : {}),
  });
  tx.update(qRef, {
    status: "accepted", acceptedAt: now, shipmentId: shipRef.id, shipmentNo: soNumber,
    acceptedBy: name, payMethod: payKey, delivery: dl,
    acceptedVia: "staff", acceptedChannel: channel, acceptedReceivedDate: receivedDate,
    acceptedByStaff: u.email, agreedName: name, agreedPolicy: null,
    ...(consent ? { acceptedVia: "consent_paper", consentToken: consent.token } : {}),
  });
  const stp = caseStatusOnAccept(kase && kase.status);
  const cu = { updatedAt: now, shipmentId: shipRef.id, payMethod: payKey, orderedVia: "staff", orderConfirmedAt: now, orderConfirmedBy: u.email };
  if (stp.status != null) {
    cu.status = stp.status;
    // 進み具合の帯（本番の Functions と同じ）: 状態が実際に変わるときだけ
    if (Number(kase && kase.status) !== Number(stp.status)) Object.assign(cu, statusChangePatch(stp.status, now));
  }
  if (stp.reopenedFrom) Object.assign(cu, { reopenedFrom: stp.reopenedFrom, reopenedAt: now });
  if (!(kase && kase.orderedAt)) cu.orderedAt = Timestamp.fromMillis(jstMidnightMs(receivedDate));
  if (consent) Object.assign(cu, { orderConsentToken: consent.token, orderConsentAt: now, orderConsentStale: false, orderConsentStaleReason: deleteField() });
  tx.update(caseRef, cu);
  const re = reopenLabel(stp.reopenedFrom);
  const tail = (noGoods ? `出荷 ${soNumber} を物の出荷なし（カードリーダーは事業所で購入済み・伴走支援費のみ）として発送済で登録（在庫は動かさない・出荷指示は投稿しません）。次は請求書です\n` : `出荷 ${soNumber} の下書きを作成\n`) + (stp.status != null ? "" : `案件の状態は据え置き（${kase && kase.status}）\n`)
    + (preferredDate ? `ご希望日: ${preferredDate}\n` : "") + (memo ? `メモ: ${memo}\n` : "");
  tx.set(doc(collection(db(), "activities")), consent ? {
    caseId: q.caseId, type: "memo", occurredAt: now, userId: u.uid || null, userName: u.email,
    subject: `署名済みの承諾書（${ORDER_RECEIVED_VIA[consent.receivedVia] || "その他"}）を受け取り、受注確定にしました（${q.estNo || "見積"}・出荷 ${soNumber}${re ? `・${re}` : ""}）`,
    body: `署名者: ${name}\n受け取り方: ${ORDER_RECEIVED_VIA[consent.receivedVia] || "その他"}\n受け取った日: ${receivedDate}\n`
      + `承諾書: ${consent.displayNo}（条文の版 ${consent.version}・${q.estNo || ""} 第${q.version || "—"}版）\n`
      + `支払方法: ${PAY_LABELS[payKey]}\n` + tail,
    attachmentUrls: [],
  } : {
    caseId: q.caseId, type: "memo", occurredAt: now, userId: u.uid || null, userName: u.email,
    subject: `${CHANNEL_LABEL[channel] || "その他の方法"}で受けたお申し込みを受注確定にしました（${q.estNo || "見積"}・出荷 ${soNumber}${re ? `・${re}` : ""}）`,
    body: `申込者: ${name}\n受付方法: ${STAFF_ACCEPT_CHANNELS[channel]}\n受付日: ${receivedDate}\n支払方法: ${PAY_LABELS[payKey]}\n` + tail,
    attachmentUrls: [],
  });
  return { soNumber, shipRefId: shipRef.id, caseContactEmail: (kase && kase.contactEmail) || "", noGoods };
}
function newConsentToken() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function practiceReconsent(quoteId, consent) {
  const u = me();
  const q0 = await getDoc(doc(db(), "quotes", String(quoteId)));
  if (!q0.exists()) throw fail("見積もりが見つかりません");
  const sibList = await getDocs(query(collection(db(), "quotes"), where("caseId", "==", q0.data().caseId)));
  return runTransaction(db(), async (tx) => {
    const st = await tx.get(doc(db(), "appConfig", "settings"));
    if (!orderByConsentOn(st.exists() ? st.data() : {})) throw fail("承諾書で受注確定にする設定が切れています。画面を読み込み直してください");
    const qRef = doc(db(), "quotes", String(quoteId));
    const qs = await tx.get(qRef);
    const q = { id: qs.id, ...qs.data() };
    const caseRef = doc(db(), "cases", String(q.caseId));
    const cs = await tx.get(caseRef);
    const kase = cs.exists() ? cs.data() : null;
    const chk = checkOrderReconsent({ quote: q, siblings: sibList.docs.map((x) => ({ id: x.id, ...x.data() })), kase,
      signedName: consent.signedName, receivedDate: consent.receivedDate, todayYmd: todayJst() });
    if (!chk.ok) throw fail(chk.message);
    const token = newConsentToken();
    const cRef = doc(db(), "consentRequests", token);
    if ((await tx.get(cRef)).exists()) throw fail("承諾書の番号が重なりました。もう一度お試しください");
    const now = serverTimestamp();
    const name = cleanSignedName(consent.signedName).slice(0, 100);
    const rec = buildOrderConsentRecord({ document: ORDER_CONSENT_DOCUMENT, quotes: [q], groupId: q.groupId || null,
      signed: { name, method: "paper_order", receivedDate: consent.receivedDate, receivedVia: consent.receivedVia },
      retakeOf: kase.orderConsentToken });
    rec.signed.signedAt = now; rec.createdAt = now; rec.createdVia = "staffAcceptQuote（取り直し）";
    tx.set(cRef, rec);
    tx.update(qRef, { consentToken: token, consentRetakenAt: now });
    tx.update(caseRef, { orderConsentToken: token, orderConsentAt: now, orderConsentStale: false, orderConsentStaleReason: deleteField(), updatedAt: now });
    tx.set(doc(collection(db(), "activities")), {
      caseId: q.caseId, type: "memo", occurredAt: now, userId: u.uid || null, userName: u.email,
      subject: `承諾書を取り直しました（${q.estNo || "見積"} 第${Number(q.version) || "—"}版）`,
      body: `署名者: ${name}\n受け取り方: ${ORDER_RECEIVED_VIA[rec.signed.receivedVia] || "その他"}\n受け取った日: ${consent.receivedDate}\n`
        + `承諾書: ${rec.displayNo}（条文の版 ${ORDER_CONSENT_DOCUMENT.version}）\n前の承諾書: ${kase.orderConsentToken ? "あり（記録として残しています）" : "なし"}\n`
        + "出荷・受注の内容は変えていません。",
      attachmentUrls: [],
    });
    return { ok: true, reconsent: true, consentToken: token, displayNo: rec.displayNo, results: [], partial: false, errors: [], mailed: false, mailError: null };
  });
}

// まとめ見積もりに入れる・外すの材料（練習DB）。案件1件ぶん＝案件＋その案件の見積もり全版
async function practiceJoinEntry(caseId) {
  const cs = await getDoc(doc(db(), "cases", String(caseId)));
  if (!cs.exists()) return null;
  const k = cs.data();
  const qs = await getDocs(query(collection(db(), "quotes"), where("caseId", "==", cs.id)));
  return { caseId: cs.id, corpName: k.corpName || "", officeName: k.officeName || "", caseNumber: k.caseNumber || "",
    quoteGroupId: k.quoteGroupId || "", latestQuoteId: k.latestQuoteId || "", quotes: qs.docs.map((d) => ({ _id: d.id, ...d.data() })) };
}
async function practiceJoinMembers(groupId, excludeCaseId) {
  const ids = new Set();
  (await getDocs(query(collection(db(), "cases"), where("quoteGroupId", "==", groupId)))).docs.forEach((d) => ids.add(d.id));
  (await getDocs(query(collection(db(), "quotes"), where("groupId", "==", groupId)))).docs.forEach((d) => { if (d.data().caseId) ids.add(d.data().caseId); });
  ids.delete(excludeCaseId);
  const out = [];
  for (const id of ids) { const e = await practiceJoinEntry(id); if (e && joinGroupOf(e).id === groupId) out.push(e); }
  return out;
}

export const PRACTICE_STUBS = {
  ...TRAINER_PRACTICE_STUBS, // trainerSaveCriteria・trainerRecordTalk・trainerCourseSubmit・trainerCertify・trainerRevoke
  // AI アシスタント（Vertex AI）は動かさない
  async aiAssist({ task }) {
    showPracticeNotice("AIアシスタントは練習中は動きません");
    return { task, text: "（練習モード）AIアシスタントは練習中は動かしません。\n本番では、ここに案件の内容から作った文章（要約・返信の下書きなど）が表示されます。内容を確かめてから使ってください。" };
  },

  // 案件からのメール送信（承諾書の依頼・事前資料の送付もこれを使う）
  async sendCaseEmail({ to, subject, body, caseId }) {
    if (!isMail(to)) throw fail("宛先メールアドレスが不正です");
    await activity(caseId, "gmail_sent", `メール送信: ${subject || ""}`, `${PRACTICE_NOTE}\n宛先: ${to}\n\n${body || ""}`);
    if (caseId) await updateDoc(doc(db(), "cases", caseId), { updatedAt: serverTimestamp() });
    await logSent("caseEmail", { to, subject: subject || "", caseId: caseId || null });
    showPracticeNotice(`メールは送っていません（宛先 ${to}）。送ったことにして記録しました`);
    return { ok: true, id: "practice" };
  },

  // 仕入先（AB Circle）への発注メール
  async sendSupplierOrder({ to, cc, subject, poId }) {
    if (poId) {
      const now = serverTimestamp();
      await updateDoc(doc(db(), "purchaseOrders", poId), { status: "sent", emailedTo: to || "", emailedCc: cc || "", emailedAt: now, confirmedAt: now });
    }
    await logSent("supplierOrder", { to: to || "", subject: subject || "", poId: poId || null });
    showPracticeNotice("仕入先への発注メールは送っていません。送ったことにして記録しました");
    return { ok: true, id: "practice" };
  },

  // 認定パートナー・請求先へのメール（請求書・領収証・督促・発注案内）
  async sendPartnerMail({ to, subject, shipmentId, kind }) {
    if (shipmentId) {
      const day = todayJst();
      const k = kind || "mail";
      const update = { mailLog: arrayUnion({ kind: k, to: to || "", subject: subject || "", sentAt: day, sentBy: me().email }), updatedAt: serverTimestamp() };
      if (k === "dunning") { update.dunningSentAt = day; update.dunningCount = increment(1); }
      if (k === "invoice") { update.invoiceMailedAt = day; update.invoiceMailedTo = to || ""; }
      if (k === "receipt") { update.receiptMailedAt = day; update.receiptMailedTo = to || ""; }
      await updateDoc(doc(db(), "shipments", shipmentId), update);
    }
    await logSent("partnerMail", { to: to || "", subject: subject || "", kind: kind || "mail", shipmentId: shipmentId || null });
    showPracticeNotice(`メールは送っていません（宛先 ${to || "—"}）。送ったことにして記録しました`);
    return { ok: true, id: "practice" };
  },

  // 経理への請求書発行の報告（メール＋Chat）。請求書PDFは保存しない
  // 本物と同じく、報告先（練習DBの設定）が無ければ断る。練習DBには報告先を写さないので、画面にはボタン自体が出ない（2026-11-30）
  async reportInvoiceToAccounting({ shipmentId, invNo, amountText }) {
    if (!shipmentId) throw fail("shipmentId は必須です");
    let st = {};
    try { const ss = await getDoc(doc(db(), "appConfig", "settings")); st = ss.exists() ? ss.data() : {}; } catch (_) { /* 読めなければ報告先なし */ }
    if (!accountingReportDestOf(st).ready) throw fail(ACCOUNTING_MONTHLY_NOTE);
    const day = todayJst();
    const email = me().email;
    await updateDoc(doc(db(), "shipments", shipmentId), {
      accountingReportedAt: day, accountingReportedBy: email, accountingReportCount: increment(1),
      accountingReportLog: arrayUnion({ reportedAt: day, reportedBy: email, mailed: true, mailedTo: "（練習）", posted: true, invNo: invNo || "", amountText: amountText || "" }),
      updatedAt: serverTimestamp(),
    });
    await logSent("accountingReport", { shipmentId, invNo: invNo || "", amountText: amountText || "" });
    showPracticeNotice("経理へのメール・Chat は送っていません。報告したことにして記録しました");
    return { mailed: true, posted: true, warnings: [] };
  },

  // 出荷指示の Chat 投稿
  async notifyShipment({ shipmentId, resend }) {
    const ref = doc(db(), "shipments", shipmentId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return { posted: false, reason: "not-found" };
    const s = snap.data();
    // 本番（functions/index.js の NOTIFY_STATUSES）と同じ: 依頼済（requested）以降が対象。下書き・キャンセルは止める（2026-10-21 出荷の二段階化）
    if (!["requested", "shipped", "invoiced", "paid"].includes(s.status)) throw fail("出荷を依頼していない出荷（下書き・キャンセル）は投稿できません");
    if (s.shipNotifiedAt && !resend) return { posted: false, reason: "already" };
    // 依頼の必須項目（本物と同じ: 依頼したばかりの出荷で欠けていれば下書きへ戻して止める・2026-11-12）
    if (!resend && s.status === "requested" && !s.shipNotifiedAt && isNewFlow(s)) {
      const missing = requestMissing(s);
      if (missing.length) {
        await updateDoc(ref, { status: "draft", requestRejectedAt: serverTimestamp(), requestRejectedMissing: missing,
          requestRevertedAt: serverTimestamp(), requestRevertedBy: "（必須項目の確認）" });
        throw fail(`${requestMissingText(missing)}。下書きに戻しました。直してから依頼し直してください`);
      }
    }
    const u = me();
    const now = serverTimestamp();
    await updateDoc(ref, {
      shipNotifiedAt: now, shipNotifiedBy: u.name, shipNotifiedByEmail: u.email,
      shipNotifyStatus: "posted", shipNotifyError: deleteField(), shipNotifyAttemptAt: now, shipNotifyLockAt: null,
      shipNotifyCount: increment(1),
    });
    await activity(s.caseId, "memo", `出荷指示: 投稿しました${resend ? "（再送）" : ""}（${s.soNumber || ""}）`,
      `${PRACTICE_NOTE}\n出荷指示の投稿先へ、出荷 ${s.soNumber || ""} の指示を投稿したことにしました（投稿者: ${u.name}）。`);
    await logSent("shipNotice", { shipmentId, soNumber: s.soNumber || "", resend: !!resend });
    showPracticeNotice("出荷指示の Chat は投稿していません。投稿したことにして記録しました");
    return { posted: true, resent: !!resend };
  },

  // 設定画面の「テスト送信」
  async testChatNotify({ kind }) {
    showPracticeNotice(`Chat のテスト送信（${kind || "crm"}）は送っていません`);
    return { ok: true };
  },

  // 見積書PDFの再送
  async resendQuoteMail({ quoteId, to: toOverride, dryRun, flow }) {
    const ref = doc(db(), "quotes", String(quoteId));
    const snap = await getDoc(ref);
    if (!snap.exists()) throw fail("見積もりが見つかりません");
    const q = snap.data();
    if (sendBlockOf(q)) throw fail(sendBlockMessage(q)); // 本物と同じ: 本送信も dryRun の下見も断る（2026-12-17）
    // 送付前の確認の「詳細を見る」（2026-12-13 U8）: 本物と同じく、送らない・記録を書かない。件名・宛先は本物と同じ決まり。
    // 本文の全文は本番のサーバーだけが作るので、練習では要点だけを出す
    if (dryRun === true) {
      const pdfFlow = flow === "pdf";
      const to = String((pdfFlow ? q.contactEmail : (toOverride || q.contactEmail)) || "").trim();
      if (!isMail(to)) throw fail("宛先メールアドレスが不正です");
      const subject = `${!pdfFlow && q.mailedAt ? "【再送】" : ""}【NPO法人タダカヨ】お見積書（${q.estNo}）をお送りします`;
      return { dryRun: true, flow: pdfFlow ? "pdf" : "resend", to, cc: "kjk-staff@tadakayo.jp", subject, attachmentName: `${q.estNo}.pdf`, alreadyMailed: !!q.mailedAt,
        text: `${PRACTICE_NOTE}\n（練習では本文の全文は出しません。本番では、ここに実際に送る本文がそのまま出ます）\n\n見積番号: ${q.estNo}（第${q.version}版）\nプラン: ${q.planLabel || ""}` };
    }
    if (!q.pdfPath) throw fail("この見積もりのPDFは保存されていません（見積書の画面で「PDFを保存」してから再送してください）");
    const to = String(toOverride || q.contactEmail || "").trim();
    if (!isMail(to)) throw fail("宛先メールアドレスが不正です");
    const now = serverTimestamp();
    await updateDoc(ref, { mailedAt: now, mailedTo: to, mailError: null });
    await activity(q.caseId, "gmail_sent", `メール送信: 【再送】お見積書（${q.estNo}）`, `${PRACTICE_NOTE}\n宛先: ${to}（見積書PDF添付）`, [], await quoteMark("quote_staff_resend", q.caseId));
    await updateDoc(doc(db(), "cases", q.caseId), { updatedAt: now });
    await logSent("quoteResend", { to, quoteId, estNo: q.estNo || "" });
    showPracticeNotice(`見積書のメールは送っていません（宛先 ${to}）。送ったことにして記録しました`);
    return { ok: true, id: "practice" };
  },

  // 見積書PDFの保存・送付（quote-print.html）。PDFは保存しない（練習の印として pdfPath だけ付ける）
  async saveQuotePdf({ quoteId, mail }) {
    const ref = doc(db(), "quotes", String(quoteId));
    const snap = await getDoc(ref);
    if (!snap.exists()) throw fail("見積もりが見つかりません");
    const q = snap.data();
    const path = "(practice)";
    const wantsMail = mail !== false;
    if (wantsMail && sendBlockOf(q)) { // 本物と同じ: PDFは保存して、メールは送らない（古い版 superseded が先・期限切れ expired・2026-12-17）
      await updateDoc(ref, { pdfPath: path, pdfUrl: null });
      return { ok: true, status: sendBlockOf(q), code: sendBlockOf(q), message: sendBlockMessage(q), pdfUrl: null, mailed: false };
    }
    if (wantsMail && q.mailedAt) {
      await updateDoc(ref, { pdfPath: path, pdfUrl: null });
      return { ok: true, status: "already", pdfUrl: null, mailed: false };
    }
    if (wantsMail && isMail(q.contactEmail)) {
      const now = serverTimestamp();
      await updateDoc(ref, { pdfPath: path, pdfUrl: null, mailedAt: now, mailedTo: q.contactEmail, mailError: null });
      await activity(q.caseId, "gmail_sent", `メール送信: お見積書（${q.estNo}）`, `${PRACTICE_NOTE}\n宛先: ${q.contactEmail}（見積書PDF添付・スタッフ送付）`, [], await quoteMark("quote_staff_pdf", q.caseId));
      await logSent("quotePdf", { to: q.contactEmail, quoteId, estNo: q.estNo || "" });
      showPracticeNotice(`見積書のPDFは保存せず、メールも送っていません（宛先 ${q.contactEmail}）`);
      return { ok: true, status: "ok", pdfUrl: null, mailed: true };
    }
    await updateDoc(ref, { pdfPath: path, pdfUrl: null });
    showPracticeNotice("見積書のPDFは保存していません（保存したことにしました）");
    return { ok: true, status: "ok", pdfUrl: null, mailed: false };
  },

  // スタッフが最初の見積もりを作る（functions/index.js の staffCreateQuote と同じ記録）
  async staffCreateQuote(d) {
    const { caseId, plan, note, sendMail } = d;
    if (!caseId) throw fail("caseId は必須です");
    const planKey = ["houmon", "kyojyu", "other"].includes(plan) ? plan : null;
    if (!planKey) throw fail("プランの指定が不正です");
    const caseSnap = await getDoc(doc(db(), "cases", String(caseId)));
    if (!caseSnap.exists()) throw fail("案件が見つかりません");
    const kase = { id: caseSnap.id, ...caseSnap.data() };
    const { calc, connector, items, amounts, cardReaders, basis } = await quoteCalc(planKey, d);

    const sib = await getDocs(query(collection(db(), "quotes"), where("caseId", "==", kase.id)));
    const siblings = sib.docs.map((x) => ({ id: x.id, ...x.data() })).sort((a, b) => (b.version || 0) - (a.version || 0));
    const latest = siblings[0] || null;
    if (siblings.some((s) => s.status === "accepted")) {
      throw fail("この案件は申し込み済みの見積もりがあります。見積もりカードの「内容を変更する」から改版してください。");
    }
    let office = null;
    if (kase.officeId) { const od = await getDoc(doc(db(), "offices", kase.officeId)); if (od.exists()) office = od.data(); }
    const corpName = kase.corpName || office?.corpName || "";
    const officeName = kase.officeName || office?.officeName || "";
    const contactEmail = kase.contactEmail || "", contactName = kase.contactName || "";
    const u = me();
    const now = serverTimestamp();
    const estNo = latest?.estNo || await nextQuoteNumber();
    const version = (latest?.version || 0) + 1;
    const gf = carryGroupFields(kase.quoteGroupId, latest);
    const quoteRef = doc(collection(db(), "quotes"));
    const b = writeBatch(db());
    for (const s of siblings) if (s.status === "issued") b.update(doc(db(), "quotes", s.id), { status: "superseded", supersededAt: now });
    b.set(quoteRef, {
      caseId: kase.id, officeId: kase.officeId || null, caseNumber: kase.caseNumber || null,
      estNo, version, plan: planKey, planLabel: calc.plan.label, items, amounts,
      status: "issued", supersedes: latest ? latest.id : null,
      validUntil: daysFromNow(30), createdVia: "staff", createdBy: u.email, createdAt: now,
      contactEmail, contactName, officeName, corpName,
      accessToken: newToken(), pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null,
      note: String(note || "").slice(0, 1000),
      ...(basis ? { ownReaderBasis: basis } : {}),
      ...(gf || {}), // まとめ見積もりの一員なら新しい版もそのまとめに残す（本番の staffCreateQuote と同じ・U9b）
    });
    const caseUpdate = {
      latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now,
      subsidyPlan: calc.plan.label, cardReaders, subsidyCategory: planKey,
      expectedSubsidyAmount: calc.grantAmt, totalAmount: calc.totalIncl,
      specialDiscount: calc.discount, selfPay: calc.selfPay,
      ownReaderBasis: basis ? basis : deleteField(),
      ...(gf && gf.groupId !== kase.quoteGroupId ? { quoteGroupId: gf.groupId } : {}),
    };
    if (Number(kase.status) === 1) { caseUpdate.status = 2; Object.assign(caseUpdate, statusChangePatch(2, now)); } // 新規受信 → 確認中（本番と同じ・進み具合の帯の2項目も）
    b.update(doc(db(), "cases", kase.id), caseUpdate);
    b.set(doc(collection(db(), "activities")), {
      caseId: kase.id, type: "memo", occurredAt: now, userId: u.uid, userName: u.email,
      subject: `見積もりを作成（${estNo}・v${version}・スタッフ）`,
      body: `プラン: ${calc.plan.label}\n構成: ${calc.ownReaderIncl > 0 ? `カードリーダーは事業所が自分で購入（${yen(calc.ownReaderIncl)}・税込）・伴走支援費のみ ${yen(calc.accFeeIncl)}` : cardReaders.map((cr) => `${cr.type}×${cr.subsidyQty + cr.extraQty}台`).join(", ") + (ci.noAccompany ? "（伴走支援費なし・カードリーダーのみ）" : "")}${connector ? `（USB ${connector === "C" ? "Type-C" : "Type-A"}）` : ""}\n合計（税込）: ${yen(calc.totalIncl)}／自己負担: ${yen(calc.selfPay)}`
        + (basis ? `\n購入額の根拠: ${basis}` : "")
        + (note ? `\nメモ: ${String(note).trim()}` : ""),
      attachmentUrls: [],
    });
    await b.commit();
    let mailed = false;
    if (sendMail && isMail(contactEmail)) {
      await updateDoc(quoteRef, { noticeMailedAt: serverTimestamp(), noticeMailedTo: contactEmail });
      await activity(kase.id, "gmail_sent", `メール送信: お見積り内容のご案内（${estNo} v${version}）`, `${PRACTICE_NOTE}\n宛先: ${contactEmail}`, [], await quoteMark("quote_staff_notice", kase.id));
      await logSent("quoteNotice", { to: contactEmail, estNo, version });
      mailed = true;
    }
    showPracticeNotice(mailed ? `見積もりを作りました。案内メールは送っていません（宛先 ${contactEmail}）` : "見積もりを作りました（練習用のデータです）");
    return { ok: true, quoteId: quoteRef.id, estNo, version, totalIncl: calc.totalIncl, mailed };
  },

  // 1件ずつ作った見積もりを「まとめ見積もり」に入れる（functions/index.js の staffJoinQuoteGroup と同じ記録。版・金額・メールには触れない）
  async staffJoinQuoteGroup({ baseCaseId, caseIds }) {
    if (!baseCaseId || typeof baseCaseId !== "string") throw fail("baseCaseId は必須です");
    if (!Array.isArray(caseIds) || !caseIds.length) throw fail("まとめに入れる案件を選んでください");
    const ids = [...new Set(caseIds)].filter((x) => x !== baseCaseId);
    if (!ids.length) throw fail("まとめに入れる案件を選んでください");
    if (ids.length >= JOIN_MAX) throw fail(JOIN_TOO_MANY);
    const base = await practiceJoinEntry(baseCaseId);
    if (!base) throw fail("案件が見つかりません");
    const cands = [];
    for (const id of ids) cands.push((await practiceJoinEntry(id)) || { caseId: id, quotes: [] });
    const baseG = joinGroupOf(base);
    const mates = baseG.id ? await practiceJoinMembers(baseG.id, baseCaseId) : [];
    const chk = checkJoinCandidates({ base, candidates: cands, members: mates, nowMs: Date.now() });
    if (!chk.ok) throw fail(chk.message);
    const groupId = baseG.id || newToken();
    const byId = new Map([[base.caseId, base], ...mates.map((m) => [m.caseId, m]), ...cands.map((c) => [c.caseId, c])]);
    const row = (e) => { const l = joinPickLatest(e); return l ? { caseId: e.caseId, quoteId: l._id, groupIndex: l.groupIndex } : null; };
    const plan = planGroupAssignment([base, ...mates.filter((m) => joinIsStamped(m, groupId))].map(row).filter(Boolean), chk.joinIds.map((id) => row(byId.get(id))));
    const newlyJoined = [...(baseG.id ? [] : [base.caseId]), ...chk.joinIds];
    const names = plan.map((p) => ({ caseId: p.caseId, name: byId.get(p.caseId).officeName || `案件${byId.get(p.caseId).caseNumber || ""}` }));
    const u = me();
    const now = serverTimestamp();
    const b = writeBatch(db());
    for (const p of plan) {
      b.update(doc(db(), "quotes", p.quoteId), { groupId, groupIndex: p.groupIndex, groupSize: p.groupSize });
      const isNew = newlyJoined.includes(p.caseId);
      if (isNew) b.update(doc(db(), "cases", p.caseId), { quoteGroupId: groupId, updatedAt: now });
      else if (byId.get(p.caseId).quoteGroupId !== groupId) b.update(doc(db(), "cases", p.caseId), { quoteGroupId: groupId });
    }
    for (const cid of newlyJoined) {
      b.set(doc(collection(db(), "activities")), {
        caseId: cid, type: "memo", occurredAt: now, userId: u.uid, userName: u.email,
        subject: "まとめ見積もりに入れました",
        body: `同じ法人の ${plan.length} 事業所を1つのまとめ見積もりにしました（ほかの事業所: ${names.filter((n) => n.caseId !== cid).map((n) => n.name).join("、")}）。\n見積もりの版・金額は変わりません。メールは送っていません。`,
        attachmentUrls: [],
      });
    }
    await b.commit();
    showPracticeNotice("まとめ見積もりに入れました（練習用のデータです。メールは送っていません）");
    return { ok: true, groupId, size: plan.length, joined: newlyJoined, skipped: chk.results.filter((r) => !r.ok).map((r) => ({ caseId: r.caseId, reason: r.reason })) };
  },

  // 同じ法人の事業所の見積もりをまとめて作る（functions/index.js の staffCreateQuoteGroup と同じ記録。メールは送らない）
  // 本番は1つのトランザクション。練習DBは、先に全部確かめてから1つの batch で書く（途中で失敗したら何も書かない）
  async staffCreateQuoteGroup({ baseCaseId, entries }) {
    if (!baseCaseId || typeof baseCaseId !== "string") throw fail("baseCaseId は必須です");
    if (!Array.isArray(entries) || entries.length < 2) throw fail("まとめて作る事業所を2つ以上選んでください");
    if (entries.length > JOIN_MAX) throw fail(JOIN_TOO_MANY);
    const ids = entries.map((e) => e && e.caseId);
    if (ids.some((x) => !x || typeof x !== "string") || new Set(ids).size !== ids.length) throw fail("entries の caseId が不正です");
    if (!ids.includes(baseCaseId)) throw fail("いま開いている案件も、まとめて作る事業所に含めてください");
    if (entries.some((e) => e.ownReader || e.noAccompany)) throw fail("まとめて作る画面では、事業所が購入（0台）・伴走支援費なしの見積もりは作れません");
    const bundles = new Map();
    for (const id of ids) {
      const en = await practiceJoinEntry(id);
      if (!en) throw fail(`案件が見つかりません（${id}）`);
      const ks = await getDoc(doc(db(), "cases", id));
      const sib = en.quotes.map((q) => ({ id: q._id, ...q })).sort((a, b) => (b.version || 0) - (a.version || 0));
      bundles.set(id, { en: { ...en, archived: !!ks.data().archived, quotes: sib }, kase: { id, ...ks.data() }, siblings: sib });
    }
    const base = bundles.get(baseCaseId).en;
    const baseG = joinGroupOf(base);
    const mates = baseG.id ? await practiceJoinMembers(baseG.id, baseCaseId) : [];
    const labelOf = (id) => (bundles.get(id) ? bundles.get(id).en.officeName : (mates.find((m) => m.caseId === id) || {}).officeName) || id;
    const chk = checkCreateCandidates({ base, candidates: ids.map((id) => bundles.get(id).en), members: mates });
    if (!chk.baseOk) throw fail(`この案件ではまとめて作れません（${chk.baseReason}）`);
    const bad = chk.results.filter((r) => !r.ok);
    if (bad.length) throw fail(`まとめて作れない事業所があります（${bad.map((r) => `${labelOf(r.caseId)}: ${r.reason}`).join("／")}）`);
    if (groupSizeAfterCreate({ base, members: mates, entryIds: ids }) > JOIN_MAX) throw fail(JOIN_TOO_MANY);
    const calcs = new Map();
    for (const e of entries) {
      try { calcs.set(e.caseId, await quoteCalc(["houmon", "kyojyu", "other"].includes(e.plan) ? e.plan : "", e)); }
      catch (err) { throw fail(`${labelOf(e.caseId)}: ${err.message}`); }
    }
    const groupId = baseG.id || newToken();
    const row = (en) => { const l = joinPickLatest(en); return l ? { caseId: en.caseId, quoteId: l._id || l.id, groupIndex: l.groupIndex } : null; };
    const plan = planCreateAssignment(baseG.id ? [base, ...mates].filter((en) => joinIsStamped(en, baseG.id)).map(row).filter(Boolean) : [], ids);
    const planOf = new Map(plan.map((p) => [p.caseId, p]));
    const u = me();
    const now = serverTimestamp();
    const b = writeBatch(db());
    const quotes = [];
    for (const e of entries) {
      const { kase, siblings } = bundles.get(e.caseId);
      const { calc, connector, items, amounts, cardReaders } = calcs.get(e.caseId);
      const latest = siblings[0] || null;
      const estNo = latest?.estNo || await nextQuoteNumber();
      const version = (latest?.version || 0) + 1;
      const p = planOf.get(e.caseId);
      const quoteRef = doc(collection(db(), "quotes"));
      for (const s of siblings) if (s.status === "issued") b.update(doc(db(), "quotes", s.id), { status: "superseded", supersededAt: now });
      b.set(quoteRef, {
        caseId: kase.id, officeId: kase.officeId || null, caseNumber: kase.caseNumber || null,
        estNo, version, plan: e.plan, planLabel: calc.plan.label, items, amounts, status: "issued", supersedes: latest ? latest.id : null,
        validUntil: daysFromNow(30), createdVia: "staff", createdBy: u.email, createdAt: now,
        contactEmail: kase.contactEmail || "", contactName: kase.contactName || "", officeName: kase.officeName || "", corpName: kase.corpName || "",
        accessToken: newToken(), pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null, note: String(e.note || "").slice(0, 1000),
        groupId, groupIndex: p.groupIndex, groupSize: p.groupSize,
      });
      const caseUpdate = {
        latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now, subsidyPlan: calc.plan.label, cardReaders, subsidyCategory: e.plan,
        expectedSubsidyAmount: calc.grantAmt, totalAmount: calc.totalIncl, specialDiscount: calc.discount, selfPay: calc.selfPay,
        ownReaderBasis: deleteField(), ...(kase.quoteGroupId !== groupId ? { quoteGroupId: groupId } : {}),
      };
      if (Number(kase.status) === 1) { caseUpdate.status = 2; Object.assign(caseUpdate, statusChangePatch(2, now)); }
      b.update(doc(db(), "cases", kase.id), caseUpdate);
      b.set(doc(collection(db(), "activities")), {
        caseId: kase.id, type: "memo", occurredAt: now, userId: u.uid, userName: u.email,
        subject: `見積もりを作成（${estNo}・v${version}・スタッフ）`,
        body: `プラン: ${calc.plan.label}\n構成: ${cardReaders.map((cr) => `${cr.type}×${cr.subsidyQty + cr.extraQty}台`).join(", ")}${connector ? `（USB ${connector === "C" ? "Type-C" : "Type-A"}）` : ""}\n合計（税込）: ${yen(calc.totalIncl)}／自己負担: ${yen(calc.selfPay)}`
          + (e.note ? `\nメモ: ${String(e.note).trim()}` : "")
          + `\nまとめ見積もり（同じ法人の ${plan.length} 事業所）の1件として作成しました（ほかの事業所: ${plan.filter((x) => x.caseId !== e.caseId).map((x) => labelOf(x.caseId)).join("、")}）。メールは送っていません。`,
        attachmentUrls: [],
      });
      quotes.push({ caseId: e.caseId, quoteId: quoteRef.id, estNo, version, totalIncl: calc.totalIncl });
    }
    for (const m of [base, ...mates]) {
      if (ids.includes(m.caseId)) continue;
      const l = joinPickLatest(m), p = planOf.get(m.caseId);
      if (!l || !p) continue;
      if (l.groupId !== groupId || l.status === "accepted") continue; // 印が欠けている事業所・申し込み済みの版には書かない
      b.update(doc(db(), "quotes", l._id || l.id), { groupId, groupIndex: p.groupIndex, groupSize: p.groupSize });
      if (m.quoteGroupId !== groupId) b.update(doc(db(), "cases", m.caseId), { quoteGroupId: groupId });
    }
    await b.commit();
    showPracticeNotice("まとめ見積もりを作りました（練習用のデータです。メールは送っていません）");
    return { ok: true, groupId, size: plan.length, quotes };
  },

  // 合計見積書から、まとめて事業所へ送付（functions/index.js の staffSendQuoteGroupMail と同じ判定・同じ記録。メール・PDF保存は動かさない・2026-12-13 U9c）
  async staffSendQuoteGroupMail({ groupId, to, pdfs, part, parts, dryRun }) {
    if (!groupId || typeof groupId !== "string") throw fail("groupId は必須です");
    if (!Array.isArray(pdfs) || !pdfs.length) throw fail("送る見積書を指定してください");
    const pt = part == null ? 1 : Number(part), pts = parts == null ? 1 : Number(parts);
    const entries = await practiceJoinMembers(groupId, "");
    if (!entries.length) throw fail("まとめ見積もりが見つかりません");
    const members = [];
    for (const e of entries) {
      const l = joinPickLatest(e);
      const ks = await getDoc(doc(db(), "cases", e.caseId));
      members.push({ caseId: e.caseId, officeName: e.officeName, groupIndex: l ? l.groupIndex : null,
        contactEmail: (ks.exists() && ks.data().contactEmail) || "", quote: l ? { ...l, id: l._id || l.id } : null });
    }
    const chk = sendCheckRequest({ members, quoteIds: pdfs.map((p) => p.quoteId), to });
    if (!chk.ok) throw fail(chk.reason);
    const included = chk.offices.map((o) => o.quote);
    const resend = sendIsResend(included);
    const subject = sendGroupSubject({ count: included.length, part: pt, parts: pts, resend });
    const names = [...included.map((q) => `${q.estNo}.pdf`)];
    if (dryRun === true) {
      return { dryRun: true, to: chk.to, cc: "kjk-staff@tadakayo.jp", subject, attachmentNames: [...names, "（合計見積書）.pdf"], part: pt, parts: pts, alreadyMailed: resend,
        text: `${PRACTICE_NOTE}\n（練習では本文の全文は出しません。本番では、ここに実際に送る本文がそのまま出ます）\n\n${included.map((q) => `・${q.estNo}（${q.officeName || ""}） 合計 ${yen(q.amounts?.totalIncl)}`).join("\n")}` };
    }
    const now = serverTimestamp();
    for (const q of included) {
      await updateDoc(doc(db(), "quotes", q.id), { pdfPath: "(practice)", pdfUrl: null, mailedAt: now, mailedTo: chk.to, mailError: null });
      await activity(q.caseId, "gmail_sent", `メール送信: ${subject}`, `${PRACTICE_NOTE}\n宛先: ${chk.to}（見積書PDF・合計見積書PDF添付・スタッフ送付・まとめて${included.length}事業所分${pts > 1 ? `・${pt}/${pts}通目` : ""}）`, [], await quoteMark("quote_staff_group", q.caseId));
      await updateDoc(doc(db(), "cases", q.caseId), { updatedAt: now });
    }
    await logSent("quoteGroupSend", { to: chk.to, groupId, estNos: included.map((q) => q.estNo || ""), part: pt, parts: pts });
    showPracticeNotice(`まとめ見積書のメールは送っていません（宛先 ${chk.to}・${included.length}事業所分）。送ったことにして記録しました`);
    return { ok: true, id: "practice", to: chk.to, subject, count: included.length, part: pt, parts: pts };
  },

  // まとめ見積もりから外す（functions/index.js の staffLeaveQuoteGroup と同じ記録）
  async staffLeaveQuoteGroup({ caseId }) {
    if (!caseId || typeof caseId !== "string") throw fail("caseId は必須です");
    const self = await practiceJoinEntry(caseId);
    if (!self) throw fail("案件が見つかりません");
    const g = joinGroupOf(self);
    if (!g.id) throw fail("この案件はまとめに入っていません");
    const mates = await practiceJoinMembers(g.id, caseId);
    const st = canLeaveState(self, mates);
    if (!st.ok) throw fail(st.reason);
    const row = (e) => { const l = joinPickLatest(e); return l ? { caseId: e.caseId, quoteId: l._id, groupIndex: l.groupIndex } : null; };
    const plan = planLeave([self, ...mates.filter((m) => joinIsStamped(m, g.id))].map(row).filter(Boolean), caseId);
    if (!plan.ok) throw fail(plan.message);
    const byId = new Map([[self.caseId, self], ...mates.map((m) => [m.caseId, m])]);
    const u = me();
    const now = serverTimestamp();
    const b = writeBatch(db());
    const clearAll = (e) => { for (const q of e.quotes) if (q.groupId === g.id) b.update(doc(db(), "quotes", q._id), { groupId: deleteField(), groupIndex: deleteField(), groupSize: deleteField() }); };
    clearAll(self);
    b.update(doc(db(), "cases", caseId), { quoteGroupId: deleteField(), updatedAt: now });
    const nameOf = (e) => e.officeName || `案件${e.caseNumber || ""}`;
    b.set(doc(collection(db(), "activities")), {
      caseId, type: "memo", occurredAt: now, userId: u.uid, userName: u.email, subject: "まとめ見積もりから外しました",
      body: `この事業所をまとめ見積もりから外しました。見積もりの版・金額は変わりません。メールは送っていません。${plan.dissolve ? "\n残りが1事業所になったため、まとめ見積もりはなくなりました。" : ""}`,
      attachmentUrls: [],
    });
    if (plan.dissolve) {
      for (const r of plan.remaining) {
        clearAll(byId.get(r.caseId));
        b.update(doc(db(), "cases", r.caseId), { quoteGroupId: deleteField() });
        b.set(doc(collection(db(), "activities")), {
          caseId: r.caseId, type: "memo", occurredAt: now, userId: u.uid, userName: u.email, subject: "まとめ見積もりをなくしました",
          body: `「${nameOf(self)}」が外れて1事業所だけになったため、まとめ見積もりをなくしました。見積もりの版・金額は変わりません。`, attachmentUrls: [],
        });
      }
      for (const m of mates) if (!joinIsStamped(m, g.id) && m.quoteGroupId === g.id) b.update(doc(db(), "cases", m.caseId), { quoteGroupId: deleteField() }); // 印が欠けていた事業所の案件側も消す
    } else {
      for (const r of plan.remaining) b.update(doc(db(), "quotes", r.quoteId), { groupIndex: r.groupIndex, groupSize: r.groupSize });
    }
    await b.commit();
    showPracticeNotice("まとめ見積もりから外しました（練習用のデータです）");
    return { ok: true, dissolved: plan.dissolve, remaining: plan.remaining.map((r) => r.caseId) };
  },

  // 見積もりの改版（functions/index.js の reviseQuote と同じ記録）
  async reviseQuote(d) {
    const { quoteId, plan, reason, sendMail } = d;
    if (!quoteId) throw fail("quoteId は必須です");
    if (!reason || !String(reason).trim()) throw fail("変更の理由をご入力ください（あとから経緯を追えるようにするためです）");
    const baseSnap = await getDoc(doc(db(), "quotes", String(quoteId)));
    if (!baseSnap.exists()) throw fail("見積もりが見つかりません");
    const base = { id: baseSnap.id, ...baseSnap.data() };
    const planKey = ["houmon", "kyojyu", "other"].includes(plan) ? plan : base.plan;
    const { P, calc, items, amounts, cardReaders, basis } = await quoteCalc(planKey, d);

    let shipmentId = base.shipmentId || null, shipStatus = null, shipPm = 0;
    if (shipmentId) {
      const sh = await getDoc(doc(db(), "shipments", shipmentId));
      shipStatus = sh.exists() ? (sh.data().status || null) : null;
      shipPm = sh.exists() ? PM.pmAmountOfItems(sh.data().items) : 0; // 下書きの出荷に入っている値引き（本番の quoteVersionContext と同じ）
      // 依頼済（requested）も止める（本番の reviseQuote と同じ・2026-10-21 出荷の二段階化）
      if (sh.exists() && shipStatus === "requested") {
        throw fail(`この見積もりの出荷（${sh.data().soNumber}）はすでに出荷を依頼済みです（出荷指示を投稿済み）。見積もりを作り直すときは、先に供給管理の出荷一覧の行の「その他」→「依頼を取り消す」（下書きへ戻す）をしてから、もう一度やり直してください。倉庫への取り消しの連絡もお願いします。`);
      }
      if (sh.exists() && shipStatus !== "draft") {
        throw fail(`この見積もりの出荷（${sh.data().soNumber}）はすでに「${shipStatus}」です。見積もりの作り直しではなく、供給管理の「出荷の修正」で直してください。`);
      }
    }
    // 承諾書のサイン＝発注（本番の reviseQuote と同じ・2026-11-12）: 発注の承諾書がある案件で内容が変われば取り直しの印
    let consentStale = null, consentClearReason = false;
    const kSnap = await getDoc(doc(db(), "cases", base.caseId));
    const kaseR = kSnap.exists() ? kSnap.data() : null;
    if (kaseR && kaseR.orderConsentToken) {
      let entry = null;
      try {
        const cs = await getDoc(doc(db(), "consentRequests", String(kaseR.orderConsentToken)));
        const qs = cs.exists() && Array.isArray(cs.data().quotes) ? cs.data().quotes : [];
        entry = qs.find((e) => e && e.caseId === base.caseId) || null;
      } catch (_) {}
      const rs = reviseConsentStale(kaseR, orderConsentStaleAfterRevise(entry, { items, amounts })); // 本番と同じ（小さな指摘4）
      consentStale = rs.stale; consentClearReason = rs.clearReason;
    }
    // 伴走支援費の PM 値引きは、台数・区分を変えた版には引き継がない（本番と同じ・2026-11-13）
    // 下書きの出荷の値引きからも取る（本番と同じ・2026-11-13 レビュー低-5）
    const gf = carryGroupFields(kaseR && kaseR.quoteGroupId, base);
    const prevPm = Math.max(Number(base.amounts?.pmDiscount) || 0, shipmentId && shipStatus === "draft" ? shipPm : 0);
    const pmNote = prevPm > 0 ? `\n${PM.pmRemovedByReviseText(prevPm)}` : "";
    const u = me();
    const now = serverTimestamp();
    const estNo = base.estNo;
    const version = (Number(base.version) || 1) + 1;
    const quoteRef = doc(collection(db(), "quotes"));
    const b = writeBatch(db());
    const sib = await getDocs(query(collection(db(), "quotes"), where("caseId", "==", base.caseId)));
    for (const x of sib.docs) {
      const st = x.data().status;
      if (st === "issued" || st === "accepted") b.update(x.ref, { status: "superseded", supersededAt: now });
    }
    b.set(quoteRef, {
      caseId: base.caseId, officeId: base.officeId || null, caseNumber: base.caseNumber || null,
      estNo, version, plan: planKey, planLabel: calc.plan.label, items, amounts,
      status: base.status === "accepted" ? "accepted" : "issued",
      supersedes: base.id, reason: String(reason).trim().slice(0, 500),
      validUntil: daysFromNow(30), createdVia: "staff", createdBy: u.email, createdAt: now,
      contactEmail: base.contactEmail || "", contactName: base.contactName || "",
      officeName: base.officeName || "", corpName: base.corpName || "",
      accessToken: newToken(), pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null,
      shipmentId: shipmentId || null, shipmentNo: base.shipmentNo || null,
      payMethod: base.payMethod || null, delivery: base.delivery || null,
      acceptedAt: base.acceptedAt || null, acceptedBy: base.acceptedBy || null,
      ...(basis ? { ownReaderBasis: basis } : {}),
      ...(gf || {}), // まとめ見積もりの一員なら新しい版もそのまとめに残す（本番の writeQuoteVersion と同じ・U9b）
    });
    b.update(doc(db(), "cases", base.caseId), {
      ownReaderBasis: basis ? basis : deleteField(),
      ...(gf && gf.groupId !== (kaseR && kaseR.quoteGroupId) ? { quoteGroupId: gf.groupId } : {}),
      latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now,
      subsidyPlan: calc.plan.label, cardReaders, subsidyCategory: planKey,
      expectedSubsidyAmount: calc.grantAmt, totalAmount: calc.totalIncl,
      specialDiscount: calc.discount, selfPay: calc.selfPay,
      ...(consentStale == null ? {} : { orderConsentStale: consentStale }),
      ...(consentClearReason ? { orderConsentStaleReason: deleteField() } : {}),
    });
    if (shipmentId && shipStatus === "draft") {
      const shipItemsR = shipmentItemsFromQuote(P, { items, amounts, ownReaderBasis: basis, createdBy: u.email });
      // 受注後に 1台 → 0台 で明細が在庫を使わない行だけになったら「出荷なし」の発送済（本番の writeQuoteVersion と同じ・2026-11-28）
      const ng = shipItemsR.length > 0 && shipItemsR.every((i) => i && i.nonStock);
      b.update(doc(db(), "shipments", shipmentId), {
        ...(ng ? { status: "shipped", noGoods: true, deliveryMode: "ship", shippingMethod: "none", shippingFee: 0, shippingLabel: "",
          originLocationId: "", originLocationName: "", shipDate: todayJst(), shippedBy: u.email, shippedByEmail: u.email, shippedAt: now,
          dueRule: "net14", confirmedAt: now, shipNotifyStatus: "skipped", shipNotifySkippedBy: u.email, shipNotifySkippedAt: now } : {}),
        items: shipItemsR, quoteId: quoteRef.id, estNo,
        subsidyCategory: planKey || null, subsidyQty: subsidyQtyFromItems(items, P.SKU.BT),
        pmDiscount: deleteField(),
        updatedAt: now, updatedBy: u.email,
      });
    }
    const before = (base.items || []).map((i) => `${i.sku}×${(Number(i.subsidyQty) || 0) + (Number(i.extraQty) || 0)}`).join("・");
    const after = items.map((i) => `${i.sku}×${(Number(i.subsidyQty) || 0) + (Number(i.extraQty) || 0)}`).join("・");
    b.set(doc(collection(db(), "activities")), {
      caseId: base.caseId, type: "memo", occurredAt: now, userId: u.uid, userName: u.email,
      subject: `見積もりを変更（${estNo} v${base.version} → v${version}）`,
      body: `理由: ${String(reason).trim()}\n変更前: ${before}（${yen(Number(base.amounts?.totalIncl || 0))}）\n`
        + `変更後: ${after}（${yen(calc.totalIncl)}）`
        + (shipmentId && shipStatus === "draft" ? `\n出荷 ${base.shipmentNo || ""} の下書きも新しい内容に更新しました。` : "")
        + pmNote
        + (consentStale !== true ? "" : consentClearReason
          ? "\n⚠️ 承諾書に署名いただいた内容と変わったため、新しい版で承諾書の取り直しが要ります（出荷は止めていません）。"
          : "\n⚠️ 出荷をキャンセルしたため前の承諾書の発注は取り消しになっています。新しい版で承諾書の取り直しが要ります。"),
      attachmentUrls: [],
    });
    await b.commit();
    let mailed = false;
    if (sendMail !== false && isMail(base.contactEmail)) {
      await activity(base.caseId, "gmail_sent", `メール送信: 【変更後】お見積もり（${estNo} v${version}）`, `${PRACTICE_NOTE}\n宛先: ${base.contactEmail}`, [], await quoteMark("quote_revised", base.caseId));
      await logSent("quoteRevise", { to: base.contactEmail, estNo, version });
      mailed = true;
    }
    showPracticeNotice(mailed ? `見積もりを改版しました。変更のメールは送っていません（宛先 ${base.contactEmail}）` : "見積もりを改版しました（練習用のデータです）");
    return { ok: true, quoteId: quoteRef.id, version, totalIncl: calc.totalIncl, mailed, shipmentUpdated: !!(shipmentId && shipStatus === "draft"),
      ...(consentStale == null ? {} : { orderConsentStale: consentStale }) };
  },

  // 伴走支援費の PM 値引き（functions/index.js の setQuoteDiscount と同じ記録・2026-11-13）。管理者だけ。メールは送らない
  async setQuoteDiscount(d) {
    const u = await practiceAdmin();
    const { quoteId, amount, reason, remove } = d;
    if (!quoteId) throw fail("quoteId は必須です");
    const baseSnap = await getDoc(doc(db(), "quotes", String(quoteId)));
    if (!baseSnap.exists()) throw fail("見積もりが見つかりません");
    const base = { id: baseSnap.id, ...baseSnap.data() };
    if (!["issued", "accepted"].includes(base.status)) throw fail("この見積もりは旧版か期限切れのため、値引きを入れられません（最新の版で入れてください）");
    const P = await loadPricing();
    // 本番の setQuoteDiscount と同じ calcOfSavedQuote（0台＋事業所が購入した見積もりは上限 − 購入額・2026-11-28）
    const calc = P.calcOfSavedQuote(base);
    const prevPm = Number(base.amounts?.pmDiscount) || 0;
    if (calc.totalIncl - prevPm !== Number(base.amounts?.totalIncl) || calc.discount !== Number(base.amounts?.discount || 0)) {
      throw fail("この見積もりの金額が今の料金の計算と合いません（料金改定前の見積もりなど）。先に「内容を変更する」で新しい版にしてから入れてください");
    }
    const baseAmounts = P.quoteAmounts(calc);
    const standardFee = PM.standardFeeOfAmounts(baseAmounts);
    const v = PM.validatePmDiscount({ amount, reason, standardFee, remove: remove === true });
    if (!v.ok) throw fail(v.errors.join("\n"));
    if (remove === true && !prevPm) throw fail("この見積もりには値引きが入っていません");
    if (remove !== true && v.amount === prevPm) throw fail("値引きの額が今と同じです（変わりません）");
    const newPm = remove === true ? 0 : v.amount;
    const amounts = PM.applyToAmounts(baseAmounts, newPm);
    const rec = newPm ? PM.buildPmRecord({ amount: newPm, reason: v.reason, standardFee, byEmail: u.email, byName: u.name }) : null;
    let shipmentId = base.shipmentId || null, shipStatus = null, shipPm = 0;
    if (shipmentId) {
      const sh = await getDoc(doc(db(), "shipments", shipmentId));
      shipStatus = sh.exists() ? (sh.data().status || null) : null;
      shipPm = sh.exists() ? PM.pmAmountOfItems(sh.data().items) : 0;
      if (sh.exists() && shipStatus !== "draft") {
        throw fail(`この見積もりの出荷（${sh.data().soNumber}）はすでに「${shipStatus}」です。値引きは見積もりではなく、供給管理の出荷の「値引きを入れる」から入れてください（請求済の前まで）。`);
      }
    }
    let consentStale = null, consentClearReason = false;
    const kSnap = await getDoc(doc(db(), "cases", base.caseId));
    const kaseR = kSnap.exists() ? kSnap.data() : null;
    if (kaseR && kaseR.orderConsentToken) {
      let entry = null;
      try {
        const cs = await getDoc(doc(db(), "consentRequests", String(kaseR.orderConsentToken)));
        const qs = cs.exists() && Array.isArray(cs.data().quotes) ? cs.data().quotes : [];
        entry = qs.find((e) => e && e.caseId === base.caseId) || null;
      } catch (_) {}
      const rs = reviseConsentStale(kaseR, orderConsentStaleAfterRevise(entry, { items: base.items || [], amounts }));
      consentStale = rs.stale; consentClearReason = rs.clearReason;
    }
    const now = serverTimestamp();
    const version = (Number(base.version) || 1) + 1;
    const quoteRef = doc(collection(db(), "quotes"));
    const b = writeBatch(db());
    const sib = await getDocs(query(collection(db(), "quotes"), where("caseId", "==", base.caseId)));
    for (const x of sib.docs) {
      const st = x.data().status;
      if (st === "issued" || st === "accepted") b.update(x.ref, { status: "superseded", supersededAt: now });
    }
    const pmField = rec ? { pmDiscount: { ...rec, at: now } } : {};
    b.set(quoteRef, {
      caseId: base.caseId, officeId: base.officeId || null, caseNumber: base.caseNumber || null,
      estNo: base.estNo, version, plan: base.plan, planLabel: calc.plan.label, items: base.items || [], amounts,
      status: base.status === "accepted" ? "accepted" : "issued",
      supersedes: base.id, reason: (newPm ? `伴走支援費の値引き: ${v.reason}` : `伴走支援費の値引きを外す: ${v.reason}`).slice(0, 500),
      validUntil: daysFromNow(30), createdVia: "staff", createdBy: u.email, createdAt: now,
      contactEmail: base.contactEmail || "", contactName: base.contactName || "",
      officeName: base.officeName || "", corpName: base.corpName || "",
      accessToken: newToken(), pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null,
      shipmentId: shipmentId || null, shipmentNo: base.shipmentNo || null,
      payMethod: base.payMethod || null, delivery: base.delivery || null,
      acceptedAt: base.acceptedAt || null, acceptedBy: base.acceptedBy || null,
      ...pmField,
    });
    b.update(doc(db(), "cases", base.caseId), {
      latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now,
      subsidyPlan: calc.plan.label, subsidyCategory: base.plan,
      expectedSubsidyAmount: amounts.grantAmt, totalAmount: amounts.totalIncl,
      specialDiscount: calc.discount, selfPay: amounts.selfPay,
      ...(consentStale == null ? {} : { orderConsentStale: consentStale }),
      ...(consentClearReason ? { orderConsentStaleReason: deleteField() } : {}),
    });
    if (shipmentId && shipStatus === "draft") {
      b.update(doc(db(), "shipments", shipmentId), {
        items: shipmentItemsFromQuote(P, { items: base.items || [], amounts, pmDiscount: rec }), quoteId: quoteRef.id, estNo: base.estNo,
        subsidyCategory: base.plan || null, subsidyQty: subsidyQtyFromItems(base.items || [], P.SKU.BT),
        pmDiscount: deleteField(), ...pmField,
        updatedAt: now, updatedBy: u.email,
      });
    }
    const prevForText = shipmentId && shipStatus === "draft" && shipPm > 0 ? shipPm : prevPm; // 本番と同じ（レビュー低-4）
    const txt = PM.pmActivityText({ target: `見積もり ${base.estNo} v${version}`, prevAmount: prevForText, rec, reason: v.reason, byName: u.name });
    b.set(doc(collection(db(), "activities")), {
      caseId: base.caseId, type: "memo", occurredAt: now, userId: u.uid, userName: u.email,
      subject: txt.subject,
      body: txt.body + (shipmentId && shipStatus === "draft" ? `\n出荷 ${base.shipmentNo || ""} の下書きも新しい内容に更新しました。` : "")
        + (consentStale !== true ? "" : "\n⚠️ 承諾書に署名いただいた内容と変わったため、新しい版で承諾書の取り直しが要ります（出荷は止めていません）。"),
      attachmentUrls: [],
    });
    await b.commit();
    showPracticeNotice(newPm ? `伴走支援費の値引き（−${yen(newPm)}）を入れた版を作りました（練習用のデータです）` : "値引きを外した版を作りました（練習用のデータです）");
    return { ok: true, quoteId: quoteRef.id, version, totalIncl: amounts.totalIncl, pmDiscount: newPm, belowFloor: !!(rec && rec.belowFloor),
      mailed: false, shipmentUpdated: !!(shipmentId && shipStatus === "draft"), ...(consentStale == null ? {} : { orderConsentStale: consentStale }) };
  },

  // 出荷に伴走支援費の PM 値引きを入れる（functions/index.js の setShipmentDiscount と同じ記録・2026-11-13）。管理者だけ
  async setShipmentDiscount(d) {
    const u = await practiceAdmin();
    const { shipmentId, amount, reason, remove } = d;
    if (!shipmentId) throw fail("shipmentId は必須です");
    const ref = doc(db(), "shipments", String(shipmentId));
    return runTransaction(db(), async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw fail("出荷が見つかりません");
      const s = snap.data();
      const st = s.status || "shipped";
      if (["invoiced", "paid", "canceled"].includes(st)) throw fail(`この出荷（${s.soNumber || ""}）は「${st}」のため、値引きを入れられません（請求書を出す前まで）`);
      if (!PM.pmApplicableShipment(s)) throw fail("値引きは事業所向け（税込）の出荷だけに入れられます（認定パートナー向けの卸には入れません）");
      if (PM.shipmentPmBlockedByQuote(s)) throw fail(PM.MSG_USE_QUOTE); // 本番と同じ（レビュー中-1）
      if (PM.shipmentPmBlockedByCredit(s)) throw fail(PM.MSG_CREDIT_LINKED);
      const caseRef = s.caseId ? doc(db(), "cases", String(s.caseId)) : null; // 承諾書の取り直しの印（レビュー中-3）
      const kase = caseRef ? ((await tx.get(caseRef)).data() || null) : null;
      const items = Array.isArray(s.items) ? s.items : [];
      const prevPm = PM.pmAmountOfItems(items);
      const standardFee = PM.standardFeeOf(items);
      const v = PM.validatePmDiscount({ amount, reason, standardFee, remove: remove === true });
      if (!v.ok) throw fail(v.errors.join("\n"));
      if (remove === true && !prevPm) throw fail("この出荷には値引きが入っていません");
      if (remove !== true && v.amount === prevPm) throw fail("値引きの額が今と同じです（変わりません）");
      const newPm = remove === true ? 0 : v.amount;
      const nextItems = PM.withoutPmRows(items).concat(newPm ? [PM.pmDiscountRow(newPm)] : []);
      const rec = newPm ? PM.buildPmRecord({ amount: newPm, reason: v.reason, standardFee, byEmail: u.email, byName: u.name }) : null;
      const chk = PM.checkPmRows(nextItems, rec);
      if (!chk.ok) throw fail(chk.errors.join("\n"));
      const now = serverTimestamp();
      tx.update(ref, { items: nextItems, pmDiscount: rec ? { ...rec, at: now } : deleteField(), updatedAt: now, updatedBy: u.email });
      let consentStale = false;
      if (kase && kase.orderConsentToken) {
        const rs = reviseConsentStale(kase, true);
        consentStale = rs.stale;
        tx.update(caseRef, { orderConsentStale: rs.stale, updatedAt: now, ...(rs.clearReason ? { orderConsentStaleReason: deleteField() } : {}) });
      }
      if (s.caseId) {
        const txt = PM.pmActivityText({ target: `出荷 ${s.soNumber || ""}`, prevAmount: prevPm, rec, reason: v.reason, byName: u.name });
        tx.set(doc(collection(db(), "activities")), {
          caseId: s.caseId, type: "memo", occurredAt: now, userId: u.uid, userName: u.email,
          subject: txt.subject,
          body: txt.body + (consentStale ? "\n⚠️ 承諾書に署名いただいた金額と変わったため、承諾書の取り直しが要ります（出荷は止めていません）。" : ""),
          attachmentUrls: [],
        });
      }
      showPracticeNotice(newPm ? `出荷に伴走支援費の値引き（−${yen(newPm)}）を入れました（練習用のデータです）` : "出荷の値引きを外しました（練習用のデータです）");
      return { ok: true, shipmentId, soNumber: s.soNumber || "", pmDiscount: newPm, belowFloor: !!(rec && rec.belowFloor), standardFee };
    });
  },

  // 電話・メール・FAX で受けた申込を受注確定にする（functions/index.js の staffAcceptQuote と同じ記録・2026-10-21）。
  // 確認メール・Chat は送らない。戻り値の形は本物と同じ {ok, results:[{quoteId, shipmentId, soNumber}], partial, errors, mailed, mailError}
  async staffAcceptQuote(d) {
    let { quoteId, acceptedName, channel, receivedDate, payMethod, preferredDate, note, sendMail, groupQuoteIds } = d;
    if (!quoteId || typeof quoteId !== "string") throw fail("quoteId は必須です");
    // 承諾書のサイン＝発注（練習DBの設定がオンのとき・本番の staffAcceptQuote と同じ）
    const orderOn = await practiceOrderOn();
    let orderConsent = null;
    if (orderOn) {
      const c = d.consent;
      if (!c || typeof c !== "object") throw fail("署名済みの承諾書を受け取ってから受注確定にしてください（署名者のお名前と、受け取った日が要ります）");
      const signedName = cleanSignedName(c.signedName).slice(0, 100);
      if (!signedName) throw fail("承諾書に署名した方のお名前を入れてください");
      if (!isValidYmd(c.receivedDate)) throw fail("承諾書を受け取った日を正しく入れてください（YYYY-MM-DD）");
      const receivedVia = Object.prototype.hasOwnProperty.call(ORDER_RECEIVED_VIA, c.receivedVia) ? c.receivedVia : "other";
      orderConsent = { method: "paper_order", signedName, receivedDate: c.receivedDate, receivedVia };
      if (d.reconsent === true) {
        const r = await practiceReconsent(quoteId, orderConsent);
        showPracticeNotice("取り直した承諾書を記録しました（練習用のデータです）");
        return r;
      }
      acceptedName = signedName; receivedDate = c.receivedDate; channel = channelOfReceivedVia(receivedVia);
    } else if (d.reconsent === true) {
      throw fail("承諾書で受注確定にする設定が入っていないため、承諾書の取り直しはできません");
    }
    const name = String(acceptedName || "").trim().slice(0, 100);
    if (!name) throw fail("申込者のお名前を入れてください");
    if (!Object.prototype.hasOwnProperty.call(STAFF_ACCEPT_CHANNELS, channel)) throw fail("受付方法（電話・メール・FAX・その他）を選んでください");
    if (!isValidYmd(receivedDate)) throw fail("受付日を正しく入れてください（YYYY-MM-DD）");
    if (preferredDate && !isValidYmd(preferredDate)) throw fail("希望日を正しく入れてください（YYYY-MM-DD）");
    const payKey = payMethod === "before" ? "before" : "after";
    const memo = String(note || "").trim().slice(0, 1000);
    const extra = Array.isArray(groupQuoteIds) ? groupQuoteIds.filter((x) => typeof x === "string" && x && x !== quoteId) : [];
    const ids = [quoteId, ...new Set(extra)];
    if (ids.length > 20) throw fail("一度に受注確定にできるのは20件までです");
    const pre = await Promise.all(ids.map(async (id) => { const x = await getDoc(doc(db(), "quotes", id)); return x.exists() ? { id: x.id, ...x.data() } : null; }));
    if (!pre[0]) throw fail("見積もりが見つかりません");
    if (pre.length > 1) {
      if (pre.some((q) => !q)) throw fail("見積もりが見つかりません");
      const gid = pre[0].groupId || null;
      if (!gid) throw fail("この見積もりはグループ（同じ法人の一括見積もり）ではありません。ほかの見積もりと一緒には受注確定にできないので、1件ずつ受注確定にしてください");
      if (pre.some((q) => (q.groupId || null) !== gid)) throw fail("同じグループ（同じ法人の一括見積もり）ではない見積もりが含まれています");
    }
    const P = await loadPricing();
    const u = me();
    const done = [], errors = [];
    const deliveryOf = async (pq) => {
      let office = null;
      if (pq.officeId) { const od = await getDoc(doc(db(), "offices", pq.officeId)); if (od.exists()) office = od.data(); }
      return {
        company: pq.corpName || office?.corpName || "", officeName: pq.officeName || office?.officeName || "",
        postalCode: office?.postalCode || "", address: office?.address || "", contactName: pq.contactName || "", phone: office?.phone || "",
      };
    };
    let consentDisplayNo = "", consentToken = null;
    if (orderConsent) {
      // 承諾書の記録と、全事業所の受注確定を1つの処理で（どれかが通らなければ、どれも入らない）
      const items = [];
      for (const pq of pre) {
        items.push({
          pq, dl: await deliveryOf(pq),
          shipList: await getDocs(query(collection(db(), "shipments"), where("caseId", "==", pq.caseId))),
          sibList: await getDocs(query(collection(db(), "quotes"), where("caseId", "==", pq.caseId))),
        });
      }
      const r = await runTransaction(db(), async (tx) => {
        const st = await tx.get(doc(db(), "appConfig", "settings"));
        if (!orderByConsentOn(st.exists() ? st.data() : {})) throw fail("承諾書で受注確定にする設定が切れています。画面を読み込み直してください");
        const sts = [];
        for (const it of items) {
          const qRef = doc(db(), "quotes", it.pq.id);
          const qs = await tx.get(qRef);
          if (!qs.exists()) throw fail("見積もりが見つかりません");
          const q = { id: qs.id, ...qs.data() };
          const caseRef = doc(db(), "cases", String(q.caseId));
          const cs = await tx.get(caseRef);
          const kase = cs.exists() ? cs.data() : null;
          const siblings = it.sibList.docs.map((x) => ({ id: x.id, ...x.data() }));
          const chk = checkStaffAccept({ quote: q, siblings, kase, shipments: it.shipList.docs.map((x) => ({ id: x.id, ...x.data() })),
            receivedDate, todayYmd: todayJst(), acceptedName: orderConsent.signedName, channel });
          if (!chk.ok) throw fail(chk.message);
          sts.push({ q, qRef, kase, caseRef, siblings, dl: it.dl });
        }
        const oc = checkOrderConsent({ entries: sts.map((x) => ({ quote: x.q, siblings: x.siblings })), method: "paper_order",
          signedName: orderConsent.signedName, receivedDate, todayYmd: todayJst(), nowMs: Date.now() });
        if (!oc.ok) throw fail(oc.message);
        const cRef = doc(db(), "_counters", "shipments");
        const c = await tx.get(cRef);
        let n = c.exists() ? c.data().value : 0;
        const token = newConsentToken();
        const consentRef = doc(db(), "consentRequests", token);
        if ((await tx.get(consentRef)).exists()) throw fail("承諾書の番号が重なりました。もう一度お試しください");
        const now = serverTimestamp();
        const rec = buildOrderConsentRecord({ document: ORDER_CONSENT_DOCUMENT, quotes: sts.map((x) => x.q), groupId: sts[0].q.groupId || null,
          signed: { name: orderConsent.signedName, method: "paper_order", receivedDate, receivedVia: orderConsent.receivedVia } });
        rec.signed.signedAt = now; rec.createdAt = now; rec.createdVia = "staffAcceptQuote";
        const link = { token, receivedVia: rec.signed.receivedVia, displayNo: rec.displayNo, version: ORDER_CONSENT_DOCUMENT.version };
        const outs = sts.map((x) => {
          n += 1;
          return { ...stubAcceptWrite(tx, { ...x, P, u, name: orderConsent.signedName, channel, receivedDate, payKey, preferredDate, memo, n, setCounter: false, consent: link }), q: x.q };
        });
        tx.set(cRef, { value: n });
        tx.set(consentRef, rec);
        return { outs, token, displayNo: rec.displayNo };
      });
      consentToken = r.token; consentDisplayNo = r.displayNo;
      r.outs.forEach((o, i) => done.push({ ...o, quoteId: items[i].pq.id }));
    } else for (const pq of pre) {
      try {
        const dl = await deliveryOf(pq);
        const shipList = await getDocs(query(collection(db(), "shipments"), where("caseId", "==", pq.caseId)));
        const sibList = await getDocs(query(collection(db(), "quotes"), where("caseId", "==", pq.caseId)));
        const r = await runTransaction(db(), async (tx) => {
          const qRef = doc(db(), "quotes", pq.id);
          const qs = await tx.get(qRef);
          if (!qs.exists()) throw fail("見積もりが見つかりません");
          const q = { id: qs.id, ...qs.data() };
          const caseRef = doc(db(), "cases", String(q.caseId));
          const cs = await tx.get(caseRef);
          const kase = cs.exists() ? cs.data() : null;
          const chk = checkStaffAccept({
            quote: q, siblings: sibList.docs.map((x) => ({ id: x.id, ...x.data() })), kase,
            shipments: shipList.docs.map((x) => ({ id: x.id, ...x.data() })),
            receivedDate, todayYmd: todayJst(), acceptedName: name, channel,
          });
          if (!chk.ok) throw fail(chk.message);
          const cRef = doc(db(), "_counters", "shipments");
          const c = await tx.get(cRef);
          const n = (c.exists() ? c.data().value : 0) + 1;
          return { q, ...stubAcceptWrite(tx, { q, qRef, kase, caseRef, dl, P, u, name, channel, receivedDate, payKey, preferredDate, memo, n }) };
        });
        done.push({ ...r, quoteId: pq.id });
      } catch (e) {
        errors.push({ quoteId: pq.id, code: e.code || "error", message: e.message || String(e) });
      }
    }
    if (!done.length) throw fail(errors.map((e) => e.message).join("／"));
    let mailed = false, mailError = null;
    const to = String(done[0].caseContactEmail || done[0].q.contactEmail || "").trim();
    if (sendMail && !to) mailError = "宛先のメールアドレスが案件にも見積もりにも登録されていないため、確認メールは送っていません";
    if (sendMail && to) {
      // 件名は本番（acceptMailText・Flow.acceptMailWording）と同じ: 承諾書で受けたら「ご発注を承りました」（2026-11-12 スイッチ前の点検）
      const head = orderConsent ? "ご発注を承りました" : "お申し込みを受け付けました";
      for (const r of done) await activity(r.q.caseId, "gmail_sent", `メール送信: 【NPO法人タダカヨ】${head}（${r.q.estNo}）`, `${PRACTICE_NOTE}\n宛先: ${to}（受注確定の確認メール）`);
      await logSent("staffAccept", { to, quoteIds: done.map((r) => r.quoteId), channel });
      mailed = true;
    }
    await logSent("staffAcceptChat", { quoteIds: done.map((r) => r.quoteId), channel });
    showPracticeNotice(mailed ? `受注確定にしました。確認メール・Chat は送っていません（宛先 ${to}）` : "受注確定にしました。Chat の通知は送っていません");
    return {
      ok: true, results: done.map((r) => ({ quoteId: r.quoteId, shipmentId: r.shipRefId, soNumber: r.soNumber, ...(r.noGoods ? { noGoods: true } : {}) })),
      partial: errors.length > 0, errors, mailed, mailError,
      ...(orderConsent ? { consentToken, displayNo: consentDisplayNo } : {}),
    };
  },

  // 日次まとめのプレビュー（設定画面・管理者）。本物は本番の案件を読んで本文を作る。
  // 練習中は本番のデータを読まないので、練習であることを示す本文だけを返す（形は本物と同じ {overall, assignees}）
  async previewDailyFollowup() {
    showPracticeNotice("日次まとめのプレビューは練習中は本番のデータを読みません");
    return {
      overall: "（練習モード）日次まとめのプレビューは、本番の案件データから作ります。練習中は本番のデータを読まないため表示しません。\n本番モードに戻ってから押してください。毎朝の投稿も本番の案件だけが対象で、練習用のデータは載りません。",
      assignees: [],
    };
  },

  // 事業所の編集（functions/index.js の updateOffice と同じ記録）。名前を変えたら案件の写しも直す
  async updateOffice(data) {
    const { officeId, patch } = data;
    if (!officeId || typeof officeId !== "string") throw oErr("invalid-argument", "officeId は必須です");
    const v = validatePatch(patch);
    if (!v.ok) throw oErr("invalid-argument", v.error);
    const p = v.patch;
    const ref = doc(db(), "offices", officeId);
    const { lockId, datas } = await lockOffices([officeId], "update", (d) => {
      const cur = d[officeId];
      if (!cur) throw oErr("not-found", "事業所が見つかりません");
      if (cur.mergedInto) throw oErr("failed-precondition", "統合済みの事業所は編集できません（残す側の事業所を編集してください）");
      return null;
    });
    try {
      const o = datas[officeId];
      const oldName = o.officeName || "", oldCorp = o.corpName || "";
      const newName = "officeName" in p ? p.officeName : oldName;
      const newCorp = "corpName" in p ? p.corpName : oldCorp;
      const nameChanged = newName !== oldName, corpChanged = newCorp !== oldCorp;
      // 住所と 都道府県・市区町村・番地 をそろえる（functions/index.js の updateOffice と同じ関数・U11）
      const { prefecture: _pf, city: _ct, ...pBase } = p;
      const comp = composeOfficeAddress(o, p);
      if (!comp.ok) throw oErr("invalid-argument", comp.error);
      const f = comp.fields;
      if ("address" in f && f.address !== String(o.address || "").trim()) pBase.address = f.address;
      const u = me();
      let casesUpdated = 0;
      if (nameChanged || corpChanged) {
        const cs = await getDocs(query(collection(db(), "cases"), where("officeId", "==", officeId)));
        const targets = cs.docs.filter((d) => (d.data().officeName || "") !== newName || (d.data().corpName || "") !== newCorp);
        for (let i = 0; i < targets.length; i += OFFICE_CASE_CHUNK) {
          const batch = writeBatch(db());
          for (const d of targets.slice(i, i + OFFICE_CASE_CHUNK)) {
            batch.update(d.ref, { officeName: newName, corpName: newCorp, updatedAt: serverTimestamp() });
            if (nameChanged && (d.data().officeName || "") !== newName) {
              officeActivity(batch, d.id, `事業所名を変更：${oldName || "（事業所名なし）"} → ${newName}（${u.name}）`,
                `事業所画面で事業所名を変更したため、この案件の事業所名の表示も変えました（実行者: ${u.name}）。`);
            }
          }
          await batch.commit();
        }
        casesUpdated = targets.length;
      }
      const ships = await syncOfficeShipmentsPractice(officeId, o, { ...o, ...pBase }); // 出荷の届け先の写し（2-2d）
      const upd = { ...pBase, ...f, updatedAt: serverTimestamp(), updatedBy: u.email };
      if (nameChanged) upd.aliases = buildAliases({ aliases: o.aliases, officeName: oldName }, {}, newName);
      await updateDoc(ref, { ...upd, opLock: deleteField() });
      const parts = [casesUpdated ? `案件 ${casesUpdated} 件の表示名` : "", ships.updated.length ? `下書きの出荷 ${ships.updated.length} 件の届け先` : ""].filter(Boolean);
      showPracticeNotice(parts.length ? `事業所を直しました（${parts.join("・")}も更新）` : "事業所を直しました");
      return { ok: true, casesUpdated, shipmentsUpdated: ships.updated, shipmentsToCheck: ships.toCheck };
    } finally {
      await unlockOffices([officeId], lockId);
    }
  },

  // 事業所の統合（from を to にまとめる）。途中で止まっても、同じ fromId・toId でもう一度呼べば続きから終わる
  // （続きのときは keep を見ない）。取り消し用の記録は offices/{fromId}/mergeLog に分けて残す
  async mergeOffices(data) {
    const { fromId, toId, keep } = data;
    const c0 = checkMerge(null, null, fromId, toId);
    if (!c0.ok && c0.code === "invalid-argument") throw oErr(c0.code, c0.error);
    const k = keep == null ? {} : keep;
    if (typeof k !== "object" || Array.isArray(k)) throw oErr("invalid-argument", "残す値の指定（keep）の形が正しくありません");
    for (const [f, side] of Object.entries(k)) {
      if (!OFFICE_EDIT_FIELDS.includes(f)) throw oErr("invalid-argument", `この項目は指定できません: ${f}`);
      if (side !== "from" && side !== "to") throw oErr("invalid-argument", `${f} の残す側は "from" か "to" で指定してください`);
    }
    let total = 0;
    for (const col of OFFICE_REF_COLLS) total += (await idsByOffice(col, fromId)).length;
    if (total > OFFICE_MERGE_MAX_REFS) throw oErr("failed-precondition", `付け替える記録が多すぎます（${total}件・上限${OFFICE_MERGE_MAX_REFS}件）。管理者に相談してください`);

    const u = me();
    const fromRef = doc(db(), "offices", fromId), toRef = doc(db(), "offices", toId);
    let resumed = false;
    // この事業所へ統合中の事業所の候補。ブラウザ用 SDK の tx.get() は Query を受け取れないので、
    // 候補はトランザクションの外で集め、中では1件ずつ文書として読み直して確かめる（Codex 指摘・2026-10-24）
    const incIds = (await getDocs(query(collection(db(), "offices"), where("mergedInto", "==", fromId)))).docs.map((x) => x.id);
    const { lockId } = await lockOffices([fromId, toId], "merge", async (d, tx) => {
      const from = d[fromId], to = d[toId];
      const chk = checkMerge(from, to, fromId, toId);
      if (!chk.ok) throw oErr(chk.code, chk.error);
      const inc = [];
      for (const id of incIds) inc.push(await tx.get(doc(db(), "offices", id)));
      if (inc.some((x) => x.exists() && x.data().mergedInto === fromId && x.data().mergeStatus === "running")) {
        throw oErr("failed-precondition", "この事業所へ統合する処理が途中のままです。先にそちらの統合を完了させてください");
      }
      if (chk.resume) { resumed = true; return null; }
      const kept = resolveKeep(from, to, k);
      const toUpd = { ...kept, aliases: buildAliases(to, from, kept.officeName), updatedAt: serverTimestamp(), updatedBy: u.email };
      if (kept.address !== String(to.address || "").trim()) {
        const fromHasParts = from.prefecture || from.city || from.addressDetail;
        Object.assign(toUpd, kept.address === String(from.address || "").trim() && fromHasParts
          ? pickOfficeFields(from, OFFICE_ADDR_PARTS)
          : splitOfficeAddress(kept.address));
      }
      const before = { ...pickOfficeFields(to, [...OFFICE_EDIT_FIELDS, ...OFFICE_ADDR_PARTS]), aliases: Array.isArray(to.aliases) ? to.aliases : [] };
      const wrote = pickOfficeFields({ ...to, ...toUpd }, [...OFFICE_EDIT_FIELDS, ...OFFICE_ADDR_PARTS]);
      return {
        [toId]: toUpd,
        [fromId]: {
          mergedInto: toId, mergeStatus: "running", mergedAt: serverTimestamp(), mergedBy: u.email, mergedByName: u.name,
          archived: true, archivedBeforeMerge: from.archived === true,
          mergeRunId: newToken(), mergeCounts: { cases: 0, quotes: 0, shipments: 0, leadTokens: 0, toCases: 0 },
          mergeToBefore: before, mergeWrote: wrote,
        },
      };
    });
    try {
      const [fromNow, toNow] = await Promise.all([getDoc(fromRef), getDoc(toRef)]);
      const F = fromNow.data(), T = toNow.data();
      const runId = F.mergeRunId;
      if (!runId) throw oErr("failed-precondition", "統合の記録（mergeRunId）がありません。管理者に相談してください");
      const fromName = F.officeName || "";
      const finalName = T.officeName || "", finalCorp = T.corpName || "";
      const logRef = () => doc(collection(db(), "offices", fromId, "mergeLog"));

      // to にもともとあった案件の写しも直す（名前・法人名が統合で変わったとき）
      const before = F.mergeToBefore || {};
      if (F.mergeToBefore && ((before.officeName || "") !== finalName || (before.corpName || "") !== finalCorp)) {
        const nameChanged = (before.officeName || "") !== finalName;
        const snap = await getDocs(query(collection(db(), "cases"), where("officeId", "==", toId)));
        const targets = snap.docs.filter((d) => (d.data().officeName || "") !== finalName || (d.data().corpName || "") !== finalCorp);
        for (let i = 0; i < targets.length; i += OFFICE_CASE_CHUNK) {
          const part = targets.slice(i, i + OFFICE_CASE_CHUNK);
          const batch = writeBatch(db());
          const snaps = {};
          for (const d of part) {
            const c = d.data();
            snaps[d.id] = { officeName: c.officeName || "", corpName: c.corpName || "" };
            batch.update(d.ref, { officeName: finalName, corpName: finalCorp, updatedAt: serverTimestamp() });
            if (nameChanged && (c.officeName || "") !== finalName) {
              officeActivity(batch, d.id, `事業所名を変更（統合）：${c.officeName || "（事業所名なし）"} → ${finalName}（${u.name}）`,
                `「${fromName}」との統合で事業所名を「${finalName}」にしたため、この案件の事業所名の表示も変えました（実行者: ${u.name}）。`);
            }
          }
          batch.set(logRef(), { runId, kind: "toCases", ids: part.map((d) => d.id), snapshots: snaps, at: serverTimestamp() });
          batch.update(fromRef, { "mergeCounts.toCases": increment(part.length) });
          await batch.commit();
        }
      }

      for (let round = 0; round < 3; round++) {
        let movedAny = false;
        for (const col of OFFICE_REF_COLLS) {
          const snap = await getDocs(query(collection(db(), col), where("officeId", "==", fromId)));
          if (snap.empty) continue;
          movedAny = true;
          const chunk = col === "cases" ? OFFICE_CASE_CHUNK : OFFICE_BATCH_LIMIT - 2;
          for (let i = 0; i < snap.docs.length; i += chunk) {
            const part = snap.docs.slice(i, i + chunk);
            const batch = writeBatch(db());
            const log = { runId, kind: col, ids: part.map((d) => d.id), at: serverTimestamp() };
            if (col === "cases") log.snapshots = {};
            for (const d of part) {
              if (col === "cases") {
                const c = d.data();
                log.snapshots[d.id] = { officeName: c.officeName || "", corpName: c.corpName || "" };
                batch.update(d.ref, { officeId: toId, officeName: finalName, corpName: finalCorp, updatedAt: serverTimestamp() });
                officeActivity(batch, d.id, `事業所を統合：${fromName || "（事業所名なし）"} → ${finalName}（${u.name}）`,
                  `重複していた事業所「${fromName}」を「${finalName}」に統合したため、この案件の事業所を付け替えました（実行者: ${u.name}）。`);
              } else {
                batch.update(d.ref, { officeId: toId }); // 発行済みの書類の宛名は変えない
              }
            }
            batch.set(logRef(), log);
            batch.update(fromRef, { [`mergeCounts.${col}`]: increment(part.length) });
            await batch.commit();
          }
        }
        if (!movedAny) break;
      }
      await updateDoc(fromRef, { mergeStatus: "done", mergeDoneAt: serverTimestamp() });
      const counts = (await getDoc(fromRef)).data().mergeCounts || {};
      const moved = {};
      for (const col of OFFICE_REF_COLLS) moved[col] = Number(counts[col]) || 0;
      showPracticeNotice("事業所を統合しました（「統合を取り消す」で戻せます）");
      return { ok: true, moved, toCasesRenamed: Number(counts.toCases) || 0, resumed };
    } finally {
      await unlockOffices([fromId, toId], lockId);
    }
  },

  // 統合の取り消し。統合のあとに別の事業所へ動かしたものは触らない。
  // 残す側は、統合のあと編集されていなければ統合前に戻す（canRestoreTo）
  async unmergeOffice(data) {
    const { fromId } = data;
    if (!fromId || typeof fromId !== "string") throw oErr("invalid-argument", "fromId は必須です");
    const fromRef = doc(db(), "offices", fromId);
    const pre = await getDoc(fromRef);
    if (!pre.exists()) throw oErr("not-found", "事業所が見つかりません");
    if (!pre.data().mergedInto) throw oErr("failed-precondition", "この事業所は統合されていません");
    const toId = String(pre.data().mergedInto);
    const toRef = doc(db(), "offices", toId);
    const { lockId, datas } = await lockOffices([fromId, toId], "unmerge", (d) => {
      const f = d[fromId], t = d[toId];
      if (!f) throw oErr("not-found", "事業所が見つかりません");
      if (f.mergedInto !== toId) throw oErr("failed-precondition", "統合の状態が変わりました。画面を読み直してください");
      if (f.mergeStatus !== "done") throw oErr("failed-precondition", "統合の処理が途中です。もう一度統合を実行して完了させてから取り消してください");
      if (t && t.mergedInto) throw oErr("failed-precondition", "統合先の事業所がさらに別の事業所に統合されています。先にそちらを取り消してください");
      return null;
    });
    try {
      const from = datas[fromId], to = datas[toId];
      const runId = from.mergeRunId;
      if (!runId) throw oErr("failed-precondition", "取り消しに使う統合の記録がありません（古い形式の統合です）。管理者に相談してください");
      const fromName = from.officeName || "", fromCorp = from.corpName || "";
      const toName = to ? (to.officeName || "") : "";
      const u = me();
      const logs = await getDocs(query(collection(db(), "offices", fromId, "mergeLog"), where("runId", "==", runId)));
      const idsOf = {}, snaps = {};
      for (const kd of [...OFFICE_REF_COLLS, "toCases"]) { idsOf[kd] = []; snaps[kd] = {}; }
      for (const l of logs.docs) {
        const L = l.data();
        if (!idsOf[L.kind]) continue;
        for (const id of Array.isArray(L.ids) ? L.ids : []) if (typeof id === "string" && id) idsOf[L.kind].push(id);
        Object.assign(snaps[L.kind], L.snapshots || {});
      }
      const readOfficeIds = async (col, ids) => {
        const cur = new Map(), docs = new Map();
        for (const id of ids) {
          const sn = await getDoc(doc(db(), col, id));
          if (sn.exists()) { cur.set(id, sn.data().officeId); docs.set(id, sn); }
        }
        return { cur, docs };
      };
      const plan = {};
      let totalRefs = 0, totalBack = 0, alreadyBack = 0;
      for (const col of OFFICE_REF_COLLS) {
        const ids = [...new Set(idsOf[col])];
        const { cur, docs } = await readOfficeIds(col, ids);
        const back = pickRestorable(ids, cur, toId);
        plan[col] = { back, docs };
        totalRefs += ids.length; totalBack += back.length;
        alreadyBack += ids.filter((id) => cur.get(id) === fromId).length;
      }
      if (totalRefs > 0 && totalBack === 0 && alreadyBack === 0) {
        throw oErr("failed-precondition", "戻せる案件・書類がありません（統合のあとに、すべて別の事業所へ動いています）。取り消しは行っていません");
      }
      const restored = {};
      for (const col of OFFICE_REF_COLLS) {
        const { back, docs } = plan[col];
        const chunk = col === "cases" ? OFFICE_CASE_CHUNK : OFFICE_BATCH_LIMIT;
        for (let i = 0; i < back.length; i += chunk) {
          const batch = writeBatch(db());
          for (const id of back.slice(i, i + chunk)) {
            const ref = docs.get(id).ref;
            if (col === "cases") {
              const sn = snaps.cases[id] || {};
              batch.update(ref, {
                officeId: fromId,
                officeName: typeof sn.officeName === "string" ? sn.officeName : fromName,
                corpName: typeof sn.corpName === "string" ? sn.corpName : fromCorp,
                updatedAt: serverTimestamp(),
              });
              officeActivity(batch, id, `事業所の統合を取り消し：${toName || "（事業所名なし）"} → ${fromName}（${u.name}）`,
                `事業所「${fromName}」の「${toName}」への統合を取り消したため、この案件の事業所を元に戻しました（実行者: ${u.name}）。`);
            } else {
              batch.update(ref, { officeId: fromId });
            }
          }
          await batch.commit();
        }
        restored[col] = back.length;
      }
      let toRestored = false, toCasesRestored = 0, note = "";
      const wrote = from.mergeWrote || null, before = from.mergeToBefore || null;
      if (to && before && canRestoreTo(to, wrote)) {
        // 本番（functions/index.js unmergeOffice）と同じ: to の名前を戻すときは、いま to にある案件すべての写しを戻した値にそろえる
        // （統合で直した案件だけ戻すと、あとから別の統合で入った案件が統合の名前のまま残る）
        const bName = before.officeName || "", bCorp = before.corpName || "";
        if (bName !== (wrote.officeName || "") || bCorp !== (wrote.corpName || "")) {
          const tsnap = await getDocs(query(collection(db(), "cases"), where("officeId", "==", toId)));
          const backTo = tsnap.docs.filter((d) => (d.data().officeName || "") !== bName || (d.data().corpName || "") !== bCorp);
          for (let i = 0; i < backTo.length; i += OFFICE_CASE_CHUNK) {
            const batch = writeBatch(db());
            for (const d of backTo.slice(i, i + OFFICE_CASE_CHUNK)) {
              const c = d.data();
              batch.update(d.ref, { officeName: bName, corpName: bCorp, updatedAt: serverTimestamp() });
              if ((c.officeName || "") !== bName) {
                officeActivity(batch, d.id, `事業所名を戻す（統合の取り消し）：${c.officeName || "（事業所名なし）"} → ${bName}（${u.name}）`,
                  `「${fromName}」との統合を取り消したため、この案件の事業所名の表示を統合前に戻しました（実行者: ${u.name}）。`);
              }
            }
            await batch.commit();
          }
          toCasesRestored = backTo.length;
        }
        const back = {};
        for (const f of [...OFFICE_EDIT_FIELDS, ...OFFICE_ADDR_PARTS]) back[f] = before[f] == null ? "" : before[f];
        await updateDoc(toRef, { ...back, updatedAt: serverTimestamp(), updatedBy: u.email });
        toRestored = true;
      } else if (to) {
        note = "残す側の事業所は統合のあとに編集されているため、事業所名・住所などは統合前に戻していません";
      }
      const del = deleteField();
      await updateDoc(fromRef, {
        mergedInto: del, mergeStatus: del, mergedAt: del, mergedBy: del, mergedByName: del, mergeDoneAt: del,
        mergeRunId: del, mergeCounts: del, mergeToBefore: del, mergeWrote: del, archivedBeforeMerge: del,
        archived: from.archivedBeforeMerge === true ? true : del,
        unmergedAt: serverTimestamp(), unmergedBy: u.email,
        lastUnmerge: { toId, runId, mergedAt: from.mergedAt || null, mergedBy: from.mergedBy || null, restored, toRestored },
        updatedAt: serverTimestamp(),
      });
      showPracticeNotice("統合を取り消しました");
      return { ok: true, restored, toRestored, toCasesRestored, note };
    } finally {
      await unlockOffices([fromId, toId], lockId);
    }
  },

  // アクセス解析の手動更新（GA4 の取り込み）
  async collectAnalyticsNow() {
    showPracticeNotice("アクセス解析の更新は練習中は行いません");
    return { skipped: "練習モードでは更新しません" };
  },

  // ===== 倉庫画面（2026-10-24 倉庫メニュー §9.4）。本物は functions/ の warehouse* =====
  async warehouseList({ locationId }) {
    const locs = await whLocations();
    const defId = whDefaultLocationId(locs);
    // 本物と同じ: 空なら既定の場所（無ければ先頭）を選んで location に返す。知らない場所の指定は断る
    if (locationId && !locs.some((l) => l.id === locationId)) { const e = new Error("保管場所が見つかりません（停止中の可能性があります）"); e.code = "not-found"; throw e; }
    const locationIdUse = locationId || defId;
    const loc = locs.find((l) => l.id === locationIdUse) || null;
    const snap = await getDocs(collection(db(), "shipments"));
    const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const st0 = await whSettings();
    const finalConfirm = finalConfirmOn(st0);
    const prodSnap0 = await getDocs(collection(db(), "products"));
    const productsBySku = Object.fromEntries(prodSnap0.docs.map((d) => [d.id, d.data() || {}]));
    // 本物と同じ: 段（step）・入荷待ちの在庫がそろったか（stockReady）・納品希望日の早い順（2026-11-12）
    const requested = sortByDesired(all.filter((s) => warehouseActionable(s, locationIdUse, defId))).map((s) => {
      const step = stepOf(s, { finalConfirm });
      return { ...whWire(s.id, s), step, stockReady: step === "wait" ? stockShortage(s.items, productsBySku, locationIdUse).length === 0 : false };
    });
    const sinceMs = Date.now() - WH_DONE_DAYS * 86400e3;
    const canceled = all.filter((s) => s.status === "canceled" && (s.fulfillment || "warehouse") !== "direct"
      && whShipLocation(s, defId) === locationIdUse && whMs(s.canceledAt) >= sinceMs)
      .map((s) => ({ ...whWire(s.id, s), step: "canceled" })).sort((a, b) => whMs(b.canceledAt) - whMs(a.canceledAt));
    const cutoff = new Date(Date.now() + 9 * 3600e3 - WH_DONE_DAYS * 86400e3).toISOString().slice(0, 10);
    const done = all.filter((s) => ["shipped", "invoiced", "paid"].includes(shipStatusOf(s))
      && (s.fulfillment || "warehouse") !== "direct" && whShipLocation(s, defId) === locationIdUse
      && String(s.shipDate || "") >= cutoff).map((s) => ({ ...whWire(s.id, s), step: "done" }))
      .sort((a, b) => String(b.shipDate || "").localeCompare(String(a.shipDate || "")));
    const prods = await getDocs(collection(db(), "products"));
    const stock = prods.docs.map((d) => {
      const p = d.data();
      return { sku: d.id, name: p.shortName || p.name || d.id, qty: Number((p.stockByLocation || {})[locationIdUse]) || 0 };
    }).filter((r) => r.qty !== 0);
    // 宛名ラベルの差出人（本物と同じ決め方。練習DBの appConfig/settings を読む。保管場所のご依頼主があれば優先）
    let st = {};
    try { const ss = await getDoc(doc(db(), "appConfig", "settings")); st = ss.exists() ? ss.data() : {}; } catch (_) {}
    return { sender: senderForLabel(st, loc), location: loc ? { id: loc.id, name: loc.name || "" } : null, locations: locs.map((l) => ({ id: l.id, name: l.name || "" })), requested, done, canceled, stock, finalConfirm };
  },

  async warehouseShip({ shipmentId, shipDate, trackingNumber, letterPackType, packType }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(shipDate || ""))) throw fail("発送日を入れてください");
    if (packType && !["plus", "light", "yupack"].includes(packType)) throw fail("梱包の種別が正しくありません");
    const lp = ["light", "plus"].includes(packType) ? packType : (["light", "plus"].includes(letterPackType) ? letterPackType : null);
    const tn = String(trackingNumber || "").trim().slice(0, 100);
    await whMarkShipped(shipmentId, "ship", {
      shipDate, ...(lp ? { letterPackType: lp } : {}), ...(packType ? { packType } : lp ? { packType: lp } : {}), ...(tn ? { trackingNumber: tn } : {}),
    });
    // 本物（warehouseShip）は発送完了の知らせ（依頼者へ Chat・案件の対応記録に1行）を出す（2026-11-12 送5）。練習は記録だけ
    const d = await whNotifyDone(shipmentId);
    showPracticeNotice("発送済にしました（依頼した人への Chat は送っていません。対応記録に1行残しました）");
    return { ok: true, notified: !!d.notified };
  },

  // 受付（STEP2・本物は functions/ship-steps.js の warehouseAccept）。Chat は送らない
  async warehouseAccept(data) {
    const v = validateAccept(data || {}, ISSUE_REASONS);
    if (!v.ok) { const e = new Error(v.error); e.code = "invalid-argument"; throw e; }
    const fc = finalConfirmOn(await whSettings());
    const u = me();
    let s, after;
    await runTransaction(db(), async (tx) => {
      const { ref, cur } = await whLoadShipment(tx, data.shipmentId);
      if (cur.status !== "requested") throw fail("この出荷はすでに処理されています。画面を更新してください");
      if (cur.fulfillment === "direct") throw fail("直送（AB Circleから直接）の出荷は倉庫で扱いません");
      if (!canAccept(cur, { finalConfirm: fc })) throw fail("この出荷はいま受付できる段ではありません。画面を更新してください");
      const patch = acceptPatchOf(v, { finalConfirm: fc });
      if (v.decision === "ng") patch.warehouseIssue = { ...patch.warehouseIssue, at: Timestamp.now(), byEmail: u.email, byName: u.name };
      else Object.assign(patch, { acceptedAt: serverTimestamp(), acceptedByEmail: u.email, acceptedByName: u.name,
        warehouseConfirmedAt: serverTimestamp(), warehouseConfirmedBy: u.name });
      tx.update(ref, { ...patch, updatedAt: serverTimestamp() });
      s = cur; after = { ...cur, ...patch };
    });
    if (v.decision === "ng") {
      await activity(s.caseId, "memo", `倉庫から：発送不可（${ISSUE_REASONS[v.reason]}）（${s.soNumber || ""}）`,
        `${PRACTICE_NOTE}\n理由: ${ISSUE_REASONS[v.reason]}${v.note ? `\nメモ: ${v.note}` : ""}`);
    }
    await logSent("warehouseAccept", { shipmentId: data.shipmentId, soNumber: s.soNumber || "", decision: v.decision, qty: readerQty(s.items), to: s.requestedByEmail || "" });
    showPracticeNotice(`「${ACCEPT_DECISIONS[v.decision]}」にしました（依頼した人への Chat は送っていません）`);
    return { ok: true, step: stepOf(after, { finalConfirm: fc }), notified: true };
  },

  // 発送完了の知らせ（本物は functions/ship-steps.js の shipStepDone）。供給管理の「発送済にする」のあとに呼ばれる
  async shipStepDone({ shipmentId }) {
    const d = await whNotifyDone(shipmentId);
    if (d.notified) showPracticeNotice("発送完了の Chat は送っていません。対応記録に1行残しました");
    return d;
  },

  async warehouseHandover({ shipmentId, date }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) throw fail("受け渡し日を入れてください");
    const u = me();
    await whMarkShipped(shipmentId, "pickup", {
      shipDate: date, handedOverAt: serverTimestamp(), handedOverByEmail: u.email, handedOverByName: u.name,
    });
    const d = await whNotifyDone(shipmentId); // 本物と同じく発送完了（受け渡し済）の知らせ・対応記録（2026-11-12）
    showPracticeNotice("受け渡し済にしました（依頼した人への Chat は送っていません）");
    return { ok: true, notified: !!d.notified };
  },

  async warehouseReject({ shipmentId, reason, note }) {
    const n = String(note || "").trim().slice(0, 500);
    if (!WH_REASONS.includes(reason)) throw fail("理由を選んでください");
    if (reason === "other" && !n) throw fail("「その他」のときは、くわしい内容を書いてください");
    const ref = doc(db(), "shipments", String(shipmentId || ""));
    const snap = await getDoc(ref);
    if (!snap.exists()) throw fail("この出荷は見つかりません。画面を更新してください");
    const s = snap.data();
    if (s.status !== "requested") throw fail("この出荷はすでに処理されています。画面を更新してください");
    const u = me();
    await updateDoc(ref, {
      warehouseIssue: { reason, note: n, at: Timestamp.now(), byEmail: u.email, byName: u.name },
      updatedAt: serverTimestamp(),
    });
    await activity(s.caseId, "memo", `倉庫から差し戻し（${s.soNumber || ""}）`, `${PRACTICE_NOTE}\n理由: ${reason}${n ? `／${n}` : ""}\n依頼した人（${s.requestedByEmail || ""}）への Chat 通知は送っていません。`);
    await logSent("warehouseReject", { shipmentId, soNumber: s.soNumber || "", reason, note: n, to: s.requestedByEmail || "" });
    showPracticeNotice("依頼した人への Chat は送っていません。差し戻したことにして記録しました");
    return { ok: true, notified: true };
  },

  async warehouseFixTracking({ shipmentId, trackingNumber }) {
    // 空は「追跡番号を消す」（本番の warehouseFixTracking と同じ）
    const tn = String(trackingNumber || "").trim().slice(0, 100);
    const ref = doc(db(), "shipments", String(shipmentId || ""));
    const snap = await getDoc(ref);
    if (!snap.exists()) throw fail("この出荷は見つかりません。画面を更新してください");
    const s = snap.data();
    if (!["shipped", "invoiced", "paid"].includes(shipStatusOf(s)) || deliveryModeOf(s) === "pickup") throw fail("追跡番号を直せるのは発送済の出荷だけです");
    const cutoff = new Date(Date.now() + 9 * 3600e3 - WH_DONE_DAYS * 86400e3).toISOString().slice(0, 10);
    if (String(s.shipDate || "") < cutoff) throw fail("直せるのは直近30日の発送済だけです");
    await updateDoc(ref, { trackingNumber: tn, updatedAt: serverTimestamp() });
    showPracticeNotice("追跡番号を直しました");
    return { ok: true };
  },
  // 一覧タブの「確認済み」（本物の warehouseConfirm と同じ: 依頼済だけ・外すと日時と人を消す）
  async warehouseConfirm({ shipmentId, confirmed }) {
    if (typeof confirmed !== "boolean") throw fail("確認済みのオン・オフを指定してください");
    const ref = doc(db(), "shipments", String(shipmentId || ""));
    const snap = await getDoc(ref);
    if (!snap.exists()) throw fail("この出荷は見つかりません。画面を更新してください");
    const s = snap.data();
    if (s.status !== "requested") throw fail("この出荷はすでに処理されています。画面を更新してください");
    if (s.fulfillment === "direct") throw fail("直送（AB Circleから直接）の出荷は倉庫で扱いません");
    await updateDoc(ref, confirmed
      ? { warehouseConfirmedAt: serverTimestamp(), warehouseConfirmedBy: me().name, updatedAt: serverTimestamp() }
      : { warehouseConfirmedAt: deleteField(), warehouseConfirmedBy: deleteField(), updatedAt: serverTimestamp() });
    return { ok: true };
  },

  // 一覧タブの備考（本物の warehouseSetNote と同じ: 依頼済・発送済どちらでも・空で消す・500字まで）
  async warehouseSetNote({ shipmentId, note }) {
    const v = validateWarehouseNote(note);
    if (!v.ok) throw fail(v.error);
    const ref = doc(db(), "shipments", String(shipmentId || ""));
    const snap = await getDoc(ref);
    if (!snap.exists()) throw fail("この出荷は見つかりません。画面を更新してください");
    const s = snap.data();
    if (!["requested", "shipped", "invoiced", "paid"].includes(shipStatusOf(s))) throw fail("この出荷には備考を書けません。画面を更新してください");
    if (s.fulfillment === "direct") throw fail("直送（AB Circleから直接）の出荷は倉庫で扱いません");
    await updateDoc(ref, { warehouseNote: v.note ? v.note : deleteField(), updatedAt: serverTimestamp() });
    return { ok: true };
  },

  // ===== 伴走実績・報酬（2026-12-14・本物は functions/reward.js の getRewardReport / closeRewardMonth / reopenRewardMonth） =====
  // 練習DBの記録・請求書から、本物と同じ数え方（reward-core.js）で数える。管理者は全員分・それ以外は自分の分だけ（ロールは本番の users）。
  // 月の締め・締めを外すは何も書かない（練習の記録を固定しないため）。管理者でなければ本物と同じく断る。
  async getRewardReport({ month }) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""))) throw fail("月は YYYY-MM の形で指定してください");
    const u = me();
    let user = null;
    try { const snap = await getDoc(doc(getProdFirestore(getApp()), "users", u.email)); user = snap.exists() ? snap.data() : null; } catch (_) { user = null; }
    const admin = isAdminRole(user);
    let settings = {};
    try { const ss = await getDoc(doc(db(), "appConfig", "settings")); if (ss.exists()) settings = ss.data(); } catch (_) { settings = {}; }
    const rates = rewardRatesFrom(settings);
    const [cs, sc, sh] = await Promise.all(["cases", "supportChecklists", "shipments"].map((c) => getDocs(collection(db(), c))));
    const performances = {};
    sc.docs.forEach((d) => { const p = d.data().performance; if (p && p.date) performances[d.id] = p; });
    const report = buildRewardReport({
      cases: cs.docs.map((d) => ({ _id: d.id, ...d.data() })), performances, shipments: sh.docs.map((d) => d.data()),
      rates, month, viewerId: admin ? undefined : u.email,
    });
    return {
      ok: true, month, scope: admin ? "all" : "self", viewer: u.email.toLowerCase(), rates: admin ? rates : null,
      report: { people: report.people, ojt: report.ojt, almost: report.almost, totals: report.totals },
      closing: null, diffs: [], closedMonths: [], almostSkipped: false, generatedAt: new Date().toISOString(),
    };
  },
  async closeRewardMonth() {
    await practiceAdmin();
    showPracticeNotice("練習モードのため、月は締めていません");
    return { ok: true, practice: true };
  },
  async reopenRewardMonth() {
    await practiceAdmin();
    showPracticeNotice("練習モードのため、締めは外していません");
    return { ok: true, practice: true };
  },
  // 報酬の請求の記録（2027-01-01・本物は functions/reward-claim.js）。練習では一覧だけ出し、請求済みの記録は作らない
  async getRewardClaims() {
    const u = me();
    let user = null;
    try { const snap = await getDoc(doc(getProdFirestore(getApp()), "users", u.email)); user = snap.exists() ? snap.data() : null; } catch (_) { user = null; }
    const admin = isAdminRole(user);
    let settings = {};
    try { const ss = await getDoc(doc(db(), "appConfig", "settings")); if (ss.exists()) settings = ss.data(); } catch (_) { settings = {}; }
    const [cs, sc, sh] = await Promise.all(["cases", "supportChecklists", "shipments"].map((c) => getDocs(collection(db(), c))));
    const performances = {};
    sc.docs.forEach((d) => { const p = d.data().performance; if (p && p.date) performances[d.id] = p; });
    return {
      ok: true, scope: admin ? "all" : "self", canClaim: true, closedMonths: [], nowMonth: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7),
      rows: buildClaimRows({ cases: cs.docs.map((d) => ({ _id: d.id, ...d.data() })), performances, shipments: sh.docs.map((d) => d.data()), rates: rewardRatesFrom(settings), claims: [], viewerId: admin ? undefined : u.email }),
      generatedAt: new Date().toISOString(),
    };
  },
  async markRewardClaimed() {
    showPracticeNotice("練習モードのため、請求済みにはしていません");
    return { ok: true, practice: true };
  },
  async cancelRewardClaim() {
    await practiceAdmin();
    showPracticeNotice("練習モードのため、請求の記録は取り消していません");
    return { ok: true, practice: true };
  },
  async markRewardPaid() {
    await practiceAdmin();
    showPracticeNotice("練習モードのため、支払い済みにはしていません");
    return { ok: true, practice: true };
  },
  async undoRewardPaid() {
    await practiceAdmin();
    showPracticeNotice("練習モードのため、支払いの記録は取り消していません");
    return { ok: true, practice: true };
  },
  // 振り分けた人を変える（2026-12-21）。練習モードの画面は名前だけ出してボタンを出さないので、ふだんは呼ばれない。
  // 呼ばれても練習DB の案件は変えず、止める（振り分けた人は Functions だけが書く項目＝練習で再現しない）
  async setCaseTriage() {
    throw new Error("練習モードでは、振り分けた人は変えられません");
  },
};
