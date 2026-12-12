// 人を選ぶプルダウンの決まり（admin/js/people-pick.js）と、それを使う画面のテスト。node scripts/test-people-pick.mjs
// 2026-12-13 CRM改良 2-4a（ズレ一覧 P1・P2・P7／計画書の決定31・32／決め事台帳 D-ASSIGN-03・D-ROLE-03）。
// Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 担当営業の候補は、有効なスタッフ・管理者（ロール未設定を含む）だけ。練習生・閲覧のみ・倉庫・無効は出さない
//   2. 実施者の候補に練習生を出すのは、区分が「トレーニング（トレーナー立会い）」のときだけ（決定32）
//   3. トレーナーの候補は、トレーナー名簿にいて、動ける人（有効なスタッフ・管理者）だけ
//   4. 並びは「自分 → 名前順」（P7）
//   5. いま選ばれている人が候補から外れていても、別の人に化けないよう「（練習生）」などを付けて残す
//   6. 練習モードの候補（架空の名簿）はロール・名簿で絞らない（練習で自分や「練習 太郎」を選べる）
//   7. 実施の記録の保存でも、練習生がトレーニング以外の実施者になれない（画面の候補だけに頼らない）
//   8. 画面（案件詳細の担当営業・実施の記録・持ち出す人・育成の担当トレーナー）がこの部品を使っている
import assert from "node:assert/strict";
import fs from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
let P = null;
try { P = await import("../admin/js/people-pick.js"); } catch (e) { P = null; }
const SP = await import("../admin/js/support-performance.js");

const results = [];
const t = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 220) }); }
};
const need = (...names) => {
  assert.ok(P, "admin/js/people-pick.js が読み込めない");
  for (const n of names) assert.ok(P[n] !== undefined, `${n} が公開されていない`);
};
// 関数の本体（宣言の行から、同じ字下げの「}」まで）
function bodyOf(src, head) {
  const i = src.indexOf(head);
  assert.ok(i >= 0, `${head} が見つからない`);
  const ls = src.lastIndexOf("\n", i) + 1;
  const indent = /^[ \t]*/.exec(src.slice(ls, i))[0];
  const end = src.indexOf("\n" + indent + "}", i);
  return src.slice(i, end > i ? end : i + 3000);
}

const ME = "me@tadakayo.jp";
const USERS = [
  { _id: "c@tadakayo.jp", name: "佐藤 一郎", role: "staff", active: true },
  { _id: ME, name: "渡辺 自分", role: "admin", active: true },
  { _id: "a@tadakayo.jp", name: "青木 花子", role: "staff", active: true },
  { _id: "n@tadakayo.jp", name: "野村 未設定", active: true },                     // ロール未設定＝スタッフと同じ
  { _id: "t@tadakayo.jp", name: "田中 練習", role: "trainee", active: true },
  { _id: "v@tadakayo.jp", name: "鈴木 閲覧", role: "viewer", active: true },
  { _id: "w@tadakayo.jp", name: "和田 倉庫", role: "warehouse", active: true },
  { _id: "x@tadakayo.jp", name: "小川 停止", role: "staff", active: false },
  { _id: "y@tadakayo.jp", name: "山本 有効なし", role: "staff" },                  // active が無い＝無効（サーバーと同じ）
];
const ids = (choices) => choices.map((c) => c.id);

await t("担当営業: 有効なスタッフ・管理者・ロール未設定だけ。練習生・閲覧のみ・倉庫・無効は出さない（P1）", () => {
  need("peopleChoices", "PURPOSE");
  const got = ids(P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME }));
  assert.deepEqual([...got].sort(), [ME, "a@tadakayo.jp", "c@tadakayo.jp", "n@tadakayo.jp"].sort());
});

await t("並び: 自分が先頭、そのあと名前順（P7）", () => {
  need("peopleChoices", "PURPOSE");
  const got = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME }).map((c) => c.name);
  assert.equal(got[0], "渡辺 自分");
  const rest = got.slice(1);
  assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b, "ja")));
});

await t("並び: 自分のメールの大文字・小文字が違っても先頭", () => {
  need("peopleChoices", "PURPOSE");
  const got = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: "ME@Tadakayo.jp" });
  assert.equal(got[0].id, ME);
});

await t("担当営業: いまの担当が練習生なら「（練習生）」を付けて残す。消えた人は案件の氏名＋「（無効）」", () => {
  need("peopleChoices", "PURPOSE");
  const a = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME, selectedId: "t@tadakayo.jp" });
  const kept = a.find((c) => c.id === "t@tadakayo.jp");
  assert.ok(kept, "練習生の担当が選択肢から消えた");
  assert.equal(kept.name, "田中 練習（練習生）");
  const b = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME, selectedId: "gone@tadakayo.jp", fallbackName: "消えた 人" });
  assert.equal(b.find((c) => c.id === "gone@tadakayo.jp").name, "消えた 人（無効）");
  const v = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME, selectedId: "v@tadakayo.jp" });
  assert.equal(v.find((c) => c.id === "v@tadakayo.jp").name, "鈴木 閲覧（閲覧のみ）");
  const x = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME, selectedId: "x@tadakayo.jp" });
  assert.equal(x.find((c) => c.id === "x@tadakayo.jp").name, "小川 停止（無効）");
});

await t("実施者: 練習生は区分が「トレーニング」のときだけ候補に出る（決定32・P2）", () => {
  need("peopleChoices", "PURPOSE");
  for (const mode of ["", "solo", "observe"]) {
    assert.ok(!ids(P.peopleChoices(USERS, P.PURPOSE.PERFORMER, { myId: ME, mode })).includes("t@tadakayo.jp"), `区分「${mode}」で練習生が出た`);
  }
  const tr = ids(P.peopleChoices(USERS, P.PURPOSE.PERFORMER, { myId: ME, mode: "training" }));
  assert.ok(tr.includes("t@tadakayo.jp"), "トレーニングで練習生が出ない");
  for (const no of ["v@tadakayo.jp", "w@tadakayo.jp", "x@tadakayo.jp", "y@tadakayo.jp"]) assert.ok(!tr.includes(no), `${no} が出た`);
});

await t("トレーナー: 名簿にいて動ける人（有効なスタッフ・管理者）だけ（P2）", () => {
  need("peopleChoices", "PURPOSE");
  const roster = ["a@tadakayo.jp", "T@tadakayo.jp", "x@tadakayo.jp", ME];
  const got = ids(P.peopleChoices(USERS, P.PURPOSE.TRAINER, { myId: ME, trainerIds: roster }));
  assert.deepEqual(got, [ME, "a@tadakayo.jp"]); // 練習生・停止中は名簿にいても出さない。自分が先頭
  const kept = P.peopleChoices(USERS, P.PURPOSE.TRAINER, { myId: ME, trainerIds: roster, selectedId: "c@tadakayo.jp" });
  assert.equal(kept.find((c) => c.id === "c@tadakayo.jp").name, "佐藤 一郎（トレーナー名簿にいない）");
});

await t("持ち出す人: 有効なスタッフ・管理者・倉庫の人（練習生・閲覧のみは出さない）", () => {
  need("peopleChoices", "PURPOSE");
  const got = ids(P.peopleChoices(USERS, P.PURPOSE.PICKUP, { myId: ME }));
  assert.ok(got.includes("w@tadakayo.jp"));
  assert.ok(!got.includes("t@tadakayo.jp") && !got.includes("v@tadakayo.jp") && !got.includes("x@tadakayo.jp"));
  assert.equal(got[0], ME);
});

await t("練習モード: 架空の名簿はロール・名簿で絞らない（自分・練習 太郎を選べる）", () => {
  need("peopleChoices", "PURPOSE");
  const PRACTICE = [
    { _id: "practice-taro@example.jp", name: "練習 太郎", active: true },
    { _id: ME, name: "渡辺 自分", active: true },
  ];
  for (const purpose of [P.PURPOSE.ASSIGNEE, P.PURPOSE.PERFORMER, P.PURPOSE.TRAINER]) {
    const got = ids(P.peopleChoices(PRACTICE, purpose, { myId: ME, practice: true, trainerIds: [] }));
    assert.deepEqual(got, [ME, "practice-taro@example.jp"], `${purpose} で絞られた`);
  }
});

await t("選択肢の HTML: 空の行の文言・値の文字の置き換え・いまの値を残す", () => {
  need("peopleOptionsHtml", "PURPOSE");
  const html = P.peopleOptionsHtml([{ _id: 'q"<x>@tadakayo.jp', name: "<b>太郎</b>", role: "staff", active: true }],
    P.PURPOSE.ASSIGNEE, { myId: ME, blankLabel: "未割当" });
  assert.match(html, /^<option value="">未割当<\/option>/);
  assert.ok(!html.includes("<b>") && html.includes("&lt;b&gt;"), "名前を置き換えていない");
  assert.ok(html.includes('value="q&quot;&lt;x&gt;@tadakayo.jp"'), "値を置き換えていない");
});

await t("実施の記録の保存: 練習生はトレーニング以外の実施者になれない（決定32）", () => {
  const base = { date: "2026-12-15", performerId: "t@tadakayo.jp", trainerId: "a@tadakayo.jp" };
  for (const mode of ["solo", "observe"]) {
    const r = SP.buildPerformance({ ...base, mode }, USERS, "テスト", 1);
    assert.ok(r.error && /練習生/.test(r.error), `区分「${mode}」で練習生の実施者が保存できてしまう`);
  }
  const ok = SP.buildPerformance({ ...base, mode: "training" }, USERS, "テスト", 1);
  assert.ok(!ok.error && ok.performance.performerId === "t@tadakayo.jp", ok.error);
  // 練習モード（架空の名簿にロールが無い）では止めない
  const pr = SP.buildPerformance({ ...base, mode: "solo" }, [{ _id: "t@tadakayo.jp", name: "練習 太郎", active: true }], "テスト", 1);
  assert.ok(!pr.error, pr.error);
});

await t("いまの人がメールの大文字小文字だけ違う: 同じ人を2行出さず、値はいまの値のまま（レビュー低1）", () => {
  need("peopleChoices", "PURPOSE");
  const got = P.peopleChoices(USERS, P.PURPOSE.ASSIGNEE, { myId: ME, selectedId: "A@tadakayo.jp" });
  assert.equal(got.filter((c) => c.name.startsWith("青木")).length, 1, "青木さんが2行");
  assert.ok(got.some((c) => c.id === "A@tadakayo.jp" && c.name === "青木 花子"), "値がいまの値になっていない・印が付いた");
});

await t("実施の記録の保存: 実施者のメールの大文字小文字が違っても練習生を止める（レビュー低1）", () => {
  const r = SP.buildPerformance({ date: "2026-12-15", performerId: "T@tadakayo.jp", mode: "solo" }, USERS, "テスト", 1);
  assert.ok(r.error && /練習生/.test(r.error), "すり抜けた");
});

await t("選択欄: 一度作った欄で、わざと空にした選択は、作り直しても保存済みの人に戻らない（レビュー中1）", () => {
  const mk = () => { let v = ""; return { dataset: {}, innerHTML: "", get value() { return v; },
    set value(x) { v = x === "" || this.innerHTML.includes(`value="${x}"`) ? x : ""; } }; };
  const sel = mk();
  SP.fillPeopleSelect(sel, USERS, "a@tadakayo.jp", true, false, { purpose: P.PURPOSE.TRAINER, trainerIds: ["a@tadakayo.jp"] });
  assert.equal(sel.value, "a@tadakayo.jp", "保存済みの人が入らない");
  sel.value = "";                                                      // 利用者が「—」を選ぶ
  SP.fillPeopleSelect(sel, USERS, "a@tadakayo.jp", true, true, { purpose: P.PURPOSE.TRAINER, trainerIds: ["a@tadakayo.jp"] });
  assert.equal(sel.value, "", "区分を変えたら保存済みの人に戻った");
  const fresh = mk();                                                  // まだ作っていない欄は、選んでいなければ既定の人
  SP.fillPeopleSelect(fresh, USERS, "a@tadakayo.jp", false, true, { purpose: P.PURPOSE.PERFORMER });
  assert.equal(fresh.value, "a@tadakayo.jp");
});

// ---------- 画面がこの部品を使っているか ----------
await t("案件詳細: 担当営業の選択肢をこの部品（ASSIGNEE）で作る。自分の先頭・練習モードを渡す", () => {
  const src = read("admin/js/case-detail.js");
  assert.match(src, /from "\/js\/people-pick\.js"/, "people-pick.js を読み込んでいない");
  const b = bodyOf(src, "function renderAssigneeSelect(");
  assert.match(b, /peopleOptionsHtml\(\s*usersList\s*,\s*PURPOSE\.ASSIGNEE/, "ASSIGNEE で作っていない");
  assert.match(b, /myId\s*:/); assert.match(b, /practice\s*:\s*isPracticeMode\(\)/);
  assert.ok(!/localeCompare/.test(b), "画面の中で別に並べ替えている");
});

await t("実施の記録: 実施者は PERFORMER（いまの区分を渡す）、トレーナーは TRAINER（名簿を渡す）。区分を変えたら作り直す", () => {
  const src = read("admin/js/support-checklist.js");
  const b = bodyOf(src, "function fillPerfOptions(");
  assert.match(b, /PURPOSE\.PERFORMER/); assert.match(b, /PURPOSE\.TRAINER/);
  assert.match(b, /mode\s*:\s*currentPerfMode\(\)/, "いまの区分を渡していない");
  assert.match(b, /trainerIds\s*:\s*trainerIds\(/, "トレーナー名簿を渡していない");
  const sync = bodyOf(src, "function syncPerfMode(");
  assert.match(sync, /fillPerfOptions\(\s*true\s*\)/, "区分を変えても実施者の候補を作り直していない");
  // rosterIds は fillPerfOptions より前で宣言する（後ろの let を先に読むと落ちる）
  assert.ok(src.indexOf("let rosterIds") < src.indexOf("function fillPerfOptions("), "rosterIds の宣言が fillPerfOptions より後ろ");
  const sp = read("admin/js/support-performance.js");
  assert.ok(!/localeCompare/.test(sp), "support-performance.js に別の並べ替えが残っている");
});

await t("持ち出す人・育成の担当トレーナー: この部品で並べる（自分 → 名前順）", () => {
  const sup = bodyOf(read("admin/js/supply.js"), "async function loadPickupUsers(");
  assert.match(sup, /peopleChoices\(|sortPeople\(/, "持ち出す人がこの部品を使っていない");
  assert.ok(!/localeCompare/.test(sup), "持ち出す人が別に並べ替えている");
  const lr = bodyOf(read("admin/js/learning.js"), "function trainerOptions(");
  assert.match(lr, /sortPeople\(/, "育成の担当トレーナーの候補が自分 → 名前順になっていない");
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-people-pick: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-people-pick: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
