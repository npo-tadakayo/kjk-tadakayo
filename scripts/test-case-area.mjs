// 案件一覧の住所の絞り込み・所在地・事業所番号の決まり（admin/js/case-area.js・2026-12-22）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AREA_NONE, areaMatch, areaFilterState, placeLabel, comparePlace, officeCodeOf } from "../admin/js/case-area.js";

const read = (p) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", p), "utf8");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok ${name}`); };

const fukuoka = { region: "九州・沖縄", prefecture: "福岡県", city: "八女市" };
const hokkaido = { region: "北海道", prefecture: "北海道", city: "札幌市" };
const blank = { region: "", prefecture: "", city: "" };
const rows = [fukuoka, hokkaido, blank];

t("選択肢: 都道府県は北から・住所が未登録の有無を返す", () => {
  const s = areaFilterState(rows);
  assert.deepEqual(s.regions, ["北海道", "九州・沖縄"]);
  assert.deepEqual(s.prefs, ["北海道", "福岡県"]);
  assert.deepEqual(s.cities, ["札幌市", "八女市"]);
  assert.equal(s.hasBlank, true);
});
t("都道府県で未登録を選ぶと、地域は外れ・市町村は選べない", () => {
  const s = areaFilterState(rows, { region: "北海道", pref: AREA_NONE, city: "札幌市" }, "pref");
  assert.deepEqual(s.values, { region: "", pref: AREA_NONE, city: "" });
  assert.equal(s.cityDisabled, true);
  assert.deepEqual(s.cities, []);
});
t("地域を選ぶと、矛盾する都道府県（未登録・ほかの地域の県）は外れる", () => {
  assert.equal(areaFilterState(rows, { region: "北海道", pref: AREA_NONE }, "region").values.pref, "");
  assert.equal(areaFilterState(rows, { region: "北海道", pref: "福岡県" }, "region").values.pref, "");
});
t("昔の「地域・市町村が未登録」の値は「すべて」になる・未登録の案件が無くなれば都道府県も戻る", () => {
  assert.deepEqual(areaFilterState(rows, { region: AREA_NONE, city: AREA_NONE }).values, { region: "", pref: "", city: "" });
  assert.equal(areaFilterState([fukuoka], { pref: AREA_NONE }).values.pref, "");
});
t("どの組み合わせでも、直したあとの値は0件にならない", () => {
  for (const region of ["", "北海道", "九州・沖縄", AREA_NONE])
    for (const pref of ["", "北海道", "福岡県", AREA_NONE])
      for (const city of ["", "札幌市", "八女市", AREA_NONE])
        for (const changed of ["", "region", "pref"]) {
          const v = areaFilterState(rows, { region, pref, city }, changed).values;
          assert.ok(rows.some((a) => areaMatch(a, v)), `${region}/${pref}/${city}/${changed}`);
        }
});
t("所在地の文字と並び順（北から・同じ県は市町村順・未登録は末尾）", () => {
  assert.equal(placeLabel(fukuoka), "福岡県 八女市");
  assert.equal(placeLabel({ prefecture: "福岡県" }), "福岡県");
  assert.equal(placeLabel(blank), "");
  const a = { prefecture: "福岡県", city: "久留米市" };
  assert.deepEqual([blank, fukuoka, hokkaido, a].sort(comparePlace).map(placeLabel), ["北海道 札幌市", "福岡県 久留米市", "福岡県 八女市", ""]);
});
t("事業所番号は事業所の値を優先し、無ければ案件の値・どちらも無ければ空", () => {
  assert.equal(officeCodeOf({ officeCode: "2" }, { officeCode: "0123456789" }), "0123456789");
  assert.equal(officeCodeOf({ officeCode: "2" }, {}), "2");
  assert.equal(officeCodeOf({}, undefined), "");
});
t("画面: 所在地の1列・未登録は都道府県だけ・CSV は3列のまま事業所番号を足す", () => {
  const js = read("admin/js/cases.js"), html = read("admin/cases.html");
  const heads = [...html.matchAll(/<th class="sortable[^"]*" data-sort="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(heads, ["caseNumber", "officeName", "prefecture", "status", "assignedUserName", "triagedByName", "contactName", "source", "referralSource", "visitDate", "receivedAt", "updatedAt"]);
  assert.match(html, />所在地 </);
  assert.equal((js.match(/住所が未登録/g) || []).filter(Boolean).length, 1);
  assert.match(js, /"事業所名","法人名",/); // 事業所番号は既存の列をずらさないよう最後に足す
  assert.match(js, /"事業種別","事業所番号"\];/);
  assert.match(js, /対象外の案件だけがあります/); // 全部が対象外のときは「対象外も表示」を案内する
  assert.match(js, /"地域","都道府県","市町村"/);
  assert.match(js, /data-clear-filters/);
  assert.match(html, /id="triageHint" class="filter-hint" role="tooltip"/); // 説明は吹き出し（ふだんは隠す）
  assert.match(read("admin/css/crm.css"), /\.filter-hint-wrap:focus-within \.filter-hint/); // キーボードでも出る
});

console.log(`合計: ${n}/${n} 合格`);
