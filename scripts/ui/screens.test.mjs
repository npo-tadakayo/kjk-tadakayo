// CRM の画面テスト（案件一覧・案件詳細・出荷・請求 × admin・staff・trainee・viewer）2026-12-12
//
// 実際のブラウザ（Playwright の Chromium）で画面を開き、決め事どおりに見える・押せるかを確かめる。
// つなぐのはローカルのエミュレータだけ（admin/js/emu.js: localhost・http・?emu=1 のときだけ demo-kjk に差し替える）。
// 単体では動かさず scripts/ui/run.sh から呼ぶ（エミュレータの起動・後片付けは run.sh が持つ）。
//
// 流れ: ダミーデータを入れる（seed.mjs）→ admin/ を http://localhost:<UI_PORT>/ で配る（serve.mjs）
//       → ロールごとに新しいブラウザの文脈で、Auth エミュレータのポップアップからログイン → 3画面を確かめる
// 終了コード: 全部合格 0 ／ 1件でも不合格 1
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./serve.mjs";
import { seed, USERS, CASES, OFFICES, PARTNER, PROJECT } from "./seed.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADMIN = path.resolve(HERE, "..", "..", "admin");
const PORT = Number(process.env.UI_PORT || 5055);
const BASE = `http://localhost:${PORT}`;
const WAIT = 15000;          // 1つの要素・状態を待つ上限
const TOTAL_LIMIT = 280000;  // 全体の上限（5分を超えないように）

if (PROJECT !== "demo-kjk") { console.error("demo-kjk 以外では動かさない"); process.exit(2); }
for (const v of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env[v] || "")) {
    console.error(`${v} がローカルのエミュレータを指していない（run.sh から動かす）`); process.exit(2);
  }
}
const watchdog = setTimeout(() => { console.error(`全体の上限 ${TOTAL_LIMIT / 1000} 秒を超えた`); process.exit(1); }, TOTAL_LIMIT);

const results = [];
function record(role, screen, name, ok, detail = "") {
  results.push({ role, screen, name, ok, detail });
  console.log(`${ok ? "  ok " : "  NG "} [${role}] ${screen}: ${name}${ok ? "" : ` — ${detail}`}`);
}
async function check(role, screen, name, fn) {
  try { await fn(); record(role, screen, name, true); }
  catch (e) { record(role, screen, name, false, String(e.message || e).split("\n")[0].slice(0, 200)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const SCREEN_WORDS = { cases: "案件一覧", detail: "案件詳細", supply: "出荷・請求" };

// ===== ログイン（Auth エミュレータのポップアップ: Add new account → メール → Sign in） =====
async function login(ctx, page, user) {
  await page.goto(`${BASE}/index.html?emu=1`);
  // ボタンのクリック処理は、Firebase の部品（gstatic から読む）の読み込み後に付く。CI では遅く、早く押すと何も起きない
  // （12/12 CI で1回、ポップアップ待ちのタイムアウト）。読み込みが落ち着くのを待ち、出なければ押し直す（最大3回）
  await page.waitForLoadState("networkidle", { timeout: WAIT }).catch(() => {});
  let popup = null;
  for (let i = 0; i < 3 && !popup; i++) {
    [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null), page.click("#loginBtn")]);
  }
  if (!popup) throw new Error("ログインのポップアップが3回押しても開かない");
  await popup.waitForLoadState();
  if (!popup.url().startsWith("http://localhost:9099/") && !popup.url().startsWith("http://127.0.0.1:9099/")) {
    throw new Error(`ログインのポップアップがエミュレータではない: ${popup.url().slice(0, 60)}`);
  }
  await popup.click("#add-account-button", { timeout: WAIT });
  await popup.fill("#email-input", user.email);
  await popup.fill("#display-name-input", user.name);
  await popup.click("#sign-in");
  await page.waitForURL(/\/cases(\.html)?/, { timeout: WAIT });
}

const textOf = (page, sel) => page.locator(sel).innerText({ timeout: WAIT });
const waitText = (page, sel, words) => page.waitForFunction(
  ([s, ws]) => { const el = document.querySelector(s); const t = el ? el.innerText : ""; return ws.every((w) => t.includes(w)); },
  [sel, words], { timeout: WAIT });
async function waitDisabled(loc) {
  const h = await loc.elementHandle({ timeout: WAIT });
  try { await loc.page().waitForFunction((el) => el.disabled === true, h, { timeout: WAIT }); }
  catch (_) { throw new Error(`押せるまま: ${(await loc.innerText().catch(() => "?")).trim()}`); }
}
const VIEWER_BAR = "閲覧のみの権限でログインしています";

async function runRole(browser, roleKey) {
  const user = USERS[roleKey];
  const role = roleKey;
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [];        // { screen, msg }
  const dialogs = [];     // 出た確認・お知らせの文言
  let screen = "login";
  page.on("pageerror", (e) => errs.push({ screen, msg: `pageerror: ${e.message}` }));
  page.on("console", (m) => { if (m.type() === "error") errs.push({ screen, msg: `console.error: ${m.text()}` }); });
  page.on("dialog", (d) => { dialogs.push({ screen, msg: d.message() }); d.accept().catch(() => {}); });
  const noErrors = (s) => check(role, SCREEN_WORDS[s], "ページのエラー（pageerror・console.error）が0件", () => {
    const mine = errs.filter((e) => e.screen === s);
    assert(mine.length === 0, `${mine.length}件: ${mine.map((e) => e.msg).join(" / ").slice(0, 160)}`);
  });

  try {
    await login(ctx, page, user);
    record(role, "ログイン", "Auth エミュレータのポップアップでログインできる", true);
  } catch (e) {
    record(role, "ログイン", "Auth エミュレータのポップアップでログインできる", false, e.message.split("\n")[0]);
    await ctx.close(); return;
  }

  // ===== 案件一覧 =====
  screen = "cases";
  await page.goto(`${BASE}/cases.html?emu=1`);
  if (role === "trainee") {
    await check(role, "案件一覧", "練習モードの帯が出る（練習生は常に練習）", async () => {
      await page.locator("#practiceBanner").waitFor({ state: "visible", timeout: WAIT });
    });
    await check(role, "案件一覧", "練習用の案件（あなたの担当 A・B）だけが出て、本番の案件は出ない", async () => {
      await waitText(page, "#casesBody", ["【練習】あなたの担当 A", "【練習】あなたの担当 B"]);
      const t = await textOf(page, "#casesBody");
      assert(!t.includes(OFFICES.A.officeName) && !t.includes(OFFICES.B.officeName), "本番の案件が見えている");
    });
  } else {
    await check(role, "案件一覧", "案件2件（テスト事業所A・B）が表示される", async () => {
      await waitText(page, "#casesBody", [OFFICES.A.officeName, OFFICES.B.officeName]);
      const n = await page.locator("#casesBody tr[data-href]").count();
      assert(n === 2, `行が ${n} 件`);
    });
    await check(role, "案件一覧", "練習モードの帯は出ない（本番のデータ）", async () => {
      assert(await page.locator("#practiceBanner").count() === 0, "帯が出ている");
    });
  }
  if (role === "viewer") {
    await check(role, "案件一覧", "閲覧のみの帯が出る", () => waitText(page, "body", [VIEWER_BAR]));
    await check(role, "案件一覧", "新規案件の「登録する」が押せない", async () => {
      await page.click("#newCaseBtn");
      await page.locator("#newCaseModal.open").waitFor({ timeout: WAIT });
      await waitDisabled(page.locator("#saveNewCaseBtn"));
      await page.click("#cancelModalBtn");
    });
  } else {
    await check(role, "案件一覧", "閲覧のみの帯は出ない", async () => {
      assert(!(await page.locator("body").innerText()).includes(VIEWER_BAR), "帯が出ている");
    });
    await check(role, "案件一覧", "新規案件の「登録する」が押せる", async () => {
      await page.click("#newCaseBtn");
      await page.locator("#newCaseModal.open").waitFor({ timeout: WAIT });
      assert(await page.locator("#saveNewCaseBtn").isEnabled(), "押せない");
      await page.click("#cancelModalBtn");
    });
  }
  await noErrors("cases");

  // ===== 案件詳細 =====
  screen = "detail";
  if (role === "trainee") {
    await check(role, "案件詳細", "本番の案件を開こうとすると「案件が見つかりません」で一覧に戻される", async () => {
      await page.goto(`${BASE}/case-detail.html?id=${CASES.A.id}&emu=1`);
      await page.waitForURL(/\/cases(\.html)?$/, { timeout: WAIT });
      assert(dialogs.some((d) => d.screen === "detail" && d.msg.includes("案件が見つかりません")), "お知らせが出ていない");
      assert(!(await page.title()).includes(OFFICES.A.officeName), "本番の事業所名が見えている");
    });
    await check(role, "案件詳細", "練習用の案件は一覧から開ける（タイトルに事業所名）", async () => {
      await waitText(page, "#casesBody", ["【練習】あなたの担当 A"]);
      await page.locator("#casesBody tr[data-href]", { hasText: "【練習】あなたの担当 A" }).click();
      await page.waitForURL(/case-detail\.html\?id=practice-mine-/, { timeout: WAIT });
      await waitText(page, "#caseTitle", ["【練習】あなたの担当 A"]);
      assert((await page.title()).includes("【練習】あなたの担当 A"), `タイトル: ${await page.title()}`);
    });
  } else {
    await check(role, "案件詳細", "一覧の行から開ける（タイトルに事業所名）", async () => {
      await page.goto(`${BASE}/cases.html?emu=1`);
      await waitText(page, "#casesBody", [OFFICES.A.officeName]);
      await page.locator("#casesBody tr[data-href]", { hasText: OFFICES.A.officeName }).click();
      await page.waitForURL(new RegExp(`case-detail\\.html\\?id=${CASES.A.id}`), { timeout: WAIT });
      await waitText(page, "#caseTitle", [OFFICES.A.officeName]);
      assert((await page.title()).includes(OFFICES.A.officeName), `タイトル: ${await page.title()}`);
    });
    const addRecord = page.getByRole("button", { name: "対応記録を追加" });
    if (role === "viewer") {
      await check(role, "案件詳細", "閲覧のみの帯が出る", () => waitText(page, "body", [VIEWER_BAR]));
      // 描画を待つ目印: 「対応記録を追加」は必ず描かれる。描かれる前に確かめると、ボタン0個で素通りしてしまう（偽の緑）
      await check(role, "案件詳細", "「対応記録を追加」が描かれる", () => addRecord.first().waitFor({ state: "visible", timeout: WAIT }));
      for (const name of ["対応記録を追加", "連絡先を直す", "重複として対象外にする"]) {
        await check(role, "案件詳細", `「${name}」が押せない`, async () => {
          const loc = page.getByRole("button", { name, exact: true });
          const n = await loc.count();
          let seen = 0;
          for (let i = 0; i < n; i++) {
            const b = loc.nth(i);
            if (await b.isVisible()) { seen++; await waitDisabled(b); }
          }
          // 「対応記録を追加」は必ずあるはず。ほかの2つは案件の状態で出ないことがある
          if (name === "対応記録を追加") assert(seen > 0, "ボタンが見つからない（確かめずに通るのを防ぐ）");
        });
      }
    } else {
      await check(role, "案件詳細", "「対応記録を追加」が押せる", async () => {
        await addRecord.first().waitFor({ state: "visible", timeout: WAIT });
        assert(await addRecord.first().isEnabled(), "押せない");
      });
    }
    await check(role, "案件詳細", role === "admin" ? "「この案件を完全に削除」が出る（管理者だけ）" : "「この案件を完全に削除」は出ない（管理者だけ）", async () => {
      const del = page.locator("#deleteBtn");
      if (role === "admin") await del.waitFor({ state: "visible", timeout: WAIT });
      else {
        await page.getByRole("button", { name: "担当営業を選ぶ" }).waitFor({ state: "visible", timeout: WAIT }); // 画面の描画が済んだ目印
        assert(!(await del.isVisible()), "出ている");
      }
    });
  }
  await noErrors("detail");

  // ===== 出荷・請求（supply.html） =====
  screen = "supply";
  await page.goto(`${BASE}/supply.html?emu=1`);
  if (role === "trainee") {
    await check(role, "出荷・請求", "練習モードの帯が出て、本番の出荷は出ない", async () => {
      await page.locator("#practiceBanner").waitFor({ state: "visible", timeout: WAIT });
      // 一覧の描画が済んだ目印（練習DBは出荷0件なので「出荷はありません」の表示が block になる。タブが隠れていても値は入る）
      await page.waitForFunction(() => document.getElementById("shipEmpty")?.style.display === "block", null, { timeout: WAIT });
      const t = await page.locator("#shipBody").innerText();
      assert(!t.includes(OFFICES.A.officeName), "本番の出荷が見えている");
    });
  } else {
    await check(role, "出荷・請求", "出荷1件（テスト事業所A・UI-TEST-SKU）が表示される", () =>
      waitText(page, "#shipBody", [OFFICES.A.officeName, "UI-TEST-SKU"]));
  }
  if (role === "viewer") {
    await check(role, "出荷・請求", "閲覧のみの帯が出る", () => waitText(page, "body", [VIEWER_BAR]));
    for (const sel of ["#newShipBtn", "#newOrderBtn"]) {
      await check(role, "出荷・請求", `${sel} が押せない`, () => waitDisabled(page.locator(sel)));
    }
    await check(role, "出荷・請求", "出荷の行の「キャンセルにする」が押せない", () =>
      waitDisabled(page.locator("#shipBody button", { hasText: "キャンセルにする" }).first()));
  } else {
    await check(role, "出荷・請求", "「新規出荷」が押せる", async () => {
      await page.locator("#newShipBtn").waitFor({ state: "attached", timeout: WAIT });
      assert(await page.locator("#newShipBtn").isEnabled(), "押せない");
    });
  }
  // パートナー管理タブ（2026-12-12 2-1a・決定15）: 登録・編集・停止/有効化・削除は管理者だけ。スタッフには「発注案内」「宛名」だけ
  if (role === "admin" || role === "staff") {
    await check(role, "出荷・請求", role === "admin"
      ? "パートナー管理タブに「編集」「停止」「削除」「認定事業者を追加」が出る（管理者）"
      : "パートナー管理タブに「編集」「停止」「削除」「認定事業者を追加」が出ない（「発注案内」「宛名」は出る）", async () => {
      await page.click('button.tab[data-tab="partners"]');
      await waitText(page, "#partnersBody", [PARTNER.partnerName]);
      const row = page.locator("#partnersBody tr", { hasText: PARTNER.partnerName });
      assert(await row.locator(".guide-partner").isVisible(), "「発注案内」が出ていない");
      assert(await row.locator("a", { hasText: "宛名" }).isVisible(), "「宛名」が出ていない");
      const shown = {
        編集: await row.locator(".edit-partner").isVisible(),
        停止: await row.locator(".toggle-partner").isVisible(),
        削除: await row.locator(".del-partner").isVisible(),
        認定事業者を追加: await page.locator("#newPartnerBtn").isVisible(),
      };
      const want = role === "admin";
      const wrong = Object.entries(shown).filter(([, v]) => v !== want).map(([k]) => k);
      assert(wrong.length === 0, `${want ? "出ていない" : "出ている"}: ${wrong.join("・")}`);
    });
  }
  await noErrors("supply");

  const stray = dialogs.filter((d) => !(role === "trainee" && d.screen === "detail" && d.msg.includes("案件が見つかりません")));
  await check(role, "全体", "思わぬ確認・お知らせ（alert/confirm）が出ていない", () =>
    assert(stray.length === 0, stray.map((d) => `${d.screen}: ${d.msg}`).join(" / ").slice(0, 160)));
  await ctx.close();
}

const t0 = Date.now();
let server, browser;
try {
  const r = await seed();
  console.log(`ダミーデータ: ${r.docs} 件（project=${PROJECT}）`);
  // ルールが効いているか（全部許可のままだと閲覧のみ・練習生の確認が甘くなる）。ログインなしの読み取りは拒否されるはず
  await check("-", "準備", "エミュレータにルールが読み込まれている（ログインなしの読み取りが拒否される）", async () => {
    const r2 = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents/cases/${CASES.A.id}`);
    assert(r2.status === 403, `status ${r2.status}`);
  });
  server = await startServer(ADMIN, PORT);
  console.log(`admin/ を ${BASE}/ で配信`);
  const exe = process.env.CHROME_EXE;
  browser = await chromium.launch(exe ? { executablePath: exe } : {});
  const roles = (process.env.UI_ROLES || "admin,staff,trainee,viewer").split(",").map((r) => r.trim()).filter(Boolean);
  if (!roles.length || roles.some((r) => !USERS[r])) throw new Error(`UI_ROLES が正しくない: ${process.env.UI_ROLES}`);
  for (const role of roles) {
    console.log(`== ${role}（${USERS[role].email}）`);
    await runRole(browser, role);
  }
} catch (e) {
  record("-", "準備", "テストの準備", false, e.message);
} finally {
  await browser?.close().catch(() => {});
  server?.close();
}
clearTimeout(watchdog);
const ng = results.filter((r) => !r.ok);
console.log(`\n合計: ${results.length - ng.length}/${results.length} 合格（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
if (ng.length) { console.log("不合格:"); ng.forEach((r) => console.log(`  [${r.role}] ${r.screen}: ${r.name} — ${r.detail}`)); }
process.exit(ng.length ? 1 : 0);
