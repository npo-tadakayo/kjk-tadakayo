// 練習モード（学習用テストモード）の「漏れ」検査。node scripts/test-practice-mode.mjs
// 画面が本番へ直接つながる経路（Firestore・Functions・Storage の CDN を直接 import）が、
// 決めた例外以外に残っていないこと、練習中に呼ばれうる Functions すべてに代役があることを確かめる。
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire as createRequire0 } from "node:module";

const ROOT = fileURLToPath(new URL("../admin/", import.meta.url));
const files = [
  ...readdirSync(join(ROOT, "js")).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`),
  ...readdirSync(ROOT).filter((f) => f.endsWith(".html")),
];
const src = Object.fromEntries(files.map((f) => [f, readFileSync(join(ROOT, f), "utf8")]));
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

const CDN = (m) => `https://www.gstatic.com/firebasejs/10.12.2/firebase-${m}.js`;

// 1) Firestore を CDN から直接読むのは、本番の users を見る必要があるもの・ログイン前の公開ページ・入口そのものだけ
const FS_ALLOWED = new Set([
  "js/fs.js",          // 入口そのもの
  "js/mode.js",        // 入口の下（練習DBを名指しで開く）
  "js/role.js",        // ロールは本番の users で決まる
  "js/auth.js",        // ログイン時の users 確認
  "js/consent-sign.js",// 事業所が開く署名ページ（ログインなし・本番の依頼を読む）
  "js/partner.js",     // 認定パートナーポータル（職員の練習モードと無関係）
]);
for (const [f, s] of Object.entries(src)) {
  if (s.includes(CDN("firestore"))) ok(FS_ALLOWED.has(f), `${f} が Firestore を CDN から直接 import している（/js/fs.js を使う）`);
}
// 例外の中で、練習DBを使うべき業務データを読んでいないか（role/auth は users だけ）
for (const f of ["js/role.js", "js/auth.js"]) {
  const names = [...src[f].matchAll(/(?:doc|collection)\(\s*[A-Za-z_]+\s*,\s*"([^"]+)"/g)].map((m) => m[1]);
  ok(names.every((n) => n === "users"), `${f} が users 以外を読んでいる: ${names.join(",")}`);
}

// 2) Functions を CDN から直接読むのは入口（fn.js）と、練習DBだけを初期化する settings.js の resetPractice だけ
for (const [f, s] of Object.entries(src)) {
  if (!s.includes(CDN("functions"))) continue;
  ok(f === "js/fn.js" || f === "js/settings.js" || f === "js/learning.js", `${f} が Functions を CDN から直接 import している（/js/fn.js を使う）`);
}
// learning.js が本物を直接呼ぶのは、自分の担当トレーナーを読むだけの trainerMyAssignment だけ（2026-11-22・書き込みなし。
// 練習中も本番の進み具合を出している画面なので、担当も本番を出す。割り当ての操作 trainerAssign は fn.js 経由＝練習中は代役が断る）
{
  const real = [...src["js/learning.js"].matchAll(/realCallable\(\s*fns\s*,\s*"([^"]+)"/g)].map((m) => m[1]);
  ok(real.length === 1 && real[0] === "trainerMyAssignment", `learning.js の realCallable は trainerMyAssignment だけ: ${real}`);
}
{
  const s = src["js/settings.js"];
  const real = [...s.matchAll(/realCallable\(\s*functions\s*,\s*"([^"]+)"/g)].map((m) => m[1]);
  ok(real.length === 1 && real[0] === "resetPractice", `settings.js の realCallable は resetPractice だけ: ${real}`);
}

// 3) Storage に書く経路は st.js 経由だけ（video-player.js は動画を読むだけ）
for (const [f, s] of Object.entries(src)) {
  if (!s.includes(CDN("storage"))) continue;
  ok(f === "js/st.js" || f === "js/video-player.js", `${f} が Storage を CDN から直接 import している（/js/st.js を使う）`);
}
ok(!/uploadBytes|deleteObject/.test(src["js/video-player.js"]), "video-player.js が Storage に書いている");

// 4) 画面から呼ぶ Functions（httpsCallable の名前）すべてに練習用の代役がある
const stubSrc = src["js/practice-stubs.js"];
const stubNames = new Set([...stubSrc.matchAll(/^\s{2}async ([A-Za-z]+)\(/gm)].map((m) => m[1]));
// トレーナー認定の代役は別ファイル（practice-stubs-trainer.js）にあり、PRACTICE_STUBS に混ぜている（2026-11-12）
const trainerStubSrc = src["js/practice-stubs-trainer.js"];
ok(/\.\.\.TRAINER_PRACTICE_STUBS,/.test(stubSrc), "practice-stubs.js がトレーナー認定の代役を混ぜていない");
for (const m of trainerStubSrc.matchAll(/^\s{2}async ([A-Za-z]+)\(/gm)) stubNames.add(m[1]);
const called = new Set();
for (const [f, s] of Object.entries(src)) {
  for (const m of s.matchAll(/httpsCallable\(\s*[A-Za-z_.]+\s*,\s*"([^"]+)"/g)) called.add(m[1]);
}
ok(called.size >= 12, `httpsCallable の呼び出しが想定より少ない（${called.size}）`);
for (const n of called) ok(stubNames.has(n), `練習用の代役が無い Functions: ${n}`);

// 5) fn.js は練習中に本物を呼ばない（isPracticeMode で分岐し、代役が無ければエラー）
ok(/if \(!isPracticeMode\(\)\) return FN\.httpsCallable/.test(src["js/fn.js"]), "fn.js の分岐が無い");
ok(/throw new Error\(`練習モードでは/.test(src["js/fn.js"]), "fn.js が代役の無い呼び出しを止めていない");

// 6) 代役は fetch などで外へ出ない
ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(stubSrc), "practice-stubs.js が外部へ通信している");
ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(trainerStubSrc), "practice-stubs-trainer.js が外部へ通信している");

// 7) 作成者の印（_practiceBy）を付けない共有コレクション
ok(/SHARED = new Set\(\["_counters", "appConfig"\]\)/.test(src["js/fs.js"]), "fs.js の共有コレクションの指定が変わっている");

// 8) 練習生のロールが選べる
ok(/value="trainee"/.test(src["users.html"]), "ユーザー管理に練習生が無い");

const Flow0 = () => createRequire0(import.meta.url)("../functions/accept-flow.js");
// 9) 本番の Callable はすべて練習生を拒否する（SDK から直接呼ばれても本番を触らせない）
//    2026-10-21 統合: requireStaff（CRM改善の共通認可）が練習生も拒否するので、各 Callable の先頭は
//    requireStaff（倉庫の Callable は requireWarehouse）。aiAssist も requireStaff で拒否する
//    （2026-12-12 2-1d: 最後まで独自の判定だった notifyShipment も requireStaff に寄せ、rejectTrainee は外した）
//    （実行SA fn-ai-sa に roles/datastore.viewer を付与済み・2026-10-21）。
{
  const fnRoot = fileURLToPath(new URL("../functions/", import.meta.url));
  const idx = readFileSync(join(fnRoot, "index.js"), "utf8");
  const parts = idx.split(/(?=^exports\.[A-Za-z]+ = onCall\()/m).slice(1);
  ok(parts.length >= 13, `index.js の onCall が想定より少ない（${parts.length}）`);
  for (const part of parts) {
    const name = part.match(/^exports\.([A-Za-z]+)/)[1];
    const head = part.slice(0, part.indexOf("async (request) => {") + 200);
    // 倉庫の Callable（2026-10-24）は requireWarehouse（中で requireStaff を呼ぶ・下で確認）
    ok(/await (requireStaff\(request|requireWarehouse\(request\))/.test(head), `${name} が練習生を拒否していない（先頭で requireStaff か requireWarehouse を呼ぶ）`);
  }
  const rw = idx.slice(idx.indexOf("async function requireWarehouse"), idx.indexOf("async function requireWarehouse") + 300);
  ok(/await requireStaff\(request, \{ allow: "warehouse" \}\)/.test(rw), "requireWarehouse が requireStaff を通していない");
  ok(!Flow0().roleAllows({ role: "trainee", active: true }, "warehouse"), "roleAllows が練習生を倉庫で通す");
  // requireStaff の中で練習生を拒否している／判定関数 roleAllows も練習生を通さない
  const rs = idx.slice(idx.indexOf("async function requireStaff"), idx.indexOf("async function requireStaff") + 1600);
  ok(/user\.role === "trainee"/.test(rs), "requireStaff が練習生を拒否していない");
  const { createRequire } = await import("node:module");
  const Flow = createRequire(import.meta.url)("../functions/accept-flow.js");
  for (const allow of ["viewer", "editor", "admin"]) ok(!Flow.roleAllows({ role: "trainee", active: true }, allow), `roleAllows が練習生を通す（${allow}）`);
  ok(Flow.roleAllows({ role: "staff", active: true }, "editor"), "roleAllows が職員を通さない");
  const an = readFileSync(join(fnRoot, "analytics.js"), "utf8");
  ok(/role === "trainee"/.test(an.slice(an.indexOf("exports.collectAnalyticsNow"))), "collectAnalyticsNow が練習生を拒否していない");
  // Firestore トリガーは本番の (default) DB だけに反応する（練習DBの変更で Chat に通知しない・2026-10-21）
  const triggers = [...idx.matchAll(/onDocument(?:Updated|Created|Written|Deleted)\(\s*\{(.*?)\},\s*async/gs)].map((m) => m[1]);
  ok(triggers.length >= 2, `Firestore トリガーが想定より少ない（${triggers.length}）`);
  for (const t of triggers) ok(/database: "\(default\)"/.test(t), `Firestore トリガーが (default) を明示していない: ${t.trim().slice(0, 60)}`);
  ok(!/getFirestore\(\s*["']practice/.test(idx), "index.js が練習DBを開いている（練習DBを扱うのは practice.js だけ）");
}

// 9b) エミュレーター接続（emu.js）は本番DBと練習DBの両方をつなぐ（練習中だけ外へ出ないように）
ok(/connectFirestoreEmulator\(F\.getFirestore\(app, "practice"\)/.test(src["js/emu.js"]), "emu.js が練習DBをエミュレーターにつないでいない");

// 10) 練習で作った署名依頼は練習DBで開く（p=1）。本番の署名ページの既定は本番DBのまま
ok(/isPracticeLink \? getFirestore\(app, "practice"\) : getFirestore\(app\)/.test(src["js/consent-sign.js"]), "署名ページの練習DB切替が無い");
ok(/isPracticeMode\(\) \? "&p=1" : ""/.test(src["js/consent-admin.js"]), "署名URLに練習の印が付かない");

// 11) 「あなたの担当」は人ごとに決まった ID をトランザクションで作る（複数タブで同時に作っても2件だけ・2026-10-21 本番で4件できた）
{
  const m = src["js/mode.js"];
  const body = m.slice(m.indexOf("export async function ensureMyPracticeCases"), m.indexOf("export function setupModeUi"));
  ok(/doc\(db, "cases", `practice-mine-\$\{key\}-\$\{p\.label\}`\)/.test(body), "「あなたの担当」の案件 ID が人ごとに決まっていない");
  ok(/runTransaction\(db, async \(tx\) => \{\s*const c = await tx\.get\(caseRef\);\s*if \(c\.exists\(\)\) return false;/.test(body), "有無の確認と作成が同じトランザクションの中にない");
  ok(!/addDoc\(/.test(body), "「あなたの担当」を addDoc（ID が毎回変わる）で作っている");
}

console.log(`OK test-practice-mode: ${checks} checks passed（呼び出し ${called.size} 種・代役 ${stubNames.size} 種）`);
