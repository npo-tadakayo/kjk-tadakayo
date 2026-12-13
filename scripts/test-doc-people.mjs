// 書類の人名・連絡先は設定から（admin/js/doc-people.js）とホームの出荷のリンク（ship-flow.js の todoKeyOf）のテスト
// — 2026-12-13 CRM改良 2-6c（ズレ一覧 M8・W5・次田さんの決定2「人名は設定へ・空なら止める」と 2-6c の決定1・2）
//
// 確かめること
//   M8 発注書（代表者・発注者・印）・見積書の担当（担当営業が未割当のとき）・認定パートナー向け資料の連絡先は設定から読む。
//      設定が空なら名前を作らずに「何が空か」を返す（呼ぶ側は書類を作らずに止める）。コードに人名を書かない
//   W5 ホームの出荷の件数と、リンク先の出荷の画面の絞り込み（?todo=）が同じ決まり（todoKeyOf）で数える
// 実行: node scripts/test-doc-people.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const eq = (got, want, name) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`✗ ${name}\n   got : ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`); }
};
const ok = (cond, name) => eq(!!cond, true, name);

let P = null;
try { P = await import(path.join(ROOT, "admin/js/doc-people.js")); } catch (e) { P = null; }
ok(P, "admin/js/doc-people.js が読み込める");
if (P) {
  // ---- 発注書 ----
  const ST = { poIssuerRep: "理事長　佐藤 拡史", poOrderers: ["次田芳尚", "藤田博之"], poOrdererName: "次田芳尚", poSealText: "次田" };
  eq(P.poOrdererList(ST), ["次田芳尚", "藤田博之"], "発注者の一覧は poOrderers");
  eq(P.poOrdererList({ poOrdererName: "山田 太郎" }), ["山田 太郎"], "発注者の一覧: 古い1人の値しか無ければそれ");
  eq(P.poOrdererList({}), [], "発注者の一覧: 設定が空なら空（コードの既定の名前を出さない）");
  eq(P.poPeople({ ordererName: "藤田博之" }, ST), { issuerRep: "理事長　佐藤 拡史", ordererName: "藤田博之", sealName: "藤田博之", missing: [] },
    "発注書: 注文で選んだ発注者が優先・姓が取れなければ氏名のまま印に");
  eq(P.poPeople({ ordererName: "藤田 博之" }, ST).sealName, "藤田", "発注書: 印は発注者の姓");
  eq(P.poPeople({}, ST).ordererName, "次田芳尚", "発注書: 注文に発注者が無ければ一覧の先頭");
  eq(P.poPeople({}, { poOrderers: ["次田芳尚"] }).missing, ["発注書の代表者（理事長等）"], "発注書: 代表者が空なら「空」と返す");
  eq(P.poPeople({}, {}).missing, ["発注書の代表者（理事長等）", "発注者"], "発注書: 代表者と発注者が空");
  eq(P.poPeople({}, {}).issuerRep + P.poPeople({}, {}).ordererName, "", "発注書: 空のときは名前を作らない");

  // ---- 見積書の担当 ----
  eq(P.quoteIssuerStaff({ assignedUserName: "藤田 博之" }, {}), { name: "藤田 博之", missing: [] }, "見積書: 担当営業が決まっていればその人（設定は見ない）");
  eq(P.quoteIssuerStaff({}, { quoteDefaultStaff: "次田芳尚" }), { name: "次田芳尚", missing: [] }, "見積書: 未割当なら設定の既定の担当");
  eq(P.quoteIssuerStaff(null, {}), { name: "", missing: ["見積書の担当（担当営業が決まっていないとき）"] }, "見積書: どちらも無ければ空と返す");

  // ---- 認定パートナー向け資料の連絡先 ----
  eq(P.partnerContact({ partnerContactName: "次田 芳尚", partnerContactEmail: "kjk-staff@tadakayo.jp", partnerContactPhone: "050-8894-9502" }),
    { name: "次田 芳尚", email: "kjk-staff@tadakayo.jp", phone: "050-8894-9502", missing: [] }, "連絡先: 設定のとおり");
  eq(P.partnerContact({ partnerContactName: "次田 芳尚" }).missing, ["認定パートナー向け資料のメール"], "連絡先: メールが空（電話は任意）");

  // ---- 止めるときの知らせ ----
  const msg = P.missingPeopleMessage(["発注者"], "発注書");
  ok(/発注書/.test(msg) && /「発注者」/.test(msg) && /設定/.test(msg), "知らせ: 何を止めたか・どの欄が空か・設定で入れること");
  ok(/role="alert"/.test(P.missingPeopleHtml(["発注者"], "発注書")), "画面の知らせは role=alert");
  ok(!/class="po"/.test(P.missingPeopleHtml(["発注者"], "発注書")), "画面の知らせは発注書の本体（.po）を作らない＝PDF にして送れない");
}

// ---- コードに人名を書かない（コメントは除く）----
const NAME = /次田|佐藤\s?拡史/;
for (const f of ["admin/js/po-doc.js", "admin/js/supply-print.js", "admin/js/supply.js", "admin/js/quote-doc.js", "admin/js/quote-group-doc.js", "admin/js/partner-doc.js", "mitsumori.html"]) {
  const bad = src(f).split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => {
    const t = l.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("<!--")) return false;
    return NAME.test(l.replace(/\/\/.*$/, "").replace(/<!--.*?-->/g, ""));
  });
  eq(bad.map(([n]) => `${f}:${n}`), [], `${f} に人名を直書きしていない`);
}
ok(/TEL: 050-8894-9502（介護情報基盤伴走支援サポートデスク）/.test(src("mitsumori.html")), "見積もりページの発行元は「TEL: 050-8894-9502（介護情報基盤伴走支援サポートデスク）」");
for (const id of ["quoteDefaultStaff", "partnerContactName", "partnerContactEmail", "partnerContactPhone"]) {
  ok(src("admin/settings.html").includes(`id="${id}"`), `設定画面に ${id} の欄がある`);
  ok(new RegExp(`${id}:`).test(src("admin/js/settings.js")), `設定画面が ${id} を保存する`);
}

// ---- W5 ホームの出荷のリンク ----
let F = null;
try { F = await import(path.join(ROOT, "admin/js/ship-flow.js")); } catch (e) { F = null; }
ok(F && typeof F.todoKeyOf === "function", "ship-flow.js が todoKeyOf を公開している");
if (F && F.todoKeyOf) {
  const ships = [
    { status: "draft" }, { status: "requested" }, { status: "shipped" }, { status: "invoiced" },
    { status: "paid" }, { status: "paid", receiptIssuedAt: "2026-12-01" }, { status: "canceled" },
  ];
  eq(ships.map(F.todoKeyOf), ["draft", "requested", "unbilled", "unpaid", "noReceipt", "", ""], "todoKeyOf の分け方");
  const c = F.todoCounts(ships);
  for (const k of F.TODO_KEYS) eq(ships.filter((s) => F.todoKeyOf(s) === k).length, c[k], `件数と絞り込みが一致: ${k}`);
}
const dash = src("admin/js/dashboard.js");
for (const k of ["draft", "requested", "unbilled", "unpaid", "noReceipt"]) {
  ok(new RegExp(`supply\\.html\\?tab=shipments&todo=${k}"[^\\n]*shipRow\\("${k}"\\)|supply\\.html\\?tab=shipments&todo=${k}"[\\s\\S]{0,40}shipRow\\("${k}"\\)`).test(dash),
    `ホームの「${k}」のリンクは ?todo=${k} を渡す`);
}
ok(/get\("todo"\)/.test(src("admin/js/supply.js")), "出荷の画面が ?todo= を受け取る");

// ---- レビューの指摘（2026-12-13）----
const qp = src("admin/quote-print.html");
ok(/if \(!document\.querySelector\("#docHost \.qdoc"\)\) throw/.test(qp), "高1 見積書の本体が無いときは PDF にしない（buildPdfBase64）");
ok(/if \(!host\.querySelector\("\.qdoc"\)\)[\s\S]{0,200}"printBtn", "saveOnlyBtn", "sendBtn"[\s\S]{0,200}return;/.test(qp), "高1 知らせだけのときは印刷・保存・送付のボタンを出さない");
ok(/if \(!host\.querySelector\("\.qdoc"\)\) \{ document\.getElementById\("printBtn"\)\.style\.display = "none"; return; \}/.test(src("admin/quote-group-print.html")), "低6 合計見積書も同じ");
ok(/type==="po" && !document\.querySelector\("#body \.po"\)/.test(src("admin/js/supply-print.js")), "低6 発注書の印刷も同じ");
const pr = src("functions/practice.js");
for (const k of ["poIssuerRep", "poOrderers", "quoteDefaultStaff", "partnerContactName", "partnerContactEmail"]) ok(new RegExp(`${k}:`).test(pr), `中2 練習DBの設定に架空の ${k}`);
ok(!/次田|佐藤/.test(pr), "中2 練習DBに本番の名前を入れない");
ok(/stepFilter = b\.dataset\.step\|\|"";[\s\S]{0,200}if\(todoFilter\)\{ todoFilter="";/.test(src("admin/js/supply.js")), "低5 段を選んだら区分の絞り込みを外す");

console.log(`書類の人名と連絡先・ホームの出荷のリンク: ${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
