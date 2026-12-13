// LP（index.html）の問い合わせ webhookLpInquiry の入力の確かめ方（2026-12-13 画面の改良 第3弾 P1）。
// 純粋関数のみ（Firestore に触れない）。テスト: node scripts/test-lp-inquiry-rules.mjs
//
// ・都道府県は必須。画面（select required）だけでなくサーバーでも空を断る（実例 #536・全項目空の送信）。
// ・サービス種別は必須。見積もりフォーム（mitsumori.html）と同じ表（service-type-plan.js）の選択肢から、
//   コード（serviceCode）と名称（serviceType）が送られてくる。表に無いものは断る。
//   古い LP のページ（種別の欄が無い）から届いたときは、LP_LEGACY_CLOSE_DATE の前日までは種別なしで受ける
//   （案件の事業種別は空のまま）。その日以降は断る。見積もりの MITSUMORI_LEGACY_CLOSE_DATE と同じ型。
const ServiceTypePlan = require("./service-type-plan");

// 種別なし（古い LP のページ）を断り始める日（JST の日付・この日を含めて以降は 400）。
// 既定は 2026-12-21（本番反映のおよそ1週間後の目安）。appConfig/settings.lpLegacyCloseDate（"YYYY-MM-DD"）があればそちらを使う
// （延ばす・早める・"" や不正な値で既定に戻る）。閉じるのをやめたいときは遠い日付（例 "2099-12-31"）を入れる。
const LP_LEGACY_CLOSE_DATE = "2026-12-21";
// 実在する日付か（"2026-13-45" や "2026-02-30" は不正→既定に戻る）
function isRealDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function lpLegacyCloseDateOf(settings) {
  const v = settings && typeof settings.lpLegacyCloseDate === "string" ? settings.lpLegacyCloseDate.trim() : "";
  return isRealDate(v) ? v : LP_LEGACY_CLOSE_DATE;
}

// 47都道府県（LP の選択肢と同じ。admin/js/area.js の PREFECTURES と同じ並び）
const PREFECTURES = [
  "北海道",
  "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県",
  "三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県",
  "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県",
  "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
];
function isLpLegacyClosed(settings, nowMs = Date.now()) {
  const todayJst = new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10);
  return todayJst >= lpLegacyCloseDateOf(settings);
}

const MSG_NO_PREFECTURE = "都道府県が入っていません。ページを開き直してから、もう一度送ってください。";
const MSG_BAD_PREFECTURE = "都道府県が正しくありません。ページを開き直してから、もう一度送ってください。";
const MSG_NO_SERVICE = "サービス種別の指定がありません。ページを開き直してから、もう一度送ってください。";
const MSG_BAD_SERVICE = "サービス種別が、対象サービスの一覧にありません。ページを開き直してから、もう一度送ってください。";

/**
 * LP の問い合わせの本文を確かめる。
 * body: { prefecture, serviceCode, serviceType, ... }／opts.legacyClosed: 種別なしを断る日になっているか
 * 戻り値: { ok:true, prefecture（前後の空白を除いた値）, service, caseType, legacyNoService } または { ok:false, message }
 *   service＝表の行（種別なしなら null）／caseType＝案件の事業種別（cases.serviceType）に入れる名前（無ければ null）
 */
function validateLpInquiry(body, opts = {}) {
  const b = body && typeof body === "object" ? body : {};
  const pref = typeof b.prefecture === "string" ? b.prefecture.trim() : "";
  if (!pref) return { ok: false, message: MSG_NO_PREFECTURE };
  if (!PREFECTURES.includes(pref)) return { ok: false, message: MSG_BAD_PREFECTURE };
  const svc = ServiceTypePlan.resolveServiceType(b.serviceCode, b.serviceType);
  if (!svc.given) {
    if (opts.legacyClosed) return { ok: false, message: MSG_NO_SERVICE };
    return { ok: true, prefecture: pref, service: null, caseType: null, legacyNoService: true };
  }
  if (!svc.entry) return { ok: false, message: MSG_BAD_SERVICE };
  return { ok: true, prefecture: pref, service: svc.entry, caseType: svc.entry.caseType || null, legacyNoService: false };
}

module.exports = { PREFECTURES, isRealDate, MSG_BAD_PREFECTURE, LP_LEGACY_CLOSE_DATE, lpLegacyCloseDateOf, isLpLegacyClosed, validateLpInquiry, MSG_NO_PREFECTURE, MSG_NO_SERVICE, MSG_BAD_SERVICE };
