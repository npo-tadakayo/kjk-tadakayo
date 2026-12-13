// 「まとめて作る」（U9b）の判定と画面の中身の部品のテスト。node scripts/test-quote-group-create-rules.mjs
//   ・admin/js/quote-group-join-rules.js の追加分（judgeCreateState・checkCreateCandidates・groupSizeAfterCreate・planCreateAssignment・carryGroupFields）
//   ・admin/js/quote-group-create-model.js（画面の中身を作る純粋関数）
// Firestore には触れない。functions 側のコピー（.mjs）が正本と同じ答えを出すことも確かめる。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as R from "../admin/js/quote-group-join-rules.js";
import * as RF from "../functions/quote-group-join-rules.mjs";
import * as M from "../admin/js/quote-group-create-model.js";
const EP = createRequire(import.meta.url)("../functions/estimate-pricing.js");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const q = (id, o = {}) => ({ id, version: 1, status: "issued", estNo: `EST-${id}`, ...o });
const ent = (caseId, o = {}) => ({ caseId, corpName: "株式会社テスト", officeName: `事業所${caseId}`, caseNumber: 100, quoteGroupId: "", latestQuoteId: `q-${caseId}`, archived: false,
  quotes: [q(`q-${caseId}`)], ...o });

t("judgeCreateState: 発行中・見積もりなし・期限切れ・旧版だけでも作れる。申し込み済みの版があれば不可・アーカイブも不可", () => {
  assert.equal(R.judgeCreateState(ent("a")).ok, true);
  assert.equal(R.judgeCreateState(ent("a", { quotes: [], latestQuoteId: "" })).ok, true);
  assert.equal(R.judgeCreateState(ent("a", { quotes: [q("x", { status: "expired" })] })).ok, true);
  assert.equal(R.judgeCreateState(ent("a", { quotes: [q("x", { status: "superseded" })] })).ok, true);
  const acc = R.judgeCreateState(ent("a", { quotes: [q("v1", { status: "superseded" }), q("v2", { version: 2, status: "accepted" })] }));
  assert.equal(acc.ok, false); assert.equal(acc.code, "accepted_create"); assert.match(acc.reason, /申し込み済み/);
  const arc = R.judgeCreateState(ent("a", { archived: true }));
  assert.equal(arc.ok, false); assert.equal(arc.code, "archived");
});

t("checkCreateCandidates: 同じ法人で状態が良ければ ok・別の法人／法人名なし／別のまとめ／申し込み済み／アーカイブは理由つきで不可", () => {
  const base = ent("base");
  const c = R.checkCreateCandidates({ base, candidates: [
    ent("ok"), ent("ok2", { corpName: "　株式会社テスト " }), ent("diff", { corpName: "別の会社" }), ent("nocorp", { corpName: "", quotes: [q("z", { corpName: "" })] }),
    ent("grp", { quoteGroupId: "OTHER", quotes: [q("g", { groupId: "OTHER" })], latestQuoteId: "g" }), ent("acc", { quotes: [q("a1", { status: "accepted" })] }), ent("arc", { archived: true }),
    ent("none", { quotes: [], latestQuoteId: "" }), ent("base"),
  ] });
  assert.equal(c.baseOk, true);
  const code = (id) => c.results.find((r) => r.caseId === id);
  assert.equal(code("ok").ok, true); assert.equal(code("ok2").ok, true); assert.equal(code("none").ok, true);
  assert.equal(code("diff").code, "corp_diff"); assert.equal(code("nocorp").code, "corp_missing"); assert.equal(code("grp").code, "other_group");
  assert.equal(code("acc").code, "accepted_create"); assert.equal(code("arc").code, "archived");
  assert.equal(c.results.some((r) => r.caseId === "base"), false, "基準と同じ案件は無視する");
  assert.deepEqual(c.okIds.sort(), ["none", "ok", "ok2"]);
});

t("checkCreateCandidates: 基準が申し込み済み／アーカイブ／まとめの記録のずれ／法人名なし／いまのまとめに申し込み済みの事業所がある → baseReason", () => {
  assert.match(R.checkCreateCandidates({ base: ent("b", { quotes: [q("a", { status: "accepted" })] }), candidates: [] }).baseReason, /申し込み済み/);
  assert.match(R.checkCreateCandidates({ base: ent("b", { archived: true }), candidates: [] }).baseReason, /対象外/);
  assert.match(R.checkCreateCandidates({ base: ent("b", { quoteGroupId: "A", quotes: [q("g", { groupId: "B" })], latestQuoteId: "g" }), candidates: [] }).baseReason, /ずれて/);
  assert.match(R.checkCreateCandidates({ base: ent("b", { corpName: "", quotes: [q("g", { corpName: "" })] }), candidates: [] }).baseReason, /法人名/);
  const g = ent("g1", { quoteGroupId: "G", quotes: [q("qg1", { groupId: "G", groupIndex: 0 })], latestQuoteId: "qg1" });
  const mate = ent("g2", { quoteGroupId: "G", quotes: [q("qg2", { groupId: "G", groupIndex: 1, status: "accepted" })], latestQuoteId: "qg2" });
  assert.match(R.checkCreateCandidates({ base: g, candidates: [], members: [mate] }).baseReason, /申し込み済みの事業所/);
});

t("checkCreateCandidates: 基準と同じまとめの案件は member（作り直せる）・別のまとめは不可", () => {
  const base = ent("g1", { quoteGroupId: "G", quotes: [q("qg1", { groupId: "G", groupIndex: 0 })], latestQuoteId: "qg1" });
  const same = ent("g2", { quoteGroupId: "G", quotes: [q("qg2", { groupId: "G", groupIndex: 1 })], latestQuoteId: "qg2" });
  const c = R.checkCreateCandidates({ base, candidates: [same], members: [same] });
  assert.equal(c.baseOk, true); assert.equal(c.groupId, "G");
  assert.equal(c.results[0].ok, true); assert.equal(c.results[0].member, true); assert.match(c.results[0].reason, /作り直/);
});

t("groupSizeAfterCreate: 今回作る事業所と、いまのまとめの事業所の和（base は必ず入る・まとめに入っていなければ members は数えない）", () => {
  const base = ent("b");
  assert.equal(R.groupSizeAfterCreate({ base, entryIds: ["x", "y"] }), 3);
  assert.equal(R.groupSizeAfterCreate({ base, entryIds: ["b", "x"] }), 2);
  assert.equal(R.groupSizeAfterCreate({ base, members: [ent("m")], entryIds: ["b", "x"] }), 2, "まとめに入っていない基準の members は無視");
  const gb = ent("b", { quoteGroupId: "G", quotes: [q("qb", { groupId: "G" })], latestQuoteId: "qb" });
  assert.equal(R.groupSizeAfterCreate({ base: gb, members: [ent("m1"), ent("m2")], entryIds: ["b", "m1", "x"] }), 4);
});

t("planCreateAssignment: まとめが無ければ渡した順に 0..n-1・既存は今の順のまま新しい事業所はあと・作り直す事業所も同じ位置", () => {
  assert.deepEqual(R.planCreateAssignment([], ["a", "b", "c"]), [
    { caseId: "a", groupIndex: 0, groupSize: 3 }, { caseId: "b", groupIndex: 1, groupSize: 3 }, { caseId: "c", groupIndex: 2, groupSize: 3 }]);
  const ex = [{ caseId: "x", quoteId: "q1", groupIndex: 1 }, { caseId: "y", quoteId: "q2", groupIndex: 0 }, { caseId: "z", quoteId: "q3", groupIndex: 2 }];
  const p = R.planCreateAssignment(ex, ["x", "n1", "y", "n2"]);
  assert.deepEqual(p.map((r) => [r.caseId, r.groupIndex]), [["y", 0], ["x", 1], ["z", 2], ["n1", 3], ["n2", 4]]);
  assert.ok(p.every((r) => r.groupSize === 5));
  assert.equal(R.planCreateAssignment([], ["a", "a", "b"]).length, 2, "同じ案件が2回あっても1件");
});

t("carryGroupFields: まとめに入っていなければ null・前の版の groupId が案件の quoteGroupId と同じときだけ写す（古い欠けは戻さない）", () => {
  assert.equal(R.carryGroupFields("", null), null);
  assert.equal(R.carryGroupFields("", { id: "x" }), null);
  assert.deepEqual(R.carryGroupFields("G", { groupId: "G", groupIndex: 2, groupSize: 5 }), { groupId: "G", groupIndex: 2, groupSize: 5 });
  assert.deepEqual(R.carryGroupFields("G", { groupId: "G", groupIndex: 0, groupSize: 2 }), { groupId: "G", groupIndex: 0, groupSize: 2 }, "index 0 も写す");
  assert.deepEqual(R.carryGroupFields("", { groupId: "W", groupIndex: 1, groupSize: 3 }), { groupId: "W", groupIndex: 1, groupSize: 3 }, "案件に無ければ前の版の groupId");
  assert.equal(R.carryGroupFields("CASE", { groupId: "OLD", groupIndex: 1, groupSize: 3 }), null, "案件と前の版が別のまとめなら何も写さない");
  assert.equal(R.carryGroupFields("CASE", { id: "p" }), null, "案件にだけ quoteGroupId があり前の版に groupId が無い（古い欠け）→ 戻さない");
  assert.equal(R.carryGroupFields("CASE", null), null, "前の版が無ければ何も写さない");
});

t("functions 側のコピー（.mjs）が同じ答えを出す", () => {
  const base = ent("b");
  const a = R.checkCreateCandidates({ base, candidates: [ent("x"), ent("y", { corpName: "別" })] });
  const b = RF.checkCreateCandidates({ base, candidates: [ent("x"), ent("y", { corpName: "別" })] });
  assert.deepEqual(a, b);
  assert.deepEqual(R.planCreateAssignment([], ["a", "b"]), RF.planCreateAssignment([], ["a", "b"]));
  assert.deepEqual(R.carryGroupFields("G", { groupId: "G", groupIndex: 1, groupSize: 2 }), RF.carryGroupFields("G", { groupId: "G", groupIndex: 1, groupSize: 2 }));
});

// ---- 画面の中身 ----
const planDefault = (svc) => (svc ? { plan: svc === "特定施設入居者生活介護" ? "kyojyu" : "houmon", hint: `「${svc}」から選んでいます` } : { plan: "houmon", hint: "未設定" });

t("stepHeading / stepperHtml: 5つのステップ・今のステップに aria-current", () => {
  assert.equal(M.stepHeading(2), "ステップ2 / 5：事業所を選ぶ");
  assert.equal(M.stepHeading(5), "ステップ5 / 5：作成");
  const h = M.stepperHtml(3);
  assert.equal((h.match(/<li/g) || []).length, 5);
  assert.match(h, /aria-current="step"/);
  assert.equal((h.match(/aria-current/g) || []).length, 1);
});

t("selectRows: 先頭は基準（外せない）・申し込み済みは選べず理由つき・member は選べる", () => {
  const base = ent("b", { serviceType: "訪問介護" });
  const cands = [ent("ok", { serviceType: "訪問介護" }), ent("acc", { quotes: [q("a", { status: "accepted", amounts: { totalIncl: 1000 } })], latestQuoteId: "a" })];
  const chk = R.checkCreateCandidates({ base, candidates: cands });
  const rows = M.selectRows(base, cands, chk);
  assert.equal(rows[0].isBase, true); assert.equal(rows[0].ok, true);
  assert.equal(rows[1].ok, true); assert.equal(rows[2].ok, false); assert.match(rows[2].reason, /申し込み済み/);
  assert.equal(rows[2].state, "申し込み済み"); assert.equal(rows[2].total, 1000);
});

t("missingOfficeRows: 案件のある事業所は出さない・名前順", () => {
  const rows = M.missingOfficeRows([{ id: "o1", officeName: "ひ事業所" }, { id: "o2", officeName: "あ事業所" }, { id: "o3", officeName: "う" }], new Set(["o3"]));
  assert.deepEqual(rows.map((r) => r.officeName), ["あ事業所", "ひ事業所"]);
  assert.deepEqual(M.missingOfficeRows([], []), []);
});

t("validateSelection: 基準だけでは不可（2事業所以上）・20事業所まで（いまのまとめを含めて数える）", () => {
  const base = ent("b");
  assert.equal(M.validateSelection({ base, selectedIds: ["b"] }).ok, false);
  assert.match(M.validateSelection({ base, selectedIds: ["b"] }).message, /もう1つ以上/);
  assert.equal(M.validateSelection({ base, selectedIds: ["b", "x"] }).ok, true);
  const ids = ["b", ...Array.from({ length: 19 }, (_, i) => `m${i}`)];
  assert.equal(M.validateSelection({ base, selectedIds: ids }).ok, true);
  assert.equal(M.validateSelection({ base, selectedIds: [...ids, "extra"] }).ok, false);
  const gb = ent("b", { quoteGroupId: "G", quotes: [q("qb", { groupId: "G" })], latestQuoteId: "qb" });
  const v = M.validateSelection({ base: gb, members: Array.from({ length: 5 }, (_, i) => ent(`e${i}`)), selectedIds: ["b", ...Array.from({ length: 16 }, (_, i) => `n${i}`)] });
  assert.equal(v.ok, false); assert.equal(v.size, 22);
});

t("defaultEntry・validateEntry: 事業種別が空なら止める・補助対象1台以上・プランごとの最大台数", () => {
  const e = M.defaultEntry({ caseId: "a", serviceType: "" }, planDefault);
  assert.equal(e.serviceType, ""); assert.equal(e.btQty, 1);
  assert.match(M.validateEntry(e), /事業種別/);
  assert.equal(M.validateEntry({ ...e, serviceType: "訪問介護" }), "");
  assert.match(M.validateEntry({ ...e, serviceType: "訪問介護", btQty: 0, usbQty: 0 }), /1台以上/);
  assert.match(M.validateEntry({ ...e, serviceType: "x", plan: "other", btQty: 1, usbQty: 1 }), /最大1台/);
  assert.match(M.validateEntry({ ...e, serviceType: "x", plan: "kyojyu", btQty: 2, usbQty: 1 }), /最大2台/);
  assert.equal(M.validateEntry({ ...e, serviceType: "x", plan: "houmon", btQty: 2, usbQty: 1 }), "");
  assert.match(M.validateEntry({ ...e, serviceType: "x", plan: "zzz" }), /プラン/);
  assert.equal(M.defaultEntry({ caseId: "a", serviceType: "特定施設入居者生活介護" }, planDefault).plan, "kyojyu");
});

t("entriesPayload: 0台・伴走支援費なしの項目は持たせない・数値にそろえる", () => {
  const p = M.entriesPayload([{ caseId: "a", plan: "houmon", btQty: "2", usbQty: "1", btExtra: "1", usbExtra: "0", usbConnector: "C", note: " メモ ", ownReader: true, noAccompany: true }]);
  assert.deepEqual(p, [{ caseId: "a", plan: "houmon", btQty: 2, usbQty: 1, btExtra: 1, usbExtra: 0, usbConnector: "C", note: "メモ" }]);
  assert.equal(M.entriesPayload([{ caseId: "a", plan: "houmon", usbConnector: "" }])[0].usbConnector, null);
});

t("confirmModel: 事業所ごとの金額と合計（料金の正本と同じ）・旧版の置き換えの注記・金額が出せなければ合計は null", () => {
  const entries = [{ caseId: "a", plan: "houmon", btQty: 2, usbQty: 1, btExtra: 1, usbExtra: 0 }, { caseId: "b", plan: "other", btQty: 1, usbQty: 0, btExtra: 0, usbExtra: 0 }];
  const m = M.confirmModel(entries, (id) => `事業所${id}`, (plan, input) => EP.calcFromInput(plan, input), (id) => (id === "b" ? { estNo: "EST-9", version: 2 } : null));
  const want = (plan, input) => EP.calcFromInput(plan, input).calc.totalIncl;
  assert.equal(m.rows[0].total, want("houmon", entries[0]));
  assert.equal(m.rows[1].total, want("other", entries[1]));
  assert.equal(m.grand, m.rows[0].total + m.rows[1].total);
  assert.equal(m.rows[0].qty, "BT 2（追加1）・USB 1");
  assert.equal(m.rows[0].planLabel, "訪問・通所・短期滞在系");
  assert.match(m.rows[1].replaces, /EST-9（v2）は旧版になります/); assert.equal(m.rows[0].replaces, "");
  assert.equal(M.confirmModel(entries, (id) => id, null).grand, null);
  assert.equal(M.confirmModel(entries, (id) => id, () => ({ ok: false })).grand, null);
});

t("画面の HTML: 警告の文・メールを送らない旨・0台の案内・案件の無い事業所の案内とリンク・エスケープ", () => {
  const s1 = M.step1Html({ corpName: "<b>法人</b>", baseLabel: "#1 A" });
  assert.match(s1, /まとめると、申し込みは全事業所で1件の承諾書になります。どれか1件でも承諾書が通らないと、どの事業所も受注確定になりません。/);
  assert.match(s1, /作るだけで、メールは送りません。送るのは合計見積書の画面からです。/);
  assert.match(s1, /0台/); assert.ok(!s1.includes("<b>法人</b>"), "法人名はエスケープされる");
  const base = ent("b"); const chk = R.checkCreateCandidates({ base, candidates: [ent("x")] });
  const s2 = M.step2Html({ rows: M.selectRows(base, [ent("x")], chk), missing: [{ officeId: "o9", officeName: "案件なし事業所" }], checked: ["b"], baseReason: "" });
  assert.match(s2, /先に新規案件登録をしてください/); assert.match(s2, /href="\/cases\.html"/); assert.match(s2, /案件なし事業所/);
  assert.match(s2, /disabled/); // 基準はチェック済みで外せない
  const blk = M.entryBlockHtml({ i: 0, label: "L", entry: M.defaultEntry({ caseId: "a", serviceType: "" }, planDefault), needSvc: true, svcOptions: "<option value=''>選んでください</option>", err: "", planHint: "h" });
  assert.match(blk, /id="qgcSvc0"/); assert.match(blk, /role="alert"/);
  const s4 = M.step4Html({ model: { rows: [{ caseId: "a", label: "A", planLabel: "P", qty: "BT 1", total: 64000, replaces: "" }], grand: 64000 }, corpName: "法人" });
  assert.match(s4, /¥64,000/); assert.match(s4, /まとめると、申し込みは全事業所で1件の承諾書/); assert.match(s4, /メールは送りません/);
  const d = M.doneHtml({ groupId: "g&1", baseCaseId: "c 1", quotes: [{ caseId: "a", estNo: "EST-1", version: 1, totalIncl: 1000 }], labelOf: () => "A" });
  assert.match(d, /group=g%261&case=c%201/); assert.match(d, /合計見積書を開く/);
});

console.log(`OK: ${n} 件`);
