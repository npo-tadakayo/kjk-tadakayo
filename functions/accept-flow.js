// functions/accept-flow.js — index.js の結線（受注確定・担当通知・承諾書通知・日次まとめ・認可）の判定部分（純粋関数・CommonJS）。
// Firestore・fetch には触れない。index.js が読んだ値を渡して呼ぶ。
// 設計: docs/CRM改善_設計_20261021.md §3（N1〜N4）・§4（Callable の認可）・§5（A）。テスト: node scripts/test-functions-wiring.mjs
"use strict";

// 案件の状態（admin/js/constants.js と同じ番号）
const ST_NEW = 1, ST_CONFIRMING = 2, ST_ORDERED = 3, ST_LOST = 4, ST_DONE = 13;

// ===== 認可（requireStaff の判定部分）=====
// allow: "viewer"（登録済み・有効なら誰でも）／"editor"（閲覧のみ以外）／"admin"（管理者のみ）／
//        "warehouse"（倉庫の画面の Callable。倉庫の人と、管理者・スタッフ・ロール未設定の登録者）
// firestore.rules の isRegistered / isEditor / isAdmin と同じ考え方。
// 2026-10-24 倉庫（設計 docs/倉庫メニュー_設計_20261024.md §9.1）: 倉庫の人（role "warehouse"）は
// "viewer"／"editor"／"admin" のどれでも通さない（従来の「閲覧のみ以外は editor」のままだと、倉庫の人が全 Callable を使えてしまう）。
// 倉庫の人が使えるのは "warehouse" の指定だけ。保管場所ごとの権限は index.js の requireWarehouse（canUseLocation）で見る。
function roleAllows(user, allow = "editor") {
  if (!user || user.active !== true) return false;
  if (user.role === "trainee") return false; // 練習生は本番の操作をどれもできない（2026-10-20 テストモード）
  if (allow === "warehouse") {
    const role = user.role == null ? "" : user.role;
    return role === "warehouse" || role === "admin" || role === "staff" || role === "";
  }
  if (user.role === "warehouse") return false; // 倉庫の人は倉庫の Callable だけ（上の "warehouse"）
  if (allow === "admin") return user.role === "admin";
  if (allow === "editor") return user.role !== "viewer";
  if (allow === "viewer") return true;
  return false; // 不明な指定は通さない（fail-secure）
}

// ===== 受注確定（A）=====

/**
 * 受注確定で案件の状態をどうするか。
 * 1・2（未設定も 1 扱い）→ 3 にする／3 と 5〜12 → 据え置き（null）／
 * 4（失注）・13（完了）→ 再申込として受け付け、3 に戻す（reopenedFrom に元の状態）。2026-10-21 レビュー指摘 4（以前は拒否）。
 * @returns {{ok:true, status:number|null, reopenedFrom:number|null}}
 */
function caseStatusOnAccept(status) {
  const st = Number(status) || ST_NEW;
  if (st === ST_LOST || st === ST_DONE) return { ok: true, status: ST_ORDERED, reopenedFrom: st };
  if (st === ST_NEW || st === ST_CONFIRMING) return { ok: true, status: ST_ORDERED, reopenedFrom: null };
  return { ok: true, status: null, reopenedFrom: null };
}

/** 再申込で案件を再開したときの活動の件名に足す文言。再開でなければ "" */
function reopenLabel(reopenedFrom) {
  if (Number(reopenedFrom) === ST_LOST) return "再申込で再開（失注から）";
  if (Number(reopenedFrom) === ST_DONE) return "再申込で再開（完了から）";
  return "";
}

/**
 * スタッフ経路で案件に書く orderedAt（ミリ秒）。案件にすでに orderedAt があれば null（上書きしない・Web と同じ）。
 * 無ければ受付日（JST 0 時）。2026-10-21 レビュー指摘 5。
 */
function staffOrderedAtMs(kase, receivedDate) {
  if (kase && kase.orderedAt) return null;
  return jstMidnightMs(receivedDate);
}

/** 見積もりの明細 → 出荷の subsidyQty {bt, usb}（補助対象の台数。BT 以外は USB に数える） */
function subsidyQtyFromItems(items, btSku) {
  const list = Array.isArray(items) ? items : [];
  const sum = (arr) => arr.reduce((a, i) => a + (Number(i && i.subsidyQty) || 0), 0);
  return {
    bt: sum(list.filter((i) => i && i.sku === btSku)),
    usb: sum(list.filter((i) => i && i.sku !== btSku)),
  };
}

/**
 * 申込の内容から決まる出荷の項目（新規作成と使い直しで同じものを書く）。2026-10-21 レビュー指摘 1。
 * 状態・番号・出荷元（shipType・partner・shippingMethod 等）・作成日時・出荷日は「出荷の段取り」の項目なので含めない
 * （使い直しのとき、スタッフが進めた段取りを申込で巻き戻さないため）。
 * @param {object} p
 * @param {object} p.q            見積もり（id・caseNumber・estNo・corpName・officeName・contactName・plan・items）
 * @param {object} p.delivery     届け先（company・officeName・postalCode・address・contactName・phone）
 * @param {object[]} p.shipItems  出荷の明細（shipmentItemsFromQuote の結果）
 * @param {string} p.btSku        BT の品番（Pricing.SKU.BT）
 */
function shipmentFieldsFromAccept({ q, delivery, shipItems, btSku, preferredDate, payKey, note } = {}) {
  const d = delivery || {}, qq = q || {};
  return {
    caseNumber: qq.caseNumber || null, quoteId: qq.id, estNo: qq.estNo || "",
    company: d.company || qq.corpName || "", officeName: d.officeName || qq.officeName || "",
    postal: d.postalCode || "", address: d.address || "",
    contactName: d.contactName || qq.contactName || "", phone: d.phone || "",
    items: shipItems || [],
    // CRM「送付先・数量を直す」の伴走支援費ブロックが復元に使う（2026-09-14）
    subsidyCategory: qq.plan || null,
    subsidyQty: subsidyQtyFromItems(qq.items, btSku),
    preferredDate: preferredDate || "", payMethod: payKey,
    orderNote: String(note || "").slice(0, 1000),
  };
}

const PRE_SHIP = ["draft", "requested"];
const shipStatusOf = (s) => (s && s.status) || "shipped"; // 未設定は発送済扱い（admin/js/ship-flow.js と同じ）

/**
 * Web の申込で、既存の出荷をどう扱うか。
 * - 生きている draft/requested があれば新しく作らず、それを使い直す（cases.shipmentId と同じものを優先）
 * - それが無く、発送済以降（shipped/invoiced/paid）があれば、作成は続けるが duplicateWarning を立てる
 * @param {object[]} shipments  同じ案件の出荷（id・status・soNumber）
 * @param {string|null} preferredId  cases.shipmentId
 * @returns {{reuse:object|null, duplicateWarning:boolean, existingNos:string[]}}
 */
function planWebShipment(shipments, preferredId = null) {
  const live = (shipments || []).filter((s) => s && shipStatusOf(s) !== "canceled");
  const pre = live.filter((s) => PRE_SHIP.includes(shipStatusOf(s)));
  // 請求先を認定パートナー（dropship）に変えた出荷は使い直さない。見積の単価は税込、認定パートナー向けの明細は税抜として
  // 扱われるため、上書きすると請求額が過大になる（2026-10-21 Codex 指摘）。新しい下書きを作り、重複の印を付ける
  const reusable = pre.filter((s) => (s.shipType || "direct") !== "dropship");
  if (reusable.length) {
    const reuse = reusable.find((s) => preferredId && s.id === preferredId)
      || reusable.find((s) => shipStatusOf(s) === "requested") // 依頼済み（センターへ投稿済み）を優先
      || reusable[0];
    return { reuse, duplicateWarning: false, existingNos: [], extraPre: pre.length - 1 };
  }
  const others = live.filter((s) => !reusable.includes(s));
  return { reuse: null, duplicateWarning: others.length > 0, existingNos: others.map((s) => s.soNumber).filter(Boolean), extraPre: 0 };
}

/** "YYYY-MM-DD"（JST の日付）→ その日の JST 0 時のミリ秒。不正なら null。 */
function jstMidnightMs(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ""));
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 9 * 3600000;
  // 2026-02-30 のような存在しない日は弾く
  const back = new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
  return back === ymd ? ms : null;
}

/** Date → JST の "YYYY-MM-DD" */
function jstYmd(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 10);
}

// 受付方法の表示（accept-rules.js の STAFF_ACCEPT_CHANNELS と同じキー）
const CHANNEL_LABEL = { phone: "電話", email: "メール", fax: "FAX", other: "その他の方法" };

/**
 * スタッフ受注の活動の件名。例「電話で受けたお申し込みを受注確定にしました（EST-2026-0001・出荷 SH-2026-0012）」
 * 失注・完了からの再開は末尾に「・再申込で再開（失注から）」を足す。
 */
function staffAcceptSubject(channel, estNo, soNumber, reused = false, reopenedFrom = null) {
  const how = CHANNEL_LABEL[channel] || "その他の方法";
  const ship = soNumber ? `・出荷 ${soNumber}${reused ? "（既存の下書きを使用）" : ""}` : "";
  const re = reopenLabel(reopenedFrom);
  return `${how}で受けたお申し込みを受注確定にしました（${estNo || "見積"}${ship}${re ? `・${re}` : ""}）`;
}

/** Web の申込の活動の件名。再開なら「・再申込で再開（…から）」を足す */
function webAcceptSubject(estNo, soNumber, reused = false, reopenedFrom = null) {
  const ship = reused ? `既存の出荷 ${soNumber} を更新` : `出荷 ${soNumber} の下書きを作成`;
  const re = reopenLabel(reopenedFrom);
  return `お申し込みを受け付けました（${estNo || "見積"}・${ship}${re ? `・${re}` : ""}）`;
}

/** スタッフ受注の出荷の createdBy */
function staffCreatedBy(channel, email) {
  return `staff（${CHANNEL_LABEL[channel] || "その他の方法"}の申込）: ${email}`;
}

/** スタッフ受注の Chat の見出し。例「【受注確定】電話で受けたお申し込みを受注確定にしました（操作: 次田）」
 * 見出しは【受注確定】で始める（2026-11-30 見出しの統一・絵文字はやめた。webhook-route.js の NOTIFY_HEADS.orderConfirmed と同じ） */
function staffAcceptChatHead(channel, operatorName) {
  const how = CHANNEL_LABEL[channel] || "その他の方法";
  return `【受注確定】${how}で受けたお申し込みを受注確定にしました（操作: ${String(operatorName || "").replace(/[<>*_~`]/g, "")}）`;
}

/**
 * 受注確定の対象の事前確認（tx の前）。quotes[0] が画面で選んだ見積もり、残りが groupQuoteIds の見積もり。
 * - 1件だけ（groupQuoteIds が空）… 存在すれば通す（グループでなくてよい。状態の確認は tx の checkStaffAccept）
 * - 複数 … 全件が存在し、同じ groupId（空でない）で、issued であること
 *   対象の見積もりに groupId が無いのに groupQuoteIds があるときは「グループではありません」で拒否（2026-10-21 レビュー指摘 7）
 * @param {object[]} quotes  [{id, groupId, status}]（存在しないものは null）
 */
function checkAcceptGroup(quotes, ids) {
  if (!Array.isArray(quotes) || !quotes.length) return { ok: false, message: "見積もりが指定されていません" };
  const missing = quotes.findIndex((q) => !q);
  if (missing >= 0) return { ok: false, message: `見積もりが見つかりません（${ids ? ids[missing] : missing}）` };
  if (quotes.length === 1) return { ok: true, groupId: quotes[0].groupId || null };
  const gid = quotes[0].groupId || null;
  if (!gid) {
    return { ok: false, message: "この見積もりはグループ（同じ法人の一括見積もり）ではありません。ほかの見積もりと一緒には受注確定にできないので、1件ずつ受注確定にしてください" };
  }
  const others = quotes.filter((q) => (q.groupId || null) !== gid);
  if (others.length) {
    return { ok: false, message: `同じグループ（同じ法人の一括見積もり）ではない見積もりが含まれています（${others.map((q) => q.estNo || q.id).join("・")}）` };
  }
  const notIssued = quotes.filter((q) => q.status !== "issued");
  if (notIssued.length) {
    return { ok: false, message: `発行中ではない見積もりが含まれています（${notIssued.map((q) => q.estNo || q.id).join("・")}）` };
  }
  return { ok: true, groupId: gid };
}

// ※ inheritShipmentRef（新しい版へ shipmentId/shipmentNo を引き継ぐ）は 2026-10-21 レビュー指摘 3 で廃止。
//   申込のトランザクションが案件の出荷を使い直すので不要で、残すと未申込の版の reviseQuote が出荷の下書きを上書きしていた。

// ===== N1 担当が決まったら本人に通知 =====
const emailKey = (e) => String(e || "").trim().toLowerCase();

/**
 * onCaseAssigned の発火条件（担当が変わった・空でない・対象外でない・統合元でない・画面の担当保存である）。
 * 「画面からの担当変更」と「統合による書き換え」は assignedAt が before→after で変わったかで見分ける（司令塔との約束 2026-10-21）。
 * 画面の saveAssignee は担当を変えるたびに assignedBy と assignedAt（serverTimestamp）を必ず書く。
 * 統合（case-detail.js mergeInto）は担当を写すだけで assignedAt を書かないので、古い assignedBy が残っていても通知しない。
 * ⚠️ 画面以外（Claude の crm スキル等）で担当を変えるときも assignedBy・assignedAt を書かないと通知されない。
 */
function shouldNotifyAssign(before, after) {
  const b = before || {}, a = after || {};
  const to = emailKey(a.assignedUserId);
  if (!to) return false;                       // 担当を外した
  if (emailKey(b.assignedUserId) === to) return false; // 変わっていない
  if (a.archived) return false;                 // 対象外（統合元もここに入る）
  if (a.mergedInto) return false;               // 統合元
  if (!assignedAtChanged(b, a)) return false;   // 統合などで担当だけ書き換わった
  return true;
}

/**
 * 振り分けた人を案件に書くか（2026-12-14 第1段・決定1）。
 * 最初に担当が決まったとき（担当が空→人）・まだ triagedBy が入っていない・決めた人（assignedBy）がいる・画面の担当保存である（assignedAt が変わった）。
 * 対象外・統合元は書かない。自分で自分を担当にしたときも書く（通知する・しないは別の判定）。担当の付け替え（人→別の人）や未割当に戻して選び直すときは、最初に入った人のまま。
 */
function shouldRecordTriage(before, after) {
  const b = before || {}, a = after || {};
  if (!emailKey(a.assignedUserId)) return false;     // 担当を外した
  if (emailKey(b.assignedUserId)) return false;      // 付け替え（最初の担当ではない）
  if (a.archived || a.mergedInto) return false;
  if (String(a.triagedBy || "").trim()) return false; // 一度入ったら上書きしない
  if (!String(a.assignedBy || "").trim()) return false; // 統合などで決めた人がいない
  return assignedAtChanged(b, a);
}

function tsKey(v) {
  if (v == null) return "";
  if (typeof v.toMillis === "function") return String(v.toMillis());
  if (v instanceof Date) return String(v.getTime());
  return String(v);
}
/** assignedAt が今回の更新で変わったか（Timestamp の比較）。after に無ければ false */
function assignedAtChanged(before, after) {
  const a = tsKey((after || {}).assignedAt);
  return a !== "" && a !== tsKey((before || {}).assignedAt);
}

// ===== N4 承諾書の署名完了 =====
/**
 * onConsentSigned の発火条件（pending → signed・オンライン署名・案件あり）。
 * 発注の承諾書（kind:"order"・2026-11-12）は対象外: 受注確定の処理（staffAcceptQuote／第2段で acceptQuote）が
 * 同じ処理の中で作って通知するので、ここで通知すると二重になる。
 */
function shouldNotifyConsent(before, after) {
  const b = before || {}, a = after || {};
  if (a.kind === "order" || b.kind === "order") return false;
  return b.status === "pending" && a.status === "signed"
    && !!a.signed && a.signed.method === "web" && !!a.caseId;
}

// ===== 承諾書で受注確定（2026-11-12・設計 改善1）=====
const RECEIVED_VIA_LABEL = { post: "郵送", fax: "FAX", hand: "手渡し", email: "メール（スキャン）", other: "その他" };

/** 紙の承諾書で受注確定にしたときの活動の件名。例「署名済みの承諾書（FAX）を受け取り、受注確定にしました（EST-…・出荷 SH-…）」 */
function orderConsentAcceptSubject(receivedVia, estNo, soNumber, reopenedFrom = null) {
  const via = RECEIVED_VIA_LABEL[receivedVia] || "その他";
  const re = reopenLabel(reopenedFrom);
  return `署名済みの承諾書（${via}）を受け取り、受注確定にしました（${estNo || "見積"}${soNumber ? `・出荷 ${soNumber}` : ""}${re ? `・${re}` : ""}）`;
}

/** 紙の承諾書の受注の Chat の見出し */
function orderConsentChatHead(operatorName) {
  return `【受注確定】署名済みの承諾書を受け取り、受注確定にしました（操作: ${String(operatorName || "").replace(/[<>*_~`]/g, "")}）`;
}

/** 受注後に改版した見積もりで承諾書を取り直したときの活動の件名 */
function orderReconsentSubject(estNo, version) {
  return `承諾書を取り直しました（${estNo || "見積"} 第${Number(version) || "—"}版）`;
}

/**
 * 受注確認のメールを出せなかったときの Chat の文（事業所名・個人名は書かない。案件番号と見積番号だけ）
 * 承諾書 v1.2 §6 は「当法人が受注確認のご連絡をお送りした時点で契約が成立」なので、メールが出ていなければ手で連絡してもらう。
 * @param {"failed"|"no_address"|"not_sent"} kind  not_sent＝紙の道で「確認メールを送る」を外して受注確定にした（2026-11-12 スイッチ前の点検）
 * @param {{caseNumber:any, estNo:string}[]} list
 * @param {{paper?:boolean}} [opt]  紙の道（署名済みの承諾書を受け取った）なら true
 */
function orderConsentMailProblemText(kind, list, { paper = false } = {}) {
  const ids = (list || []).map((x) => `案件 #${x.caseNumber ?? "—"}（${x.estNo || "見積"}）`).join("・");
  const why = kind === "no_address" ? "宛先のメールアドレスが無いため、受注確認のメールを送っていません"
    : kind === "not_sent" ? "「確認メールを送る」を外して受注確定にしたため、受注確認のメールを送っていません"
      : "受注確認のメールを送れませんでした";
  const what = paper ? "署名済みの承諾書による発注は受注確定にしています" : "承諾書への同意による発注は受け付けています";
  return `⚠️ ${why}（${ids}）。${what}。手で事業所へ受注確認の連絡をしてください（承諾書 第6条）。`;
}

/**
 * 紙の道（staffAcceptQuote・スイッチがオン）で、受注確認のメールが出ていない理由。出ていれば（またはスイッチがオフなら）""。
 * not_sent＝「確認メールを送る」を外した／no_address＝宛先なし／failed＝送信に失敗（2026-11-12 スイッチ前の点検）
 * 宛先が無いかを先に見る（2026-11-13 小さな指摘8）: 宛先が無いと画面の「確認メールを送る」は外れた（押せない）まま届くので、
 * 先に sendMail を見ると「外して受注確定にした」と、職員が外したかのような理由になっていた。
 */
function orderConsentMailProblemKind({ orderConsent, sendMail, to, mailed } = {}) {
  if (!orderConsent || mailed === true) return "";
  if (!to) return "no_address";
  if (!sendMail) return "not_sent";
  return "failed";
}

// ===== 進み具合の帯（§C13・2026-11-12）=====
/** 状態を変えるときに一緒に書く2項目。admin/js/case-progress.js の statusChangePatch と同じ（test-order-consent-web.mjs で照合） */
function statusChangePatch(newStatus, ts) {
  return { statusChangedAt: ts, statusChangedTo: Number(newStatus) };
}

// ===== 承諾書のサイン＝発注 第2段（Web の道・2026-11-12）=====
/** Web（見積もりページで承諾書に同意）で受注確定にしたときの活動の件名 */
function orderConsentWebSubject(estNo, soNumber, reused = false, reopenedFrom = null) {
  const ship = reused ? `既存の出荷 ${soNumber} を更新` : `出荷 ${soNumber} の下書きを作成`;
  const re = reopenLabel(reopenedFrom);
  return `承諾書にオンラインで同意いただき、受注確定にしました（${estNo || "見積"}・${ship}${re ? `・${re}` : ""}）`;
}

/** 承諾書を開くページのアドレス（管理画面のサイトの /consent。今の署名ページと同じ形）。トークンが無ければ "" */
function orderConsentPageUrl(base, token) {
  const t = String(token || "");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(t)) return "";
  return `${String(base || "").replace(/\/+$/, "")}/consent?t=${t}`;
}

/**
 * 事業所あての確認メールの文言（スイッチがオンで承諾書の記録があるとき＝consentUrl があるとき）。
 * 承諾書 v1.2 §6「当法人が受注確認のご連絡をお送りした時点で契約が成立」に合わせて「ご発注を承りました」にする。
 * consentUrl が無ければ従来の文言（お申し込み）をそのまま返す。
 */
function acceptMailWording(consentUrl, { paper = false } = {}) {
  if (!consentUrl) {
    return {
      subjectHead: "お申し込みを受け付けました",
      lead: "お申し込みをいただき、ありがとうございます。以下の内容で承りました。",
      consentLine: "",
      changeNote: "台数や機種（Bluetooth／USB、USBの口の形）は、日程の調整をする際に変更できます。",
    };
  }
  // 紙の道（署名済みの承諾書を当法人が受け取った）は「ご署名」と書く（Web は見積もりページでの「ご同意」・2026-11-12 スイッチ前の点検）
  const how = paper ? "ご署名" : "ご同意";
  return {
    subjectHead: "ご発注を承りました",
    lead: `承諾書（発注書を兼ねます）への${how}によるご発注をいただき、ありがとうございます。以下の内容で受注いたしました。`,
    consentLine: paper
      ? `ご署名いただいた承諾書の記録（見積書の内容入り）は、こちらのアドレスでいつでもご覧いただけます: ${consentUrl}`
      : `ご同意いただいた承諾書はこちらのアドレスでいつでもご覧いただけます: ${consentUrl}`,
    changeNote: "台数や機種（Bluetooth／USB、USBの口の形）を変える場合は、変更後のお見積書について、あらためて承諾書をご確認いただきます。",
  };
}

// ===== N2・N3 日次まとめ =====
/**
 * 日次まとめの投稿計画（全体1通＋担当ごと1通）。投稿はしない。
 * @param {object} nt  notify-text.mjs のモジュール（import() の結果）
 * @param {{cases:object[], users:object[], settings:object, now?:Date, regionOf?:Function}} p
 *   users は {email(=doc id), name, displayName, chatUserId, ...}
 * @returns {{overall:string|null, assignees:{email:string, name:string, text:string}[]}}
 */
function planDailyPosts(nt, { cases, users, settings, now = new Date(), regionOf, shipments = [] } = {}) {
  // shipments … 発送済(shipped)の出荷（請求書の出し忘れの節に使う・2026-11-08）。省略時はその節を作らない
  const cls = nt.classifyCases(cases || [], { now, deadline: nt.resolveDeadline(settings || {}), shipments });
  let overall = nt.buildOverallDigest(cls, { regionOf });
  if (!nt.holidaysCover(now)) {
    const warn = `⚠️ 祝日の表に ${jstYmd(now).slice(0, 4)} 年の分がありません（初期連絡の超過が早めに出ます）。functions/first-contact.mjs と admin/js/first-contact.js に追記してください`;
    overall = overall ? `${overall}\n\n${warn}` : warn;
  }
  const userMap = new Map((users || []).map((u) => [emailKey(u.email || u.id || u._id), u]));
  const assignees = [];
  for (const [key, bucket] of Object.entries(cls.assignees || {})) {
    const u = userMap.get(key);
    const user = u ? { ...u, email: u.email || bucket.email } : null;
    const text = nt.buildAssigneeDigest(user, bucket, { regionOf, deadlineDays: cls.deadlineDays });
    if (!text) continue;
    const name = String((u && (u.displayName || u.name)) || bucket.email.split("@")[0]);
    assignees.push({ email: bucket.email, name, text });
  }
  assignees.sort((a, b) => a.name.localeCompare(b.name, "ja") || a.email.localeCompare(b.email));
  return { overall: overall || null, assignees };
}

/** 日次まとめの投稿の並び（全体が先・担当ごとが後。空は除く） */
function dailyPostTexts(plan) {
  return [plan && plan.overall, ...((plan && plan.assignees) || []).map((a) => a.text)].filter(Boolean);
}

/**
 * 日次まとめが途中で例外になったときの _notifyLog/daily_日付 の後始末（2026-10-21 レビュー指摘 8）。
 * - 記録を作っていない … "none"
 * - 1件も投稿していない … "delete"（記録を消して、次の再実行で投稿できるようにする）
 * - 1件以上投稿済み … "partial"（消すと再実行で二重投稿になるので残す）
 */
function dailyFailureAction({ claimed, posted } = {}) {
  if (!claimed) return "none";
  return (Number(posted) || 0) > 0 ? "partial" : "delete";
}

/**
 * 受注確定の確認メールの宛先（2026-10-21 レビュー指摘 6）。案件の contactEmail を優先し、無ければ見積もりの contactEmail。
 * メールアドレスの形でなければ ""。
 */
const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function acceptMailTo(caseEmail, quoteEmail) {
  for (const v of [caseEmail, quoteEmail]) {
    const e = String(v || "").trim();
    if (MAIL_RE.test(e)) return e;
  }
  return "";
}

// ===== 出荷指示の投稿と「依頼の取り消し」の競合（2026-10-21 Codex 指摘4）=====
// 依頼のたびに画面が shipments.requestSeq を1増やす。notifyShipment はロックを取るときに requestSeq を控え、
// 投稿後に結果（shipNotifiedAt など）を書くのは「まだ依頼済以上で、requestSeq が控えた値と同じ」ときだけ。
// 投稿中に依頼を取り消して（下書きへ）→ 依頼し直した場合、古い送信が shipNotifiedAt を書き戻すと
// 再依頼の投稿が「投稿済み」とみなされて止まるため。
// ⚠️ statuses は index.js の NOTIFY_STATUSES（admin/js/ship-flow.js と同じ値）を渡す
function requestSeqOf(s) { return Number(s && s.requestSeq) || 0; }
function notifyResultWritable(cur, seqAtLock, statuses) {
  if (!cur) return false;
  if (!(statuses || []).includes(cur.status)) return false;
  return requestSeqOf(cur) === (Number(seqAtLock) || 0);
}
// 出荷に残っているロックが、この送信が付けたものか（Timestamp 同士を比べる）
function ownsNotifyLock(cur, lockTs) {
  const l = cur && cur.shipNotifyLockAt;
  if (!l || !lockTs) return false;
  if (typeof l.isEqual === "function") return l.isEqual(lockTs);
  const ms = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : NaN);
  return ms(l) === ms(lockTs);
}
// 画面の「依頼を取り消す」を止めるか（送信中＝ロックが60秒以内で、まだ投稿済みの印が無い）
function notifyInFlight(s, nowMs = Date.now()) {
  if (!s || s.shipNotifiedAt) return false;
  const l = s.shipNotifyLockAt;
  const ms = l && typeof l.toMillis === "function" ? l.toMillis() : (typeof l === "number" ? l : 0);
  return !!ms && nowMs - ms < 60000;
}

module.exports = {
  requestSeqOf,
  notifyResultWritable,
  notifyInFlight,
  ownsNotifyLock,
  roleAllows,
  caseStatusOnAccept, reopenLabel, staffOrderedAtMs, subsidyQtyFromItems, shipmentFieldsFromAccept,
  planWebShipment, jstMidnightMs, jstYmd,
  CHANNEL_LABEL, staffAcceptSubject, webAcceptSubject, staffCreatedBy, staffAcceptChatHead, checkAcceptGroup,
  acceptMailTo,
  shouldNotifyAssign, shouldRecordTriage, assignedAtChanged,
  shouldNotifyConsent,
  orderConsentAcceptSubject, orderConsentChatHead, orderReconsentSubject,
  orderConsentWebSubject, orderConsentPageUrl, acceptMailWording, statusChangePatch, orderConsentMailProblemText, orderConsentMailProblemKind,
  planDailyPosts, dailyPostTexts, dailyFailureAction,
};
