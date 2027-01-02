const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");

// 円の表示は functions/money-format.js（正本 admin/js/money-format.js の写し・2026-12-12 CRM改良 2-2b）。桁区切りは Intl に頼らない。
const { yen } = require("./money-format");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { GoogleGenAI } = require("@google/genai");
const { GoogleAuth } = require("google-auth-library");
const MailAddressCheck = require("./mail-address-check"); // 公開フォームのメールの誤り（似た記号・形・届かないドメイン）
const { normalizeEmail, normalizePhone } = require("./normalize"); // メール・電話の全角→半角（正本 admin/js/normalize.js）
const Pricing = require("./estimate-pricing"); // 見積もりの価格ロジック（公開ページと同じ計算）
const ServiceTypePlan = require("./service-type-plan"); // サービス種別→助成金の区分（公開ページと同じ表・2026-12-04）
const LpRules = require("./lp-inquiry-rules"); // LP の問い合わせの入力の確かめ方（都道府県・サービス種別の必須・2026-12-13 P1）
const { supportFeeItemName } = require("./support-fee-names"); // 伴走支援費の行の品名「接続サポート等経費（伴走支援費・補助対象N台）」（正本 admin/js/support-fee-names.js・2026-11-15）
const { SUPPORT_FEE_LABEL } = require("./support-fee-names"); // 事業所向けの呼び名「接続サポート等経費（伴走支援費）」（0台＝事業所が購入の見積もりの行・2026-11-28）
const { onDocumentUpdated } = require("firebase-functions/v2/firestore");
const { checkStaffAccept, STAFF_ACCEPT_CHANNELS } = require("./accept-rules"); // スタッフ受注の拒否条件（純粋関数）
// 承諾書のサイン＝発注（2026-11-12）の判定（純粋関数）と、承諾書の条文の正本
const { checkOrderConsent, checkOrderReconsent, buildOrderConsentRecord, orderConsentStaleAfterRevise, reviseConsentStale, orderByConsentOn,
  ORDER_RECEIVED_VIA, channelOfReceivedVia, checkWebOrderConsentInput, orderConsentQuoteEntry, cleanSignedName } = require("./accept-rules");
const { ORDER_CONSENT_DOCUMENT } = require("./consent-document");
const Flow = require("./accept-flow"); // 受注確定・通知・認可の判定（純粋関数・テスト scripts/test-functions-wiring.mjs）
const OrderLink = require("./quote-order-link"); // 見積書メールのリンクから承諾書に同意して発注（2026-12-04・テスト scripts/test-quote-order-link.mjs）
const QuoteGuard = require("./quote-mail-guard"); // 公開の見積もりの入口の踏み台メール対策（PDF の検査・1行化・宛先の固定。2026-11-18 セキュリティ点検 A2・テスト scripts/test-quote-mail-guard.mjs）
const QuoteRateLimit = require("./quote-mail-ratelimit"); // 公開の見積もりの入口の見積書メールの1日の上限（宛先30通・全体150通。2026-11-18 §C19・テスト scripts/test-quote-mail-ratelimit-emu.mjs）
const CaseMail = require("./case-mail"); // sendCaseEmail の送信→記録（送信後の失敗は recordError で返す・テスト scripts/test-case-mail.mjs）
// 通知の分類と文面（純粋 ESM）。CommonJS からは import() で遅延ロードする
let _nt;
const loadNotify = () => (_nt ||= import("./notify-text.mjs"));
// 事業所の編集・統合の判定（純粋 ESM・正本 admin/js/office-merge.js のコピー）。同じく import() で遅延ロードする
let _om;
const loadOfficeMerge = () => (_om ||= import("./office-merge.mjs"));
// 振り分け担当の読み方（純粋 ESM・正本 admin/js/triage-rules.js のコピー・2026-12-14）。同じく import() で遅延ロードする
let _tr;
const loadTriage = () => (_tr ||= import("./triage-rules.mjs"));
// 倉庫の画面の判定（純粋 ESM・正本 admin/js/warehouse-rules.js のコピー・2026-10-24）。同じく import() で遅延ロードする
let _wr;
const loadWarehouseRules = () => (_wr ||= import("./warehouse-rules.mjs"));
// 伴走支援費の PM 値引きの判定（純粋 ESM・正本 admin/js/pm-discount.js のコピー・2026-11-13）。
// shipmentItemsFromQuote（同期）でも使うので、読み込んだものを _pmMod に控える（使う道の入口で await loadPm() しておく）
let _pm, _pmMod = null;
const loadPm = async () => (_pmMod ||= await (_pm ||= import("./pm-discount.mjs")));
// 認定パートナーの受注と出荷のつなぎの判定（純粋 ESM・正本 admin/js/order-ship-rules.js のコピー・2026-11-15）。倉庫の発送完了で使う
let _os;
const loadOrderShip = () => (_os ||= import("./order-ship-rules.mjs"));

// 1件ずつ作った見積もりを「まとめ見積もり」に入れる・外すときの判定（純粋 ESM・正本 admin/js/quote-group-join-rules.js のコピー・2026-12-13 U9a）
let _qgj;
const loadQuoteGroupJoin = () => (_qgj ||= import("./quote-group-join-rules.mjs"));
// 合計見積書から「まとめて事業所へ送付」するときの判定（純粋 ESM・正本 admin/js/quote-group-send-rules.js のコピー・2026-12-13 U9c）
let _qgs;
const loadQuoteGroupSend = () => (_qgs ||= import("./quote-group-send-rules.mjs"));
// 見積もりの有効期限の判定（純粋 ESM・正本 admin/js/quote-expiry.js のコピー・2026-12-17）。期限切れの見積もりは事業所へ送らない
let _qex;
const loadQuoteExpiry = () => (_qex ||= import("./quote-expiry.mjs"));
// 返事待ちの印の判定（純粋 ESM・正本 admin/js/reply-wait.js のコピー・2026-12-13 U10）
let _rw;
const loadReplyWait = () => (_rw ||= import("./reply-wait.mjs"));

admin.initializeApp();
const db = admin.firestore();

const CHAT_WEBHOOK_URL = defineSecret("CHAT_WEBHOOK_URL");

// H-3 関数別の専用SA（最小権限・SECURITY_REMEDIATION H-3）。compute SA(editor)依存を解消。
const SA_WEBHOOK = "fn-webhook-sa@kjk-tadakayo.iam.gserviceaccount.com"; // datastore.user + CHAT secretAccessor
                                                                        // + kjk-gmail-sa tokenCreator（2026-09-09・問い合わせ通知メール用。宛先は自分たちの受信箱に固定）
const SA_BATCH   = "fn-batch-sa@kjk-tadakayo.iam.gserviceaccount.com";   // datastore.user + CHAT secretAccessor
const SA_AI      = "fn-ai-sa@kjk-tadakayo.iam.gserviceaccount.com";      // aiplatform.user のみ
// ⚠️ デプロイ手順（2026-10-21）: aiAssist は requireStaff で users を読むので、fn-ai-sa に Firestore の読み取り権限
//    （roles/datastore.viewer 以上）が要る。無いと aiAssist が「権限の確認に失敗しました」（internal）になる。→ 2026-10-21 付与済み
//    gcloud projects add-iam-policy-binding kjk-tadakayo --member=serviceAccount:fn-ai-sa@kjk-tadakayo.iam.gserviceaccount.com --role=roles/datastore.viewer
const SA_MAIL    = "fn-mail-sa@kjk-tadakayo.iam.gserviceaccount.com";    // datastore.user + kjk-gmail-sa tokenCreator

// アプリ設定（Firestore appConfig/settings）を読む。60秒キャッシュ・未設定は.env/既定にフォールバック
let _settingsCache = null, _settingsAt = 0;
async function getSettings() {
  if (_settingsCache && Date.now() - _settingsAt < 60000) return _settingsCache;
  try {
    const snap = await db.collection("appConfig").doc("settings").get();
    _settingsCache = snap.exists ? snap.data() : {};
  } catch (e) {
    console.warn("getSettings failed:", e.message);
    _settingsCache = _settingsCache || {};
  }
  _settingsAt = Date.now();
  return _settingsCache;
}
// 投稿先の解決（2026-10-19 Webhook設定メニュー／2026-11-22 受付通知 reception・今日の対応 daily を追加）。
// 判定は functions/webhook-route.js（停止スイッチ・空欄のときの回し先・crm だけ Secret CHAT_WEBHOOK_URL へフォールバック）。
const { resolveWebhook, ownWebhook, KINDS_USING_CRM_SECRET, NOTIFY_HEADS, lpNewHeadKey, caseThreadKey, threadKeyFor, chatRequest } = require("./webhook-route");
async function getWebhook(kind) {
  const s = await getSettings();
  return resolveWebhook(kind, s, KINDS_USING_CRM_SECRET.includes(kind) ? CHAT_WEBHOOK_URL.value() : "");
}

// 通知本文用の地域ラベル「【大阪府 豊中市】」。住所が手元になければ offices から引く。取れなければ「（地域不明）」。
// 利用者・被保険者の情報は扱わない（事業所の都道府県・市区町村のみ）。
// 住所の先頭から「都道府県」「市区町村」を拾う。offices には prefecture/city が無く address しか無いことが多い。
// 政令市は「大阪市北区」まで、郡部は「八重瀬町」（郡名を除く）。「大和郡山市」のように市名に「郡」を含む場合は市を優先。
// 取れなければ空オブジェクト
const GUN_TOWNS_WITH_SHI = ["市川三郷町", "市貝町", "市川町", "上市町"]; // 郡部の町で、名前に「市」が入るもの
function regionFromAddress(addr) {
  const a = String(addr || "").replace(/^\s*〒?\s*\d{3}-?\d{4}\s*/, "").replace(/\s+/g, "");
  const m = /^(東京都|北海道|(?:京都|大阪)府|.{2,3}?県)/.exec(a);
  if (!m) return {};
  const rest = a.slice(m[1].length);
  const iShi = rest.indexOf("市"), iGun = rest.indexOf("郡");
  let city = "";
  // 郡の名前に「市」が入る郡（余市郡・高市郡）と、郡のあとの町名に「市」が入る町（市川三郷町など）は先に拾う（2026-12-14 清珠荘で「西八代郡市」と切れていた）
  const gs = /^(?:余市郡|高市郡)(.+?[町村])/.exec(rest);
  if (gs) city = gs[1];
  else if (iGun > 0 && (iShi < 0 || iGun < iShi)) {
    const g = /^.+?郡(.+?[町村])/.exec(rest);
    // 「大和郡山市…町」を郡として読まない。ただし町名そのものに「市」が入る町は郡部として読む
    if (g && (!g[1].includes("市") || GUN_TOWNS_WITH_SHI.includes(g[1]))) city = g[1];
  }
  if (!city) {
    const c = /^(.+?市.+?区|.+?[市区町村])/.exec(rest);
    if (c) city = c[1];
    // 「○○市△△区」は政令市のときだけ区まで残す（「市川市八幡」等で誤って区まで伸ばさない）
    if (/^.+?市.+?区$/.test(city) && !/^(札幌|仙台|さいたま|千葉|横浜|川崎|相模原|新潟|静岡|浜松|名古屋|京都|大阪|堺|神戸|岡山|広島|北九州|福岡|熊本)市/.test(city)) {
      city = city.replace(/^(.+?市).*$/, "$1");
    }
  }
  return { prefecture: m[1], city };
}
function formatRegion(prefecture, city) {
  const t = [prefecture, city].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
  return t ? `【${t}】` : "（地域不明）";
}
async function officeRegionLabel({ prefecture, city, officeId } = {}) {
  let pref = prefecture, cty = city;
  if (!(pref || cty) && officeId) {
    try {
      const od = await db.collection("offices").doc(String(officeId)).get();
      if (od.exists) {
        const o = od.data();
        pref = o.prefecture; cty = o.city;
        if (!(pref || cty)) { const r = regionFromAddress(o.address); pref = r.prefecture; cty = r.city; }
      }
    } catch (e) { console.warn("officeRegionLabel failed:", e.message); }
  }
  return formatRegion(pref, cty);
}

// ===== Vertex AI (Gemini) — SA認証/ADC・鍵なし =====
const VERTEX_PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "kjk-tadakayo";

// 送付日・報告日は JST の日付で記録する（new Date().toISOString() は UTC なので、
// JSTの深夜0〜9時台に送ると前日の日付になってしまう。2026-09-06 実機テストで発覚）
function todayJst() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

// データレジデンシー(個人情報の国内処理)のため既定を asia-northeast1 とする。
// global は data residency 非対応のため使用しない（開発チーム指摘 H-5）。
const VERTEX_LOCATION = process.env.VERTEX_AI_LOCATION || "asia-northeast1";
let _genai;
function genai() {
  if (!_genai) {
    _genai = new GoogleGenAI({ vertexai: true, project: VERTEX_PROJECT, location: VERTEX_LOCATION });
  }
  return _genai;
}

// ステータス定数
const STATUS = {
  NEW: 1,          // 新規受信
  CONFIRMING: 2,   // 確認中
  ORDERED: 3,      // 受注確定
  LOST: 4,         // 失注
  ASSIGNED: 5,     // 担当営業決定
  PREPARING: 6,    // 事前準備中
  WAITING: 7,      // 伴走支援待ち
  SUPPORTED: 8,    // 伴走支援実施済
  GUIDING: 9,      // 書類準備完了・申請ガイド中
  APPLIED: 10,     // 申請完了・採択待ち
  ADOPTED: 11,     // 採択・入金待ち
  FOLLOWUP: 12,    // アフターフォロー中
  COMPLETED: 13,   // 案件完了
};

// 練習生（users.role == "trainee"）は本番の Callable を使えない（2026-10-20 テストモード）。止めるのは下の requireStaff。
// 画面は練習中に Functions を呼ばない（admin/js/fn.js）が、SDK から直接呼べば届いてしまうので、サーバーでも止める。
// Admin SDK は Firestore ルールを迂回するため、ルールの拒否だけでは足りない（Codex レビュー指摘）。
// 2026-12-12 CRM改良 2-1d（ズレ一覧 R9）: 最後まで独自の判定（rejectTrainee＋直書き）を持っていた notifyShipment も
// requireStaff に寄せたので、rejectTrainee は外した。

// 案件番号の自動採番
async function getNextCaseNumber() {
  const counterRef = db.collection("_counters").doc("cases");
  const result = await db.runTransaction(async (tx) => {
    const doc = await tx.get(counterRef);
    const next = (doc.exists ? doc.data().value : 0) + 1;
    tx.set(counterRef, { value: next });
    return next;
  });
  return result;
}

// 見積番号の採番（年ごとに 0001 から）: EST-2026-0001
const quoteYearJst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).slice(0, 4);
const formatQuoteNumber = (year, n) => `EST-${year}-${String(n).padStart(4, "0")}`;
async function getNextQuoteNumber() {
  const year = quoteYearJst();
  const counterRef = db.collection("_counters").doc(`quotes_${year}`);
  const next = await db.runTransaction(async (tx) => {
    const d = await tx.get(counterRef);
    const n = (d.exists ? d.data().value : 0) + 1;
    tx.set(counterRef, { value: n });
    return n;
  });
  return formatQuoteNumber(year, next);
}

// 問い合わせの「ご希望」（2026-09-05 MTG §6・決定事項10）。不正・欠落は consult 扱い。
const INQUIRY_INTENTS = ["consult", "quote", "order"];
const INQUIRY_INTENT_LABEL = {
  consult: "まず相談したい",
  quote: "見積書がほしい",
  order: "正式に申込みたい",
};
// ご希望ごとの絵文字（🛒/📥/📝）は 2026-11-30 にやめた。見出しは webhook-route.js の NOTIFY_HEADS（【新規】【新規・ご発注】）
function normalizeIntent(v) {
  return INQUIRY_INTENTS.includes(v) ? v : "consult";
}

// 推測不能なトークン（128bit）。leadTokens のID・見積もりの accessToken に使う
function newToken() {
  return require("crypto").randomBytes(16).toString("hex");
}
function daysFromNow(n) {
  return admin.firestore.Timestamp.fromDate(new Date(Date.now() + n * 24 * 60 * 60 * 1000));
}

// 同じメール＋同じ事業所名で、まだ動いている案件（失注・完了以外）があれば返す。
// 問い合わせ→見積もりと進んだ事業所の案件が2件に割れないようにするため（2026-09-06）。
// contactEmail の等価条件だけで引き、並べ替えは手元で行う（複合インデックス不要）。
// 2026-10-24 事業所の編集・統合（設計 §7.2）: 事業所名を直したり統合したりすると、旧名で来た次の問い合わせが
// 完全一致に掛からず重複が再発する。完全一致が無いときだけ、候補の事業所（offices）を読み、
// 名前の正規化（空白・括弧の違い）と aliases（旧名・統合で消えた側の名前）でも一致とみなす。
// 受け取った本文のメール・電話を半角に直す（案件・見積に保存する前・検索キーに使う前に通す。2026-10-28 #377）
function normalizeContactBody(body) {
  if (body && typeof body === "object") {
    if (body.email != null) body.email = normalizeEmail(body.email);
    if (body.phone != null) body.phone = normalizePhone(body.phone);
  }
  return body;
}

// 完全一致があれば従来と同じ案件を返す（新しい順で最初の完全一致）。
// caseType（CRM の事業種別）を渡すと、事業種別が入っていて違う案件は候補から外す（2026-12-04）。
// 助成金の申請は介護事業所番号ごとに1回で、複数のサービスを行う事業所は区分ごとの助成限度額の合計まで
// 申請できる（交付要綱 第4条・別表）。CRM では「1事業（事業種別）＝1案件」で扱うので（2026-11-01 次田さん決定）、
// 同じ事業所の別のサービスの見積もりを、別の事業種別の案件の版として上書きしない。事業種別が空の案件は従来どおり候補に残す。
async function findActiveCase(rawEmail, officeName, caseType) {
  return (await findActiveCaseDetail(rawEmail, officeName, caseType)).existing;
}

// findActiveCase の中身。sibling＝事業種別が違うので外した案件のうち、同じ事業所（名前・メール）のもの
// （新しい案件を作るとき、事業所の記録 offices をそこから使い回すため・2026-12-04 独立レビュー 中-1）。
async function findActiveCaseDetail(rawEmail, officeName, caseType) {
  const email = normalizeEmail(rawEmail); // 半角で保存した案件と照合する
  if (!email) return { existing: null, sibling: null };
  // 同じメールの案件が多い事業所でも取りこぼさないよう、受信日の新しい順に全件見る
  // （contactEmail の等価 + receivedAt の並べ替えは単一フィールドの複合なので既定インデックスで通る）
  const snap = await db.collection("cases")
    .where("contactEmail", "==", email)
    .orderBy("receivedAt", "desc")
    .get();
  const active = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => c.status !== STATUS.LOST && c.status !== STATUS.COMPLETED);
  const typeOf = (c) => (typeof c.serviceType === "string" ? c.serviceType.trim() : "");
  const same = caseType ? active.filter((c) => !typeOf(c) || typeOf(c) === caseType) : active;
  const existing = await matchOfficeCase(same, officeName);
  if (existing || !caseType) return { existing, sibling: null };
  const other = active.filter((c) => typeOf(c) && typeOf(c) !== caseType);
  return { existing: null, sibling: await matchOfficeCase(other, officeName) };
}

// 案件の一覧から、事業所名が合う案件（完全一致 → 事業所の別名・統合の読み替え）を新しい順に1件
async function matchOfficeCase(list, officeName) {
  const exact = list.find((c) => (c.officeName || "") === (officeName || ""));
  if (exact) return exact;
  if (!list.length) return null;
  const om = await loadOfficeMerge();
  const officeCache = new Map(); // 同じ事業所は1回だけ読む
  for (const c of list) {
    let office = null;
    if (c.officeId) {
      const oid = String(c.officeId);
      if (!officeCache.has(oid)) {
        try {
          const od = await db.collection("offices").doc(oid).get();
          officeCache.set(oid, od.exists ? od.data() : null);
        } catch (e) {
          console.warn("findActiveCase: offices の読み取りに失敗", oid, e.message);
          officeCache.set(oid, null);
        }
      }
      office = officeCache.get(oid);
    }
    if (om.nameMatchesOffice(officeName, c.officeName, office)) return c;
  }
  return null;
}

// 継続トークンを発行して、その後の見積もり・申し込みを同じ案件に繋ぐ
async function issueLeadToken(caseId, officeId, prefill) {
  const token = newToken();
  await db.collection("leadTokens").doc(token).set({
    caseId, officeId, email: prefill.email || "",
    prefill,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt: daysFromNow(30),
    usedFor: [],
  });
  return token;
}
async function readLeadToken(token) {
  if (!token || typeof token !== "string" || !/^[0-9a-f]{32}$/.test(token)) return null;
  const d = await db.collection("leadTokens").doc(token).get();
  if (!d.exists) return null;
  const t = d.data();
  if (t.expiresAt && t.expiresAt.toMillis() < Date.now()) return null;
  return { id: d.id, ...t };
}

// LP問い合わせの通知メール（事務局宛）。
// 2026-09-09 まで、この通知は外部サービス（Formspree）が担っていた。そこへ問い合わせの内容
// （氏名・連絡先・住所）がそのまま渡っていたため、タダカヨのサーバーから送る形に置き換えた。
// ⚠️ 宛先は設定の送信元アドレス（＝自分たちの受信箱）に固定する。入力値を宛先にしない
//    （公開エンドポイントなので、宛先を外から指定できると迷惑メールの踏み台になる）。
// 送信に失敗しても問い合わせの受付そのものは止めない（Chat通知と同じ扱い）。
async function notifyInquiryMail({ officeName, corpName, name, phone, email, postalCode,
                                   prefecture, city, addressDetail, message, caseNumber, caseId, existing }) {
  try {
    const box = (await getSettings()).gmailSender || GMAIL_SENDER;
    const addr = [postalCode ? `〒${postalCode}` : "", prefecture, city, addressDetail]
      .filter(Boolean).join(" ");
    const head = existing
      ? `既存の案件 #${caseNumber} に追記されました（同じ事業所からの再問い合わせ）`
      : `新しい案件 #${caseNumber} として登録しました`;
    await sendGmail({
      to: box,
      subject: `【LP問い合わせ】${officeName || "（事業所名なし）"}（案件 #${caseNumber}）`,
      body:
        `${head}\n\n` +
        `法人名: ${corpName || "—"}\n` +
        `事業所名: ${officeName || "—"}\n` +
        `ご担当者: ${name || "—"}\n` +
        `電話: ${phone || "—"}\n` +
        `メール: ${email || "—"}\n` +
        `住所: ${addr || "—"}\n\n` +
        `ご相談内容:\n${message || "（記載なし）"}\n\n` +
        `--- CRM で開く ---\n` +
        `https://kjk-tadakayo-admin.web.app/case-detail.html?id=${caseId}\n`,
    });
  } catch (e) {
    console.error("問い合わせ通知メールの送信に失敗:", e.message);
  }
}

// Google Chat に通知。threadKey を渡すと、そのキーのスレッドへ返信する（無ければ新しいスレッド・2026-11-30）
async function notifyChat(webhookUrl, message, { threadKey = "" } = {}) {
  if (!webhookUrl) return;
  try {
    const rq = chatRequest(webhookUrl, { text: message }, threadKey);
    await fetch(rq.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rq.body),
    });
  } catch (e) {
    console.error("Chat通知失敗:", e.message);
  }
}

// ===== Callable の共通認可（2026-10-21 設計 §4 P）=====
// users/{email} に登録があり active===true の人だけ通す。allow:
//   "viewer" … 登録済み・有効なら誰でも／"editor" … 閲覧のみ（viewer）以外／"admin" … 管理者のみ
// firestore.rules の isRegistered / isEditor / isAdmin と同じ考え方。users の doc id はログインのメール
// （rules と同じ）。大文字が混じる登録に備えて小文字でも引く。
// ⚠️ 呼び出す関数の SA に Firestore の読み取り権限が要る（fn-ai-sa は aiplatform.user のみだったので追加が必要）。
async function requireStaff(request, { allow = "editor" } = {}) {
  const email = String(request.auth?.token?.email || "").trim();
  if (!email || !email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
  let snap;
  try {
    snap = await db.collection("users").doc(email).get();
    if (!snap.exists && email.toLowerCase() !== email) snap = await db.collection("users").doc(email.toLowerCase()).get();
  } catch (e) {
    // 実行 SA に Firestore の読み取り権限が無いと PERMISSION_DENIED(7) の素の例外になる。画面には分かる文言で返す（レビュー指摘 9）
    console.error("requireStaff: users の読み取りに失敗", e && e.code, (e && e.message) || e);
    throw new HttpsError("internal", "権限の確認に失敗しました（サービスアカウントの Firestore 読み取り権限を確認）");
  }
  const user = snap.exists ? snap.data() : null;
  // 練習生（trainee）は本番の Callable をどれも使えない（2026-10-20 テストモードの rejectTrainee をここに統合。
  // Flow.roleAllows も trainee を通さないが、分かる文言で返すため先に判定する）
  if (user && user.role === "trainee") {
    throw new HttpsError("permission-denied", "練習生のアカウントでは本番の操作はできません（練習モードで操作してください）");
  }
  if (!Flow.roleAllows(user, allow)) {
    const msg = allow === "admin" ? "この操作は管理者だけができます"
      : allow === "editor" ? "この操作をする権限がありません（閲覧のみの利用者・倉庫の利用者・未登録・無効の利用者はできません）"
        : allow === "warehouse" ? "倉庫の画面を使う権限がありません（閲覧のみの利用者・未登録・無効の利用者は使えません）"
          : "このアプリの利用権限がありません";
    throw new HttpsError("permission-denied", msg);
  }
  return { email, uid: request.auth.uid, user, name: user.name || user.displayName || request.auth?.token?.name || email };
}

// 倉庫の画面の Callable の認可（2026-10-24 設計 docs/倉庫メニュー_設計_20261024.md §9.1・§9.4）。
// 倉庫の人（role "warehouse"・users.locationIds の場所だけ）と、管理者・スタッフ（ロール未設定の登録者も含む・全保管場所）を通す。
// 閲覧のみ・練習生・未登録・無効は通さない。locationId を渡したときは、その保管場所を扱えるかも確かめる
// （出荷を操作する関数は、出荷を読んでから出荷元の場所で assertWarehouseLocation を呼ぶ）。
async function requireWarehouse(request, locationId) {
  const me = await requireStaff(request, { allow: "warehouse" });
  if (locationId !== undefined) await assertWarehouseLocation(me, locationId);
  return me;
}
async function assertWarehouseLocation(me, locationId) {
  const wr = await loadWarehouseRules();
  if (!wr.canUseLocation(me.user, locationId)) {
    throw new HttpsError("permission-denied", "この保管場所の出荷を扱う権限がありません");
  }
}

// ===== App Check 手動検証（M-1 Webhook保護・段階移行 / SECURITY_REMEDIATION M-1） =====
// onRequest(HTTP) は callable と違い App Check の自動強制が効かないため、
// クライアントが付与した X-Firebase-AppCheck ヘッダを admin.appCheck().verifyToken() で手動検証する。
// 既定で強制モード（検証失敗を 401 で弾く・fail-secure）。観察モードへ戻すには env APPCHECK_ENFORCE=false を設定。
const APPCHECK_ENFORCE = process.env.APPCHECK_ENFORCE !== "false";

async function verifyAppCheck(req) {
  const token = req.header("X-Firebase-AppCheck");
  if (!token) return { ok: false, reason: "missing-token" };
  try {
    await admin.appCheck().verifyToken(token);
    return { ok: true, reason: "verified" };
  } catch (e) {
    return { ok: false, reason: "invalid:" + ((e.errorInfo && e.errorInfo.code) || e.code || e.message || "unknown") };
  }
}

// App Check ゲート。観察モード(enforce=false)の間は弾かず、検証結果をログするのみ。
// 戻り値 true = 既にレスポンス送信済み（呼び出し側は return して処理を中断する）。
async function appCheckGate(req, res, label) {
  const r = await verifyAppCheck(req);
  if (r.ok) {
    // 観察モード中は成功も記録し、verified/failed 比率を見て Phase B 切替を判断する。
    if (!APPCHECK_ENFORCE) console.log(`[AppCheck][${label}] observe: verified`);
    return false;
  }
  if (APPCHECK_ENFORCE) {
    console.warn(`[AppCheck][${label}] reject(enforce): ${r.reason}`);
    res.status(401).json({ status: "unauthorized", reason: "app-check-failed" });
    return true;
  }
  console.warn(`[AppCheck][${label}] observe(pass-through): ${r.reason}`);
  return false;
}

// LP 問い合わせ Webhook（index.html のお問い合わせフォームから）
exports.webhookLpInquiry = onRequest(
  { region: "asia-northeast1", cors: true, secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_WEBHOOK },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }

    // App Check 検証（観察モード: APPCHECK_ENFORCE=false の間は弾かず warn のみ）
    if (await appCheckGate(req, res, "webhookLpInquiry")) return;

    try {
      const body = normalizeContactBody(req.body);
      const now = admin.firestore.FieldValue.serverTimestamp();
      const officeName = body.officeName || body.name || "";
      // ご希望（まず相談したい/見積書がほしい/正式に申込みたい）。不正・欠落は consult 扱い（2026-09-05 MTG §6）。
      const intent = normalizeIntent(body.intent);

      // 都道府県・サービス種別を確かめる（2026-12-13 P1）。都道府県の空は、画面（select required）をすり抜けた送信（#536）も含め断る。
      // サービス種別（serviceCode / serviceType）は見積もりフォームと同じ表で検証する。種別の欄が無い古い LP のページは、
      // 閉じる日（既定 2026-12-21・appConfig/settings.lpLegacyCloseDate で変えられる）の前日まで種別なしで受ける。
      // 設定は種別が来ないときだけ読む（毎回読み直す。getSettings の60秒キャッシュは使わない）。
      let lpLegacyClosed = false;
      if (!ServiceTypePlan.resolveServiceType(body.serviceCode, body.serviceType).given) {
        const lpSettingsSnap = await db.collection("appConfig").doc("settings").get();
        lpLegacyClosed = LpRules.isLpLegacyClosed(lpSettingsSnap.exists ? lpSettingsSnap.data() : {});
      }
      const lpCheck = LpRules.validateLpInquiry(body, { legacyClosed: lpLegacyClosed });
      if (!lpCheck.ok) {
        res.status(400).json({ status: "error", message: lpCheck.message });
        return;
      }
      body.prefecture = lpCheck.prefecture; // 前後の空白を除いた値で保存する
      // 届かないアドレスのまま受け付けない（2026-12-29）。空欄はこれまでどおり通す
      const lpMail = await MailAddressCheck.checkSubmittedEmail(body.email);
      if (!lpMail.ok) {
        res.status(400).json({ status: "error", code: "bad_email", message: lpMail.message });
        return;
      }
      if (body.email != null) body.email = lpMail.email;
      const lpCaseType = lpCheck.caseType; // 案件の事業種別（cases.serviceType）に入れる名前。無ければ null

      // 重複チェック（同じメール＋同じ事業所名＋5分以内）。
      // 事業所名を見ずに時刻だけで判定すると、同じ担当者が別事業所の分を
      // 続けて送ったときに2件目が誤って捨てられていた（2026-09-06 修正）。
      const recentSnap = await db
        .collection("cases")
        .where("contactEmail", "==", body.email || "")
        .where("source", "==", "lp_inquiry")
        .orderBy("receivedAt", "desc")
        .limit(1)
        .get();

      if (!recentSnap.empty) {
        const lastCase = recentSnap.docs[0].data();
        const lastTime = lastCase.receivedAt?.toDate?.() || new Date(0);
        const sameOffice = (lastCase.officeName || "") === officeName;
        if (sameOffice && Date.now() - lastTime.getTime() < 5 * 60 * 1000) {
          res.status(200).json({ status: "duplicate" });
          return;
        }
      }

      const prefill = {
        corpName: body.corpName || "", officeName, contactName: body.name || "",
        phone: body.phone || "", email: body.email || "",
        postalCode: body.postalCode || "", prefecture: body.prefecture || "", city: body.city || "",
        addressDetail: body.addressDetail || "",
      };

      // 同じ事業所の動いている案件があれば、新しく作らずそこに追記する（案件が2件に割れない）
      // 1事業＝1案件: 事業種別が違う動いている案件には足さない（見積もり webhookMitsumori と同じ）。種別なし（古い LP）は従来どおり
      const existing = await findActiveCase(body.email || "", officeName, lpCaseType || undefined);
      if (existing) {
        const token = await issueLeadToken(existing.id, existing.officeId || "", prefill);
        await db.collection("activities").add({
          caseId: existing.id, type: "memo", occurredAt: now, userId: "system",
          subject: "LP問い合わせ受信（同じ事業所からの再問い合わせ）",
          body: `ご希望: ${INQUIRY_INTENT_LABEL[intent]}\n${body.message || ""}`, attachmentUrls: [],
        });
        // 同じ事業所からの再問い合わせは、最新の希望を採用する（既存案件の inquiryIntent を更新）
        await db.collection("cases").doc(existing.id)
          .update({
            updatedAt: now, message: body.message || existing.message || "", inquiryIntent: intent,
            // 既存の案件の事業種別が空なら、今回選ばれた種別で埋める（入っていれば変えない）
            ...(lpCaseType && !(typeof existing.serviceType === "string" && existing.serviceType.trim()) ? { serviceType: lpCaseType } : {}),
          });
        const chatWebhook = await getWebhook("reception");
        const regionLp = await officeRegionLabel({ prefecture: body.prefecture, city: body.city, officeId: existing.officeId });
        // 伺える方・振り分け担当（担当が決まっていれば「👤 担当」と振り分けた人）の行（2026-12-14・12-23 変更）
        const intakeLp = await intakeLinesFor({ prefecture: body.prefecture, officeId: existing.officeId, caseId: existing.id, caseData: existing, caseNumber: existing.caseNumber });
        await notifyChat(
          chatWebhook,
          `${NOTIFY_HEADS.lpAppend}LP問い合わせ（既存の案件 #${existing.caseNumber} に追記）\nご希望: ${INQUIRY_INTENT_LABEL[intent]}\n事業所: ${regionLp}${officeName}\n担当者: ${body.name || ""}\nメッセージ: ${body.message || ""}${intakeLp}`,
          { threadKey: caseThreadKey(existing.id) }
        );
        await notifyInquiryMail({
          officeName, corpName: body.corpName || "", name: body.name || "", phone: body.phone || "",
          email: body.email || "", postalCode: body.postalCode || "", prefecture: body.prefecture || "",
          city: body.city || "", addressDetail: body.addressDetail || "", message: body.message || "",
          caseNumber: existing.caseNumber, caseId: existing.id, existing: true,
        });
        res.status(200).json({ status: "ok", caseId: existing.id, caseNumber: existing.caseNumber, token, existing: true, intent });
        return;
      }

      const caseNumber = await getNextCaseNumber();

      // 住所は「都道府県／市町村／建物名等」の3カラムで受け、表示用に結合した文字列も持つ
      // （2026-09-06 フォームに追加。offices.address は既存の読み手（出荷先プリフィル等）が
      //   結合済み文字列を前提にしているため、結合形は変えずに残す）
      const prefecture = body.prefecture || "";
      const city = body.city || "";
      const addressDetail = body.addressDetail || "";
      const officeData = {
        corpName: body.corpName || "",
        officeName,
        phone: body.phone || "",
        website: body.website || "",
        postalCode: body.postalCode || "",
        prefecture,
        city,
        addressDetail,
        address: [prefecture, city, addressDetail].filter(Boolean).join(""),
        createdAt: now,
        updatedAt: now,
      };

      const officeRef = await db.collection("offices").add(officeData);

      const caseData = {
        caseNumber,
        officeId: officeRef.id,
        officeName: officeData.officeName,
        corpName: officeData.corpName,
        contactName: body.name || "",
        contactEmail: body.email || "",
        contactPhone: body.phone || "",
        source: "lp_inquiry",
        // ご希望（まず相談したい/見積書がほしい/正式に申込みたい）。2026-09-05 MTG §6・決定事項10。
        inquiryIntent: intent,
        // 紹介元（営業上の紹介元）は未設定で作る。フォームからは判別できないため決め打ちしない。
        referralSource: null,
        // 事業種別（CRM と同じ名前。見積もりフォームと同じ表で決める）。古い LP のページから種別なしで来たときは空
        serviceType: lpCaseType,
        status: STATUS.NEW,
        assignedUserId: null,
        receivedAt: now,
        updatedAt: now,
        message: body.message || "",
        cardReaders: [],
        subsidyCategory: null,
        expectedSubsidyAmount: null,
        lostReason: null,
        orderedAt: null,
        completedAt: null,
      };

      const caseRef = await db.collection("cases").add(caseData);

      // タイムラインに自動記録
      await db.collection("activities").add({
        caseId: caseRef.id,
        type: "memo",
        occurredAt: now,
        userId: "system",
        subject: "LP問い合わせ受信",
        body: `ご希望: ${INQUIRY_INTENT_LABEL[intent]}\n${body.message || ""}`,
        attachmentUrls: [],
      });

      const chatWebhook = await getWebhook("reception");
      // 伺える地域にこの県を選んでいるスタッフへ @メンション（2026-12-04・該当者がいなければ行ごと出さない）＋振り分け担当（2026-12-14）。作ったばかりの案件に担当はいない
      const intakeNew = await intakeLinesFor({ prefecture, officeId: officeRef.id, caseData: {}, caseNumber });
      await notifyChat(
        chatWebhook,
        `${NOTIFY_HEADS[lpNewHeadKey(intent)]}LP問い合わせ [案件 #${caseNumber}]\nご希望: ${INQUIRY_INTENT_LABEL[intent]}\n事業所: ${formatRegion(prefecture, city)}${officeData.officeName}\n担当者: ${body.name || ""}\nTEL: ${body.phone || ""}\nメール: ${body.email || ""}\nメッセージ: ${body.message || ""}${intakeNew}`,
        { threadKey: caseThreadKey(caseRef.id) }
      );
      await notifyInquiryMail({
        officeName: officeData.officeName, corpName: body.corpName || "", name: body.name || "",
        phone: body.phone || "", email: body.email || "", postalCode: body.postalCode || "",
        prefecture: body.prefecture || "", city: body.city || "", addressDetail: body.addressDetail || "",
        message: body.message || "", caseNumber, caseId: caseRef.id, existing: false,
      });

      // 送信完了画面の「今すぐ見積もりを作る」用の継続トークン
      const token = await issueLeadToken(caseRef.id, officeRef.id, prefill);
      res.status(200).json({ status: "ok", caseId: caseRef.id, caseNumber, token, intent });
    } catch (e) {
      console.error("webhookLpInquiry error:", e);
      res.status(500).json({ status: "error", message: e.message });
    }
  }
);

// 見積もりツール Webhook（mitsumori.html から）— 2026-09-06 改修
// 「成約」ではなく「見積もりを作った」段階。案件は 1組織1件に寄せ、見積もりは quotes に版として残す。
//   1. 継続トークン（LP問い合わせ→見積もり）があればその案件、無ければメール＋事業所名で動いている案件、それも無ければ新規
//   2. 金額はサーバで再計算（ブラウザの値を信用しない）
//   3. quotes を作成（estNo をサーバ採番・版・品番ベースの明細・有効期限30日）。前の版は superseded
//   4. PDFの保存とメール送付は別関数 sendQuotePdf（SA_MAIL）で行う。ここでは accessToken を返す
// 利用者が見積もり画面でどの操作をしたか（2026-09-09・藤田副理事長の改修提案）。
// 同意チェックでは何も起きず、下の操作を押したときだけ記録・送付が動く。
const INTENT_LABEL = {
  download: "（PDFをダウンロード）",
  mail: "（メールで受け取る）",
  order: "（お申し込みの確認へ）",
};

// ---- 見積もり1件分の処理（案件決定・金額再計算・quotes作成）----
// 単一事業所（webhookMitsumori 従来経路）・複数事業所（offices[]経路）の両方から呼ぶ共通コア。
// groupMeta を渡すと quotes/cases に横断グループの目印だけ追加で書く（無いときは今までと同じフィールド構成のまま）。
// 区分（プラン）はサービス種別から決め直す（2026-12-04・#539）。画面が送る subsidyCategory はうのみにしない:
//   ・種別（serviceCode / serviceType）が来たら、表（functions/service-type-plan.js）で区分を決める。表に無ければ断る。
//     画面の subsidyCategory と食い違ったら、サーバーの判定を正とする（planCorrected で対応記録に残す）。
//   ・種別が来ない（種別の欄が無い古い画面のキャッシュ）ときは、閉じる日（mitsumoriLegacyCloseDate）の前日までは
//     従来どおり subsidyCategory で受ける（legacyNoService で対応記録・Chat に「種別なし」と残す）。閉じる日以降は断る。
//   ・台数は4つとも 0 以上の整数（空は 0）。補助対象は合計で決めた区分の最大台数まで、追加（自己負担）はそれぞれ 0〜10 台。
//     外れたら書き込む前に断る（マイナスの台数で最大台数の確認をすり抜けさせない・独立レビュー 中-2）。
// opts.legacyClosed: 種別なしを断る日になっているか（webhookMitsumori が appConfig と定数から決めて渡す）
const MITSUMORI_EXTRA_MAX = 10; // 見積もりページの「補助対象外」の選択肢（0〜10台）と同じ
function mitsumoriQty(v) {
  if (v === undefined || v === null || v === "") return 0;
  const n = typeof v === "number" ? v : (typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN);
  return Number.isInteger(n) && n >= 0 ? n : null;
}
function validateMitsumoriOfficeInput(o, opts = {}) {
  const sentPlan = ["houmon", "kyojyu", "other"].includes(o.subsidyCategory) ? o.subsidyCategory : null;
  const svc = ServiceTypePlan.resolveServiceType(o.serviceCode, o.serviceType);
  let planKey = sentPlan, service = null;
  if (svc.given) {
    if (!svc.entry) return { ok: false, message: "サービス種別が、助成金の対象サービスの一覧にありません" };
    service = svc.entry;
    planKey = service.plan;
  } else if (opts.legacyClosed) {
    return { ok: false, message: "サービス種別の指定がありません。お手数ですが、見積もりページを開き直してから（再読み込みしてから）お見積もりを作成してください" };
  }
  if (!planKey) return { ok: false, message: "プランの指定が不正です" };
  const btQty = mitsumoriQty(o.btSubsidyQty), usbQty = mitsumoriQty(o.usbSubsidyQty);
  const btExtra = mitsumoriQty(o.btExtraQty), usbExtra = mitsumoriQty(o.usbExtraQty);
  if ([btQty, usbQty, btExtra, usbExtra].some((n) => n === null)) {
    return { ok: false, message: "カードリーダーの台数は 0 以上の整数で指定してください" };
  }
  const max = Pricing.PLANS[planKey].maxQty;
  if (btQty + usbQty > max) {
    const what = service ? `${service.name}（${ServiceTypePlan.PLAN_SHORT[planKey]}）` : Pricing.PLANS[planKey].label;
    return { ok: false, message: `${what}の補助対象のカードリーダーは最大${max}台です` };
  }
  if (btExtra > MITSUMORI_EXTRA_MAX || usbExtra > MITSUMORI_EXTRA_MAX) {
    return { ok: false, message: `補助対象外（自己負担）のカードリーダーは、それぞれ${MITSUMORI_EXTRA_MAX}台までです` };
  }
  return {
    ok: true, planKey, service, sentPlan,
    planCorrected: !!(service && sentPlan && sentPlan !== planKey),
    legacyNoService: !svc.given,
    btQty, usbQty, btExtra, usbExtra,
    usbConnector: ["A", "C"].includes(o.usbConnector) ? o.usbConnector : null,
  };
}

// 種別なし（古い画面）の見積もりを断り始める日（JST の日付・この日を含めて以降は 400）。
// 既定は 2026-12-21（公開からおよそ2週間の目安）。appConfig/settings.mitsumoriLegacyCloseDate（"YYYY-MM-DD"）があればそちらを使う
// （延ばす・早める・"" や不正な値で既定に戻る）。閉じるのをやめたいときは遠い日付（例 "2099-12-31"）を入れる。
const MITSUMORI_LEGACY_CLOSE_DATE = "2026-12-21";
function mitsumoriLegacyCloseDateOf(settings) {
  const v = settings && typeof settings.mitsumoriLegacyCloseDate === "string" ? settings.mitsumoriLegacyCloseDate.trim() : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : MITSUMORI_LEGACY_CLOSE_DATE;
}
function isMitsumoriLegacyClosed(settings, nowMs = Date.now()) {
  const todayJst = new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10);
  return todayJst >= mitsumoriLegacyCloseDateOf(settings);
}

async function createOrUpdateMitsumoriQuote(input, groupMeta) {
  const now = admin.firestore.FieldValue.serverTimestamp();
  // 名前・住所などの欄は1行にして長さに上限を付ける（2026-11-18 セキュリティ点検 A2: 改行入りの自由文を、見積書メールの本文に運ばせない）
  const L = QuoteGuard.oneLine;
  input = {
    ...input,
    officeName: L(input.officeName, 100), corpName: L(input.corpName, 100), contactName: L(input.contactName, 60),
    postalCode: L(input.postalCode, 10), prefecture: L(input.prefecture, 10), city: L(input.city, 50),
    addressDetail: L(input.addressDetail, 200), website: L(input.website, 300),
  };
  const officeName = input.officeName || "";
  const email = normalizeEmail(L(input.email, 254));
  input = { ...input, phone: normalizePhone(L(input.phone, 30)) };

  const v = validateMitsumoriOfficeInput(input, { legacyClosed: !!input.legacyClosed });
  if (!v.ok) return { ok: false, message: v.message };
  const { planKey, btQty, usbQty, btExtra, usbExtra, usbConnector, service, sentPlan, planCorrected, legacyNoService } = v;
  const caseType = service && service.caseType ? service.caseType : null; // 案件の事業種別（cases.serviceType）に入れる値
  const calc = Pricing.computeAmounts(planKey, btQty, usbQty, btExtra, usbExtra);
  const items = Pricing.buildItems({ btQty, usbQty, btExtra, usbExtra, usbConnector });
  const amounts = {
    readers: calc.devSubsidyIncl, accompanyFee: calc.accFeeIncl, discount: calc.discount,
    subsidyPartTotal: calc.subsidyPartTotal, extraPartTotal: calc.extraPartTotal,
    totalIncl: calc.totalIncl, grantAmt: calc.grantAmt, selfPay: calc.selfPay,
  };
  // 旧フィールド互換（cases.cardReaders は BT/USB の形で読んでいる画面がある）
  const cardReaders = [];
  if (btQty > 0 || btExtra > 0) cardReaders.push({ type: "BT", subsidyQty: btQty, extraQty: btExtra });
  if (usbQty > 0 || usbExtra > 0) cardReaders.push({ type: "USB", subsidyQty: usbQty, extraQty: usbExtra, connector: usbConnector });

  // ---- 案件を決める（トークン → 既存 → 新規）----
  let caseId = null, caseNumber = null, officeId = null, lead = null, created = false;
  let sibling = null, leadSkipNote = "";
  lead = await readLeadToken(input.token);
  // 継続リンクの案件の事業種別が入っていて、見積もりの種別と違うときは、リンクを使わずに下の探し方に任せる
  // （LP で別のサービスの相談をした事業所が、別の事業種別の見積もりを作ったとき・独立レビュー 低-1）
  if (lead && caseType && lead.caseId) {
    const lc = await db.collection("cases").doc(lead.caseId).get();
    const lt = lc.exists && typeof lc.data().serviceType === "string" ? lc.data().serviceType.trim() : "";
    if (lt && lt !== caseType) {
      leadSkipNote = `\n継続リンクの案件 #${lc.data().caseNumber}（事業種別 ${lt}）とは種別が違うため、そのリンクの案件には入れていません`;
      lead = null;
    }
  }
  if (lead) { caseId = lead.caseId; officeId = lead.officeId || null; }
  if (!caseId) {
    const found = await findActiveCaseDetail(email, officeName, caseType);
    const existing = found.existing;
    sibling = found.sibling;
    if (existing) { caseId = existing.id; officeId = existing.officeId || null; caseNumber = existing.caseNumber; }
  }
  if (caseId && caseNumber == null) {
    const cd = await db.collection("cases").doc(caseId).get();
    if (cd.exists) caseNumber = cd.data().caseNumber; else caseId = null;
  }
  // 統合で消えた事業所（mergedInto あり）を指していたら、残る側に読み替える（設計 §7.2・最大5段・循環は止める）。
  // 継続トークンは統合のときに付け替えるが、統合より前に発行されて付け替えから漏れたものもここで救う。
  if (officeId) {
    const om = await loadOfficeMerge();
    officeId = await om.resolveMergedIdAsync(String(officeId), async (id) => {
      const od = await db.collection("offices").doc(id).get();
      return od.exists ? od.data() : undefined;
    });
  }

  const prefecture = input.prefecture || "", city = input.city || "", addressDetail = input.addressDetail || "";
  let splitNote = "";
  if (!caseId) {
    created = true;
    caseNumber = await getNextCaseNumber();
    const officeData = {
      corpName: input.corpName || "", officeName,
      postalCode: input.postalCode || "", prefecture, city, addressDetail,
      address: [prefecture, city, addressDetail].filter(Boolean).join(""),
      phone: input.phone || "", website: input.website || "",
      createdAt: now, updatedAt: now,
    };
    // 同じ事業所（名前・メール）の別の事業種別の案件があれば、事業所の記録はそれを使い回す（offices を割らない・独立レビュー 中-1）
    if (sibling && sibling.officeId) {
      const om = await loadOfficeMerge();
      const sid = await om.resolveMergedIdAsync(String(sibling.officeId), async (id) => {
        const od = await db.collection("offices").doc(id).get();
        return od.exists ? od.data() : undefined;
      });
      const sd = sid ? await db.collection("offices").doc(sid).get() : null;
      if (sd && sd.exists) officeId = sid;
    }
    if (sibling) {
      splitNote = `\n同じ事業所の案件 #${sibling.caseNumber}（事業種別 ${String(sibling.serviceType || "").trim()}）とは別の事業種別のため、新しい案件に分けました`
        + (officeId ? "（事業所の記録は共通）" : "");
    }
    if (!officeId) {
      const officeRef = await db.collection("offices").add(officeData);
      officeId = officeRef.id;
    }
    const caseRef = await db.collection("cases").add({
      caseNumber, officeId, officeName, corpName: officeData.corpName,
      contactName: input.contactName || "", contactEmail: email, contactPhone: input.phone || "",
      source: "mitsumori_quote", referralSource: null,
      status: STATUS.CONFIRMING, assignedUserId: null,
      receivedAt: now, updatedAt: now,
      subsidyPlan: calc.plan.label, cardReaders, subsidyCategory: planKey,
      expectedSubsidyAmount: calc.grantAmt, totalAmount: calc.totalIncl,
      specialDiscount: calc.discount, selfPay: calc.selfPay,
      lostReason: null, orderedAt: null, completedAt: null,
      ...(caseType ? { serviceType: caseType } : {}),
    });
    caseId = caseRef.id;
  }

  // ---- 直近5分に「まったく同じ内容」の見積もりがあればそれを返す（二重送信の抑止） ----
  // 金額だけで判定すると、USBの口を変えた・補助対象と追加の内訳を入れ替えた等で
  // 合計が同額になる別構成まで握りつぶしてしまうため、プランと明細も突き合わせる。
  const sameConfig = (q) => q.plan === planKey
    && (q.serviceCode || null) === (service ? service.code : null)
    && JSON.stringify((q.items || []).map((i) => [i.sku, i.connector || null, Number(i.subsidyQty) || 0, Number(i.extraQty) || 0]))
       === JSON.stringify(items.map((i) => [i.sku, i.connector || null, Number(i.subsidyQty) || 0, Number(i.extraQty) || 0]))
    && q.amounts?.totalIncl === amounts.totalIncl;
  const prevSnap = await db.collection("quotes").where("caseId", "==", caseId).get();
  const prevQuotes = prevSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.version || 0) - (a.version || 0));
  const latest = prevQuotes[0] || null;
  if (latest && latest.createdAt && Date.now() - latest.createdAt.toMillis() < 5 * 60 * 1000
      && sameConfig(latest)) {
    return {
      ok: true, duplicate: true, created, caseId, caseNumber, officeName,
      groupId: latest.groupId || null,   // 既存の版を返すときは、その版が持つグループIDを応答に使う（新採番とズレないように）
      quoteId: latest.id, estNo: latest.estNo, version: latest.version, quoteToken: latest.accessToken,
      validUntil: latest.validUntil?.toDate?.() || null, calc, cardReaders,
      consentEntry: orderConsentQuoteEntry(latest), // 承諾書に焼き込む形（第2段・スイッチがオンのときだけ応答に載せる）
    };
  }

  // ---- 見積もりを作成（前の版は superseded） ----
  // 見積番号は案件ごとに引き継ぎ、版だけ上げる。
  // 事業所は「EST-… の第2版」として受け取れる（番号が毎回変わると、どれが最新か分からなくなる）。
  const version = (latest?.version || 0) + 1;
  const estNo = latest?.estNo || await getNextQuoteNumber();
  const accessToken = newToken();
  const validUntil = daysFromNow(30);
  const batch = db.batch();
  for (const q of prevQuotes) {
    if (q.status === "issued") batch.update(db.collection("quotes").doc(q.id), { status: "superseded", supersededAt: now });
  }
  const quoteRef = db.collection("quotes").doc();
  const quoteData = {
    caseId, officeId, caseNumber, estNo, version, plan: planKey, planLabel: calc.plan.label,
    items, amounts, status: "issued", supersedes: latest ? latest.id : null,
    validUntil, createdVia: "web", createdAt: now,
    contactEmail: email, contactName: input.contactName || "", officeName, corpName: input.corpName || "",
    accessToken, pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null,
    leadToken: lead ? lead.id : null,
    // 事業所が選んだサービス種別（交付要綱 別添の名称とコード・2026-12-04）。古い画面から（種別なし）は null
    serviceType: service ? service.name : null, serviceCode: service ? service.code : null,
  };
  if (groupMeta) Object.assign(quoteData, { groupId: groupMeta.groupId, groupIndex: groupMeta.groupIndex, groupSize: groupMeta.groupSize });
  // 出荷の参照（shipmentId/shipmentNo）は新しい版に引き継がない（2026-10-21 レビュー指摘 3）。
  // 二重の下書きの再発防止は、申込のトランザクションが案件の出荷を見て使い直すこと（Flow.planWebShipment）で行う。
  // 引き継ぐと、未申込の版で reviseQuote したときに申込済みの出荷の下書きが上書きされる。
  batch.set(quoteRef, quoteData);
  const caseUpdate = {
    latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now,
    subsidyPlan: calc.plan.label, cardReaders, subsidyCategory: planKey,
    expectedSubsidyAmount: calc.grantAmt, totalAmount: calc.totalIncl,
    specialDiscount: calc.discount, selfPay: calc.selfPay,
  };
  if (groupMeta) caseUpdate.quoteGroupId = groupMeta.groupId;
  let caseTypeNote = "";
  if (!created) {
    const cd = await db.collection("cases").doc(caseId).get();
    // 案件の事業種別: 空なら見積もりの種別で埋める。入っていて違うときは書き換えず、対応記録に残す（スタッフが確かめる）
    const curType = cd.exists && typeof cd.data().serviceType === "string" ? cd.data().serviceType.trim() : "";
    if (caseType && !curType) caseUpdate.serviceType = caseType;
    else if (caseType && curType !== caseType) caseTypeNote = `\n⚠ 案件の事業種別（${curType}）と、見積もりで選ばれた種別（${caseType}）が違います。案件の事業種別は書き換えていません。確かめてください`;
    if (cd.exists && cd.data().status === STATUS.NEW) {
      caseUpdate.status = STATUS.CONFIRMING;
      Object.assign(caseUpdate, Flow.statusChangePatch(STATUS.CONFIRMING, now)); // 進み具合の帯（§C13）: 状態が変わるときだけ
    }
    // 事業所の住所が空なら見積もりフォームの入力で埋める
    if (officeId && prefecture) {
      const od = await db.collection("offices").doc(officeId).get();
      if (od.exists && !od.data().prefecture) {
        batch.update(db.collection("offices").doc(officeId), {
          postalCode: input.postalCode || "", prefecture, city, addressDetail,
          address: [prefecture, city, addressDetail].filter(Boolean).join(""), updatedAt: now,
        });
      }
    }
  }
  batch.update(db.collection("cases").doc(caseId), caseUpdate);
  batch.set(db.collection("activities").doc(), {
    caseId, type: "memo", occurredAt: now, userId: "system",
    subject: `見積もりを作成（${estNo}・v${version}）`,
    body: `${service ? `サービス種別: ${service.name}（${service.code}）` : "サービス種別: なし（種別の欄が無い古い画面から。プランは画面の指定のまま）"}\n`
      + (planCorrected ? `プラン: 画面の指定（${Pricing.PLANS[sentPlan].label}）ではなく、サービス種別から決めた区分で作りました\n` : "")
      + `プラン: ${calc.plan.label}\n構成: ${cardReaders.map((cr) => `${cr.type}×${cr.subsidyQty + cr.extraQty}台`).join(", ")}${usbConnector ? `（USB ${usbConnector === "C" ? "Type-C" : "Type-A"}）` : ""}\n合計（税込）: ${yen(calc.totalIncl)}／自己負担: ${yen(calc.selfPay)}${caseTypeNote}${splitNote}${leadSkipNote}`,
    attachmentUrls: [],
  });
  if (lead) batch.update(db.collection("leadTokens").doc(lead.id), { usedFor: admin.firestore.FieldValue.arrayUnion("quote") });
  await batch.commit();

  const crSummary = cardReaders.map((cr) => `${cr.type}×${cr.subsidyQty + cr.extraQty}台`).join(", ");
  return {
    ok: true, duplicate: false, created, caseId, caseNumber, officeName, officeId, prefecture, city,
    quoteId: quoteRef.id, estNo, version, quoteToken: accessToken, validUntil: validUntil.toDate(),
    calc, cardReaders, crSummary, serviceType: service ? service.name : null, planCorrected, legacyNoService,
    consentEntry: orderConsentQuoteEntry({ id: quoteRef.id, ...quoteData }), // 承諾書に焼き込む形（第2段）
  };
}

// 見積もりツール Webhook（mitsumori.html から）— 2026-09-06 改修・2026-09-14 複数事業所対応
// 「成約」ではなく「見積もりを作った」段階。案件は 1組織1件に寄せ、見積もりは quotes に版として残す。
//   1. 継続トークン（LP問い合わせ→見積もり）があればその案件、無ければメール＋事業所名で動いている案件、それも無ければ新規
//   2. 金額はサーバで再計算（ブラウザの値を信用しない）
//   3. quotes を作成（estNo をサーバ採番・版・品番ベースの明細・有効期限30日）。前の版は superseded
//   4. PDFの保存とメール送付は別関数 sendQuotePdf（SA_MAIL）で行う。ここでは accessToken を返す
// body.offices（配列・2〜10件）があるときは複数事業所一括経路。無いときは従来どおりの1事業所経路（挙動は変えない）。

exports.webhookMitsumori = onRequest(
  { region: "asia-northeast1", cors: true, secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_WEBHOOK },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }
    if (await appCheckGate(req, res, "webhookMitsumori")) return;

    try {
      const body = normalizeContactBody(req.body || {});
      // 届かないアドレスのまま見積もりを作らない（2026-12-29）。画面は code を見て、欄の直しをお願いする
      const mMail = await MailAddressCheck.checkSubmittedEmail(body.email);
      if (!mMail.ok) {
        res.status(400).json({ status: "error", code: "bad_email", message: mMail.message });
        return;
      }
      if (body.email != null) body.email = mMail.email;
      // 承諾書のサイン＝発注 第2段（2026-11-12）: スイッチがオンのときだけ、申込の画面に出す承諾書の条文（v1.2 全文）と
      // 各見積もりの「承諾書に焼き込む形」（consentEntry）を応答に足す。オフのときは応答を一字も変えない。
      // 公開ページは未ログインで appConfig を読めないため、スイッチの状態と条文はここで渡す（設定は毎回読み直す）。
      // 設定は毎回読み直す（getSettings は60秒キャッシュ。切り替えた直後に古い値で動かないように）
      const settingsSnap = await db.collection("appConfig").doc("settings").get();
      const settingsNow = settingsSnap.exists ? settingsSnap.data() : {};
      const consentOn = orderByConsentOn(settingsNow);
      const consentTop = consentOn ? { orderByConsent: true, consentDocument: ORDER_CONSENT_DOCUMENT } : {};
      const consentOf = (r) => (consentOn ? { consentEntry: r.consentEntry } : {});
      // 種別なし（古い画面）を断る日か（既定 2026-12-21・appConfig/settings.mitsumoriLegacyCloseDate で変えられる）
      const legacyClosed = isMitsumoriLegacyClosed(settingsNow);

      // ===== 複数事業所（offices[]）経路 =====
      if (Array.isArray(body.offices)) {
        const offices = body.offices;
        if (offices.length < 2 || offices.length > 10) {
          res.status(400).json({ status: "error", message: "offices は2〜10件で指定してください" });
          return;
        }
        // 金額計算の入力（プラン・USB口）が不正なものが1件でもあれば、書き込み前に全件検証して弾く
        for (const o of offices) {
          const v = validateMitsumoriOfficeInput(o, { legacyClosed });
          if (!v.ok) {
            res.status(400).json({ status: "error", message: `事業所「${o.officeName || ""}」: ${v.message}` });
            return;
          }
        }

        const groupId = newToken();
        const results = [];
        for (let i = 0; i < offices.length; i++) {
          const o = offices[i];
          try {
            const r = await createOrUpdateMitsumoriQuote({
              officeName: o.officeName || "", email: body.email || "",
              corpName: body.corpName || "", contactName: body.contactName || "",
              phone: o.phone || body.phone || "",
              postalCode: o.postalCode || "", prefecture: o.prefecture || "", city: o.city || "",
              addressDetail: o.addressDetail || "", website: o.website || "",
              serviceCode: o.serviceCode, serviceType: o.serviceType,
              subsidyCategory: o.subsidyCategory, btSubsidyQty: o.btSubsidyQty, usbSubsidyQty: o.usbSubsidyQty,
              btExtraQty: o.btExtraQty, usbExtraQty: o.usbExtraQty, usbConnector: o.usbConnector,
              token: i === 0 ? body.token : null, legacyClosed,
            }, { groupId, groupIndex: i, groupSize: offices.length });
            results.push(r.ok ? { ...r, officeName: o.officeName || "" } : { ok: false, officeName: o.officeName || "", message: r.message });
          } catch (e) {
            console.error("webhookMitsumori(group) office error:", o.officeName, e);
            results.push({ ok: false, officeName: o.officeName || "", message: e.message });
          }
        }

        const oks = results.filter((r) => r.ok);
        const allDuplicate = oks.length > 0 && oks.every((r) => r.duplicate) && oks.length === results.length;

        // Chat 通知はグループで1通。設定 notifyQuoteChat が true なら作った分すべて、
        // オフでも「新しい案件ができた事業所」があればその分だけ送る（振り分け担当へのメンションを届けるため・2026-12-20 次田さん決定）
        const notifySettings = await getSettings();
        const quoteNotifyAll = notifySettings.notifyQuoteChat === true;
        const toNotify = oks.filter((r) => !r.duplicate && (quoteNotifyAll || r.created === true));
        if (toNotify.length > 0) {
          const chatWebhook = await getWebhook("reception");
          const regions = await Promise.all(toNotify.map((r) => officeRegionLabel(r)));
          // 事業所ごとに県・担当が違うことがあるので、行は案件ごとに作る（全部同じなら1組にまとめる・2026-12-14）
          const intakeG = await intakeLinesFor(toNotify.map((r) => ({ prefecture: r.prefecture, officeId: r.officeId, caseId: r.caseId, caseNumber: r.caseNumber })));
          await notifyChat(
            chatWebhook,
            `${NOTIFY_HEADS.quote}見積もり作成（${toNotify.length}事業所・${body.corpName || ""}）\n`
            + toNotify.map((r, i) => `・${r.estNo} ${regions[i]}${r.officeName}（${r.serviceType ? `${r.serviceType}・` : ""}${r.calc.plan.label}）${yen(r.calc.totalIncl)}${r.legacyNoService ? "　⚠ サービス種別なし（古い画面）" : ""}`).join("\n")
            + intakeG,
            { threadKey: threadKeyFor(toNotify.map((r) => r.caseId), groupId) }
          );
        }

        // 一部の事業所だけ失敗したときは "partial"、全件失敗は "error" にして、画面が「全件成功」と誤表示しないようにする（Codex レビュー P1・2026-09-14）
        const failedOffices = results.filter((r) => !r.ok);
        const groupStatus = allDuplicate ? "duplicate" : failedOffices.length === 0 ? "ok" : oks.length > 0 ? "partial" : "error";
        res.status(groupStatus === "error" ? 500 : 200).json({
          ...consentTop,
          status: groupStatus,
          message: failedOffices.length ? `${failedOffices.length}件の事業所の見積もりを作成できませんでした（${failedOffices.map((r) => r.officeName || "事業所").join("、")}）` : undefined,
          // 全件が既存の版（duplicate）なら、その版に保存されている groupId を返す（今回採番した値は書き込まれていない）
          groupId: (allDuplicate && oks[0]?.groupId) ? oks[0].groupId : groupId,
          quotes: results.map((r) => r.ok
            ? {
                caseId: r.caseId, caseNumber: r.caseNumber, quoteId: r.quoteId, estNo: r.estNo, version: r.version,
                quoteToken: r.quoteToken, validUntil: r.validUntil ? r.validUntil.toISOString() : null, officeName: r.officeName,
                ...consentOf(r),
              }
            : { officeName: r.officeName, error: r.message }),
        });
        return;
      }

      // ===== 従来の1事業所経路（挙動は変えない）=====
      const email = body.email || "";
      const r = await createOrUpdateMitsumoriQuote({
        officeName: body.officeName || "", email,
        corpName: body.corpName || "", contactName: body.contactName || "", phone: body.phone || "",
        postalCode: body.postalCode || "", prefecture: body.prefecture || "", city: body.city || "",
        addressDetail: body.addressDetail || "", website: body.website || "",
        serviceCode: body.serviceCode, serviceType: body.serviceType,
        subsidyCategory: body.subsidyCategory, btSubsidyQty: body.btSubsidyQty, usbSubsidyQty: body.usbSubsidyQty,
        btExtraQty: body.btExtraQty, usbExtraQty: body.usbExtraQty, usbConnector: body.usbConnector,
        token: body.token, legacyClosed,
      });
      if (!r.ok) { res.status(400).json({ status: "error", message: r.message }); return; }

      if (r.duplicate) {
        res.status(200).json({
          status: "duplicate", caseId: r.caseId, caseNumber: r.caseNumber, quoteId: r.quoteId, estNo: r.estNo,
          version: r.version, quoteToken: r.quoteToken, validUntil: r.validUntil ? r.validUntil.toISOString() : null,
          ...consentTop, ...consentOf(r),
        });
        return;
      }

      // 見積もりを受け取っただけの段階では Chat に流さない（2026-09-11 次田さん判断・藤田副理事長の改修提案 REQ-03）。
      // 設定画面の「見積もりが作られたときも Chat に通知する」を入れたときだけ送る。**既定は送らない**。
      // ただし、この見積もりで**新しい案件ができたとき**は設定に関係なく送る。担当のいない案件を振り分け担当に知らせるため
      // （作り直し・同じ案件への2通目は今までどおり設定に従う・2026-12-20 次田さん決定）。
      // 相談・お申し込みの通知（webhookLpInquiry・acceptQuote）はこの設定に関係なく従来どおり送る。
      const notifySettings = await getSettings();
      if (notifySettings.notifyQuoteChat === true || r.created === true) {
        const chatWebhook = await getWebhook("reception");
        const regionQ = await officeRegionLabel(r);
        const intakeQ = await intakeLinesFor({ prefecture: r.prefecture, officeId: r.officeId, caseId: r.caseId, caseNumber: r.caseNumber });
        await notifyChat(
          chatWebhook,
          `${NOTIFY_HEADS.quote}見積もり作成 ${r.estNo}（v${r.version}）${INTENT_LABEL[body.intent] || ""} [案件 #${r.caseNumber}${r.created ? "・新規" : ""}]\n事業所: ${regionQ}${r.officeName} (${body.corpName || ""})\n担当者: ${body.contactName || ""}\nメール: ${email}\n${r.legacyNoService ? "⚠ サービス種別なし（古い画面）。区分が合っているか確かめてください" : `サービス種別: ${r.serviceType}`}\nプラン: ${r.calc.plan.label}\n構成: ${r.crSummary}\n金額: ${yen(r.calc.totalIncl)}（自己負担 ${yen(r.calc.selfPay)}）${intakeQ}`,
          { threadKey: caseThreadKey(r.caseId) }
        );
      }

      res.status(200).json({ status: "ok", caseId: r.caseId, caseNumber: r.caseNumber, quoteId: r.quoteId, estNo: r.estNo, version: r.version,
        quoteToken: r.quoteToken, validUntil: r.validUntil.toISOString(), ...consentTop, ...consentOf(r) });
    } catch (e) {
      console.error("webhookMitsumori error:", e);
      res.status(500).json({ status: "error", message: e.message });
    }
  }
);

// ===== 見積書PDFの保存と事業所へのメール送付（2026-09-06）=====
// PDF は見積もりページ（ブラウザ）が html2pdf で作って base64 で送る（領収書メールと同じ経路）。
// SA_WEBHOOK には Gmail/Storage の権限が無いので、SA_MAIL で動く別関数にしている。
// 呼び出しの正当性は quotes.accessToken（webhookMitsumori が返した quoteToken）で確認する。
const QUOTE_BUCKET = `${VERTEX_PROJECT}.firebasestorage.app`;
async function storeQuotePdfFile(caseId, filename, pdfBase64) {
  const token = require("crypto").randomUUID();
  const path = `quotes/${caseId}/${filename}`;
  const file = admin.storage().bucket(QUOTE_BUCKET).file(path);
  await file.save(Buffer.from(pdfBase64, "base64"), {
    resumable: false,
    metadata: { contentType: "application/pdf", metadata: { firebaseStorageDownloadTokens: token } },
  });
  const url = `https://firebasestorage.googleapis.com/v0/b/${QUOTE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  return { path, url };
}
// 公開の sendQuotePdf の宛先: その見積もりに保存した contactEmail（見積もりを作ったとき画面に入っていたアドレス）だけ。
// リクエストの to/cc などは読まない。形が正しくなければ ""（＝送らない）（2026-11-18 セキュリティ点検 A2・独立レビュー R1）。
// ※ 案件（cases）の contactEmail にはしない: 継続リンク（?t=）で既存の案件に付いた見積もりでは、画面でアドレスを
//    書き換えても案件の contactEmail は変わらず、画面の「◯◯宛に送りました」と実際の宛先がずれる（代理の問い合わせでは別人に届く）。
function quoteSavedEmail(q) {
  return QuoteGuard.quoteMailRecipient(normalizeEmail(q && q.contactEmail));
}
// orderUrl … 承諾書に同意して発注できるアドレス（quoteOrderLinkForMail の結果）。"" なら今までの文面と一字一句同じ（2026-12-04）
function quoteMailText(q, { resend = false, orderUrl = "" } = {}) {
  const until = q.validUntil?.toDate ? q.validUntil.toDate().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }) : "";
  const to = [QuoteGuard.oneLine(q.corpName, 100), QuoteGuard.oneLine(q.officeName, 100)].filter(Boolean).join("　");
  const cname = QuoteGuard.oneLine(q.contactName, 60);
  return {
    subject: `${resend ? "【再送】" : ""}【NPO法人タダカヨ】お見積書（${QuoteGuard.oneLine(q.estNo, 40)}）をお送りします`,
    body:
      `${to} 御中\n${cname ? cname + " 様" : "ご担当者様"}\n\n` +
      `NPO法人タダカヨです。介護情報基盤伴走支援のお見積書をPDFで添付しました。\n\n` +
      `見積番号: ${q.estNo}（第${q.version}版）\n` +
      `プラン: ${q.planLabel || ""}\n` +
      `合計（税込）: ${yen(q.amounts?.totalIncl)}　／　助成金充当: ${yen(q.amounts?.grantAmt)}　／　自己負担: ${yen(q.amounts?.selfPay)}\n` +
      (Number(q.amounts?.pmDiscount) > 0 ? `うち値引き −${yen(q.amounts.pmDiscount)}（接続サポート等経費（伴走支援費）から）\n` : "") +
      (until ? `有効期限: ${until}\n` : "") +
      `\n` + OrderLink.quoteMailOrderGuide({ url: orderUrl, until }) +
      `NPO法人タダカヨ 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`,
  };
}
// 複数事業所の見積書を1通で送る本文・件名の正本（公開の見積もりページ sendQuotePdf の body.pdfs 経路と、職員の「まとめて事業所へ送付」staffSendQuoteGroupMail が使う・2026-12-13 U9c）。
// quotes … この通に付ける見積もり（Firestore のデータ + id）。allQuotes … まとまり全体（無ければ quotes と同じ）。合計・発注のアドレスの事業所数はこちらで数える
// opts を省いたとき（公開の経路）は、これまでの文面と一字一句同じ。
//   resend … 【再送】を頭に ／ part・parts … 2通以上に分けるとき件名の終わりに（1/2）と本文に案内 ／ withTotalPdf … 合計見積書PDFも付けるとき本文に一文
async function quoteGroupMailText(quotes, { orderUrl = "", until = "", allQuotes = null, resend = false, part = 1, parts = 1, withTotalPdf = false } = {}) {
  const R = await loadQuoteGroupSend();
  const all = allQuotes && allQuotes.length ? allQuotes : quotes;
  const first = quotes[0];
  const lines = quotes.map((q) =>
    `・${q.estNo}（${QuoteGuard.oneLine(q.officeName, 100)}） 合計 ${yen(q.amounts?.totalIncl)}／自己負担 ${yen(q.amounts?.selfPay)}`).join("\n");
  const grandTotal = all.reduce((a, q) => a + (Number(q.amounts?.totalIncl) || 0), 0);
  const corp = QuoteGuard.oneLine(first.corpName, 100);
  const cname = QuoteGuard.oneLine(first.contactName, 60);
  const subject = R.groupMailSubject({ count: quotes.length, part, parts, resend });
  let head = `NPO法人タダカヨです。介護情報基盤伴走支援のお見積書をPDFで添付しました。\n`;
  if (withTotalPdf) head += `法人全体の合計見積書（${all.length}事業所分）もあわせて添付しています。\n`;
  if (parts > 1) head += `事業所が多いため、${parts}通に分けてお送りしています（このメールは${part}通目です）。\n`;
  const body =
    `${corp} 御中\n${cname ? cname + " 様" : "ご担当者様"}\n\n` +
    head + `\n` +
    `${lines}\n\n法人合計（税込）: ${yen(grandTotal)}${all.length !== quotes.length ? `（全${all.length}事業所）` : ""}\n\n` +
    OrderLink.quoteMailOrderGuide({ url: orderUrl, until, count: all.length }) +
    `NPO法人タダカヨ 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`;
  return { subject, body };
}
// 職員の送付（saveQuotePdf＝初回・resendQuoteMail＝再送）で実際に送る「宛先・cc・件名・本文・添付名」を作る正本（2026-12-13 U8）。
// 実際の送信と、画面の確認「詳細を見る」（resendQuoteMail の dryRun）が必ず同じ道を通るよう、ここ1か所で作る（読むだけ・書き込みなし）。
//   flow "resend" … 再送。宛先は toOverride（案件のいまのメール）→見積もりの contactEmail。送付済み（mailedAt あり）なら件名の頭に【再送】
//   flow "pdf"    … PDFの保存と同時の送付（初回）。宛先は見積もりの contactEmail。件名に【再送】は付けない（saveQuotePdf は送付済みなら送らない）
async function quoteMailPlan(q, { flow = "resend", toOverride = "" } = {}) {
  const resend = flow === "resend" ? !!q.mailedAt : false;
  const to = normalizeEmail(flow === "resend" ? (toOverride || q.contactEmail) : q.contactEmail);
  const m = quoteMailText(q, { resend, orderUrl: (await quoteOrderLinkForMail([q])).url });
  return { to, cc: GMAIL_SENDER, subject: m.subject, body: m.body, attachmentName: `${q.estNo}.pdf` };
}
// 見積書メールに載せる「承諾書に同意して発注する」アドレス（2026-12-04）。載せてよいときだけアドレス、だめなら ""。
// スイッチ appConfig/settings.orderByConsent がオン（毎回読み直す）・発行中・最新の版・有効期限内・まとめは同じグループ、のときだけ
// （判定は acceptQuote の承諾書の道と同じ OrderLink.checkQuoteOrderLink）。読み取りに失敗したら載せない（メールは今の文面で送る）。
// quotes … 見積もり（Firestore のデータ + id）。まとめて1通で送るときは全事業所ぶん
async function quoteOrderLinkForMail(quotes) {
  try {
    const list = (quotes || []).filter(Boolean);
    if (!list.length) return { url: "", until: "" };
    if (!(await readOrderByConsentFresh())) return { url: "", until: "" };
    const entries = [];
    for (const q of list) {
      const sib = await db.collection("quotes").where("caseId", "==", q.caseId).get();
      entries.push({ quote: q, siblings: sib.docs.map((d) => ({ id: d.id, ...d.data() })) });
    }
    if (!OrderLink.checkQuoteOrderLink({ settingsOn: true, entries, nowMs: Date.now() }).ok) return { url: "", until: "" };
    const url = OrderLink.quoteOrderLinkUrl(OrderLink.LP_BASE_URL, list.map((q) => ({ quoteId: q.id, quoteToken: q.accessToken })));
    const untils = list.map((q) => (q.validUntil?.toDate ? q.validUntil.toDate().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }) : "")).filter(Boolean).sort();
    return { url, until: url ? (untils[0] || "") : "" };
  } catch (e) {
    console.warn("quoteOrderLinkForMail: 発注のアドレスを作れませんでした（メールは今の文面で送ります）:", e.message);
    return { url: "", until: "" };
  }
}
// 見積もりIDから（作った直後・改版の直後に、書いた見積もりを読み直して判定する）。失敗しても例外にしない
async function quoteOrderLinkForMailById(quoteId) {
  try {
    if (!quoteId) return { url: "", until: "" };
    const snap = await db.collection("quotes").doc(String(quoteId)).get();
    return snap.exists ? await quoteOrderLinkForMail([{ id: snap.id, ...snap.data() }]) : { url: "", until: "" };
  } catch (e) {
    console.warn("quoteOrderLinkForMailById:", e.message);
    return { url: "", until: "" };
  }
}
async function sendGmail({ to, cc, subject, body, attachments }) {
  const sender = (await getSettings()).gmailSender || GMAIL_SENDER;
  const token = await gmailAccessToken(sender);
  const raw = buildRawMessage({ to, cc, subject, body, sender, attachments });
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`,
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw }) }
  );
  if (!res.ok) {
    const t = await res.text();
    console.error("Gmail send (quote) failed:", res.status, t);
    throw new Error(`Gmail送信に失敗しました（${res.status}）`);
  }
  return { sender, id: (await res.json()).id };
}

// 見積書メールの送信数の上限（2026-11-18 §C19）。公開の入口 sendQuotePdf だけが使う（職員の送信には使わない）。
// 送ってよければ { ok:true, release }（送信に失敗したら release() で予約を戻す）、だめなら { ok:false, code, message }。
//   code は画面に返す理由コード（rate_limited_recipient / rate_limited_total / rate_limit_error）、message は CRM に残す職員向けの文。
// 予約そのものが失敗したときは送らない（上限を確かめられないまま送らない）。見積書の保存・表示はそのまま。
async function reserveQuoteMailSlot(to) {
  let r;
  try {
    r = await QuoteRateLimit.reserveQuoteMail(db, to, { FieldValue: admin.firestore.FieldValue, Timestamp: admin.firestore.Timestamp });
  } catch (e) {
    console.error("sendQuotePdf: 送信数の予約に失敗:", e.message);
    return { ok: false, code: "rate_limit_error", message: QuoteRateLimit.STAFF_MESSAGES.rate_limit_error };
  }
  if (r.ok) return r;
  console.warn(`sendQuotePdf: 見積書メールの1日の上限のため送らない（${r.reason}・${QuoteRateLimit.dayLabel(r.day)}・宛先 ${QuoteRateLimit.maskEmail(to)}）`);
  if (r.alert) await alertQuoteMailTotalLimit(r.day);
  return { ok: false, code: r.reason, message: QuoteRateLimit.STAFF_MESSAGES[r.reason] };
}
async function releaseQuoteMailSlot(slot) {
  try { if (slot && slot.release) await slot.release(); } catch (e) { console.error("sendQuotePdf: 送信数の予約を戻せませんでした:", e.message); }
}
// 全体の上限に達したときの警報（その日1回だけ・予約のトランザクションで決める）。投稿先は PM（設定 pmChatWebhookUrl）、
// 空・停止なら CRM 通知の投稿先（設定 chatWebhookUrl）。sendQuotePdf は Secret CHAT_WEBHOOK_URL を読めない（SA_MAIL）ので、設定の URL だけを使う。
// 宛先・個人情報は入れない。失敗しても本体の処理は止めない。
async function alertQuoteMailTotalLimit(day) {
  try {
    const s = await getSettings();
    const url = resolveWebhook("pm", s, "") || resolveWebhook("crm", s, "");
    if (!url) { console.error("sendQuotePdf: 上限の警報の投稿先（PM・CRM の Webhook）が設定にありません"); return; }
    await postChatText(url, QuoteRateLimit.totalLimitAlertText(day));
  } catch (e) {
    console.error("sendQuotePdf: 上限の警報を Chat に送れませんでした:", maskUrl(e));
  }
}

// 見積メールの対応記録（gmail_sent）に付ける「返事待ち」の印の項目（2026-12-13 U10・次田さん決定 第4弾 決定4）。
// kind は reply-wait.js の SEND_KINDS（見積書・見積もりの案内を事業所へ送ったものだけ印を付ける。受注確定の確認などは付けない）。
// 案件のいまの状態を caseStatusAtMark に入れる（案件の状態がこれより進んだら、画面が返事待ちから外す）。
// 読めなくてもメールの送信・記録は止めない（状態なしの印になる＝「状態が進んだ」では外れない）。
async function replyMarkFor(kind, caseId) {
  try {
    const R = await loadReplyWait();
    if (!R.isReplyMarkedSend(kind)) return {};
    let st = null, gid = null;
    try {
      const cs = await db.collection("cases").doc(String(caseId)).get();
      if (cs.exists) { st = cs.data().status; gid = cs.data().quoteGroupId || null; } // まとめ見積もりに入っている案件は、まとめの ID も印に残す（返事待ちを「まとめ」で1件に数える）
    } catch (e) { console.warn("replyMarkFor: 案件の状態を読めませんでした:", e.message); }
    return R.replyMarkFields(st, gid);
  } catch (e) { console.error("replyMarkFor error:", e); return {}; }
}

// 返事待ちの印の付いた対応記録を書く（2026-12-13 U10 の見直し）。1案件に生きている印は1つ:
// 新しい印を書くのと同じバッチで、同じ案件の古い「返事待ち」を closed（closedReason: "superseded"）にする。
// 古い印を読めなくても送信・記録は止めない（新しい記録だけ書く）。印を付けない種類は今までどおり1件を書くだけ。
async function addActivityMarked(kind, caseId, data) {
  const mark = await replyMarkFor(kind, caseId);
  const ref = db.collection("activities").doc();
  const batch = db.batch();
  batch.set(ref, { ...data, ...mark });
  if (mark.awaitReply) {
    try {
      const R = await loadReplyWait();
      const olds = await db.collection("activities").where("caseId", "==", String(caseId)).where("awaitReply", "==", true).where("replyState", "==", "waiting").get();
      olds.forEach((d) => { if (d.id !== ref.id) batch.update(d.ref, R.supersededPatch({ ts: admin.firestore.FieldValue.serverTimestamp(), byActivityId: ref.id })); });
    } catch (e) { console.warn("addActivityMarked: 古い返事待ちを読めませんでした:", e.message); }
  }
  await batch.commit();
  return ref;
}

exports.sendQuotePdf = onRequest(
  { region: "asia-northeast1", cors: true, timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_MAIL },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).send("Method Not Allowed"); return; }
    if (await appCheckGate(req, res, "sendQuotePdf")) return;
    try {
      const body = req.body || {};
      const wantsMail = body.mail !== false;

      // ===== 複数事業所分をまとめて1通で送る（body.pdfs 経路）=====
      if (Array.isArray(body.pdfs)) {
        const pdfs = body.pdfs;
        if (!pdfs.length || pdfs.length > 10) {
          res.status(400).json({ status: "error", message: "pdfs は1〜10件で指定してください" });
          return;
        }
        let totalLen = 0;
        for (const p of pdfs) {
          if (!p || !p.quoteId || !p.quoteToken || typeof p.pdfBase64 !== "string") {
            res.status(400).json({ status: "error", message: "quoteId・quoteToken・pdfBase64 は必須です" });
            return;
          }
          totalLen += p.pdfBase64.length;
        }
        if (totalLen > 13_400_000) { res.status(400).json({ status: "error", message: "PDFが大きすぎます（合計10MB以下）" }); return; }
        // 中身が PDF か・1通の大きさの上限を、見積もりを読む前に確かめる（2026-11-18 A2）。以降は作り直した base64 だけを使う
        const checked = [];
        for (const p of pdfs) {
          const c = QuoteGuard.checkQuotePdf(p.pdfBase64);
          if (!c.ok) { res.status(400).json({ status: "error", message: c.message }); return; }
          checked.push(c.base64);
        }

        const quotes = [];
        for (let i = 0; i < pdfs.length; i++) {
          const p = pdfs[i];
          const ref = db.collection("quotes").doc(String(p.quoteId));
          const snap = await ref.get();
          if (!snap.exists) { res.status(404).json({ status: "error", message: "見積もりが見つかりません" }); return; }
          const q = { id: snap.id, ...snap.data() };
          if (!q.accessToken || q.accessToken !== p.quoteToken) { res.status(403).json({ status: "error", message: "この見積もりを操作する権限がありません" }); return; }
          quotes.push({ ref, q, pdfBase64: checked[i] });
        }
        if (wantsMail && quotes.every(({ q }) => q.mailedAt)) {
          res.status(200).json({ status: "already", pdfUrls: quotes.map(({ q }) => q.pdfUrl || null) });
          return;
        }

        const saves = [];
        for (const item of quotes) {
          const filename = `${item.q.estNo}-v${item.q.version}.pdf`;
          const saved = await storeQuotePdfFile(item.q.caseId, filename, item.pdfBase64);
          saves.push({ ...item, saved });
        }

        const first = saves[0].q;
        // 宛先は、先頭の見積もりに保存した contactEmail に固定する（2026-11-18 A2・R1。リクエストの値は使わない）
        const savedEmails = saves.map(({ q }) => quoteSavedEmail(q));
        const to = savedEmails[0];
        const mismatched = savedEmails.some((e) => e !== to);
        if (mismatched) console.warn("sendQuotePdf(group): 宛先メールが揃っていません。先頭を採用します。");

        let mailed = false, mailError = null, limitCode = null, slot = null;
        if (wantsMail && !to) mailError = "見積もりに宛先のメールアドレスがありません";
        if (wantsMail && to) {
          // 1日の上限（§C19）: まとめて1通は1通と数える。上限なら送らない（PDF の保存・画面の表示はそのまま）
          slot = await reserveQuoteMailSlot(to);
          if (!slot.ok) { limitCode = slot.code; mailError = slot.message; }
        }
        if (wantsMail && to && slot && slot.ok) {
          try {
            // スイッチがオンで全事業所が同意できる見積もりなら、まとめて発注できるアドレスを載せる（2026-12-04。オフは今の文面のまま）
            const link = await quoteOrderLinkForMail(saves.map(({ q }) => q));
            // 件名・本文は職員の「まとめて事業所へ送付」と同じ組み立て（quoteGroupMailText・2026-12-13 U9c。ここは追加の指定なし＝これまでの文面のまま）
            const { subject, body } = await quoteGroupMailText(saves.map(({ q }) => q), { orderUrl: link.url, until: link.until });
            const attachments = saves.map(({ q, pdfBase64 }) => ({ filename: `${q.estNo}.pdf`, mimeType: "application/pdf", contentBase64: pdfBase64 }));
            const sent = await sendGmail({ to, cc: GMAIL_SENDER, subject, body, attachments });
            mailed = true;
            for (const { q, saved } of saves) {
              await db.collection("activities").add({ // 公開ページから自動で届くメールには返事待ちの印を付けない（2026-12-13 次田さん決定）
                caseId: q.caseId, type: "gmail_sent", occurredAt: admin.firestore.FieldValue.serverTimestamp(),
                userId: "system", userName: sent.sender,
                subject: `メール送信: ${subject}`, body: `宛先: ${to}（見積書PDF添付・自動送付・${saves.length}事業所分）`, attachmentUrls: [saved.url],
              });
            }
          } catch (e) { mailError = e.message; console.error("sendQuotePdf(group) mail error:", e); }
          if (!mailed) await releaseQuoteMailSlot(slot); // 送れなかった分は数えない
        }
        for (const { ref, saved } of saves) {
          const update = { pdfPath: saved.path, pdfUrl: saved.url };
          if (wantsMail) Object.assign(update, {
            mailedAt: mailed ? admin.firestore.FieldValue.serverTimestamp() : null,
            mailedTo: mailed ? to : null, mailError: mailError || null,
          });
          await ref.update(update);
        }
        res.status(200).json({ status: "ok", mailed: wantsMail ? mailed : false, pdfUrls: saves.map(({ saved }) => saved.url), ...(limitCode ? { mailError: limitCode } : {}) });
        return;
      }

      // ===== 従来の単一見積もり経路（挙動は変えない。mail:false のときだけ保存のみ）=====
      const { quoteId, quoteToken, pdfBase64 } = body;
      if (!quoteId || !quoteToken || !pdfBase64) { res.status(400).json({ status: "error", message: "quoteId・quoteToken・pdfBase64 は必須です" }); return; }
      if (typeof pdfBase64 !== "string" || pdfBase64.length > 13_400_000) { res.status(400).json({ status: "error", message: "PDFが大きすぎます（10MB以下）" }); return; }
      // 中身が PDF か・大きさの上限（2026-11-18 A2）。以降は作り直した base64（pdf.base64）だけを使う
      const pdf = QuoteGuard.checkQuotePdf(pdfBase64);
      if (!pdf.ok) { res.status(400).json({ status: "error", message: pdf.message }); return; }
      const ref = db.collection("quotes").doc(String(quoteId));
      const snap = await ref.get();
      if (!snap.exists) { res.status(404).json({ status: "error", message: "見積もりが見つかりません" }); return; }
      const q = { id: snap.id, ...snap.data() };
      if (!q.accessToken || q.accessToken !== quoteToken) { res.status(403).json({ status: "error", message: "この見積もりを操作する権限がありません" }); return; }
      if (wantsMail && q.mailedAt) { res.status(200).json({ status: "already", pdfUrl: q.pdfUrl || null }); return; }

      const filename = `${q.estNo}-v${q.version}.pdf`;
      const saved = await storeQuotePdfFile(q.caseId, filename, pdf.base64);
      // 宛先は、この見積もりに保存した contactEmail に固定する（2026-11-18 A2・R1。リクエストの値は使わない）
      const to = quoteSavedEmail(q);
      let mailed = false, mailError = null, limitCode = null, slot = null;
      if (wantsMail && !to) mailError = "見積もりに宛先のメールアドレスがありません";
      if (wantsMail && to) {
        // 1日の上限（§C19）。上限なら送らない（PDF の保存・画面の表示はそのまま）
        slot = await reserveQuoteMailSlot(to);
        if (!slot.ok) { limitCode = slot.code; mailError = slot.message; }
      }
      if (wantsMail && to && slot && slot.ok) {
        try {
          const m = quoteMailText(q, { orderUrl: (await quoteOrderLinkForMail([q])).url });
          const sent = await sendGmail({ to, cc: GMAIL_SENDER, subject: m.subject, body: m.body,
            attachments: [{ filename: `${q.estNo}.pdf`, mimeType: "application/pdf", contentBase64: pdf.base64 }] });
          mailed = true;
          await db.collection("activities").add({ // 公開ページから自動で届くメールには返事待ちの印を付けない（2026-12-13 次田さん決定）
            caseId: q.caseId, type: "gmail_sent", occurredAt: admin.firestore.FieldValue.serverTimestamp(),
            userId: "system", userName: sent.sender,
            subject: `メール送信: ${m.subject}`, body: `宛先: ${to}（見積書PDF添付・自動送付）`, attachmentUrls: [saved.url],
          });
        } catch (e) { mailError = e.message; console.error("sendQuotePdf mail error:", e); }
        if (!mailed) await releaseQuoteMailSlot(slot); // 送れなかった分は数えない
      }
      const update = { pdfPath: saved.path, pdfUrl: saved.url };
      if (wantsMail) Object.assign(update, {
        mailedAt: mailed ? admin.firestore.FieldValue.serverTimestamp() : null,
        mailedTo: mailed ? to : null, mailError: mailError || null,
      });
      await ref.update(update);
      res.status(200).json({ status: "ok", mailed: wantsMail ? mailed : false, pdfUrl: saved.url, ...(limitCode ? { mailError: limitCode } : {}) });
    } catch (e) {
      console.error("sendQuotePdf error:", e);
      res.status(500).json({ status: "error", message: e.message });
    }
  }
);

// ===== 申し込みを受ける（2026-09-06・Phase 2）=====
// 事業所が見積もりページで「この内容で申し込む」を押したときの受け口。
//   1. 見積もりの accessToken で本人確認（ログインの仕組みを事業所に強いない）
//   2. 見積もりを accepted、案件を「受注確定」に
//   3. 出荷の下書きを自動で作る（スタッフは在庫から出すか AB Circle へ発注するかを選ぶだけにする）
//   4. 事業所へ確認メール、Chat へ通知
//
// 出荷の下書きに入れる明細は、見積書と同じ構成（カードリーダー＋伴走支援費＋金額調整）にする。
// そうしないと、そのまま発行した請求書の金額が見積書と合わない。
// 伴走支援費・金額調整は在庫のある品物ではないので nonStock: true を付け、在庫処理から外す。
function shipmentItemsFromQuote(q) {
  const items = [];
  for (const it of (q.items || [])) {
    const qty = (Number(it.subsidyQty) || 0) + (Number(it.extraQty) || 0);
    if (qty <= 0) continue;
    const unitPrice = it.sku === Pricing.SKU.BT ? Pricing.BT_PRICE : Pricing.USB_PRICE;
    items.push({ sku: it.sku, name: PRODUCT_NAMES[it.sku] || it.sku, qty, unitPrice, connection: CONNECTION_LABELS[it.sku] || "" });
  }
  const fee = Number(q.amounts?.accompanyFee) || 0;
  const ownReader = Number(q.amounts?.ownReaderIncl) || 0;
  if (fee > 0 && ownReader > 0) {
    // カードリーダーは事業所が自分で購入（0台・2026-11-28）: 出荷の「伴走支援費を任意の金額で入れる行」（manual-support-fee.js）と
    // 同じ形の1行にする。供給管理の「送付先・数量を直す」で開いても、助成区分の上限 − 事業所の購入費（priorBuyerReaderCost）の
    // 上限の検査と入力欄の復元がそのまま効く。ownReader:true は「見積もりから作った」印（請求書に購入済みの注記を出す）
    items.push(ownReaderSupportItem({ fee, ownReader, by: q.createdBy, basis: q.ownReaderBasis }));
  } else if (fee > 0) {
    const n = (q.items || []).reduce((a, i) => a + (Number(i.subsidyQty) || 0), 0);
    items.push({ sku: "support-fee", name: supportFeeItemName(n), qty: 1, unitPrice: fee, nonStock: true });
  }
  const discount = Number(q.amounts?.discount) || 0;
  if (discount > 0) {
    // 伴走支援費なし（カードリーダーのみ・2026-12-10）の金額調整には noAccompany:true の印を付ける。供給管理の「送付先・数量を直す」で
    // 開いても、台数に合わせてこの行を出し直せるようにするため（伴走支援費の行が無いので、印が無いと修正の保存で行が消える）
    items.push({ sku: "discount", name: "金額調整", qty: 1, unitPrice: -discount, nonStock: true, ...(q.amounts?.noAccompany === true ? { noAccompany: true } : {}) });
  }
  // 伴走支援費の PM 値引き（2026-11-13）。金額調整の行の下に1行（sku "discount"・pm:true）。行の名前は pm-discount.mjs の定数
  // 値引きの記録（q.pmDiscount: 誰が・理由）が無い見積もりからは、記録の無い値引きの行を作らない（2026-11-13 レビュー低-3。
  // 呼び出し側 acceptTxWrite が「記録が無いため値引きは引き継がれません」を対応記録に残す）
  const pmDiscount = Number(q.amounts?.pmDiscount) > 0 && q.pmDiscount && Number(q.pmDiscount.amount) === Number(q.amounts.pmDiscount)
    ? Number(q.amounts.pmDiscount) : 0;
  if (pmDiscount > 0) {
    if (!_pmMod) throw new Error("shipmentItemsFromQuote: pm-discount.mjs が読み込まれていません（呼び出し側で await loadPm()）");
    items.push(_pmMod.pmDiscountRow(pmDiscount));
  }
  return items;
}
// カードリーダーは事業所が自分で購入した見積もりの、伴走支援費の1行（練習の代役 practice-stubs.js にも同じ形の写し）
function ownReaderSupportItem({ fee, ownReader, by, basis }) {
  // 購入額の根拠（あれば）は任意の行のメモ（manualMemo・200字まで）に入れる＝「送付先・数量を直す」で開いたときも見える
  const memo = String(basis || "").trim().slice(0, 200);
  return { sku: "support-fee", name: SUPPORT_FEE_LABEL, qty: 1, unitPrice: Number(fee) || 0, nonStock: true,
    manual: true, manualBy: String(by || "見積もり"), manualAt: new Date().toISOString(),
    priorBuyerReaderCost: Number(ownReader) || 0, ...(memo ? { manualMemo: `購入額の根拠: ${memo}` } : {}), ownReader: true };
}
// 物の出荷が無い（明細が在庫を使わない行だけ＝伴走支援費・金額調整・値引き）か。供給管理 supply.js の noGoods と同じ考え方
function isNoGoodsItems(items) {
  const list = Array.isArray(items) ? items : [];
  return list.length > 0 && list.every((i) => i && i.nonStock);
}
// 物の出荷が無い出荷を、その場で「出荷なし」の発送済にする項目（supply.js の手で作る noGoods と同じ形・2026-11-28）。
// 受注確定（acceptTxWrite）と、受注後の改版で下書きの明細が在庫を使わない行だけになったとき（writeQuoteVersion）で使う
function noGoodsShipPatch({ name, email, now }) {
  return {
    status: "shipped", noGoods: true, deliveryMode: "ship", shippingMethod: "none", shippingFee: 0, shippingLabel: "",
    originLocationId: "", originLocationName: "", shipDate: todayJst(),
    shippedBy: String(name || ""), shippedByEmail: String(email || ""), shippedAt: now, dueRule: "net14", confirmedAt: now,
    shipNotifyStatus: "skipped", shipNotifySkippedBy: String(name || ""), shipNotifySkippedAt: now,
  };
}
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
const PAY_LABELS = { after: "伴走支援の後にお支払い", before: "先にお支払い（前払い）" };

// 出荷番号の年（JST）。以前は "SH-2026-" の固定文字列だった。
function shipmentNumberPrefix() {
  return `SH-${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).slice(0, 4)}-`;
}

// お申し込みの確認メール（事業所宛）の本文。Web の申込（単一）とスタッフの受注確定で共用する（2026-10-21 切り出し）。
// consentUrl（2026-11-12 承諾書のサイン＝発注・スイッチがオンで承諾書の記録があるときだけ）を渡すと、件名・書き出しを
// 「ご発注を承りました」にし、承諾書のアドレスを1行足す（Flow.acceptMailWording）。渡さなければ従来と一字一句同じ。
function acceptMailText({ q, agreedName, payKey, delivery, preferredDate, consentUrl = "", consentPaper = false }) {
  const d = delivery || {};
  const w = Flow.acceptMailWording(consentUrl, { paper: consentPaper });
  return {
    subject: `【NPO法人タダカヨ】${w.subjectHead}（${q.estNo}）`,
    body:
      `${[q.corpName, q.officeName].filter(Boolean).join("　")} 御中\n${String(agreedName).trim()} 様\n\n` +
      `${w.lead}\n\n` +
      `見積番号: ${q.estNo}（第${q.version}版）\n` +
      `合計（税込）: ${yen(q.amounts?.totalIncl)}　／　助成金充当: ${yen(q.amounts?.grantAmt)}　／　自己負担: ${yen(q.amounts?.selfPay)}\n` +
      (Number(q.amounts?.pmDiscount) > 0 ? `うち値引き −${yen(q.amounts.pmDiscount)}（接続サポート等経費（伴走支援費）から）\n` : "") +
      (ownReaderLine(q) ? `${ownReaderLine(q)}\n` : "") +
      `お支払い: ${PAY_LABELS[payKey]}\n` +
      `お届け先: ${[d.postalCode ? "〒" + d.postalCode : "", d.company, d.officeName, d.address].filter(Boolean).join(" ")}\n` +
      (preferredDate ? `ご希望日: ${preferredDate}\n` : "") +
      (w.consentLine ? `\n${w.consentLine}\n` : "") +
      `\nこのあと担当スタッフから、${afterContactText(q)}。\n` +
      `${w.changeNote}\n` +
      `お気づきの点は、このメールへの返信でお知らせください。\n\n` +
      `NPO法人タダカヨ 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`,
  };
}
// 複数事業所分をまとめた確認メール（Web の一括申込・スタッフのグループ受注確定で共用）。items = [{q, soNumber}]
function acceptMailTextGroup({ items, agreedName, payKey, preferredDate, consentUrl = "", consentPaper = false }) {
  const first = items[0].q;
  const w = Flow.acceptMailWording(consentUrl, { paper: consentPaper });
  const lines = items.map((r) => `・${r.q.estNo}（${r.q.officeName || ""}） 出荷 ${r.soNumber} — 合計 ${yen(r.q.amounts?.totalIncl)}（自己負担 ${yen(r.q.amounts?.selfPay)}）`).join("\n");
  return {
    subject: `【NPO法人タダカヨ】${w.subjectHead}（${items.length}事業所分）`,
    body:
      `${first.corpName || ""} 御中\n${String(agreedName).trim()} 様\n\n` +
      `${w.lead}\n\n` +
      `${lines}\n\n` +
      `お支払い: ${PAY_LABELS[payKey]}\n` +
      (preferredDate ? `ご希望日: ${preferredDate}\n` : "") +
      (w.consentLine ? `\n${w.consentLine}\n` : "") +
      `\nこのあと担当スタッフから、${afterContactText(items.map((r) => r.q))}。\n` +
      `${w.changeNote}\n` +
      `お気づきの点は、このメールへの返信でお知らせください。\n\n` +
      `NPO法人タダカヨ 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`,
  };
}

// カードリーダーは事業所が自分で購入した見積もり（2026-11-28）の、事業所向けの1行（無い見積もりは ""）。
// 確認メール（acceptMailText・acceptMailTextGroup）から使う。scripts/test-order-consent-web.mjs がこの区間を切り出して動かすため、
// 呼び名は support-fee-names.js の SUPPORT_FEE_LABEL と同じ文字列を直書きする（test-own-reader.mjs が一致を確かめる）
function ownReaderLine(q) {
  const own = Number(q && q.amounts && q.amounts.ownReaderIncl) || 0;
  return own > 0 ? `カードリーダー: 事業所さまでご購入済み（${yen(own)}・税込）。タダカヨからのご請求は接続サポート等経費（伴走支援費）のみです` : "";
}
// 伴走支援費なし（カードリーダーのみ・2026-12-10）の見積もりか。確認メールの「伴走支援の日程」の一文を外すために使う
function isNoAccompany(q) {
  return !!(q && q.amounts && q.amounts.noAccompany === true);
}
// 確認メールの「このあと〜ご連絡します」の中身。伴走支援費なしの見積もりは、伴走支援の日程の話を出さない
function afterContactText(qs) {
  const list = Array.isArray(qs) ? qs : [qs];
  const allOwn = list.every((q) => ownReaderLine(q));
  const allNoAcc = list.every((q) => isNoAccompany(q));
  if (allNoAcc) return "カードリーダーの発送についてご連絡します";
  return `${allOwn ? "" : "カードリーダーの発送と"}伴走支援の日程についてご連絡します`;
}
// 受付の Chat の最後の1行（手配の案内）。すべて物の出荷なし（カードリーダーは事業所で購入済み）なら手配は要らないので ""（2026-11-28）
function acceptChatSupplyLine(outs) {
  return (outs || []).length && outs.every((o) => o && o.noGoods) ? "" : "供給管理から「在庫から発送」か「AB Circle へ発注」を選んでください。";
}
// 出荷の「使い直し・重複」の Chat 用の注記（Web・スタッフ共通）
function acceptShipNote(r) {
  const re = r.reopenedFrom ? `🔁 ${Flow.reopenLabel(r.reopenedFrom)}（案件を「受注確定」に戻しました）。` : "";
  return [re, acceptShipNoteBody(r)].filter(Boolean).join(" ");
}
function acceptShipNoteBody(r) {
  // 物の出荷なし（カードリーダーは事業所で購入済み・2026-11-28）。倉庫・発注の手配は要らない
  if (r.noGoods) return `出荷 ${r.soNumber} は物の出荷なし（カードリーダーは事業所で購入済み・伴走支援費のみ）。発送済で登録済み（出荷指示は投稿しません）。次は請求書です。`;
  if (r.reused) {
    return `既存の出荷 ${r.soNumber}（${r.reusedStatus === "requested" ? "依頼済み" : "下書き"}）を新しい内容に更新しました（新しい下書きは作っていません）。`
      + (r.reusedStatus === "requested" ? " ⚠️ 出荷指示は投稿済みです。内容が変わる場合はセンターへ連絡してください。" : "");
  }
  if (r.duplicateWarning) {
    return `⚠️ この案件には既に発送済みの出荷 ${r.existingNos.join("・") || "（番号なし）"} があります。重複していないか確認してください（出荷 ${r.soNumber} の下書きを作りました）。`;
  }
  return "";
}

// お申し込み1件分の状態確認と書き込み（トランザクション本体）。Web（単一・複数）とスタッフの受注確定から呼ぶ共通コア。
// 二重送信（ボタン連打・回線の再送）で出荷の下書きが2つできるのを防ぐため、必ずトランザクションでまとめる。
// actor（2026-10-21 設計 §5 A）:
//   {kind:"web"}（既定）… 事業所の申込。quoteToken で本人確認する
//   {kind:"staff", email, uid, name, channel, receivedDate, acceptedName} … 電話・メール等で受けた申込をスタッフが確定。トークン確認なし
// 共通: tx 内で案件の出荷を読み、
//   Web   … 生きている draft/requested があれば新しく作らず使い直す（新規作成と同じ申込の項目〔届け先・明細・補助区分と台数・
//            希望日・支払方法・メモ・見積番号〕を Flow.shipmentFieldsFromAccept で書き直す。soNumber・状態・出荷元は既存のまま）。
//            発送済以降だけがあれば作成は続け、出荷に duplicateWarning:true（Chat に注記）
//   Staff … checkStaffAccept（キャンセル以外の出荷があれば拒否・旧版・期限切れ〔受付日で比較〕など）
// 案件の状態: 1・2 → 3。3・5〜12 は据え置き。4（失注）・13（完了）は再申込として受け付けて 3 に戻す（2026-10-21 レビュー指摘 4。
//            活動の件名に「再申込で再開（失注から／完了から）」・cases.reopenedFrom/reopenedAt を記録）。
// 1件分の読み取りと確認（トランザクションの中・書き込みはしない）。2026-11-12 acceptQuoteTransaction から切り出し
// （承諾書で受注確定にするときに、まとめ見積もりの全事業所を1つのトランザクションで読むため）。読む順番は従来と同じ。
// withSiblings … Web の道でも同じ案件の見積もり（版の確認用）を読む（承諾書の道・第2段。従来の Web の申込は読まない）
async function acceptTxRead(tx, { quoteId, quoteToken, who, name, withSiblings = false }) {
  const staff = who.kind === "staff";
  const qRef = db.collection("quotes").doc(String(quoteId));
  // ---- 読み取り（tx は読み取りを書き込みより前に済ませる）----
  const snap = await tx.get(qRef);
  if (!snap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
  const q = { id: snap.id, ...snap.data() };
  const st = { who, staff, name, qRef, q, alreadyAccepted: false };
  if (!staff) {
    if (q.accessToken !== quoteToken) throw new HttpsError("permission-denied", "この見積もりを操作する権限がありません");
    if (q.status === "accepted") { st.alreadyAccepted = true; return st; }
    // details.code は承諾書の道（acceptQuoteByConsent）の応答の code になる（メールのリンクから開いた画面が理由ごとの文を出すため・2026-12-04）。
    // 文言・HTTP の状態は今までと同じ（従来の道の応答は details を使わない）
    if (q.status !== "issued") throw new HttpsError("failed-precondition", "この見積もりは現在お申し込みいただけません（新しい見積もりが発行されている可能性があります）", { code: "not_issued" });
    if (q.validUntil && q.validUntil.toMillis() < Date.now()) throw new HttpsError("failed-precondition", "この見積もりは有効期限が切れています。お手数ですが、もう一度お見積もりをお作りください", { code: "expired" });
  }
  const caseRef = db.collection("cases").doc(String(q.caseId));
  const caseSnap = await tx.get(caseRef);
  const kase = caseSnap.exists ? caseSnap.data() : null;
  const shipSnap = await tx.get(db.collection("shipments").where("caseId", "==", q.caseId));
  const shipments = shipSnap.docs.map((x) => ({ id: x.id, ...x.data() }));

  let plan, siblings = null;
  if (staff) {
    const sibSnap = await tx.get(db.collection("quotes").where("caseId", "==", q.caseId));
    siblings = sibSnap.docs.map((x) => ({ id: x.id, ...x.data() }));
    const chk = checkStaffAccept({
      quote: q, siblings, kase, shipments,
      receivedDate: who.receivedDate, todayYmd: todayJst(), acceptedName: name, channel: who.channel,
    });
    if (!chk.ok) throw new HttpsError("failed-precondition", chk.message, { code: chk.code });
    plan = { reuse: null, duplicateWarning: false, existingNos: [] };
  } else {
    if (!kase) throw new HttpsError("failed-precondition", "この見積もりは現在お申し込みいただけません（案件が見つかりません）。お手数ですがお問い合わせください");
    if (withSiblings) {
      const sibSnap = await tx.get(db.collection("quotes").where("caseId", "==", q.caseId));
      siblings = sibSnap.docs.map((x) => ({ id: x.id, ...x.data() }));
    }
    plan = Flow.planWebShipment(shipments, kase.shipmentId || null);
  }
  const stPlan = Flow.caseStatusOnAccept(kase && kase.status); // 4・13 も受け付けて 3 に戻す（reopenedFrom）
  Object.assign(st, { caseRef, kase, shipments, siblings, plan, stPlan });
  return st;
}

function acceptOutBase(q) {
  return { q, soNumber: null, alreadyAccepted: false, shipRefId: null,
    reused: false, reusedStatus: null, duplicateWarning: false, existingNos: [], caseStatusTo: null,
    reopenedFrom: null, caseContactEmail: "", noGoods: false };
}

// 1件分の書き込み（トランザクションの中）。n は新しい出荷の番号（使い直すときは null）。
// opts.setCounter … 出荷の番号の控え（_counters/shipments）をここで書くか（まとめて書くときは false にして呼び出し側で1回だけ書く）
// opts.consent    … 承諾書で受注確定にするとき {token, method, receivedVia, receivedDate, displayNo, version}（無ければ従来どおり）
function acceptTxWrite(tx, st, { delivery, payKey, preferredDate, note, agreedPolicy }, n, { setCounter = true, consent = null } = {}) {
  const { who, staff, name, qRef, q, kase, caseRef, plan, stPlan } = st;
  const now = admin.firestore.FieldValue.serverTimestamp();
  const d = delivery || {};
  const out = acceptOutBase(q);
  out.reopenedFrom = stPlan.reopenedFrom || null;
  out.caseContactEmail = (kase && kase.contactEmail) || "";
  const cRef = db.collection("_counters").doc("shipments");

  // ---- 書き込み ----
  // 申込の内容から決まる出荷の項目（新規作成と使い直しで同じもの。2026-10-21 レビュー指摘 1）
  const shipItems = shipmentItemsFromQuote(q);
  const orderFields = Flow.shipmentFieldsFromAccept({
    q, delivery: d, shipItems, btSku: Pricing.SKU.BT, preferredDate, payKey, note,
  });
  // 物の出荷が無い（カードリーダーは事業所が自分で購入＝伴走支援費だけ・2026-11-28）: 倉庫へ出す荷物が無いので、出荷の下書きにせず
  // 供給管理で手で作る「物の出荷なし」の出荷（supply.js saveShip の noGoods）と同じ形で、その場で発送済として登録する
  // （在庫は動かさない・出荷指示は投稿しない・送料0円）。請求書は「請求済にする」からいつもどおり出せる。
  // 下書きのままにすると「出荷を依頼する」「下書きのままの出荷」が出てしまうため
  const noGoods = isNoGoodsItems(shipItems);
  out.noGoods = noGoods;
  const noGoodsPatch = noGoods ? noGoodsShipPatch({
    name: staff ? (who.name || who.email || "") : "web（事業所のお申し込み）", email: staff ? (who.email || "") : "", now,
  }) : {};
  // 伴走支援費の PM 値引き（2026-11-13）: 見積もりの値引きの記録を出荷にも同じ形で持たせる（出荷の修正で行と記録を照合するため）
  const pmMeta = Number(q.amounts?.pmDiscount) > 0 && q.pmDiscount && Number(q.pmDiscount.amount) === Number(q.amounts.pmDiscount) ? q.pmDiscount : null;
  if (pmMeta) orderFields.pmDiscount = pmMeta;
  // 伴走支援費なし（カードリーダーのみ・2026-12-10）の印を出荷にも持たせる（端数が出ない台数は金額調整の行が無く、行だけでは見分けられない）
  if (q.amounts?.noAccompany === true) orderFields.noAccompany = true;
  // 値引きを黙って消さない（2026-11-13 レビュー中-1・低-3）: ①使い直す出荷に値引きの行があり、見積もりに値引きが無い
  // ②見積もりの金額に値引きがあるのに記録（誰が・理由）が無い → どちらも対応記録に残す（書き込みは下の活動と同じ tx）
  const pmNotes = [];
  const reusePm = plan.reuse ? (plan.reuse.items || []).filter((i) => i && i.sku === "discount" && i.pm === true)
    .reduce((a, i) => a + Math.max(0, -(Number(i.unitPrice) || 0)), 0) : 0;
  if (reusePm > 0 && !pmMeta) pmNotes.push(`出荷 ${plan.reuse.soNumber || ""} に入っていた伴走支援費の値引き（${yen(reusePm)}）は、お申し込みの見積もり（${q.estNo || ""} 第${q.version || "—"}版）に値引きが無いため外れました。必要なら管理者が見積もりカードから入れ直してください`);
  if (Number(q.amounts?.pmDiscount) > 0 && !pmMeta) pmNotes.push(`見積もり ${q.estNo || ""} 第${q.version || "—"}版の伴走支援費の値引き（${yen(q.amounts.pmDiscount)}）は、値引きの記録（判断した人・理由）が無いため出荷に引き継がれません`);
  let shipId;
  if (plan.reuse && noGoods && (plan.reuse.status || "draft") !== "draft") {
    // 依頼済の出荷（出荷指示を投稿済み）を、物の出荷なしの出荷に黙って書き換えない
    throw new HttpsError("failed-precondition", `この案件には出荷を依頼済みの出荷（${plan.reuse.soNumber || ""}）があります。カードリーダーを事業所で購入する見積もりで申し込むときは、先に供給管理でその出荷の「依頼を取り消す」をしてから、もう一度お申し込みください`);
  }
  if (plan.reuse) {
    shipId = plan.reuse.id;
    out.soNumber = plan.reuse.soNumber || "";
    out.reused = true;
    out.reusedStatus = plan.reuse.status || "draft";
    // 状態・番号・出荷元・作成日時は既存のまま。requested のときは Chat に「センターへ連絡」を注記（acceptShipNote）
    tx.update(db.collection("shipments").doc(shipId), {
      ...orderFields, ...noGoodsPatch, ...(pmMeta ? {} : { pmDiscount: admin.firestore.FieldValue.delete() }), updatedAt: now,
      updatedBy: "web（事業所のお申し込み・既存の出荷を使い直し）",
    });
  } else {
    if (setCounter) tx.set(cRef, { value: n });
    out.soNumber = `${shipmentNumberPrefix()}${String(n).padStart(4, "0")}`;
    const shipRef = db.collection("shipments").doc();
    shipId = shipRef.id;
    const shipDoc = {
      soNumber: out.soNumber, status: "draft", shipType: "direct", partnerEmail: "", partnerName: "",
      caseId: q.caseId, ...orderFields,
      shippingMethod: "manual", shippingFee: 0, shippingLabel: "",
      shipDate: todayJst(),
      createdAt: now, createdBy: staff ? Flow.staffCreatedBy(who.channel, who.email) : "web（事業所のお申し込み）",
      ...noGoodsPatch,
    };
    if (plan.duplicateWarning) Object.assign(shipDoc, { duplicateWarning: true, duplicateOf: plan.existingNos });
    tx.set(shipRef, shipDoc);
    out.duplicateWarning = !!plan.duplicateWarning;
    out.existingNos = plan.existingNos || [];
  }
  out.shipRefId = shipId;

  const deliveryRec = { company: d.company || "", officeName: d.officeName || "", postalCode: d.postalCode || "",
    address: d.address || "", contactName: d.contactName || "", phone: d.phone || "" };
  const quoteUpdate = {
    status: "accepted", acceptedAt: now, shipmentId: shipId, shipmentNo: out.soNumber,
    acceptedBy: name.slice(0, 100), payMethod: payKey, delivery: deliveryRec,
  };
  if (staff) {
    Object.assign(quoteUpdate, {
      acceptedVia: "staff", acceptedChannel: who.channel, acceptedReceivedDate: who.receivedDate,
      acceptedByStaff: who.email, agreedName: name.slice(0, 100),
      agreedPolicy: null, // 同意の画面を通っていないので「同意した」とは記録しない（偽装しない）
    });
  } else {
    Object.assign(quoteUpdate, {
      acceptedVia: "web",
      // 申し込み画面で「プライバシーポリシー・利用規約に同意」に入れたかどうかを残す（監査用）
      agreedPolicy: agreedPolicy === true, agreedPolicyAt: now,
    });
  }
  // 承諾書で受注確定（2026-11-12）: どの承諾書で受けたかを見積もりに残す
  if (consent) Object.assign(quoteUpdate, { acceptedVia: consent.method === "web_order" ? "consent_web" : "consent_paper", consentToken: consent.token });
  tx.update(qRef, quoteUpdate);

  const caseUpdate = { updatedAt: now, shipmentId: shipId, payMethod: payKey };
  if (stPlan.status != null) {
    caseUpdate.status = stPlan.status; out.caseStatusTo = stPlan.status;
    // 進み具合の帯（§C13・admin/js/case-progress.js の statusChangePatch と同じ2項目）。状態が実際に変わるときだけ
    if (Number(kase && kase.status) !== Number(stPlan.status)) Object.assign(caseUpdate, Flow.statusChangePatch(stPlan.status, now));
  }
  if (stPlan.reopenedFrom) Object.assign(caseUpdate, { reopenedFrom: stPlan.reopenedFrom, reopenedAt: now });
  if (staff) {
    Object.assign(caseUpdate, { orderedVia: "staff", orderConfirmedAt: now, orderConfirmedBy: who.email });
    // 受注日は最初の申込の日を保つ（Web と同じ。2026-10-21 レビュー指摘 5）。無ければ受付日（JST 0時）
    const oMs = Flow.staffOrderedAtMs(kase, who.receivedDate);
    if (oMs != null) caseUpdate.orderedAt = admin.firestore.Timestamp.fromMillis(oMs);
  } else {
    // 受注日は最初の申込の日を保つ（進んだ案件に再度の申込があっても月ごとの集計を動かさない）
    if (!kase.orderedAt) caseUpdate.orderedAt = now;
    caseUpdate.orderedVia = kase.orderedVia || "web";
  }
  // 取り直しの印を下ろすときは理由も消す（残すと、あとで立てた印の文言が「出荷をキャンセルしたため」になる・2026-11-13 小さな指摘4）
  if (consent) Object.assign(caseUpdate, { orderConsentToken: consent.token, orderConsentAt: now, orderConsentStale: false,
    orderConsentStaleReason: admin.firestore.FieldValue.delete() });
  tx.update(caseRef, caseUpdate);

  if (pmNotes.length) {
    tx.set(db.collection("activities").doc(), {
      caseId: q.caseId, type: "memo", occurredAt: now, userId: staff ? (who.uid || null) : null, userName: staff ? who.email : "system",
      subject: `伴走支援費の値引きが出荷に引き継がれませんでした（出荷 ${out.soNumber}）`, body: pmNotes.join("\n"), attachmentUrls: [],
    });
  }
  const shipLine = noGoods
    ? `${out.reused ? `既存の出荷 ${out.soNumber}（下書き）を` : `出荷 ${out.soNumber} を`}物の出荷なし（カードリーダーは事業所で購入済み・伴走支援費のみ）として発送済で登録`
      + `（在庫は動かさない・出荷指示は投稿しません）。次は請求書です`
      + (out.duplicateWarning ? `（⚠️ 発送済みの出荷 ${out.existingNos.join("・")} があります。重複の確認を）` : "")
    : out.reused
    ? `既存の出荷 ${out.soNumber}（${out.reusedStatus === "requested" ? "依頼済み" : "下書き"}）を新しい内容に更新（新しい下書きは作っていません）`
    : `出荷 ${out.soNumber} の下書きを作成${out.duplicateWarning ? `（⚠️ 発送済みの出荷 ${out.existingNos.join("・")} があります。重複の確認を）` : ""}`;
  const stLine = stPlan.status != null ? "" : `案件の状態は据え置き（${kase && kase.status}）\n`;
  if (staff && consent) {
    tx.set(db.collection("activities").doc(), {
      caseId: q.caseId, type: "memo", occurredAt: now, userId: who.uid || null, userName: who.email,
      subject: Flow.orderConsentAcceptSubject(consent.receivedVia, q.estNo, out.soNumber, out.reopenedFrom),
      body: `署名者: ${name}\n受け取り方: ${ORDER_RECEIVED_VIA[consent.receivedVia] || "その他"}\n受け取った日: ${consent.receivedDate}\n`
        + `承諾書: ${consent.displayNo}（条文の版 ${consent.version}・${q.estNo || ""} 第${q.version || "—"}版）\n`
        + `支払方法: ${PAY_LABELS[payKey]}\n${shipLine}\n${stLine}`
        + (preferredDate ? `ご希望日: ${preferredDate}\n` : "")
        + (note ? `メモ: ${note}\n` : ""),
      attachmentUrls: [],
    });
  } else if (staff) {
    tx.set(db.collection("activities").doc(), {
      caseId: q.caseId, type: "memo", occurredAt: now, userId: who.uid || null, userName: who.email,
      subject: Flow.staffAcceptSubject(who.channel, q.estNo, out.soNumber, out.reused, out.reopenedFrom),
      body: `申込者: ${name}\n受付方法: ${STAFF_ACCEPT_CHANNELS[who.channel] || who.channel}\n受付日: ${who.receivedDate}\n`
        + `支払方法: ${PAY_LABELS[payKey]}\n${shipLine}\n${stLine}`
        + (preferredDate ? `ご希望日: ${preferredDate}\n` : "")
        + (note ? `メモ: ${note}\n` : ""),
      attachmentUrls: [],
    });
  } else {
    tx.set(db.collection("activities").doc(), {
      caseId: q.caseId, type: "memo", occurredAt: now, userId: "system",
      subject: consent
        ? Flow.orderConsentWebSubject(q.estNo, out.soNumber, out.reused, out.reopenedFrom)
        : Flow.webAcceptSubject(q.estNo, out.soNumber, out.reused, out.reopenedFrom),
      body: `お申し込み者: ${name}\n`
        + (consent ? `承諾書: ${consent.displayNo}（条文の版 ${consent.version}・${q.estNo || ""} 第${q.version || "—"}版・見積もりページでオンラインで同意）\n` : "")
        + `支払方法: ${PAY_LABELS[payKey]}\n`
        + `届け先: ${[d.postalCode ? "〒" + d.postalCode : "", d.company, d.officeName, d.address].filter(Boolean).join(" ")}\n`
        + `${shipLine}\n${stLine}`
        + (preferredDate ? `ご希望日: ${preferredDate}\n` : "")
        + (note ? `ご要望: ${note}\n` : ""),
      attachmentUrls: [],
    });
  }
  return out;
}

async function acceptQuoteTransaction({ quoteId, quoteToken, delivery, payKey, preferredDate, note, agreedName, agreedPolicy, actor }) {
  const who = actor && actor.kind === "staff" ? actor : { kind: "web" };
  const staff = who.kind === "staff";
  const name = String(staff ? who.acceptedName : agreedName).trim();
  let out = null;
  await loadPm(); // 値引きの行を出荷の下書きに出すため（shipmentItemsFromQuote）
  await db.runTransaction(async (tx) => {
    const st = await acceptTxRead(tx, { quoteId, quoteToken, who, name });
    if (st.alreadyAccepted) { out = { ...acceptOutBase(st.q), alreadyAccepted: true }; return; }
    let n = null;
    if (!st.plan.reuse) {
      // 採番はトランザクションの中で行う（採番だけ進んで書き込みが失敗する事故を避ける）
      const cSnap = await tx.get(db.collection("_counters").doc("shipments"));
      n = (cSnap.exists ? cSnap.data().value : 0) + 1;
    }
    out = acceptTxWrite(tx, st, { delivery, payKey, preferredDate, note, agreedPolicy }, n);
  });
  return out;
}

// ===== 承諾書のサイン＝発注（2026-11-12・設計 06_介護情報基盤事業/docs/改善1_承諾書で発注_設計書_20261112.md）=====
// 設定 appConfig/settings.orderByConsent がオンのときだけ使う（オフのときは上の acceptQuoteTransaction の従来どおり）。
// 「承諾書の記録（consentRequests/{128bit}・kind:"order"・署名済み）」と「受注確定（見積もりを承諾済み・出荷の下書き・状態3・受注日）」を
// 必ず1つのトランザクションで作る。まとめ見積もり（発6）は全事業所を1件の承諾書に焼き込み、1回で全部を受注確定にする
// （どれか1件でも確認に通らなければ、どれも受注確定にならない＝従来のまとめ受注の「一部だけ確定」とは違う）。
// 第1段は紙の道（staffAcceptQuote）だけ。Web の道（acceptQuote・method "web_order"）は第2段で公開ページと一緒に使う。
// 設定の確認もトランザクションの中で読む（画面を開いたあとで切られたら止める）。
async function readOrderByConsentFresh() {
  // getSettings は60秒キャッシュなので使わない（切り替えた直後に古い値で動かないように）
  const s = await db.collection("appConfig").doc("settings").get();
  return orderByConsentOn(s.exists ? s.data() : {});
}

// 第2段（2026-11-12）: Web の道も通す。actor {kind:"web"}・consent.method "web_order"・items[].quoteToken で本人確認。
//   Web は同じ見積もりへの二重送信（ボタン連打・回線の再送）を、全件がすでに承諾済みなら何も書かずに already で返す（従来の Web と同じ）。
async function acceptOrderByConsentTransaction({ items, payKey, preferredDate, note, actor, consent }) {
  const who = actor;
  const web = consent.method === "web_order";
  const name = cleanSignedName(consent.signedName).slice(0, 100);
  let outs = null, token = null, displayNo = "", already = false, alreadyToken = null;
  await loadPm(); // 値引きの行を出荷の下書きに出すため（shipmentItemsFromQuote）
  await db.runTransaction(async (tx) => {
    const setSnap = await tx.get(db.collection("appConfig").doc("settings"));
    if (!orderByConsentOn(setSnap.exists ? setSnap.data() : {})) {
      throw new HttpsError("failed-precondition", "承諾書で受注確定にする設定が切れています。画面を読み込み直してください", { code: "order_by_consent_off" });
    }
    const sts = [];
    for (const it of items) sts.push(await acceptTxRead(tx, { quoteId: it.quoteId, quoteToken: it.quoteToken, who, name, withSiblings: web }));
    if (web && sts.every((st) => st.alreadyAccepted)) {
      already = true; alreadyToken = sts[0].q.consentToken || null;
      outs = sts.map((st) => ({ ...acceptOutBase(st.q), alreadyAccepted: true }));
      return;
    }
    const chk = checkOrderConsent({
      entries: sts.map((st) => ({ quote: st.q, siblings: st.siblings || [] })),
      method: consent.method, signedName: name, receivedDate: consent.receivedDate,
      todayYmd: todayJst(), nowMs: Date.now(),
    });
    if (!chk.ok) throw new HttpsError("failed-precondition", chk.message, { code: chk.code });
    const cRef = db.collection("_counters").doc("shipments");
    const needN = sts.some((st) => !st.plan.reuse);
    let n = null;
    if (needN) { const cSnap = await tx.get(cRef); n = cSnap.exists ? cSnap.data().value : 0; }

    // ---- 書き込み ----
    token = newToken();
    const now = admin.firestore.FieldValue.serverTimestamp();
    const rec = buildOrderConsentRecord({
      document: ORDER_CONSENT_DOCUMENT, quotes: sts.map((st) => st.q), groupId: sts[0].q.groupId || null,
      // 職員・事業所のメールアドレスは入れない（承諾書の文書はアドレスを知っていれば誰でも読めるため）。Web は userAgent だけ足す
      signed: { name, method: consent.method, receivedDate: consent.receivedDate, receivedVia: consent.receivedVia, userAgent: consent.userAgent },
    });
    displayNo = rec.displayNo;
    rec.signed.signedAt = now;    // 署名の記録の時刻はサーバーの時刻（紙は受け取った日を receivedDate に別に持つ）
    rec.createdAt = now;
    rec.createdVia = consent.method === "web_order" ? "acceptQuote" : "staffAcceptQuote";
    const link = { token, method: consent.method, receivedVia: rec.signed.receivedVia || "", receivedDate: consent.receivedDate || "",
      displayNo, version: ORDER_CONSENT_DOCUMENT.version };
    outs = sts.map((st, i) => {
      let myN = null;
      if (!st.plan.reuse) { n += 1; myN = n; }
      return acceptTxWrite(tx, st, { delivery: items[i].delivery, payKey, preferredDate, note, agreedPolicy: web }, myN, { setCounter: false, consent: link });
    });
    if (needN) tx.set(cRef, { value: n });
    tx.create(db.collection("consentRequests").doc(token), rec); // 同じトークンがあれば全体が失敗する（受注確定も入らない）
  });
  if (already) return { outs, token: alreadyToken, displayNo: "", already: true };
  return { outs, token, displayNo, already: false };
}

// 受注後に見積もりを改版したとき（cases.orderConsentStale）の承諾書の取り直し（紙）。出荷・受注は変えない
async function reconsentTransaction({ quoteId, consent, actor }) {
  let token = null, q = null, displayNo = "";
  await db.runTransaction(async (tx) => {
    const setSnap = await tx.get(db.collection("appConfig").doc("settings"));
    if (!orderByConsentOn(setSnap.exists ? setSnap.data() : {})) {
      throw new HttpsError("failed-precondition", "承諾書で受注確定にする設定が切れています。画面を読み込み直してください", { code: "order_by_consent_off" });
    }
    const qRef = db.collection("quotes").doc(String(quoteId));
    const snap = await tx.get(qRef);
    if (!snap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
    q = { id: snap.id, ...snap.data() };
    const caseRef = db.collection("cases").doc(String(q.caseId));
    const caseSnap = await tx.get(caseRef);
    const kase = caseSnap.exists ? caseSnap.data() : null;
    const sibSnap = await tx.get(db.collection("quotes").where("caseId", "==", q.caseId));
    const chk = checkOrderReconsent({
      quote: q, siblings: sibSnap.docs.map((x) => ({ id: x.id, ...x.data() })), kase,
      signedName: consent.signedName, receivedDate: consent.receivedDate, todayYmd: todayJst(),
    });
    if (!chk.ok) throw new HttpsError("failed-precondition", chk.message, { code: chk.code });
    token = newToken();
    const now = admin.firestore.FieldValue.serverTimestamp();
    const name = cleanSignedName(consent.signedName).slice(0, 100);
    const rec = buildOrderConsentRecord({
      document: ORDER_CONSENT_DOCUMENT, quotes: [q], groupId: q.groupId || null,
      signed: { name, method: "paper_order", receivedDate: consent.receivedDate, receivedVia: consent.receivedVia },
      retakeOf: kase.orderConsentToken,
    });
    displayNo = rec.displayNo;
    rec.signed.signedAt = now; rec.createdAt = now; rec.createdVia = "staffAcceptQuote（取り直し）";
    tx.create(db.collection("consentRequests").doc(token), rec);
    tx.update(qRef, { consentToken: token, consentRetakenAt: now });
    tx.update(caseRef, { orderConsentToken: token, orderConsentAt: now, orderConsentStale: false,
      orderConsentStaleReason: admin.firestore.FieldValue.delete(), updatedAt: now }); // 理由も消す（小さな指摘4）
    tx.set(db.collection("activities").doc(), {
      caseId: q.caseId, type: "memo", occurredAt: now, userId: actor.uid || null, userName: actor.email,
      subject: Flow.orderReconsentSubject(q.estNo, q.version),
      body: `署名者: ${name}\n受け取り方: ${ORDER_RECEIVED_VIA[rec.signed.receivedVia] || "その他"}\n受け取った日: ${consent.receivedDate}\n`
        + `承諾書: ${displayNo}（条文の版 ${ORDER_CONSENT_DOCUMENT.version}）\n前の承諾書: ${kase.orderConsentToken ? "あり（記録として残しています）" : "なし"}\n`
        + "出荷・受注の内容は変えていません。",
      attachmentUrls: [],
    });
  });
  return { token, q, displayNo };
}

// 「各事業所の住所へ」用に、見積もりに紐づく事業所の住所を届け先へ変換する（無ければ見積もりの事業所名だけ使う）
async function deliveryFromOfficeForQuote(q) {
  let office = null;
  if (q.officeId) {
    const od = await db.collection("offices").doc(q.officeId).get();
    if (od.exists) office = od.data();
  }
  return {
    company: q.corpName || (office && office.corpName) || "",
    officeName: q.officeName || (office && office.officeName) || "",
    postalCode: (office && office.postalCode) || "",
    address: (office && office.address) || "",
    contactName: q.contactName || "",
    phone: (office && office.phone) || "",
  };
}

const MAX_ACCEPT_QUOTES = 20;

// ===== Web の申込を承諾書の同意で受ける（承諾書のサイン＝発注 第2段・2026-11-12）=====
// acceptQuote が、設定 appConfig/settings.orderByConsent がオンのときだけ呼ぶ（オフのときは下の従来の道のまま）。
// 入力は従来の申込（1件 quoteId/quoteToken・まとめ quotes[]）に consent:{agreed:true, version:"1.3"} を足したもの。
// 承諾書の記録（consentRequests/{128bit}・kind:"order"・signed.method "web_order"・署名者名・サーバー時刻・userAgent）と
// 受注確定（見積もり accepted・acceptedVia consent_web・出荷の下書き・状態3・受注日）を1つのトランザクションで作る。
// まとめ見積もりも承諾書1件・全事業所を一度に（1件でも通らなければ、どれも入らない）。見積もりが発行中・最新版・期限内であることは
// トランザクションの中で確かめる（古い版への発注はできない＝発3）。応答に承諾書のアドレス consentUrl を返し、確認メールにも載せる。
async function acceptQuoteByConsent(req, res, body) {
  const fail = (status, code, message) => { res.status(status).json({ status: "error", code, message }); };
  const group = Array.isArray(body.quotes);
  const list = group ? body.quotes : [{ quoteId: body.quoteId, quoteToken: body.quoteToken }];
  if (!list.length || list.length > MAX_ACCEPT_QUOTES) { fail(400, "invalid_quotes", `quotes は1〜${MAX_ACCEPT_QUOTES}件で指定してください`); return; }
  if (list.some((it) => !it || !it.quoteId || !it.quoteToken)) { fail(400, "invalid_quotes", "quoteId・quoteToken は必須です"); return; }
  if (!cleanSignedName(body.agreedName)) { fail(400, "no_signed_name", "お申し込み者のお名前をご入力ください"); return; }
  const chk = checkWebOrderConsentInput({ consent: body.consent, documentVersion: ORDER_CONSENT_DOCUMENT.version, signedName: body.agreedName });
  if (!chk.ok) { fail(400, chk.code, chk.message); return; }
  const signedName = cleanSignedName(body.agreedName).slice(0, 100);
  const ids = list.map((it) => String(it.quoteId));
  if (new Set(ids).size !== ids.length) { fail(400, "duplicate_quote", "同じ見積もりが二重に入っています"); return; }
  const payKey = body.payMethod === "before" ? "before" : "after";
  const eachOffice = group && body.deliveryMode !== "single";

  const items = [];
  for (const it of list) {
    let delivery = body.delivery || {};
    if (eachOffice) {
      const preSnap = await db.collection("quotes").doc(String(it.quoteId)).get();
      if (!preSnap.exists) { fail(404, "quote_not_found", "見積もりが見つかりません"); return; }
      delivery = await deliveryFromOfficeForQuote({ id: preSnap.id, ...preSnap.data() });
    }
    items.push({ quoteId: String(it.quoteId), quoteToken: String(it.quoteToken), delivery });
  }
  const userAgent = String((req.get && req.get("user-agent")) || "").slice(0, 300);

  let r;
  try {
    r = await acceptOrderByConsentTransaction({
      items, payKey, preferredDate: body.preferredDate, note: body.note, actor: { kind: "web" },
      consent: { method: "web_order", signedName, userAgent },
    });
  } catch (e) {
    if (e instanceof HttpsError) {
      const code = e.code === "not-found" ? 404 : (e.code === "permission-denied" ? 403 : 409);
      res.status(code).json({ status: "error", code: (e.details && e.details.code) || e.code, message: e.message });
      return;
    }
    throw e;
  }
  const consentUrl = Flow.orderConsentPageUrl(CRM_BASE_URL, r.token);
  const outs = r.outs.map((o, i) => ({ ...o, quoteId: items[i].quoteId, soNumber: o.soNumber || o.q.shipmentNo || "" }));
  const resultsOut = outs.map((o) => ({ quoteId: o.quoteId, caseNumber: o.q.caseNumber, shipmentNo: o.soNumber }));
  if (r.already) {
    res.status(200).json(group
      ? { status: "already", results: resultsOut, consentUrl }
      : { status: "already", soNumber: outs[0].soNumber, caseNumber: outs[0].q.caseNumber, consentUrl });
    return;
  }

  // 事業所への確認メール（＝受注確認のご連絡。承諾書 v1.2 §6）。承諾書のアドレスを1行足す
  const first = outs[0].q;
  const to = normalizeEmail(first.contactEmail);
  let mailProblem = "";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    try {
      const m = outs.length === 1
        ? acceptMailText({ q: first, agreedName: signedName, payKey, delivery: items[0].delivery, preferredDate: body.preferredDate, consentUrl })
        : acceptMailTextGroup({ items: outs, agreedName: signedName, payKey, preferredDate: body.preferredDate, consentUrl });
      await sendGmail({ to, cc: GMAIL_SENDER, subject: m.subject, body: m.body });
    } catch (e) { console.error("acceptQuote(consent) mail error:", e); mailProblem = "failed"; }
  } else {
    mailProblem = "no_address";
  }

  // Chat（署名者名は載せない＝第1段と同じ）。受注後の業務通知へ（未設定・停止なら受付通知へ回す・2026-11-30）。案件ごとのスレッドに
  const chatWebhook = await getWebhook("order");
  const orderThread = { threadKey: threadKeyFor(outs.map((o) => o.q.caseId), first.groupId) };
  // 受注確認のメール（承諾書 v1.2 §6 の「受注確認のご連絡」）が出せなかったら知らせる（2026-11-12 レビュー 気づき-1）。
  // 事業所名・個人名は書かず、案件番号と見積番号だけ。スイッチがオフの道では知らせない（今のまま）
  if (mailProblem) {
    await notifyChat(chatWebhook, `${NOTIFY_HEADS.orderAlert}${Flow.orderConsentMailProblemText(mailProblem, outs.map((o) => ({ caseNumber: o.q.caseNumber, estNo: o.q.estNo })))}`, orderThread);
  }
  const regions = await Promise.all(outs.map((o) => officeRegionLabel({ officeId: o.q.officeId })));
  const consentLine = `承諾書: ${r.displayNo}（条文の版 ${ORDER_CONSENT_DOCUMENT.version}・見積もりページでオンラインで同意）`;
  // 伺える方・振り分け担当（担当が決まっていれば「👤 担当」と振り分けた人）の行。事業所ごとに違えば案件ごとに分ける（2026-12-14）
  const intakeOrder = await intakeLinesFor(outs.map((o) => ({ officeId: o.q.officeId, caseId: o.q.caseId, caseNumber: o.q.caseNumber })));
  if (outs.length === 1) {
    const acc = outs[0], q = acc.q;
    await notifyChat(
      chatWebhook,
      `${NOTIFY_HEADS.order}ご発注（承諾書への同意）を受け付けました [案件 #${q.caseNumber}]\n見積: ${q.estNo}（v${q.version}）\n事業所: ${regions[0]}${q.officeName}（${q.corpName || ""}）\n`
      + `金額: ${yen(q.amounts?.totalIncl)}（自己負担 ${yen(q.amounts?.selfPay)}）\nお支払い: ${PAY_LABELS[payKey]}\n${consentLine}\n`
      + (acc.noGoods ? `${acceptShipNote(acc)}\n` : acc.reused || acc.duplicateWarning ? `${acceptShipNote(acc)}\n` : `${acc.reopenedFrom ? `${acceptShipNote(acc)} ` : ""}出荷 ${acc.soNumber} の下書きを作りました。`)
      + acceptChatSupplyLine([acc]) + intakeOrder,
      orderThread
    );
  } else {
    await notifyChat(
      chatWebhook,
      `${NOTIFY_HEADS.order}ご発注（承諾書への同意・${outs.length}事業所・${first.corpName || ""}）\n`
      + outs.map((o, i) => `・#${o.q.caseNumber} ${regions[i]}${o.q.officeName}（${o.q.estNo}）出荷 ${o.soNumber} ${yen(o.q.amounts?.totalIncl)}`
        + (acceptShipNote(o) ? `\n　${acceptShipNote(o)}` : "")).join("\n")
      + `\nお支払い: ${PAY_LABELS[payKey]}\n${consentLine}\n` + acceptChatSupplyLine(outs) + intakeOrder,
      orderThread
    );
  }

  // mailed: 受注確認のメールを送れたか（見積もりページの完了の表示で「お送りしました」と書くかに使う・2026-11-12 スイッチ前の点検）
  res.status(200).json(group
    ? { status: "ok", results: resultsOut, consentUrl, mailed: !mailProblem }
    : { status: "ok", soNumber: outs[0].soNumber, caseNumber: first.caseNumber, consentUrl, mailed: !mailProblem });
}

exports.acceptQuote = onRequest(
  { region: "asia-northeast1", cors: true, timeoutSeconds: 120, secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_MAIL },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).send("Method Not Allowed"); return; }
    if (await appCheckGate(req, res, "acceptQuote")) return;
    try {
      const body = req.body || {};

      // ===== 承諾書のサイン＝発注 第2段（設定 orderByConsent がオンのときだけ。設定は毎回読み直す）=====
      if (await readOrderByConsentFresh()) { await acceptQuoteByConsent(req, res, body); return; }
      // スイッチがオフなのに承諾書への同意（consent）が付いている＝ページを開いたあとで設定が切れた。承諾書の記録を作らずに
      // 従来の申込にすると「承諾書に同意したつもり」の申込になるので止める（2026-11-12 レビュー 中-1。main 時代のページは consent を送らない）
      if (body.consent != null) {
        res.status(409).json({ status: "error", code: "order_by_consent_off", message: "設定が変わりました。お手数ですが、ページを読み込み直してからもう一度お試しください" });
        return;
      }

      // ===== 複数事業所を一括で申し込む（body.quotes 経路）=====
      if (Array.isArray(body.quotes)) {
        const list = body.quotes;
        if (!list.length || list.length > MAX_ACCEPT_QUOTES) {
          res.status(400).json({ status: "error", message: `quotes は1〜${MAX_ACCEPT_QUOTES}件で指定してください` });
          return;
        }
        if (!body.agreedName || !String(body.agreedName).trim()) {
          res.status(400).json({ status: "error", message: "お申し込み者のお名前をご入力ください" });
          return;
        }
        const payKey = body.payMethod === "before" ? "before" : "after";
        const deliveryMode = body.deliveryMode === "single" ? "single" : "each";

        const results = [];
        for (const item of list) {
          try {
            if (!item || !item.quoteId || !item.quoteToken) throw new Error("quoteId・quoteToken は必須です");
            let delivery = body.delivery || {};
            if (deliveryMode === "each") {
              const preSnap = await db.collection("quotes").doc(String(item.quoteId)).get();
              if (!preSnap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
              delivery = await deliveryFromOfficeForQuote({ id: preSnap.id, ...preSnap.data() });
            }
            const r = await acceptQuoteTransaction({
              quoteId: item.quoteId, quoteToken: item.quoteToken, delivery, payKey,
              preferredDate: body.preferredDate, note: body.note,
              agreedName: body.agreedName, agreedPolicy: body.agreedPolicy,
            });
            results.push({ ...r, quoteId: item.quoteId, ok: true, soNumber: r.soNumber || r.q.shipmentNo || "" });
          } catch (e) {
            const msg = e instanceof HttpsError ? e.message : (e.message || String(e));
            console.error("acceptQuote(group) item error:", item && item.quoteId, e);
            results.push({ quoteId: item && item.quoteId, ok: false, error: msg });
          }
        }

        // 事業所への確認メール・Chat通知はまとめて1通（新規に受け付けた分だけを対象にする。二重受付は対象外）
        const newly = results.filter((r) => r.ok && !r.alreadyAccepted);
        if (newly.length) {
          const first = newly[0].q;
          const to = normalizeEmail(first.contactEmail);
          if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
            try {
              const m = acceptMailTextGroup({ items: newly, agreedName: body.agreedName, payKey, preferredDate: body.preferredDate });
              await sendGmail({ to, cc: GMAIL_SENDER, subject: m.subject, body: m.body });
            } catch (e) { console.error("acceptQuote(group) mail error:", e); }
          }

          const chatWebhook = await getWebhook("order"); // 受注後の業務通知（未設定・停止なら受付通知へ）
          const regionsA = await Promise.all(newly.map((r) => officeRegionLabel({ officeId: r.q.officeId })));
          const intakeA = await intakeLinesFor(newly.map((r) => ({ officeId: r.q.officeId, caseId: r.q.caseId, caseNumber: r.q.caseNumber })));
          await notifyChat(
            chatWebhook,
            `${NOTIFY_HEADS.order}お申し込み（${newly.length}事業所・${first.corpName || ""}）\n`
            + newly.map((r, i) => `・#${r.q.caseNumber} ${regionsA[i]}${r.q.officeName}（${r.q.estNo}）出荷 ${r.soNumber} ${yen(r.q.amounts?.totalIncl)}`
              + (acceptShipNote(r) ? `\n　${acceptShipNote(r)}` : "")).join("\n")
            + `\nお支払い: ${PAY_LABELS[payKey]}\n` + acceptChatSupplyLine(newly) + intakeA,
            { threadKey: threadKeyFor(newly.map((r) => r.q.caseId), first.groupId) }
          );
        }

        // 一部失敗は "partial"、全件失敗は "error"。"ok" は全件受け付けたときだけ（Codex レビュー P1・2026-09-14）
        const okResults = results.filter((r) => r.ok), ngResults = results.filter((r) => !r.ok);
        const groupStatus = ngResults.length === 0 ? "ok" : okResults.length > 0 ? "partial" : "error";
        res.status(groupStatus === "error" ? 400 : 200).json({
          status: groupStatus,
          message: ngResults.length
            ? `${ngResults.length}件の事業所のお申し込みを受け付けられませんでした（${ngResults.map((r) => r.error).join("／")}）`
            : undefined,
          results: results.map((r) => r.ok
            ? { quoteId: r.quoteId, caseNumber: r.q.caseNumber, shipmentNo: r.soNumber }
            : { quoteId: r.quoteId, error: r.error }),
        });
        return;
      }

      // ===== 従来の単一見積もり経路（挙動は変えない）=====
      const { quoteId, quoteToken, delivery, payMethod, preferredDate, note, agreedName, agreedPolicy } = body;
      if (!quoteId || !quoteToken) { res.status(400).json({ status: "error", message: "quoteId・quoteToken は必須です" }); return; }
      if (!agreedName || !String(agreedName).trim()) { res.status(400).json({ status: "error", message: "お申し込み者のお名前をご入力ください" }); return; }
      const payKey = payMethod === "before" ? "before" : "after";
      const d = delivery || {};

      const acc = await acceptQuoteTransaction({
        quoteId, quoteToken, delivery, payKey, preferredDate, note, agreedName, agreedPolicy,
      });
      const { q, soNumber, alreadyAccepted } = acc;

      if (alreadyAccepted) {
        res.status(200).json({ status: "already", soNumber: q.shipmentNo || "", caseNumber: q.caseNumber });
        return;
      }

      // 事業所へ確認メール
      const to = normalizeEmail(q.contactEmail);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        try {
          const m = acceptMailText({ q, agreedName, payKey, delivery: d, preferredDate });
          await sendGmail({ to, cc: GMAIL_SENDER, subject: m.subject, body: m.body });
        } catch (e) { console.error("acceptQuote mail error:", e); }
      }

      const chatWebhook = await getWebhook("order"); // 受注後の業務通知（未設定・停止なら受付通知へ）
      const regionAq = await officeRegionLabel({ officeId: q.officeId });
      const intakeAq = await intakeLinesFor({ officeId: q.officeId, caseId: q.caseId, caseNumber: q.caseNumber });
      await notifyChat(
        chatWebhook,
        `${NOTIFY_HEADS.order}お申し込みを受け付けました [案件 #${q.caseNumber}]\n見積: ${q.estNo}（v${q.version}）\n事業所: ${regionAq}${q.officeName}（${q.corpName || ""}）\n`
        + `金額: ${yen(q.amounts?.totalIncl)}（自己負担 ${yen(q.amounts?.selfPay)}）\nお支払い: ${PAY_LABELS[payKey]}\n`
        + (acc.noGoods ? `${acceptShipNote(acc)}\n` : acc.reused || acc.duplicateWarning ? `${acceptShipNote(acc)}\n` : `${acc.reopenedFrom ? `${acceptShipNote(acc)} ` : ""}出荷 ${soNumber} の下書きを作りました。`)
        + acceptChatSupplyLine([acc]) + intakeAq,
        { threadKey: caseThreadKey(q.caseId) }
      );

      res.status(200).json({ status: "ok", soNumber, caseNumber: q.caseNumber });
    } catch (e) {
      // トランザクション内で投げた HttpsError は、事業所に見せてよい文言なのでそのまま返す
      if (e instanceof HttpsError) {
        const code = e.code === "not-found" ? 404 : (e.code === "permission-denied" ? 403 : 409);
        res.status(code).json({ status: "error", message: e.message });
        return;
      }
      console.error("acceptQuote error:", e);
      res.status(500).json({ status: "error", message: e.message });
    }
  }
);

// ===== 電話・メール等で受けたお申し込みを、スタッフが「受注確定」にする（2026-10-21 設計 §5 A）=====
// admin/js/quote-admin.js の「受注確定にする（電話・メールで申込を受けた）」から呼ぶ（画面との約束: admin/js/screen-rules.js buildAcceptPayload）。
// 入力 {quoteId, acceptedName, channel:"phone"|"email"|"fax"|"other", receivedDate:"YYYY-MM-DD", payMethod:"after"|"before",
//       preferredDate?, note?, sendMail:boolean, groupQuoteIds?:string[]（対象以外の同じグループの見積もり）}
// 戻り値 {ok:true, results:[{quoteId, shipmentId, soNumber}], partial:boolean, errors:[{quoteId, code, message}],
//        mailed:boolean, mailError:string|null}（確認メールの宛先は案件の contactEmail → 見積もりの contactEmail の順）
// 全件が拒否されたときは HttpsError（failed-precondition）で返す（メッセージは checkStaffAccept の文言そのまま）。
// 確認メールは sendMail が真で宛先があるときだけ。Chat は常に投稿する（受付通知の投稿先・空ならCRM通知の投稿先）。
// 2026-11-12 承諾書のサイン＝発注: 設定 appConfig/settings.orderByConsent がオンなら consent:{signedName, receivedDate, receivedVia?} が必須
//   （申込者名・受付日・受付方法は承諾書の値で決める）。承諾書の記録と受注確定を1つのトランザクションで作り、戻り値に consentToken・displayNo。
//   reconsent:true は受注後に改版した見積もりの承諾書の取り直し（出荷・受注は変えない）。オフのときは従来どおり（consent は使わない）。
exports.staffAcceptQuote = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_MAIL },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" });
    let { quoteId, acceptedName, channel, receivedDate, payMethod, preferredDate, note, sendMail, groupQuoteIds } = request.data || {};
    if (!quoteId || typeof quoteId !== "string") throw new HttpsError("invalid-argument", "quoteId は必須です");

    // ===== 承諾書のサイン＝発注（2026-11-12・設定 appConfig/settings.orderByConsent がオンのときだけ）=====
    // オンのときは「署名済みの承諾書」の情報 consent:{signedName, receivedDate, receivedVia?} が必須。無ければ拒否する。
    // 申込者名・受付日・受付方法は承諾書の値から決める（署名者名＝申込者名、受け取った日＝受付日）。
    const orderOn = await readOrderByConsentFresh();
    let orderConsent = null;
    if (orderOn) {
      const c = (request.data || {}).consent;
      if (!c || typeof c !== "object") {
        throw new HttpsError("failed-precondition", "署名済みの承諾書を受け取ってから受注確定にしてください（署名者のお名前と、受け取った日が要ります）", { code: "consent_required" });
      }
      const signedName = cleanSignedName(c.signedName).slice(0, 100);
      if (!signedName) throw new HttpsError("invalid-argument", "承諾書に署名した方のお名前を入れてください", { code: "no_signed_name" });
      if (Flow.jstMidnightMs(c.receivedDate) == null) throw new HttpsError("invalid-argument", "承諾書を受け取った日を正しく入れてください（YYYY-MM-DD）", { code: "invalid_consent_date" });
      const receivedVia = Object.prototype.hasOwnProperty.call(ORDER_RECEIVED_VIA, c.receivedVia) ? c.receivedVia : "other";
      orderConsent = { method: "paper_order", signedName, receivedDate: c.receivedDate, receivedVia };
      if ((request.data || {}).reconsent === true) {
        // 受注後に改版した見積もりの、承諾書の取り直し（出荷・受注は変えない）
        const r = await reconsentTransaction({ quoteId, consent: orderConsent, actor: { email: me.email, uid: me.uid } });
        return { ok: true, reconsent: true, consentToken: r.token, displayNo: r.displayNo, results: [], partial: false, errors: [], mailed: false, mailError: null };
      }
      acceptedName = signedName;
      receivedDate = c.receivedDate;
      channel = channelOfReceivedVia(receivedVia);
    } else if ((request.data || {}).reconsent === true) {
      throw new HttpsError("failed-precondition", "承諾書で受注確定にする設定が入っていないため、承諾書の取り直しはできません", { code: "order_by_consent_off" });
    }
    const name = String(acceptedName || "").trim().slice(0, 100);
    if (!name) throw new HttpsError("invalid-argument", "申込者のお名前を入れてください");
    if (!Object.prototype.hasOwnProperty.call(STAFF_ACCEPT_CHANNELS, channel)) throw new HttpsError("invalid-argument", "受付方法（電話・メール・FAX・その他）を選んでください");
    if (Flow.jstMidnightMs(receivedDate) == null) throw new HttpsError("invalid-argument", "受付日を正しく入れてください（YYYY-MM-DD）");
    if (preferredDate && Flow.jstMidnightMs(preferredDate) == null) throw new HttpsError("invalid-argument", "希望日を正しく入れてください（YYYY-MM-DD）");
    const payKey = payMethod === "before" ? "before" : "after";
    const memo = String(note || "").trim().slice(0, 1000);

    // 対象の一覧（同じグループの見積もりを同時に確定するとき）
    const extra = Array.isArray(groupQuoteIds) ? groupQuoteIds.filter((x) => typeof x === "string" && x && x !== quoteId) : [];
    const ids = [quoteId, ...new Set(extra)];
    if (ids.length > MAX_ACCEPT_QUOTES) throw new HttpsError("invalid-argument", `一度に受注確定にできるのは${MAX_ACCEPT_QUOTES}件までです`);
    const pre = await Promise.all(ids.map(async (id) => {
      const s = await db.collection("quotes").doc(id).get();
      return s.exists ? { id: s.id, ...s.data() } : null;
    }));
    // 1件だけならグループでなくてよい。groupQuoteIds があるのに対象がグループでなければ拒否（Flow.checkAcceptGroup）
    if (!pre[0]) throw new HttpsError("not-found", "見積もりが見つかりません");
    const g = Flow.checkAcceptGroup(pre, ids);
    if (!g.ok) throw new HttpsError("failed-precondition", g.message);

    const actor = { kind: "staff", email: me.email, uid: me.uid, name: me.name, channel, receivedDate, acceptedName: name };
    const done = [], errors = [];
    let consentToken = null, consentDisplayNo = "";
    if (orderConsent) {
      // 承諾書の記録と、全事業所の受注確定を1つのトランザクションで（どれかが通らなければ、どれも入らない）
      const items = [];
      for (const pq of pre) items.push({ quoteId: pq.id, delivery: await deliveryFromOfficeForQuote(pq) });
      try {
        const r = await acceptOrderByConsentTransaction({
          items, payKey, preferredDate: preferredDate || "", note: memo, actor, consent: orderConsent,
        });
        consentToken = r.token; consentDisplayNo = r.displayNo;
        r.outs.forEach((o, i) => done.push({ ...o, quoteId: items[i].quoteId }));
      } catch (e) {
        if (!(e instanceof HttpsError)) { console.error("staffAcceptQuote(consent) error:", e); throw new HttpsError("internal", e.message || String(e)); }
        throw e;
      }
    } else {
      for (const pq of pre) {
        try {
          const delivery = await deliveryFromOfficeForQuote(pq);
          const r = await acceptQuoteTransaction({
            quoteId: pq.id, delivery, payKey, preferredDate: preferredDate || "", note: memo, actor,
          });
          done.push({ ...r, quoteId: pq.id });
        } catch (e) {
          if (!(e instanceof HttpsError)) console.error("staffAcceptQuote item error:", pq && pq.id, e);
          errors.push({ quoteId: pq.id, code: (e && e.details && e.details.code) || (e && e.code) || "error", message: e.message || String(e) });
        }
      }
    }
    if (!done.length) {
      throw new HttpsError("failed-precondition", errors.map((e) => e.message).join("／"), { errors });
    }

    // 事業所への確認メール（任意）。宛先は案件の contactEmail を優先し、無ければ見積もりの contactEmail（レビュー指摘 6）
    // 戻り値の mailed（送れたか）・mailError（送らなかった／送れなかった理由。送れたか送る指定でなければ null）は画面が表示に使う
    let mailed = false, mailError = null;
    const first = done[0].q;
    const to = Flow.acceptMailTo(done[0].caseContactEmail, first.contactEmail);
    if (sendMail && !to) mailError = "宛先のメールアドレスが案件にも見積もりにも登録されていないため、確認メールは送っていません";
    if (sendMail && to) {
      try {
        const consentUrl = Flow.orderConsentPageUrl(CRM_BASE_URL, consentToken);
        const consentPaper = !!orderConsent; // 紙の道は「ご署名」の文言（2026-11-12 スイッチ前の点検）
        const m = done.length === 1
          ? acceptMailText({ q: first, agreedName: name, payKey, delivery: await deliveryFromOfficeForQuote(first), preferredDate, consentUrl, consentPaper })
          : acceptMailTextGroup({ items: done, agreedName: name, payKey, preferredDate, consentUrl, consentPaper });
        const sent = await sendGmail({ to, cc: GMAIL_SENDER, subject: m.subject, body: m.body });
        mailed = true;
        for (const r of done) {
          await db.collection("activities").add({
            caseId: r.q.caseId, type: "gmail_sent", occurredAt: admin.firestore.FieldValue.serverTimestamp(),
            userId: me.uid, userName: me.email,
            subject: `メール送信: ${m.subject}`, body: `宛先: ${to}（受注確定の確認メール・送信元 ${sent.sender}）`, attachmentUrls: [],
          });
        }
      } catch (e) { mailError = String((e && e.message) || e || "送信に失敗しました"); console.error("staffAcceptQuote mail error:", e); }
    }
    // 承諾書のサイン＝発注（スイッチがオン）: 受注確認のメールが出ていない理由（無ければ ""）。Chat に手で連絡するよう出す
    const orderConsentMailProblem = Flow.orderConsentMailProblemKind({ orderConsent: !!orderConsent, sendMail: !!sendMail, to, mailed });

    // Chat（受注後の業務通知・未設定や停止なら受付通知、それも空ならCRM通知の投稿先）。利用者の情報・申込者名・連絡先は載せない
    try {
      const regions = await Promise.all(done.map((r) => officeRegionLabel({ officeId: r.q.officeId })));
      await notifyChat(await getWebhook("order"),
        `${orderConsent ? Flow.orderConsentChatHead(me.name) : Flow.staffAcceptChatHead(channel, me.name)}\n`
        + done.map((r, i) => `・#${r.q.caseNumber} ${regions[i]}${r.q.officeName || ""}（${r.q.estNo}）出荷 ${r.soNumber} ${yen(r.q.amounts?.totalIncl)}`
          + (acceptShipNote(r) ? `\n　${acceptShipNote(r)}` : "")).join("\n")
        + (orderConsent ? `\n承諾書: ${consentDisplayNo}（${ORDER_RECEIVED_VIA[orderConsent.receivedVia] || "その他"}で受け取り）` : "")
        // 紙の道で受注確認のメール（承諾書 v1.2 §6 の「受注確認のご連絡」）を出していなければ、手で連絡するよう知らせる（スイッチがオンのときだけ）
        + (orderConsentMailProblem ? `\n${Flow.orderConsentMailProblemText(orderConsentMailProblem, done.map((r) => ({ caseNumber: r.q.caseNumber, estNo: r.q.estNo })), { paper: true })}` : "")
        + `\n受付日: ${receivedDate}／お支払い: ${PAY_LABELS[payKey]}`
        + (errors.length ? `\n⚠️ ${errors.length}件は受注確定にできませんでした（CRMで確認してください）` : "")
        + (acceptChatSupplyLine(done) ? `\n${acceptChatSupplyLine(done)}` : ""),
        { threadKey: threadKeyFor(done.map((r) => r.q.caseId), done[0] && done[0].q.groupId) });
    } catch (e) { console.error("staffAcceptQuote chat error:", e.message); }

    return {
      ok: true,
      results: done.map((r) => ({ quoteId: r.quoteId, shipmentId: r.shipRefId, soNumber: r.soNumber, ...(r.noGoods ? { noGoods: true } : {}) })),
      partial: errors.length > 0,
      errors,
      mailed: mailed === true, mailError: mailError || null,
      ...(orderConsent ? { consentToken, displayNo: consentDisplayNo } : {}),
    };
  }
);

// ===== 見積もりの改版（2026-09-06・Phase 2）=====
// 「見積もりを取ったあと、支援の調整で台数・タイプ・機種を変えたい」に応えるための関数。
// 前の版は superseded にして残し、新しい版を作る（何をいつ変えたかが追える）。
// 出荷が下書きのうちは、その明細も新しい版に合わせて作り直す。
// 出荷を確定したあとは触らない（請求済・入金済の金額が動くと事故になるため）。既存の「出荷の修正」で直す。
exports.reviseQuote = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { quoteId, plan, btQty, usbQty, btExtra, usbExtra, usbConnector, reason, sendMail, ownReader, ownReaderIncl, ownReaderBasis, noAccompany } = request.data || {};
    if (!quoteId) throw new HttpsError("invalid-argument", "quoteId は必須です");
    if (!reason || !String(reason).trim()) throw new HttpsError("invalid-argument", "変更の理由をご入力ください（あとから経緯を追えるようにするためです）");

    const baseSnap = await db.collection("quotes").doc(String(quoteId)).get();
    if (!baseSnap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
    const base = { id: baseSnap.id, ...baseSnap.data() };

    const planKey = ["houmon", "kyojyu", "other"].includes(plan) ? plan : base.plan;
    // 金額はサーバーで出す（料金の正本 estimate-pricing.js の calcFromInput。0台＋事業所が購入した金額の見積もりもここ・2026-11-28）
    const ci = Pricing.calcFromInput(planKey, { btQty, usbQty, btExtra, usbExtra, ownReader, ownReaderIncl, noAccompany: noAccompany === true });
    if (!ci.ok) throw new HttpsError("invalid-argument", ci.error);
    const calc = ci.calc;
    // 0台で伴走支援費が ¥15,000 を下回るときは管理者だけ・購入額の根拠が必須（2026-11-28 次田さん決定）
    const pol = Pricing.checkOwnReaderPolicy({ calc, isAdmin: !!(me.user && me.user.role === "admin"), basis: ownReaderBasis });
    if (!pol.ok) throw new HttpsError(pol.belowFloor && !(me.user && me.user.role === "admin") ? "permission-denied" : "invalid-argument", pol.error);
    const basis = ci.ownReader ? pol.basis : "";
    const connector = ["A", "C"].includes(usbConnector) && !ci.ownReader ? usbConnector : null;
    // 事業所が購入（0台）のときは台数を0に固定して渡す（入力の台数は使わない・2026-11-28 レビュー中3）
    const items = ci.ownReader ? [] : Pricing.buildItems({ btQty, usbQty, btExtra, usbExtra, usbConnector: connector });
    const amounts = quoteAmountsOf(calc);
    const cardReaders = [];
    const bt = Number(btQty) || 0, usb = Number(usbQty) || 0, btx = Number(btExtra) || 0, usbx = Number(usbExtra) || 0;
    if (bt > 0 || btx > 0) cardReaders.push({ type: "BT", subsidyQty: bt, extraQty: btx });
    if (usb > 0 || usbx > 0) cardReaders.push({ type: "USB", subsidyQty: usb, extraQty: usbx, connector });

    // 出荷の状態（下書きなら作り直す・確定後は触らない）と、承諾書の取り直しの印（共通・quoteVersionContext）
    const vc = await quoteVersionContext(base, { items, amounts });
    const { shipmentId, shipStatus, consentStale, consentClearReason } = vc;
    // 伴走支援費の PM 値引き（2026-11-13）は、台数・区分を変えた版には引き継がない（標準額が変わるため）。外れたことを記録に残す
    const prevPm = Math.max(Number(base.amounts?.pmDiscount) || 0, shipmentId && shipStatus === "draft" ? vc.shipPm : 0);
    const pmNote = prevPm > 0 ? `\n${(await loadPm()).pmRemovedByReviseText(prevPm)}` : "";

    const before = quoteItemsSummary(base.items, base.amounts);
    const after = quoteItemsSummary(items, amounts);
    const { quoteRef, version, estNo, shipNoGoods } = await writeQuoteVersion({
      base, planKey, calc, items, amounts, cardReaders, reason, email, uid: request.auth.uid, vc,
      // 購入額の根拠（0台のときだけ・2026-11-28）。0台でなくなった版では消す
      quoteExtra: basis ? { ownReaderBasis: basis } : {},
      caseExtra: { ownReaderBasis: basis ? basis : admin.firestore.FieldValue.delete() },
      activity: (v) => ({
        subject: `見積もりを変更（${base.estNo} v${base.version} → v${v}）`,
        body: `理由: ${String(reason).trim()}\n変更前: ${before}（${yen(Number(base.amounts?.totalIncl || 0))}）\n`
          + `変更後: ${after}（${yen(calc.totalIncl)}）`
          + (shipmentId && shipStatus === "draft" ? `\n出荷 ${base.shipmentNo || ""} の下書きも新しい内容に更新しました。` : "")
          + (basis ? `\n購入額の根拠: ${basis}` : "")
          + (pol.belowFloor ? `\n⚠ 伴走支援費 ${yen(calc.accFeeIncl)} は ${yen(Pricing.OWN_READER_FLOOR)} を下回ります（管理者が変更）` : "")
          + pmNote
          + (consentStale !== true ? "" : consentClearReason
            ? "\n⚠️ 承諾書に署名いただいた内容と変わったため、新しい版で承諾書の取り直しが要ります（出荷は止めていません）。"
            : "\n⚠️ 出荷をキャンセルしたため前の承諾書の発注は取り消しになっています。新しい版で承諾書の取り直しが要ります。"),
      }),
    });

    // 事業所へ変更後の見積もりを知らせる（PDFはこの時点では無いので、金額と変更点をメールで伝える）
    const mailed = await mailRevisedQuote({ base, quoteId: quoteRef.id, estNo, version, amounts, sendMail, request, email });
    return { ok: true, quoteId: quoteRef.id, version, totalIncl: calc.totalIncl, mailed, shipmentUpdated: !!(shipmentId && shipStatus === "draft"),
      ...(shipNoGoods ? { shipmentNoGoods: true } : {}),
      ...(prevPm > 0 ? { pmDiscountRemoved: prevPm } : {}),
      ...(consentStale == null ? {} : { orderConsentStale: consentStale }) };
  }
);

// ===== 見積もりの版を作る共通部分（reviseQuote・setQuoteDiscount・2026-11-13 切り出し）=====
// computeAmounts の結果 → quotes.amounts の形
// （形の正本は estimate-pricing.js の quoteAmounts。事業所が購入した見積もりだけ ownReaderIncl を持つ・2026-11-28）
function quoteAmountsOf(calc) {
  return Pricing.quoteAmounts(calc);
}
// 対応記録に出す見積もりの構成（「cir415a-01×2・…」。0台＋事業所が購入した見積もりは「カードリーダーは事業所で購入（¥11,800）」）
function quoteItemsSummary(items, amounts) {
  const own = Number(amounts && amounts.ownReaderIncl) || 0;
  const list = (Array.isArray(items) ? items : []).map((i) => `${i.sku}×${(Number(i.subsidyQty) || 0) + (Number(i.extraQty) || 0)}`).join("・");
  return own > 0 ? `カードリーダーは事業所で購入（${yen(own)}）` : (amounts && amounts.noAccompany === true ? `${list}（伴走支援費なし）` : list);
}
// 出荷の状態を確認（下書きなら作り直す・確定後は触らない）し、承諾書の取り直しの印を決める。
// items・amounts は新しい版のもの（承諾書に焼き込んだ内容と比べる）
// tx を渡すとトランザクションの中で読む（setQuoteDiscount・2026-11-13 レビュー中-2）。渡さなければ今までどおり（reviseQuote）
async function quoteVersionContext(base, { items, amounts }, { shipLockedMsg = null, tx = null } = {}) {
  const read = (ref) => (tx ? tx.get(ref) : ref.get());
  let shipmentId = base.shipmentId || null, shipStatus = null, shipPm = 0;
  if (shipmentId) {
    const sh = await read(db.collection("shipments").doc(shipmentId));
    shipStatus = sh.exists ? (sh.data().status || null) : null;
    // 下書きの出荷に入っている値引きの行（作り直すと消える）。記録に残すために額を控える
    shipPm = sh.exists ? (sh.data().items || []).filter((i) => i && i.sku === "discount" && i.pm === true)
      .reduce((a, i) => a + Math.max(0, -(Number(i.unitPrice) || 0)), 0) : 0;
    // 依頼済（requested）も止める: 出荷指示をすでにセンターへ投稿しているため（2026-10-21 出荷の二段階化）
    if (sh.exists && shipStatus === "requested" && !shipLockedMsg) {
      throw new HttpsError("failed-precondition",
        `この見積もりの出荷（${sh.data().soNumber}）はすでに出荷を依頼済みです（出荷指示を投稿済み）。見積もりを作り直すときは、先に供給管理の出荷一覧で「依頼を取り消す」（下書きへ戻す）をしてから、もう一度やり直してください。センターへの取り消しの連絡もお願いします。`);
    }
    if (sh.exists && shipStatus !== "draft") {
      throw new HttpsError("failed-precondition", shipLockedMsg ? shipLockedMsg(sh.data().soNumber, shipStatus)
        : `この見積もりの出荷（${sh.data().soNumber}）はすでに「${shipStatus}」です。見積もりの作り直しではなく、供給管理の「出荷の修正」で直してください。`);
    }
  }

  // 承諾書のサイン＝発注（2026-11-12・発3）: 発注の承諾書がある案件（cases.orderConsentToken）で見積もりを直したら、
  // 承諾書に焼き込んだ内容（品目・台数・合計）と比べ、違えば cases.orderConsentStale:true（承諾書の取り直しが要る）。
  // 出荷は止めない（第1段）。承諾書の無い案件（設定オフのときはすべて）は何も足さない（従来どおり）。
  // 値引き（2026-11-13）で合計が下がった版も「違う」になる＝取り直しの印が立つ（値下げでも立てる）
  let consentStale = null, consentClearReason = false;
  const caseSnapR = await read(db.collection("cases").doc(base.caseId));
  const kaseR = caseSnapR.exists ? caseSnapR.data() : null;
  if (kaseR && kaseR.orderConsentToken) {
    let entry = null;
    try {
      const cs = await read(db.collection("consentRequests").doc(String(kaseR.orderConsentToken)));
      const qs = cs.exists && Array.isArray(cs.data().quotes) ? cs.data().quotes : [];
      entry = qs.find((e) => e && e.caseId === base.caseId) || null;
    } catch (e) { console.warn("quoteVersionContext: consent read failed", e.message); }
    // 出荷キャンセルで立てた印は、内容が同じ改版でも下ろさない。それ以外は理由を消す（reviseConsentStale・小さな指摘4）
    const rs = reviseConsentStale(kaseR, orderConsentStaleAfterRevise(entry, { items, amounts }));
    consentStale = rs.stale; consentClearReason = rs.clearReason;
  }
  // まとめ見積もりの所属は案件の quoteGroupId が正。新しい版へ引き継ぐ（writeQuoteVersion・2026-12-13 U9b）
  return { shipmentId, shipStatus, shipPm, consentStale, consentClearReason, quoteGroupId: (kaseR && kaseR.quoteGroupId) || "" };
}
// 新しい版を書く（前の版は superseded・案件の金額・下書きの出荷の作り直し・対応記録）。1つの batch で書く。
// quoteExtra … 新しい版に足す項目（値引きの記録など）。activity(version) … 対応記録の {subject, body}
// tx を渡すと、兄弟の版の読み取りと書き込みをそのトランザクションで行い、commit はしない（呼び出し側のトランザクションが確定する）
async function writeQuoteVersion({ base, planKey, calc, items, amounts, cardReaders, reason, email, uid, vc, quoteExtra = {}, shipExtra = {}, caseExtra = {}, activity, tx = null }) {
  const { shipmentId, shipStatus, consentStale, consentClearReason } = vc;
  const now = admin.firestore.FieldValue.serverTimestamp();
  const estNo = base.estNo; // 番号は引き継ぎ、版だけ上げる
  const version = (Number(base.version) || 1) + 1;
  const accessToken = newToken();
  const quoteRef = db.collection("quotes").doc();
  // 同じ案件の生きている版はすべて superseded に（読み取りは書き込みより前）
  const sibQuery = db.collection("quotes").where("caseId", "==", base.caseId);
  const sibSnap = tx ? await tx.get(sibQuery) : await sibQuery.get();
  // まとめ見積もりの一員なら、新しい版もそのまとめに残す（承諾書の「同じまとめか」の判定は見積もりの groupId を見る・2026-12-13 U9b）
  const gf = (await loadQuoteGroupJoin()).carryGroupFields(vc.quoteGroupId, base);
  const batch = tx || db.batch();
  for (const d of sibSnap.docs) {
    const st = d.data().status;
    if (st === "issued" || st === "accepted") batch.update(d.ref, { status: "superseded", supersededAt: now });
  }
  batch.set(quoteRef, {
    caseId: base.caseId, officeId: base.officeId || null, caseNumber: base.caseNumber || null,
    estNo, version, plan: planKey, planLabel: calc.plan.label, items, amounts,
    status: base.status === "accepted" ? "accepted" : "issued",
    supersedes: base.id, reason: String(reason).trim().slice(0, 500),
    validUntil: daysFromNow(30),   // 改版は新しい見積書なので有効期限を30日振り直す（2026-09-14）
    createdVia: "staff", createdBy: email, createdAt: now,
    contactEmail: normalizeEmail(base.contactEmail), contactName: base.contactName || "",
    officeName: base.officeName || "", corpName: base.corpName || "",
    accessToken, pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null,
    shipmentId: shipmentId || null, shipmentNo: base.shipmentNo || null,
    payMethod: base.payMethod || null, delivery: base.delivery || null,
    acceptedAt: base.acceptedAt || null, acceptedBy: base.acceptedBy || null,
    ...(gf || {}),
    ...quoteExtra,
  });
  batch.update(db.collection("cases").doc(base.caseId), {
    latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now,
    ...(gf && gf.groupId !== vc.quoteGroupId ? { quoteGroupId: gf.groupId } : {}), // 案件側だけ欠けていた分を補う
    subsidyPlan: calc.plan.label, ...(cardReaders ? { cardReaders } : {}), subsidyCategory: planKey,
    expectedSubsidyAmount: amounts.grantAmt, totalAmount: amounts.totalIncl,
    specialDiscount: calc.discount, selfPay: amounts.selfPay,
    ...(consentStale == null ? {} : { orderConsentStale: consentStale }),
    ...(consentClearReason ? { orderConsentStaleReason: admin.firestore.FieldValue.delete() } : {}),
    ...caseExtra,
  });
  // 下書きの出荷は最新の内容に作り直す（数量・品番・金額）。値引きの行は amounts.pmDiscount から出る（shipmentItemsFromQuote）
  let shipNoGoods = false;
  if (shipmentId && shipStatus === "draft") {
    const shipItems = shipmentItemsFromQuote({ items, amounts, pmDiscount: quoteExtra.pmDiscount || null, ownReaderBasis: quoteExtra.ownReaderBasis || "", createdBy: email });
    // 受注後に 1台 → 0台（事業所が購入）へ変えて、明細が在庫を使わない行だけになったら、受注確定と同じく「出荷なし」の発送済にする
    // （下書きのまま残すと「すでに発送済（記録のみ）」で倉庫の一覧・レターパックの欄に出てしまう・2026-11-28 レビュー中1）
    shipNoGoods = isNoGoodsItems(shipItems);
    batch.update(db.collection("shipments").doc(shipmentId), {
      items: shipItems,
      ...(shipNoGoods ? noGoodsShipPatch({ name: email, email, now }) : {}),
      quoteId: quoteRef.id, estNo,
      // 伴走支援費ブロックの復元に使う補助区分・台数も新しい版に合わせる（2026-10-21 レビュー指摘 2）
      subsidyCategory: planKey || null, subsidyQty: Flow.subsidyQtyFromItems(items, Pricing.SKU.BT),
      pmDiscount: admin.firestore.FieldValue.delete(),
      noAccompany: amounts && amounts.noAccompany === true ? true : admin.firestore.FieldValue.delete(), // 伴走支援費なしの印（2026-12-10）
      ...shipExtra,
      updatedAt: now, updatedBy: email,
    });
  }
  const act = activity(version);
  batch.set(db.collection("activities").doc(), {
    caseId: base.caseId, type: "memo", occurredAt: now, userId: uid, userName: email,
    subject: act.subject,
    body: act.body + (shipNoGoods ? `\n出荷 ${base.shipmentNo || ""} は物の出荷なし（カードリーダーは事業所で購入済み・伴走支援費のみ）になったため、発送済（出荷なし）にしました（在庫は動かさない・出荷指示は投稿しません）。次は請求書です。` : ""),
    attachmentUrls: [],
  });
  if (!tx) await batch.commit();
  return { quoteRef, version, estNo, shipNoGoods };
}
// 変更後の見積もりのお知らせメール（reviseQuote・setQuoteDiscount）。送れたら true
// quoteId … 新しい版の見積もり。スイッチがオンで同意できる版なら、承諾書に同意して発注できるアドレスを載せる（2026-12-04。
//            受注後の改版〔accepted のまま〕・オフのときは載せない＝今の文面のまま）
async function mailRevisedQuote({ base, quoteId, estNo, version, amounts, sendMail, request, email, lead = "お打ち合わせの内容にもとづき、お見積もりを変更しました。" }) {
  const to = normalizeEmail(base.contactEmail);
  if (sendMail === false || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;
  const link = await quoteOrderLinkForMailById(quoteId);
  const diff = Number(amounts.totalIncl) - (Number(base.amounts?.totalIncl) || 0);
  const pm = Number(amounts.pmDiscount) || 0;
  try {
    await sendGmail({
      to, cc: GMAIL_SENDER,
      subject: `【変更後】【NPO法人タダカヨ】お見積もりの内容を変更しました（${estNo}）`,
      body:
        `${[base.corpName, base.officeName].filter(Boolean).join("　")} 御中\n${base.contactName ? base.contactName + " 様" : "ご担当者様"}\n\n` +
        `${lead}\n\n` +
        `見積番号: ${estNo}（第${version}版）\n` +
        `変更後の合計（税込）: ${yen(amounts.totalIncl)}　／　助成金充当: ${yen(amounts.grantAmt)}　／　自己負担: ${yen(amounts.selfPay)}\n` +
        (pm > 0 ? `うち値引き −${yen(pm)}（接続サポート等経費（伴走支援費）から）\n` : "") +
        (diff !== 0 ? `前回との差額: ${diff > 0 ? "＋" : "−"}${yen(Math.abs(diff))}\n` : "") +
        `\n内容にお間違いがないか、ご確認をお願いします。相違があればこのメールへの返信でお知らせください。\n\n` +
        (link.url ? `${OrderLink.quoteMailOrderBlock({ url: link.url, until: link.until })}紙の承諾書でのご発注も、このメールへの返信で承ります。\n\n` : "") +
        `NPO法人タダカヨ 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`,
    });
    await addActivityMarked("quote_revised", base.caseId, {
      caseId: base.caseId, type: "gmail_sent", occurredAt: admin.firestore.FieldValue.serverTimestamp(),
      userId: request.auth.uid, userName: email,
      subject: `メール送信: 【変更後】お見積もり（${estNo} v${version}）`, body: `宛先: ${to}`, attachmentUrls: [],
    });
    return true;
  } catch (e) { console.error("mailRevisedQuote error:", e); return false; }
}

// ===== 伴走支援費の PM 値引き（2026-11-13・判定は pm-discount.mjs＝正本 admin/js/pm-discount.js）=====
// 管理者だけ。見積もりに入れる（新しい版を作る・前の版は superseded・下書きの出荷も作り直す）。
// data: { quoteId, amount（税込・整数円）, reason（必須）, remove?:true（外す）, sendMail?:boolean }
// 出荷が下書きより先に進んでいるときは見積もりではなく出荷に入れる（setShipmentDiscount）。
exports.setQuoteDiscount = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    const me = await requireStaff(request, { allow: "admin" });
    const PM = await loadPm();
    const { quoteId, amount, reason, remove, sendMail } = request.data || {};
    if (!quoteId || typeof quoteId !== "string") throw new HttpsError("invalid-argument", "quoteId は必須です");
    // 見積もり・出荷・案件・兄弟の版の読み取りと書き込みを1つのトランザクションで行う（2026-11-13 レビュー中-2）。
    // 中で「見積もりが issued/accepted のまま」「出荷が draft のまま」を確かめ直す（同時に改版・依頼されたら止める）
    let res = null;
    await db.runTransaction(async (tx) => {
      const baseSnap = await tx.get(db.collection("quotes").doc(quoteId));
      if (!baseSnap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
      const base = { id: baseSnap.id, ...baseSnap.data() };
      if (!["issued", "accepted"].includes(base.status)) {
        throw new HttpsError("failed-precondition", "この見積もりは旧版か期限切れのため、値引きを入れられません（最新の版で入れてください）");
      }
      // 値引き前の金額は料金の正本（computeAmounts）で出し直す。保存値と合わない古い見積もりには入れない（安全側）
      // 0台＋事業所が購入した見積もり（amounts.ownReaderIncl・2026-11-28）は、上限 − 購入額で出し直す（calcOfSavedQuote）
      const calc = Pricing.calcOfSavedQuote(base);
      const prevPm = Number(base.amounts?.pmDiscount) || 0;
      if (calc.totalIncl - prevPm !== Number(base.amounts?.totalIncl) || calc.discount !== Number(base.amounts?.discount || 0)) {
        throw new HttpsError("failed-precondition", "この見積もりの金額が今の料金の計算と合いません（料金改定前の見積もりなど）。先に「内容を変更する」で新しい版にしてから入れてください");
      }
      const baseAmounts = quoteAmountsOf(calc);
      const standardFee = PM.standardFeeOfAmounts(baseAmounts);
      const v = PM.validatePmDiscount({ amount, reason, standardFee, remove: remove === true });
      if (!v.ok) throw new HttpsError("invalid-argument", v.errors.join("\n"));
      if (remove === true && !prevPm) throw new HttpsError("failed-precondition", "この見積もりには値引きが入っていません");
      if (remove !== true && v.amount === prevPm) throw new HttpsError("failed-precondition", "値引きの額が今と同じです（変わりません）");
      const newPm = remove === true ? 0 : v.amount;
      const amounts = PM.applyToAmounts(baseAmounts, newPm);
      const rec = newPm ? PM.buildPmRecord({ amount: newPm, reason: v.reason, standardFee, byEmail: me.email, byName: me.name }) : null;
      const now = admin.firestore.FieldValue.serverTimestamp();

      const vc = await quoteVersionContext(base, { items: base.items || [], amounts }, {
        tx,
        shipLockedMsg: (soNo, st) => `この見積もりの出荷（${soNo}）はすでに「${st}」です。値引きは見積もりではなく、供給管理の出荷の「値引きを入れる」から入れてください（請求済の前まで）。`,
      });
      // 下書きの出荷にすでに値引きがあれば、それを「前の額」にする（2026-11-13 レビュー低-4）
      const prevForText = vc.shipmentId && vc.shipStatus === "draft" && vc.shipPm > 0 ? vc.shipPm : prevPm;
      const target = `${base.estNo} v${(Number(base.version) || 1) + 1}`;
      const txt = PM.pmActivityText({ target: `見積もり ${target}`, prevAmount: prevForText, rec, reason: v.reason, byName: me.name });
      const w = await writeQuoteVersion({
        base, planKey: base.plan, calc, items: base.items || [], amounts, cardReaders: null,
        reason: newPm ? `伴走支援費の値引き: ${v.reason}` : `伴走支援費の値引きを外す: ${v.reason}`,
        email: me.email, uid: request.auth.uid, vc, tx,
        quoteExtra: { ...(rec ? { pmDiscount: { ...rec, at: now } } : {}), ...(base.ownReaderBasis ? { ownReaderBasis: base.ownReaderBasis } : {}) },
        shipExtra: rec ? { pmDiscount: { ...rec, at: now } } : {},
        activity: () => ({
          subject: txt.subject,
          body: txt.body
            + (vc.shipmentId && vc.shipStatus === "draft" ? `\n出荷 ${base.shipmentNo || ""} の下書きも新しい内容に更新しました。` : "")
            + (vc.consentStale !== true ? "" : "\n⚠️ 承諾書に署名いただいた内容と変わったため、新しい版で承諾書の取り直しが要ります（出荷は止めていません）。"),
        }),
      });
      res = { base, amounts, rec, newPm, vc, ...w };
    });
    const { base, amounts, rec, newPm, vc, quoteRef, version, estNo } = res;
    const mailed = await mailRevisedQuote({ base, quoteId: quoteRef.id, estNo, version, amounts, sendMail: sendMail === true, request, email: me.email,
      lead: newPm ? "接続サポート等経費（伴走支援費）を値引きしたお見積もりに変更しました。" : "お見積もりの内容を変更しました。" });
    return { ok: true, quoteId: quoteRef.id, version, totalIncl: amounts.totalIncl, pmDiscount: newPm, belowFloor: !!(rec && rec.belowFloor),
      mailed, shipmentUpdated: !!(vc.shipmentId && vc.shipStatus === "draft"),
      ...(vc.consentStale == null ? {} : { orderConsentStale: vc.consentStale }) };
  }
);

// 出荷に入れる（見積もりの無い手作りの出荷や、下書きより先に進んだ出荷用）。請求済の前まで（invoiced・paid・canceled は不可＝supply.js の shipIsLocked と同じ）。
// 見積もりのある下書き・依頼済の出荷は拒否して見積もりカードへ案内する（申込・改版で明細が作り直されて消えるため・2026-11-13 レビュー中-1）。
// data: { shipmentId, amount, reason, remove?:true }。行と記録はトランザクションの中で書く（更新の取り合いで二重に引かない）
exports.setShipmentDiscount = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, memory: "256MiB", serviceAccount: SA_MAIL },
  async (request) => {
    const me = await requireStaff(request, { allow: "admin" });
    const PM = await loadPm();
    const { shipmentId, amount, reason, remove } = request.data || {};
    if (!shipmentId || typeof shipmentId !== "string") throw new HttpsError("invalid-argument", "shipmentId は必須です");
    const ref = db.collection("shipments").doc(shipmentId);
    let out = null;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "出荷が見つかりません");
      const s = snap.data();
      const st = s.status || "shipped";
      if (["invoiced", "paid", "canceled"].includes(st)) {
        throw new HttpsError("failed-precondition", `この出荷（${s.soNumber || ""}）は「${st}」のため、値引きを入れられません（請求書を出す前まで）`);
      }
      if (!PM.pmApplicableShipment(s)) throw new HttpsError("failed-precondition", "値引きは事業所向け（税込）の出荷だけに入れられます（認定パートナー向けの卸には入れません）");
      if (PM.shipmentPmBlockedByQuote(s)) throw new HttpsError("failed-precondition", PM.MSG_USE_QUOTE, { code: "use_quote_discount" });
      if (PM.shipmentPmBlockedByCredit(s)) throw new HttpsError("failed-precondition", PM.MSG_CREDIT_LINKED);
      // 承諾書の取り直しの印（2026-11-13 レビュー中-3）。読み取りは書き込みより前
      const caseRef = s.caseId ? db.collection("cases").doc(String(s.caseId)) : null;
      const kase = caseRef ? ((await tx.get(caseRef)).data() || null) : null;
      const items = Array.isArray(s.items) ? s.items : [];
      const prevPm = PM.pmAmountOfItems(items);
      const standardFee = PM.standardFeeOf(items);
      const v = PM.validatePmDiscount({ amount, reason, standardFee, remove: remove === true });
      if (!v.ok) throw new HttpsError("invalid-argument", v.errors.join("\n"));
      if (remove === true && !prevPm) throw new HttpsError("failed-precondition", "この出荷には値引きが入っていません");
      if (remove !== true && v.amount === prevPm) throw new HttpsError("failed-precondition", "値引きの額が今と同じです（変わりません）");
      const newPm = remove === true ? 0 : v.amount;
      // 値引きの行は1つまで（入れ直しは置き換え）。末尾に足す
      const nextItems = PM.withoutPmRows(items).concat(newPm ? [PM.pmDiscountRow(newPm)] : []);
      const rec = newPm ? PM.buildPmRecord({ amount: newPm, reason: v.reason, standardFee, byEmail: me.email, byName: me.name }) : null;
      const chk = PM.checkPmRows(nextItems, rec);
      if (!chk.ok) throw new HttpsError("failed-precondition", chk.errors.join("\n"));
      const now = admin.firestore.FieldValue.serverTimestamp();
      tx.update(ref, { items: nextItems, pmDiscount: rec ? { ...rec, at: now } : admin.firestore.FieldValue.delete(), updatedAt: now, updatedBy: me.email });
      // 発注の承諾書がある案件は、署名した金額と変わるので取り直しの印を立てる（値下げでも・出荷キャンセルの理由はそのまま）
      let consentStale = false;
      if (kase && kase.orderConsentToken) {
        const rs = reviseConsentStale(kase, true);
        consentStale = rs.stale;
        tx.update(caseRef, { orderConsentStale: rs.stale, updatedAt: now,
          ...(rs.clearReason ? { orderConsentStaleReason: admin.firestore.FieldValue.delete() } : {}) });
      }
      if (s.caseId) {
        const txt = PM.pmActivityText({ target: `出荷 ${s.soNumber || ""}`, prevAmount: prevPm, rec, reason: v.reason, byName: me.name });
        tx.set(db.collection("activities").doc(), {
          caseId: s.caseId, type: "memo", occurredAt: now, userId: request.auth.uid, userName: me.email,
          subject: txt.subject,
          body: txt.body + (consentStale ? "\n⚠️ 承諾書に署名いただいた金額と変わったため、承諾書の取り直しが要ります（出荷は止めていません）。" : ""),
          attachmentUrls: [],
        });
      }
      out = { ok: true, shipmentId, soNumber: s.soNumber || "", pmDiscount: newPm, belowFloor: !!(rec && rec.belowFloor), standardFee,
        ...(kase && kase.orderConsentToken ? { orderConsentStale: consentStale } : {}) };
    });
    return out;
  }
);

// CRM から見積書PDFを再送（スタッフ操作・保存済みPDFを Storage から読んで添付）
// dryRun: true を付けると、送らずに「宛先・cc・件名・本文・添付名」だけを返す（画面の送付前の確認「詳細を見る」・2026-12-13 U8）。
//   送らない・見積もりも対応記録も案件も書かない（読むだけ）。この関数には1日の送信数の上限は無い（上限は公開の入口 sendQuotePdf だけ）ので、数えない。
//   flow: "pdf" を添えると、PDFの保存と同時に送る初回（saveQuotePdf）の文面を返す（この時点では PDF が未保存でもよい）。省くと再送（resendQuoteMail）の文面。
exports.resendQuoteMail = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { quoteId, to: toOverride, dryRun, flow: flowIn } = request.data || {};
    if (!quoteId) throw new HttpsError("invalid-argument", "quoteId は必須です");
    const flow = dryRun === true && flowIn === "pdf" ? "pdf" : "resend";
    const ref = db.collection("quotes").doc(String(quoteId));
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
    const q = { id: snap.id, ...snap.data() };
    if (flow === "resend" && !q.pdfPath) throw new HttpsError("failed-precondition", "この見積もりのPDFは保存されていません（事業所側でPDF作成が完了していない可能性）");
    // 古い版（superseded）と期限切れ（発行中で validUntil が今以前）の見積もりは、本送信も dryRun の下見も断る（画面は送れないとき下見を呼ばない。2026-12-17）。
    // 期限切れの見積書を送ると、先方が承諾書を返しても受注確定が期限切れで止まるため。古い版は新しい版をお送りいただく（次田さん決定・古い版を先に見る）
    const QE = await loadQuoteExpiry();
    const blockMsg = QE.sendBlockMessage(q);
    if (blockMsg) throw new HttpsError("failed-precondition", blockMsg);
    const plan = await quoteMailPlan(q, { flow, toOverride });
    const to = plan.to;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new HttpsError("invalid-argument", "宛先メールアドレスが不正です");
    if (dryRun === true) {
      return { dryRun: true, flow, to, cc: plan.cc, subject: plan.subject, text: plan.body, attachmentName: plan.attachmentName, alreadyMailed: !!q.mailedAt };
    }
    try {
      const [buf] = await admin.storage().bucket(QUOTE_BUCKET).file(q.pdfPath).download();
      const sent = await sendGmail({ to, cc: plan.cc, subject: plan.subject, body: plan.body,
        attachments: [{ filename: plan.attachmentName, mimeType: "application/pdf", contentBase64: buf.toString("base64") }] });
      const now = admin.firestore.FieldValue.serverTimestamp();
      await ref.update({ mailedAt: now, mailedTo: to, mailError: null });
      await addActivityMarked("quote_staff_resend", q.caseId, {
        caseId: q.caseId, type: "gmail_sent", occurredAt: now, userId: request.auth.uid, userName: email,
        subject: `メール送信: ${plan.subject}`, body: `宛先: ${to}（見積書PDF添付）`, attachmentUrls: q.pdfUrl ? [q.pdfUrl] : [],
      });
      await db.collection("cases").doc(q.caseId).update({ updatedAt: now });
      return { ok: true, id: sent.id };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      console.error("resendQuoteMail error:", e);
      throw new HttpsError("internal", `送信処理に失敗しました: ${e.message}`);
    }
  }
);

// ===== 合計見積書の画面から、まとめて事業所へ送付（2026-12-13 画面の改良 第4弾 U9c・次田さん決定 第4弾 決定3）=====
// 法人の窓口へ1通: 各事業所の最新の見積書PDF（1通10事業所まで）＋合計見積書PDF。11事業所以上は事業所を分けて2通以上（画面が通ごとに呼ぶ）。
// PDF は画面（quote-group-print.html）が html2pdf で作って base64 で渡す（見積書1件の saveQuotePdf と同じ作り方）。
// 入力: { groupId, to, pdfs:[{ quoteId, pdfBase64 }], groupPdfBase64, part, parts, dryRun }
//   dryRun: true … 送らずに { to, cc, subject, text, attachmentNames } だけ返す（PDF は無くてもよい）。見積もり・対応記録・案件は書かない。
//     この関数には1日の送信数の上限は無い（上限は公開の入口 sendQuotePdf だけ・resendQuoteMail と同じ）ので、数えない。
// サーバーは画面の判定を信用せず、まとめを読み直して確かめる（判定は quote-group-send-rules.js）:
//   ・渡された見積書が、いまのまとめの事業所の「最新の・発行中の版」であること ・宛先がまとめの事業所の連絡先のメールのどれかであること ・1通10事業所まで
//   ・PDF は公開の経路と同じ検査（本物の PDF か・1通の大きさ・合計 10MB 以下）
// 送ったあとの記録: 付けた各見積もりに pdfPath・pdfUrl・mailedAt・mailedTo、各案件に対応記録（gmail_sent）1件。
// 【再送】: この通に付けた見積書がすべて送付済みのときだけ（1つでも未送付があれば付けない）。
exports.staffSendQuoteGroupMail = onCall(
  { region: "asia-northeast1", timeoutSeconds: 180, memory: "1GiB", serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール＋練習生の拒否を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { groupId, to: toIn, pdfs, groupPdfBase64, dryRun } = request.data || {};
    const part = request.data?.part == null ? 1 : Number(request.data.part);
    const parts = request.data?.parts == null ? 1 : Number(request.data.parts);
    if (!groupId || typeof groupId !== "string") throw new HttpsError("invalid-argument", "groupId は必須です");
    if (!Array.isArray(pdfs) || !pdfs.length) throw new HttpsError("invalid-argument", "送る見積書を指定してください");
    if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || parts < 1 || part > parts || parts > 20) throw new HttpsError("invalid-argument", "part・parts が不正です");
    if (pdfs.some((p) => !p || typeof p !== "object" || !p.quoteId || typeof p.quoteId !== "string")) throw new HttpsError("invalid-argument", "pdfs の quoteId が不正です");
    const R = await loadQuoteGroupSend();
    const J = await loadQuoteGroupJoin();
    const isDry = dryRun === true;

    // --- PDF の検査（見積もりを読む前に。公開の経路と同じ検査・大きさ）---
    let checkedPdfs = [], checkedTotal = null;
    if (!isDry) {
      if (pdfs.some((p) => typeof p.pdfBase64 !== "string") || typeof groupPdfBase64 !== "string") throw new HttpsError("invalid-argument", "各事業所の見積書と合計見積書のPDFが必要です");
      if (pdfs.length > R.MAX_OFFICES_PER_MAIL) throw new HttpsError("invalid-argument", R.REASONS.too_many);
      const totalLen = pdfs.reduce((a, p) => a + p.pdfBase64.length, groupPdfBase64.length);
      if (totalLen > 13_400_000) throw new HttpsError("invalid-argument", "PDFが大きすぎます（合計10MB以下）");
      for (const p of pdfs) {
        const c = QuoteGuard.checkQuotePdf(p.pdfBase64);
        if (!c.ok) throw new HttpsError("invalid-argument", c.message);
        checkedPdfs.push(c.base64);
      }
      const ct = QuoteGuard.checkQuotePdf(groupPdfBase64);
      if (!ct.ok) throw new HttpsError("invalid-argument", ct.message);
      checkedTotal = ct.base64;
    }

    // --- まとめを読み直す（いまの事業所と、それぞれの最新の見積もり）---
    const readNow = { get: (ref) => ref.get() }; // loadGroupMembers は tx.get だけを使うので、トランザクション無しの読み取りを渡す
    const entries = await loadGroupMembers(readNow, J, groupId, "");
    if (!entries.length) throw new HttpsError("not-found", "まとめ見積もりが見つかりません");
    const caseDocs = await Promise.all(entries.map((e) => db.collection("cases").doc(e.caseId).get()));
    const members = entries.map((e, i) => {
      const latest = J.pickLatest(e);
      const k = caseDocs[i].exists ? caseDocs[i].data() : {};
      return { caseId: e.caseId, officeName: e.officeName, groupIndex: latest ? latest.groupIndex : null,
        contactEmail: k.contactEmail || "", quote: latest ? { ...latest, id: latest.id } : null };
    });
    // 1事業所でも期限切れ（発行中で validUntil が今以前）があれば、まとめ全体を送らない（checkSendRequest の group_expired・2026-12-17）
    const chk = R.checkSendRequest({ members, quoteIds: pdfs.map((p) => p.quoteId), to: toIn, norm: normalizeEmail });
    if (!chk.ok) throw new HttpsError(chk.code === "bad_recipient" ? "invalid-argument" : "failed-precondition", chk.reason);
    const to = QuoteGuard.quoteMailRecipient(chk.to);
    if (!to) throw new HttpsError("invalid-argument", R.REASONS.bad_recipient);
    const included = chk.offices.map((o) => ({ id: o.quote.id, ...o.quote }));
    // 発注のアドレスと合計は、まとめ全体（承諾書は全事業所を1件に焼き込むため）。groupIndex の順
    const allQuotes = members.filter((m) => m.quote).sort((a, b) => (a.groupIndex ?? 9999) - (b.groupIndex ?? 9999)).map((m) => ({ id: m.quote.id, ...m.quote }));
    const link = await quoteOrderLinkForMail(allQuotes);
    const resend = R.isResendMail(included);
    const m = await quoteGroupMailText(included, { orderUrl: link.url, until: link.until, allQuotes, resend, part, parts, withTotalPdf: true });
    const attachmentNames = [...included.map((q) => `${q.estNo}.pdf`), `${allQuotes[0].estNo}-total.pdf`];
    if (isDry) {
      return { dryRun: true, to, cc: GMAIL_SENDER, subject: m.subject, text: m.body, attachmentNames, part, parts, alreadyMailed: resend };
    }

    // --- 送る（各事業所のPDFを保存 → 1通で送る → 記録）---
    const saves = [];
    for (let i = 0; i < included.length; i++) {
      const q = included[i];
      const saved = await storeQuotePdfFile(q.caseId, `${q.estNo}-v${q.version}.pdf`, checkedPdfs[i]);
      saves.push({ q, saved, pdfBase64: checkedPdfs[i] });
    }
    const quoteRefOf = (q) => db.collection("quotes").doc(q.id);
    let sent;
    try {
      const attachments = [
        ...saves.map(({ q, pdfBase64 }) => ({ filename: `${q.estNo}.pdf`, mimeType: "application/pdf", contentBase64: pdfBase64 })),
        { filename: attachmentNames[attachmentNames.length - 1], mimeType: "application/pdf", contentBase64: checkedTotal },
      ];
      sent = await sendGmail({ to, cc: GMAIL_SENDER, subject: m.subject, body: m.body, attachments });
    } catch (e) {
      console.error("staffSendQuoteGroupMail error:", e);
      for (const { q, saved } of saves) await quoteRefOf(q).update({ pdfPath: saved.path, pdfUrl: saved.url, mailError: e.message });
      throw new HttpsError("internal", `送信処理に失敗しました: ${e.message}`);
    }
    const now = admin.firestore.FieldValue.serverTimestamp();
    for (const { q, saved } of saves) {
      await quoteRefOf(q).update({ pdfPath: saved.path, pdfUrl: saved.url, mailedAt: now, mailedTo: to, mailError: null });
      await addActivityMarked("quote_staff_group", q.caseId, {
        caseId: q.caseId, type: "gmail_sent", occurredAt: now, userId: request.auth.uid, userName: sent.sender,
        subject: `メール送信: ${m.subject}`,
        body: `宛先: ${to}（見積書PDF・合計見積書PDF添付・スタッフ送付・まとめて${saves.length}事業所分${parts > 1 ? `・${part}/${parts}通目` : ""}）`,
        attachmentUrls: [saved.url],
      });
      await db.collection("cases").doc(q.caseId).update({ updatedAt: now });
    }
    return { ok: true, id: sent.id, to, subject: m.subject, count: saves.length, part, parts };
  }
);

// ===== スタッフが作る見積もりの共通部分（staffCreateQuote・staffCreateQuoteGroup・2026-12-13 U9b で切り出し）=====
// 1件ぶんの「入力の検証→金額→明細」と「版・案件・対応記録の中身」をここ1か所で作る。
// 1件ずつ作る道とまとめて作る道で、金額・項目がずれないようにするため。どちらも書く処理（batch / transaction）は呼び出し側が持つ。
// input … { plan, btQty, usbQty, btExtra, usbExtra, usbConnector, ownReader, ownReaderIncl, ownReaderBasis, noAccompany }
function buildStaffQuoteInput(input, { isAdmin }) {
  const { plan, btQty, usbQty, btExtra, usbExtra, usbConnector, ownReader, ownReaderIncl, ownReaderBasis, noAccompany } = input || {};
  const planKey = ["houmon", "kyojyu", "other"].includes(plan) ? plan : null;
  if (!planKey) throw new HttpsError("invalid-argument", "プランの指定が不正です");
  // 金額はサーバーで出す（料金の正本 estimate-pricing.js の calcFromInput。0台＋事業所が購入した金額の見積もりもここ・2026-11-28）
  const ci = Pricing.calcFromInput(planKey, { btQty, usbQty, btExtra, usbExtra, ownReader, ownReaderIncl, noAccompany: noAccompany === true });
  if (!ci.ok) throw new HttpsError("invalid-argument", ci.error);
  const calc = ci.calc;
  // 0台で伴走支援費が ¥15,000 を下回るときは管理者だけ・購入額の根拠が必須（2026-11-28 次田さん決定）
  const pol = Pricing.checkOwnReaderPolicy({ calc, isAdmin: !!isAdmin, basis: ownReaderBasis });
  if (!pol.ok) throw new HttpsError(pol.belowFloor && !isAdmin ? "permission-denied" : "invalid-argument", pol.error);
  const basis = ci.ownReader ? pol.basis : "";
  const connector = ["A", "C"].includes(usbConnector) && !ci.ownReader ? usbConnector : null;
  // 事業所が購入（0台）のときは台数を0に固定して渡す（入力の台数は使わない・2026-11-28 レビュー中3）
  const items = ci.ownReader ? [] : Pricing.buildItems({ btQty, usbQty, btExtra, usbExtra, usbConnector: connector });
  const amounts = quoteAmountsOf(calc);
  const cardReaders = [];
  const bt = Number(btQty) || 0, usb = Number(usbQty) || 0, btx = Number(btExtra) || 0, usbx = Number(usbExtra) || 0;
  if (bt > 0 || btx > 0) cardReaders.push({ type: "BT", subsidyQty: bt, extraQty: btx });
  if (usb > 0 || usbx > 0) cardReaders.push({ type: "USB", subsidyQty: usb, extraQty: usbx, connector });
  return { planKey, ci, calc, pol, basis, connector, items, amounts, cardReaders };
}
// 案件の見積もり全版を version 降順に（docs は QuerySnapshot.docs）
const sortQuoteSiblings = (docs) => docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.version || 0) - (a.version || 0));
// 案件の事業所（案件に無い法人名・事業所名を補うため）。read は ref → Promise<DocumentSnapshot>（トランザクションの中なら tx.get）
async function readOfficeOf(kase, read) {
  if (!kase.officeId) return null;
  const od = await read(db.collection("offices").doc(kase.officeId));
  return od.exists ? od.data() : null;
}
// 版・案件の更新・対応記録の中身を作る（書かない）。siblings は version 降順・estNo は呼び出し側が決める（引き継ぎか新規採番）
// group … carryGroupFields の結果か、まとめて作るときの { groupId, groupIndex, groupSize }（無ければ null）。extraActivity … 対応記録の末尾に足す文
function composeStaffQuote({ kase, office, siblings, built, note, email, uid, estNo, now, group = null, extraActivity = "" }) {
  const { planKey, ci, calc, pol, basis, connector, items, amounts, cardReaders } = built;
  const latest = siblings[0] || null;
  const corpName = kase.corpName || (office && office.corpName) || "";
  const officeName = kase.officeName || (office && office.officeName) || "";
  const contactEmail = normalizeEmail(kase.contactEmail);
  const contactName = kase.contactName || "";
  const version = (latest?.version || 0) + 1;
  const quoteRef = db.collection("quotes").doc();
  const quoteData = {
    caseId: kase.id, officeId: kase.officeId || null, caseNumber: kase.caseNumber || null,
    estNo, version, plan: planKey, planLabel: calc.plan.label, items, amounts,
    status: "issued", supersedes: latest ? latest.id : null,
    validUntil: daysFromNow(30), createdVia: "staff", createdBy: email, createdAt: now,
    contactEmail, contactName, officeName, corpName,
    accessToken: newToken(), pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null,
    note: String(note || "").slice(0, 1000),
    ...(basis ? { ownReaderBasis: basis } : {}),
    ...(group ? group : {}),
  };
  const caseUpdate = {
    latestQuoteId: quoteRef.id, quoteIssuedAt: now, updatedAt: now,
    subsidyPlan: calc.plan.label, cardReaders, subsidyCategory: planKey,
    expectedSubsidyAmount: calc.grantAmt, totalAmount: calc.totalIncl,
    specialDiscount: calc.discount, selfPay: calc.selfPay,
    ownReaderBasis: basis ? basis : admin.firestore.FieldValue.delete(), // 購入額の根拠（0台のときだけ・2026-11-28）
    ...(group && group.groupId && group.groupId !== kase.quoteGroupId ? { quoteGroupId: group.groupId } : {}),
  };
  if (kase.status === STATUS.NEW) {
    caseUpdate.status = STATUS.CONFIRMING;
    Object.assign(caseUpdate, Flow.statusChangePatch(STATUS.CONFIRMING, now)); // 進み具合の帯（§C13）
  }
  const activity = {
    caseId: kase.id, type: "memo", occurredAt: now, userId: uid, userName: email,
    subject: `見積もりを作成（${estNo}・v${version}・スタッフ）`,
    body: `プラン: ${calc.plan.label}\n構成: ${ci.ownReader ? `カードリーダーは事業所が自分で購入（${yen(calc.ownReaderIncl)}・税込）・伴走支援費のみ ${yen(calc.accFeeIncl)}` : cardReaders.map((cr) => `${cr.type}×${cr.subsidyQty + cr.extraQty}台`).join(", ") + (ci.noAccompany ? "（伴走支援費なし・カードリーダーのみ）" : "")}${connector ? `（USB ${connector === "C" ? "Type-C" : "Type-A"}）` : ""}\n合計（税込）: ${yen(calc.totalIncl)}／自己負担: ${yen(calc.selfPay)}`
      + (basis ? `\n購入額の根拠: ${basis}` : "")
      + (pol.belowFloor ? `\n⚠ 伴走支援費 ${yen(calc.accFeeIncl)} は ${yen(Pricing.OWN_READER_FLOOR)} を下回ります（管理者が作成）` : "")
      + (note ? `\nメモ: ${String(note).trim()}` : "")
      + extraActivity,
    attachmentUrls: [],
  };
  return { quoteRef, quoteData, caseUpdate, activity, version, corpName, officeName, contactEmail, contactName,
    supersedeIds: siblings.filter((x) => x.status === "issued").map((x) => x.id) };
}

// ===== スタッフが電話等で受けた相談から、最初の見積もりを作る（2026-09-14）=====
// admin/js/quote-admin.js の「見積もりを作る」から呼ぶ。reviseQuote と同じ版管理（estNo引き継ぎ・supersede）を使うが、
// 変更理由の入力は求めない（最初の1件を作るだけのため）。PDFはこの時点では作らず、金額と内容だけをメールで知らせる。
exports.staffCreateQuote = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { caseId, note, sendMail } = request.data || {};
    if (!caseId) throw new HttpsError("invalid-argument", "caseId は必須です");

    const caseSnap = await db.collection("cases").doc(String(caseId)).get();
    if (!caseSnap.exists) throw new HttpsError("not-found", "案件が見つかりません");
    const kase = { id: caseSnap.id, ...caseSnap.data() };

    // プラン・金額・明細はサーバーで出す（共通・buildStaffQuoteInput。まとめて作る staffCreateQuoteGroup と同じ計算）
    const built = buildStaffQuoteInput(request.data || {}, { isAdmin: !!(me.user && me.user.role === "admin") });
    const { ci, calc, cardReaders } = built;

    // 案件の既存 quotes を version 降順で見る。あれば estNo・番号を引き継いで版を上げ、生きている前版は supersede
    const sibSnap = await db.collection("quotes").where("caseId", "==", kase.id).get();
    const siblings = sortQuoteSiblings(sibSnap.docs);
    const latest = siblings[0] || null;
    // 申し込み済み（accepted）の版がある案件は、出荷下書きとの同期が要るので「内容を変更する」（reviseQuote）側で扱う
    if (siblings.some((s) => s.status === "accepted")) {
      throw new HttpsError("failed-precondition", "この案件は申し込み済みの見積もりがあります。見積もりカードの「内容を変更する」から改版してください。");
    }

    const office = await readOfficeOf(kase, (ref) => ref.get());
    const estNo = latest?.estNo || await getNextQuoteNumber();
    // まとめ見積もりの一員なら、新しい版もそのまとめに残す（承諾書の判定は見積もりの groupId を見る・2026-12-13 U9b）
    // 注: ここは案件・見積もりをトランザクション外で読むので、同時に staffJoinQuoteGroup が走ると、入れた直後の印を取りこぼしうる。
    // 職員の同時操作でしか起きず、起きても「印が欠けている」状態（入れ直せる）になるだけなので、このままにしている（2026-12-13 レビュー7）。
    const group = (await loadQuoteGroupJoin()).carryGroupFields(kase.quoteGroupId, latest);
    const now = admin.firestore.FieldValue.serverTimestamp();
    const sq = composeStaffQuote({ kase, office, siblings, built, note, email, uid: request.auth.uid, estNo, now, group });
    const { quoteRef, version, corpName, officeName, contactEmail, contactName } = sq;

    const batch = db.batch();
    for (const id of sq.supersedeIds) batch.update(db.collection("quotes").doc(id), { status: "superseded", supersededAt: now });
    batch.set(quoteRef, sq.quoteData);
    batch.update(db.collection("cases").doc(kase.id), sq.caseUpdate);
    batch.set(db.collection("activities").doc(), sq.activity);
    await batch.commit();

    // メールでの案内（PDFはまだ無いので、内容と有効期限をテキストで知らせる。追ってPDFを送る旨を添える）
    let mailed = false;
    if (sendMail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      const crSummary = ci.ownReader
        ? `カードリーダーは事業所さまでご購入済み（${yen(calc.ownReaderIncl)}・税込）。${SUPPORT_FEE_LABEL}のみ`
        : cardReaders.map((cr) => `${cr.type}×${cr.subsidyQty + cr.extraQty}台`).join(", ") + (ci.noAccompany ? `（${SUPPORT_FEE_LABEL}なし・カードリーダーのみ）` : "");
      const until = daysFromNow(30).toDate().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
      try {
        // スイッチがオンなら、承諾書に同意して発注できるアドレスも載せる（2026-12-04。オフは今の文面のまま）
        const link = await quoteOrderLinkForMailById(quoteRef.id);
        await sendGmail({
          to: contactEmail, cc: GMAIL_SENDER,
          subject: `【NPO法人タダカヨ】お見積り内容のご案内（${estNo}）`,
          body:
            `${[corpName, officeName].filter(Boolean).join("　")} 御中\n${contactName ? contactName + " 様" : "ご担当者様"}\n\n` +
            `NPO法人タダカヨです。お見積り内容をご案内します。\n\n` +
            `見積番号: ${estNo}（第${version}版）\n` +
            `プラン: ${calc.plan.label}\n` +
            `構成: ${crSummary}\n` +
            `合計（税込）: ${yen(calc.totalIncl)}　／　助成金充当: ${yen(calc.grantAmt)}　／　自己負担: ${yen(calc.selfPay)}\n` +
            `有効期限: ${until}\n\n` +
            `PDFの見積書は追ってお送りします。\n` +
            (link.url
              ? `\n${OrderLink.quoteMailOrderBlock({ url: link.url, until: link.until })}紙の承諾書でのご発注や、ご相談は、このメールへの返信で承ります。\n\n`
              : `このメールへの返信でご相談・お申し込みを承ります。\n\n`) +
            `NPO法人タダカヨ 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`,
        });
        mailed = true;
        // sendQuotePdf/saveQuotePdf の mailedAt（PDF送付済み判定）とは別物にする
        await quoteRef.update({ noticeMailedAt: admin.firestore.FieldValue.serverTimestamp(), noticeMailedTo: contactEmail });
        await addActivityMarked("quote_staff_notice", kase.id, {
          caseId: kase.id, type: "gmail_sent", occurredAt: admin.firestore.FieldValue.serverTimestamp(),
          userId: request.auth.uid, userName: email,
          subject: `メール送信: お見積り内容のご案内（${estNo} v${version}）`, body: `宛先: ${contactEmail}`, attachmentUrls: [],
        });
      } catch (e) { console.error("staffCreateQuote mail error:", e); }
    }

    return { ok: true, quoteId: quoteRef.id, estNo, version, totalIncl: calc.totalIncl, mailed };
  }
);

// ===== 1件ずつ作った見積もりを「まとめ見積もり」に入れる／外す（2026-12-13 画面の改良 第4弾 U9a）=====
// 入れる（staffJoinQuoteGroup）: 版は作り直さず・金額も変えず・メールも送らない。
//   各案件の「最新の見積もり」に groupId・groupIndex・groupSize を、案件に quoteGroupId を、どの事業所にもそろえて書く
//   （まとめの所属は 合計見積書・重複候補＝案件の quoteGroupId／承諾書・申込の全員一括＝見積もりの groupId が見るため）。
//   判定は quote-group-join-rules.mjs（正本 admin/js/quote-group-join-rules.js）。画面の判定は信用せず、ここで読み直して確かめる。
// 外す（staffLeaveQuoteGroup）: 間違えて入れたときの取り消し。1事業所だけ残ったらまとめそのものをなくす。

// 案件1件ぶんの材料（案件＋その案件の見積もり全版）をトランザクションの中で読む。案件が無ければ null
// bundle … { kase（id つきの案件）, siblings（見積もり全版・version 降順）, entry（判定の材料）}。まとめて作る（U9b）は kase・siblings も使う
async function loadGroupCaseBundle(tx, caseId) {
  const cs = await tx.get(db.collection("cases").doc(String(caseId)));
  if (!cs.exists) return null;
  const k = cs.data();
  const qs = await tx.get(db.collection("quotes").where("caseId", "==", cs.id));
  const siblings = sortQuoteSiblings(qs.docs);
  return {
    kase: { id: cs.id, ...k }, siblings,
    entry: {
      caseId: cs.id, corpName: k.corpName || "", officeName: k.officeName || "", caseNumber: k.caseNumber || null,
      quoteGroupId: k.quoteGroupId || "", latestQuoteId: k.latestQuoteId || "", archived: !!k.archived,
      quotes: siblings,
    },
  };
}
async function loadGroupJoinEntry(tx, caseId) {
  const b = await loadGroupCaseBundle(tx, caseId);
  return b ? b.entry : null;
}
// いまそのまとめに入っている事業所（案件の quoteGroupId か、最新の見積もりの groupId がそのIDのもの）。excludeCaseId は除く
async function loadGroupMembers(tx, R, groupId, excludeCaseId) {
  const ids = new Set();
  const [cs, qs] = await Promise.all([
    tx.get(db.collection("cases").where("quoteGroupId", "==", groupId)),
    tx.get(db.collection("quotes").where("groupId", "==", groupId)),
  ]);
  cs.docs.forEach((d) => ids.add(d.id));
  qs.docs.forEach((d) => { if (d.data().caseId) ids.add(d.data().caseId); });
  ids.delete(excludeCaseId);
  const out = [];
  for (const id of ids) {
    const e = await loadGroupJoinEntry(tx, id);
    if (e && R.groupOf(e).id === groupId) out.push(e);
  }
  return out;
}
const memberPlanRow = (R, e) => { const l = R.pickLatest(e); return l ? { caseId: e.caseId, quoteId: l.id, groupIndex: l.groupIndex } : null; };

exports.staffJoinQuoteGroup = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール＋練習生の拒否を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { baseCaseId, caseIds } = request.data || {};
    if (!baseCaseId || typeof baseCaseId !== "string") throw new HttpsError("invalid-argument", "baseCaseId は必須です");
    if (!Array.isArray(caseIds) || !caseIds.length || caseIds.some((x) => !x || typeof x !== "string")) {
      throw new HttpsError("invalid-argument", "まとめに入れる案件を選んでください");
    }
    const R = await loadQuoteGroupJoin();
    const ids = [...new Set(caseIds)].filter((x) => x !== baseCaseId);
    if (!ids.length) throw new HttpsError("invalid-argument", "まとめに入れる案件を選んでください");
    if (ids.length >= R.MAX_GROUP_SIZE) throw new HttpsError("invalid-argument", R.TOO_MANY);

    let out = null;
    await db.runTransaction(async (tx) => {
      // --- 読む（書く前にすべて） ---
      const base = await loadGroupJoinEntry(tx, baseCaseId);
      if (!base) throw new HttpsError("not-found", "案件が見つかりません");
      const cands = [];
      for (const id of ids) { const e = await loadGroupJoinEntry(tx, id); cands.push(e || { caseId: id, quotes: [] }); }
      const baseG = R.groupOf(base);
      const mates = baseG.id ? await loadGroupMembers(tx, R, baseG.id, baseCaseId) : [];
      const chk = R.checkJoinCandidates({ base, candidates: cands, members: mates, nowMs: Date.now() });
      if (!chk.ok) {
        const why = chk.joinIds.length ? "" : chk.results.filter((r) => !r.ok && !r.already).map((r) => {
          const e = cands.find((c) => c.caseId === r.caseId);
          return `${(e && e.officeName) || r.caseId}: ${r.reason}`;
        }).join("／");
        throw new HttpsError("failed-precondition", chk.message + (why ? `（${why}）` : ""));
      }

      // --- 計画 ---
      const groupId = baseG.id || newToken();
      const byId = new Map([[base.caseId, base], ...mates.map((m) => [m.caseId, m]), ...cands.map((c) => [c.caseId, c])]);
      // 印が欠けている事業所（案件だけ quoteGroupId がある）は、選ばれたときだけ入れ直す（選ばれなければ触らない）
      const existingRows = [base, ...mates.filter((m) => R.isStamped(m, groupId))].map((e) => memberPlanRow(R, e)).filter(Boolean);
      const joinerRows = chk.joinIds.map((id) => memberPlanRow(R, byId.get(id)));
      const plan = R.planGroupAssignment(existingRows, joinerRows);
      const newlyJoined = [...(baseG.id ? [] : [base.caseId]), ...chk.joinIds];
      const names = plan.map((p) => ({ caseId: p.caseId, name: (byId.get(p.caseId).officeName || `案件${byId.get(p.caseId).caseNumber || ""}`) }));

      // --- 書く（見積もりの版・金額・メールには触れない） ---
      const now = admin.firestore.FieldValue.serverTimestamp();
      for (const p of plan) {
        tx.update(db.collection("quotes").doc(p.quoteId), { groupId, groupIndex: p.groupIndex, groupSize: p.groupSize });
        const e = byId.get(p.caseId);
        const isNew = newlyJoined.includes(p.caseId);
        if (isNew) tx.update(db.collection("cases").doc(p.caseId), { quoteGroupId: groupId, updatedAt: now });
        else if (e.quoteGroupId !== groupId) tx.update(db.collection("cases").doc(p.caseId), { quoteGroupId: groupId }); // 案件側だけ欠けていた分を補う（更新日時は動かさない）
      }
      for (const cid of newlyJoined) {
        const others = names.filter((n) => n.caseId !== cid).map((n) => n.name);
        tx.set(db.collection("activities").doc(), {
          caseId: cid, type: "memo", occurredAt: now, userId: request.auth.uid, userName: email,
          subject: "まとめ見積もりに入れました",
          body: `同じ法人の ${plan.length} 事業所を1つのまとめ見積もりにしました（ほかの事業所: ${others.join("、")}）。\n見積もりの版・金額は変わりません。メールは送っていません。`,
          attachmentUrls: [],
        });
      }
      out = {
        ok: true, groupId, size: plan.length, joined: newlyJoined,
        skipped: chk.results.filter((r) => !r.ok).map((r) => ({ caseId: r.caseId, reason: r.reason })),
      };
    });
    return out;
  }
);

exports.staffLeaveQuoteGroup = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" });
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { caseId } = request.data || {};
    if (!caseId || typeof caseId !== "string") throw new HttpsError("invalid-argument", "caseId は必須です");
    const R = await loadQuoteGroupJoin();
    let out = null;
    await db.runTransaction(async (tx) => {
      const self = await loadGroupJoinEntry(tx, caseId);
      if (!self) throw new HttpsError("not-found", "案件が見つかりません");
      const g = R.groupOf(self);
      if (!g.id) throw new HttpsError("failed-precondition", "この案件はまとめに入っていません");
      const mates = await loadGroupMembers(tx, R, g.id, caseId);
      // 自分が申し込み済み、またはまとめのどこかに申し込み済みの事業所がある間は外せない（承諾書にまとめのIDが残っているため）
      const st = R.canLeaveState(self, mates);
      if (!st.ok) throw new HttpsError("failed-precondition", st.reason);
      // 印が欠けている事業所（案件だけ quoteGroupId がある）は、まとめの人数に数えない
      const stamped = mates.filter((m) => R.isStamped(m, g.id));
      const rows = [self, ...stamped].map((e) => memberPlanRow(R, e)).filter(Boolean);
      const plan = R.planLeave(rows, caseId);
      if (!plan.ok) throw new HttpsError("failed-precondition", plan.message);
      const del = admin.firestore.FieldValue.delete();
      const now = admin.firestore.FieldValue.serverTimestamp();
      const byId = new Map([[self.caseId, self], ...mates.map((m) => [m.caseId, m])]);
      const clearAll = (e) => { // その案件の見積もりのうち、このまとめのIDを持つ版（旧版も）から、まとめの印を外す（合計見積書に残らないように）
        for (const q of e.quotes) if (q.groupId === g.id) tx.update(db.collection("quotes").doc(q.id), { groupId: del, groupIndex: del, groupSize: del });
      };
      clearAll(self);
      tx.update(db.collection("cases").doc(caseId), { quoteGroupId: del, updatedAt: now });
      const nameOf = (e) => e.officeName || `案件${e.caseNumber || ""}`;
      tx.set(db.collection("activities").doc(), {
        caseId, type: "memo", occurredAt: now, userId: request.auth.uid, userName: email,
        subject: "まとめ見積もりから外しました",
        body: `この事業所をまとめ見積もりから外しました。見積もりの版・金額は変わりません。メールは送っていません。${plan.dissolve ? "\n残りが1事業所になったため、まとめ見積もりはなくなりました。" : ""}`,
        attachmentUrls: [],
      });
      if (plan.dissolve) {
        for (const r of plan.remaining) {
          const e = byId.get(r.caseId);
          clearAll(e);
          tx.update(db.collection("cases").doc(r.caseId), { quoteGroupId: del });
          tx.set(db.collection("activities").doc(), {
            caseId: r.caseId, type: "memo", occurredAt: now, userId: request.auth.uid, userName: email,
            subject: "まとめ見積もりをなくしました",
            body: `「${nameOf(self)}」が外れて1事業所だけになったため、まとめ見積もりをなくしました。見積もりの版・金額は変わりません。`,
            attachmentUrls: [],
          });
        }
        // 印が欠けていた事業所も、案件の quoteGroupId を消す（なくなったまとめを指したままにしない）
        for (const m of mates) if (!stamped.includes(m) && m.quoteGroupId === g.id) tx.update(db.collection("cases").doc(m.caseId), { quoteGroupId: del });
      } else {
        for (const r of plan.remaining) tx.update(db.collection("quotes").doc(r.quoteId), { groupIndex: r.groupIndex, groupSize: r.groupSize });
      }
      out = { ok: true, dissolved: plan.dissolve, remaining: plan.remaining.map((r) => r.caseId) };
    });
    return out;
  }
);

// ===== 同じ法人の事業所の見積もりを、まとめて1つのまとめ見積もりとして作る（2026-12-13 画面の改良 第4弾 U9b）=====
// data: { baseCaseId, entries: [{ caseId, plan, btQty, usbQty, btExtra, usbExtra, usbConnector, note }] }（entries に baseCaseId を含める・2〜20件）
// 1件ぶんの金額・明細・版・案件・対応記録は staffCreateQuote と同じ部品（buildStaffQuoteInput・composeStaffQuote）で作る。メールは送らない（sendMail は見ない）。
// 「全部できるか、1件も作らないか」: 入力の形・案件の状態・金額の計算をすべて確かめてから、1つのトランザクションで全部書く。
//   途中で1件でも失敗したら何も書かれない（版も・案件の更新も・見積番号の連番も進まない）。
//   見積番号: 版が無い案件の番号は、同じトランザクションの中で年ごとの連番（_counters/quotes_YYYY）を読み、必要な数だけまとめて進める。
//   トランザクションが失敗・やり直しになれば連番も戻るので、失敗しても欠番は出ない（1件ずつ作る getNextQuoteNumber は別トランザクションで採番するため、失敗すると欠番になりうる）。
// 0台（事業所が購入）・伴走支援費なしの見積もりは、この道では作らない（1件ずつ作る画面から）。
// すでにまとめに入っている案件が基準なら、そのまとめに足す（まとめのIDは同じ・並びは今の順のあとへ。今回作らない既存の事業所は、版はそのままで groupSize だけ更新）。
exports.staffCreateQuoteGroup = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール＋練習生の拒否を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { baseCaseId, entries } = request.data || {};
    if (!baseCaseId || typeof baseCaseId !== "string") throw new HttpsError("invalid-argument", "baseCaseId は必須です");
    if (!Array.isArray(entries) || entries.length < 2) throw new HttpsError("invalid-argument", "まとめて作る事業所を2つ以上選んでください");
    const R = await loadQuoteGroupJoin();
    if (entries.length > R.MAX_GROUP_SIZE) throw new HttpsError("invalid-argument", R.TOO_MANY);
    if (entries.some((e) => !e || typeof e !== "object" || !e.caseId || typeof e.caseId !== "string")) throw new HttpsError("invalid-argument", "entries の caseId が不正です");
    const ids = entries.map((e) => e.caseId);
    if (new Set(ids).size !== ids.length) throw new HttpsError("invalid-argument", "同じ事業所が2回入っています");
    if (!ids.includes(baseCaseId)) throw new HttpsError("invalid-argument", "いま開いている案件も、まとめて作る事業所に含めてください");
    if (entries.some((e) => e.ownReader || e.noAccompany)) throw new HttpsError("invalid-argument", "まとめて作る画面では、事業所が購入（0台）・伴走支援費なしの見積もりは作れません。1件ずつ「見積もりを作る」から作ってください");
    const isAdmin = !!(me.user && me.user.role === "admin");

    let out = null;
    await db.runTransaction(async (tx) => {
      // --- 読む（書く前にすべて）---
      const bundles = new Map();
      for (const id of new Set([baseCaseId, ...ids])) {
        const b = await loadGroupCaseBundle(tx, id);
        if (!b) throw new HttpsError("not-found", id === baseCaseId ? "案件が見つかりません" : `案件が見つかりません（${id}）`);
        bundles.set(id, b);
      }
      const base = bundles.get(baseCaseId).entry;
      const baseG = R.groupOf(base);
      const mates = baseG.id ? await loadGroupMembers(tx, R, baseG.id, baseCaseId) : [];
      const offices = new Map();
      for (const [id, b] of bundles) offices.set(id, await readOfficeOf(b.kase, (ref) => tx.get(ref)));
      const year = quoteYearJst();
      const counterRef = db.collection("_counters").doc(`quotes_${year}`);
      const counterSnap = await tx.get(counterRef);
      const labelOf = (id) => { const e = bundles.has(id) ? bundles.get(id).entry : (mates.find((m) => m.caseId === id) || { caseNumber: id }); return e.officeName || `案件${e.caseNumber || id}`; };

      // --- 確かめる（1件でもだめなら、ここで止まる＝何も書かない）---
      const chk = R.checkCreateCandidates({ base, candidates: ids.map((id) => bundles.get(id).entry), members: mates });
      if (!chk.baseOk) throw new HttpsError("failed-precondition", `この案件ではまとめて作れません（${chk.baseReason}）`);
      const bad = chk.results.filter((r) => !r.ok);
      if (bad.length) throw new HttpsError("failed-precondition", `まとめて作れない事業所があります（${bad.map((r) => `${labelOf(r.caseId)}: ${r.reason}`).join("／")}）`);
      const size = R.groupSizeAfterCreate({ base, members: mates, entryIds: ids });
      if (size > R.MAX_GROUP_SIZE) throw new HttpsError("failed-precondition", R.TOO_MANY);
      const built = new Map();
      for (const e of entries) {
        try { built.set(e.caseId, buildStaffQuoteInput(e, { isAdmin })); }
        catch (err) { throw err instanceof HttpsError ? new HttpsError(err.code, `${labelOf(e.caseId)}: ${err.message}`) : err; }
      }

      // --- 計画（まとめのID・並び・見積番号）---
      const groupId = baseG.id || newToken();
      const rowOf = (e) => { const l = R.pickLatest(e); return l ? { caseId: e.caseId, quoteId: l.id, groupIndex: l.groupIndex } : null; };
      // 印が欠けている事業所は「いまの並び」に入れず、今回選ばれたときだけ新しい版でまとめに入れ直す
      const existing = baseG.id ? [base, ...mates].filter((e) => R.isStamped(e, baseG.id)).map(rowOf).filter(Boolean) : [];
      const plan = R.planCreateAssignment(existing, ids);
      const planOf = new Map(plan.map((p) => [p.caseId, p]));
      let counter = counterSnap.exists ? Number(counterSnap.data().value) || 0 : 0;
      const estNos = new Map();
      for (const e of entries) {
        const latest = bundles.get(e.caseId).siblings[0] || null;
        estNos.set(e.caseId, latest?.estNo || formatQuoteNumber(year, ++counter));
      }

      // --- 書く（ここから先は読まない）---
      const now = admin.firestore.FieldValue.serverTimestamp();
      const quotes = [];
      for (const e of entries) {
        const b = bundles.get(e.caseId);
        const p = planOf.get(e.caseId);
        const others = plan.filter((x) => x.caseId !== e.caseId).map((x) => labelOf(x.caseId));
        const sq = composeStaffQuote({
          kase: b.kase, office: offices.get(e.caseId), siblings: b.siblings, built: built.get(e.caseId), note: e.note, email,
          uid: request.auth.uid, estNo: estNos.get(e.caseId), now,
          group: { groupId, groupIndex: p.groupIndex, groupSize: p.groupSize },
          extraActivity: `\nまとめ見積もり（同じ法人の ${plan.length} 事業所）の1件として作成しました（ほかの事業所: ${others.join("、")}）。メールは送っていません。`,
        });
        for (const id of sq.supersedeIds) tx.update(db.collection("quotes").doc(id), { status: "superseded", supersededAt: now });
        tx.set(sq.quoteRef, sq.quoteData);
        tx.update(db.collection("cases").doc(e.caseId), sq.caseUpdate);
        tx.set(db.collection("activities").doc(), sq.activity);
        quotes.push({ caseId: e.caseId, quoteId: sq.quoteRef.id, estNo: estNos.get(e.caseId), version: sq.version, totalIncl: built.get(e.caseId).calc.totalIncl });
      }
      // 今回は作らない、いまのまとめの事業所: 版・金額はそのまま、groupIndex・groupSize だけ合わせる
      for (const m of [base, ...mates]) {
        if (ids.includes(m.caseId)) continue;
        const l = R.pickLatest(m), p = planOf.get(m.caseId);
        if (!l || !p) continue;
        if (l.groupId !== groupId || l.status === "accepted") continue; // 印が欠けている事業所・申し込み済みの版には書かない
        tx.update(db.collection("quotes").doc(l.id), { groupId, groupIndex: p.groupIndex, groupSize: p.groupSize });
        if (m.quoteGroupId !== groupId) tx.update(db.collection("cases").doc(m.caseId), { quoteGroupId: groupId });
      }
      const newNumbers = counter - (counterSnap.exists ? Number(counterSnap.data().value) || 0 : 0);
      if (newNumbers > 0) tx.set(counterRef, { value: counter });
      out = { ok: true, groupId, size: plan.length, quotes };
    });
    return out;
  }
);

// ===== CRMから見積書PDFを保存・送付（スタッフ操作・quote-print.html から）=====
// admin用の callable 版。onRequest の sendQuotePdf（事業所側・quoteToken確認）とは別物で、
// こちらは @tadakayo.jp のスタッフ認証で操作する。ヘルパー名の衝突を避けるため storeQuotePdfFile を使う。
exports.saveQuotePdf = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    const { quoteId, pdfBase64, mail } = request.data || {};
    if (!quoteId || !pdfBase64) throw new HttpsError("invalid-argument", "quoteId・pdfBase64 は必須です");
    if (typeof pdfBase64 !== "string" || pdfBase64.length > 13_400_000) throw new HttpsError("invalid-argument", "PDFが大きすぎます（10MB以下）");

    const ref = db.collection("quotes").doc(String(quoteId));
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "見積もりが見つかりません");
    const q = { id: snap.id, ...snap.data() };

    const filename = `${q.estNo}-v${q.version}.pdf`;
    const saved = await storeQuotePdfFile(q.caseId, filename, pdfBase64);
    const wantsMail = mail !== false;

    // 期限切れの見積もりはメールを送らない（PDFの保存だけはする。「PDFを保存のみ」は今までどおり期限切れでもできる。2026-12-17）
    if (wantsMail) {
      const QE = await loadQuoteExpiry();
      const blockCode = QE.sendBlockOf(q);
      if (blockCode) { // "superseded"（古い版・先に見る）か "expired"
        await ref.update({ pdfPath: saved.path, pdfUrl: saved.url });
        return { ok: true, status: blockCode, code: blockCode, message: QE.sendBlockMessage(q), pdfUrl: saved.url, mailed: false };
      }
    }

    if (wantsMail && q.mailedAt) {
      await ref.update({ pdfPath: saved.path, pdfUrl: saved.url });
      return { ok: true, status: "already", pdfUrl: saved.url, mailed: false };
    }

    let mailed = false;
    const now = admin.firestore.FieldValue.serverTimestamp();
    if (wantsMail) {
      const to = normalizeEmail(q.contactEmail);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        try {
          const plan = await quoteMailPlan(q, { flow: "pdf" }); // 件名・本文・添付名は、画面の確認（dryRun flow:"pdf"）と同じ作り方（2026-12-13 U8）
          const m = { subject: plan.subject, body: plan.body };
          const sent = await sendGmail({ to, cc: plan.cc, subject: m.subject, body: m.body,
            attachments: [{ filename: plan.attachmentName, mimeType: "application/pdf", contentBase64: pdfBase64 }] });
          mailed = true;
          await ref.update({ pdfPath: saved.path, pdfUrl: saved.url, mailedAt: now, mailedTo: to, mailError: null });
          await addActivityMarked("quote_staff_pdf", q.caseId, {
            caseId: q.caseId, type: "gmail_sent", occurredAt: now, userId: request.auth.uid, userName: sent.sender,
            subject: `メール送信: ${m.subject}`, body: `宛先: ${to}（見積書PDF添付・スタッフ送付）`, attachmentUrls: [saved.url],
          });
        } catch (e) {
          console.error("saveQuotePdf mail error:", e);
          await ref.update({ pdfPath: saved.path, pdfUrl: saved.url, mailError: e.message });
        }
      } else {
        await ref.update({ pdfPath: saved.path, pdfUrl: saved.url });
      }
    } else {
      await ref.update({ pdfPath: saved.path, pdfUrl: saved.url });
    }
    return { ok: true, status: "ok", pdfUrl: saved.url, mailed };
  }
);

// ===== 見積書メールのリンクから開いた見積もりを返す（承諾書に同意して発注する・2026-12-04）=====
// 見積もりページ（mitsumori.html#order=<見積もりID>.<鍵>[-…]）が、入力欄を出さずに「見積もりの内容＋承諾書の条文」だけを出すために呼ぶ。
// 本人確認は見積もりの accessToken（acceptQuote と同じ）。書き込みはしない。発注そのものは既存の acceptQuote（承諾書の道）へ送る。
// 入力: { quotes: [{ quoteId, quoteToken }] }（1〜20件。まとめ見積もりは全事業所ぶん）
// 応答（いずれも HTTP 200 以外は 400/404）:
//   { status:"ok", orderByConsent:true, consentDocument, entries:[承諾書に焼き込む形 + validUntil] }  … 同意できる
//   { status:"already", consentUrl? }   … 全部お申し込み済み（承諾書の記録があればそのアドレス）
//   { status:"ng", code, entries? }     … 同意できない（order_by_consent_off・not_issued・old_version・expired・already_accepted〔一部〕ほか）
//   見つからない・鍵が違う → 404 { status:"error", code:"not_found" }（どちらかは区別しない）
// スイッチがオフのときは、見積もりの中身も条文も返さない（code order_by_consent_off だけ）。
exports.getQuoteForOrder = onRequest(
  { region: "asia-northeast1", cors: true, timeoutSeconds: 30, serviceAccount: SA_WEBHOOK },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).send("Method Not Allowed"); return; }
    if (await appCheckGate(req, res, "getQuoteForOrder")) return;
    try {
      const body = req.body || {};
      const list = Array.isArray(body.quotes) ? body.quotes : [];
      // 形の確認はアドレスの読み取りと同じ規則（OrderLink.quoteOrderParam が "" なら不正）
      if (!OrderLink.quoteOrderParam(list.map((it) => ({ quoteId: it && it.quoteId, quoteToken: it && it.quoteToken })))) {
        res.status(400).json({ status: "error", code: "invalid_quotes", message: "アドレスが正しくありません" });
        return;
      }
      if (!(await readOrderByConsentFresh())) { res.status(200).json({ status: "ng", code: "order_by_consent_off" }); return; }
      const entries = [];
      for (const it of list) {
        const snap = await db.collection("quotes").doc(String(it.quoteId)).get();
        const q = snap.exists ? { id: snap.id, ...snap.data() } : null;
        if (!q || !q.accessToken || q.accessToken !== String(it.quoteToken)) {
          res.status(404).json({ status: "error", code: "not_found", message: "お見積もりが見つかりません" });
          return;
        }
        const [sib, cs] = await Promise.all([
          db.collection("quotes").where("caseId", "==", q.caseId).get(),
          db.collection("cases").doc(String(q.caseId)).get(),
        ]);
        entries.push({ quote: q, siblings: sib.docs.map((d) => ({ id: d.id, ...d.data() })), kase: cs.exists ? cs.data() : null });
      }
      const chk = OrderLink.checkQuoteOrderLink({ settingsOn: true, entries, nowMs: Date.now() });
      const shown = entries.map(({ quote: q }) => ({
        ...orderConsentQuoteEntry(q),
        validUntil: q.validUntil?.toDate ? q.validUntil.toDate().toISOString() : null,
      }));
      if (chk.already) {
        const consentUrl = Flow.orderConsentPageUrl(CRM_BASE_URL, entries[0].quote.consentToken || "");
        res.status(200).json({ status: "already", ...(consentUrl ? { consentUrl } : {}) });
        return;
      }
      if (!chk.ok) {
        // 見積番号だけ返す（どの見積もりかを画面で言えるように）。金額などは出さない
        res.status(200).json({ status: "ng", code: chk.code, entries: shown.map((e) => ({ estNo: e.estNo, version: e.version, officeName: e.officeName })) });
        return;
      }
      res.status(200).json({ status: "ok", orderByConsent: true, consentDocument: ORDER_CONSENT_DOCUMENT, entries: shown });
    } catch (e) {
      console.error("getQuoteForOrder error:", e);
      res.status(500).json({ status: "error", message: "お見積もりを読み込めませんでした" });
    }
  }
);

const WEBHOOK_KIND_LABELS = { crm: "CRM通知", reception: "受付通知", order: "受注後の業務通知", daily: "今日の対応", pm: "PM", shipping: "出荷指示", accounting: "経理" };
exports.testChatNotify = onCall({ region: "asia-northeast1", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_BATCH }, async (request) => {
    await requireStaff(request, { allow: "admin" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
  const email = request.auth?.token?.email || "";
  if (!email.endsWith("@tadakayo.jp")) throw new HttpsError("permission-denied", "権限がありません");
  const kind = (request.data && request.data.kind) || "crm";
  if (!WEBHOOK_KIND_LABELS[kind]) throw new HttpsError("invalid-argument", "投稿先の種類が不正です");
  _settingsCache = null; // 最新設定で送る
  const url = await getWebhook(kind);
  if (!url) throw new HttpsError("failed-precondition", `${WEBHOOK_KIND_LABELS[kind]}の投稿先は未設定、または停止中です`);
  // 自分の投稿先が停止・空欄で回し先に届くときは、本文と戻り値でそう伝える（業務通知を止めても受付通知に届くため・2026-12-03 レビュー指摘1）
  // crm の空欄→Secret は従来どおり「CRM通知の投稿先」として扱う
  const routed = kind !== "crm" && !ownWebhook(kind, await getSettings());
  const note = routed ? `（${WEBHOOK_KIND_LABELS[kind]}は停止中か未設定のため、回し先のスペースに届いています）` : "";
  await notifyChat(url, `✅ タダカヨCRM 設定テスト通知（${WEBHOOK_KIND_LABELS[kind]}の投稿先・送信者: ${email}）${note}`);
  return { ok: true, routed };
});

// ===== Phase 6: アフターフォロー自動化（日次・Chat通知）=====
// 2026-10-21 書き換え（設計 §3 N2・N3）: 分類と文面は notify-text.mjs（純粋 ESM）、投稿計画は accept-flow.js の planDailyPosts。
//   全体1通（初期連絡の超過・未割当の新規・受注確定以降の未割当・担当なしの停滞）＋担当ごとに1通（未対応が1件以上の人だけ・@メンション）。
//   期限は設定値（appConfig/settings.subsidyDeadline）。対象外（archived）は全項目で除外。
//   二重実行防止: _notifyLog/daily_YYYY-MM-DD（JST）を create（既にあれば何もしない）。投稿の間に 1.1 秒あける（Chat の毎秒の上限）。

// offices から地域ラベル「【大阪府 豊中市】」を引く関数を作る（officeRegionLabel と同じ規則を同期で）
function regionOfFromOffices(officeMap) {
  return (c) => {
    const o = officeMap.get(c.officeId) || {};
    if (o.prefecture || o.city) return formatRegion(o.prefecture, o.city);
    const r = regionFromAddress(o.address);
    return formatRegion(r.prefecture, r.city);
  };
}

// 日次まとめの本文を組み立てる（投稿はしない）。dailyFollowup と previewDailyFollowup で共用
// 読むのは本番の (default) データベースだけ（db = admin.firestore()）。練習DB（practice）は読まない（2026-10-21）。
// dailyFollowup・previewDailyFollowup の両方がここを通る。
async function buildDailyPlan(now = new Date()) {
  const nt = await loadNotify();
  _settingsCache = null; // 期限の設定を直した直後でも最新を使う
  // 出荷は全部の状態を読む（請求書の出し忘れの節・2026-11-08／担当ごとの「残っていること」のお金の進み具合・2026-12-26）
  const [caseSnap, officeSnap, userSnap, settings, shipSnap] = await Promise.all([
    db.collection("cases").get(), db.collection("offices").get(), db.collection("users").get(), getSettings(),
    db.collection("shipments").select("caseId", "status", "soNumber", "shippedAt", "receiptIssuedAt", "items").get(),
  ]);
  const cases = caseSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const users = userSnap.docs.map((d) => ({ ...d.data(), email: d.id }));
  const shipments = shipSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const regionOf = regionOfFromOffices(new Map(officeSnap.docs.map((d) => [d.id, d.data()])));
  return Flow.planDailyPosts(nt, { cases, users, settings, now, regionOf, shipments });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Chat に文字だけを投稿（res.ok を確かめる。失敗は例外）。URL はログに出さない
async function postChatText(url, text, opts = {}) {
  await postChatCard(url, { text }, opts);
}
const maskUrl = (e) => String((e && e.message) || e).replace(/https?:\/\/\S+/g, "(URL)").slice(0, 200);

// _notifyLog/{id} を「最初の1回だけ」作る。既にあれば false（Firestore の ALREADY_EXISTS = 6）
async function claimNotifyLog(id, data) {
  try {
    await db.collection("_notifyLog").doc(id).create({ ...data, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    return true;
  } catch (e) {
    if (e && (e.code === 6 || e.code === "already-exists" || /ALREADY_EXISTS/.test(String(e.message)))) return false;
    throw e;
  }
}

exports.dailyFollowup = onSchedule(
  { schedule: "0 9 * * *", timeZone: "Asia/Tokyo", region: "asia-northeast1", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_BATCH },
  async () => {
    const day = todayJst();
    const logId = `daily_${day}`;
    const logRef = db.collection("_notifyLog").doc(logId);
    let claimed = false, posted = 0;
    try {
      if (!(await claimNotifyLog(logId, { kind: "daily", day, status: "running" }))) {
        console.log("dailyFollowup: 本日分は実行済み", logId);
        return;
      }
      claimed = true;
      const plan = await buildDailyPlan(new Date());
      const posts = Flow.dailyPostTexts(plan);
      if (!posts.length) {
        await logRef.update({ status: "nothing", finishedAt: admin.firestore.FieldValue.serverTimestamp() });
        console.log("dailyFollowup done: 通知不要");
        return;
      }
      const url = await getWebhook("daily");
      if (!url) {
        await logRef.update({ status: "no-webhook", finishedAt: admin.firestore.FieldValue.serverTimestamp() });
        console.warn("dailyFollowup: 今日の対応の投稿先（空ならCRM通知の投稿先）が未設定・停止中");
        return;
      }
      const errs = [];
      for (let i = 0; i < posts.length; i++) {
        if (i > 0) await sleep(1100);
        try { await postChatText(url, posts[i]); posted++; } catch (e) { errs.push(maskUrl(e)); }
      }
      // 全件の投稿に失敗した（503・429 など）ときは記録を消し、同じ日の再実行で投稿できるようにする（2026-10-21 Codex 指摘）
      if (Flow.dailyFailureAction({ claimed, posted }) === "delete" && errs.length) {
        console.error("dailyFollowup: 全件の投稿に失敗したため記録を消す（再実行で投稿できる）", errs.slice(0, 5));
        await logRef.delete();
        return;
      }
      await logRef.update({
        status: errs.length ? (posted ? "partial" : "error") : "posted",
        overall: !!plan.overall, assignees: plan.assignees.length, posted, errors: errs.slice(0, 5),
        finishedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      console.log(`dailyFollowup done: 投稿 ${posted}/${posts.length}`);
    } catch (e) {
      console.error("dailyFollowup error:", e);
      // 記録を作ったあとの例外（組み立て・投稿先の取得・記録の更新）の後始末（2026-10-21 レビュー指摘 8）
      //   1件も投稿していない → 記録を消す（次の再実行で投稿できるように）／1件以上投稿済み → partial と error を残す（二重投稿を防ぐ）
      const act = Flow.dailyFailureAction({ claimed, posted });
      try {
        if (act === "delete") await logRef.delete();
        else if (act === "partial") {
          await logRef.update({ status: "partial", posted, error: maskUrl(e), finishedAt: admin.firestore.FieldValue.serverTimestamp() });
        }
      } catch (e2) {
        console.error(`dailyFollowup: _notifyLog/${logId} の後始末（${act}）に失敗`, e2);
      }
    }
  }
);

// 日次まとめのプレビュー（管理者のみ・投稿しない）。設定画面から本番データで文面を確かめる用（設計 §3）
// 戻り値 {overall: string|null, assignees: [{email, name, text}]}（admin/js/screen-rules.js dailyPreviewBlocks と約束）
exports.previewDailyFollowup = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    await requireStaff(request, { allow: "admin" });
    const plan = await buildDailyPlan(new Date());
    return { overall: plan.overall, assignees: plan.assignees };
  }
);

// ===== N1 担当が決まったら本人に通知（2026-10-21 設計 §3）=====
// Firestore トリガー。画面（saveAssignee）だけでなく、他の経路の担当変更も拾う。
// 発火条件は Flow.shouldNotifyAssign（担当が変わった・空でない・対象外/統合元でない・assignedAt が変わった）。
// 二重防止: _notifyLog/assign_${event.id} を create してから投稿（再配信で同じ event.id が来ても1回だけ）。
// cases には書かない（このトリガーが自分を呼び直すループを作らない）。活動の記録は画面側がしている。
// 本番の (default) データベースだけに反応する（database を明示・2026-10-21）。練習DB（practice・テストモード）の
// 案件の担当変更・署名では動かない＝練習中の操作で Chat に通知が飛ばない。
// ⚠️ region は Firestore DB のロケーションに合わせる必要がある。asia-northeast1 で書いているが、デプロイ時に
//    `gcloud firestore databases describe --project kjk-tadakayo` の locationId を確認すること（違えばここを直す）。
exports.onCaseAssigned = onDocumentUpdated(
  { document: "cases/{caseId}", database: "(default)", region: "asia-northeast1", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_BATCH },
  async (event) => {
    const before = event.data?.before?.data() || {};
    const after = event.data?.after?.data() || {};
    if (!Flow.shouldNotifyAssign(before, after)) return;
    const caseId = event.params.caseId;
    // 振り分けた人の記録（2026-12-14 第1段・決定1）。最初に担当が決まったとき（空→人）だけ、決めた人を案件に残す。一度入ったら上書きしない。
    // 自分で自分を担当にしたときも残す（下の「通知しない」return より前に書く）。統合は assignedBy が無いので shouldNotifyAssign が通らず、ここへ来ない。
    // この書き込みで cases が更新されて再び発火しても、次は担当が変わっていない（shouldNotifyAssign が false）ので止まる＝ループしない。
    await recordTriagedBy(caseId, before, after);
    if (!(await claimNotifyLog(`assign_${event.id}`, { kind: "assign", caseId, assignee: after.assignedUserId, status: "running" }))) return;
    const logRef = db.collection("_notifyLog").doc(`assign_${event.id}`);
    try {
      const nt = await loadNotify();
      const getUser = async (email) => {
        const e = String(email || "").trim();
        if (!e) return null;
        let s = await db.collection("users").doc(e).get();
        if (!s.exists && e.toLowerCase() !== e) s = await db.collection("users").doc(e.toLowerCase()).get();
        return s.exists ? { ...s.data(), email: s.id } : null;
      };
      const assignee = (await getUser(after.assignedUserId))
        || { email: after.assignedUserId, displayName: after.assignedUserName || "" };
      // assignedBy は今回の変更で書かれたもの（assignedAt が変わっている）だけを使う
      const byEmail = String(after.assignedBy || "").trim();
      const by = byEmail ? ((await getUser(byEmail)) || { email: byEmail }) : null;
      // 自分で自分を担当にしたときは送らない（2026-11-30 次田さん決定・11/22〜30 の担当通知74件のうち72件がこれだった）
      if (nt.isSelfAssign(assignee, by)) { await logRef.update({ status: "self" }); return; }
      const regionLabel = await officeRegionLabel({ officeId: after.officeId });
      const text = nt.assigneeNoticeText({ kase: { ...after, id: caseId }, assignee, assignedBy: by, regionLabel, caseId });
      const url = await getWebhook("reception");
      if (!url) { await logRef.update({ status: "no-webhook" }); return; }
      await postChatText(url, text, { threadKey: caseThreadKey(caseId) });
      await logRef.update({ status: "posted", postedAt: admin.firestore.FieldValue.serverTimestamp() });
    } catch (e) {
      console.error("onCaseAssigned failed:", maskUrl(e));
      await logRef.update({ status: "error", error: maskUrl(e) }).catch(() => {});
    }
  }
);

// 振り分けた人（triagedBy・triagedByName・triagedAt）を案件に書く。条件は Flow.shouldRecordTriage（担当が空→人・まだ入っていない・assignedBy がある）。
// 書く前に最新の案件を読み直して「まだ空」を確かめる（同時に2回動いても上書きしない）。失敗しても担当の通知は止めない。
async function recordTriagedBy(caseId, before, after) {
  try {
    if (!Flow.shouldRecordTriage(before, after)) return;
    const ref = db.collection("cases").doc(caseId);
    const by = String(after.assignedBy || "").trim();
    const u = await userDocByEmail(by).catch(() => null);
    const name = (u && (u.displayName || u.name)) || by;
    await db.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data() || {};
      if (String(cur.triagedBy || "").trim()) return;
      tx.update(ref, { triagedBy: by, triagedByName: name, triagedAt: after.assignedAt || admin.firestore.FieldValue.serverTimestamp() });
    });
  } catch (e) {
    console.error("recordTriagedBy failed:", maskUrl(e));
  }
}

// ===== N4 承諾書にオンラインで署名されたら通知（2026-10-21 設計 §3）=====
// 条件 Flow.shouldNotifyConsent（pending→signed・method==="web"・caseId あり）。紙の記録（新規作成で signed）は対象外。
// 発注の承諾書（kind:"order"・2026-11-12）も対象外（受注確定の処理が通知するので二重にしない）。
// 案件の活動に記録し cases.updatedAt を更新。Chat（受付通知）へ担当を @メンション。確認者名・連絡先は載せない。
// 投稿に失敗しても活動は残し、失敗したことを本文に書く。二重防止 _notifyLog/consent_${token}。
// ⚠️ region はデプロイ時に Firestore のロケーションを確認（onCaseAssigned の注記と同じ）。
exports.onConsentSigned = onDocumentUpdated(
  { document: "consentRequests/{token}", database: "(default)", region: "asia-northeast1", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_BATCH },
  async (event) => {
    const before = event.data?.before?.data() || {};
    const after = event.data?.after?.data() || {};
    if (!Flow.shouldNotifyConsent(before, after)) return;
    const token = event.params.token;
    const caseId = String(after.caseId);
    if (!(await claimNotifyLog(`consent_${token}`, { kind: "consent", caseId, status: "running" }))) return;
    const logRef = db.collection("_notifyLog").doc(`consent_${token}`);
    let postErr = null;
    let kase = null;
    try {
      const cs = await db.collection("cases").doc(caseId).get();
      kase = cs.exists ? cs.data() : null;
      const nt = await loadNotify();
      let assignee = null;
      if (kase && kase.assignedUserId) {
        const e = String(kase.assignedUserId).trim();
        let us = await db.collection("users").doc(e).get();
        if (!us.exists && e.toLowerCase() !== e) us = await db.collection("users").doc(e.toLowerCase()).get();
        assignee = us.exists ? { ...us.data(), email: us.id } : { email: e, displayName: kase.assignedUserName || "" };
      }
      const regionLabel = await officeRegionLabel({ officeId: kase && kase.officeId });
      const text = nt.consentSignedText({ kase: { ...(kase || {}), id: caseId }, assignee, regionLabel, caseId });
      // 受注後の業務通知へ（未設定・停止なら受付通知、それも空ならCRM通知の投稿先・2026-11-30）
      const url = await getWebhook("order");
      if (!url) postErr = "受注後の業務通知・受付通知・CRM通知の投稿先がどれも未設定・停止中";
      else await postChatText(url, text, { threadKey: caseThreadKey(caseId) });
    } catch (e) {
      postErr = maskUrl(e);
      console.error("onConsentSigned chat failed:", postErr);
    }
    try {
      if (kase) {
        const now = admin.firestore.FieldValue.serverTimestamp();
        const batch = db.batch();
        batch.set(db.collection("activities").doc(), {
          caseId, type: "memo", occurredAt: now, userId: null, userName: "システム（署名の自動記録）",
          subject: "承諾書にオンラインで署名されました",
          body: `伴走支援の承諾書に、事業所の方がオンラインで署名しました${after.document && after.document.version ? `（条文の版 ${after.document.version}）` : ""}。`
            + "確認者名・署名日時は案件の「承諾書」の欄で確認できます。"
            + (postErr ? `\n※ Chat への通知に失敗しました（${postErr}）。` : ""),
          attachmentUrls: [],
        });
        batch.update(db.collection("cases").doc(caseId), { updatedAt: now });
        await batch.commit();
      }
      await logRef.update({ status: postErr ? "error" : "posted", error: postErr || null, caseFound: !!kase });
    } catch (e) {
      console.error("onConsentSigned record failed:", e);
      await logRef.update({ status: "error", error: maskUrl(e) }).catch(() => {});
    }
  }
);

// ===== AIアシスタント（Vertex AI / Gemini）=====
const SYSTEM_CONTEXT = `あなたは介護事業所向けサービス「タダカヨの介護情報基盤伴走支援」の事務局スタッフを補佐するアシスタントです。
本サービスは、介護事業所が「介護情報基盤」を導入する際の伴走支援（カードリーダー手配・助成金申請ガイド・設定支援）を提供します。NPO法人タダカヨが運営し、営利目的の業者ではありません。
介護現場の用語を正確に使い（利用者・事業所・ケアマネージャー等）、敬意あるていねいな日本語で回答してください。`;

function caseContextText(ctx = {}) {
  const lines = [
    `■ 事業所: ${ctx.officeName || "不明"}${ctx.corpName ? `（${ctx.corpName}）` : ""}`,
    `■ ご担当者: ${ctx.contactName || "不明"}`,
    `■ 流入元: ${ctx.source || "不明"} / ステータス: ${ctx.statusLabel || "不明"}`,
    ctx.subsidyPlan ? `■ 補助金プラン: ${ctx.subsidyPlan}` : "",
    ctx.cardReaders ? `■ カードリーダー: ${ctx.cardReaders}` : "",
    ctx.message ? `■ 問い合わせ/メモ:\n${ctx.message}` : "",
  ];
  if (Array.isArray(ctx.timeline) && ctx.timeline.length) {
    lines.push("■ 対応履歴:");
    ctx.timeline.slice(0, 15).forEach((t) => lines.push(`  - ${t}`));
  }
  if (Array.isArray(ctx.sessionNotes) && ctx.sessionNotes.length) {
    lines.push("■ 伴走支援メモ:");
    ctx.sessionNotes.slice(0, 15).forEach((s) => lines.push(`  - ${s}`));
  }
  return lines.filter(Boolean).join("\n");
}

function buildPrompt(task, ctx, question) {
  const c = caseContextText(ctx);
  switch (task) {
    case "reply_draft":
      return `${SYSTEM_CONTEXT}\n\n以下の案件情報をもとに、事業所のご担当者さま宛ての返信メール文面を作成してください。
件名と本文を出し、次のアクション（例: カードリーダー手配・日程調整・必要書類のご案内）を1つ添えてください。過度な売り込みは避け、安心感のある丁寧な文面に。\n\n【案件情報】\n${c}`;
    case "summary_classify":
      return `${SYSTEM_CONTEXT}\n\n以下の案件を事務局向けに整理してください。出力は次の形式で簡潔に:
【要約】2〜3行
【事業所種別の推定】（例: 居宅介護支援/通所介護/特養 等。不明なら「不明」）
【補助金区分の推定】訪問・通所系(¥64,000) / 居住・入所系(¥55,000) / その他(¥42,000) のいずれか or 不明
【緊急度】高/中/低 と理由
【カードリーダー希望】有/無/不明
【おすすめ次アクション】1〜2点\n\n【案件情報】\n${c}`;
    case "session_report":
      return `${SYSTEM_CONTEXT}\n\n以下の伴走支援メモをもとに、関係者に共有できる支援報告文を作成してください。出力形式:
【実施内容の要約】
【できたこと】
【次回までのTODO】
冗長にせず、現場で読みやすい箇条書き中心に。\n\n【案件情報】\n${c}`;
    case "assistant":
      return `${SYSTEM_CONTEXT}\n\n事務局スタッフからの質問に、案件情報をふまえて回答してください。助成金・申請・カードリーダー・設定など実務的な観点で、わからないことは「要確認」と明示してください。\n\n【案件情報】\n${c}\n\n【質問】\n${question || "この案件の状況を要約し、次にすべきことを教えてください。"}`;
    default:
      return null;
  }
}

exports.aiAssist = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, memory: "512MiB", serviceAccount: SA_AI },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否
    // 2026-10-21: fn-ai-sa に roles/datastore.viewer を付与済みなので、aiAssist も requireStaff で練習生を拒否する
    //   （2026-10-20 のテストモードでは SA が Firestore を読めないため対象外にしていた。練習中の画面は代役を使う）
    const email = request.auth?.token?.email || "";
    const { task, context, question } = request.data || {};
    const prompt = buildPrompt(task, context || {}, question);
    if (!prompt) throw new HttpsError("invalid-argument", `不明なタスク: ${task}`);

    try {
      const result = await genai().models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { thinkingConfig: { thinkingBudget: 0 }, maxOutputTokens: 2048, temperature: 0.4 },
      });
      return { text: result.text || "", task };
    } catch (e) {
      console.error("aiAssist error:", e);
      throw new HttpsError("internal", `AI処理に失敗しました: ${e.message}`);
    }
  }
);

// ===== Gmail送信（キーレスDWD：iamcredentials.signJwt → JWT bearer）=====
const GMAIL_SENDER = process.env.GMAIL_SENDER || "kjk-staff@tadakayo.jp";
const GMAIL_SA = `kjk-gmail-sa@${VERTEX_PROJECT}.iam.gserviceaccount.com`;
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";

async function gmailAccessToken(sender) {
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  const client = await auth.getClient();
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: GMAIL_SA, sub: sender, scope: GMAIL_SCOPE,
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  };
  // 鍵を持たず IAM Credentials API でJWTを署名
  const signRes = await client.request({
    url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${GMAIL_SA}:signJwt`,
    method: "POST", data: { payload: JSON.stringify(claims) },
  });
  const tokenRes = await client.request({
    url: "https://oauth2.googleapis.com/token", method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    data: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signRes.data.signedJwt,
    }).toString(),
  });
  return tokenRes.data.access_token;
}

function b64(s) { return Buffer.from(s, "utf-8").toString("base64"); }
function encWord(s) { return `=?UTF-8?B?${b64(s)}?=`; }
function wrap76(s) { return String(s).replace(/[\r\n]/g, "").replace(/(.{76})/g, "$1\r\n"); }

// cc・添付（PDF等）に対応。attachments=[{filename, mimeType, contentBase64}]。なければ従来の text/plain。
// 添付ファイル名をMIMEヘッダーに入れる前に無害化する。
// 引用符・改行が入るとヘッダーが壊れる（ヘッダーインジェクション）。英数字・._- 以外は _ に、長さは80まで
function safeAttachmentName(name) {
  const raw = String(name || "file");
  const dot = raw.lastIndexOf(".");
  const ext = dot > 0 ? raw.slice(dot).replace(/[^\w.]/g, "").slice(0, 8) : "";
  let base = (dot > 0 ? raw.slice(0, dot) : raw).replace(/[^\w.\-]/g, "_").slice(0, 70);
  if (!/[A-Za-z0-9]/.test(base)) base = "file"; // 全部記号や日本語だったら読める名前に
  return base + ext;
}

function buildRawMessage({ to, cc, subject, body, sender, attachments }) {
  // ヘッダーに入る値から改行・制御文字を除く（2026-11-18 セキュリティ点検 A2。To/Cc/From に CR・LF が入るとヘッダーを足せてしまう）
  const hv = (s) => QuoteGuard.oneLine(s, 2000);
  const headers = [
    `From: ${encWord("タダカヨ事務局")} <${hv(sender)}>`,
    `To: ${hv(to)}`,
  ];
  if (cc) headers.push(`Cc: ${hv(cc)}`);
  headers.push(`Subject: ${encWord(hv(subject))}`, "MIME-Version: 1.0");
  let lines;
  if (attachments && attachments.length) {
    const bd = "tadakayo_po_mixed_boundary";
    lines = headers.concat([
      `Content-Type: multipart/mixed; boundary="${bd}"`, "",
      `--${bd}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64", "",
      wrap76(b64(body)),
    ]);
    for (const att of attachments) {
      lines.push(
        `--${bd}`,
        `Content-Type: ${/^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/.test(att.mimeType || "") ? att.mimeType : "application/pdf"}; name="${safeAttachmentName(att.filename)}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; filename="${safeAttachmentName(att.filename)}"`, "",
        wrap76(att.contentBase64),
      );
    }
    lines.push(`--${bd}--`);
  } else {
    lines = headers.concat([
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64", "",
      wrap76(b64(body)),
    ]);
  }
  return Buffer.from(lines.join("\r\n"), "utf-8").toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

exports.sendCaseEmail = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) {
      throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    }
    const { to, subject, body, caseId } = request.data || {};
    if (!to || !subject || !body) {
      throw new HttpsError("invalid-argument", "宛先・件名・本文は必須です");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new HttpsError("invalid-argument", "宛先メールアドレスの形式が不正です");
    }

    // 準備 → Gmail で送信 → 対応記録（functions/case-mail.js・2026-11-12 点検4 の根本対応）。
    // 送信が成功したあとの失敗は投げず、{ ok:true, sent:true, sentAt, recordError } で返す（画面が「送れたか不明」と受け取って再送しないように）
    try {
      return await CaseMail.runCaseMail({
        prepare: async () => {
          const sender = (await getSettings()).gmailSender || GMAIL_SENDER;
          const token = await gmailAccessToken(sender);
          return { sender, token, raw: buildRawMessage({ to, subject, body, sender }) };
        },
        post: ({ sender, token, raw }) => fetch(
          `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`,
          { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ raw }) }
        ),
        // タイムラインに送信記録
        record: caseId ? () => db.collection("activities").add({
          caseId, type: "gmail_sent", occurredAt: admin.firestore.FieldValue.serverTimestamp(),
          userId: request.auth.uid, userName: email,
          subject: `メール送信: ${subject}`, body: `宛先: ${to}\n\n${body}`, attachmentUrls: [],
        }) : null,
        touch: caseId ? () => db.collection("cases").doc(caseId).update({ updatedAt: admin.firestore.FieldValue.serverTimestamp() }) : null,
      });
    } catch (e) {
      if (e instanceof CaseMail.CaseMailError) throw new HttpsError(e.code, e.message);
      if (e instanceof HttpsError) throw e;
      console.error("sendCaseEmail error:", e);
      throw new HttpsError("internal", `送信処理に失敗しました: ${e.message}`);
    }
  }
);

// 発注書PDFを添付してABサークルへ送付（確定して送付）。送信成功で発注を発注済へ更新
exports.sendSupplierOrder = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) {
      throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    }
    const { to, cc, subject, body, pdfBase64, filename, poId } = request.data || {};
    if (!to || !subject || !body) {
      throw new HttpsError("invalid-argument", "宛先・件名・本文は必須です");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new HttpsError("invalid-argument", "宛先メールアドレスの形式が不正です");
    }
    try {
      const sender = (await getSettings()).gmailSender || GMAIL_SENDER;
      const token = await gmailAccessToken(sender);
      const attachments = pdfBase64
        ? [{ filename: filename || "order.pdf", mimeType: "application/pdf", contentBase64: pdfBase64 }]
        : [];
      const raw = buildRawMessage({ to, cc, subject, body, sender, attachments });
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ raw }) }
      );
      if (!res.ok) {
        const t = await res.text();
        console.error("Gmail send (supplier) failed:", res.status, t);
        throw new HttpsError("internal", `Gmail送信に失敗しました（${res.status}）。DWD登録と送信元をご確認ください`);
      }
      const sent = await res.json();
      if (poId) {
        const now = admin.firestore.FieldValue.serverTimestamp();
        await db.collection("purchaseOrders").doc(poId).update({
          status: "sent", emailedTo: to, emailedCc: cc || "", emailedAt: now, confirmedAt: now,
        });
      }
      return { ok: true, id: sent.id };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      console.error("sendSupplierOrder error:", e);
      throw new HttpsError("internal", `送信処理に失敗しました: ${e.message}`);
    }
  }
);

// 認定パートナー・事業所へのメール送付（未集金の催促など）。送信成功で出荷に送信履歴を記録
exports.sendPartnerMail = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) {
      throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    }
    const { to, cc, subject, body, shipmentId, kind, pdfBase64, filename, extraAttachments } = request.data || {};
    if (!to || !subject || !body) {
      throw new HttpsError("invalid-argument", "宛先・件名・本文は必須です");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new HttpsError("invalid-argument", "宛先メールアドレスの形式が不正です");
    }
    // 請求書・領収書はPDF添付が本体。添付なしで送ると請求書が届かないので必須にする
    const KINDS = ["invoice", "receipt", "dunning", "guide"];
    if (kind !== undefined && kind !== "" && !KINDS.includes(kind)) {
      throw new HttpsError("invalid-argument", "kind の値が不正です");
    }
    if ((kind === "invoice" || kind === "receipt") && !pdfBase64) {
      throw new HttpsError("invalid-argument", "帳票PDFの生成に失敗しています（添付なしでは送信しません）");
    }
    // 請求書に支援報告書などを同封する（2026-09-12 追加）。帳票本体に続けて添付する
    const extras = Array.isArray(extraAttachments) ? extraAttachments.filter((a) => a && a.contentBase64) : [];
    if (extras.length > 3) {
      throw new HttpsError("invalid-argument", "同封できる書類は3つまでです");
    }
    // base64 は元の約1.37倍。13.4M文字 ≒ 10MB。同封ぶんも足して超えないか見る
    const totalB64 = (pdfBase64 ? pdfBase64.length : 0) + extras.reduce((n, a) => n + String(a.contentBase64).length, 0);
    if (totalB64 > 13_400_000) {
      throw new HttpsError("invalid-argument", "添付の合計が大きすぎます（10MB以下にしてください）");
    }
    try {
      const sender = (await getSettings()).gmailSender || GMAIL_SENDER;
      const token = await gmailAccessToken(sender);
      const attachList = [];
      if (pdfBase64) {
        attachList.push({ filename: safeAttachmentName(filename || "document.pdf"), mimeType: "application/pdf", contentBase64: pdfBase64 });
      }
      for (const a of extras) {
        attachList.push({ filename: safeAttachmentName(a.filename || "attachment.pdf"), mimeType: "application/pdf", contentBase64: a.contentBase64 });
      }
      const attachments = attachList.length ? attachList : undefined;
      const raw = buildRawMessage({ to, cc, subject, body, sender, attachments });
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ raw }) }
      );
      if (!res.ok) {
        const t = await res.text();
        console.error("Gmail send (partner) failed:", res.status, t);
        throw new HttpsError("internal", `Gmail送信に失敗しました（${res.status}）。DWD登録と送信元をご確認ください`);
      }
      const sent = await res.json();
      if (shipmentId) {
        const now = admin.firestore.FieldValue.serverTimestamp();
        const day = todayJst();
        const log = { kind: kind || "mail", to, subject, sentAt: day, sentBy: email };
        const update = {
          mailLog: admin.firestore.FieldValue.arrayUnion(log),
          updatedAt: now,
        };
        if ((kind || "") === "dunning") {
          update.dunningSentAt = day;
          update.dunningCount = admin.firestore.FieldValue.increment(1);
        }
        // 請求先へ帳票を送った日を出荷に残す（一覧で「送付済み」と分かるようにする）
        if ((kind || "") === "invoice") { update.invoiceMailedAt = day; update.invoiceMailedTo = to; }
        if ((kind || "") === "receipt") { update.receiptMailedAt = day; update.receiptMailedTo = to; }
        await db.collection("shipments").doc(shipmentId).update(update);
      }
      return { ok: true, id: sent.id };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      console.error("sendPartnerMail error:", e);
      throw new HttpsError("internal", `送信処理に失敗しました: ${e.message}`);
    }
  }
);

// ===== 経理への請求書発行報告（2026-08-11 追加）=====
// 請求書を発行（出荷を「請求済にする」）したとき、経理へ Chat + メールで報告する。
// ⚠️ Google Chat の Incoming Webhook は仕様上ファイルを添付できない
//   （添付アップロード media.upload はユーザーOAuth認証のみ対応・SAもWebhookも不可）ため、
//   PDF本体はメールに添付し、Chat には Storage 上のPDFへのリンクを載せる。
const CRM_BASE_URL = "https://kjk-tadakayo-admin.web.app";
const INVOICE_BUCKET = `${VERTEX_PROJECT}.firebasestorage.app`;

// 請求書PDFを Storage に保存し、恒久ダウンロードURL（Firebaseのdownload token方式）を返す。
// token は推測不可のUUID。漏れた場合は shipments.invoicePdfPath のオブジェクトのメタデータを差し替えれば無効化できる。
async function saveInvoicePdf(shipmentId, filename, pdfBase64) {
  const token = require("crypto").randomUUID();
  const path = `invoices/${shipmentId}/${filename}`;
  const file = admin.storage().bucket(INVOICE_BUCKET).file(path);
  await file.save(Buffer.from(pdfBase64, "base64"), {
    resumable: false,
    metadata: {
      contentType: "application/pdf",
      metadata: { firebaseStorageDownloadTokens: token },
    },
  });
  const url = `https://firebasestorage.googleapis.com/v0/b/${INVOICE_BUCKET}`
    + `/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  return { path, url };
}

// 経理スペースへ投稿するカード。cardsV2 は Webhook でも使える（添付だけが不可）
function invoiceChatMessage(d) {
  const rows = [
    ["ti", "請求先", d.billName],
    ["ti", "納品先", d.deliverTo],
    ["ti", "請求金額（税込）", d.amountText],
    ["ti", "支払期限", d.dueDate || "（未設定）"],
    ["ti", "対応出荷", d.soNumber ? `${d.soNumber}${d.shipDate ? `（${d.shipDate}）` : ""}` : ""],
  ].filter((r) => r[2]);
  const buttons = [];
  if (d.pdfUrl) buttons.push({ text: "請求書PDFを開く", onClick: { openLink: { url: d.pdfUrl } } });
  buttons.push({ text: "CRMで開く", onClick: { openLink: { url: `${CRM_BASE_URL}/supply-print.html?type=invoice&id=${d.shipmentId}` } } });
  // メール送信の有無を報告文に明記（「田中さんにもメールを送信しました」）
  const mailNote = d.mailedToName
    ? `${d.mailedToName}さんにもメールを送信しました（請求書PDFを添付）。`
    : "※ 経理担当のメールアドレスが未設定のため、メールは送信していません。";
  const notes = [mailNote];
  if (!d.pdfUrl) notes.push("※ 請求書PDFの保存に失敗したため、リンクは付いていません。");
  return {
    // 通知・一覧で意味が分かるようテキストも併記する
    text: `🧾 請求書を発行しました — ${d.billName}（${d.invNo}／${d.amountText}）`,
    cardsV2: [{
      cardId: `invoice-${d.shipmentId}`,
      card: {
        header: {
          title: "請求書を発行しました",
          subtitle: `${d.invNo}　発行者: ${d.issuedBy}`,
        },
        sections: [
          {
            widgets: rows.map(([, label, value]) => ({
              decoratedText: { topLabel: label, text: String(value) },
            })),
          },
          { widgets: [{ buttonList: { buttons } }] },
          { widgets: notes.map((t) => ({ textParagraph: { text: t } })) },
        ],
      },
    }],
  };
}

async function postChatCard(webhookUrl, message, { threadKey = "" } = {}) {
  const rq = chatRequest(webhookUrl, message, threadKey);
  const res = await fetch(rq.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(rq.body),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Chat投稿に失敗しました（${res.status}）: ${t.slice(0, 200)}`);
  }
}

exports.reportInvoiceToAccounting = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_MAIL },
  async (request) => {
    await requireStaff(request, { allow: "editor" }); // 登録・有効・ロール（設計 §4）＋練習生（trainee）の拒否（2026-10-20 テストモード）を1か所で
    const email = request.auth?.token?.email || "";
    if (!email.endsWith("@tadakayo.jp")) {
      throw new HttpsError("permission-denied", "このアプリの利用権限がありません");
    }
    const {
      shipmentId, pdfBase64, filename, subject, body,
      invNo, billName, deliverTo, amountText, dueDate, soNumber, shipDate,
    } = request.data || {};
    if (!shipmentId) throw new HttpsError("invalid-argument", "出荷IDは必須です");
    if (!pdfBase64) throw new HttpsError("invalid-argument", "請求書PDFの生成に失敗しています");
    if (!subject || !body) throw new HttpsError("invalid-argument", "件名・本文は必須です");

    const st = await getSettings();
    const webhookUrl = resolveWebhook("accounting", st, ""); // 停止中・空欄なら '' （メールだけ送る）
    const to = (st.accountingEmail || "").trim();
    const cc = (st.accountingEmailCc || "").trim();
    const contactName = (st.accountingContactName || "").trim();
    if (!webhookUrl && !to) {
      throw new HttpsError("failed-precondition",
        "経理への報告先が未設定です。「設定」画面で Chat Webhook URL または経理のメールアドレスを登録してください");
    }
    if (to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new HttpsError("invalid-argument", "設定の経理メールアドレスの形式が不正です");
    }

    const pdfName = filename || `${invNo || shipmentId}.pdf`;
    const result = { ok: true, mailed: false, posted: false, pdfUrl: "", warnings: [] };

    // 1) PDFをStorageへ（失敗してもメール添付は成立するので処理は続ける）
    let saved = null;
    try {
      saved = await saveInvoicePdf(shipmentId, pdfName, pdfBase64);
      result.pdfUrl = saved.url;
    } catch (e) {
      console.error("saveInvoicePdf failed:", e);
      result.warnings.push(`請求書PDFの保存に失敗しました（Chatのリンクは省略されます）: ${e.message}`);
    }

    // 2) 経理へPDF添付メール
    if (to) {
      try {
        const sender = st.gmailSender || GMAIL_SENDER;
        const token = await gmailAccessToken(sender);
        const raw = buildRawMessage({
          to, cc, subject, body, sender,
          attachments: [{ filename: pdfName, mimeType: "application/pdf", contentBase64: pdfBase64 }],
        });
        const res = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`,
          { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ raw }) }
        );
        if (!res.ok) {
          const t = await res.text();
          throw new Error(`Gmail送信に失敗しました（${res.status}）: ${t.slice(0, 200)}`);
        }
        result.mailed = true;
      } catch (e) {
        console.error("reportInvoiceToAccounting mail failed:", e);
        result.warnings.push(`経理へのメール送信に失敗しました: ${e.message}`);
      }
    }

    // 3) 経理スペースへChat投稿（メールを送れた場合だけ「メールも送りました」と書く）
    if (webhookUrl) {
      try {
        await postChatCard(webhookUrl, invoiceChatMessage({
          shipmentId, invNo: invNo || shipmentId, billName: billName || "（請求先未設定）",
          deliverTo: deliverTo || "", amountText: amountText || "", dueDate: dueDate || "",
          soNumber: soNumber || "", shipDate: shipDate || "",
          issuedBy: email,
          mailedToName: result.mailed ? (contactName || to) : "",
          pdfUrl: result.pdfUrl,
        }));
        result.posted = true;
      } catch (e) {
        console.error("reportInvoiceToAccounting chat failed:", e);
        result.warnings.push(`Chatへの投稿に失敗しました: ${e.message}`);
      }
    }

    if (!result.mailed && !result.posted) {
      throw new HttpsError("internal", `経理への報告がすべて失敗しました。${result.warnings.join(" / ")}`);
    }

    // 4) 出荷に報告履歴を記録（再発行時に「報告済み」と分かるようにする）
    try {
      const now = admin.firestore.FieldValue.serverTimestamp();
      const day = todayJst();
      const update = {
        accountingReportedAt: day,
        accountingReportedBy: email,
        accountingReportCount: admin.firestore.FieldValue.increment(1),
        accountingReportLog: admin.firestore.FieldValue.arrayUnion({
          reportedAt: day, reportedBy: email, mailed: result.mailed, mailedTo: result.mailed ? to : "",
          posted: result.posted, invNo: invNo || "", amountText: amountText || "",
        }),
        updatedAt: now,
      };
      if (saved) { update.invoicePdfUrl = saved.url; update.invoicePdfPath = saved.path; }
      await db.collection("shipments").doc(shipmentId).update(update);
    } catch (e) {
      console.error("reportInvoiceToAccounting record failed:", e);
      result.warnings.push(`報告履歴の記録に失敗しました: ${e.message}`);
    }

    return result;
  }
);

// ===== 出荷指示の投稿（2026-10-19 CRM改修 #4・#4b／2026-10-21 出荷の二段階化） =====
// 「出荷を依頼する」を押した時点（requested になった直後）で、設定の「出荷指示の投稿先」（getWebhook('shipping')）へ投稿する。
// 「発送済にする」では投稿しない（呼び出し側が呼ばない）。受注時点・下書きでは投稿しない。
// 投稿先が空欄・停止中なら投稿せず、依頼の操作自体は止めない（呼び出し側は結果だけ見る）。
// 投稿してよい状態は NOTIFY_STATUSES。⚠️ admin/js/ship-flow.js の NOTIFY_STATUSES と同じ値にしておくこと
// （Functions は CommonJS で ESM の ship-flow.js を require できないため複製している）。
// 依頼を取り消す（requested → draft）ときは画面側が shipNotifiedAt/shipNotifyStatus/shipNotifyLockAt を消すので、再依頼でまた投稿される。
// 二重投稿の防止: shipments.shipNotifiedAt があれば投稿しない（resend:true の再送ボタンだけは再投稿する）。
// 載せるのは出荷に必要な事業所側の情報（宛名・住所・電話・ご担当者名）だけ。出荷データに利用者・被保険者の情報は無い。
// ⚠️ Webhook の URL はログにも戻り値にも出さない。
const NOTIFY_STATUSES = ["requested", "shipped", "invoiced", "paid"]; // admin/js/ship-flow.js と同じ値
// 出荷する品の台数のまとめ（2026-10-30・台数を目立たせる改修）。admin/js/ship-flow.js の shipQtySummary と同じ中身
// （2026-11-12 から出荷の依頼の文面は ship-steps-rules の readerQty で台数を数える。この写しは同期の検査のために残している）
// （BEGIN〜END の間をそろえる。scripts/test-ship-flow.mjs が一致を確かめる）。
// BEGIN shipQtySummary
function shipQtySummary(items) {
  const lines = (Array.isArray(items) ? items : [])
    .filter((i) => i && !i.nonStock && !["support-fee", "discount"].includes(String(i.sku || "")) && Number(i.qty) > 0)
    .map((i) => {
      const name = String(i.name || "").replace(/^介護情報基盤\s*汎用カードリーダー?\s*/, "").trim();
      return { sku: String(i.sku || ""), label: name || String(i.sku || ""), qty: Number(i.qty) };
    });
  const total = lines.reduce((a, l) => a + l.qty, 0);
  const detail = lines.map((l) => `${l.label} × ${l.qty}`).join("・");
  return { lines, total, detail };
}
// END shipQtySummary
// 倉庫の画面（2026-10-24）。出荷指示の投稿の末尾に、発送・持ち出しのどちらにも付ける
const WAREHOUSE_URL = `${CRM_BASE_URL}/warehouse`;
// 出荷の依頼の Chat の文面は、2026-11-12 から短い形（functions/ship-steps.js の requestChatText・ship-steps-rules の shipStepChatText）。
// 以前の長い文面（shipmentChatMessage・pickupChatMessage：宛名・電話・番地・品目を全部載せていた）は使わなくなったので外した（送6）。
// 受付通知に足す行（2026-12-14 第1段・決定2）。【新規】【新規・ご発注】【追記】【見積】【受注】の5種類で同じ作りを使う。
// 担当が決まっている案件（2026-12-23）: 👤 担当（本人にメンション）＋ 🧭 振り分けた人（名前だけ。記録が無ければ出さない）。📍 は出さない。
// 担当がまだいない案件: 📍 伺える方（users.serviceAreas にその都道府県を選んでいるスタッフ・2026-12-04。名前だけ）＋
//   🧭 振り分け担当（メンション。settings.triageAssignees・県が不明なら「県が分からない問い合わせ」の人たち・だれもいなければ「未設定」）。
// 伺える方は array-contains の単一項目の条件なので複合インデックスは要らない。対象の絞り込み（有効・ロール）は notify-text の canTakeArea。
// 読めなかったときは行を足さない（受付通知そのものは今までどおり送る）。県は、渡された県 → 事業所の都道府県 → 事業所の住所からの推定の順。
// 県の決め方は画面（admin/js/area.js の areaOf）と同じ関数（functions/area.mjs＝バイト単位で同じコピー）を使う:
//   渡された県 → 事業所の prefecture → 事業所の住所 → 案件の住所。画面の「振り分け待ち」と受付通知で同じ県になる（2026-12-14 レビュー指摘）。
let _area = null;
const loadArea = () => (_area ||= import("./area.mjs"));
async function prefectureOfOffice(officeId, kase) {
  try {
    const ar = await loadArea();
    let office = null;
    if (officeId) {
      const od = await db.collection("offices").doc(String(officeId)).get();
      if (od.exists) office = od.data();
    }
    return (ar.areaOf({ officeId: "o", address: (kase && kase.address) || "" }, { o: office || {} }) || {}).prefecture || "";
  } catch (e) { console.warn("prefectureOfOffice failed:", e.message); return ""; }
}
async function userDocByEmail(email) {
  const e = String(email || "").trim();
  if (!e) return null;
  let s = await db.collection("users").doc(e).get();
  if (!s.exists && e.toLowerCase() !== e) s = await db.collection("users").doc(e.toLowerCase()).get();
  return s.exists ? { ...s.data(), email: s.id } : null;
}
// 1件ぶんの行（配列）。item: { prefecture?, officeId?, caseId?, caseData?（無ければ caseId から読む。{} を渡すと読まない）}
async function intakeLinesOf(nt, tr, item) {
  let kase = item.caseData;
  if (kase === undefined && item.caseId) {
    try { const cs = await db.collection("cases").doc(String(item.caseId)).get(); kase = cs.exists ? cs.data() : {}; }
    // 読めなかったときは担当の有無が分からないので行を足さない（担当がいる案件で振り分け担当を鳴らさないため・2026-12-23 レビュー指摘）
    catch (e) { console.warn("intakeLinesOf: 案件の読み取りに失敗", e.message); return []; }
  }
  kase = kase || {};
  const pref = String(item.prefecture || "").trim() || await prefectureOfOffice(item.officeId, kase);
  // 名前の写しがメールアドレスのことがある（users にいない人）。アドレスは通知に出さない
  const noAddr = (s) => String(s || "").trim().split("@")[0];
  const assignedId = String(kase.assignedUserId || "").trim();
  if (assignedId) {
    const au = await userDocByEmail(assignedId).catch(() => null);
    const fallback = noAddr(kase.assignedUserName || assignedId);
    const assignee = au ? { ...au, name: au.name || fallback } : { name: fallback };
    let triagedName = String(kase.triagedByName || "").trim();
    if ((!triagedName || triagedName.includes("@")) && String(kase.triagedBy || "").trim()) {
      const tu = await userDocByEmail(kase.triagedBy).catch(() => null);
      triagedName = (tu && (tu.displayName || tu.name)) || triagedName || kase.triagedBy;
    }
    return nt.intakeAssignLines({ prefecture: pref, assignee, triagedName: noAddr(triagedName) });
  }
  let areaUsers = [];
  if (pref) {
    const snap = await db.collection("users").where("serviceAreas", "array-contains", pref).get();
    areaUsers = snap.docs.map((d) => ({ ...d.data(), email: d.id }));
  }
  const settings = await getSettings();
  // その県に振り分け担当がいなければ「県が分からない問い合わせ」の担当を代わりに鳴らす（2026-12-23 次田さん決定）
  let triageEmails = tr.triageEmailsFor(settings.triageAssignees, pref);
  let triageSubstitute = false;
  if (!triageEmails.length && pref) {
    triageEmails = tr.triageEmailsFor(settings.triageAssignees, "");
    triageSubstitute = triageEmails.length > 0;
  }
  const triageUsers = await Promise.all(triageEmails.map(async (e) => {
    const u = await userDocByEmail(e).catch(() => null);
    if (u) return u;
    return { email: e, displayName: "" };
  }));
  return nt.intakeAssignLines({ prefecture: pref, areaUsers, triageUsers, triageSubstitute });
}
// 通知の末尾に付ける文字列（先頭に改行つき・足す行が無ければ ""）。items は1件でも複数（まとめ）でもよい。
async function intakeLinesFor(items) {
  try {
    const nt = await loadNotify();
    const tr = await loadTriage();
    const list = Array.isArray(items) ? items : [items];
    const perItem = [];
    for (const it of list) perItem.push({ caseNumber: it.caseNumber, lines: await intakeLinesOf(nt, tr, it) });
    const lines = nt.groupIntakeLines(perItem);
    return lines.length ? `\n${lines.join("\n")}` : "";
  } catch (err) {
    console.warn("intakeLinesFor: 行を作れませんでした", err.message);
    return "";
  }
}

// 職員へのメンション（users/{email}.chatUserId が数字なら <users/ID>、無ければ「名前さん」）。読めなくても投げない
async function chatMentionFor(email, fallbackName) {
  const nt = await loadNotify();
  let u = null;
  const e = String(email || "").trim();
  if (e) {
    try {
      let snap = await db.collection("users").doc(e).get();
      if (!snap.exists && e.toLowerCase() !== e) snap = await db.collection("users").doc(e.toLowerCase()).get();
      if (snap.exists) u = { email: e, ...snap.data() };
    } catch (err) { console.warn("chatMentionFor: users の読み取りに失敗", err.message); }
  }
  if (!u) u = { email: e, name: fallbackName || "" };
  else if (!(u.displayName || u.name) && fallbackName) u.name = fallbackName;
  return nt.mentionOf(u);
}

// 出荷の届け先の地域（【都道府県 市区町村】まで。番地は出さない）。事業所の登録 → 出荷の住所の順（notifyShipment と発送の5段の知らせで共有）
async function regionOfShipment(s) {
  const officeRegion = s && s.officeId ? await officeRegionLabel({ officeId: s.officeId }) : "";
  if (officeRegion && officeRegion !== "（地域不明）") return officeRegion;
  const r = regionFromAddress(s && s.address);
  return r.prefecture ? formatRegion(r.prefecture, r.city) : "";
}

// 投稿できるのは、発送済にできる人（firestore.rules の isEditor 相当＝登録済み・有効・閲覧のみでない）だけ。
// 練習生・倉庫の人（倉庫の操作は warehouse* の Callable だけ・2026-10-24 設計 §9.1）・未登録・無効も止める。
// 2026-12-12 2-1d（ズレ一覧 R9）: 独自の判定をやめ、ほかの Callable と同じ requireStaff を使う（判定は accept-flow.js の roleAllows）
exports.notifyShipment = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" });
    const email = me.email;
    const { shipmentId, resend } = request.data || {};
    if (!shipmentId || typeof shipmentId !== "string") throw new HttpsError("invalid-argument", "出荷IDは必須です");
    const ref = db.collection("shipments").doc(shipmentId);
    const byName = request.auth?.token?.name || email;
    const now = admin.firestore.FieldValue.serverTimestamp();

    const ssRules = await ShipSteps.loadShipSteps();
    // 二重投稿の防止（同時に2回押されたときも1回にするため、トランザクションで「投稿中」の印を付ける）
    let s;
    const lockTs = admin.firestore.Timestamp.now(); // この送信が付けたロック（古い送信の後始末で、自分のロックだけ外すため）
    const gate = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { stop: "not-found" };
      const d = snap.data();
      if (!NOTIFY_STATUSES.includes(d.status)) return { stop: "not-shipped" };
      if (d.shipNotifiedAt && !resend) return { stop: "already" };
      // 依頼（STEP1）の必須項目をサーバーでも確かめる（2026-11-12 発送の5段・ship-steps-rules の requestMissing）。
      // 依頼したばかりの出荷（依頼済・まだ投稿していない・再送ではない）で欠けていれば、投稿せずに下書きへ戻す（＝依頼できない）。
      // 再送（resend）と、すでに投稿済みの出荷は確かめない（項目の無い既存の依頼をそのまま読めるように）
      // 印（shipFlow）のある依頼だけ確かめる。印の無い既存の依頼済（本番に出す前の依頼）はそのまま投稿する（PR #76 レビュー 高1）
      if (!resend && d.status === "requested" && !d.shipNotifiedAt && ssRules.isNewFlow(d)) {
        const missing = ssRules.requestMissing(d);
        if (missing.length) {
          tx.update(ref, {
            status: "draft", requestRejectedAt: lockTs, requestRejectedMissing: missing,
            requestRevertedAt: lockTs, requestRevertedBy: "（必須項目の確認）",
            shipNotifyLockAt: admin.firestore.FieldValue.delete(),
          });
          return { stop: "invalid", missing };
        }
      }
      const lockAt = d.shipNotifyLockAt && d.shipNotifyLockAt.toMillis ? d.shipNotifyLockAt.toMillis() : 0;
      if (lockAt && Date.now() - lockAt < 60000) return { stop: "busy" };
      tx.update(ref, { shipNotifyLockAt: lockTs });
      s = d;
      return { seq: Flow.requestSeqOf(d) }; // この依頼の番号を控える（取り消し→再依頼の後に古い送信が結果を書き戻さないように）
    });
    if (gate.stop === "not-found") throw new HttpsError("not-found", "出荷が見つかりません");
    if (gate.stop === "not-shipped") throw new HttpsError("failed-precondition", "出荷を依頼していない出荷（下書き・キャンセル）は投稿できません");
    if (gate.stop === "already") return { posted: false, reason: "already" };
    if (gate.stop === "busy") return { posted: false, reason: "busy" };
    if (gate.stop === "invalid") {
      throw new HttpsError("failed-precondition", `${ssRules.requestMissingText(gate.missing)}。下書きに戻しました。直してから依頼し直してください`);
    }

    // 投稿の結果を出荷に書く。まだ依頼済以上で requestSeq が同じときだけ（Codex 指摘4）。書かなかったら false
    const writeResult = async (patch) => db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return false;
      const cur = snap.data();
      if (!Flow.notifyResultWritable(cur, gate.seq, NOTIFY_STATUSES)) {
        // 古い送信: 結果は書かない。ただし自分が付けたロックが残っていれば外す（残すと再依頼の投稿が60秒「投稿中」で止まる）
        if (Flow.ownsNotifyLock(cur, lockTs)) tx.update(ref, { shipNotifyLockAt: null });
        return false;
      }
      tx.update(ref, patch);
      return true;
    });
    const STALE_NOTE = "送信の途中で依頼が取り消された（または依頼し直された）ため、取り消し後の古い送信として出荷には記録しません。";
    // 活動記録（案件にひも付いている出荷だけ。案件が無い出荷は出荷側の記録だけ残る）
    const logActivity = async (subject, body) => {
      if (!s.caseId) return;
      try {
        await db.collection("activities").add({
          caseId: s.caseId, type: "memo", occurredAt: now, userId: request.auth.uid, userName: email,
          subject, body, attachmentUrls: [],
        });
      } catch (e) { console.warn("notifyShipment activity failed:", e.message); }
    };

    _settingsCache = null; // 設定画面で直した直後でも最新の投稿先を使う
    const st = await getSettings();
    const url = await getWebhook("shipping");
    if (!url) {
      const reason = st.shippingChatWebhookEnabled === false ? "disabled" : "unset";
      const why = reason === "disabled" ? "停止中" : "未設定";
      if (!(await writeResult({ shipNotifyStatus: reason, shipNotifyAttemptAt: now, shipNotifyLockAt: null }))) {
        await logActivity(`出荷指示: 取り消し後の古い送信のため記録しない（${s.soNumber || ""}）`, STALE_NOTE);
        return { posted: false, reason: "stale" };
      }
      await logActivity(`出荷指示: 未投稿（${s.soNumber || ""}）`,
        `出荷指示の投稿先が${why}のため、投稿していません。設定で投稿先を有効にしてから、出荷の画面の「再送」で投稿できます。`);
      return { posted: false, reason };
    }

    try {
      // 持ち出し（2026-10-24）: 持ち出す本人にメンションする（users/{pickupByEmail}.chatUserId。無ければ名前）
      const wr = await loadWarehouseRules();
      // 直送は持ち出しにできない（canPickup）。データに pickup が残っていても発送の文面にする
      const deliveryMode = wr.canPickup(s) ? wr.deliveryModeOf(s) : "ship";
      let pickupMention = "";
      if (deliveryMode === "pickup") pickupMention = await chatMentionFor(s.pickupByEmail, s.pickupByName);
      // 文面は短く（2026-11-12 送6）: 誰の依頼・どこ宛て（市区町村まで）・何台・納品希望日 と CRM の画面へのリンクだけ。
      // 事業所の担当者名・電話番号・番地は書かない。長い文面（shipmentChatMessage）は使わない（倉庫の画面で詳しく見られる）
      const text = await ShipSteps.requestChatText({ ...s, deliveryMode }, {
        resend: !!resend, pickupMention, locationName: s.originLocationName || "",
      });
      await postChatCard(url, { text });
    } catch (e) {
      // Chat の応答本文に URL は含まれないが、念のためメッセージは先頭だけ・URL らしき文字列は伏せて残す
      const msg = String(e.message || e).replace(/https?:\/\/\S+/g, "(URL)").slice(0, 200);
      console.error("notifyShipment chat failed:", msg);
      if (!(await writeResult({ shipNotifyStatus: "error", shipNotifyError: msg, shipNotifyAttemptAt: now, shipNotifyLockAt: null }))) {
        await logActivity(`出荷指示: 取り消し後の古い送信のため記録しない（${s.soNumber || ""}）`, STALE_NOTE);
        return { posted: false, reason: "stale" };
      }
      await logActivity(`出荷指示: 投稿に失敗（${s.soNumber || ""}）`,
        `出荷指示の投稿に失敗しました（${msg}）。出荷の画面の「再送」でやり直せます。出荷の記録（依頼済・発送済）はそのままです。`);
      return { posted: false, reason: "error" };
    }

    const wrote = await writeResult({
      shipNotifiedAt: now, shipNotifiedBy: byName, shipNotifiedByEmail: email,
      shipNotifyStatus: "posted", shipNotifyError: admin.firestore.FieldValue.delete(),
      shipNotifyAttemptAt: now, shipNotifyLockAt: null,
      shipNotifyCount: admin.firestore.FieldValue.increment(1),
    });
    if (!wrote) {
      await logActivity(`出荷指示: 取り消し後の古い送信のため記録しない（${s.soNumber || ""}）`,
        `出荷 ${s.soNumber || ""} の出荷指示は投稿しましたが、${STALE_NOTE}センターへ取り消しの連絡をしてください。`);
      return { posted: true, stale: true, resent: !!resend };
    }
    await logActivity(`出荷指示: 投稿しました${resend ? "（再送）" : ""}（${s.soNumber || ""}）`,
      `出荷指示の投稿先へ、出荷 ${s.soNumber || ""} の指示を投稿しました（投稿者: ${byName}）。`);
    return { posted: true, resent: !!resend };
  }
);

// ===== 事業所の編集・統合（2026-10-24 設計 docs/顧客情報の修正メニュー_設計_20261024.md §7）=====
// 画面（事業所画面の「…」メニュー）からはこの3つの Callable だけで書く（事業所と案件の写しを1か所でまとめて直すため）。
// 判定（patch の検証・残す値・aliases・統合してよいか・取り消し対象）は office-merge.mjs（正本 admin/js/office-merge.js）。
// 発行済みの書類（quotes・shipments・consentRequests）の宛名は変えない（発行時点の記録）。officeId だけ付け替える。
// 練習モードの代役は admin/js/practice-stubs.js（同じ契約・同じデータの形で練習DBに書く）。
//
// データの形（2026-10-24 Codex レビュー・エミュレータ検証を受けて改訂）:
//   offices/{id}.opLock = { id, kind:"update"|"merge"|"unmerge", by, at }  … 事業所ごとの作業中の印（下の lockOffices）
//   消える側 offices/{fromId}: mergedInto・mergeStatus("running"|"done")・mergedAt・mergedBy・mergedByName・mergeDoneAt・
//     archived・archivedBeforeMerge・mergeRunId・mergeCounts{cases,quotes,shipments,leadTokens,toCases}・
//     mergeToBefore（統合前の to の値）・mergeWrote（統合で to に書いた値）
//   取り消し用の記録 offices/{fromId}/mergeLog/{自動ID} = { runId, kind, ids:[], snapshots?:{id:{officeName,corpName}}, at }
//     kind: "cases"|"quotes"|"shipments"|"leadTokens"（from から付け替えたもの）／"toCases"（to の案件の名前を直したもの。経緯の記録。取り消しでは to の案件をすべて戻した to の値にそろえる）
//     1件の記録は1回の書き込み分（案件は150件まで・それ以外は399件まで）。付け替えと同じ書き込みで残すので食い違わない。
//     以前は消える側の事業所の文書に全部入れていたが、名前の長い案件が多いと文書の上限（1MiB）を超えた（エミュレータで 750件目で失敗）。
const OFFICE_MOVE_COLLECTIONS = ["cases", "quotes", "shipments", "leadTokens"];
const OFFICE_BATCH_LIMIT = 400;  // 1回の書き込みの上限（Firestore の 500 より余裕を持たせる）
const OFFICE_CASE_CHUNK = 150;   // 案件は「案件の更新＋対応記録」の2書き込み。記録と件数の2件を足しても 400 以内
// 1回の統合で付け替える記録の上限。記録は mergeLog に分けたので文書の大きさの制約ではなく、
// 1回の呼び出し（最大300秒）で終わる量と、間違えたときの影響の大きさで決めている。いまのデータは1事業所あたり数十件まで。
const OFFICE_MERGE_MAX_REFS = 5000;
const OFFICE_EDIT_FIELDS = ["officeName", "corpName", "address", "phone", "postalCode"]; // office-merge.mjs の EDITABLE_FIELDS と同じ
const OFFICE_ADDR_PARTS = ["prefecture", "city", "addressDetail"];
const OFFICE_LOCK_MS = 5 * 60 * 1000; // 作業中の印の有効期限。落ちた実行の印はこの時間で切れる（再開できる）
const OFFICE_LOCK_BUSY = "ほかの人がこの事業所を更新中です。少し待ってからもう一度お試しください";

// 住所の文字列を offices の prefecture / city / addressDetail に分ける（見積書の宛名・地域ラベルがこの3つを読むため、
// address だけ直すと食い違う）。郡部などで「都道府県＋市区町村」が先頭に並ばないときは、市区町村を空にして
// 都道府県より後ろを addressDetail に入れる（3つをつなげたときに元の住所に戻ることを優先）。
function splitOfficeAddress(address) {
  const raw = String(address || "").trim();
  const r = regionFromAddress(raw);
  if (!r.prefecture) return { prefecture: "", city: "", addressDetail: raw };
  const a = raw.replace(/^\s*〒?\s*\d{3}-?\d{4}\s*/, "").replace(/\s+/g, "");
  const head = r.prefecture + (r.city || "");
  if (r.city && a.startsWith(head)) return { prefecture: r.prefecture, city: r.city, addressDetail: a.slice(head.length) };
  return { prefecture: r.prefecture, city: "", addressDetail: a.slice(r.prefecture.length) };
}
function pickOfficeFields(o, fields) {
  const out = {};
  for (const f of fields) out[f] = o && o[f] != null ? String(o[f]) : "";
  return out;
}

// 事業所ごとの作業中の印（リース）。同じ事業所への編集・統合・取り消しを1つずつにする（二度押し・同時操作で
// 対応記録が二重になったり、統合の途中で名前が変わったりしないように）。
// ids の事業所をまとめて1つのトランザクションで取る（ID の順に並べる）。有効な印が1つでもあれば断る。
// check(datas, tx) は同じトランザクションの中で状態を確かめ、印と一緒に書く内容 {id: 更新内容} を返してよい。
// 存在しない事業所には印を付けない（check が not-found で断る）。戻り値 { lockId, datas:{id: doc|null} }
async function lockOffices(ids, kind, me, check) {
  const lockId = newToken();
  const refs = [...new Set(ids)].sort().map((id) => db.collection("offices").doc(id));
  const datas = await db.runTransaction(async (tx) => {
    const snaps = await tx.getAll(...refs);
    const out = {};
    for (const s of snaps) {
      if (!s.exists) { out[s.id] = null; continue; }
      const L = s.data().opLock;
      const at = L && L.at && typeof L.at.toMillis === "function" ? L.at.toMillis() : 0;
      if (L && Date.now() - at < OFFICE_LOCK_MS) throw new HttpsError("failed-precondition", OFFICE_LOCK_BUSY);
      out[s.id] = s.data();
    }
    const extra = (check ? await check(out, tx) : null) || {};
    const lock = { id: lockId, kind, by: me.email, at: admin.firestore.Timestamp.now() };
    for (const s of snaps) if (s.exists) tx.update(s.ref, { ...(extra[s.id] || {}), opLock: lock });
    return out;
  });
  return { lockId, datas };
}
// 自分の印だけ外す（期限切れで別の人が取り直した印は外さない）。失敗しても期限で切れるので投げない
async function unlockOffices(ids, lockId) {
  for (const id of [...new Set(ids)]) {
    const ref = db.collection("offices").doc(id);
    try {
      await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        if (s.exists && s.data().opLock && s.data().opLock.id === lockId) tx.update(ref, { opLock: admin.firestore.FieldValue.delete() });
      });
    } catch (e) { console.warn("unlockOffices: 印を外せませんでした（5分で切れます）", id, e.message); }
  }
}

// 事業所を直したとき、まだ出していない出荷の届け先の写しも直す（2026-12-12 CRM改良 2-2d・ズレ N6・決定26・27）。
// 出荷は officeId をほとんど持たないので、事業所の案件（officeId）から caseId で探し、officeId で直接指す出荷も足す。
// 判定は office-merge.mjs の shipmentSyncPlan: 下書きは書き換えて対応記録を残す。依頼済みは書かずに対応記録で知らせる
// （倉庫が直す前の出荷指示で準備しているため。「送付先・数量を直す」で直して再送してもらう）。発送済み以降は触らない。
// 下書きでも請求書・領収証を送った出荷は書かずに知らせる（発行した書類の宛名は変えない）。郵便番号と住所は1組で扱う。
// 出荷ごとにトランザクションで読み直して判定する（読んだあとに依頼済みへ進んだ出荷を下書きとして書き換えないため）。
// 途中で落ちても、もう一度呼べば残りが直る。直した下書きは写しでなくなるので二度目は触らない。知らせの対応記録は
// 文書 ID を「出荷・直す前の事業所の updatedAt・変更内容」から決める（shipmentSyncActivityId）ので、呼び直しでも1件だけ。
// 戻り値 { updated:[出荷番号], toCheck:[出荷番号] }（呼び直しのときは、前の呼び出しで直した下書きは数えない）
async function syncOfficeShipments(om, officeId, before, after, me) {
  const out = { updated: [], toCheck: [] };
  const ts = before.updatedAt;
  const stamp = ts && typeof ts.toMillis === "function" ? String(ts.toMillis()) : String(ts || "");
  const changed = om.EDITABLE_FIELDS.some((k) => String(before[k] || "").trim() !== String(after[k] || "").trim());
  if (!changed) return out;
  const docs = new Map();
  const caseIds = (await db.collection("cases").where("officeId", "==", officeId).select().get()).docs.map((d) => d.id);
  for (let i = 0; i < caseIds.length; i += 30) {
    const s = await db.collection("shipments").where("caseId", "in", caseIds.slice(i, i + 30)).get();
    s.docs.forEach((d) => docs.set(d.id, d));
  }
  (await db.collection("shipments").where("officeId", "==", officeId).get()).docs.forEach((d) => docs.set(d.id, d));
  for (const d of docs.values()) {
    if (om.shipmentSyncPlan(before, after, d.data()).action === "none") continue; // 先にふるい分け（ほとんどはここで終わる）
    const done = await db.runTransaction(async (tx) => {
      const cur = await tx.get(d.ref);
      if (!cur.exists) return null;
      const sd = cur.data(), plan = om.shipmentSyncPlan(before, after, sd);
      if (plan.action === "none") return null;
      const actRef = db.collection("activities").doc(om.shipmentSyncActivityId(cur.id, plan, stamp));
      const already = (await tx.get(actRef)).exists; // 読みは書きより前に
      const now = admin.firestore.FieldValue.serverTimestamp();
      if (plan.action === "update") tx.update(d.ref, { ...plan.patch, updatedAt: now, updatedBy: me.email });
      const t = om.shipmentSyncActivity(sd.soNumber, plan, me.name);
      if (sd.caseId && !already) {
        tx.set(actRef, {
          caseId: sd.caseId, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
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

// 入力 { officeId, patch:{officeName?,corpName?,address?,phone?,postalCode?} }
// → 戻り値 { ok:true, casesUpdated, shipmentsUpdated:[出荷番号], shipmentsToCheck:[出荷番号] }（出荷は 2-2d・syncOfficeShipments）
// 事業所名か法人名が変わったら、その事業所の全案件（対象外も含む）の写し（officeName/corpName）を新しい値にする。
// 旧事業所名は aliases に足す（findActiveCase が旧名の問い合わせを同じ事業所として扱うため）。
// 作業中の印を取ってから事業所を読み直し、その値（＋patch）で案件を直す。案件を先に直し、事業所を最後に書く
// （途中で落ちても、もう一度呼べば残りが直る。対応記録は二重に残らない）。
exports.updateOffice = onCall(
  { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" });
    const { officeId, patch } = request.data || {};
    if (!officeId || typeof officeId !== "string") throw new HttpsError("invalid-argument", "officeId は必須です");
    const om = await loadOfficeMerge();
    const v = om.validatePatch(patch);
    if (!v.ok) throw new HttpsError("invalid-argument", v.error);
    const p = v.patch;
    const ref = db.collection("offices").doc(officeId);
    const { lockId, datas } = await lockOffices([officeId], "update", me, (d) => {
      const cur = d[officeId];
      if (!cur) throw new HttpsError("not-found", "事業所が見つかりません");
      if (cur.mergedInto) throw new HttpsError("failed-precondition", "統合済みの事業所は編集できません（残す側の事業所を編集してください）");
      return null;
    });
    try {
      const o = datas[officeId]; // 印を取ったトランザクションの中で読んだ値
      const now = admin.firestore.FieldValue.serverTimestamp();
      const oldName = o.officeName || "", oldCorp = o.corpName || "";
      const newName = "officeName" in p ? p.officeName : oldName;
      const newCorp = "corpName" in p ? p.corpName : oldCorp;
      const nameChanged = newName !== oldName, corpChanged = newCorp !== oldCorp;

      // 住所と 都道府県・市区町村・番地 をそろえる（U11）。保存する最終の住所は comp.fields.address（県が無い住所は「県＋住所」に直る）
      const { prefecture: _pf, city: _ct, ...pBase } = p; // 都道府県・市区町村は comp.fields で書く（空で今の値を消さない）
      const comp = om.composeOfficeAddress(o, p);
      if (!comp.ok) throw new HttpsError("invalid-argument", comp.error);
      const f = comp.fields;
      if ("address" in f && f.address !== String(o.address || "").trim()) pBase.address = f.address;
      let casesUpdated = 0;
      if (nameChanged || corpChanged) {
        const cs = await db.collection("cases").where("officeId", "==", officeId).get();
        const targets = cs.docs.filter((d) => {
          const c = d.data();
          return (c.officeName || "") !== newName || (c.corpName || "") !== newCorp;
        });
        for (let i = 0; i < targets.length; i += OFFICE_CASE_CHUNK) {
          const batch = db.batch();
          for (const d of targets.slice(i, i + OFFICE_CASE_CHUNK)) {
            const c = d.data();
            batch.update(d.ref, { officeName: newName, corpName: newCorp, updatedAt: now });
            // 事業所名が変わったときだけ記録（法人名だけの変更は記録しない）。既に新しい名前の案件（前回の続き）は記録しない
            if (nameChanged && (c.officeName || "") !== newName) {
              batch.set(db.collection("activities").doc(), {
                caseId: d.id, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
                subject: `事業所名を変更：${oldName || "（事業所名なし）"} → ${newName}（${me.name}）`,
                body: `事業所画面で事業所名を変更したため、この案件の事業所名の表示も変えました（実行者: ${me.name}）。`,
                attachmentUrls: [],
              });
            }
          }
          await batch.commit();
        }
        casesUpdated = targets.length;
      }
      // まだ出していない出荷の届け先の写しも直す（依頼済みは知らせるだけ）。事業所を書く前に行う（途中で落ちても呼び直せば続く）
      const ships = await syncOfficeShipments(om, officeId, o, { ...o, ...pBase }, me);

      const upd = { ...pBase, ...f, updatedAt: now, updatedBy: me.email };
      if (nameChanged) upd.aliases = om.buildAliases({ aliases: o.aliases, officeName: oldName }, {}, newName);
      await db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists) throw new HttpsError("not-found", "事業所が見つかりません");
        if (!cur.data().opLock || cur.data().opLock.id !== lockId) throw new HttpsError("aborted", "時間がかかりすぎたため保存を止めました。もう一度お試しください");
        tx.update(ref, { ...upd, opLock: admin.firestore.FieldValue.delete() });
      });
      return { ok: true, casesUpdated, shipmentsUpdated: ships.updated, shipmentsToCheck: ships.toCheck };
    } finally {
      await unlockOffices([officeId], lockId);
    }
  }
);

// 入力 { fromId, toId, keep:{officeName?,corpName?,address?,phone?,postalCode?: "from"|"to"} }（from が消える側・省略は "to"）
// 戻り値 { ok:true, moved:{cases,quotes,shipments,leadTokens}, toCasesRenamed, resumed }（moved はこの統合で付け替えた累計）
// 手順（途中で落ちても、同じ fromId・toId でもう一度呼べば続きから完了する。続きのときは keep を見ない）:
//   1. 作業中の印と同じトランザクション: from に mergedInto・mergeStatus:"running"・archived・mergeRunId・
//      mergeToBefore・mergeWrote、to に残す値と aliases
//   2. 残す値で to の事業所名・法人名が変わったら、to にもともとあった案件の写しも直す（元の名前は mergeLog の toCases）
//   3. officeId == fromId の cases・quotes・shipments・leadTokens を付け替え（cases は写しも）。
//      同じ書き込みで mergeLog に付け替えた ID と案件の元の名前、案件に対応記録、mergeCounts に件数を残す
//   4. from の mergeStatus:"done"
exports.mergeOffices = onCall(
  { region: "asia-northeast1", timeoutSeconds: 300, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" });
    const { fromId, toId, keep } = request.data || {};
    const om = await loadOfficeMerge();
    const c0 = om.checkMerge(null, null, fromId, toId); // ID の形・同じ ID だけ先に見る（読む前に）
    if (!c0.ok && c0.code === "invalid-argument") throw new HttpsError(c0.code, c0.error);
    const k = keep == null ? {} : keep;
    if (typeof k !== "object" || Array.isArray(k)) throw new HttpsError("invalid-argument", "残す値の指定（keep）の形が正しくありません");
    for (const [f, side] of Object.entries(k)) {
      if (!OFFICE_EDIT_FIELDS.includes(f)) throw new HttpsError("invalid-argument", `この項目は指定できません: ${f}`);
      if (side !== "from" && side !== "to") throw new HttpsError("invalid-argument", `${f} の残す側は "from" か "to" で指定してください`);
    }

    // 件数の上限。始める前に断る
    let total = 0;
    for (const col of OFFICE_MOVE_COLLECTIONS) {
      total += (await db.collection(col).where("officeId", "==", fromId).select().get()).size;
    }
    if (total > OFFICE_MERGE_MAX_REFS) {
      throw new HttpsError("failed-precondition", `付け替える記録が多すぎます（${total}件・上限${OFFICE_MERGE_MAX_REFS}件）。管理者に相談してください`);
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    const fromRef = db.collection("offices").doc(fromId), toRef = db.collection("offices").doc(toId);
    let resumed = false;
    const { lockId } = await lockOffices([fromId, toId], "merge", me, async (d, tx) => {
      const from = d[fromId], to = d[toId];
      const chk = om.checkMerge(from, to, fromId, toId);
      if (!chk.ok) throw new HttpsError(chk.code, chk.error);
      // from へ統合する処理が途中のまま（mergedInto==fromId・running）なら、先にそちらを完了させる
      // （完了前に from を消すと、残りの案件が統合済みの from に付け替わってしまう）
      const inc = await tx.get(db.collection("offices").where("mergedInto", "==", fromId));
      if (inc.docs.some((x) => x.data().mergeStatus === "running")) {
        throw new HttpsError("failed-precondition", "この事業所へ統合する処理が途中のままです。先にそちらの統合を完了させてください");
      }
      if (chk.resume) { resumed = true; return null; } // 前回の続き（keep は見ない。残す値は前回 to に書いたもの）
      const kept = om.resolveKeep(from, to, k);
      const toUpd = { ...kept, aliases: om.buildAliases(to, from, kept.officeName), updatedAt: now, updatedBy: me.email };
      if (kept.address !== String(to.address || "").trim()) {
        // 住所を from から残すときは、from の都道府県・市区町村・番地もそろえて持ってくる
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
          mergedInto: toId, mergeStatus: "running", mergedAt: now, mergedBy: me.email, mergedByName: me.name,
          archived: true, archivedBeforeMerge: from.archived === true,
          mergeRunId: newToken(), mergeCounts: { cases: 0, quotes: 0, shipments: 0, leadTokens: 0, toCases: 0 },
          mergeToBefore: before, // 統合前の to の値（取り消しで、to が統合のあと編集されていなければ戻す）
          mergeWrote: wrote,     // 統合で to に書いた値（取り消しのとき、to が編集されたかどうかの判定に使う）
        },
      };
    });

    try {
      const [fromNow, toNow] = await Promise.all([fromRef.get(), toRef.get()]);
      const F = fromNow.data(), T = toNow.data();
      const runId = F.mergeRunId;
      if (!runId) throw new HttpsError("failed-precondition", "統合の記録（mergeRunId）がありません。管理者に相談してください");
      const fromName = F.officeName || "";
      const finalName = T.officeName || "", finalCorp = T.corpName || "";
      const logRef = () => fromRef.collection("mergeLog").doc();
      const inc = admin.firestore.FieldValue.increment;

      // 2. to の事業所名・法人名が統合で変わったら、to にもともとあった案件の写しも直す
      const before = F.mergeToBefore || {};
      if (F.mergeToBefore && ((before.officeName || "") !== finalName || (before.corpName || "") !== finalCorp)) {
        const nameChanged = (before.officeName || "") !== finalName;
        const snap = await db.collection("cases").where("officeId", "==", toId).get();
        const targets = snap.docs.filter((d) => (d.data().officeName || "") !== finalName || (d.data().corpName || "") !== finalCorp);
        for (let i = 0; i < targets.length; i += OFFICE_CASE_CHUNK) {
          const part = targets.slice(i, i + OFFICE_CASE_CHUNK);
          const batch = db.batch();
          const snaps = {};
          for (const d of part) {
            const c = d.data();
            snaps[d.id] = { officeName: c.officeName || "", corpName: c.corpName || "" };
            batch.update(d.ref, { officeName: finalName, corpName: finalCorp, updatedAt: now });
            if (nameChanged && (c.officeName || "") !== finalName) {
              batch.set(db.collection("activities").doc(), {
                caseId: d.id, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
                subject: `事業所名を変更（統合）：${c.officeName || "（事業所名なし）"} → ${finalName}（${me.name}）`,
                body: `「${fromName}」との統合で事業所名を「${finalName}」にしたため、この案件の事業所名の表示も変えました（実行者: ${me.name}）。`,
                attachmentUrls: [],
              });
            }
          }
          batch.set(logRef(), { runId, kind: "toCases", ids: part.map((d) => d.id), snapshots: snaps, at: now });
          batch.update(fromRef, { "mergeCounts.toCases": inc(part.length) });
          await batch.commit();
        }
      }

      // 3. 付け替え。統合の最中に増えた分も拾えるよう、空になるまで（最大3回）繰り返す
      for (let round = 0; round < 3; round++) {
        let movedAny = false;
        for (const col of OFFICE_MOVE_COLLECTIONS) {
          const snap = await db.collection(col).where("officeId", "==", fromId).get();
          if (snap.empty) continue;
          movedAny = true;
          const chunk = col === "cases" ? OFFICE_CASE_CHUNK : OFFICE_BATCH_LIMIT - 2;
          for (let i = 0; i < snap.docs.length; i += chunk) {
            const part = snap.docs.slice(i, i + chunk);
            const batch = db.batch();
            const log = { runId, kind: col, ids: part.map((d) => d.id), at: now };
            if (col === "cases") log.snapshots = {};
            for (const d of part) {
              if (col === "cases") {
                const c = d.data();
                log.snapshots[d.id] = { officeName: c.officeName || "", corpName: c.corpName || "" };
                batch.update(d.ref, { officeId: toId, officeName: finalName, corpName: finalCorp, updatedAt: now });
                batch.set(db.collection("activities").doc(), {
                  caseId: d.id, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
                  subject: `事業所を統合：${fromName || "（事業所名なし）"} → ${finalName}（${me.name}）`,
                  body: `重複していた事業所「${fromName}」を「${finalName}」に統合したため、この案件の事業所を付け替えました（実行者: ${me.name}）。`,
                  attachmentUrls: [],
                });
              } else {
                batch.update(d.ref, { officeId: toId }); // 発行済みの書類の宛名は変えない
              }
            }
            batch.set(logRef(), log);
            batch.update(fromRef, { [`mergeCounts.${col}`]: inc(part.length) });
            await batch.commit();
          }
        }
        if (!movedAny) break;
      }

      await fromRef.update({ mergeStatus: "done", mergeDoneAt: now });
      const counts = ((await fromRef.get()).data().mergeCounts) || {};
      const moved = {};
      for (const col of OFFICE_MOVE_COLLECTIONS) moved[col] = Number(counts[col]) || 0;
      return { ok: true, moved, toCasesRenamed: Number(counts.toCases) || 0, resumed };
    } finally {
      await unlockOffices([fromId, toId], lockId);
    }
  }
);

// 入力 { fromId }（統合で消えた側）→
// 戻り値 { ok:true, restored:{cases,quotes,shipments,leadTokens}, toRestored:boolean, toCasesRestored:N, note:string }
// mergeStatus:"done" のときだけ。mergeLog（mergeRunId の分）のうち、いまも officeId == 残す側 のものだけ from に戻す
// （統合後に別の事業所へ動かしたものは触らない）。案件の名前は mergeLog の snapshots に戻す。
// 残す側（to）の値は、統合のあと to が編集されていなければ（canRestoreTo）統合前に戻し、to の案件の名前も戻す。
// 編集されていたら to は触らず note で伝える。to の aliases から from の名前は外さない（害がないため）。
// 断る: to がさらに別の事業所へ統合されている／記録があるのに1件も戻せない（すべて別へ動いた）。
// mergeLog は消さない（あとから経緯を追えるように。次の統合は別の runId で記録する）。
exports.unmergeOffice = onCall(
  { region: "asia-northeast1", timeoutSeconds: 300, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireStaff(request, { allow: "editor" });
    const { fromId } = request.data || {};
    if (!fromId || typeof fromId !== "string") throw new HttpsError("invalid-argument", "fromId は必須です");
    const om = await loadOfficeMerge();
    const fromRef = db.collection("offices").doc(fromId);
    const pre = await fromRef.get();
    if (!pre.exists) throw new HttpsError("not-found", "事業所が見つかりません");
    if (!pre.data().mergedInto) throw new HttpsError("failed-precondition", "この事業所は統合されていません");
    const toId = String(pre.data().mergedInto);
    const toRef = db.collection("offices").doc(toId);

    const { lockId, datas } = await lockOffices([fromId, toId], "unmerge", me, (d) => {
      const f = d[fromId], t = d[toId];
      if (!f) throw new HttpsError("not-found", "事業所が見つかりません");
      if (f.mergedInto !== toId) throw new HttpsError("failed-precondition", "統合の状態が変わりました。画面を読み直してください");
      if (f.mergeStatus !== "done") {
        throw new HttpsError("failed-precondition", "統合の処理が途中です。もう一度統合を実行して完了させてから取り消してください");
      }
      if (t && t.mergedInto) {
        throw new HttpsError("failed-precondition", "統合先の事業所がさらに別の事業所に統合されています。先にそちらを取り消してください");
      }
      return null;
    });

    try {
      const from = datas[fromId], to = datas[toId];
      const runId = from.mergeRunId;
      if (!runId) throw new HttpsError("failed-precondition", "取り消しに使う統合の記録がありません（古い形式の統合です）。管理者に相談してください");
      const fromName = from.officeName || "", fromCorp = from.corpName || "";
      const toName = to ? (to.officeName || "") : "";
      const now = admin.firestore.FieldValue.serverTimestamp();

      // 記録を読む（kind ごとに ID と名前の写し）
      const logs = await fromRef.collection("mergeLog").where("runId", "==", runId).get();
      const idsOf = {}, snaps = {};
      for (const k of [...OFFICE_MOVE_COLLECTIONS, "toCases"]) { idsOf[k] = []; snaps[k] = {}; }
      for (const l of logs.docs) {
        const L = l.data();
        if (!idsOf[L.kind]) continue;
        for (const id of Array.isArray(L.ids) ? L.ids : []) if (typeof id === "string" && id) idsOf[L.kind].push(id);
        Object.assign(snaps[L.kind], L.snapshots || {});
      }
      const readOfficeIds = async (col, ids) => {
        const cur = new Map(), docs = new Map();
        for (let i = 0; i < ids.length; i += 100) {
          const got = await db.getAll(...ids.slice(i, i + 100).map((id) => db.collection(col).doc(id)));
          for (const s of got) if (s.exists) { cur.set(s.id, s.data().officeId); docs.set(s.id, s); }
        }
        return { cur, docs };
      };

      // 戻す対象を先に全部決める（1件も戻せないなら何も書かずに断る）
      const plan = {};
      let totalRefs = 0, totalBack = 0, alreadyBack = 0;
      for (const col of OFFICE_MOVE_COLLECTIONS) {
        const ids = [...new Set(idsOf[col])];
        const { cur, docs } = await readOfficeIds(col, ids);
        const back = om.pickRestorable(ids, cur, toId);
        plan[col] = { back, docs };
        totalRefs += ids.length; totalBack += back.length;
        alreadyBack += ids.filter((id) => cur.get(id) === fromId).length; // 前回の取り消しが途中で落ちた分
      }
      if (totalRefs > 0 && totalBack === 0 && alreadyBack === 0) {
        throw new HttpsError("failed-precondition", "戻せる案件・書類がありません（統合のあとに、すべて別の事業所へ動いています）。取り消しは行っていません");
      }

      const restored = {};
      for (const col of OFFICE_MOVE_COLLECTIONS) {
        const { back, docs } = plan[col];
        const chunk = col === "cases" ? OFFICE_CASE_CHUNK : OFFICE_BATCH_LIMIT;
        for (let i = 0; i < back.length; i += chunk) {
          const batch = db.batch();
          for (const id of back.slice(i, i + chunk)) {
            const ref = docs.get(id).ref;
            if (col === "cases") {
              const s = snaps.cases[id] || {};
              batch.update(ref, {
                officeId: fromId,
                officeName: typeof s.officeName === "string" ? s.officeName : fromName,
                corpName: typeof s.corpName === "string" ? s.corpName : fromCorp,
                updatedAt: now,
              });
              batch.set(db.collection("activities").doc(), {
                caseId: id, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
                subject: `事業所の統合を取り消し：${toName || "（事業所名なし）"} → ${fromName}（${me.name}）`,
                body: `事業所「${fromName}」の「${toName}」への統合を取り消したため、この案件の事業所を元に戻しました（実行者: ${me.name}）。`,
                attachmentUrls: [],
              });
            } else {
              batch.update(ref, { officeId: fromId });
            }
          }
          await batch.commit();
        }
        restored[col] = back.length;
      }

      // 残す側（to）を統合前に戻す（統合のあと編集されていないときだけ）。先に to の案件の名前、最後に to の事業所
      // （途中で落ちても、to がまだ統合で書いた値のままなので、もう一度呼べば続きを戻せる）
      // 守ること: to の事業所名・法人名を戻すときは、いま to にある案件すべて（from へ戻したものは既に動いている）の
      // 写しを、戻した事業所の値にそろえる。統合で直した案件（toCases）だけを戻すと、統合のあと別の統合（C→B）で
      // 入ってきた案件が統合の名前のまま残り、事業所と案件の名前が食い違う（2026-10-24 Codex レビュー2回目）。
      let toRestored = false, toCasesRestored = 0, note = "";
      const wrote = from.mergeWrote || null, before = from.mergeToBefore || null;
      if (to && before && om.canRestoreTo(to, wrote)) {
        const bName = before.officeName || "", bCorp = before.corpName || "";
        if (bName !== (wrote.officeName || "") || bCorp !== (wrote.corpName || "")) {
          const snap = await db.collection("cases").where("officeId", "==", toId).get();
          const backTo = snap.docs.filter((d) => (d.data().officeName || "") !== bName || (d.data().corpName || "") !== bCorp);
          for (let i = 0; i < backTo.length; i += OFFICE_CASE_CHUNK) {
            const batch = db.batch();
            for (const d of backTo.slice(i, i + OFFICE_CASE_CHUNK)) {
              const c = d.data();
              batch.update(d.ref, { officeName: bName, corpName: bCorp, updatedAt: now });
              if ((c.officeName || "") !== bName) {
                batch.set(db.collection("activities").doc(), {
                  caseId: d.id, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
                  subject: `事業所名を戻す（統合の取り消し）：${c.officeName || "（事業所名なし）"} → ${bName}（${me.name}）`,
                  body: `「${fromName}」との統合を取り消したため、この案件の事業所名の表示を統合前に戻しました（実行者: ${me.name}）。`,
                  attachmentUrls: [],
                });
              }
            }
            await batch.commit();
          }
          toCasesRestored = backTo.length;
        }
        const back = {};
        for (const f of [...OFFICE_EDIT_FIELDS, ...OFFICE_ADDR_PARTS]) back[f] = before[f] == null ? "" : before[f];
        await toRef.update({ ...back, updatedAt: now, updatedBy: me.email });
        toRestored = true;
      } else if (to) {
        note = "残す側の事業所は統合のあとに編集されているため、事業所名・住所などは統合前に戻していません";
      }

      const del = admin.firestore.FieldValue.delete();
      await fromRef.update({
        mergedInto: del, mergeStatus: del, mergedAt: del, mergedBy: del, mergedByName: del, mergeDoneAt: del,
        mergeRunId: del, mergeCounts: del, mergeToBefore: del, mergeWrote: del, archivedBeforeMerge: del,
        archived: from.archivedBeforeMerge === true ? true : del, // 統合の前から非表示だったものは非表示のまま
        unmergedAt: now, unmergedBy: me.email,
        // 取り消した統合の記録（いつ・誰が・どこへ統合していたか）。詳細は mergeLog の runId で追える
        lastUnmerge: { toId, runId, mergedAt: from.mergedAt || null, mergedBy: from.mergedBy || null, restored, toRestored },
        updatedAt: now,
      });
      return { ok: true, restored, toRestored, toCasesRestored, note };
    } finally {
      await unlockOffices([fromId, toId], lockId);
    }
  }
);

// ===== LP アクセス解析（GA4 + Search Console 日次収集） =====
// 実装は ./analytics.js（このファイルを肥大化させないため分離）
const analytics = require("./analytics");
exports.collectAnalytics = analytics.collectAnalytics;
exports.collectAnalyticsNow = analytics.collectAnalyticsNow;

// ===== 学習用テストモード：練習DB（practice）の初期化（2026-10-20）=====
// 実装は ./practice.js。練習DBにだけ書く（本番DBは読み取りのみ）。
const practice = require("./practice");
exports.resetPractice = practice.resetPractice;
exports.nightlyPracticeReset = practice.nightlyPracticeReset;

// ===== 毎朝の承認済みドメイン点検（2026-11-11・11/9〜11/11 のログイン不可の再発防止）=====
// 承認済みドメインは「ログインする瞬間」にしか確かめられないので、前からログインしている人の目では壊れても気づけない。
// 毎朝 8:00 JST に Identity Toolkit の config を読み、本番に必要な4件が欠けていれば Chat（PMスペース・空なら CRM）に知らせる。
// 正常なら知らせない（ログだけ）。読めなかったときも知らせる（点検が黙って止まらないように）。直すのは人（auth-domains.mjs）。
// ⚠️ デプロイ手順: fn-batch-sa に承認済みドメインの読み取り権限が要る（無いと毎朝「点検できませんでした」が届く）
//    gcloud projects add-iam-policy-binding kjk-tadakayo --member=serviceAccount:fn-batch-sa@kjk-tadakayo.iam.gserviceaccount.com --role=roles/firebaseauth.viewer
const AuthDomainWatch = require("./auth-domain-watch");
exports.dailyAuthDomainCheck = onSchedule(
  { schedule: "0 8 * * *", timeZone: "Asia/Tokyo", region: "asia-northeast1", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_BATCH },
  async () => {
    const project = process.env.GCLOUD_PROJECT || "kjk-tadakayo";
    let result;
    try {
      const client = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getClient();
      const res = await client.request({ url: `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config` });
      result = { list: AuthDomainWatch.domainsFromConfig(res.data) };
    } catch (e) {
      result = { error: e?.response?.status ? `HTTP ${e.response.status} ${e.message}` : (e?.message || String(e)) };
    }
    const text = AuthDomainWatch.alertText(result);
    if (!text) {
      console.log("dailyAuthDomainCheck: OK", result.list.length, "件");
      return;
    }
    console.error("dailyAuthDomainCheck: NG", JSON.stringify(result).slice(0, 500));
    const url = (await getWebhook("pm")) || (await getWebhook("crm"));
    if (!url) { console.error("dailyAuthDomainCheck: 通知先の Webhook がありません"); return; }
    // notifyChat は結果を見ないので、この点検だけは届いたかを確かめる（届かないまま黙って止まらないように）
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    if (!res.ok) throw new Error(`dailyAuthDomainCheck: Chat に届きませんでした HTTP ${res.status}`);
  }
);

// ===== 倉庫の画面（/warehouse）の Callable（2026-10-24 設計 docs/倉庫メニュー_設計_20261024.md §9）=====
// 倉庫の人（role "warehouse"）は Firestore を直接読み書きできない（firestore.rules の isRegistered() から除外）。
// 倉庫の画面のデータはすべてここを通す。サーバーで保管場所の権限（users.locationIds）を確かめ、
// 倉庫に要る項目だけ（projectForWarehouse の W）を返す。金額・案件ID・請求の情報は返さない。
// 判定は warehouse-rules.mjs（正本 admin/js/warehouse-rules.js）。
// 在庫の引き落としは supply.js の「発送済にする」（shipWithStock）と同じ結果にする:
//   1つのトランザクションで「依頼済のままか」「出荷元の在庫が足りるか」を確かめ、出荷を shipped に・
//   products の stock と stockByLocation.{場所} を同時に減らし・inventoryMovements に理由 "shipment"・参照番号（出荷番号）・場所を記録・
//   shippedBy*・dueRule:"net14"・認定パートナーの受注（partnerOrderId）も「出荷済」に。
// 練習モードの代役（practice-stubs.js）は第2段階（倉庫の人は練習モードを使わない）。
const WAREHOUSE_DONE_DAYS = 30;          // 「発送済」タブ・追跡番号の訂正ができる期間（発送日から）
const WAREHOUSE_DONE_STATUSES = ["shipped", "invoiced", "paid"];
const WAREHOUSE_TRACKING_MAX = 100;

// 保管場所の一覧（有効なものだけ・sort→名前の順）と既定の場所。並びと既定の選び方は
// warehouse-rules の orderLocations / defaultLocationIdOf（supply.js の defaultLocationId と同じ・2026-10-24 Codex 指摘3）
async function warehouseLocations() {
  const wr = await loadWarehouseRules();
  const snap = await db.collection("locations").get();
  const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return { all, active: wr.orderLocations(all), defaultId: wr.defaultLocationIdOf(all) };
}
function ymdDaysAgo(n) {
  return Flow.jstYmd(new Date(Date.now() - n * 86400000));
}
function warehouseShipmentId(data) {
  const { shipmentId } = data || {};
  if (!shipmentId || typeof shipmentId !== "string" || shipmentId.includes("/")) throw new HttpsError("invalid-argument", "出荷IDは必須です");
  return shipmentId;
}
function warehouseYmd(v, label) {
  if (typeof v !== "string" || Flow.jstMidnightMs(v) == null) throw new HttpsError("invalid-argument", `${label}を YYYY-MM-DD で入れてください`);
  return v;
}
function warehouseStaleMsg(cur) {
  const label = { draft: "下書き", requested: "依頼済", shipped: "発送済", invoiced: "請求済", paid: "入金済", canceled: "キャンセル" };
  return `この出荷はすでに「${label[cur.status] || cur.status || "発送済"}」です（別の人が先に操作した可能性があります）。画面を更新してください`;
}

// 入力 { locationId } → 戻り値 { location:{id,name}, locations:[{id,name}], requested:[W], done:[W], stock:[{sku,name,qty}] }
//   locationId が空なら、この人が扱える場所のうち既定の場所、無ければ並びの先頭を選んで location に返す
//   （初めて開いたとき・保存した場所が無いとき。2026-10-24 Codex 指摘1）
//   locations … この人が扱える有効な保管場所（画面の場所選択用）
//   requested … その場所の依頼済（発送・持ち出し）。予定日（持ち出しは pickupDate・発送は希望出荷日）の近い順・同じなら依頼の古い順
//   done      … その場所の直近30日の発送済・受け渡し済（発送日の新しい順）
//   stock     … その場所の商品別の台数（読み取りのみ）
//   sender    … 宛名ラベルの差出人 { name, postalCode, address, phone }（letterpack-print.js と同じ決め方・未設定なら null）。
//               その保管場所に「宛名ラベルのご依頼主」（senderName 等）があればそれを優先（2026-11-01）
exports.warehouseList = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const req = (request.data || {}).locationId;
    if (req != null && typeof req !== "string") throw new HttpsError("invalid-argument", "保管場所の指定が正しくありません");
    const wr = await loadWarehouseRules();
    const locs = await warehouseLocations();
    let locationId = req || "";
    if (!locationId) {
      const mine = locs.active.filter((l) => wr.canUseLocation(me.user, l.id));
      const pick = mine.find((l) => l.id === locs.defaultId) || mine[0];
      if (!pick) {
        throw new HttpsError(wr.isWarehouseRole(me.user) ? "permission-denied" : "not-found",
          wr.isWarehouseRole(me.user) ? "扱える保管場所が割り当てられていません。管理者に依頼してください" : "保管場所が登録されていません");
      }
      locationId = pick.id;
    }
    await assertWarehouseLocation(me, locationId);
    const loc = locs.active.find((l) => l.id === locationId);
    if (!loc) throw new HttpsError("not-found", "保管場所が見つかりません（停止中の可能性があります）");
    // 物の出荷が無い出荷（伴走支援費だけ・noGoods）は倉庫を通らないので、どの倉庫の一覧にも出さない（2026-11-28）
    const atLoc = (s) => s.fulfillment !== "direct" && !s.noGoods && (s.originLocationId || locs.defaultId) === locationId;

    // 発送の5段（2026-11-12）: 各出荷に段（step）と、入荷待ちなら在庫がそろったか（stockReady）を足す。並びは納品希望日の早い順
    const ss = await ShipSteps.loadShipSteps();
    _settingsCache = null;
    const finalConfirm = ss.finalConfirmOn(await getSettings());
    const prodSnap = await db.collection("products").get();
    const productsBySku = Object.fromEntries(prodSnap.docs.map((d) => [d.id, d.data() || {}]));
    const reqSnap = await db.collection("shipments").where("status", "==", "requested").get();
    const requested = ss.sortByDesired(reqSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((s) => wr.warehouseActionable(s, locationId, locs.defaultId)))
      .map((s) => {
        const step = ss.stepOf(s, { finalConfirm });
        return {
          ...wr.projectForWarehouse(s), step,
          stockReady: step === "wait" ? wr.stockShortage(s.items, productsBySku, locationId).length === 0 : false,
        };
      });
    // キャンセルリスト（直近30日にキャンセルした、この場所の出荷）。キャンセルの日時で絞る
    const sinceMs = Date.now() - WAREHOUSE_DONE_DAYS * 86400000;
    const canSnap = await db.collection("shipments").where("status", "==", "canceled").get();
    const canceled = canSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((s) => atLoc(s) && s.canceledAt && typeof s.canceledAt.toMillis === "function" && s.canceledAt.toMillis() >= sinceMs)
      .map((s) => ({ ...wr.projectForWarehouse(s), step: "canceled" }))
      .sort((a, b) => String(b.canceledAt || "").localeCompare(String(a.canceledAt || "")));

    // 発送日（YYYY-MM-DD の文字列）の範囲だけで引き、状態・場所は手元で絞る（複合インデックスを増やさない）
    const since = ymdDaysAgo(WAREHOUSE_DONE_DAYS);
    const doneSnap = await db.collection("shipments").where("shipDate", ">=", since).get();
    const done = doneSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((s) => WAREHOUSE_DONE_STATUSES.includes(wr.shipStatusOf(s)) && atLoc(s)) // 状態が未設定の古い出荷は発送済
      .map((s) => ({ ...wr.projectForWarehouse(s), step: "done" }))
      .sort((a, b) => b.shipDate.localeCompare(a.shipDate) || b.soNumber.localeCompare(a.soNumber));

    const stock = prodSnap.docs
      .map((d) => {
        const p = d.data() || {};
        const qty = Number((p.stockByLocation || {})[locationId]) || 0;
        return { sku: d.id, name: String(p.name || d.id), qty, active: p.active !== false };
      })
      .filter((p) => p.active || p.qty !== 0)
      .map(({ sku, name, qty }) => ({ sku, name, qty }))
      .sort((a, b) => a.sku.localeCompare(b.sku));

    _settingsCache = null; // 設定画面で差出人を直した直後でも最新を使う
    const sender = wr.senderForLabel(await getSettings(), loc); // 保管場所にご依頼主があれば優先（2026-11-01）
    return {
      sender,
      location: { id: loc.id, name: String(loc.name || "") },
      locations: locs.active.filter((l) => wr.canUseLocation(me.user, l.id)).map((l) => ({ id: l.id, name: String(l.name || "") })),
      requested, done, canceled, stock, finalConfirm,
    };
  }
);

// 依頼済 → 発送済（発送）／受け渡し済（持ち出し）の共通部分。1つのトランザクションで
// 状態（依頼済のままか）・送付方法・出荷元の場所の権限・在庫を確かめてから、出荷と在庫と記録を書く。
// mode: "ship" | "pickup"。extra は出荷に足す項目（発送日・追跡番号・受け渡しの記録など）
async function warehouseComplete(me, shipmentId, mode, extra) {
  const wr = await loadWarehouseRules();
  const ss = await ShipSteps.loadShipSteps();
  const os = await loadOrderShip();
  _settingsCache = null;
  const fc = ss.finalConfirmOn(await getSettings()); // 依頼者の最終確認を行う設定か（2026-11-12 送3）
  const locs = await warehouseLocations();
  const nameOf = (id) => ((locs.all.find((l) => l.id === id) || {}).name) || "";
  const ref = db.collection("shipments").doc(shipmentId);
  const now = admin.firestore.FieldValue.serverTimestamp();
  let moved = 0, orderNote = "", orderRef = "";
  await db.runTransaction(async (tx) => {
    moved = 0; orderNote = ""; orderRef = ""; // トランザクションは再試行されることがあるので、毎回ここで初期化
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "この出荷は削除されています。画面を更新してください");
    const cur = snap.data();
    if (cur.status !== "requested") throw new HttpsError("failed-precondition", warehouseStaleMsg(cur));
    if (cur.fulfillment === "direct") throw new HttpsError("failed-precondition", "直送（AB Circleから直接）の出荷は倉庫で扱いません");
    const dm = wr.deliveryModeOf(cur);
    if (dm !== mode) {
      throw new HttpsError("failed-precondition", dm === "pickup"
        ? "この出荷は持ち出しです。「受け渡し済にする」を使ってください"
        : "この出荷は発送です。「発送済にする」を使ってください");
    }
    const locId = cur.originLocationId || locs.defaultId;
    if (!wr.canUseLocation(me.user, locId)) throw new HttpsError("permission-denied", "この保管場所の出荷を扱う権限がありません");
    // 発送の5段（2026-11-12）: 発送済・受け渡し済にできるのは「発送準備」の段だけ（受付で発送可・依頼者の最終確認が済んだもの。持ち出しは受付を省く）
    if (!ss.canComplete(cur, { finalConfirm: fc })) throw new HttpsError("failed-precondition", ss.completeBlockedText(cur, { finalConfirm: fc }));
    // 在庫は最新の明細（cur.items）で引く。読み取りは書き込みより前にまとめて済ませる（Firestore トランザクションの決まり）
    const skus = [...new Set((Array.isArray(cur.items) ? cur.items : [])
      .filter((i) => i && !i.nonStock && i.sku && Number(i.qty) > 0).map((i) => String(i.sku)))];
    const productsBySku = {};
    for (const sku of skus) {
      const p = await tx.get(db.collection("products").doc(sku));
      if (p.exists) productsBySku[sku] = p.data(); // 商品マスタに無い明細は在庫を動かさない（supply.js の stockItems と同じ）
    }
    if (skus.length && Object.keys(productsBySku).length && !locId) {
      throw new HttpsError("failed-precondition", "出荷元の保管場所が決まっていません。スタッフに確認してください");
    }
    const short = wr.stockShortage(cur.items, productsBySku, locId);
    if (short.length) {
      throw new HttpsError("failed-precondition", `在庫不足: ${short.map((x) => `${x.name}（${nameOf(locId)} ${x.have} / 出荷 ${x.need}）`).join("、")}。入荷を登録するか、スタッフに連絡してください`);
    }
    const need = {};
    for (const i of cur.items || []) {
      if (!i || i.nonStock || !productsBySku[String(i.sku)]) continue;
      need[i.sku] = (need[i.sku] || 0) + (Number(i.qty) || 0);
    }
    const moveSkus = Object.keys(need).filter((k) => need[k] > 0);
    const po = cur.partnerOrderId ? await tx.get(db.collection("partnerOrders").doc(String(cur.partnerOrderId))) : null;
    // 受注を「出荷済」にするのは受付済・受注確定のときだけ（order-ship-rules の orderOnWarehouseDone・2026-11-15）。
    // キャンセル済みの受注は書き換えない。物はもう出ているので発送の完了は止めず、出荷に partnerOrderNote を残す
    const poAct = po && po.exists ? os.orderOnWarehouseDone(po.data()) : { action: "keep", note: "" };
    orderNote = poAct.note; orderRef = String(cur.partnerOrderId || "");
    tx.update(ref, {
      status: "shipped", confirmedAt: now,
      ...(moveSkus.length ? { originLocationId: locId, originLocationName: nameOf(locId) } : {}),
      shippedBy: me.name, shippedByEmail: me.email, shippedAt: now, dueRule: "net14", // supply.js shippedStampPatch と同じ
      warehouseIssue: admin.firestore.FieldValue.delete(), // 倉庫からの差し戻しは、発送済・受け渡し済にしたら消す（§9.3）
      ...(poAct.note ? { partnerOrderNote: poAct.note } : {}),
      ...extra,
      updatedAt: now,
    });
    for (const sku of moveSkus) {
      const patch = { stock: admin.firestore.FieldValue.increment(-need[sku]) }; // supply.js stockPatch と同じ（合計と場所の内訳を同時に）
      if (locId) patch[`stockByLocation.${locId}`] = admin.firestore.FieldValue.increment(-need[sku]);
      tx.update(db.collection("products").doc(sku), patch);
      tx.set(db.collection("inventoryMovements").doc(), { // supply.js movement() と同じ形
        sku, delta: -need[sku], reason: "shipment", refNo: cur.soNumber || "", locationId: locId || "", locationName: nameOf(locId),
        createdAt: now, userName: me.name,
      });
      moved++;
    }
    if (po && po.exists && poAct.action === "set") tx.update(po.ref, { status: "shipped", updatedAt: now });
  });
  if (orderNote) console.warn(`warehouseComplete: 出荷 ${shipmentId}（受注 ${orderRef}）: ${orderNote}`);
  return moved;
}

// 入力 { shipmentId, shipDate, trackingNumber?, letterPackType? } → { ok:true }
// 発送の依頼済 → 発送済。在庫を出荷元から引く（足りなければ止める）。出荷指示は投稿しない（依頼のときに投稿済み）
exports.warehouseShip = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const data = request.data || {};
    const shipmentId = warehouseShipmentId(data);
    const shipDate = warehouseYmd(data.shipDate, "発送日");
    const { trackingNumber, letterPackType, packType } = data;
    if (trackingNumber != null && typeof trackingNumber !== "string") throw new HttpsError("invalid-argument", "追跡番号の形が正しくありません");
    const tn = String(trackingNumber || "").trim();
    if (tn.length > WAREHOUSE_TRACKING_MAX) throw new HttpsError("invalid-argument", `追跡番号は${WAREHOUSE_TRACKING_MAX}字以内で入れてください`);
    if (letterPackType != null && letterPackType !== "" && letterPackType !== "light" && letterPackType !== "plus") {
      throw new HttpsError("invalid-argument", "レターパックの種類が正しくありません");
    }
    // 梱包の種別（2026-11-12 送4）: plus＝レターパックプラス／light＝ライト／yupack＝ゆうパック（元払い）。
    // レターパックのときは letterPackType も同じ値にそろえる（宛名印刷・送付状が letterPackType を読むため）
    if (packType != null && packType !== "" && !["plus", "light", "yupack"].includes(packType)) {
      throw new HttpsError("invalid-argument", "梱包の種別が正しくありません");
    }
    const lp = packType === "plus" || packType === "light" ? packType : (letterPackType === "light" || letterPackType === "plus" ? letterPackType : "");
    await warehouseComplete(me, shipmentId, "ship", {
      shipDate,
      ...(lp ? { letterPackType: lp } : {}), // supply.js letterPackPatch と同じ
      ...(packType ? { packType } : lp ? { packType: lp } : {}),
      ...(tn ? { trackingNumber: tn } : {}),
    });
    // 発送完了の知らせ（依頼者へメンション＋案件の対応記録・2026-11-12 送5）。失敗しても発送済の記録は残す
    let done = { notified: false };
    try { done = await ShipSteps.notifyShipDone(shipmentId, me); } catch (e) { console.warn("warehouseShip notifyShipDone:", e.message); }
    return { ok: true, notified: !!done.notified };
  }
);

// 入力 { shipmentId, date } → { ok:true }
// 持ち出しの依頼済 → 受け渡し済（状態は shipped＝発送済と同じ扱い）。在庫はここで出荷元から引く（§5.5 A）
exports.warehouseHandover = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const data = request.data || {};
    const shipmentId = warehouseShipmentId(data);
    const date = warehouseYmd(data.date, "受け渡した日");
    const now = admin.firestore.FieldValue.serverTimestamp();
    await warehouseComplete(me, shipmentId, "pickup", {
      shipDate: date, handedOverAt: now, handedOverByEmail: me.email, handedOverByName: me.name,
    });
    let done = { notified: false };
    try { done = await ShipSteps.notifyShipDone(shipmentId, me); } catch (e) { console.warn("warehouseHandover notifyShipDone:", e.message); }
    return { ok: true, notified: !!done.notified };
  }
);

// 入力 { shipmentId, reason, note } → { ok:true, notified:boolean }
// 「出荷できない」: warehouseIssue を記録（状態は依頼済のまま）し、依頼した人（requestedByEmail）へ出荷指示と同じ投稿先でメンションする。
// すでに差し戻し中（warehouseIssue がある）の出荷には重ねない（スタッフが依頼を取り消す・依頼し直すと消える）。
// notified … Chat へ投稿できたか（投稿先が未設定・停止中・失敗なら false。記録は残る）
exports.warehouseReject = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const data = request.data || {};
    const shipmentId = warehouseShipmentId(data);
    const wr = await loadWarehouseRules();
    const v = wr.validateIssue({ reason: data.reason, note: data.note });
    if (!v.ok) throw new HttpsError("invalid-argument", v.error);
    const locs = await warehouseLocations();
    const ref = db.collection("shipments").doc(shipmentId);
    const now = admin.firestore.FieldValue.serverTimestamp();
    let s, locId;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "この出荷は削除されています。画面を更新してください");
      const cur = snap.data();
      if (cur.status !== "requested") throw new HttpsError("failed-precondition", warehouseStaleMsg(cur));
      if (cur.fulfillment === "direct") throw new HttpsError("failed-precondition", "直送（AB Circleから直接）の出荷は倉庫で扱いません");
      locId = cur.originLocationId || locs.defaultId;
      if (!wr.canUseLocation(me.user, locId)) throw new HttpsError("permission-denied", "この保管場所の出荷を扱う権限がありません");
      if (cur.warehouseIssue) throw new HttpsError("failed-precondition", "この出荷はすでに「出荷できない」を連絡済みです（スタッフの対応を待っています）");
      tx.update(ref, {
        warehouseIssue: { reason: v.reason, note: v.note, at: now, byEmail: me.email, byName: me.name },
        updatedAt: now,
      });
      s = cur;
    });

    const label = wr.ISSUE_REASONS[v.reason];
    const locName = ((locs.all.find((l) => l.id === locId) || {}).name) || s.originLocationName || "";
    // 案件にひも付く出荷は対応記録にも残す（Chat は流れるため）
    if (s.caseId) {
      try {
        await db.collection("activities").add({
          caseId: s.caseId, type: "memo", occurredAt: now, userId: me.uid, userName: me.name,
          subject: `倉庫から：出荷できない（${label}）（${s.soNumber || ""}）`,
          body: `倉庫（${locName}）の${me.name}さんから、出荷 ${s.soNumber || ""} を出荷できないと連絡がありました。\n理由: ${label}${v.note ? `\nメモ: ${v.note}` : ""}`,
          attachmentUrls: [],
        });
      } catch (e) { console.warn("warehouseReject activity failed:", e.message); }
    }

    _settingsCache = null; // 設定画面で直した直後でも最新の投稿先を使う
    const url = await getWebhook("shipping");
    if (!url) return { ok: true, notified: false };
    try {
      const mention = await chatMentionFor(s.requestedByEmail, s.requestedBy);
      const crmUrl = `${CRM_BASE_URL}/supply.html?tab=shipments&so=${encodeURIComponent(s.soNumber || "")}`;
      const text = [
        `⚠️ 倉庫から：出荷できません — ${s.soNumber || shipmentId} ${s.officeName || ""}`,
        `${mention} 依頼いただいた出荷を、倉庫で出せませんでした。内容を確認して、依頼を取り消すか依頼し直してください。`,
        `■ 理由: ${label}`,
        ...(v.note ? [`■ メモ: ${v.note.replace(/\n/g, " ／ ")}`] : []),
        `■ 送付方法: ${wr.DELIVERY_MODES[wr.deliveryModeOf(s)]}`,
        ...(locName ? [`■ 保管場所: ${locName}`] : []),
        `■ 連絡した人: ${me.name}`,
        `👉 CRMの出荷: ${crmUrl}`,
        `🏬 倉庫の画面: ${WAREHOUSE_URL}`,
      ].join("\n");
      await postChatCard(url, { text });
      return { ok: true, notified: true };
    } catch (e) {
      const msg = String(e.message || e).replace(/https?:\/\/\S+/g, "(URL)").slice(0, 200);
      console.error("warehouseReject chat failed:", msg);
      return { ok: true, notified: false };
    }
  }
);

// 入力 { shipmentId, trackingNumber } → { ok:true }
// 直近30日（発送日から）の発送済（発送のみ・持ち出しには追跡番号が無い）の追跡番号だけ直す。空にもできる
exports.warehouseFixTracking = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const data = request.data || {};
    const shipmentId = warehouseShipmentId(data);
    if (typeof data.trackingNumber !== "string") throw new HttpsError("invalid-argument", "追跡番号を入れてください");
    const tn = data.trackingNumber.trim();
    if (tn.length > WAREHOUSE_TRACKING_MAX) throw new HttpsError("invalid-argument", `追跡番号は${WAREHOUSE_TRACKING_MAX}字以内で入れてください`);
    const wr = await loadWarehouseRules();
    const locs = await warehouseLocations();
    const ref = db.collection("shipments").doc(shipmentId);
    const now = admin.firestore.FieldValue.serverTimestamp();
    const since = ymdDaysAgo(WAREHOUSE_DONE_DAYS);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "この出荷は削除されています。画面を更新してください");
      const cur = snap.data();
      if (!WAREHOUSE_DONE_STATUSES.includes(wr.shipStatusOf(cur))) throw new HttpsError("failed-precondition", "発送済の出荷だけ追跡番号を直せます");
      if (wr.deliveryModeOf(cur) !== "ship") throw new HttpsError("failed-precondition", "持ち出しの出荷には追跡番号がありません");
      if (cur.fulfillment === "direct") throw new HttpsError("failed-precondition", "直送（AB Circleから直接）の出荷は倉庫で扱いません");
      if (!(typeof cur.shipDate === "string" && cur.shipDate >= since)) {
        throw new HttpsError("failed-precondition", `追跡番号を直せるのは発送日から${WAREHOUSE_DONE_DAYS}日以内の出荷だけです。スタッフに連絡してください`);
      }
      const locId = cur.originLocationId || locs.defaultId;
      if (!wr.canUseLocation(me.user, locId)) throw new HttpsError("permission-denied", "この保管場所の出荷を扱う権限がありません");
      tx.update(ref, {
        trackingNumber: tn, trackingFixedAt: now, trackingFixedByEmail: me.email, trackingFixedByName: me.name, updatedAt: now,
      });
    });
    return { ok: true };
  }
);

// 入力 { shipmentId, confirmed:boolean } → { ok:true }
// 倉庫の「一覧」タブの「確認済み」。依頼済（requested）の出荷だけ。外すと確認した日時・人を消す。
// 発送済にした直後と競合したら（状態が requested でなくなっていたら）上書きせず失敗させる（トランザクションで状態を確かめる）
exports.warehouseConfirm = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const data = request.data || {};
    const shipmentId = warehouseShipmentId(data);
    if (typeof data.confirmed !== "boolean") throw new HttpsError("invalid-argument", "確認済みのオン・オフを指定してください");
    const wr = await loadWarehouseRules();
    const locs = await warehouseLocations();
    const ref = db.collection("shipments").doc(shipmentId);
    const now = admin.firestore.FieldValue.serverTimestamp();
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "この出荷は削除されています。画面を更新してください");
      const cur = snap.data();
      if (cur.status !== "requested") throw new HttpsError("failed-precondition", warehouseStaleMsg(cur));
      if (cur.fulfillment === "direct") throw new HttpsError("failed-precondition", "直送（AB Circleから直接）の出荷は倉庫で扱いません");
      const locId = cur.originLocationId || locs.defaultId;
      if (!wr.canUseLocation(me.user, locId)) throw new HttpsError("permission-denied", "この保管場所の出荷を扱う権限がありません");
      tx.update(ref, data.confirmed
        ? { warehouseConfirmedAt: now, warehouseConfirmedBy: me.name, updatedAt: now }
        : { warehouseConfirmedAt: admin.firestore.FieldValue.delete(), warehouseConfirmedBy: admin.firestore.FieldValue.delete(), updatedAt: now });
    });
    return { ok: true };
  }
);

// 入力 { shipmentId, note:string } → { ok:true }
// 倉庫用の備考（「まとめて発送」など）。依頼済・発送済どちらでも書ける（同じ保管場所の出荷だけ）。空文字で消す。500字まで
exports.warehouseSetNote = onCall(
  { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
  async (request) => {
    const me = await requireWarehouse(request); // 認可を最初に（入力を見る前に）
    const data = request.data || {};
    const shipmentId = warehouseShipmentId(data);
    const wr = await loadWarehouseRules();
    const v = wr.validateWarehouseNote(data.note);
    if (!v.ok) throw new HttpsError("invalid-argument", v.error);
    const locs = await warehouseLocations();
    const ref = db.collection("shipments").doc(shipmentId);
    const now = admin.firestore.FieldValue.serverTimestamp();
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "この出荷は削除されています。画面を更新してください");
      const cur = snap.data();
      const st = wr.shipStatusOf(cur);
      if (st !== "requested" && !WAREHOUSE_DONE_STATUSES.includes(st)) throw new HttpsError("failed-precondition", warehouseStaleMsg(cur));
      if (cur.fulfillment === "direct") throw new HttpsError("failed-precondition", "直送（AB Circleから直接）の出荷は倉庫で扱いません");
      const locId = cur.originLocationId || locs.defaultId;
      if (!wr.canUseLocation(me.user, locId)) throw new HttpsError("permission-denied", "この保管場所の出荷を扱う権限がありません");
      tx.update(ref, { warehouseNote: v.note ? v.note : admin.firestore.FieldValue.delete(), updatedAt: now });
    });
    return { ok: true };
  }
);

// ===== トレーナー認定（条件のチェック・合格・特別裁量・取り消し・トレーナーコース・2026-11-12）=====
// 実装は ./trainer.js（判定は trainer-rules.mjs・正本 admin/js/trainer-rules.js）。このファイルには結線だけを置く。
const trainer = require("./trainer");
exports.trainerSaveCriteria = trainer.trainerSaveCriteria;
exports.trainerRecordTalk = trainer.trainerRecordTalk;
exports.trainerCourseSubmit = trainer.trainerCourseSubmit;
exports.trainerCertify = trainer.trainerCertify;
exports.trainerRevoke = trainer.trainerRevoke;
exports.trainerAssign = trainer.trainerAssign;
exports.trainerMyAssignment = trainer.trainerMyAssignment;
// ===== カードリーダーの発送の5段（依頼 → 受付 → 確認 → 発送準備 → 発送完了・2026-11-12）=====
// 本体は functions/ship-steps.js（判定は ship-steps-rules.mjs＝正本 admin/js/ship-steps-rules.js のコピー）。
// notifyShipment（依頼の必須項目の確認・短い文面）と warehouseShip / warehouseHandover（発送準備の段だけ・発送完了の知らせ）からも使う。
const ShipSteps = require("./ship-steps")({
  db, admin, requireWarehouse, requireStaff, getWebhook, getSettings,
  clearSettingsCache: () => { _settingsCache = null; },
  postChatCard, chatMentionFor, regionOfShipment, loadWarehouseRules, warehouseLocations, CRM_BASE_URL, SA_BATCH,
});
exports.warehouseAccept = ShipSteps.warehouseAccept;
exports.shipStepDone = ShipSteps.shipStepDone;

// ---- 役目を終えた記録の自動削除（2026-11-19・セキュリティ点検の残件。仕様は functions/data-purge.js・§C20） ----
// 毎日 03:30（JST）。appConfig/dataPurge.enabled が true のときだけ消す。それ以外は「数えるだけ」で何も消さない（ログに件数）。
// 消す対象: leadTokens（期限＋7日）／_notifyLog（90日）／_rateLimit（その日の終わり＋7日を過ぎたもの）／署名のない承諾書の依頼（180日）。署名済みは消さない。
const DataPurge = require("./data-purge");
exports.purgeExpiredData = onSchedule(
  { schedule: "30 3 * * *", timeZone: "Asia/Tokyo", region: "asia-northeast1", serviceAccount: SA_BATCH, timeoutSeconds: 540 },
  async () => {
    let enabled = false;
    try {
      const cfg = await db.collection("appConfig").doc("dataPurge").get();
      enabled = DataPurge.isEnabled(cfg);
    } catch (e) {
      console.error("purgeExpiredData: 設定を読めなかったので、消さずに数えるだけにします", maskUrl(e));
    }
    const out = await DataPurge.purgeExpired(db, { now: Date.now(), dryRun: !enabled });
    console.log("purgeExpiredData", JSON.stringify({ mode: enabled ? "delete" : "count-only", results: out.results }));
    if (out.results.some((r) => r.error)) console.error("purgeExpiredData: 一部のコレクションで失敗しました", JSON.stringify(out.results.filter((r) => r.error)));
  }
);

// ===== 標準額より安い伴走支援費の出荷の見張り（2026-12-12 決定19・ズレ一覧 R3・CRM改良 2-1b）=====
// 止めない（画面の belowStandardCheck が今まで通り止める）。「確認待ち」の状態も足さない。
// 管理者以外の職員が任意の伴走支援費の行を標準額より安くして保存したら、_belowStandardLog に記録し、管理者に Chat で知らせる
// （PM の投稿先。空・停止なら CRM 通知の投稿先＝dailyAuthDomainCheck と同じ。同じ出荷・同じ金額なら1回）。
// 本体と判定は functions/below-standard-watch.js（判定は manual-support-fee.mjs＝正本 admin/js/manual-support-fee.js のコピー）。
// 書いた人が分かる onDocumentWrittenWithAuthContext。Functions（Admin SDK）自身・管理者の書き込みは見ない。
// 書いた人のメールは Auth の uid から引く（fn-batch-sa に roles/firebaseauth.viewer が要る＝dailyAuthDomainCheck と同じ権限）。
// 本番の (default) データベースだけ（練習DB の出荷では動かない）。⚠️ region は onCaseAssigned の注記と同じく Firestore のロケーションに合わせる。
const { onDocumentWrittenWithAuthContext } = require("firebase-functions/v2/firestore");
const BelowStandardWatch = require("./below-standard-watch")({
  db, admin, getWebhook, postChatText, maskUrl,
  authEmailOf: async (uid) => (await admin.auth().getUser(uid)).email || "",
});
exports.onShipmentBelowStandard = onDocumentWrittenWithAuthContext(
  { document: "shipments/{shipId}", database: "(default)", region: "asia-northeast1", secrets: [CHAT_WEBHOOK_URL], serviceAccount: SA_BATCH },
  (event) => BelowStandardWatch.handleShipmentWrite(event)
);

// ===== 独り立ちバッジ → ロールをスタッフに（2026-12-13 計画書の決定30・ズレ一覧 P4・CRM改良 2-4b）=====
// 本番の supportBadges に記録が作られたら、その人が有効な練習生ならスタッフに変え、どのバッジで変わったかを users に残す。
// 名簿のスタッフ（トレーナー）は users を書けないので、サーバーが代わりに変える。作った人がいまの名簿にいなければ変えない。本体と判定は functions/badge-role-watch.js。
// 一時的な失敗は再試行（retry: true・何度呼ばれても同じ結果）。⚠️ 出す順番: この関数を先に出してから Hosting（画面は「自動で変わる」と書くため）。
// 本番の (default) データベースだけ（練習DB のバッジでは動かない）。⚠️ region は onCaseAssigned の注記と同じく Firestore のロケーションに合わせる。
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const BadgeRoleWatch = require("./badge-role-watch")({ db, admin });
exports.onSupportBadgeCreated = onDocumentCreated(
  { document: "supportBadges/{badgeId}", database: "(default)", region: "asia-northeast1", serviceAccount: SA_BATCH, retry: true },
  (event) => BadgeRoleWatch.handleBadgeCreated(event)
);

// ===== 伴走実績・報酬（2026-12-14 第3段・第4段）=====
// getRewardReport（管理者は全員分・それ以外は自分の分だけ）／ closeRewardMonth・reopenRewardMonth（管理者だけ・月の締めと取り消し）。
// 本体は functions/reward.js（数え方は reward-core.mjs＝正本 admin/js/reward-core.js のコピー）。締めの置き場 rewardClosings は Functions だけが読み書きする（firestore.rules）。
// ⚠️ 出す順番: この関数を先に出してから Hosting（画面が呼ぶため）。索引の追加は要らない（日付の文字列の範囲検索だけ）。
const Reward = require("./reward")({ db, admin, requireStaff, SA_BATCH });
exports.getRewardReport = Reward.getRewardReport;
exports.closeRewardMonth = Reward.closeRewardMonth;
exports.reopenRewardMonth = Reward.reopenRewardMonth;
// 報酬の請求の記録（2027-01-01）。請求済みにする・ロック・取り消し（管理者だけ）。本体は functions/reward-claim.js
const RewardClaim = require("./reward-claim")({ db, admin, requireStaff, SA_BATCH, ...Reward.internals });
exports.getRewardClaims = RewardClaim.getRewardClaims;
exports.markRewardClaimed = RewardClaim.markRewardClaimed;
exports.cancelRewardClaim = RewardClaim.cancelRewardClaim;
exports.markRewardPaid = RewardClaim.markRewardPaid;
exports.undoRewardPaid = RewardClaim.undoRewardPaid;

// ===== 振り分けた人を変える（2026-12-21 提案「担当の並びと振り分けの表示・変更・締め後のロック」決定3・4）=====
// setCaseTriage（管理者と、その案件の県の振り分け担当だけ。完了月を締めたあとは管理者だけ・理由つき）。本体は functions/triage-edit.js。
// 県の決め方は受付通知と同じ prefectureOfOffice（事業所の都道府県 → 事業所の住所 → 案件の住所）。
// ⚠️ 出す順番: この関数を先に出してから Hosting（案件の画面が呼ぶため）。索引の追加は要らない（shipments の caseId の等号だけ）。
const TriageEdit = require("./triage-edit")({ db, admin, requireStaff, prefectureOfOffice, userDocByEmail, SA_BATCH });
exports.setCaseTriage = TriageEdit.setCaseTriage;
