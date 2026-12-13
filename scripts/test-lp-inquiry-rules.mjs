// LP の問い合わせ webhookLpInquiry の入力の確かめ方（functions/lp-inquiry-rules.js・2026-12-13 画面の改良 第3弾 P1）のテスト。
//   ・都道府県の空は断る（実例 #536）／サービス種別は見積もりと同じ表で検証／古い LP（種別なし）は閉じる日まで受ける
//   ・index.html が表から選択肢を描き、必須・ヒント・コードと名称の送信・サーバーの断りの表示を持つ（静的検査）
// node scripts/test-lp-inquiry-rules.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { SERVICE_TYPE_NAMES } from "../admin/js/service-types.js";

const require = createRequire(import.meta.url);
const R = require("../functions/lp-inquiry-rules.js");
const STP = require("../functions/service-type-plan.js");
const rd = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8");
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ===== 都道府県 =====
for (const pf of [undefined, null, "", "   ", 13]) {
  const r = R.validateLpInquiry({ prefecture: pf, serviceCode: "11", serviceType: "訪問介護" });
  ok(!r.ok && r.message === "都道府県が入っていません。ページを開き直してから、もう一度送ってください。", `都道府県が空は断る: ${JSON.stringify(pf)}`);
}
ok(!R.validateLpInquiry({}).ok && !R.validateLpInquiry(null).ok && !R.validateLpInquiry(undefined).ok, "空の本文・null は断る（落ちない）");
eq(R.validateLpInquiry({ prefecture: "" }, { legacyClosed: true }).message, R.MSG_NO_PREFECTURE, "都道府県の確かめを先にする（種別も空でも都道府県の文）");

// ===== サービス種別 =====
{
  const r = R.validateLpInquiry({ prefecture: "東京都", serviceCode: "11", serviceType: "訪問介護" });
  ok(r.ok && r.caseType === "訪問介護" && r.service.code === "11" && r.legacyNoService === false, "コード＋名称の両方");
  const c = R.validateLpInquiry({ prefecture: "東京都", serviceCode: "15" });
  ok(c.ok && c.caseType === "通所介護", "コードだけでも決まる（案件の事業種別は CRM の名前）");
  const m = R.validateLpInquiry({ prefecture: "東京都", serviceType: "通所介護（デイサービス）" });
  ok(m.ok && m.service.code === "15", "選択肢の表示名でも決まる");
  const t = R.validateLpInquiry({ prefecture: "東京都", serviceCode: "59", serviceType: "特定入所者介護サービス等" });
  ok(t.ok && t.caseType === null && t.service.code === "59", "CRM の一覧に無い種別（59）は案件の事業種別を入れない（null）");
}
for (const bad of [{ serviceCode: "99" }, { serviceType: "ふしぎな種別" }, { serviceCode: "11", serviceType: "通所介護" }]) {
  const r = R.validateLpInquiry({ prefecture: "東京都", ...bad });
  ok(!r.ok && r.message === R.MSG_BAD_SERVICE, `表に無い・食い違いは断る: ${JSON.stringify(bad)}`);
}
// 表の全行が通り、案件の事業種別は CRM の SERVICE_TYPES にある名前か null
for (const t of STP.SERVICE_TYPE_PLANS) {
  const r = R.validateLpInquiry({ prefecture: "北海道", serviceCode: t.code, serviceType: t.name });
  ok(r.ok && (r.caseType === null || SERVICE_TYPE_NAMES.includes(r.caseType)), `全35種類が通る: ${t.code}`);
}

// ===== 古い LP（種別の欄なし）の猶予 =====
{
  const a = R.validateLpInquiry({ prefecture: "東京都" }, { legacyClosed: false });
  ok(a.ok && a.service === null && a.caseType === null && a.legacyNoService === true, "閉じる日の前は種別なしで受ける（案件の事業種別は空）");
  const b = R.validateLpInquiry({ prefecture: "東京都", serviceCode: "", serviceType: "  " }, { legacyClosed: true });
  ok(!b.ok && b.message === "サービス種別の指定がありません。ページを開き直してから、もう一度送ってください。", "閉じる日以降は断る");
}
eq(R.LP_LEGACY_CLOSE_DATE, "2026-12-21", "既定の閉じる日");
const jst = (iso) => Date.parse(iso) ; // UTC の瞬間
eq(R.isLpLegacyClosed({}, jst("2026-12-20T14:59:59Z")), false, "12/20 23:59:59 JST はまだ受ける");
eq(R.isLpLegacyClosed({}, jst("2026-12-20T15:00:00Z")), true, "12/21 0:00 JST から断る");
eq(R.isLpLegacyClosed({ lpLegacyCloseDate: "2099-12-31" }), false, "設定で延ばせる");
eq(R.isLpLegacyClosed({ lpLegacyCloseDate: "2020-01-01" }), true, "設定で早められる");
eq(R.lpLegacyCloseDateOf({ lpLegacyCloseDate: "12/21" }), "2026-12-21", "不正な値は既定に戻る");
eq(R.lpLegacyCloseDateOf({ lpLegacyCloseDate: "" }), "2026-12-21", "空は既定に戻る");
eq(R.lpLegacyCloseDateOf(null), "2026-12-21", "設定なしは既定");
eq(R.lpLegacyCloseDateOf({ lpLegacyCloseDate: "2027-01-15" }), "2027-01-15", "実在する日付はそのまま");
eq(R.lpLegacyCloseDateOf({ lpLegacyCloseDate: " 2027-01-15 " }), "2027-01-15", "前後の空白は除く");
for (const bad of ["2026-13-45", "2026-02-30", "2026-00-10", "2026-04-31", "2027-02-29"]) {
  eq(R.lpLegacyCloseDateOf({ lpLegacyCloseDate: bad }), "2026-12-21", `実在しない日付は既定に戻る: ${bad}`);
}
ok(R.isRealDate("2028-02-29") && !R.isRealDate("2027-02-29"), "うるう年");

// ===== 都道府県: 47件の一覧にあるものだけ・前後の空白は除く =====
eq(R.PREFECTURES.length, 47, "47都道府県");
eq(new Set(R.PREFECTURES).size, 47, "重複なし");
{
  const r = R.validateLpInquiry({ prefecture: "  東京都 ", serviceCode: "11" });
  ok(r.ok && r.prefecture === "東京都", "前後の空白を除いた値を返す");
  for (const bad of ["東京", "あああ", "Tokyo", "東京都東京都", "大阪県"]) {
    const x = R.validateLpInquiry({ prefecture: bad, serviceCode: "11" });
    ok(!x.ok && x.message === R.MSG_BAD_PREFECTURE, `一覧にない都道府県は断る: ${bad}`);
  }
  for (const pf of R.PREFECTURES) ok(R.validateLpInquiry({ prefecture: pf, serviceCode: "11" }).ok, `通る: ${pf}`);
}
{
  // LP の選択肢（index.html の都道府県の select）と同じ47件
  const html = rd("index.html");
  const sel = html.slice(html.indexOf('id="prefecture"'), html.indexOf('id="prefecture-error"'));
  const vals = [...sel.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  eq(vals, R.PREFECTURES, "index.html の選択肢と、サーバーの一覧が同じ");
}

// ===== 静的検査: LP の画面（index.html）と Functions の結線 =====
const idx = rd("index.html"), fn = rd("functions/index.js");
ok(/<script src="js\/service-type-plan\.js\?v=\w+"><\/script>/.test(idx), "LP が見積もりページと同じ表（js/service-type-plan.js）を読む");
const sel = /<select class="form-select" id="service-type"[^>]*>[\s\S]*?<\/select>/.exec(idx)[0];
ok(/\brequired\b/.test(sel), "サービス種別の選択欄は必須");
ok(!/<option value="訪問＋通所（複数）"/.test(idx) && !/<option value="特別養護老人ホーム"/.test(idx), "古い7つの直書きの選択肢は無い");
ok(/複数のサービスがある場合は、主なものを1つ選んでください。/.test(idx), "選択欄の下のヒント");
ok(/STP\.GROUPS\.map/.test(idx) && /STP\.SERVICE_TYPE_PLANS\.filter/.test(idx), "選択肢は表から描く");
ok(/serviceCode: stpEntry \? stpEntry\.code/.test(idx) && /serviceType: stpEntry \? stpEntry\.name/.test(idx), "コードと名称を別の項目で送る");
ok(/【サービス種別】\$\{serviceType\}/.test(idx), "メッセージ先頭の【サービス種別】は残す");
ok(/res\.status === 400/.test(idx) && /hook\.rejected/.test(idx) && /alert\(hook\.message/.test(idx), "サーバーが断った理由を画面に出す");
ok(/const LpRules = require\("\.\/lp-inquiry-rules"\)/.test(fn) && /LpRules\.validateLpInquiry\(body/.test(fn), "webhookLpInquiry が確かめを呼ぶ");
ok(/settings\.lpLegacyCloseDate|lpLegacyCloseDate/.test(rd("functions/lp-inquiry-rules.js")), "閉じる日は appConfig/settings.lpLegacyCloseDate で変えられる");
ok(/serviceType: lpCaseType,/.test(fn), "案件に serviceType を保存する");

console.log(`OK: test-lp-inquiry-rules（${n} 件）`);
