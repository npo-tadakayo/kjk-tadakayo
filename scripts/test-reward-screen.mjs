// 「伴走実績・報酬」画面と Callable まわりの、エミュレータ・ブラウザが要らない確かめ（2026-12-14 第3段・第4段）
//   ・画面の部品 admin/js/reward-view.js（月の選択肢・CSV・単価の検査・OJT の並べ替え）
//   ・サーバー側の純粋関数 functions/reward.js の helpers（月の計算・差分・非管理者に絞る）
//   ・配線: メニュー・画面の読み込み・Callable の登録・練習モードの代役・ルール・共有ファイルの一致
// 実行: node scripts/test-reward-screen.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
const V = await import(path.join(REPO, "admin/js/reward-view.js"));
const { reportCsvRows } = await import(path.join(REPO, "admin/js/reward-core.js"));
const require = createRequire(path.join(REPO, "functions/index.js"));
const { helpers: H } = require(path.join(REPO, "functions/reward.js"));

let pass = 0, fail = 0;
function t(label, fn) { try { fn(); pass++; console.log(`  ok ${label}`); } catch (e) { fail++; console.log(`  NG ${label} — ${String(e.message).split("\n")[0]}`); } }

console.log("画面の部品（reward-view.js）");
t("月の選択肢: いまの月から新しい順（年またぎ）・JST で決める", () => {
  const c = V.monthChoices(Date.UTC(2026, 11, 14, 20, 0), 3); // UTC 12/14 20:00 = JST 12/15 05:00
  assert.deepEqual(c.map((x) => x.value), ["2026-12", "2026-11", "2026-10"]);
  assert.equal(c[0].label, "2026年12月");
  assert.deepEqual(V.monthChoices(Date.UTC(2027, 0, 5), 3).map((x) => x.value), ["2027-01", "2026-12", "2026-11"]);
  assert.equal(V.jstMonthOf(Date.UTC(2026, 11, 31, 16, 0)), "2027-01"); // UTC 12/31 16:00 = JST 1/1 01:00
});
t("月の形の検査・表示", () => {
  assert.ok(V.isMonth("2026-12") && !V.isMonth("2026-13") && !V.isMonth("2026-1") && !V.isMonth(null) && !V.isMonth("2026-12-01"));
  assert.equal(V.monthLabel("2026-03"), "2026年3月");
});
t("CSV: 先頭に BOM・改行は CRLF・見出し行つき・金額は数値のまま", () => {
  const rows = reportCsvRows({ people: [{ lines: [{ month: "2026-11", userName: "職員", role: "performer", caseNumber: 101, officeName: "事業所", serviceType: "訪問介護", invoiceNo: "INV-1", amount: 15000 }] }] });
  const s = V.csvText(rows);
  assert.equal(s.charCodeAt(0), 0xFEFF);
  assert.equal(s, "﻿月,氏名,役,案件番号,事業所,サービス種別,請求書番号,金額\r\n2026-11,職員,実施者,101,事業所,訪問介護,INV-1,15000\r\n");
});
t("CSV: カンマ・引用符・改行は引用符で包む／式として読まれる先頭（= + - @）には ' を足す", () => {
  assert.equal(V.csvText([["a,b", 'c"d', "e\nf", "=SUM(A1)", "+1", "-x", "@y", "普通", 5, -3, null]]), '﻿"a,b","c""d","e\nf",\'=SUM(A1),\'+1,\'-x,\'@y,普通,5,-3,\r\n');
});
t("CSV のファイル名", () => assert.equal(V.csvFileName("2026-11"), "伴走実績・報酬_2026-11.csv"));
t("単価の検査: 正の整数だけ（0・負・小数・全角・カンマ・空・10桁は拒否）", () => {
  assert.deepEqual(V.parseRates({ performer: "15000", trainee: " 5000 ", triage: "1000" }), { ok: true, rates: { performer: 15000, trainee: 5000, triage: 1000 } });
  for (const bad of ["0", "-1", "1.5", "１５０００", "15,000", "", "abc", "1234567890"]) {
    const r = V.parseRates({ performer: "15000", trainee: bad, triage: "1000" });
    assert.equal(r.ok, false, `「${bad}」を受けた`);
    assert.match(r.error, /練習生/);
  }
  assert.equal(V.parseRates({ performer: "15000", trainee: "5000" }).ok, false); // 欄が足りない
});
t("OJT: 累積の多い順→氏名順", () => {
  const l = V.sortOjt([{ userName: "b", cumulative: 1 }, { userName: "a", cumulative: 4, over: true }, { userName: "a2", cumulative: 1 }]);
  assert.deepEqual(l.map((x) => x.userName), ["a", "a2", "b"]);
});

console.log("サーバー側の部品（functions/reward.js の helpers）");
t("月の検査・前の月・いまの月（JST）・日付の範囲の上端", () => {
  assert.ok(H.validMonth("2026-01") && !H.validMonth("2026-00") && !H.validMonth("2026-1") && !H.validMonth(202611) && !H.validMonth("2026-11-01"));
  assert.equal(H.prevMonth("2026-12"), "2026-11"); assert.equal(H.prevMonth("2026-01"), "2025-12");
  assert.equal(H.jstMonthNow(Date.UTC(2026, 11, 31, 16, 0)), "2027-01");
  assert.equal(H.monthEnd("2026-11"), "2026-11-31");
});
const L = (caseId, userId, role, amount, extra = {}) => ({ caseId, caseNumber: caseId.replace(/\D/g, ""), officeName: "事業所", userId, userName: userId, role, amount, month: "2026-11", invoiceNo: "INV", ...extra });
t("差分: 増えた行・消えた行（案件・人・役・金額で比べる）・同じ行は出ない・金額が変わると消えた＋増えた", () => {
  const snap = [{ lines: [L("c1", "a", "performer", 15000), L("c2", "a", "performer", 15000)] }, { lines: [L("c1", "b", "triage", 1000)] }];
  const live = [{ lines: [L("c2", "a", "performer", 15000), L("c3", "a", "performer", 15000)] }, { lines: [L("c1", "b", "triage", 2000)] }];
  const d = H.diffLines(snap, live);
  const k = (x) => `${x.kind}:${x.caseId}:${x.userId}:${x.amount}`;
  assert.deepEqual(d.map(k).sort(), ["added:c1:b:2000", "added:c3:a:15000", "removed:c1:a:15000", "removed:c1:b:1000"].sort());
  assert.deepEqual(H.diffLines(snap, snap), []);
  assert.deepEqual(H.diffLines(null, undefined), []);
});
t("差分: 行の項目は決まったものだけ（余計な項目を返さない）", () => {
  const d = H.diffLines([], [{ lines: [L("c1", "a", "performer", 1, { secret: "x" })] }]);
  assert.deepEqual(Object.keys(d[0]).sort(), ["amount", "caseId", "caseNumber", "invoiceNo", "kind", "month", "officeName", "role", "userId", "userName"]);
});
t("非管理者に絞る: 人・OJT・合計がその人だけ（大文字小文字は同じ人）", () => {
  const rep = { month: "2026-11", people: [{ userId: "a@x", count: 2, total: 20, lines: [] }, { userId: "b@x", count: 1, total: 5, lines: [] }], ojt: [{ userId: "a@x" }, { userId: "b@x" }], totals: { count: 3, total: 25, people: 2 }, rates: { performer: 1 } };
  const o = H.onlyViewer(rep, "A@X");
  assert.deepEqual(o.people.map((p) => p.userId), ["a@x"]); assert.deepEqual(o.ojt.map((p) => p.userId), ["a@x"]);
  assert.deepEqual(o.totals, { count: 2, total: 20, people: 1 });
  assert.deepEqual(H.onlyViewer(rep, "c@x").people, []);
  assert.deepEqual(H.onlyViewerLines([{ userId: "a@x" }, { userId: "b@x" }], "A@x").map((l) => l.userId), ["a@x"]);
});

console.log("配線");
t("メニュー「調べる」に「伴走実績・報酬」がある（/rewards.html）", () => {
  const sb = read("admin/js/sidebar.js");
  assert.match(sb, /\["\/rewards\.html", "ti-report-money", "伴走実績・報酬"\]/);
  assert.ok(sb.indexOf("/rewards.html") > sb.indexOf('title: "調べる"') && sb.indexOf("/rewards.html") < sb.indexOf('title: "管理"'));
});
t("画面 HTML: 共通の部品（サイドメニュー・firebase-config）と rewards.js を読む・月の選択・CSV ボタン", () => {
  const h = read("admin/rewards.html");
  for (const w of ["/js/sidebar.js", "/js/firebase-config.js", "/js/rewards.js", 'id="monthSel"', 'id="csvBtn"', 'id="closeEl"', 'id="ratesEl"', "伴走支援の記録と請求書の両方がそろった件を、遅いほうの月で数えます"]) assert.ok(h.includes(w), w);
});
t("画面 JS: getRewardReport・closeRewardMonth・reopenRewardMonth を fn.js 経由で呼ぶ（練習モードの代役に替わる）・単価は rewardRates に merge で書く・確認の窓", () => {
  const j = read("admin/js/rewards.js");
  assert.match(j, /from "\/js\/fn\.js"/);
  for (const n of ["getRewardReport", "closeRewardMonth", "reopenRewardMonth"]) assert.match(j, new RegExp(`httpsCallable\\(functions, "${n}"\\)`));
  assert.match(j, /setDoc\(doc\(db, "appConfig", "settings"\), \{ rewardRates: p\.rates \}, \{ merge: true \}\)/);
  assert.match(j, /confirm\(/);
  assert.doesNotMatch(j, /collection\(db, "rewardClosings"\)|doc\(db, "rewardClosings"/); // 締めはクライアントから読まない
});
t("Callable は index.js の末尾で登録（3つ）・fn-batch-sa・管理者だけの2つ", () => {
  const ix = read("functions/index.js");
  for (const n of ["getRewardReport", "closeRewardMonth", "reopenRewardMonth"]) assert.match(ix, new RegExp(`exports\\.${n} = Reward\\.${n};`));
  assert.ok(ix.lastIndexOf("伴走実績・報酬（2026-12-14") > ix.lastIndexOf("exports.onSupportBadgeCreated"));
  const rw = read("functions/reward.js");
  assert.equal((rw.match(/requireStaff\(request, \{ allow: "admin" \}\)/g) || []).length, 2);
  assert.equal((rw.match(/requireStaff\(request, \{ allow: "viewer" \}\)/g) || []).length, 1);
  assert.equal((rw.match(/serviceAccount: SA_BATCH/g) || []).length, 3);
});
t("練習モード: 3つの代役がある・締めは何も書かない", () => {
  const ps = read("admin/js/practice-stubs.js");
  for (const n of ["getRewardReport", "closeRewardMonth", "reopenRewardMonth"]) assert.match(ps, new RegExp(`async ${n}\\(`));
  const close = ps.slice(ps.indexOf("async closeRewardMonth("), ps.indexOf("async reopenRewardMonth("));
  assert.doesNotMatch(close, /setDoc|addDoc|updateDoc|deleteDoc|writeBatch/);
});
t("firestore.rules: rewardClosings は個別の match で全面禁止・その他すべての read／create／update／delete から外れている", () => {
  const r = read("firestore.rules");
  assert.match(r, /match \/rewardClosings\/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(r, /allow read: if isRegistered\(\) && !\(coll in \[[^\]]*"rewardClosings"\]\);/);
  const excl = r.match(/!\(coll in \["users"[^\]]*"rewardClosings"\]\)/g) || [];
  assert.equal(excl.length, 3);
});
t("共有ファイルの一致: functions/reward-core.mjs = admin/js/reward-core.js・check-shared-sync に入っている", () => {
  assert.equal(read("functions/reward-core.mjs"), read("admin/js/reward-core.js"));
  assert.match(read("scripts/check-shared-sync.sh"), /reward-core/);
});
t("test-all.sh に test-reward-emu が入っている（一覧と実行の両方）", () => {
  const s = read("scripts/test-all.sh");
  assert.ok((s.match(/test-reward-emu\.mjs/g) || []).length >= 2);
});

console.log(`合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
