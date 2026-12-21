// 担当営業を打って絞り込んで選ぶ部品（assignee-picker.js）と、保存の正本（assignee-save.js）・結線のテスト
// node scripts/test-assignee-picker.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { filterAssignees, withUnassigned, emailLocalPart } from "../admin/js/assignee-picker.js";
import { peopleChoices, PURPOSE } from "../admin/js/people-pick.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok  ${name}`); };
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const USERS = [
  { _id: "tsukuda@tadakayo.jp", name: "次田 芳尚", role: "admin", active: true },
  { _id: "mizuno.misuzu@tadakayo.jp", name: "水野 みすず", role: "staff", active: true },
  { _id: "Sato.Taro@tadakayo.jp", name: "佐藤 太郎", role: "staff", active: true },
  { _id: "kyushi@tadakayo.jp", name: "休止 花子", role: "staff", active: false },
];
const base = () => peopleChoices(USERS, PURPOSE.ASSIGNEE, { myId: "tsukuda@tadakayo.jp" });
const all = () => withUnassigned(base());
const names = (l) => l.map((c) => c.name);

t("メールの @ の前を取り出す", () => {
  assert.equal(emailLocalPart("mizuno.misuzu@tadakayo.jp"), "mizuno.misuzu");
  assert.equal(emailLocalPart("abc"), "");
});
t("言葉が空なら全部（「未割当」が先頭・自分が次・無効は出ない）", () => {
  assert.deepEqual(names(filterAssignees(all(), "")), ["未割当", "次田 芳尚", "佐藤 太郎", "水野 みすず"]);
  assert.deepEqual(names(filterAssignees(all(), "   ")).length, 4);
});
t("漢字の名前で絞れる", () => {
  assert.deepEqual(names(filterAssignees(all(), "水野")), ["水野 みすず"]);
});
t("メールの @ の前（ローマ字）で絞れる・大文字小文字は同じ", () => {
  assert.deepEqual(names(filterAssignees(all(), "miz")), ["水野 みすず"]);
  assert.deepEqual(names(filterAssignees(all(), "SATO")), ["佐藤 太郎"]);
  assert.deepEqual(names(filterAssignees(all(), "sato.t")), ["佐藤 太郎"]);
});
t("@ より後ろ（ドメイン）では当たらない", () => {
  assert.deepEqual(names(filterAssignees(all(), "tadakayo")), []);
});
t("全角で打っても当たる", () => {
  assert.deepEqual(names(filterAssignees(all(), "ｍｉｚ")), ["水野 みすず"]);
  assert.deepEqual(names(filterAssignees(all(), "ＭＩＺＵＮＯ")), ["水野 みすず"]);
});
t("スペース区切りの複数の言葉は全部に当たる人だけ", () => {
  assert.deepEqual(names(filterAssignees(all(), "水野 miz")), ["水野 みすず"]);
  assert.deepEqual(names(filterAssignees(all(), "水野 sato")), []);
});
t("打っているあいだは「未割当」を出さない（先頭が当たりになる）。「未割当」と打てば出る", () => {
  assert.equal(filterAssignees(all(), "miz")[0].id, "mizuno.misuzu@tadakayo.jp");
  assert.deepEqual(names(filterAssignees(all(), "未割")), ["未割当"]);
});
t("該当なしは空の並び", () => {
  assert.deepEqual(filterAssignees(all(), "zzzz"), []);
});
t("いまの担当が候補から外れていても、印を付けて残る（言葉が空のとき・探せるとき）", () => {
  const ch = peopleChoices(USERS, PURPOSE.ASSIGNEE, { myId: "tsukuda@tadakayo.jp", selectedId: "kyushi@tadakayo.jp" });
  const l = withUnassigned(ch);
  assert.ok(names(filterAssignees(l, "")).some((x) => x.includes("休止 花子") && x.includes("（無効）")));
  assert.equal(filterAssignees(l, "kyushi").length, 1);
  assert.equal(l[0].name, "未割当");
});
t("外せない人を選ぶとき（振り分けた人・2026-12-21）は「未割当」を足さない", () => {
  const ch = peopleChoices(USERS, PURPOSE.ASSIGNEE, { myId: "tsukuda@tadakayo.jp" });
  const l = withUnassigned(ch, true);
  assert.equal(l.length, ch.length);
  assert.ok(!l.some((x) => x.id === ""));
  assert.deepEqual(filterAssignees(l, "未割"), []);
  assert.notEqual(l, ch); // 元の並びを渡し返さない（写し）
});
t("元の並びは変えない（絞っても自分→名前順のまま）", () => {
  assert.deepEqual(names(filterAssignees(all(), "u")), ["次田 芳尚", "水野 みすず"]); // tsukuda・mizuno に u（佐藤は Sato.Taro で u なし）。自分が先頭のまま
});

// ---- 保存の正本（assignee-save.js）----
const save = read("admin/js/assignee-save.js");
t("保存の正本: 案件に書く5つの欄と、対応記録の書き方が今までと同じ", () => {
  assert.match(save, /assignedUserId: id, assignedUserName: name, updatedAt: serverTimestamp\(\)/);
  assert.match(save, /assignedBy: currentUser\?\.email \|\| null, assignedAt: serverTimestamp\(\)/);
  assert.match(save, /subject: `担当営業変更 → \$\{name \|\| "未割当"\}`, body: `変更前: \$\{prevName\}`, attachmentUrls: \[\]/);
  assert.match(save, /type: "memo"/); assert.match(save, /caseId, type: "memo", occurredAt: serverTimestamp\(\)/);
  assert.ok(!/triagedBy/.test(save.replace(/\/\/.*$/gm, "")), "triagedBy* を書いている（ルールが止める）");
});
t("案件の画面と一覧の両方が、保存の正本を通る（直に updateDoc で担当を書かない）", () => {
  for (const f of ["admin/js/case-detail.js", "admin/js/cases.js"]) {
    const s = read(f);
    assert.match(s, /saveAssigneeToCase\(/, `${f} が保存の正本を使っていない`);
    assert.ok(!/assignedBy\s*:/.test(s), `${f} に assignedBy の直書きがある`);
  }
});

// ---- 結線 ----
t("案件の画面: <select> をやめて部品のボタン（id=assigneeSelect を残す）。説明の行と data-tip はそのまま", () => {
  const h = read("admin/case-detail.html");
  assert.ok(!/<select[^>]*id="assigneeSelect"/.test(h), "古い select が残っている");
  assert.match(h, /<button[^>]*id="assigneeSelect"[^>]*data-assignee-picker/);
  assert.match(h, /id="assigneeSelect"[^>]*aria-describedby="assigneeHint"/);
  assert.match(h, /class="field-hint" id="assigneeHint"/);
  assert.match(h, /id="assigneeSelect"[^>]*data-tip="選ぶとすぐ保存され/);
  const js = read("admin/js/case-detail.js");
  assert.match(js, /attachAssigneePicker\(/); assert.match(js, /peopleChoices\(usersList, PURPOSE\.ASSIGNEE/);
  assert.match(js, /onSaved: \(\) => renderNextStep\(\)/);
  assert.match(js, /担当営業を保存できませんでした/);
});
t("一覧: 閲覧のみは名前だけ・変えられる人にはボタン。行を開く処理は部品の操作を除く", () => {
  const js = read("admin/js/cases.js");
  assert.match(js, /canChangeAssignee = !isViewer\(myRole\)/);
  assert.match(js, /canChangeAssignee \? assigneePickerButtonHtml\(/);
  assert.match(js, /e\.target\.closest\('\[data-assignee-picker\]'\)\) return;[\s\S]*?location\.href/);
  assert.equal((js.match(/closest\('\[data-assignee-picker\]'\)/g) || []).length >= 2, true, "click と keydown の両方で除いていない");
  assert.match(js, /peopleChoices\(usersList, PURPOSE\.ASSIGNEE/);
  assert.match(js, /isPracticeMode\(\)\) usersList = practiceUsers\(user\)/);
});
t("部品: 操作の約束（ARIA・キーボード・44px・固定配置）", () => {
  const js = read("admin/js/assignee-picker.js");
  for (const a of ['"combobox"', "aria-expanded", "aria-controls", "aria-activedescendant", '"listbox"', '"option"', "aria-selected"]) assert.ok(js.includes(a), `${a} が無い`);
  for (const k of ["ArrowDown", "ArrowUp", "Enter", "Escape"]) assert.ok(js.includes(`"${k}"`), `${k} が無い`);
  assert.ok(js.includes("名前・ローマ字で探す") && js.includes("該当する人がいません"));
  const css = read("admin/css/crm.css");
  assert.match(css, /\.assignee-picker-pop\s*\{[^}]*position: fixed/);
  assert.match(css, /\.assignee-picker-opt\s*\{[^}]*min-height: 44px/);
  assert.match(css, /\.assignee-picker-input\s*\{[^}]*min-height: 44px/);
});

console.log(`合計 ${n} 件 OK`);
