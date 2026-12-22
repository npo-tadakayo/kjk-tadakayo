// 並び順の決まり（admin/js/sort-rules.js）のテスト — 2026-12-13 CRM改良 2-5a（ズレ一覧 S1〜S4・決め事 D-SORT-01・02）
//
// 確かめること
//   S1 都道府県は北から（JIS順＝area.js の PREFECTURES の順）。案件一覧・予定表の両方
//   S2 認定パートナーのプルダウンは名前順（出荷の画面の3か所）
//   S3 発注者の最初の値は、発注者一覧にいればログインした人・いなければ一覧の先頭
//   S4 市町村は、都道府県の北から順に、同じ都道府県の中は名前順
// 実行: node scripts/test-sort-rules.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = await import(path.join(ROOT, "admin/js/sort-rules.js"));
const S = await import(path.join(ROOT, "admin/js/schedule-core.js"));

let pass = 0, fail = 0;
const eq = (got, want, name) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`✗ ${name}\n   got : ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`); }
};
const ok = (cond, name) => eq(!!cond, true, name);
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// ---- S1 都道府県は北から ----
eq(R.sortPrefsNorth(["沖縄県", "京都府", "青森県", "北海道", "東京都", "沖縄県", ""]),
  ["北海道", "青森県", "東京都", "京都府", "沖縄県"], "S1 北から・重複と空は除く");
eq(R.sortPrefsNorth(["大分県", "どこか", "北海道"]), ["北海道", "大分県", "どこか"], "S1 知らない名前は末尾");
eq(S.prefecturesOf([{ prefecture: "大分県" }, { prefecture: "東京都" }, { prefecture: "北海道" }]),
  ["北海道", "東京都", "大分県"], "S1 予定表の都道府県も北から");

// ---- S4 市町村は都道府県の北から・中は名前順 ----
eq(R.sortCitiesByPref([
  { prefecture: "熊本県", city: "八代市" },
  { prefecture: "北海道", city: "江別市" },
  { prefecture: "熊本県", city: "熊本市" },
  { prefecture: "北海道", city: "札幌市" },
  { prefecture: "沖縄県", city: "那覇市" },
  { prefecture: "北海道", city: "江別市" },
  { prefecture: "", city: "どこか町" },
  { prefecture: "熊本県", city: "" },
]), ["江別市", "札幌市", "熊本市", "八代市", "那覇市", "どこか町"], "S4 県の北から→名前順・重複と空は除く・県が無いものは末尾");
eq(R.sortCitiesByPref([{ prefecture: "広島県", city: "府中市" }, { prefecture: "沖縄県", city: "那覇市" }, { prefecture: "東京都", city: "府中市" }, { prefecture: "北海道", city: "札幌市" }]),
  ["札幌市", "府中市", "那覇市"], "S4 同じ名前は北の県（東京都）の位置に1つ");

// ---- S2 名前順 ----
eq(R.sortByName([{ n: "わ" }, { n: "あ" }, { n: "" }, { n: "か" }], (x) => x.n).map((x) => x.n),
  ["あ", "か", "わ", ""], "S2 名前順・名前の無いものは末尾");

// ---- S3 発注者の最初の値 ----
const list = ["次田 芳尚", "藤田 千晶"];
eq(R.defaultOrderer(list, ["藤田千晶"]), "藤田 千晶", "S3 一覧にいればログインした人（スペースの違いは無視）");
eq(R.defaultOrderer(list, ["", "藤田　千晶"]), "藤田 千晶", "S3 全角スペースも無視");
eq(R.defaultOrderer(list, ["蜂須賀 さん"]), "次田 芳尚", "S3 一覧にいなければ先頭");
eq(R.defaultOrderer(list, []), "次田 芳尚", "S3 名前が無ければ先頭");
eq(R.defaultOrderer([], ["藤田千晶"]), "", "S3 一覧が空なら空");
eq(R.defaultOrderer(list, ["", "次田芳尚"]), "次田 芳尚", "S3 users の名前が無くても Google の表示名で当たる");
eq(R.defaultOrderer(["ＡＢＣ 太郎", "次田 芳尚"], ["ABC太郎"]), "ＡＢＣ 太郎", "S3 全角英字も照らし合わせる（一覧の表記で返す）");
eq(R.ordererChoices(list, "前の人"), ["次田 芳尚", "藤田 千晶", "前の人"], "S3 直すとき今の発注者が一覧に無くても選択肢に残す");
eq(R.ordererChoices(list, "藤田 千晶"), list, "S3 一覧にあれば足さない");
eq(R.ordererChoices(list, ""), list, "S3 新しい発注は一覧のまま");
ok(/ordererChoices\(ordererList\(\), o&&o\.ordererName\)/.test(src("admin/js/supply.js")), "supply.js は今の発注者を選択肢に残す");
ok(/prefecturesOf\(\[\.\.\.allEvents/.test(src("admin/js/schedule.js")), "予定表は選んだ県を足しても北から並べる");

// ---- 画面のつなぎ込み（並べ替えの正本を使っているか）----
const cases = src("admin/js/cases.js");
const caseArea = src("admin/js/case-area.js");
ok(/areaFilterState\(/.test(cases) && /sortPrefsNorth\(/.test(caseArea) && /sortCitiesByPref\(/.test(caseArea), "案件一覧の都道府県・市町村は sort-rules.js で並べる（case-area.js）");
ok(!/\.sort\(\(a, b\) => a\.localeCompare\(b, "ja"\)\)/.test(cases), "cases.js に文字の順の並べ替えが残っていない");
const sched = src("admin/js/schedule-core.js");
ok(/sortPrefsNorth\(/.test(sched), "schedule-core.js は sortPrefsNorth を使う");
const supply = src("admin/js/supply.js");
const partnerOpts = supply.match(/activePartners\.map\(/g) || [];
eq(partnerOpts.length, 0, "supply.js で並べ替えていない activePartners.map が残っていない");
ok((supply.match(/partnerOptionsHtml\(\)/g) || []).length >= 3, "supply.js の認定パートナーのプルダウン3か所が partnerOptionsHtml を使う");
ok(/defaultOrderer\(/.test(supply), "supply.js の発注者の最初の値は defaultOrderer で決める");
ok(!/osel\.value=\(o&&o\.ordererName\) \|\| olist\[0\]/.test(supply), "発注者の最初の値が一覧の先頭固定でない");

console.log(`\n並び順の決まり: ${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
