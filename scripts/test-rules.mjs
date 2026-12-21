// セキュリティルールのテスト（2026-10-20 テストモード・練習生ロールの追加に合わせて新設）
//
// 何を確かめるか
//   ・本番DB（(default)・firestore.rules）: 練習生（role=trainee）は自分の users 以外を読み書きできない。
//     staff / viewer / admin / ロール未設定の既存登録者 の権限は今までどおり。
//   ・練習DB（practice・firestore.practice.rules）: @tadakayo.jp（メール確認済み）なら読み書き可。
//     それ以外・未認証は不可。users は誰も読み書きできない。練習DBのルールが本番DBに効いていない。
//   ・Storage（storage.rules）: 練習生は職員向けファイルを読めない・書けない。training/（動画マニュアル）だけ読める。
//
// 実行手順（依存はリポジトリに入れない。本番には繋がらない demo- プロジェクトIDで動かす）
//   1. 作業用フォルダを作り、依存を入れる（リポジトリの外で）
//        mkdir -p <作業用>/rules-test && cd <作業用>/rules-test
//        npm init -y && npm i @firebase/rules-unit-testing firebase
//   2. このファイルを作業用フォルダへコピーする
//        cp <repo>/scripts/test-rules.mjs <作業用>/rules-test/
//   3. エミュレータを起動してテストを流す（Java が要る。Homebrew の openjdk なら PATH に足す）
//        export PATH=/opt/homebrew/opt/openjdk/bin:$PATH
//        RULES_DIR=<repo> firebase emulators:exec --config <repo>/firebase.json \
//          --only firestore,storage --project demo-kjk "node test-rules.mjs"
//      ・RULES_DIR はルールファイルのあるフォルダ（リポジトリの最上位）。未指定ならこのファイルの1つ上。
//      ・firebase.json の firestore は2DBの配列なので、エミュレータは「複数DBは未対応」と警告して
//        firebase.json からはルールを読まない。テストの中で DB ごとにルールを読み込ませるので問題ない
//        （(default) は rules-unit-testing、practice はエミュレータの DB別エンドポイントへ PUT）。
//   終了コード: 全部合格なら 0、1件でも不合格なら 1。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { initializeApp, deleteApp } from "firebase/app";
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  serverTimestamp,
  deleteField,
} from "firebase/firestore";
import { ref, uploadString, uploadBytes, getMetadata, deleteObject, updateMetadata, listAll } from "firebase/storage";

const PROJECT_ID = "demo-kjk";
const RULES_DIR =
  process.env.RULES_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(RULES_DIR, f), "utf8");

const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const [fsHost, fsPort] = FS_HOST.split(":");

// ---- 登場人物 ----
const ADMIN = "admin@tadakayo.jp";
const STAFF = "staff@tadakayo.jp";
const VIEWER = "viewer@tadakayo.jp";
const TRAINEE = "trainee@tadakayo.jp";
const LEGACY = "legacy@tadakayo.jp"; // role 未設定の既存登録者（今までどおり登録済み扱いのはず）
const UNREG = "unreg@tadakayo.jp"; // users に登録が無い @tadakayo.jp
const OUTSIDER = "someone@gmail.com";
const WAREHOUSE = "warehouse@tadakayo.jp"; // 2026-10-24 倉庫（role=warehouse）。練習生と同じく本番DBを直接読めない
const INACTIVE = "inactive@tadakayo.jp"; // users に登録はあるが active=false（育成コースの書き込みを拒否するはず）
const NOACTIVE = "noactive@tadakayo.jp"; // 2026-12-12 2-1d（ズレ一覧 R6）: users に登録はあるが active の項目そのものが無い

// ---- 結果の集計 ----
const results = { 本番DB: [], 練習DB: [], Storage: [], 署名済みの承諾書のファイル: [] };
async function check(group, label, expectOk, fn) {
  try {
    if (expectOk) await assertSucceeds(fn());
    else await assertFails(fn());
    results[group].push([true, label]);
  } catch (e) {
    results[group].push([false, `${label}  ←  ${String(e && e.message).split("\n")[0]}`]);
  }
}

const env = await initializeTestEnvironment({
  projectId: PROJECT_ID,
  firestore: { rules: read("firestore.rules"), host: fsHost, port: Number(fsPort) },
  storage: { rules: read("storage.rules") },
});

// 練習DB（practice）にだけ practice ルールを読み込ませる。
// エミュレータは DB ごとのルールを /emulator/v1/projects/{p}/databases/{db}:securityRules で受け付ける
// （2026-10-20 手元の firebase-tools 15.13.0 で、DBごとに別のルールが効くことを確認済み）。
{
  const res = await fetch(
    `http://${FS_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/practice:securityRules`,
    {
      method: "PUT",
      body: JSON.stringify({
        rules: { files: [{ name: "firestore.practice.rules", content: read("firestore.practice.rules") }] },
      }),
    }
  );
  if (!res.ok) {
    console.error("練習DBのルールを読み込めませんでした:", res.status, await res.text());
    process.exit(1);
  }
}

// ---- 本番DB の初期データ（ルールを通さずに置く） ----
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const users = {
    [ADMIN]: { role: "admin", active: true },
    [STAFF]: { role: "staff", active: true },
    [VIEWER]: { role: "viewer", active: true },
    [TRAINEE]: { role: "trainee", active: true },
    [LEGACY]: { active: true },
    [WAREHOUSE]: { role: "warehouse", active: true, locationIds: ["L1"] },
    [INACTIVE]: { role: "staff", active: false },
    [NOACTIVE]: { role: "staff" },
  };
  for (const [email, data] of Object.entries(users)) await setDoc(doc(db, "users", email), data);
  const seed = [
    ["cases", "c1"],
    ["shipments", "s1"],
    ["quotes", "q1"],
    ["offices", "o1"],
    ["appConfig", "main"],
    ["partners", "p1@example.com"],
    ["partnerOrders", "po1"],
    ["supportBadges", "b1"],
    ["supportEvaluations", "e1"],
    ["products", "sku1"],
    ["leadTokens", "lt1"],
  ];
  for (const [c, id] of seed) await setDoc(doc(db, c, id), { name: "seed", partnerEmail: "p1@example.com" });
  // 振り分けた人が入っている案件（2026-12-14 レビュー指摘: 入った後の普通の更新・値を変えない書き込みが通ること）
  await setDoc(doc(db, "cases", "c-tri"), { name: "seed", status: 1, triagedBy: "admin@tadakayo.jp", triagedByName: "管理", triagedAt: 1000, assignedUserId: null });
  await setDoc(doc(db, "consentRequests", "tok1"), { status: "pending" });
  // 育成コースの進み具合（1人1文書・ID はメール）
  for (const email of [STAFF, VIEWER, TRAINEE]) await setDoc(doc(db, "learningProgress", email), { name: "seed", lastAt: 1 });
});

// 本番DB のクライアント（rules-unit-testing の認証付きコンテキスト）
const prod = (email, extra = {}) =>
  email
    ? env.authenticatedContext(email, { email, email_verified: true, ...extra }).firestore()
    : env.unauthenticatedContext().firestore();

// 練習DB のクライアント。rules-unit-testing は DB名を指定できないので、
// firebase SDK で getFirestore(app, "practice") を作り、エミュレータへ模擬トークンで繋ぐ。
const practiceApps = [];
let appSeq = 0;
function practice(email, { verified = true } = {}) {
  const app = initializeApp({ projectId: PROJECT_ID }, `practice-${appSeq++}`);
  practiceApps.push(app);
  const db = getFirestore(app, "practice");
  connectFirestoreEmulator(db, fsHost, Number(fsPort), email
    ? { mockUserToken: { sub: email, email, email_verified: verified } }
    : {});
  return db;
}

// =====================================================================
// 本番DB
// =====================================================================
const G = "本番DB";
const newCase = { name: "テスト", updatedAt: 1 };

// staff: 今までどおり読める・書ける
await check(G, "staff は cases を読める", true, () => getDoc(doc(prod(STAFF), "cases/c1")));
await check(G, "staff は cases を一覧できる", true, () => getDocs(collection(prod(STAFF), "cases")));
await check(G, "staff は cases に書ける", true, () => setDoc(doc(prod(STAFF), "cases/new-staff"), newCase));
await check(G, "staff は consentRequests を一覧できる（従来どおり）", true, () => getDocs(collection(prod(STAFF), "consentRequests")));
// 注: 末尾の match /{document=**} が users にも効くので、登録スタッフは他人の users も読める（従来どおり）
await check(G, "staff は他人の users を読める（従来どおり・末尾の {document=**} が効く）", true, () => getDoc(doc(prod(STAFF), "users", VIEWER)));

// viewer: 読めるが書けない（従来どおり）
await check(G, "viewer は cases を読める", true, () => getDoc(doc(prod(VIEWER), "cases/c1")));
await check(G, "viewer は cases に書けない", false, () => setDoc(doc(prod(VIEWER), "cases/new-viewer"), newCase));

// admin: 従来どおり
await check(G, "admin は cases に書ける", true, () => setDoc(doc(prod(ADMIN), "cases/new-admin"), newCase));
await check(G, "admin は他人の users を読める", true, () => getDoc(doc(prod(ADMIN), "users", TRAINEE)));
await check(G, "admin は users を書ける（ロール変更）", true, () => updateDoc(doc(prod(ADMIN), "users", TRAINEE), { role: "trainee" }));

// 振り分けた人（triagedBy・triagedByName・triagedAt）は Functions だけが書く（2026-12-14 第1段・決定1）。画面（staff・admin とも）は作るときも変えるときも書けない
await check(G, "staff は cases に triagedBy を付けて作れない（振り分け担当）", false, () => setDoc(doc(prod(STAFF), "cases/new-tri1"), { ...newCase, triagedBy: "staff@tadakayo.jp" }));
await check(G, "staff は cases の triagedBy を書き換えられない（振り分け担当）", false, () => updateDoc(doc(prod(STAFF), "cases/c1"), { triagedBy: "staff@tadakayo.jp", updatedAt: 2 }));
await check(G, "staff は cases の triagedByName を書き換えられない（振り分け担当）", false, () => updateDoc(doc(prod(STAFF), "cases/c1"), { triagedByName: "x" }));
await check(G, "staff は cases の triagedAt を書き換えられない（振り分け担当）", false, () => updateDoc(doc(prod(STAFF), "cases/c1"), { triagedAt: 1 }));
// 振り分けを変えた記録（triageChangedAt・triageChangedBy・triageChangedByName）も Functions（setCaseTriage）だけが書く（2026-12-21）
await check(G, "staff は cases の triageChangedBy を書き換えられない（振り分けの変更の記録）", false, () => updateDoc(doc(prod(STAFF), "cases/c1"), { triageChangedBy: "x" }));
await check(G, "admin も cases の triageChangedAt を書き換えられない（振り分けの変更の記録）", false, () => updateDoc(doc(prod(ADMIN), "cases/c1"), { triageChangedAt: 1 }));
await check(G, "staff は cases に triageChangedByName を付けて作れない（振り分けの変更の記録）", false, () => setDoc(doc(prod(STAFF), "cases/new-tri-chg"), { ...newCase, triageChangedByName: "x" }));
await check(G, "admin も cases の triagedBy を書き換えられない（振り分け担当）", false, () => updateDoc(doc(prod(ADMIN), "cases/c1"), { triagedBy: "admin@tadakayo.jp" }));
await check(G, "staff は triagedBy 以外の項目を今までどおり書ける（担当の保存など）", true, () => updateDoc(doc(prod(STAFF), "cases/c1"), { assignedUserId: STAFF, assignedUserName: "x", assignedBy: STAFF, updatedAt: 3 }));

// 振り分けた人が入っている案件（c-tri）: 普段の更新は通り、triagedBy 系を変える・消す書き込みだけ拒否（staff・admin とも）
for (const [who, label] of [[STAFF, "staff"], [ADMIN, "admin"]]) {
  await check(G, `${label} は triagedBy 入りの案件の他の項目だけの更新（担当・状態）が通る`, true, () =>
    updateDoc(doc(prod(who), "cases/c-tri"), { assignedUserId: STAFF, assignedUserName: "x", assignedBy: who, status: 2, updatedAt: 5 }));
  await check(G, `${label} は triagedBy・triagedByName・triagedAt を同じ値のまま含めた書き込みが通る`, true, () =>
    updateDoc(doc(prod(who), "cases/c-tri"), { triagedBy: "admin@tadakayo.jp", triagedByName: "管理", triagedAt: 1000, updatedAt: 6 }));
  await check(G, `${label} は triagedBy を deleteField で消せない`, false, () => updateDoc(doc(prod(who), "cases/c-tri"), { triagedBy: deleteField() }));
  await check(G, `${label} は triagedByName を deleteField で消せない`, false, () => updateDoc(doc(prod(who), "cases/c-tri"), { triagedByName: deleteField() }));
  await check(G, `${label} は triagedAt を deleteField で消せない`, false, () => updateDoc(doc(prod(who), "cases/c-tri"), { triagedAt: deleteField() }));
  await check(G, `${label} は triagedBy の値を変えられない`, false, () => updateDoc(doc(prod(who), "cases/c-tri"), { triagedBy: `changed-by-${label}@tadakayo.jp` }));
  await check(G, `${label} は triagedAt の値を変えられない`, false, () => updateDoc(doc(prod(who), "cases/c-tri"), { triagedAt: 2000 }));
}

// role 未設定の既存登録者: 従来どおり登録済み扱い
await check(G, "role 未設定の登録者は cases を読める（従来どおり）", true, () => getDoc(doc(prod(LEGACY), "cases/c1")));
// 注: isEditor() は userData().role を直接読むので、role 未設定だと評価エラー＝書けない（従来どおり。今回は変えない）
await check(G, "role 未設定の登録者は cases に書けない（従来どおり）", false, () => setDoc(doc(prod(LEGACY), "cases/new-legacy"), newCase));
// ↑ 画面（role-rules.js）と Functions（accept-flow.js の roleAllows）は role 未設定をスタッフ扱い＝書ける。ルールだけ書けない（ズレ一覧 N8・本番の該当0人・2026-12-12）

// active の項目が無い登録者: ルールでは無効（active == true のときだけ有効）。2026-12-12 2-1d（ズレ一覧 R6）で画面もこれに合わせた
await check(G, "active の項目が無い登録者は cases を読めない（R6）", false, () => getDoc(doc(prod(NOACTIVE), "cases/c1")));
await check(G, "active の項目が無い登録者は cases に書けない（R6）", false, () => setDoc(doc(prod(NOACTIVE), "cases/new-noactive"), newCase));
await check(G, "active の項目が無い登録者も自分の users は読める（画面が「停止されています」と出すため）", true, () => getDoc(doc(prod(NOACTIVE), "users", NOACTIVE)));

// 練習生: 本番は読み書きとも不可
const denied = ["cases/c1", "shipments/s1", "quotes/q1", "offices/o1", "appConfig/main", "partners/p1@example.com",
  "partnerOrders/po1", "supportBadges/b1", "supportEvaluations/e1",
  // 2026-10-21 CRM改善で増えたコレクション（統合マージで追加）
  "bankTxns/t1", "bankConfig/presets", "_notifyLog/assign_x"];
for (const p of denied) {
  await check(G, `trainee は ${p} を読めない`, false, () => getDoc(doc(prod(TRAINEE), p)));
  await check(G, `trainee は ${p} に書けない`, false, () => setDoc(doc(prod(TRAINEE), p), { name: "x" }));
}
for (const c of ["cases", "shipments", "quotes", "offices", "appConfig", "partners"]) {
  await check(G, `trainee は ${c} を一覧できない`, false, () => getDocs(collection(prod(TRAINEE), c)));
}
await check(G, "trainee は cases を新規作成できない", false, () => setDoc(doc(prod(TRAINEE), "cases/new-trainee"), newCase));
await check(G, "trainee は consentRequests を一覧できない", false, () => getDocs(collection(prod(TRAINEE), "consentRequests")));
await check(G, "trainee は leadTokens を一覧できない", false, () => getDocs(collection(prod(TRAINEE), "leadTokens")));
await check(G, "trainee は自分の partners 登録を作れない", false, () => setDoc(doc(prod(TRAINEE), "partners", TRAINEE), { active: true }));
await check(G, "trainee は partnerOrders を作れない（パートナーでない）", false, () =>
  setDoc(doc(prod(TRAINEE), "partnerOrders/po-t"), { partnerEmail: TRAINEE }));

// 練習生: 自分の users だけは読める・onboardingDismissedAt だけ書ける（従来どおり）
await check(G, "trainee は自分の users を読める", true, () => getDoc(doc(prod(TRAINEE), "users", TRAINEE)));
await check(G, "trainee は他人の users を読めない", false, () => getDoc(doc(prod(TRAINEE), "users", STAFF)));
await check(G, "trainee は users を一覧できない", false, () => getDocs(collection(prod(TRAINEE), "users")));
await check(G, "trainee は自分の onboardingDismissedAt を書ける（従来どおり）", true, () =>
  updateDoc(doc(prod(TRAINEE), "users", TRAINEE), { onboardingDismissedAt: serverTimestamp() }));
await check(G, "trainee は自分の role を書き換えられない", false, () =>
  updateDoc(doc(prod(TRAINEE), "users", TRAINEE), { role: "staff" }));

// 伺える地域（2026-12-03）: 本人は serviceAreas・serviceAreasUpdatedAt だけ書ける（47都道府県名だけ・47件まで・サーバー時刻）
{
  const PREFS = ["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県", "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県",
    "東京都", "神奈川県", "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県", "三重県", "滋賀県",
    "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県", "香川県", "愛媛県",
    "高知県", "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県"];
  const sa = (areas) => ({ serviceAreas: areas, serviceAreasUpdatedAt: serverTimestamp() });
  await check(G, "trainee は自分の serviceAreas を書ける（伺える地域）", true, () =>
    updateDoc(doc(prod(TRAINEE), "users", TRAINEE), sa(["東京都", "千葉県"])));
  await check(G, "staff は自分の serviceAreas を書ける（setDoc merge）", true, () =>
    setDoc(doc(prod(STAFF), "users", STAFF), sa(["北海道"]), { merge: true }));
  await check(G, "staff は自分の serviceAreas を0件で保存できる（伺える地域なし）", true, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), sa([])));
  await check(G, "staff は47都道府県すべてを保存できる", true, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), sa(PREFS)));
  await check(G, "staff は他人の serviceAreas を書けない", false, () =>
    updateDoc(doc(prod(STAFF), "users", TRAINEE), sa(["東京都"])));
  await check(G, "trainee は他人の serviceAreas を書けない", false, () =>
    updateDoc(doc(prod(TRAINEE), "users", STAFF), sa(["東京都"])));
  await check(G, "本人でも serviceAreas と一緒に role は書けない", false, () =>
    updateDoc(doc(prod(TRAINEE), "users", TRAINEE), { ...sa(["東京都"]), role: "staff" }));
  await check(G, "本人でも serviceAreas と一緒に別の項目（address）は書けない", false, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), { ...sa(["東京都"]), address: "東京都千代田区" }));
  await check(G, "本人でも知らない県名（東京）は書けない", false, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), sa(["東京"])));
  await check(G, "本人でも48件は書けない", false, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), sa([...PREFS, "東京都"])));
  await check(G, "本人でも同じ県名の重複は書けない（2026-12-03 レビュー指摘3）", false, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), sa(["東京都", "東京都"])));
  await check(G, "本人でも serviceAreas が配列でなければ書けない", false, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), sa("東京都")));
  await check(G, "本人でも時刻がサーバー時刻でなければ書けない", false, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), { serviceAreas: ["東京都"], serviceAreasUpdatedAt: 1 }));
  await check(G, "@tadakayo.jp でない本人の users には書けない", false, () =>
    setDoc(doc(prod(OUTSIDER), "users", OUTSIDER), sa(["東京都"]), { merge: true }));
  await check(G, "admin は他人の serviceAreas を書ける（代わりに編集）", true, () =>
    updateDoc(doc(prod(ADMIN), "users", TRAINEE), sa(["沖縄県"])));
  await check(G, "onboarding の道は従来どおり（serviceAreas を足したあとも）", true, () =>
    updateDoc(doc(prod(STAFF), "users", STAFF), { onboardingDismissedAt: serverTimestamp() }));
}

// 未認証でも通る既存の例外はそのまま（練習生だからといって狭めない）
await check(G, "未認証でも consentRequests を get できる（従来どおり）", true, () => getDoc(doc(prod(null), "consentRequests/tok1")));
await check(G, "未認証でも leadTokens を get できる（従来どおり）", true, () => getDoc(doc(prod(null), "leadTokens/lt1")));
await check(G, "trainee も consentRequests を get できる（URLを知る人＝未認証と同じ）", true, () => getDoc(doc(prod(TRAINEE), "consentRequests/tok1")));
// 2026-12-12 2-1a（決定16・R8）: 商品を読めるのは登録職員と有効な認定パートナーだけ。練習生は読めない（それまでは認証済みなら誰でも）
await check(G, "trainee は products を読めない（2-1a 決定16）", false, () => getDoc(doc(prod(TRAINEE), "products/sku1")));
await check(G, "trainee は products に書けない", false, () => setDoc(doc(prod(TRAINEE), "products/sku1"), { name: "x" }));

// 倉庫（2026-10-24 docs/倉庫メニュー_設計_20261024.md §9.1）: 本番DBは自分の users だけ。他は Callable（warehouse*）経由
const whDenied = ["cases/c1", "shipments/s1", "quotes/q1", "offices/o1", "products/sku1", "appConfig/main", "partners/p1@example.com",
  "partnerOrders/po1", "supportBadges/b1", "supportEvaluations/e1", "bankTxns/t1", "_notifyLog/assign_x", "locations/L1", "inventoryMovements/m1"];
for (const p of whDenied) {
  await check(G, `warehouse は ${p} を読めない`, false, () => getDoc(doc(prod(WAREHOUSE), p)));
  await check(G, `warehouse は ${p} に書けない`, false, () => setDoc(doc(prod(WAREHOUSE), p), { name: "x" }));
}
for (const c of ["cases", "shipments", "quotes", "offices", "products", "consentRequests", "leadTokens", "users"]) {
  await check(G, `warehouse は ${c} を一覧できない`, false, () => getDocs(collection(prod(WAREHOUSE), c)));
}
await check(G, "warehouse は自分の users を読める", true, () => getDoc(doc(prod(WAREHOUSE), "users", WAREHOUSE)));
await check(G, "warehouse は他人の users を読めない", false, () => getDoc(doc(prod(WAREHOUSE), "users", STAFF)));
await check(G, "warehouse は自分の role・locationIds を書き換えられない", false, () =>
  updateDoc(doc(prod(WAREHOUSE), "users", WAREHOUSE), { role: "staff", locationIds: ["L1", "L2"] }));
await check(G, "warehouse は自分の onboardingDismissedAt を書ける（本人の例外は従来どおり）", true, () =>
  updateDoc(doc(prod(WAREHOUSE), "users", WAREHOUSE), { onboardingDismissedAt: serverTimestamp() }));
await check(G, "warehouse も consentRequests を get できる（URLを知る人＝未認証と同じ）", true, () => getDoc(doc(prod(WAREHOUSE), "consentRequests/tok1")));
// 倉庫を足しても staff・viewer・admin・role 未設定・パートナー向けの商品閲覧は従来どおり
await check(G, "staff は shipments を読める（倉庫追加後も従来どおり）", true, () => getDoc(doc(prod(STAFF), "shipments/s1")));
await check(G, "staff は shipments に書ける（倉庫追加後も従来どおり）", true, () => setDoc(doc(prod(STAFF), "shipments/new-staff"), { name: "x" }));
await check(G, "staff は products を読める（従来どおり）", true, () => getDoc(doc(prod(STAFF), "products/sku1")));
await check(G, "viewer は products を読める（従来どおり）", true, () => getDoc(doc(prod(VIEWER), "products/sku1")));
await check(G, "role 未設定の登録者は offices を読める（従来どおり）", true, () => getDoc(doc(prod(LEGACY), "offices/o1")));
// 2026-12-12 2-1a（決定16・R8）: p1@example.com は partners に文書はあるが active でない＝有効な認定パートナーではないので読めない
await check(G, "users の無い認証済みで有効な認定パートナーでない人は products を読めない（2-1a 決定16）", false, () => getDoc(doc(prod("p1@example.com"), "products/sku1")));
await check(G, "未登録の @tadakayo.jp は products を読めない（2-1a 決定16）", false, () => getDoc(doc(prod(UNREG), "products/sku1")));

// 未登録・未認証
await check(G, "未登録の @tadakayo.jp は cases を読めない", false, () => getDoc(doc(prod(UNREG), "cases/c1")));
await check(G, "未登録の @tadakayo.jp は cases に書けない", false, () => setDoc(doc(prod(UNREG), "cases/x"), newCase));
await check(G, "未認証は cases を読めない", false, () => getDoc(doc(prod(null), "cases/c1")));
await check(G, "@tadakayo.jp 以外は cases を読めない", false, () => getDoc(doc(prod(OUTSIDER), "cases/c1")));

// ---- 育成コースの進み具合（learningProgress・2026-10-24） ----
const LP = (email) => ["learningProgress", email];
const lpData = { videos: { "L-A": { maxPos: 10, duration: 150, doneAt: null } }, lastAt: 2 };
await check(G, "staff は自分の learningProgress を読める", true, () => getDoc(doc(prod(STAFF), ...LP(STAFF))));
await check(G, "staff は自分の learningProgress を更新できる", true, () => setDoc(doc(prod(STAFF), ...LP(STAFF)), lpData, { merge: true }));
await check(G, "admin は自分の learningProgress を新しく作れる", true, () => setDoc(doc(prod(ADMIN), ...LP(ADMIN)), lpData));
await check(G, "viewer も自分の learningProgress は書ける（自分の学習の記録）", true, () => setDoc(doc(prod(VIEWER), ...LP(VIEWER)), lpData, { merge: true }));
await check(G, "staff は他人の learningProgress に書けない", false, () => setDoc(doc(prod(STAFF), ...LP(VIEWER)), lpData, { merge: true }));
await check(G, "staff は他人の learningProgress を新しく作れない", false, () => setDoc(doc(prod(STAFF), ...LP("nobody@tadakayo.jp")), lpData));
await check(G, "staff は他人の learningProgress を読める（トレーナーの一覧）", true, () => getDoc(doc(prod(STAFF), ...LP(TRAINEE))));
await check(G, "staff は learningProgress を一覧できる", true, () => getDocs(collection(prod(STAFF), "learningProgress")));
await check(G, "trainee は自分の learningProgress を読める", true, () => getDoc(doc(prod(TRAINEE), ...LP(TRAINEE))));
await check(G, "trainee は自分の learningProgress を更新できる", true, () => setDoc(doc(prod(TRAINEE), ...LP(TRAINEE)), lpData, { merge: true }));
await check(G, "trainee は他人の learningProgress を読めない", false, () => getDoc(doc(prod(TRAINEE), ...LP(STAFF))));
await check(G, "trainee は他人の learningProgress に書けない", false, () => setDoc(doc(prod(TRAINEE), ...LP(STAFF)), lpData, { merge: true }));
await check(G, "trainee は learningProgress を一覧できない", false, () => getDocs(collection(prod(TRAINEE), "learningProgress")));
await check(G, "trainee も自分の learningProgress は消せない", false, () => deleteDoc(doc(prod(TRAINEE), ...LP(TRAINEE))));
await check(G, "staff も自分の learningProgress は消せない", false, () => deleteDoc(doc(prod(STAFF), ...LP(STAFF))));
await check(G, "admin は他人の learningProgress を消せる", true, () => deleteDoc(doc(prod(ADMIN), ...LP(VIEWER))));
await check(G, "未登録の @tadakayo.jp は自分の learningProgress を作れない", false, () => setDoc(doc(prod(UNREG), ...LP(UNREG)), lpData));
await check(G, "未登録の @tadakayo.jp は他人の learningProgress を読めない", false, () => getDoc(doc(prod(UNREG), ...LP(STAFF))));
await check(G, "無効（active=false）の登録者は自分の learningProgress を作れない", false, () => setDoc(doc(prod(INACTIVE), ...LP(INACTIVE)), lpData));
await check(G, "@tadakayo.jp 以外は自分のメールの learningProgress も作れない", false, () => setDoc(doc(prod(OUTSIDER), ...LP(OUTSIDER)), lpData));
await check(G, "未認証は learningProgress を読めない", false, () => getDoc(doc(prod(null), ...LP(STAFF))));

// =====================================================================
// 練習DB
// =====================================================================
const P = "練習DB";
for (const [who, email] of [["staff", STAFF], ["viewer", VIEWER], ["trainee", TRAINEE], ["未登録の @tadakayo.jp", UNREG]]) {
  await check(P, `${who} は練習DBの cases に書ける`, true, () => setDoc(doc(practice(email), "cases", `p-${who}`), newCase));
  await check(P, `${who} は練習DBの cases を読める`, true, () => getDoc(doc(practice(email), "cases", `p-${who}`)));
}
await check(P, "trainee は練習DBの cases を一覧できる", true, () => getDocs(collection(practice(TRAINEE), "cases")));
await check(P, "trainee は練習DBの shipments/quotes に書ける", true, async () => {
  const db = practice(TRAINEE);
  await setDoc(doc(db, "shipments/ps1"), { name: "x" });
  return setDoc(doc(db, "quotes/pq1"), { name: "x" });
});
await check(P, "trainee は練習DBのサブコレクションにも書ける", true, () => setDoc(doc(practice(TRAINEE), "cases/p-trainee/activities/a1"), { memo: "x" }));
await check(P, "メール未確認の @tadakayo.jp は読めない", false, () => getDoc(doc(practice(STAFF, { verified: false }), "cases/p-staff")));
await check(P, "メール未確認の @tadakayo.jp は書けない", false, () => setDoc(doc(practice(STAFF, { verified: false }), "cases/x"), newCase));
await check(P, "@tadakayo.jp 以外は読めない", false, () => getDoc(doc(practice(OUTSIDER), "cases/p-staff")));
await check(P, "@tadakayo.jp 以外は書けない", false, () => setDoc(doc(practice(OUTSIDER), "cases/x"), newCase));
await check(P, "未認証は読めない", false, () => getDoc(doc(practice(null), "cases/p-staff")));
await check(P, "未認証は書けない", false, () => setDoc(doc(practice(null), "cases/x"), newCase));
await check(P, "users は staff でも読めない", false, () => getDoc(doc(practice(STAFF), "users", STAFF)));
await check(P, "users は staff でも書けない", false, () => setDoc(doc(practice(STAFF), "users", STAFF), { role: "admin", active: true }));
await check(P, "users は trainee でも書けない", false, () => setDoc(doc(practice(TRAINEE), "users", TRAINEE), { role: "admin", active: true }));
await check(P, "users を一覧できない", false, () => getDocs(collection(practice(STAFF), "users")));
await check(P, "users の下のサブコレクションにも書けない", false, () => setDoc(doc(practice(STAFF), "users", STAFF, "x", "y"), { a: 1 }));
// 2026-10-21 統合マージ: CRM改善の新しいコレクションも練習DBで使える（入金明細の取り込み・設定）。_notifyLog だけは閉じる
await check(P, "trainee は練習DBの bankTxns に書ける", true, () => setDoc(doc(practice(TRAINEE), "bankTxns/h1"), { amount: 1000 }));
await check(P, "trainee は練習DBの bankConfig に書ける", true, () => setDoc(doc(practice(TRAINEE), "bankConfig/presets"), { a: 1 }));
await check(P, "staff は練習DBの appConfig を読める", true, () => getDoc(doc(practice(STAFF), "appConfig/settings")));
await check(P, "練習DBの _notifyLog は staff でも読めない", false, () => getDoc(doc(practice(STAFF), "_notifyLog/x")));
await check(P, "練習DBの _notifyLog は staff でも書けない", false, () => setDoc(doc(practice(STAFF), "_notifyLog/x"), { a: 1 }));
await check(P, "練習DBの _notifyLog を一覧できない", false, () => getDocs(collection(practice(STAFF), "_notifyLog")));

// 練習DBのルールが本番DBに効いていない（同じエミュレータ・同じプロジェクトで、本番DBでは拒否される）
await check(P, "【分離】本番DBでは trainee は cases を読めない", false, () => getDoc(doc(prod(TRAINEE), "cases/c1")));
await check(P, "【分離】本番DBでは trainee は cases に書けない", false, () => setDoc(doc(prod(TRAINEE), "cases/p-leak"), newCase));
await check(P, "【分離】本番DBでは未登録の @tadakayo.jp は読めない", false, () => getDoc(doc(prod(UNREG), "cases/c1")));
await check(P, "【分離】練習DBで書いた cases/p-trainee は本番DBに無い", true, async () => {
  let snap;
  await env.withSecurityRulesDisabled(async (ctx) => { snap = await getDoc(doc(ctx.firestore(), "cases/p-trainee")); });
  if (snap.exists()) throw new Error("本番DBに練習の書き込みが入っている");
});
await check(P, "【分離】本番DBの cases/c1 は練習DBに無い", true, async () => {
  const snap = await getDoc(doc(practice(STAFF), "cases/c1"));
  if (snap.exists()) throw new Error("練習DBに本番のデータが見えている");
});

// =====================================================================
// Storage
// =====================================================================
const S = "Storage";
const files = {
  photo: "sessions/sess1/photos/p1.jpg",
  report: "reports/r1.pdf",
  document: "documents/c1/f1.pdf",
  invoice: "invoices/s1/inv.pdf",
  quote: "quotes/c1/q1.pdf",
  tracking: "shipments/s1/tracking/t1.jpg",
  training: "training/manual.mp4",
};
await env.clearStorage();
await env.withSecurityRulesDisabled(async (ctx) => {
  for (const p of Object.values(files)) await uploadString(ref(ctx.storage(), p), "seed");
});
const st = (email) =>
  email ? env.authenticatedContext(email, { email, email_verified: true }).storage() : env.unauthenticatedContext().storage();
const img = { contentType: "image/jpeg" };

for (const [k, p] of Object.entries(files)) {
  if (k === "training") continue;
  await check(S, `trainee は ${p} を読めない`, false, () => getMetadata(ref(st(TRAINEE), p)));
}
await check(S, "trainee は training/（動画マニュアル）を読める", true, () => getMetadata(ref(st(TRAINEE), files.training)));
await check(S, "trainee は訪問写真を置けない", false, () => uploadString(ref(st(TRAINEE), "sessions/sess1/photos/t.jpg"), "x", "raw", img));
await check(S, "trainee は報告書を置けない", false, () => uploadString(ref(st(TRAINEE), "reports/t.pdf"), "x"));
await check(S, "trainee は書類を置けない", false, () => uploadString(ref(st(TRAINEE), "documents/c1/t.pdf"), "x"));
await check(S, "trainee は追跡番号の写真を置けない", false, () => uploadString(ref(st(TRAINEE), "shipments/s1/tracking/t.jpg"), "x", "raw", img));

// 倉庫（2026-10-24）: 練習生と同じく職員向けファイルは読めない・置けない。training/ だけ読める
for (const [k, p] of Object.entries(files)) {
  if (k === "training") continue;
  await check(S, `warehouse は ${p} を読めない`, false, () => getMetadata(ref(st(WAREHOUSE), p)));
}
await check(S, "warehouse は training/（動画マニュアル）を読める", true, () => getMetadata(ref(st(WAREHOUSE), files.training)));
await check(S, "warehouse は訪問写真を置けない", false, () => uploadString(ref(st(WAREHOUSE), "sessions/sess1/photos/w.jpg"), "x", "raw", img));
await check(S, "warehouse は報告書を置けない", false, () => uploadString(ref(st(WAREHOUSE), "reports/w.pdf"), "x"));
await check(S, "warehouse は書類を置けない", false, () => uploadString(ref(st(WAREHOUSE), "documents/c1/w.pdf"), "x"));
await check(S, "warehouse は追跡番号の写真を置けない", false, () => uploadString(ref(st(WAREHOUSE), "shipments/s1/tracking/w.jpg"), "x", "raw", img));

for (const [k, p] of Object.entries(files)) {
  await check(S, `staff は ${p} を読める（従来どおり）`, true, () => getMetadata(ref(st(STAFF), p)));
}
await check(S, "viewer は請求書PDFを読める（従来どおり）", true, () => getMetadata(ref(st(VIEWER), files.invoice)));
await check(S, "users の無い @tadakayo.jp も訪問写真を読める（従来どおり）", true, () => getMetadata(ref(st(UNREG), files.photo)));
await check(S, "users の無い @tadakayo.jp も見積PDFを読める（従来どおり）", true, () => getMetadata(ref(st(UNREG), files.quote)));
await check(S, "staff は訪問写真を置ける（従来どおり）", true, () => uploadString(ref(st(STAFF), "sessions/sess1/photos/s.jpg"), "x", "raw", img));
await check(S, "staff は追跡番号の写真を置ける（従来どおり）", true, () => uploadString(ref(st(STAFF), "shipments/s1/tracking/s.jpg"), "x", "raw", img));
await check(S, "viewer は追跡番号の写真を置けない（従来どおり）", false, () => uploadString(ref(st(VIEWER), "shipments/s1/tracking/v.jpg"), "x", "raw", img));
await check(S, "staff も請求書PDFは置けない（従来どおり）", false, () => uploadString(ref(st(STAFF), "invoices/s1/x.pdf"), "x"));
await check(S, "staff も training/ には置けない（従来どおり）", false, () => uploadString(ref(st(STAFF), "training/x.mp4"), "x"));
await check(S, "@tadakayo.jp 以外は訪問写真を読めない", false, () => getMetadata(ref(st(OUTSIDER), files.photo)));
await check(S, "@tadakayo.jp 以外は training/ を読めない", false, () => getMetadata(ref(st(OUTSIDER), files.training)));
await check(S, "未認証は請求書PDFを読めない", false, () => getMetadata(ref(st(null), files.invoice)));

// =====================================================================
// 署名済みの承諾書のファイル（2026-12-04）
//   Firestore consentSignedFiles/{fileId}（追加だけ）と Storage consents/{token}/signed/{ミリ秒}_{fileId}.{拡張子}（置くだけ）
// =====================================================================
const SF = "署名済みの承諾書のファイル";
const TOK = "0123456789abcdef0123456789abcdef"; // 承諾書のトークン（本番は16バイトの16進＝32文字）
const TOK_OTHER = "fedcba9876543210fedcba9876543210";
const TOK_SUPPORT = "aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbb";
const FID = "AbCdEfGhIj0123456789"; // Firestore の自動IDと同じ形（英数字20文字）
const sfPath = (fid = FID, ext = "pdf", token = TOK) => `consents/${token}/signed/1733300000000_${fid}.${ext}`;
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, "cases", "cSigned"), { name: "seed", orderConsentToken: TOK });
  await setDoc(doc(db, "cases", "cOther"), { name: "seed", orderConsentToken: TOK_OTHER });
  await setDoc(doc(db, "consentRequests", TOK), { kind: "order", status: "signed" });
  // 伴走支援だけの承諾書（kind が order でない）。この承諾書にはファイルの記録を作れない
  await setDoc(doc(db, "cases", "cSupport"), { name: "seed", orderConsentToken: TOK_SUPPORT });
  await setDoc(doc(db, "consentRequests", TOK_SUPPORT), { status: "signed" });
  await setDoc(doc(db, "consentSignedFiles", "Existing000000000001"), {
    consentToken: TOK, caseId: "cSigned", path: sfPath("Existing000000000001"), name: "seed.pdf",
    contentType: "application/pdf", size: 10, uploadedBy: STAFF, uploadedAt: new Date(),
  });
});
const sfRec = (email, over = {}, fid = FID) => ({
  consentToken: TOK, caseId: "cSigned", path: sfPath(fid), name: "承諾書_署名済み.pdf",
  contentType: "application/pdf", size: 12345, uploadedBy: email, uploadedByName: "テスト", uploadedAt: serverTimestamp(), ...over,
});
let seq = 0;
const nid = () => `NewFile${String(++seq).padStart(13, "0")}`; // 英数字20文字
const sfCreate = (email, over = {}, fid = nid()) => setDoc(doc(prod(email), "consentSignedFiles", fid), sfRec(email, over, fid));

// --- Firestore: 追加 ---
await check(SF, "staff は記録を追加できる（PDF）", true, () => sfCreate(STAFF));
await check(SF, "admin は記録を追加できる", true, () => sfCreate(ADMIN));
await check(SF, "staff は画像（image/heic）の記録を追加できる", true, () => { const f = nid(); return setDoc(doc(prod(STAFF), "consentSignedFiles", f), sfRec(STAFF, { contentType: "image/heic", path: sfPath(f, "heic") }, f)); });
await check(SF, "uploadedByName が無くても追加できる", true, () => { const f = nid(); const r = sfRec(STAFF, {}, f); delete r.uploadedByName; return setDoc(doc(prod(STAFF), "consentSignedFiles", f), r); });
await check(SF, "viewer は記録を追加できない", false, () => sfCreate(VIEWER));
await check(SF, "trainee は記録を追加できない", false, () => sfCreate(TRAINEE));
await check(SF, "warehouse は記録を追加できない", false, () => sfCreate(WAREHOUSE));
await check(SF, "users の無い @tadakayo.jp は記録を追加できない", false, () => sfCreate(UNREG));
await check(SF, "未認証は記録を追加できない", false, () => setDoc(doc(prod(null), "consentSignedFiles", nid()), sfRec("x@tadakayo.jp")));
await check(SF, "保存した人が本人でなければ追加できない", false, () => sfCreate(STAFF, { uploadedBy: ADMIN }));
await check(SF, "PDF・画像以外（text/plain）は追加できない", false, () => sfCreate(STAFF, { contentType: "text/plain" }));
await check(SF, "SVG（image/svg+xml）は追加できない", false, () => sfCreate(STAFF, { contentType: "image/svg+xml" }));
await check(SF, "大文字の SVG（image/SVG+XML）も追加できない", false, () => sfCreate(STAFF, { contentType: "image/SVG+XML" }));
await check(SF, "発注の承諾書でない承諾書（kind が order でない）には追加できない", false, () => { const f = nid(); return setDoc(doc(prod(STAFF), "consentSignedFiles", f), sfRec(STAFF, { consentToken: TOK_SUPPORT, caseId: "cSupport", path: sfPath(f, "pdf", TOK_SUPPORT) }, f)); });
await check(SF, "10MB ちょうどは追加できない", false, () => sfCreate(STAFF, { size: 10 * 1024 * 1024 }));
await check(SF, "10MB 未満（10MB−1バイト）は追加できる", true, () => sfCreate(STAFF, { size: 10 * 1024 * 1024 - 1 }));
await check(SF, "大きさ0は追加できない", false, () => sfCreate(STAFF, { size: 0 }));
await check(SF, "案件の承諾書と違うトークンは追加できない", false, () => sfCreate(STAFF, { consentToken: TOK_OTHER }));
await check(SF, "別の案件（承諾書が違う）を名乗ると追加できない", false, () => sfCreate(STAFF, { caseId: "cOther" }));
await check(SF, "無い案件では追加できない", false, () => sfCreate(STAFF, { caseId: "nope" }));
await check(SF, "置き場所の形が違うと追加できない（別のファイルID）", false, () => sfCreate(STAFF, { path: sfPath("ZZZZZZZZZZZZZZZZZZZZ") }));
await check(SF, "置き場所の形が違うと追加できない（別の承諾書）", false, () => { const f = nid(); return setDoc(doc(prod(STAFF), "consentSignedFiles", f), sfRec(STAFF, { path: sfPath(f, "pdf", TOK_OTHER) }, f)); });
await check(SF, "時刻がサーバー時刻でなければ追加できない", false, () => sfCreate(STAFF, { uploadedAt: new Date() }));
await check(SF, "知らない項目を足すと追加できない", false, () => sfCreate(STAFF, { url: "https://example.com/x" }));
await check(SF, "ファイルIDの形が違うと追加できない", false, () => setDoc(doc(prod(STAFF), "consentSignedFiles", "bad.id"), sfRec(STAFF, { path: sfPath("bad.id") }, "bad.id")));
// --- Firestore: 直す・消す（だれもできない） ---
const EX = "consentSignedFiles/Existing000000000001";
await check(SF, "staff は記録を直せない（上書き）", false, () => setDoc(doc(prod(STAFF), EX), sfRec(STAFF, { path: sfPath("Existing000000000001") }, "Existing000000000001")));
await check(SF, "staff は記録を直せない（update）", false, () => updateDoc(doc(prod(STAFF), EX), { name: "x.pdf" }));
await check(SF, "admin も記録を直せない", false, () => updateDoc(doc(prod(ADMIN), EX), { name: "x.pdf" }));
await check(SF, "staff は記録を消せない", false, () => deleteDoc(doc(prod(STAFF), EX)));
await check(SF, "admin も記録を消せない", false, () => deleteDoc(doc(prod(ADMIN), EX)));
// --- Firestore: 読む ---
await check(SF, "staff は記録を読める", true, () => getDoc(doc(prod(STAFF), EX)));
await check(SF, "viewer は記録を読める", true, () => getDoc(doc(prod(VIEWER), EX)));
await check(SF, "staff は記録を一覧できる", true, () => getDocs(collection(prod(STAFF), "consentSignedFiles")));
await check(SF, "trainee は記録を読めない", false, () => getDoc(doc(prod(TRAINEE), EX)));
await check(SF, "warehouse は記録を読めない", false, () => getDoc(doc(prod(WAREHOUSE), EX)));
await check(SF, "未認証は記録を読めない", false, () => getDoc(doc(prod(null), EX)));
await check(SF, "users の無い @tadakayo.jp は記録を読めない", false, () => getDoc(doc(prod(UNREG), EX)));
await check(SF, "active でない人は記録を読めない", false, () => getDoc(doc(prod(INACTIVE), EX)));
await check(SF, "trainee は記録を一覧できない", false, () => getDocs(collection(prod(TRAINEE), "consentSignedFiles")));
await check(SF, "users の無い @tadakayo.jp は記録を一覧できない", false, () => getDocs(collection(prod(UNREG), "consentSignedFiles")));
await check(SF, "承諾書の文書（consentRequests）は従来どおり未認証でも get できる（ここに職員の情報を書かない理由）", true, () => getDoc(doc(prod(null), "consentRequests", TOK)));

const put0 = (email, p, meta = { contentType: "application/pdf" }) => uploadString(ref(st(email), p), "x", "raw", meta);
// --- Storage（先に Firestore の記録があり、記録と一致するファイルだけ置ける・独立レビュー 中-2） ---
const pdf = { contentType: "application/pdf" };
// 記録をルールを通さずに置く（画面では担当が先に作る。記録の作成そのもののルールは上で確かめた）
const seedRec = (fid, over = {}) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "consentSignedFiles", fid), {
  consentToken: TOK, caseId: "cSigned", path: sfPath(fid), name: "x.pdf", contentType: "application/pdf", size: 1,
  uploadedBy: STAFF, uploadedAt: new Date(), ...over,
}));
const EXF = "Existing000000000001";
await env.withSecurityRulesDisabled(async (ctx) => {
  await uploadString(ref(ctx.storage(), sfPath(EXF)), "seed", "raw", { contentType: "application/pdf" });
});
// 記録を置いてから、その記録どおりにアップロードする（email の本人の記録）
async function putWithRec(email, { ext = "pdf", contentType = "application/pdf", data = "x", token = TOK, rec = {}, fid = nid(), path } = {}) {
  const p = path || sfPath(fid, ext, token);
  const size = typeof data === "string" ? new TextEncoder().encode(data).length : data.byteLength;
  await seedRec(fid, { uploadedBy: email || "none@tadakayo.jp", contentType, size, path: sfPath(fid, ext, token), consentToken: token, ...rec });
  const r = ref(st(email), p);
  return typeof data === "string" ? uploadString(r, data, "raw", { contentType }) : uploadBytes(r, data, { contentType });
}
await check(SF, "Storage: staff は記録どおりの PDF を置ける", true, () => putWithRec(STAFF));
await check(SF, "Storage: staff は JPEG を置ける", true, () => putWithRec(STAFF, { ext: "jpg", contentType: "image/jpeg" }));
await check(SF, "Storage: staff は HEIC を置ける", true, () => putWithRec(STAFF, { ext: "heic", contentType: "image/heic" }));
await check(SF, "Storage: admin は PDF を置ける", true, () => putWithRec(ADMIN));
await check(SF, "Storage: 記録が無いと置けない（孤立ファイルを作らない）", false, () => put0(STAFF, sfPath(nid())));
await check(SF, "Storage: 他人の記録には置けない（uploadedBy が本人でない）", false, () => putWithRec(STAFF, { rec: { uploadedBy: ADMIN } }));
await check(SF, "Storage: 記録と種類が違うと置けない", false, () => putWithRec(STAFF, { rec: { contentType: "image/png" } }));
await check(SF, "Storage: 記録と大きさが違うと置けない", false, () => putWithRec(STAFF, { rec: { size: 999 } }));
await check(SF, "Storage: 記録と置き場所が違うと置けない（別の拡張子）", false, () => { const f = nid(); return putWithRec(STAFF, { fid: f, path: sfPath(f, "png") }); });
await check(SF, "Storage: 記録の承諾書と違う承諾書の場所には置けない", false, () => { const f = nid(); return putWithRec(STAFF, { fid: f, rec: { consentToken: TOK_OTHER } }); });
await check(SF, "Storage: viewer は置けない（記録があっても）", false, () => putWithRec(VIEWER));
await check(SF, "Storage: trainee は置けない", false, () => putWithRec(TRAINEE));
await check(SF, "Storage: warehouse は置けない", false, () => putWithRec(WAREHOUSE));
await check(SF, "Storage: users の無い @tadakayo.jp は置けない", false, () => putWithRec(UNREG));
await check(SF, "Storage: role 未設定の登録者は置けない（Firestore の isEditor と同じ）", false, () => putWithRec(LEGACY));
await check(SF, "Storage: active でない人は置けない", false, () => putWithRec(INACTIVE));
await check(SF, "Storage: @tadakayo.jp 以外は置けない", false, () => putWithRec(OUTSIDER));
await check(SF, "Storage: 未認証は置けない", false, () => putWithRec(null));
await check(SF, "Storage: PDF・画像以外（text/plain）は置けない（記録が同じでも）", false, () => putWithRec(STAFF, { ext: "txt", contentType: "text/plain" }));
await check(SF, "Storage: HTML は置けない", false, () => putWithRec(STAFF, { ext: "html", contentType: "text/html" }));
await check(SF, "Storage: SVG は置けない", false, () => putWithRec(STAFF, { ext: "svg", contentType: "image/svg+xml" }));
await check(SF, "Storage: 大文字の SVG（image/SVG+XML）も置けない", false, () => putWithRec(STAFF, { ext: "svg", contentType: "image/SVG+XML" }));
await check(SF, "Storage: 10MB ちょうどは置けない", false, () => putWithRec(STAFF, { data: new Uint8Array(10 * 1024 * 1024) }));
await check(SF, "Storage: 10MB 未満（10MB−1バイト）は置ける", true, () => putWithRec(STAFF, { data: new Uint8Array(10 * 1024 * 1024 - 1) }));
await check(SF, "Storage: ファイル名の形が違うと置けない", false, () => putWithRec(STAFF, { path: `consents/${TOK}/signed/署名済み.pdf` }));
await check(SF, "Storage: トークンの形が違うと置けない", false, () => putWithRec(STAFF, { token: "tok1" }));
await check(SF, "Storage: staff も上書きできない", false, () => put0(STAFF, sfPath(EXF)));
await check(SF, "Storage: admin も上書きできない", false, () => put0(ADMIN, sfPath(EXF)));
await check(SF, "Storage: staff はメタデータを書き換えられない", false, () => updateMetadata(ref(st(STAFF), sfPath(EXF)), { contentType: "image/svg+xml" }));
await check(SF, "Storage: admin もメタデータを書き換えられない", false, () => updateMetadata(ref(st(ADMIN), sfPath(EXF)), { customMetadata: { a: "b" } }));
await check(SF, "Storage: staff も消せない", false, () => deleteObject(ref(st(STAFF), sfPath(EXF))));
await check(SF, "Storage: admin も消せない", false, () => deleteObject(ref(st(ADMIN), sfPath(EXF))));
// 読む・一覧（登録あり・active・練習生／倉庫でない人だけ・独立レビュー 中-1）
const sfDir = `consents/${TOK}/signed`;
await check(SF, "Storage: staff は読める", true, () => getMetadata(ref(st(STAFF), sfPath(EXF))));
await check(SF, "Storage: viewer は読める", true, () => getMetadata(ref(st(VIEWER), sfPath(EXF))));
await check(SF, "Storage: staff は一覧できる", true, () => listAll(ref(st(STAFF), sfDir)));
for (const [who, label] of [[TRAINEE, "trainee"], [WAREHOUSE, "warehouse"], [UNREG, "users の無い @tadakayo.jp"], [INACTIVE, "active でない人"], [LEGACY, null], [OUTSIDER, "@tadakayo.jp 以外"], [null, "未認証"]]) {
  if (!label) continue;
  await check(SF, `Storage: ${label}は読めない`, false, () => getMetadata(ref(st(who), sfPath(EXF))));
  await check(SF, `Storage: ${label}は一覧できない`, false, () => listAll(ref(st(who), sfDir)));
}
// role 未設定の登録者は、Firestore の isRegistered() と同じく読める（置けないのは上で確認）
await check(SF, "Storage: role 未設定の登録者は読める（Firestore の isRegistered と同じ）", true, () => getMetadata(ref(st(LEGACY), sfPath(EXF))));

// ---- 後始末と結果 ----
for (const app of practiceApps) await deleteApp(app);
await env.cleanup();

let failed = 0;
for (const [group, list] of Object.entries(results)) {
  const ok = list.filter(([p]) => p).length;
  console.log(`\n## ${group}: ${ok}/${list.length} 合格`);
  for (const [p, label] of list) {
    console.log(`${p ? "  ✅" : "  ❌"} ${label}`);
    if (!p) failed++;
  }
}
const total = Object.values(results).reduce((n, l) => n + l.length, 0);
console.log(`\n合計: ${total - failed}/${total} 合格`);
process.exit(failed ? 1 : 0);
