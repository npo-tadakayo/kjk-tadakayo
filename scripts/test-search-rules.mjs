// 検索の決まり（admin/js/search-rules.js）と絞り込みの入力欄（admin/js/select-filter.js）のテスト
// 2026-12-13 CRM改良 2-5b（ズレ一覧 S5〜S7・決め事 D-SORT-03）
//
// 確かめること
//   S5 全角半角・ひらがなカタカナ・大文字小文字・スペース・ハイフンの違いを吸収し、スペース区切りの複数語で絞る
//   S6 案件の検索で、事業所番号・電話・案件番号・市町村も探せる（案件一覧・カンバン）
//   S7 選択肢が10件以上の選択欄に、打って絞れる入力欄を付ける（今のプルダウンはそのまま・決定 12/13）
// 実行: node scripts/test-search-rules.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = await import(path.join(ROOT, "admin/js/search-rules.js"));

let pass = 0, fail = 0;
const eq = (got, want, name) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`✗ ${name}\n   got : ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`); }
};
const ok = (cond, name) => eq(!!cond, true, name);
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// ---- S5 文字のゆれ ----
eq(R.normalizeSearch("ﾀﾀﾞｶﾖ"), R.normalizeSearch("ただかよ"), "S5 半角カナ＝ひらがな");
eq(R.normalizeSearch("ＡＢＣ"), R.normalizeSearch("abc"), "S5 全角英字＝半角小文字");
eq(R.normalizeSearch("0965-12-3456"), R.normalizeSearch("０９６５ー１２ー３４５６"), "S5 電話の全角・長音のハイフン");
eq(R.normalizeSearch("デイ サービス"), R.normalizeSearch("デイサービス"), "S5 スペースの有無");
eq(R.matchesSearch(["雪の華デイサービス"], "ゆきのはな"), false, "S5 読みは持っていないので漢字には当たらない（期待しすぎない）");
eq(R.matchesSearch(["ケアプランセンター", "八代市"], "けあぷらん"), true, "S5 ひらがなでカタカナに当たる");
eq(R.matchesSearch(["ケアプランセンター", "八代市"], "けあ　八代"), true, "S5 全角スペースで区切った複数語（両方あれば当たる）");
eq(R.matchesSearch(["ケアプランセンター", "八代市"], "けあ 熊本"), false, "S5 複数語のどれかが無ければ外れる");
eq(R.matchesSearch(["ケアプラン", "センター"], "プランセン"), false, "S5 項目をまたいでは当たらない");
eq(R.matchesSearch(["何か"], "   "), true, "S5 空の検索はすべて当たる");
eq(R.searchTerms(" ａ　ｂ  c "), ["a", "b", "c"], "S5 語に分ける");
eq(R.normalizeSearch("ﾋﾞｰ") === R.normalizeSearch("ビ"), false, "S5 長音は数字の間だけ消す（ビーとビは別）");
eq(R.normalizeSearch("ﾃﾞｲｻｰﾋﾞｽ"), R.normalizeSearch("デイサービス"), "S5 半角カナの長音");

// ---- S6 案件の検索の対象 ----
const c = { caseNumber: 577, officeName: "八代草", corpName: "社会福祉法人 草", contactName: "山田", serviceType: "居宅介護支援",
  contactPhone: "0965-11-2222", officeId: "o1", _area: { city: "八代市" } };
const office = { officeCode: "4370000001", phone: "0965-33-4444" };
const f = R.caseSearchFields(c, office);
eq(R.matchesSearch(f, "#577"), true, "S6 案件番号（#付き）");
eq(R.matchesSearch(f, "577"), true, "S6 案件番号（数字だけ）");
eq(R.matchesSearch(f, "4370000001"), true, "S6 事業所番号（事業所の文書）");
eq(R.matchesSearch(f, "0965112222"), true, "S6 電話（ハイフンなしで探す）");
eq(R.matchesSearch(f, "0965-33-4444"), true, "S6 事業所の電話");
eq(R.matchesSearch(f, "八代市"), true, "S6 市町村");
eq(R.matchesSearch(f, "やまだ"), false, "S6 漢字の担当者名にひらがなは当たらない");
eq(R.matchesSearch(f, "山田 居宅"), true, "S6 担当者名とサービス種別の複数語");
eq(R.matchesSearch(R.caseSearchFields({ caseNumber: 12, officeCode: "4370000009" }, null), "4370000009"), true, "S6 案件に事業所番号があればそれでも当たる");
eq(R.matchesSearch(R.caseSearchFields({ caseNumber: 0 }, null), "#0"), true, "S6 案件番号が 0 でも数える");
eq(R.matchesSearch(R.caseSearchFields({}, { city: "江別市" }), "江別"), true, "S6 案件に市町村が無ければ事業所の市町村");
ok(/areaOf\(c, officesById\)/.test(src("admin/js/kanban.js")), "S6 カンバンも住所から市町村を推測する（案件一覧と同じ）");

// ---- S7 選択肢の絞り込み ----
const opts = [{ value: "", text: "すべての担当" }, { value: "a@x", text: "次田 芳尚" }, { value: "b@x", text: "藤田 博之" },
  { value: "c@x", text: "ケアプー 太郎" }, { value: "__none__", text: "未割当" }];
eq(R.filterOptions(opts, "ふじた", "").map((o) => o.value), ["", "__none__"], "S7 漢字にひらがなは当たらない（空と特別な値は残す）");
eq(R.filterOptions(opts, "藤田", "").map((o) => o.value), ["", "b@x", "__none__"], "S7 一致するものだけ（空・特別な値は残す）");
eq(R.filterOptions(opts, "けあぷー", "a@x").map((o) => o.value), ["", "a@x", "c@x", "__none__"], "S7 いま選ばれている値は消さない");
eq(R.filterOptions(opts, "", "").length, 5, "S7 空ならすべて");
eq(R.showFilterFor(9), false, "S7 9件までは入力欄を出さない");
eq(R.showFilterFor(10), true, "S7 10件から出す");

// ---- 画面のつなぎ込み ----
for (const [file, n] of [["admin/js/cases.js", 1], ["admin/js/kanban.js", 1], ["admin/js/offices.js", 1]]) {
  const s = src(file);
  ok((s.match(/matchesSearch\(/g) || []).length >= n, `${file} は検索に matchesSearch を使う`);
  ok(!/\.toLowerCase\(\)\.includes\((search|q)\)/.test(s), `${file} に大文字小文字だけの検索が残っていない`);
}
ok(/caseSearchFields\(/.test(src("admin/js/cases.js")) && /caseSearchFields\(/.test(src("admin/js/kanban.js")), "案件一覧・カンバンは caseSearchFields で対象を決める");
ok(/collection\(db, "offices"\)/.test(src("admin/js/kanban.js")), "カンバンは事業所を読む（事業所番号・電話・市町村で探すため）");
const filterTargets = [
  ["admin/js/cases.js", "assigneeFilter"], ["admin/js/cases.js", "cityFilter"],
  ["admin/js/kanban.js", "assigneeFilter"], ["admin/js/offices.js", "assigneeFilter"],
  ["admin/js/supply.js", "orderPartnerSelect"], ["admin/js/supply.js", "shipPartner"], ["admin/js/supply.js", "stcPartner"],
];
for (const [file, id] of filterTargets) {
  // 呼び出しと同じ行に id がある（attachSelectFilterById("id") か、id の並びを forEach で渡す形）
  ok(src(file).split("\n").some((l) => /attachSelectFilter/.test(l) && l.includes(`"${id}"`)), `${file} の ${id} に絞り込みの入力欄を付ける`);
}

console.log(`\n検索の決まり: ${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
