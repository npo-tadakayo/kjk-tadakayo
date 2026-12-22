// 振り分け担当（2026-12-14 第1段）の純粋関数のテスト。依存なし。node scripts/test-triage-rules.mjs
//   ・設定の読み方（admin/js/triage-rules.js＝functions/triage-rules.mjs と同じ）: その県の人／県が不明は "unknownPref"／空なら []。空の行があれば保存不可・一括で空の行だけ埋める
//   ・振り分け待ちの判定（admin/js/triage-wait.js）: 担当なし・終わっていない・県で絞る
//   ・受付通知の2行（functions/notify-text.mjs）: 📍 伺える方・🧭 振り分け担当・担当あり・県が不明・まとめ
//   ・振り分けた人を書く条件（functions/accept-flow.js の shouldRecordTriage）
//   ・画面・Functions との結線（読んで確かめる）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TRIAGE_UNKNOWN_KEY, cleanEmails, triageEmailsFor, missingTriageKeys, fillEmptyTriage, triageMapForSave, prefecturesOfTriager, triagerCoversUnknown, triageKeyLabel,
} from "../admin/js/triage-rules.js";
import { isTriageWaiting, triageScope, inTriageScope, prefectureOfCase, triageWaitingCases } from "../admin/js/triage-wait.js";
import { PREFECTURES } from "../admin/js/area.js";
import * as NT from "../functions/notify-text.mjs";
import { createRequire } from "node:module";

const Flow = createRequire(import.meta.url)("../functions/accept-flow.js");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}\n${e.stack}`); process.exit(1); } };
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// ---------- 設定の読み方 ----------
t("設定の読み方: 値が無い県・空の県は空の配列（隠れた既定の人はいない）・県が不明は unknownPref の人たち", () => {
  assert.equal(PREFECTURES.length, 47);
  assert.equal(TRIAGE_UNKNOWN_KEY, "unknownPref");
  const map = { "東京都": ["a@example.test", "b@example.test"], "大阪府": [], "京都府": ["", "  "], "愛知県": "a@example.test", "unknownPref": ["u@example.test"] };
  assert.deepEqual(triageEmailsFor(map, "東京都"), ["a@example.test", "b@example.test"]);
  assert.deepEqual(triageEmailsFor(map, "大阪府"), []);             // 空にした県
  assert.deepEqual(triageEmailsFor(map, "京都府"), []);             // 空文字だけ
  assert.deepEqual(triageEmailsFor(map, "愛知県"), []);             // 配列でない値
  assert.deepEqual(triageEmailsFor(map, "北海道"), []);             // 値が無い県
  assert.deepEqual(triageEmailsFor(map, ""), ["u@example.test"]);   // 県が不明
  assert.deepEqual(triageEmailsFor(map, null), ["u@example.test"]);
  assert.deepEqual(triageEmailsFor({ "東京都": ["a@example.test"] }, ""), []); // 県が不明の行が空
  assert.deepEqual(triageEmailsFor(undefined, "東京都"), []);       // 設定そのものが無い
  assert.deepEqual(triageEmailsFor(null, ""), []);
});
t("設定の読み方: 重複（大文字小文字の違いも）・空白を整える", () => {
  assert.deepEqual(cleanEmails([" A@example.test ", "a@example.test", "", null, "b@example.test"]), ["A@example.test", "b@example.test"]);
  assert.deepEqual(cleanEmails(undefined), []);
});
t("保存できるか: 空の行（47県＋県が不明）があれば missingTriageKeys が返す", () => {
  const all = Object.fromEntries([...PREFECTURES, TRIAGE_UNKNOWN_KEY].map((k) => [k, ["a@example.test"]]));
  assert.deepEqual(missingTriageKeys(all, PREFECTURES), []);                 // 全部入っていれば保存できる
  assert.deepEqual(missingTriageKeys({}, PREFECTURES).length, 48);           // 何も無ければ48行すべて
  assert.equal(missingTriageKeys({}, PREFECTURES)[47], "unknownPref");
  assert.deepEqual(missingTriageKeys({ ...all, "沖縄県": [] }, PREFECTURES), ["沖縄県"]);
  assert.deepEqual(missingTriageKeys({ ...all, "unknownPref": ["", " "] }, PREFECTURES), ["unknownPref"]); // 県が不明だけ空でも止める
  const part = { ...all }; delete part["北海道"]; delete part["東京都"]; delete part["unknownPref"];
  assert.deepEqual(missingTriageKeys(part, PREFECTURES), ["北海道", "東京都", "unknownPref"]);               // 県の並び順→最後に県が不明
  assert.deepEqual(missingTriageKeys(null, ["東京都"]), ["東京都", "unknownPref"]);
  assert.equal(triageKeyLabel("unknownPref"), "県が分からない問い合わせ");
  assert.equal(triageKeyLabel("東京都"), "東京都");
});
t("全部の県に同じ人を入れる: 空の行だけに入れる・入っている行は変えない・元を書き換えない", () => {
  const draft = { "東京都": ["keep@example.test"], "大阪府": [], "unknownPref": ["u@example.test"] };
  const snap = JSON.stringify(draft);
  const out = fillEmptyTriage(draft, PREFECTURES, ["x@example.test", "X@example.test", "y@example.test"]);
  assert.equal(JSON.stringify(draft), snap, "元の下書きを書き換えた");
  assert.deepEqual(out["東京都"], ["keep@example.test"]);                    // 入っている行は変えない
  assert.deepEqual(out["unknownPref"], ["u@example.test"]);                   // 県が不明も入っていれば変えない
  assert.deepEqual(out["大阪府"], ["x@example.test", "y@example.test"]);      // 空の行（重複は整える）
  assert.deepEqual(out["沖縄県"], ["x@example.test", "y@example.test"]);      // 値が無い行
  assert.deepEqual(missingTriageKeys(out, PREFECTURES), []);                  // これで保存できる
  assert.notEqual(out["大阪府"], out["沖縄県"]);                               // 配列を使い回さない
  // 県が不明も空なら入れる
  assert.deepEqual(fillEmptyTriage({}, PREFECTURES, ["x@example.test"])["unknownPref"], ["x@example.test"]);
  // 人を選ばなければ何も入れない
  assert.deepEqual(missingTriageKeys(fillEmptyTriage({}, PREFECTURES, []), PREFECTURES).length, 48);
  assert.deepEqual(missingTriageKeys(fillEmptyTriage({}, PREFECTURES, ["", "  "]), PREFECTURES).length, 48);
});
t("保存する値: 47県＋unknownPref の48行・メールを整える（次田さんなどの既定は入れない）", () => {
  const full = fillEmptyTriage({ "東京都": [" a@example.test "] }, PREFECTURES, ["b@example.test"]);
  const save = triageMapForSave(full, PREFECTURES);
  assert.equal(Object.keys(save).length, 48);
  assert.deepEqual(save["東京都"], ["a@example.test"]);
  assert.deepEqual(save["unknownPref"], ["b@example.test"]);
  for (const k of Object.keys(save)) assert.ok(save[k].length >= 1, k);
  const empty = triageMapForSave({}, PREFECTURES);                            // 空のまま作っても既定は入らない（画面が先に止める）
  assert.ok(Object.values(empty).every((v) => v.length === 0));
  assert.equal(Object.keys(triageMapForSave(undefined, PREFECTURES)).length, 48);
});
t("受け持つ県: 未設定の県はだれの受け持ちでもない・県が不明は別に持つ", () => {
  const map = { "東京都": ["a@example.test"], "大阪府": ["A@example.test", "b@example.test"], "unknownPref": ["u@example.test", "a@example.test"] };
  assert.deepEqual(prefecturesOfTriager(map, "a@example.test", PREFECTURES), ["東京都", "大阪府"]); // 大文字小文字は同じ人
  assert.deepEqual(prefecturesOfTriager(map, "b@example.test", PREFECTURES), ["大阪府"]);
  assert.deepEqual(prefecturesOfTriager(map, "u@example.test", PREFECTURES), []);                  // 県が不明の担当は県の受け持ちには入らない
  assert.deepEqual(prefecturesOfTriager(map, "nobody@example.test", PREFECTURES), []);
  assert.deepEqual(prefecturesOfTriager(map, "", PREFECTURES), []);
  assert.equal(triagerCoversUnknown(map, "U@example.test"), true);
  assert.equal(triagerCoversUnknown(map, "a@example.test"), true);
  assert.equal(triagerCoversUnknown(map, "b@example.test"), false);
  assert.equal(triagerCoversUnknown({}, "a@example.test"), false);
  assert.equal(triagerCoversUnknown(map, ""), false);
});

// ---------- 振り分け待ち ----------
const kase = (o = {}) => ({ _id: "c", status: 1, assignedUserId: null, officeId: "o-tokyo", ...o });
const offices = { "o-tokyo": { prefecture: "東京都" }, "o-osaka": { prefecture: "大阪府" }, "o-addr": { address: "福岡県福岡市博多区1-1" }, "o-none": {} };
t("振り分け待ちの条件: 担当なし・対象外でない・失注／完了でない", () => {
  assert.equal(isTriageWaiting(kase()), true);
  for (const st of [1, 2, 3, 5, 7, 12]) assert.equal(isTriageWaiting(kase({ status: st })), true, `status ${st}`);
  assert.equal(isTriageWaiting(kase({ status: 4 })), false);  // 失注
  assert.equal(isTriageWaiting(kase({ status: 13 })), false); // 完了
  assert.equal(isTriageWaiting(kase({ assignedUserId: "a@example.test" })), false);
  assert.equal(isTriageWaiting(kase({ assignedUserId: "  " })), true);
  assert.equal(isTriageWaiting(kase({ archived: true })), false);
  assert.equal(isTriageWaiting(kase({ mergedInto: "x" })), false);
  assert.equal(isTriageWaiting(null), false);
});
t("案件の県: 事業所の都道府県 → 住所から推定 → 不明", () => {
  assert.equal(prefectureOfCase(kase(), offices), "東京都");
  assert.equal(prefectureOfCase(kase({ officeId: "o-addr" }), offices), "福岡県");
  assert.equal(prefectureOfCase(kase({ officeId: "o-none" }), offices), "");
  assert.equal(prefectureOfCase(kase({ officeId: "x" }), offices), "");
});
t("振り分け待ちの範囲: 管理者は全部。担当の人は受け持つ県だけ（県が不明の担当は県が不明の分も）", () => {
  const settings = { triageAssignees: { "東京都": ["tri@example.test"], "大阪府": ["tri@example.test", "o@example.test"], "unknownPref": ["u@example.test"] } };
  const cases = [
    kase({ _id: "tokyo" }), kase({ _id: "osaka", officeId: "o-osaka" }), kase({ _id: "fukuoka", officeId: "o-addr" }),
    kase({ _id: "unknown", officeId: "o-none" }), kase({ _id: "done", status: 13 }), kase({ _id: "taken", assignedUserId: "x@example.test" }),
  ];
  const ids = (ctx) => triageWaitingCases(cases, { settings, officesById: offices, ...ctx }).map((c) => c._id);
  assert.deepEqual(ids({ myEmail: "any@example.test", isAdmin: true }), ["tokyo", "osaka", "fukuoka", "unknown"]);
  assert.deepEqual(ids({ myEmail: "tri@example.test", isAdmin: false }), ["tokyo", "osaka"]);
  assert.deepEqual(ids({ myEmail: "o@example.test", isAdmin: false }), ["osaka"]);
  assert.deepEqual(ids({ myEmail: "u@example.test", isAdmin: false }), ["unknown"]);   // 県が不明の担当は県が不明の分だけ
  assert.deepEqual(ids({ myEmail: "nobody@example.test", isAdmin: false }), []);
  // 次田さんのような特別扱いは無い: 管理者でも担当でもなければ何も出ない
  assert.deepEqual(ids({ myEmail: "yoshinao-tsukuda@tadakayo.jp", isAdmin: false }), []);
  // 設定が無い（だれも入っていない）なら、管理者でない人には何も出ない
  assert.deepEqual(triageWaitingCases(cases, { settings: {}, officesById: offices, myEmail: "tri@example.test", isAdmin: false }), []);
  const sc = triageScope({ settings, myEmail: "tri@example.test", isAdmin: false });
  assert.equal(inTriageScope("", sc), false);          // 県が不明は、県が不明の担当と管理者だけ
  assert.equal(inTriageScope("大阪府", sc), true);
  assert.equal(inTriageScope("", { all: true, prefectures: [], unknown: true }), true);
  assert.equal(inTriageScope("", triageScope({ settings, myEmail: "u@example.test", isAdmin: false })), true);
  assert.equal(inTriageScope("東京都", triageScope({ settings, myEmail: "u@example.test", isAdmin: false })), false);
});

// ---------- 受付通知の2行 ----------
const U = (id, name, extra = {}) => ({ email: `${id}@example.test`, displayName: name, chatUserId: id, ...extra });
const m = (id) => `<users/${id}>`;
t("🧭 振り分け担当: メンション・県名・複数人・ほかN名・県が不明", () => {
  assert.equal(NT.triageMentionLine([U("111111", "次田")], "東京都"), `🧭 振り分け担当（東京都）: ${m("111111")}`);
  assert.equal(NT.triageMentionLine([U("111111", "A"), U("222222", "B")], "東京都"), `🧭 振り分け担当（東京都）: ${m("111111")} ${m("222222")}`);
  assert.equal(NT.triageMentionLine([U("111111", "A")], ""), `🧭 振り分け担当（県が不明）: ${m("111111")}`);
  // chat のユーザーIDが無い人は名前だけ（メンションにならない普通の文字）
  assert.equal(NT.triageMentionLine([{ email: "x@example.test", displayName: "名無 太郎" }], "東京都"), "🧭 振り分け担当（東京都）: 名無 太郎さん");
  assert.equal(NT.triageMentionLine([], "東京都"), "");
  const many = Array.from({ length: 12 }, (_, i) => U(String(100000 + i), `P${i}`));
  const line = NT.triageMentionLine(many, "東京都", { max: 10 });
  assert.ok(line.endsWith("ほか2名") && line.split("<users/").length === 11, line);
  // 県名・名前に Chat の書式・メンションに化ける記号が入っていても無害にする
  assert.equal(NT.triageMentionLine([{ email: "x@example.test", displayName: "<users/all>" }], "<b>東京</b>"), "🧭 振り分け担当（b東京/b）: users/allさん");
});
t("👤 担当（assigneeLine）・🧭 振り分け（triagedLine）", () => {
  assert.equal(NT.assigneeLine(U("123456", "職員 一郎")), `👤 担当: ${m("123456")}`);
  assert.equal(NT.assigneeLine({ name: "職員 一郎" }), "👤 担当: 職員 一郎さん");          // chatUserId が無い人
  assert.equal(NT.assigneeLine(null), "");
  assert.equal(NT.assigneeLine({ name: "<users/all>" }), "👤 担当: users/allさん");
  assert.equal(NT.triagedLine("管理 太郎"), "🧭 振り分け: 管理 太郎さん");
  assert.equal(NT.triagedLine(""), "");
  assert.equal(NT.triagedLine(null), "");
  assert.equal(NT.triagedLine("<users/1>"), "🧭 振り分け: users/1さん");                   // メンションに化けない
});
t("担当あり: 👤 担当 → 🧭 振り分けた人（📍 と振り分け担当は出さない）", () => {
  const area = [U("444444", "伺え", { serviceAreas: ["大阪府"], active: true, role: "staff" })];
  const p = { prefecture: "大阪府", areaUsers: area, triageUsers: [U("333333", "振分")], assignee: U("222222", "職員 一郎") };
  assert.deepEqual(NT.intakeAssignLines({ ...p, triagedName: "管理 太郎" }), [`👤 担当: ${m("222222")}`, "🧭 振り分け: 管理 太郎さん"]);
  assert.deepEqual(NT.intakeAssignLines(p), [`👤 担当: ${m("222222")}`]);                  // 振り分けの記録が無い
  assert.deepEqual(NT.intakeAssignLines({ ...p, assignee: { name: "職員 一郎" } }), ["👤 担当: 職員 一郎さん"]);
  assert.deepEqual(NT.intakeAssignLines({ ...p, triagedName: "<users/1>" }), [`👤 担当: ${m("222222")}`, "🧭 振り分け: users/1さん"]);
});
t("2行（intakeAssignLines）: 伺える方＋振り分け担当／担当ありは👤の行／県が不明は伺える方なし", () => {
  const area = [U("444444", "伺え", { serviceAreas: ["大阪府"], active: true, role: "staff" })];
  const tri = [U("333333", "振分")];
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: area, triageUsers: tri }),
    [`📍 伺える方（大阪府）: 伺えさん`, `🧭 振り分け担当（大阪府）: ${m("333333")}`]);
  // 伺える人がいなければ 📍 は出さない
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: [], triageUsers: tri }), [`🧭 振り分け担当（大阪府）: ${m("333333")}`]);
  // 練習生・無効の人は伺える方に出さない（今までの絞り込み）
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: [U("555555", "練習", { serviceAreas: ["大阪府"], active: true, role: "trainee" })], triageUsers: tri }),
    [`🧭 振り分け担当（大阪府）: ${m("333333")}`]);
  // 担当が決まっている（名前だけで渡す形）: 「👤 担当」だけ
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: area, triageUsers: tri, assignedName: "職員 一郎" }),
    ["👤 担当: 職員 一郎さん"]);
  // 県が不明: 伺える方は出さず、振り分け担当（県が不明）
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "", areaUsers: area, triageUsers: [U("111111", "次田")] }), [`🧭 振り分け担当（県が不明）: ${m("111111")}`]);
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "", areaUsers: [], triageUsers: [], assignedName: "職員 一郎" }), ["👤 担当: 職員 一郎さん"]);
  // 振り分け担当がだれもいない: 「未設定」（メンションなし）・県が不明なら「県が不明」
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: area, triageUsers: [] }),
    [`📍 伺える方（大阪府）: 伺えさん`, "🧭 振り分け担当（大阪府）: 未設定"]);
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "", areaUsers: area, triageUsers: [] }), ["🧭 振り分け担当（県が不明）: 未設定"]);
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "東京都" }), ["🧭 振り分け担当（東京都）: 未設定"]);
  assert.equal(NT.triageUnsetLine(""), "🧭 振り分け担当（県が不明）: 未設定");
  assert.ok(!NT.triageUnsetLine("東京都").includes("<users/"));
  // 担当が決まっていれば、振り分け担当が空でも「未設定」は出ない
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "大阪府", triageUsers: [], assignedName: "職員 一郎" }), ["👤 担当: 職員 一郎さん"]);
});
t("まとめ（groupIntakeLines）: 全部同じなら1組・違えば案件ごとに見出し付き", () => {
  const a = ["📍 伺える方（東京都）: x", "🧭 振り分け担当（東京都）: y"];
  assert.deepEqual(NT.groupIntakeLines([{ caseNumber: 1, lines: a }, { caseNumber: 2, lines: a }]), a);
  assert.deepEqual(NT.groupIntakeLines([{ caseNumber: 1, lines: a }]), a);
  const b = ["🧭 振り分け担当（大阪府）: z"];
  assert.deepEqual(NT.groupIntakeLines([{ caseNumber: 1, lines: a }, { caseNumber: 2, lines: b }]), ["案件 #1", ...a, "案件 #2", ...b]);
  assert.deepEqual(NT.groupIntakeLines([{ caseNumber: 1, lines: a }, { caseNumber: 2, lines: [] }]), a); // 行が無い案件は数えない
  assert.deepEqual(NT.groupIntakeLines([]), []);
  assert.deepEqual(NT.groupIntakeLines(null), []);
});
t("隠れた既定の人（次田さん）は無い: 読む側のファイルに既定のメール・名前が残っていない", () => {
  for (const f of ["admin/js/triage-rules.js", "admin/js/triage-ui.js", "admin/js/triage-wait.js", "admin/js/settings.js", "functions/notify-text.mjs", "functions/triage-rules.mjs"]) {
    assert.ok(!/TRIAGE_DEFAULT|isTriageDefault|yoshinao-tsukuda/.test(read(f)), f);
  }
  assert.equal(NT.TRIAGE_DEFAULT_EMAIL, undefined);
  assert.equal(NT.TRIAGE_DEFAULT_NAME, undefined);
});

// ---------- 振り分けた人を書く条件 ----------
const tsx = (ms) => ({ toMillis: () => ms });
t("shouldRecordTriage: 空→人・assignedBy あり・assignedAt が変わった・まだ入っていない", () => {
  const b = { assignedUserId: null };
  const a = { assignedUserId: "s@example.test", assignedBy: "a@example.test", assignedAt: tsx(1) };
  assert.equal(Flow.shouldRecordTriage(b, a), true);
  assert.equal(Flow.shouldRecordTriage({}, a), true);
  assert.equal(Flow.shouldRecordTriage(b, { ...a, assignedBy: "s@example.test" }), true);          // 自分で自分も書く
  assert.equal(Flow.shouldNotifyAssign(b, { ...a, assignedBy: "s@example.test" }), true);          // 通知の判定とは別（通知の取りやめは index.js の isSelfAssign）
  assert.equal(Flow.shouldRecordTriage({ assignedUserId: "x@example.test" }, a), false);           // 付け替え
  assert.equal(Flow.shouldRecordTriage(b, { ...a, triagedBy: "old@example.test" }), false);        // 一度入ったら上書きしない
  assert.equal(Flow.shouldRecordTriage(b, { ...a, assignedBy: "" }), false);                        // 決めた人がいない
  const { assignedBy, ...noBy } = a; assert.equal(Flow.shouldRecordTriage(b, noBy), false);        // 統合
  assert.equal(Flow.shouldRecordTriage(b, { assignedUserId: "s@example.test", assignedBy: "a@example.test" }), false); // assignedAt なし
  assert.equal(Flow.shouldRecordTriage({ assignedAt: tsx(1) }, { ...a, assignedAt: tsx(1) }), false); // assignedAt が変わっていない
  assert.equal(Flow.shouldRecordTriage(b, { ...a, archived: true }), false);
  assert.equal(Flow.shouldRecordTriage(b, { ...a, mergedInto: "z" }), false);
  assert.equal(Flow.shouldRecordTriage(b, { ...a, assignedUserId: null }), false);                 // 担当を外した
  // 書き込み後の再発火（triagedBy が入った後・担当は変わらない）: 通知の判定も記録の判定も false
  const done = { ...a, triagedBy: "a@example.test" };
  assert.equal(Flow.shouldNotifyAssign(done, done), false);
  assert.equal(Flow.shouldRecordTriage(done, done), false);
});


// ---------- 通知の文面（文字列で確かめる・2026-12-14 レビュー指摘）----------
t("通知の文面: 県が違う2案件のまとめは「案件 #番号」の見出しで分かれる／全部同じなら1組", () => {
  const area = [U("444444", "伺え", { serviceAreas: ["大阪府"], active: true, role: "staff" })];
  const osaka = NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: area, triageUsers: [U("333333", "振分")] });
  const tokyo = NT.intakeAssignLines({ prefecture: "東京都", areaUsers: [], triageUsers: [U("111111", "次田")] });
  assert.equal(NT.groupIntakeLines([{ caseNumber: 12, lines: osaka }, { caseNumber: 34, lines: tokyo }]).join("\n"),
    ["案件 #12", "📍 伺える方（大阪府）: 伺えさん", "🧭 振り分け担当（大阪府）: <users/333333>",
      "案件 #34", "🧭 振り分け担当（東京都）: <users/111111>"].join("\n"));
  assert.equal(NT.groupIntakeLines([{ caseNumber: 12, lines: osaka }, { caseNumber: 34, lines: osaka }]).join("\n"),
    ["📍 伺える方（大阪府）: 伺えさん", "🧭 振り分け担当（大阪府）: <users/333333>"].join("\n"));
  // 担当ありと担当なしは同じ県でも分ける
  const assigned = NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: area, triageUsers: [], assignedName: "職員 一郎" });
  assert.equal(NT.groupIntakeLines([{ caseNumber: 1, lines: osaka }, { caseNumber: 2, lines: assigned }]).join("\n"),
    ["案件 #1", ...osaka, "案件 #2", "👤 担当: 職員 一郎さん"].join("\n"));
});
t("通知の文面: 担当あり・県が不明・メンションの形・chatUserId の無い人はメールを出さず「名前さん」", () => {
  assert.equal(NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: [], triageUsers: [], assignedName: "職員 一郎" }).join("\n"), "👤 担当: 職員 一郎さん");
  assert.equal(NT.intakeAssignLines({ prefecture: "", triageUsers: [U("111111", "次田")] }).join("\n"), "🧭 振り分け担当（県が不明）: <users/111111>");
  const noChat = { email: "secret-mail@example.test", displayName: "連絡 太郎" };
  const line = NT.intakeAssignLines({ prefecture: "大阪府", areaUsers: [{ ...noChat, serviceAreas: ["大阪府"], active: true, role: "staff" }], triageUsers: [noChat] }).join("\n");
  assert.equal(line, "📍 伺える方（大阪府）: 連絡 太郎さん\n🧭 振り分け担当（大阪府）: 連絡 太郎さん");
  assert.ok(!line.includes("secret-mail") && !line.includes("@"), line);
  assert.match(NT.intakeAssignLines({ prefecture: "大阪府", triageUsers: [U("123456", "x")] })[0], /^🧭 振り分け担当（大阪府）: <users\/123456>$/);
});

// ---------- 県の決め方: 画面（振り分け待ち）と Functions（受付通知）が同じ県を出す ----------
{
  const AreaFn = await import("../functions/area.mjs");
  const cases = [
    [{ officeId: "o" }, { prefecture: "東京都", city: "千代田区", address: "大阪府大阪市1" }, "東京都"],          // 事業所の県が最優先
    [{ officeId: "o" }, { city: "福岡市", address: "福岡県福岡市博多区1-1" }, "福岡県"],                          // city だけで県が空 → 事業所の住所から
    [{ officeId: "o" }, { city: "福岡市" }, ""],                                                                    // どこにも県が無い
    [{ officeId: "o", address: "愛知県名古屋市中区1-1" }, { city: "名古屋市" }, "愛知県"],                          // 事業所に住所が無ければ案件の住所
    [{ officeId: "o", address: "愛知県名古屋市中区1-1" }, { address: "福岡県福岡市博多区1-1" }, "福岡県"],           // 事業所の住所が案件の住所に勝つ
    [{ officeId: "o", address: "愛知県名古屋市中区1-1" }, { address: "住所不明の文字列" }, "愛知県"],               // 事業所の住所が読めなければ案件の住所
    [{ officeId: "o", address: "高崎市上滝町935" }, {}, "群馬県"],                                                   // 県が省略された住所は市から推定
    [{ officeId: "none", address: "北海道札幌市中央区1" }, undefined, "北海道"],                                     // 事業所が無い
    [{ officeId: "o" }, {}, ""],
  ];
  for (const [kaseObj, office, want] of cases) {
    const byId = office === undefined ? {} : { o: office };
    const kase2 = { ...kaseObj, officeId: office === undefined ? "none" : "o" };
    assert.equal(prefectureOfCase(kase2, byId), want, JSON.stringify([kaseObj, office]));          // 画面（振り分け待ち）
    assert.equal(((AreaFn.areaOf(kase2, byId)) || {}).prefecture || "", want, "Functions: " + JSON.stringify([kaseObj, office]));
  }
  n++;
}
t("県の決め方: functions/area.mjs は admin/js/area.js と同じ・index.js はそれを使う", () => {
  assert.equal(read("functions/area.mjs"), read("admin/js/area.js"));
  const idx = read("functions/index.js");
  assert.match(idx, /import\("\.\/area\.mjs"\)/);
  assert.match(idx, /prefectureOfOffice\(item\.officeId, kase\)/);
  assert.match(idx, /ar\.areaOf\(\{ officeId: "o", address: \(kase && kase\.address\)/);
});

// ---------- 結線（読んで確かめる） ----------
t("結線: Functions（index.js）", () => {
  const idx = read("functions/index.js");
  // 通知しない return（自分で自分）より前に記録する
  const rec = idx.indexOf("await recordTriagedBy(caseId, before, after)");
  const selfRet = idx.indexOf('if (nt.isSelfAssign(assignee, by))');
  assert.ok(rec > 0 && selfRet > rec, "記録は自分で自分の return より前");
  assert.match(idx, /async function recordTriagedBy[\s\S]*db\.runTransaction[\s\S]*cur\.triagedBy[\s\S]*tx\.update\(ref, \{ triagedBy: by, triagedByName: name, triagedAt:/);
  // 受付通知: 5種類すべてで intakeLinesFor を付ける（【新規】【追記】【見積】×2【受注】×4）
  assert.equal((idx.match(/intakeLinesFor\(/g) || []).length, 1 + 7 + 0, "呼び出し（定義1＋【追記】【新規】【見積】2・【受注】4）");
  for (const re of [
    /NOTIFY_HEADS\.lpAppend\}[^\n]*\$\{intakeLp\}/,
    /NOTIFY_HEADS\[lpNewHeadKey\(intent\)\]\}[^\n]*\$\{intakeNew\}/,
    /NOTIFY_HEADS\.quote\}見積もり作成 [^\n]*\$\{intakeQ\}/,
    /\+ intakeG,/,
    /acceptChatSupplyLine\(\[acc\]\) \+ intakeOrder/,
    /acceptChatSupplyLine\(outs\) \+ intakeOrder/,
    /acceptChatSupplyLine\(newly\) \+ intakeA/,
    /acceptChatSupplyLine\(\[acc\]\) \+ intakeAq/,
  ]) assert.match(idx, re, String(re));
  // 【見積】の通知: 設定 notifyQuoteChat がオフでも、新しい案件ができたときは送る（2026-12-20）
  assert.match(idx, /if \(notifySettings\.notifyQuoteChat === true \|\| r\.created === true\) \{/);
  assert.match(idx, /const quoteNotifyAll = notifySettings\.notifyQuoteChat === true;\n\s*const toNotify = oks\.filter\(\(r\) => !r\.duplicate && \(quoteNotifyAll \|\| r\.created === true\)\);\n\s*if \(toNotify\.length > 0\) \{/);
  assert.match(idx, /loadTriage = \(\) => \(_tr \|\|= import\("\.\/triage-rules\.mjs"\)\)/);
});
t("結線: ルール・設定・ホーム・案件一覧", () => {
  assert.match(read("firestore.rules"), /caseTriageUntouched\(\)[\s\S]*affectedKeys\(\)\.hasAny\(\['triagedBy', 'triagedByName', 'triagedAt', 'triageChangedAt', 'triageChangedBy', 'triageChangedByName'\]\)/);
  assert.match(read("firestore.rules"), /allow update: if isEditor\(\) && caseStatusChangeAllowed\(\) && caseTriageUntouched\(\)/);
  const st = read("admin/js/settings.js");
  assert.match(st, /triageAssignees/); assert.match(st, /triageMapForSave/);
  // 保存前に空の行を止める・一括ボタン
  assert.match(st, /missingTriageKeys\(triageDraft, PREFECTURES\)[\s\S]{0,200}triageInvalid = true[\s\S]{0,300}振り分け担当が空の県があります：[\s\S]{0,300}return;\s*\}\s*try\{\s*await setDoc\(doc\(db,"appConfig","settings"\)/);
  assert.match(st, /fillEmptyTriage\(triageDraft, PREFECTURES, picked\)/);
  assert.match(read("admin/settings.html"), /id="triageBulkBtn"[^>]*>全部の県に同じ人を入れる/);
  assert.match(read("admin/settings.html"), /id="triageList"/);
  const dash = read("admin/js/dashboard.js");
  assert.match(dash, /triageWaitingCases/); assert.match(dash, /triage=wait/);
  const cs = read("admin/js/cases.js");
  assert.match(cs, /triageWaitingCases|isTriageWaiting/); assert.match(cs, /triageFilter/);
  assert.match(read("admin/cases.html"), /id="triageFilter"/);
});

t("未設定の県は「県が分からない問い合わせ」の担当を代わりに鳴らす（2026-12-23）", () => {
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "宮崎県", triageUsers: [U("111111", "次田")], triageSubstitute: true }),
    [`🧭 振り分け担当（宮崎県・未設定のため代わり）: ${m("111111")}`]);
  // 県が不明のときは「代わり」と書かない（もともと県が分からない問い合わせの担当）
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "", triageUsers: [U("111111", "次田")], triageSubstitute: true }),
    [`🧭 振り分け担当（県が不明）: ${m("111111")}`]);
  // 代わりもいなければ「未設定」
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "宮崎県", triageUsers: [], triageSubstitute: false }), ["🧭 振り分け担当（宮崎県）: 未設定"]);
  // 担当がいれば代わりは関係ない
  assert.deepEqual(NT.intakeAssignLines({ prefecture: "宮崎県", triageUsers: [U("111111", "次田")], triageSubstitute: true, assignee: U("222222", "島田") }),
    [`👤 担当: ${m("222222")}`]);
  // index.js が県の担当がいないときに unknownPref を読む
  const idx = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  assert.match(idx, /triageEmailsFor\(settings\.triageAssignees, ""\)/);
  assert.match(idx, /triageSubstitute/);
});
console.log(`ok triage-rules（${n}件）`);
