// 1件ずつ作った見積もりを「まとめ見積もり」に入れる・外すときの判定（admin/js/quote-group-join-rules.js）のテスト。node scripts/test-quote-group-join-rules.mjs
// 2026-12-13 画面の改良 第4弾 U9a。Firestore には触れない。functions 側のコピー（.mjs）が正本と同じ答えを出すことも確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../admin/js/quote-group-join-rules.js";
import * as RF from "../functions/quote-group-join-rules.mjs";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const NOW = Date.parse("2026-12-13T00:00:00Z");
const FUTURE = NOW + 10 * 86400000, PAST = NOW - 86400000;
const q = (id, o = {}) => ({ id, version: 1, status: "issued", validUntil: FUTURE, estNo: `EST-${id}`, ...o });
const ent = (caseId, o = {}) => ({ caseId, corpName: "株式会社テスト", officeName: `事業所${caseId}`, caseNumber: 100, quoteGroupId: "", latestQuoteId: `q-${caseId}`,
  quotes: [q(`q-${caseId}`)], ...o });

t("normalizeCorpName: 全角半角・空白をそろえる。株式会社の有無・括弧は直さない", () => {
  assert.equal(R.normalizeCorpName("　株式会社　テスト  "), "株式会社 テスト");
  assert.equal(R.normalizeCorpName("ＡＢＣ　ｸﾞﾙｰﾌﾟ"), "ABC グループ");
  assert.equal(R.normalizeCorpName("テスト(株)"), "テスト(株)");
  assert.notEqual(R.normalizeCorpName("株式会社テスト"), R.normalizeCorpName("テスト"));
  assert.equal(R.normalizeCorpName(null), "");
});
t("tsMs: Timestamp 風・Date・数値・秒", () => {
  assert.equal(R.tsMs({ toMillis: () => 5 }), 5);
  assert.equal(R.tsMs({ toDate: () => new Date(7) }), 7);
  assert.equal(R.tsMs(new Date(9)), 9);
  assert.equal(R.tsMs({ seconds: 2 }), 2000);
  assert.equal(R.tsMs(null), null);
});
t("pickLatest: latestQuoteId を優先・無ければ旧版でない中の最高版", () => {
  const e = ent("a", { latestQuoteId: "", quotes: [q("v1", { version: 1, status: "superseded" }), q("v2", { version: 2 })] });
  assert.equal(R.pickLatest(e).id, "v2");
  assert.equal(R.pickLatest({ ...e, latestQuoteId: "v1" }).id, "v1");
  assert.equal(R.pickLatest(ent("b", { quotes: [] })), null);
});
t("judgeQuoteState: 発行中・最新・期限内は通る", () => {
  assert.equal(R.judgeQuoteState(ent("a"), NOW).ok, true);
});
t("judgeQuoteState: 見積もりなし・申し込み済み・期限切れ・旧版・発行中でない", () => {
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [] }), NOW).code, "no_quote");
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { version: 2 }), q("o", { version: 1, status: "accepted" })] }), NOW).code, "accepted");
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { validUntil: PAST })] }), NOW).code, "expired");
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { validUntil: NOW })] }), NOW).code, "expired"); // ちょうどは切れ
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { status: "expired" })] }), NOW).code, "expired");
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { version: 1 }), q("n", { version: 2 })] }), NOW).code, "not_latest");
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { status: "superseded" })] }), NOW).code, "not_issued");
  assert.match(R.judgeQuoteState(ent("a", { quotes: [] }), NOW).reason, /見積もりがありません/);
});
t("checkJoinCandidates: 同じ法人の2件は入れられる（新しいまとめ）", () => {
  const r = R.checkJoinCandidates({ base: ent("a"), candidates: [ent("b"), ent("c")], nowMs: NOW });
  assert.equal(r.ok, true); assert.deepEqual(r.joinIds, ["b", "c"]); assert.equal(r.groupId, ""); assert.equal(r.existingCount, 1);
});
t("checkJoinCandidates: 法人名は正規化して比べる（全角空白・全角英数の違いは同じ）", () => {
  const r = R.checkJoinCandidates({ base: ent("a", { corpName: "ＡＢＣ　株式会社" }), candidates: [ent("b", { corpName: "ABC 株式会社 " })], nowMs: NOW });
  assert.deepEqual(r.joinIds, ["b"]);
});
t("checkJoinCandidates: 別の法人・法人名なしは入れない", () => {
  const r = R.checkJoinCandidates({ base: ent("a"), candidates: [ent("b", { corpName: "別の会社" }), ent("c", { corpName: "" })], nowMs: NOW });
  assert.equal(r.ok, false);
  assert.deepEqual(r.results.map((x) => x.code), ["corp_diff", "corp_missing"]);
});
t("checkJoinCandidates: 申し込み済み・期限切れ・見積もりなしの案件は理由つきで入れない", () => {
  const r = R.checkJoinCandidates({ base: ent("a"), candidates: [
    ent("b", { quotes: [q("q-b", { status: "accepted" })] }), ent("c", { quotes: [q("q-c", { validUntil: PAST })] }), ent("d", { quotes: [] }), ent("e"),
  ], nowMs: NOW });
  assert.deepEqual(r.results.map((x) => x.code ?? "ok"), ["accepted", "expired", "no_quote", "ok"]);
  assert.deepEqual(r.joinIds, ["e"]);
  assert.equal(r.results[0].reason, "申し込み済みのため入れられません");
  assert.equal(r.results[1].reason, "有効期限が切れています");
});
t("checkJoinCandidates: 別のまとめに入っている案件は入れない／同じまとめは「まとめに入っています」", () => {
  const base = ent("a", { quoteGroupId: "G1", quotes: [q("q-a", { groupId: "G1", groupIndex: 0 })] });
  const r = R.checkJoinCandidates({ base, candidates: [
    ent("b", { quoteGroupId: "G2", quotes: [q("q-b", { groupId: "G2" })] }),
    ent("c", { quoteGroupId: "G1", quotes: [q("q-c", { groupId: "G1" })] }),
    ent("d"),
  ], members: [ent("c", { quoteGroupId: "G1", quotes: [q("q-c", { groupId: "G1" })] })], nowMs: NOW });
  assert.deepEqual(r.results.map((x) => x.code ?? "ok"), ["other_group", "already", "ok"]);
  assert.equal(r.results[1].already, true); assert.equal(r.results[1].reason, "まとめに入っています");
  assert.equal(r.groupId, "G1"); assert.equal(r.existingCount, 2);
  // base にまとめが無いとき、まとめに入っている案件は「別のまとめ」
  const r2 = R.checkJoinCandidates({ base: ent("a"), candidates: [ent("c", { quoteGroupId: "G1", quotes: [q("q-c", { groupId: "G1" })] })], nowMs: NOW });
  assert.equal(r2.results[0].code, "other_group");
});
t("checkJoinCandidates: 案件の quoteGroupId だけ・見積もりの groupId だけでも「入っている」と見る。両方あって違えばずれ", () => {
  assert.equal(R.groupOf(ent("a", { quoteGroupId: "G1" })).id, "G1");
  assert.equal(R.groupOf(ent("a", { quotes: [q("q-a", { groupId: "G9" })] })).id, "G9");
  const g = R.groupOf(ent("a", { quoteGroupId: "G1", quotes: [q("q-a", { groupId: "G2" })] }));
  assert.equal(g.conflict, true);
  const r = R.checkJoinCandidates({ base: ent("a"), candidates: [ent("b", { quoteGroupId: "G1", quotes: [q("q-b", { groupId: "G2" })] })], nowMs: NOW });
  assert.equal(r.results[0].code, "group_conflict");
});
t("checkJoinCandidates: base 自身が入れられない状態なら全体が不可（理由を返す）", () => {
  for (const [o, re] of [[{ quotes: [] }, /見積もりがありません/], [{ quotes: [q("q-a", { status: "accepted" })] }, /申し込み済み/], [{ quotes: [q("q-a", { validUntil: PAST })] }, /有効期限/], [{ corpName: "" }, /法人名/]]) {
    const r = R.checkJoinCandidates({ base: ent("a", o), candidates: [ent("b")], nowMs: NOW });
    assert.equal(r.ok, false); assert.equal(r.baseOk, false); assert.match(r.message, re);
  }
});
t("checkJoinCandidates: base のまとめに申し込み済みの事業所があれば追加できない", () => {
  const base = ent("a", { quoteGroupId: "G1", quotes: [q("q-a", { groupId: "G1" })] });
  const mate = ent("m", { quoteGroupId: "G1", quotes: [q("q-m", { groupId: "G1", status: "accepted" })] });
  const r = R.checkJoinCandidates({ base, candidates: [ent("b")], members: [mate], nowMs: NOW });
  assert.equal(r.ok, false); assert.match(r.message, /申し込み済みの事業所/);
});
t("checkJoinCandidates: 入れられる事業所が0件なら不可・自分自身と重複は数えない", () => {
  const r = R.checkJoinCandidates({ base: ent("a"), candidates: [ent("a"), ent("b", { quotes: [] }), ent("b", { quotes: [] })], nowMs: NOW });
  assert.equal(r.ok, false); assert.equal(r.results.length, 1); assert.match(r.message, /入れられる事業所がありません/);
});
t("checkJoinCandidates: 20事業所まで（既存を含めて数える）", () => {
  const many = (k) => Array.from({ length: k }, (_, i) => ent(`c${i}`));
  assert.equal(R.checkJoinCandidates({ base: ent("a"), candidates: many(19), nowMs: NOW }).ok, true); // base + 19 = 20
  const r = R.checkJoinCandidates({ base: ent("a"), candidates: many(20), nowMs: NOW });
  assert.equal(r.ok, false); assert.equal(r.message, R.TOO_MANY); assert.equal(r.maxNew, 19);
  const base = ent("a", { quoteGroupId: "G1", quotes: [q("q-a", { groupId: "G1" })] });
  const mates = Array.from({ length: 18 }, (_, i) => ent(`m${i}`, { quoteGroupId: "G1", quotes: [q(`q-m${i}`, { groupId: "G1" })] }));
  const r2 = R.checkJoinCandidates({ base, candidates: many(2), members: mates, nowMs: NOW });
  assert.equal(r2.existingCount, 19); assert.equal(r2.maxNew, 1); assert.equal(r2.ok, false);
});
t("planGroupAssignment: 既存を groupIndex 順・新しい分はあとに。0始まりで size はそろう", () => {
  const p = R.planGroupAssignment([{ caseId: "a", quoteId: "qa", groupIndex: 1 }, { caseId: "m", quoteId: "qm", groupIndex: 0 }, { caseId: "z", quoteId: "qz" }], [{ caseId: "b", quoteId: "qb" }, { caseId: "c", quoteId: "qc" }]);
  assert.deepEqual(p.map((x) => x.caseId), ["m", "a", "z", "b", "c"]);
  assert.deepEqual(p.map((x) => x.groupIndex), [0, 1, 2, 3, 4]);
  assert.ok(p.every((x) => x.groupSize === 5));
  const p2 = R.planGroupAssignment([{ caseId: "a", quoteId: "qa" }], [{ caseId: "b", quoteId: "qb" }]);
  assert.deepEqual(p2.map((x) => [x.caseId, x.groupIndex, x.groupSize]), [["a", 0, 2], ["b", 1, 2]]);
});
t("planLeave: 外すと残りを振り直す・1事業所だけになればまとめをなくす・入っていなければ不可", () => {
  const m = [{ caseId: "a", quoteId: "qa", groupIndex: 0 }, { caseId: "b", quoteId: "qb", groupIndex: 1 }, { caseId: "c", quoteId: "qc", groupIndex: 2 }];
  const p = R.planLeave(m, "a");
  assert.equal(p.ok, true); assert.equal(p.dissolve, false);
  assert.deepEqual(p.remaining.map((x) => [x.caseId, x.groupIndex, x.groupSize]), [["b", 0, 2], ["c", 1, 2]]);
  const p2 = R.planLeave(m.slice(0, 2), "a");
  assert.equal(p2.dissolve, true); assert.deepEqual(p2.remaining.map((x) => x.caseId), ["b"]);
  assert.equal(R.planLeave(m, "x").ok, false);
});
t("canLeaveState: 発行中で申し込み済みなしなら外せる・申し込み済みは外せない", () => {
  assert.equal(R.canLeaveState(ent("a")).ok, true);
  assert.equal(R.canLeaveState(ent("a", { quotes: [q("q-a", { validUntil: PAST })] })).ok, true);
  assert.equal(R.canLeaveState(ent("a", { quotes: [q("q-a", { status: "accepted" })] })).ok, false);
  assert.equal(R.canLeaveState(ent("a", { quotes: [] })).ok, false);
});
t("canLeaveState: まとめのどこかに申し込み済みの事業所があれば外せない（group_accepted・文言）", () => {
  const acc = ent("m", { quotes: [q("q-m", { status: "accepted" })] });
  const r = R.canLeaveState(ent("a"), [ent("b"), acc]);
  assert.equal(r.ok, false); assert.equal(r.code, "group_accepted");
  assert.equal(r.reason, "このまとめには申し込み済みの事業所があるため、外せません。");
  assert.equal(R.canLeaveState(ent("a"), [ent("b"), ent("c")]).ok, true);
  assert.equal(R.canLeaveState(ent("a"), [ent("a", { quotes: [q("q-a", { status: "accepted" })] })]).ok, true, "自分自身は members から除く");
  assert.equal(R.canLeaveState(ent("a", { quotes: [q("q-a", { status: "accepted" })] }), []).code, "accepted");
});
t("stampMissing / isStamped: 案件だけ quoteGroupId がある（最新の見積もりに groupId が無い）を見分ける", () => {
  const stale = ent("a", { quoteGroupId: "G" });
  assert.equal(R.stampMissing(stale), true);
  assert.equal(R.isStamped(stale, "G"), false);
  const ok = ent("a", { quoteGroupId: "G", quotes: [q("q-a", { groupId: "G" })] });
  assert.equal(R.stampMissing(ok), false);
  assert.equal(R.isStamped(ok, "G"), true);
  assert.equal(R.isStamped(ok, "H"), false);
  assert.equal(R.stampMissing(ent("a")), false);
});
t("checkJoinCandidates: 同じまとめで印が欠けた案件は入れ直せる（restamp）。期限切れなどは理由つきで不可。人数に数えない", () => {
  const base = ent("a", { quoteGroupId: "G", quotes: [q("q-a", { groupId: "G", groupIndex: 0, groupSize: 2 })] });
  const stale = ent("s", { quoteGroupId: "G" });
  const stamped = ent("m", { quoteGroupId: "G", quotes: [q("q-m", { groupId: "G", groupIndex: 1, groupSize: 2 })] });
  const r = R.checkJoinCandidates({ base, candidates: [stale, ent("n")], members: [stamped, stale], nowMs: NOW });
  const rs = r.results.find((x) => x.caseId === "s");
  assert.equal(rs.ok, true); assert.equal(rs.restamp, true); assert.equal(rs.reason, "まとめの印が欠けています（入れ直せます）");
  assert.deepEqual(r.joinIds.sort(), ["n", "s"]);
  assert.equal(r.existingCount, 2, "印のある base と m だけ数える");
  const exp = ent("s", { quoteGroupId: "G", quotes: [q("q-s", { validUntil: PAST })] });
  const r2 = R.checkJoinCandidates({ base, candidates: [exp], members: [stamped], nowMs: NOW });
  assert.equal(r2.results[0].ok, false); assert.equal(r2.results[0].code, "expired");
  const acc = ent("s", { quoteGroupId: "G", quotes: [q("q-s", { status: "accepted" })] });
  assert.equal(R.checkJoinCandidates({ base, candidates: [acc], members: [], nowMs: NOW }).results[0].code, "accepted");
});
t("checkCreateCandidates: 印が欠けた同じまとめの案件は member で reason が「印が欠けています」", () => {
  const base = ent("a", { quoteGroupId: "G", quotes: [q("q-a", { groupId: "G" })] });
  const r = R.checkCreateCandidates({ base, candidates: [ent("s", { quoteGroupId: "G" })], members: [] });
  assert.equal(r.results[0].ok, true); assert.equal(r.results[0].member, true);
  assert.equal(r.results[0].reason, R.REASONS.stamp_missing);
});
t("judgeQuoteState: 期限は status でなく validUntil（status が issued のままでも期限が過ぎていれば expired）", () => {
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { validUntil: { toMillis: () => PAST } })] }), NOW).code, "expired");
  assert.equal(R.judgeQuoteState(ent("a", { quotes: [q("q-a", { validUntil: { toMillis: () => FUTURE } })] }), NOW).ok, true);
});
t("functions のコピーは正本と同じ答えを出す", () => {
  assert.deepEqual(Object.keys(RF).sort(), Object.keys(R).sort());
  const a = R.checkJoinCandidates({ base: ent("a"), candidates: [ent("b"), ent("c", { corpName: "違う" })], nowMs: NOW });
  const b = RF.checkJoinCandidates({ base: ent("a"), candidates: [ent("b"), ent("c", { corpName: "違う" })], nowMs: NOW });
  assert.deepEqual(a, b);
  assert.equal(readFileSync(new URL("../admin/js/quote-group-join-rules.js", import.meta.url), "utf8"), readFileSync(new URL("../functions/quote-group-join-rules.mjs", import.meta.url), "utf8"));
});

console.log(`合計: ${n}/${n} 合格`);
