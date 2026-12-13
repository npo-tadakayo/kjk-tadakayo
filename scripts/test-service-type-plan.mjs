// 見積もりのサービス種別 → 助成金の区分の対応表（functions/service-type-plan.js・2026-12-04・#539）のテスト。
//   ・表の中身が交付要綱（令和8年度・介護事業所）別添の35種類・区分と一致する
//   ・公開ページ用の写し（js/service-type-plan.js）がバイト単位で同じ
//   ・CRM の事業種別の表（admin/js/service-types.js）と区分が食い違わない（＝一つの正本として扱える）
//   ・見積もりページ（mitsumori.html）が区分を事業所に選ばせず、種別を送る／完全リストを表から描く
//   ・スタッフの見積もり（quote-admin.js）が案件の事業種別からプランの既定値を出す
// node scripts/test-service-type-plan.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { SERVICE_TYPES, SERVICE_TYPE_NAMES, planOfServiceType, needsServiceTypeBeforeQuote, officeInfoMissing } from "../admin/js/service-types.js";

const require = createRequire(import.meta.url);
const STP = require("../functions/service-type-plan.js");
const Pricing = require("../functions/estimate-pricing.js");
const rd = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8");

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ===== 交付要綱 別添（令和8年度・介護事業所）と突き合わせる =====
// 06_介護情報基盤事業/介護情報基盤伴走支援/00_公式資料/助成金/R8_助成金交付要綱_介護事業所.pdf の別添から書き写した（2026-12-04）
const YOUKOU = {
  houmon: { "11": "訪問介護", "12": "訪問入浴介護", "13": "訪問看護", "14": "訪問リハビリテーション", "15": "通所介護",
    "16": "通所リハビリテーション", "21": "短期入所生活介護", "22": "短期入所療養介護（介護老人保健施設）",
    "23": "短期入所療養介護（病院等）", "2A": "短期入所療養介護（介護医療院）", "31": "居宅療養管理指導", "43": "居宅介護支援",
    "68": "小規模多機能型居宅介護（短期利用型）", "71": "夜間対応型訪問介護", "72": "認知症対応型通所介護", "73": "小規模多機能型居宅介護",
    "76": "定期巡回・随時対応型訪問介護看護", "77": "複合型サービス（看護小規模多機能型居宅介護）", "78": "地域密着型通所介護",
    "79": "複合型サービス（看護小規模多機能型居宅介護・短期利用型）" },
  kyojyu: { "27": "特定施設入居者生活介護（短期利用型）", "28": "地域密着型特定施設入居者生活介護（短期利用型）",
    "32": "認知症対応型共同生活介護", "33": "特定施設入居者生活介護", "36": "地域密着型特定施設入居者生活介護",
    "38": "認知症対応型共同生活介護（短期利用型）", "51": "介護福祉施設サービス", "52": "介護保健施設サービス",
    "54": "地域密着型介護福祉施設入所者生活介護", "55": "介護医療院サービス", "59": "特定入所者介護サービス等" },
  other: { "17": "福祉用具貸与", "41": "特定福祉用具販売", "42": "住宅改修", "81": "市町村特別給付" },
};
const T = STP.SERVICE_TYPE_PLANS;
eq(T.length, 35, "全35種類");
eq(new Set(T.map((t) => t.code)).size, 35, "コードに重複が無い");
eq(new Set(T.map((t) => t.name)).size, 35, "名称に重複が無い");
for (const [plan, m] of Object.entries(YOUKOU)) {
  eq(Object.fromEntries(T.filter((t) => t.plan === plan).map((t) => [t.code, t.name])), m, `${plan} の中身が要綱の別添と一致`);
}
eq([T.filter((t) => t.plan === "houmon").length, T.filter((t) => t.plan === "kyojyu").length, T.filter((t) => t.plan === "other").length], [20, 11, 4], "20/11/4");
ok(!T.some((t) => /総合事業/.test(t.name)), "総合事業は入れない（要綱で助成対象外）");
ok(T.every((t) => STP.GROUPS.some((g) => g.key === t.group)), "見出しの無い種別は無い");
ok(STP.GROUPS.every((g) => T.some((t) => t.group === g.key)), "空の見出しは無い");
eq(Object.keys(STP.PLAN_SHORT).sort(), Object.keys(Pricing.PLANS).sort(), "区分のキー＝見積もりの PLANS");
ok(Object.entries(STP.PLAN_SHORT).every(([k, v]) => Pricing.PLANS[k].label.startsWith(v)), "区分の短い名前は PLANS の名前の頭");

// ===== 代表例（#539 など） =====
eq(STP.planOfCode("21"), "houmon", "短期入所生活介護 → houmon（#539）");
eq(["22", "23", "2A"].map(STP.planOfCode), ["houmon", "houmon", "houmon"], "短期入所療養介護（老健・病院・医療院）→ houmon");
eq(["38", "27", "28"].map(STP.planOfCode), ["kyojyu", "kyojyu", "kyojyu"], "グループホーム・特定施設の短期利用 → kyojyu");
eq(["17", "41"].map(STP.planOfCode), ["other", "other"], "福祉用具貸与・特定福祉用具販売 → other");
eq(["68", "79"].map(STP.planOfCode), ["houmon", "houmon"], "小多機・看多機の短期利用 → houmon");
eq(STP.planOfCode("2a"), "houmon", "コードは小文字でも");
eq(STP.planOfCode("99"), null, "表に無いコードは null");

// ===== 送られてきた種別の決め方（サーバーが使う） =====
eq(STP.resolveServiceType(null, ""), { given: false, entry: null }, "種別なし＝古い画面");
eq(STP.resolveServiceType("21", null).entry.plan, "houmon", "コードだけ");
eq(STP.resolveServiceType("", "短期入所生活介護").entry.code, "21", "名称だけ");
eq(STP.resolveServiceType("", "介護福祉施設サービス（特別養護老人ホーム）").entry.code, "51", "選択肢の名前（通称つき）でも");
eq(STP.resolveServiceType("21", "短期入所生活介護").entry.code, "21", "コードと名称が一致");
eq(STP.resolveServiceType("21", "介護福祉施設サービス"), { given: true, entry: null }, "コードと名称が食い違えば表に無い扱い");
eq(STP.resolveServiceType("99", null), { given: true, entry: null }, "表に無いコード");
eq(STP.resolveServiceType(null, "特養"), { given: true, entry: null }, "表に無い名称");

// ===== 写し（公開ページ用）がバイト単位で同じ =====
ok(rd("functions/service-type-plan.js") === rd("js/service-type-plan.js"), "js/service-type-plan.js は functions/service-type-plan.js と同じ（cp functions/service-type-plan.js js/service-type-plan.js）");
ok(/service-type-plan\.js/.test(rd("scripts/check-pricing-sync.sh")), "check-pricing-sync.sh でも照合する");

// ===== CRM の事業種別の表（admin/js/service-types.js）と食い違わない =====
for (const t of T) {
  if (t.caseType === null) continue;
  ok(SERVICE_TYPE_NAMES.includes(t.caseType), `${t.name} の caseType（${t.caseType}）は CRM の事業種別にある`);
  eq(planOfServiceType(t.caseType), t.plan, `${t.name}: CRM の目安（${t.caseType}）と区分が同じ`);
}
eq(T.filter((t) => t.caseType === null).map((t) => t.code), ["59"], "CRM の事業種別に当てはまらないのは 59（特定入所者介護サービス等）だけ");
// CRM の事業種別（区分が分かるもの）は、介護予防支援（居宅介護支援に読み替え）と「その他」以外、どれも見積もりの選択肢から選べる
const covered = new Set(T.map((t) => t.caseType));
for (const s of SERVICE_TYPES) {
  if (s.plan === null || s.name === "介護予防支援" || s.name === "その他") continue;
  ok(covered.has(s.name), `CRM の事業種別「${s.name}」は見積もりの選択肢から選べる`);
}
eq(planOfServiceType("介護予防支援"), STP.planOfCode("43"), "介護予防支援の目安＝居宅介護支援の区分（読み替え）");

// ===== 見積もりページ（mitsumori.html） =====
const html = rd("mitsumori.html");
ok(!/name="plan\$\{s\}"/.test(html) && !/planGroup/.test(html), "区分（プラン）の3択のラジオが無い");
ok(/<script src="js\/service-type-plan\.js(\?v=[\w]+)?"><\/script>/.test(html), "表を読み込む");
ok(html.indexOf('src="js/estimate-pricing.js"') < html.indexOf('src="js/service-type-plan.js'), "価格ロジックのあとに読む");
ok(/<select id="serviceType\$\{s\}"[^>]*required/.test(html), "事業所ごとにサービス種別の選択（必須）");
ok(/id="svcResult\$\{s\}"/.test(html) && /function serviceResultHtml/.test(html), "選んだ種別と区分・上限・最大台数を出す");
ok(/svc-name.*→.*svc-plan/.test(html) && /助成金の上限 ¥\$\{p\.limit\.toLocaleString\(\)\}・カードリーダー最大\$\{p\.maxQty\}台/.test(html), "表示の形: 種別 → 区分（上限・最大台数）");
ok(/const planKey = service \? service\.plan : 'houmon';/.test(html), "区分は種別から決める");
ok(/serviceType: !!o\.service/.test(html) && /r\.serviceType && r\.officeName/.test(html), "種別を選ぶまで見積もりを出さない");
ok(/missing\.push\(`\$\{n\}サービス種別`\)/.test(html), "未入力の一覧にサービス種別");
eq((html.match(/serviceCode: o\.service \? o\.service\.code : null,/g) || []).length, 2, "1事業所・まとめの両方で種別のコードを送る");
eq((html.match(/serviceType: o\.service \? o\.service\.name : null,/g) || []).length, 2, "1事業所・まとめの両方で種別の名称を送る");
ok(/<div id="svcFullList"><\/div>/.test(html) && /STP\.namesByPlan\(k\)/.test(html), "完全リストは表から描く（直書きしない）");
ok(!/訪問介護／訪問入浴介護／訪問看護/.test(html), "完全リストの直書きが残っていない");
ok(/renderServiceFullList\(\);/.test(html), "完全リストを描く呼び出し");
// 見積もりの送り先・鍵の script の順番（PR #121）を崩していない
ok(html.indexOf("kjkOrderLink") < html.indexOf("clarity.ms") && html.indexOf("clarity.ms") < html.indexOf("googletagmanager"), "発注リンクの鍵の script は解析のタグより前のまま");
// 外部の読み込みを増やしていない（script src は相対パスか、もとからある外部だけ）
const ext = [...html.matchAll(/<script[^>]+src="(https?:[^"]+)"/g)].map((m) => new URL(m[1]).host).sort();
ok(ext.every((h) => /googletagmanager\.com|gstatic\.com|google\.com|recaptcha|firebase/.test(h)), `外部の script は従来のものだけ: ${ext.join(",")}`);
// 完全リストの文字がフォントのサブセットに入るよう、サブセットの作り方が表のファイルも読む
ok(/js\/service-type-plan\.js/.test(rd("fonts/build-subset.sh")), "fonts/build-subset.sh が js/service-type-plan.js の文字も拾う");

// ===== サーバー（functions/index.js）の静的な結線（動作はエミュレータの test-service-type-plan-emu.mjs） =====
const idx = rd("functions/index.js");
ok(/const ServiceTypePlan = require\("\.\/service-type-plan"\)/.test(idx), "サーバーも同じ表を使う");
ok(/ServiceTypePlan\.resolveServiceType\(o\.serviceCode, o\.serviceType\)/.test(idx), "送られた種別から区分を決め直す");
eq((idx.match(/serviceCode: (o|body)\.serviceCode, serviceType: (o|body)\.serviceType,/g) || []).length, 2, "1事業所・まとめの両方で種別をコアに渡す");

// ===== スタッフの見積もり（quote-admin.js）: 案件の事業種別からプランの既定値 =====
const qa = rd("admin/js/quote-admin.js");
ok(/import \{ planOfServiceType, PLAN_LABELS, serviceTypeOptionsHtml, needsServiceTypeBeforeQuote, officeInfoMissing \} from "\/js\/service-types\.js";/.test(qa), "CRM の対応表を使う");
ok(/export function createPlanDefault\(serviceType\)/.test(qa) && /const defPlan = createPlanDefault\(svcType\);/.test(qa), "見積もりを作るときに既定値を出す");
// U6（2026-12-13）: 事業種別が空なら先に選ばせる。「その他」「一覧外」は止めない。事業所番号・都道府県は止めない（案内だけ）
ok(needsServiceTypeBeforeQuote("") && needsServiceTypeBeforeQuote("  ") && needsServiceTypeBeforeQuote(null) && needsServiceTypeBeforeQuote(undefined), "空・空白・null は先に選ばせる");
ok(!needsServiceTypeBeforeQuote("その他") && !needsServiceTypeBeforeQuote("訪問介護") && !needsServiceTypeBeforeQuote("一覧にない値"), "その他・一覧外・通常の種別は止めない");
ok(officeInfoMissing({ officeCode: "", prefecture: "東京都" }) && officeInfoMissing({ officeCode: "1310000000" }) && !officeInfoMissing({ officeCode: "1310000000", prefecture: "東京都" }) && !officeInfoMissing(null), "事業所番号・都道府県が空なら案内（読めないときは出さない）");
ok(/needsServiceTypeBeforeQuote\(svcType\)/.test(qa) && /id="createSubmit"[^>]*\$\{needSvc \? " disabled" : ""\}/.test(qa), "事業種別が空なら作成ボタンを止める");
ok(/await ctx\.saveServiceType\(v\)/.test(qa) && /saveServiceType: async \(v\) => \{ await saveServiceType\(v\); renderServiceTypeSelect\(\); \},/.test(rd("admin/js/case-detail.js")), "保存は案件詳細の事業種別と同じ関数");
ok(/https:\/\/www\.kaigokensaku\.mhlw\.go\.jp\//.test(qa), "介護サービス情報公表システムへのリンク");
ok(/<option value="kyojyu"\$\{sel\("kyojyu"\)\}>/.test(qa), "既定値を選んでおく（手で変えられる select のまま）");

// ===== 独立レビューの指摘（2026-12-04）の結線 =====
ok(/const MITSUMORI_LEGACY_CLOSE_DATE = "2026-12-21";/.test(idx), "種別なしを断り始める既定日は 2026-12-21（中-3）");
ok(/settings\.mitsumoriLegacyCloseDate/.test(idx) && /isMitsumoriLegacyClosed\(settingsNow\)/.test(idx), "閉じる日は appConfig/settings.mitsumoriLegacyCloseDate で変えられ、毎回読み直す");
ok(/function mitsumoriQty\(v\)/.test(idx) && /btQty \+ usbQty > max/.test(idx), "台数は 0 以上の整数・補助対象の合計は最大台数まで（中-2）");
ok(/⚠ サービス種別なし（古い画面）/.test(idx), "Chat に種別なしの注意（中-3）");
ok(/findActiveCaseDetail\(email, officeName, caseType\)/.test(idx) && /if \(sd && sd\.exists\) officeId = sid;/.test(idx), "別の事業種別の案件から事業所の記録を使い回す（中-1）");
ok(/継続リンクの案件 #/.test(idx), "継続リンクの案件の事業種別が違えばリンクを使わない（低-1）");
ok(/serviceType === "その他"\) return \{ plan: "other", warn: true/.test(qa), "事業種別「その他」は注意の色で確かめてもらう（低-2）");
ok(/js\/order-consent-page\.js/.test(rd("fonts/build-subset.sh")), "サブセットが承諾書の画面の文字も拾う（低-3）");
for (const f of ["index.html", "mitsumori.html", "library.html", "terms.html", "permission.html", "404.html"]) {
  ok(/NotoSansJP-subset\.woff2\?v=\d{8}[a-z]?'/.test(rd(f)), `${f} のフォントの読み込みに版のクエリ（1年キャッシュのため・低-3）`);
}
const vers = new Set(["index.html", "mitsumori.html", "library.html", "terms.html", "permission.html", "404.html"].map((f) => /NotoSansJP-subset\.woff2\?v=(\w+)'/.exec(rd(f))[1]));
eq(vers.size, 1, "6つの HTML でフォントの版がそろっている");

console.log(`OK: test-service-type-plan（${n} 件）`);
