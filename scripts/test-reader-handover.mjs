// カードリーダーをどうしたかの判定（admin/js/reader-handover.js）と、画面へのつなぎ込みを確かめる。node scripts/test-reader-handover.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HANDOVER_CHOICES, isHandoverChoice, handoverNeeded, askAtConfirm, maybeDuplicate, handoverUrl, handoverHint, handoverNote, handoverPatch }
  from "../admin/js/reader-handover.js";
import { HANDOVER_LEFT } from "../functions/notify-text.mjs";

const goods = [{ sku: "cir415a-01", qty: 3 }, { sku: "support-fee", qty: 1 }];
const sh = (status, soNumber = "SH-1", items = goods) => ({ status, soNumber, items });
let n = 0; const t = (name, f) => { f(); n++; console.log("  ok", name); };

t("発送がまだの出荷があれば聞く", () => {
  assert.equal(handoverNeeded([sh("draft")]).shipments.length, 1);
  assert.equal(handoverNeeded([sh("requested"), sh("paid", "SH-2")]).shipments[0].soNumber, "SH-1");
});
t("発送済・請求済・入金済・状態の無い古い出荷だけなら聞かない", () => {
  for (const s of ["shipped", "invoiced", "paid", undefined]) assert.equal(handoverNeeded([sh(s)]), null, String(s));
});
t("物の無い出荷（伴走支援費だけ）は聞かない", () => assert.equal(handoverNeeded([sh("draft", "SH-1", [{ sku: "support-fee", qty: 1 }])]), null));
t("出荷の登録が無い・キャンセルだけのときは聞く", () => {
  assert.equal(handoverNeeded([]).noShipment, true);
  assert.equal(handoverNeeded([sh("canceled")]).noShipment, true);
});
t("記録の確定では、一度選んであれば聞き直さない", () => {
  assert.equal(askAtConfirm({ readerHandover: { choice: "later" } }, [sh("draft")]), null);
  assert.ok(askAtConfirm({ readerHandover: { choice: "知らない値" } }, [sh("draft")]));
  assert.ok(askAtConfirm({}, [sh("draft")]));
});
t("開く画面", () => {
  const need = handoverNeeded([sh("draft", "SH-2026-0001")]);
  assert.equal(handoverUrl("handed", need, "c1"), "/supply.html?tab=shipments&so=SH-2026-0001&do=record");
  assert.equal(handoverUrl("later", need, "c1"), "/supply.html?tab=shipments&so=SH-2026-0001");
  assert.equal(handoverUrl("own", need, "c1"), "");
  assert.equal(handoverUrl("later", handoverNeeded([sh("requested")]), "c1"), ""); // 倉庫の発送待ち
  assert.equal(handoverUrl("handed", handoverNeeded([]), "c 1"), "/supply.html?tab=shipments&ship=c%201");
});
t("重複かもしれないときは、記録の窓を自動で開かない（在庫と請求の二重を防ぐ）", () => {
  for (const ships of [[sh("invoiced"), sh("draft", "SH-2")], [sh("draft"), sh("draft", "SH-2")], [sh("paid"), sh("requested", "SH-2")]]) {
    const need = handoverNeeded(ships);
    assert.equal(maybeDuplicate(need), true);
    assert.ok(!handoverUrl("handed", need, "c1").includes("do=record"));
    assert.match(handoverHint("handed", need), /重複した登録は「キャンセルにする」/);
  }
  assert.equal(maybeDuplicate(handoverNeeded([sh("canceled"), sh("draft", "SH-2")])), false);
  assert.equal(maybeDuplicate(handoverNeeded([])), false);
});
t("依頼済のときの「事業所が購入」は、先に依頼の取り消しを案内する", () => {
  assert.match(handoverHint("own", handoverNeeded([sh("requested")])), /依頼を取り消す/);
  assert.doesNotMatch(handoverHint("own", handoverNeeded([sh("draft")])), /依頼を取り消す/);
});
t("対応記録の1行と、案件に書く項目", () => {
  assert.equal(handoverNote("own", handoverNeeded([sh("draft"), sh("requested", "SH-2")])), "カードリーダー: 事業所が自分で購入した（SH-1・SH-2）");
  assert.equal(handoverNote("handed", handoverNeeded([])), "カードリーダー: 今日渡した・もう渡してある（出荷の登録なし）");
  assert.equal(handoverNote("x", null), "");
  assert.deepEqual(handoverPatch("later", { email: "a@tadakayo.jp" }, 1), { readerHandover: { choice: "later", at: 1, byEmail: "a@tadakayo.jp", byName: "a@tadakayo.jp" } });
});
t("選択肢は3つ。どれにも説明がある", () => {
  assert.deepEqual(Object.keys(HANDOVER_CHOICES), ["handed", "later", "own"]);
  for (const k of Object.keys(HANDOVER_CHOICES)) for (const need of [handoverNeeded([]), handoverNeeded([sh("draft")])]) assert.ok(handoverHint(k, need));
  for (const v of ["", null, undefined, "toString"]) assert.equal(isHandoverChoice(v), false);
});
t("毎朝の通知の文は、画面の選択肢とそろっている", () => assert.deepEqual(Object.keys(HANDOVER_LEFT), Object.keys(HANDOVER_CHOICES)));
t("画面へのつなぎ込み", () => {
  const read = (f) => readFileSync(new URL(`../admin/js/${f}`, import.meta.url), "utf8");
  for (const f of ["case-detail.js", "kanban.js"]) assert.match(read(f), /isFinishingSupport\([\s\S]{0,700}handoverNeeded\([\s\S]{0,300}askReaderHandover\(/, f);
  assert.match(read("support-checklist.js"), /await opts\.askHandover\(\)[\s\S]{0,900}onsiteConfirmSummary\([\s\S]{0,700}writeBatch\([\s\S]{0,700}batch\.commit\(/);
  assert.match(read("supply.js"), /sp\.get\("do"\)!=="record"/);
});
console.log(`合格 ${n} 件`);
