// 1件ずつ作った見積もりを「まとめ見積もり」に入れる・外す（staffJoinQuoteGroup / staffLeaveQuoteGroup・2026-12-13 U9a）を、
// Firestore エミュレータに対して実際に動かして確かめる。進め方は scripts/test-no-accompany-emu.mjs と同じ（.run() で直接呼ぶ・demo- プロジェクト）。
//
//   A. 同じ法人の2件を入れる: 両方の最新の見積もりが同じ groupId・size 2・index 0/1、案件に quoteGroupId。見積もりは増えず・版も金額も同じ・メールは出ない・対応記録が1件ずつ
//   B. 入れられない: 申し込み済み・期限切れ・別のまとめ・別の法人・見積もりなし・基準が申し込み済み → 何も書かない。一部だけ入れられるときは入れられる分だけ（skipped に理由）
//   C. 公開の見積もりページで作った既存のまとめ（W1）に1件足す: groupId は W1 のまま・size 3・既存の事業所の size も更新
//   D. 外す: 残りの index/size を振り直す・見積もりの旧版の印も外す・1事業所だけ残ればまとめをなくす・申し込み済みは外せない・入っていない案件は外せない
//   E. 閲覧のみ・練習生・未登録は呼べない（何も書かない）
//   F. まとめに入れたあとは、受注確定の判定（checkAcceptGroup）・承諾書の判定（checkOrderConsent）・画面の選択肢（buildGroupChoices）が「1つのまとめ」として扱う
//   G. 20事業所まで（19件を足して20・もう1件は拒否）・入力の形の検査
//
// 実行: firebase emulators:exec --only firestore --project demo-quote-group-join-test "node scripts/test-quote-group-join-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-quote-group-join-test";
if (!/^demo-/.test(process.env.GCLOUD_PROJECT)) { console.error("demo- のプロジェクトだけで動かす"); process.exit(2); }
process.env.APPCHECK_ENFORCE = "false";
process.env.CHAT_WEBHOOK_URL = "";
let outbound = 0; // 外へ出ようとした通信（メール・Chat）の数。0 のままのはず
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  outbound++;
  return new Response("blocked in test", { status: 503 }); // 外へは出さない
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
const fns = require(path.join(FN_DIR, "index.js"));
const admin = require("firebase-admin");
const db = admin.firestore();
const TS = admin.firestore.Timestamp;
const Flow = require(path.join(FN_DIR, "accept-flow.js"));
const AcceptRules = require(path.join(FN_DIR, "accept-rules.js"));
const { buildGroupChoices } = await import(path.join(REPO, "admin/js/screen-rules.js"));

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const STAFF = "staff@tadakayo.jp", ADMIN = "admin@tadakayo.jp", VIEWER = "viewer@tadakayo.jp", TRAINEE = "trainee@tadakayo.jp", NOUSER = "nouser@tadakayo.jp";
async function call(name, email, data) {
  try {
    const r = await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} });
    return { ok: true, r };
  } catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
const cd = (id) => db.collection("cases").doc(id);
const qd = (id) => db.collection("quotes").doc(id);
const quotesOf = async (caseId) => (await db.collection("quotes").where("caseId", "==", caseId).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const actsOf = async (caseId) => (await db.collection("activities").where("caseId", "==", caseId).get()).docs.map((d) => d.data());
const quoteCount = async () => (await db.collection("quotes").get()).size;
const FUTURE = TS.fromMillis(Date.now() + 20 * 86400000), PAST = TS.fromMillis(Date.now() - 86400000);
const CORP = "株式会社ジョイン";
// 案件 id → 最新の見積もり（q-<id>・v1・issued）を入れる
async function seedCase(id, o = {}, qo = {}) {
  await cd(id).set({ status: 3, caseNumber: Number(id.replace(/\D/g, "")) || 1, officeName: `事業所${id}`, corpName: CORP, contactEmail: "", latestQuoteId: `q-${id}`, updatedAt: TS.fromMillis(1000), ...o });
  if (qo === null) return;
  await qd(`q-${id}`).set({ caseId: id, estNo: `EST-${id}`, version: 1, status: "issued", plan: "houmon", amounts: { totalIncl: 64000, grantAmt: 64000, selfPay: 0 },
    validUntil: FUTURE, createdVia: "staff", accessToken: "t".repeat(32), mailedAt: null, officeName: `事業所${id}`, corpName: CORP, ...qo });
}
const join = (base, ids, who = STAFF) => call("staffJoinQuoteGroup", who, { baseCaseId: base, caseIds: ids });
const leave = (id, who = STAFF) => call("staffLeaveQuoteGroup", who, { caseId: id });

await Promise.all([
  [STAFF, { active: true, role: "staff", name: "職員" }], [ADMIN, { active: true, role: "admin", name: "管理" }],
  [VIEWER, { active: true, role: "viewer", name: "閲覧" }], [TRAINEE, { active: true, role: "trainee", name: "練習" }],
].map(([e, d]) => db.collection("users").doc(e).set(d)));

// ---------- A ----------
section("A. 同じ法人の2件を入れる（版・金額・メールは変わらない）");
await seedCase("c1"); await seedCase("c2");
const before = { q1: await get(qd("q-c1")), q2: await get(qd("q-c2")), n: await quoteCount() };
let r = await join("c1", ["c2"]);
check("入れられる（size 2・groupId を返す・joined は両方）", r.ok && r.r.ok && r.r.size === 2 && !!r.r.groupId && r.r.joined.sort().join() === "c1,c2" && r.r.skipped.length === 0, JSON.stringify(r).slice(0, 300));
const gA = r.ok ? r.r.groupId : "";
const a1 = await get(qd("q-c1")), a2 = await get(qd("q-c2"));
check("両方の最新の見積もりが同じ groupId・size 2・index は 0 と 1（基準が先）", a1.groupId === gA && a2.groupId === gA && a1.groupSize === 2 && a2.groupSize === 2 && a1.groupIndex === 0 && a2.groupIndex === 1, JSON.stringify([a1, a2]));
check("案件の quoteGroupId が両方に付く・更新日時が動く", (await get(cd("c1"))).quoteGroupId === gA && (await get(cd("c2"))).quoteGroupId === gA && (await get(cd("c2"))).updatedAt.toMillis() > 1000);
check("見積もりは増えず、版・状態・金額・有効期限・見積番号・送付の印は同じ", (await quoteCount()) === before.n
  && [["q-c1", before.q1, a1], ["q-c2", before.q2, a2]].every(([, b, a]) => a.version === b.version && a.status === b.status && JSON.stringify(a.amounts) === JSON.stringify(b.amounts)
    && a.validUntil.isEqual(b.validUntil) && a.estNo === b.estNo && a.mailedAt === null && !("noticeMailedAt" in a)));
const act1 = (await actsOf("c1")).filter((x) => x.subject === "まとめ見積もりに入れました"), act2 = (await actsOf("c2")).filter((x) => x.subject === "まとめ見積もりに入れました");
check("対応記録が1件ずつ（memo・ほかの事業所の名前・メールは送っていない旨）", act1.length === 1 && act2.length === 1 && act1[0].type === "memo" && /事業所c2/.test(act1[0].body) && /事業所c1/.test(act2[0].body) && /メールは送っていません/.test(act1[0].body), JSON.stringify([act1, act2]));
check("メール・Chat は外へ出ていない", outbound === 0, `outbound=${outbound}`);
r = await join("c1", ["c2"]);
check("もう一度同じ入力は「入れられる事業所がありません」で拒否（二重に書かない）", !r.ok && r.code === "failed-precondition" && /入れられる事業所がありません/.test(r.msg), JSON.stringify(r));

// ---------- B ----------
section("B. 入れられない案件は理由つきで拒否・何も書かない");
await seedCase("b0");
await seedCase("b-acc", {}, { status: "accepted" });
await seedCase("b-exp", {}, { validUntil: PAST });
await seedCase("b-grp", { quoteGroupId: "OTHER" }, { groupId: "OTHER", groupIndex: 0, groupSize: 2 });
await seedCase("b-corp", { corpName: "別の会社" }, { corpName: "別の会社" });
await seedCase("b-none", {}, null);
await seedCase("b-old", {}, { status: "superseded" });
const nB = await quoteCount();
for (const [id, re] of [["b-acc", /申し込み済み/], ["b-exp", /有効期限/], ["b-grp", /別のまとめ/], ["b-corp", /法人名が違います/], ["b-none", /見積もりがありません/], ["b-old", /発行中/]]) {
  r = await join("b0", [id]);
  check(`拒否: ${id}（${re.source}）`, !r.ok && r.code === "failed-precondition" && re.test(r.msg), JSON.stringify(r));
}
check("拒否のあいだ何も書かれていない", (await quoteCount()) === nB && (await get(qd("q-b0"))).groupId === undefined && (await get(cd("b0"))).quoteGroupId === undefined && (await actsOf("b0")).length === 0);
await seedCase("b-bacc", {}, { status: "accepted" }); await seedCase("b-ok");
r = await join("b-bacc", ["b-ok"]);
check("基準の案件が申し込み済みなら拒否", !r.ok && /申し込み済み/.test(r.msg), JSON.stringify(r));
r = await join("b0", ["b-ok", "b-corp", "b-exp"]);
check("一部だけ入れられるときは入れられる分だけ入れ、skipped に理由", r.ok && r.r.joined.sort().join() === "b-ok,b0" && r.r.skipped.length === 2
  && r.r.skipped.some((s) => s.caseId === "b-corp" && /法人名/.test(s.reason)) && r.r.skipped.some((s) => s.caseId === "b-exp" && /有効期限/.test(s.reason)), JSON.stringify(r).slice(0, 400));
check("入れなかった案件は書かれていない", (await get(qd("q-b-corp"))).groupId === undefined && (await get(cd("b-exp"))).quoteGroupId === undefined);
await seedCase("b-w1", { corpName: "　株式会社ジョイン " }, { corpName: "　株式会社ジョイン " }); await seedCase("b-w2");
r = await join("b-w2", ["b-w1"]);
check("法人名の前後の全角空白・空白の違いは同じ法人として入れられる", r.ok && r.r.size === 2, JSON.stringify(r));

// ---------- C ----------
section("C. 公開の見積もりページで作った既存のまとめに足す");
await seedCase("w-a", {}, { groupId: "W1", groupIndex: 0, groupSize: 2, createdVia: "web" }); await db.collection("cases").doc("w-a").update({ quoteGroupId: "W1" });
await seedCase("w-b", {}, { groupId: "W1", groupIndex: 1, groupSize: 2, createdVia: "web" }); await db.collection("cases").doc("w-b").update({ quoteGroupId: "W1" });
await seedCase("w-c");
const wB0 = await get(cd("w-b"));
r = await join("w-a", ["w-c"]);
check("既存のまとめ W1 のまま・size 3（新しい groupId を作らない）", r.ok && r.r.groupId === "W1" && r.r.size === 3 && r.r.joined.join() === "w-c", JSON.stringify(r));
const wq = await Promise.all(["q-w-a", "q-w-b", "q-w-c"].map((id) => get(qd(id))));
check("3件とも groupId W1・size 3・index は 0,1,2", wq.every((x) => x.groupId === "W1" && x.groupSize === 3) && wq.map((x) => x.groupIndex).join() === "0,1,2", JSON.stringify(wq.map((x) => [x.groupId, x.groupIndex, x.groupSize])));
check("既存の事業所の案件の更新日時は動かさず、新しく入れた案件に quoteGroupId と対応記録", (await get(cd("w-b"))).updatedAt.isEqual(wB0.updatedAt) && (await get(cd("w-c"))).quoteGroupId === "W1" && (await actsOf("w-a")).length === 0 && (await actsOf("w-c")).length === 1);
// 案件の quoteGroupId だけが欠けている既存のまとめ（見積もりの groupId だけある）を補う
await seedCase("w-d", {}, { groupId: "W2", groupIndex: 0, groupSize: 1 }); await seedCase("w-e");
r = await join("w-d", ["w-e"]);
check("案件側の quoteGroupId が欠けた基準でも、そろえて書く（W2 のまま）", r.ok && r.r.groupId === "W2" && (await get(cd("w-d"))).quoteGroupId === "W2" && (await get(cd("w-e"))).quoteGroupId === "W2");
// 既存のまとめに申し込み済みの事業所がある → 足せない
await seedCase("x-a", {}, { groupId: "X1", groupIndex: 0, groupSize: 2 }); await cd("x-a").update({ quoteGroupId: "X1" });
await seedCase("x-b", {}, { groupId: "X1", groupIndex: 1, groupSize: 2, status: "accepted" }); await cd("x-b").update({ quoteGroupId: "X1" });
await seedCase("x-c");
r = await join("x-a", ["x-c"]);
check("既存のまとめに申し込み済みの事業所があれば足せない", !r.ok && /申し込み済みの事業所/.test(r.msg), JSON.stringify(r));

// ---------- D ----------
section("D. 外す（振り直し・まとめをなくす）");
await seedCase("w-f"); await seedCase("w-g");
r = await join("w-a", ["w-f"]); // W1 は w-a,w-b,w-c,w-f の4件
// 旧版（Web で作った v1）にも同じ groupId が残っている案件を外す
await qd("q-w-b-v1").set({ caseId: "w-b", estNo: "EST-w-b", version: 0, status: "superseded", groupId: "W1", groupIndex: 1, groupSize: 2, validUntil: FUTURE });
r = await leave("w-b");
check("外せる・まとめは残る（size 3）", r.ok && r.r.ok && r.r.dissolved === false && r.r.remaining.sort().join() === "w-a,w-c,w-f", JSON.stringify(r));
const lb = await get(qd("q-w-b")), lbOld = await get(qd("q-w-b-v1")), lc = await get(cd("w-b"));
check("外した案件: 最新の見積もりと旧版から groupId・index・size が消え、案件の quoteGroupId も消える", lb.groupId === undefined && lb.groupIndex === undefined && lb.groupSize === undefined && lbOld.groupId === undefined && lc.quoteGroupId === undefined);
const rest = await Promise.all(["q-w-a", "q-w-c", "q-w-f"].map((id) => get(qd(id))));
check("残りは index 0,1,2 に振り直し・size 3", rest.map((x) => x.groupIndex).join() === "0,1,2" && rest.every((x) => x.groupSize === 3 && x.groupId === "W1"), JSON.stringify(rest.map((x) => [x.groupIndex, x.groupSize])));
check("外した記録（対応記録）・版と金額は変わらない", (await actsOf("w-b")).some((x) => x.subject === "まとめ見積もりから外しました") && lb.version === 1 && lb.status === "issued" && lb.amounts.totalIncl === 64000);
await leave("w-c"); r = await leave("w-f");
check("残りが1事業所になる外し方は、まとめそのものをなくす（dissolved）", r.ok && r.r.dissolved === true && r.r.remaining.join() === "w-a", JSON.stringify(r));
const la = await get(qd("q-w-a"));
check("最後に残った案件からも印が消え、まとめをなくした記録が付く", la.groupId === undefined && la.groupSize === undefined && (await get(cd("w-a"))).quoteGroupId === undefined && (await actsOf("w-a")).some((x) => x.subject === "まとめ見積もりをなくしました"));
r = await leave("w-a");
check("入っていない案件は外せない", !r.ok && /まとめに入っていません/.test(r.msg), JSON.stringify(r));
r = await leave("x-b");
check("申し込み済みの案件は外せない", !r.ok && /申し込み済み/.test(r.msg), JSON.stringify(r));
r = await leave("x-a");
check("まとめに申し込み済みの事業所がある間は、発行中の事業所も外せない（group_accepted の文言）", !r.ok && r.code === "failed-precondition" && r.msg === "このまとめには申し込み済みの事業所があるため、外せません。", JSON.stringify(r));
check("外せなかったので、x-a・x-b の印は何も変わらない（申し込み済みの見積もりの index・size も同じ）", (await get(cd("x-a"))).quoteGroupId === "X1" && (await get(cd("x-b"))).quoteGroupId === "X1"
  && (await get(qd("q-x-a"))).groupId === "X1" && (await get(qd("q-x-b"))).groupId === "X1" && (await get(qd("q-x-b"))).groupIndex === 1 && (await get(qd("q-x-b"))).groupSize === 2);
// 3事業所のまとめで、1件が申し込み済み → 残り2件を順に外そうとしても外せず、まとめは解散しない
await seedCase("y-a", {}, { groupId: "Y1", groupIndex: 0, groupSize: 3, status: "accepted" }); await cd("y-a").update({ quoteGroupId: "Y1" });
await seedCase("y-b", {}, { groupId: "Y1", groupIndex: 1, groupSize: 3 }); await cd("y-b").update({ quoteGroupId: "Y1" });
await seedCase("y-c", {}, { groupId: "Y1", groupIndex: 2, groupSize: 3 }); await cd("y-c").update({ quoteGroupId: "Y1" });
const rb = await leave("y-b"), rc = await leave("y-c");
check("申し込み済みが1件あれば、残りを外してまとめを解散させることもできない", !rb.ok && !rc.ok && /申し込み済みの事業所/.test(rb.msg + rc.msg)
  && (await get(qd("q-y-a"))).groupId === "Y1" && (await get(qd("q-y-a"))).groupIndex === 0 && (await get(qd("q-y-a"))).groupSize === 3 && (await get(cd("y-a"))).quoteGroupId === "Y1");
r = await join("y-b", ["y-c"]);
check("申し込み済みのあるまとめには追加もできない（申し込み済みの版の index・size は書き換えない）", !r.ok && /申し込み済みの事業所/.test(r.msg) && (await get(qd("q-y-a"))).groupSize === 3);
r = await leave("nonexistent");
check("案件が無ければ not-found", !r.ok && r.code === "not-found");

// ---------- D2 ----------
section("D2. 印が欠けた案件（案件の quoteGroupId だけある）を、入れ直す・外すときに数えない");
await seedCase("z-a", {}, { groupId: "Z1", groupIndex: 0, groupSize: 2 }); await cd("z-a").update({ quoteGroupId: "Z1" });
await seedCase("z-b", {}, { groupId: "Z1", groupIndex: 1, groupSize: 2 }); await cd("z-b").update({ quoteGroupId: "Z1" });
await seedCase("z-s", { quoteGroupId: "Z1" });                    // 最新の見積もりに groupId が無い（古い改版が落とした）
await seedCase("z-x", { quoteGroupId: "Z1" }, { validUntil: PAST }); // 同じく欠けていて、さらに期限切れ
r = await join("z-a", ["z-s"]);
check("欠けた案件を選べば入れ直せる（Z1 のまま・size 3・印が書かれる）", r.ok && r.r.groupId === "Z1" && r.r.size === 3 && r.r.joined.join() === "z-s", JSON.stringify(r));
const zs = await get(qd("q-z-s"));
check("入れ直した案件の見積もりに groupId・index・size が入る（版・金額は同じ）", zs.groupId === "Z1" && zs.groupSize === 3 && zs.groupIndex === 2 && zs.version === 1 && zs.amounts.totalIncl === 64000, JSON.stringify(zs));
r = await join("z-a", ["z-x"]);
check("欠けていて期限切れの案件は入れ直せない（理由つき・何も書かない）", !r.ok && /有効期限/.test(r.msg) && (await get(qd("q-z-x"))).groupId === undefined);
// 欠けた案件を選ばない外す・入れるは、その案件に触れない
await seedCase("z-t", { quoteGroupId: "Z2" }); await seedCase("z-u", {}, { groupId: "Z2", groupIndex: 0, groupSize: 2 }); await cd("z-u").update({ quoteGroupId: "Z2" });
await seedCase("z-v", {}, { groupId: "Z2", groupIndex: 1, groupSize: 2 }); await cd("z-v").update({ quoteGroupId: "Z2" });
await seedCase("z-w");
r = await join("z-u", ["z-w"]);
check("欠けた案件（z-t）を選ばなければ、その案件の見積もりには書かない（Z2・size 3）", r.ok && r.r.size === 3 && (await get(qd("q-z-t"))).groupId === undefined, JSON.stringify(r));
r = await leave("z-w");
r = await leave("z-v");
check("外すと印のある事業所だけで数え、1事業所になればまとめを解散・欠けた案件の quoteGroupId も消す", r.ok && r.r.dissolved === true && (await get(cd("z-t"))).quoteGroupId === undefined && (await get(cd("z-u"))).quoteGroupId === undefined, JSON.stringify(r));

// ---------- E ----------
section("E. 権限");
await seedCase("e1"); await seedCase("e2");
for (const [who, label] of [[VIEWER, "閲覧のみ"], [TRAINEE, "練習生"], [NOUSER, "未登録"]]) {
  r = await join("e1", ["e2"], who);
  check(`${label}は入れられない（permission-denied・何も書かない）`, !r.ok && r.code === "permission-denied" && (await get(qd("q-e1"))).groupId === undefined && (await get(cd("e2"))).quoteGroupId === undefined, JSON.stringify(r));
}
await join("e1", ["e2"]);
for (const [who, label] of [[VIEWER, "閲覧のみ"], [TRAINEE, "練習生"]]) {
  r = await leave("e1", who);
  check(`${label}は外せない`, !r.ok && r.code === "permission-denied" && (await get(cd("e1"))).quoteGroupId !== undefined, JSON.stringify(r));
}
r = await call("staffJoinQuoteGroup", "someone@example.com", { baseCaseId: "e1", caseIds: ["e2"] });
check("@tadakayo.jp 以外は入れられない", !r.ok && r.code === "permission-denied");
r = await join("e1", ["e2"], ADMIN); // 管理者もできる（もう入っているので、入れる事業所なしの拒否＝権限は通った）
check("管理者は呼べる（権限は通る）", !r.ok && r.code === "failed-precondition");

// ---------- F ----------
section("F. 入れたあとは受注確定・承諾書・画面の選択肢が「1つのまとめ」として扱う");
await seedCase("f1"); await seedCase("f2"); await seedCase("f3");
const qs0 = await Promise.all(["q-f1", "q-f2"].map(async (id) => ({ id, ...(await get(qd(id))) })));
check("入れる前: 受注確定の一括は「グループではありません」で拒否", Flow.checkAcceptGroup(qs0, qs0.map((x) => x.id)).ok === false);
r = await join("f1", ["f2", "f3"]);
const qs = await Promise.all(["q-f1", "q-f2", "q-f3"].map(async (id) => ({ id, ...(await get(qd(id))) })));
const gF = r.r.groupId;
const ag = Flow.checkAcceptGroup(qs, qs.map((x) => x.id));
check("入れたあと: checkAcceptGroup が通り、groupId が同じ", ag.ok === true && ag.groupId === gF, JSON.stringify(ag));
const entries = qs.map((q) => ({ quote: q, siblings: [q] }));
const TODAY = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const consentArgs = { method: "paper_order", signedName: "長吉 太郎", receivedDate: TODAY, todayYmd: TODAY, nowMs: Date.now() };
const oc = AcceptRules.checkOrderConsent({ ...consentArgs, entries });
check("入れたあと: 承諾書の判定（checkOrderConsent）が1つのまとめとして通る", oc && oc.ok === true, JSON.stringify(oc));
const before0 = AcceptRules.checkOrderConsent({ ...consentArgs, entries: qs0.map((q) => ({ quote: q, siblings: [q] })) });
check("入れる前は同じ判定が「まとめではない」で拒否（比較）", before0.ok === false && before0.code === "not_group", JSON.stringify(before0));
const choices = buildGroupChoices((await db.collection("quotes").where("groupId", "==", gF).get()).docs.map((d) => ({ _id: d.id, ...d.data() })), { _id: "q-f1", caseId: "f1" });
check("画面の受注確定の選択肢に、まとめの他の2事業所が出る", choices.length === 2 && choices.map((c) => c.caseId).sort().join() === "f2,f3", JSON.stringify(choices));

// ---------- G ----------
section("G. 20事業所まで・入力の形");
for (let i = 0; i < 21; i++) await seedCase(`m${i}`);
r = await join("m0", Array.from({ length: 20 }, (_, i) => `m${i + 1}`));
check("基準＋20件（21事業所）は拒否", !r.ok && r.code === "invalid-argument" && /20事業所まで/.test(r.msg), JSON.stringify(r));
check("拒否のあいだ何も書かれていない", (await get(qd("q-m0"))).groupId === undefined);
r = await join("m0", Array.from({ length: 19 }, (_, i) => `m${i + 1}`));
check("基準＋19件（ちょうど20事業所）は入れられる", r.ok && r.r.size === 20, JSON.stringify(r).slice(0, 200));
await seedCase("m-extra");
r = await join("m0", ["m-extra"]);
check("20事業所のまとめにもう1件は拒否（既存を含めて数える）", !r.ok && /20事業所まで/.test(r.msg), JSON.stringify(r));
r = await call("staffJoinQuoteGroup", STAFF, { baseCaseId: "", caseIds: ["a"] });
check("baseCaseId なしは invalid-argument", !r.ok && r.code === "invalid-argument");
r = await call("staffJoinQuoteGroup", STAFF, { baseCaseId: "m0", caseIds: [] });
check("caseIds が空は invalid-argument", !r.ok && r.code === "invalid-argument");
r = await call("staffJoinQuoteGroup", STAFF, { baseCaseId: "m0", caseIds: [1] });
check("caseIds の中身が文字列でないと invalid-argument", !r.ok && r.code === "invalid-argument");
r = await join("nonexistent", ["m-extra"]);
check("基準の案件が無ければ not-found", !r.ok && r.code === "not-found");
check("結線: 2つの Callable が index.js から出ている", typeof fns.staffJoinQuoteGroup === "function" && typeof fns.staffLeaveQuoteGroup === "function");
check("どの操作でもメール・Chat は外へ出ていない", outbound === 0, `outbound=${outbound}`);

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
