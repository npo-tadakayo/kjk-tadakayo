// CRM の画面テスト（案件一覧・案件詳細・カンバン・出荷・請求 × admin・staff・trainee・viewer）2026-12-12
//
// 実際のブラウザ（Playwright の Chromium）で画面を開き、決め事どおりに見える・押せるかを確かめる。
// つなぐのはローカルのエミュレータだけ（admin/js/emu.js: localhost・http・?emu=1 のときだけ demo-kjk に差し替える）。
// 単体では動かさず scripts/ui/run.sh から呼ぶ（エミュレータの起動・後片付けは run.sh が持つ）。
//
// 流れ: ダミーデータを入れる（seed.mjs）→ admin/ を http://localhost:<UI_PORT>/ で配る（serve.mjs）
//       → ロールごとに新しいブラウザの文脈で、Auth エミュレータのポップアップからログイン → 4画面を確かめる
//       → 閲覧のみ・スタッフは、ほかの画面（ホーム・予定・育成コース・動画・マニュアル）の「読むための操作」も確かめる
// 終了コード: 全部合格 0 ／ 1件でも不合格 1
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./serve.mjs";
import { createRequire } from "node:module";
import { seed, seedSimulator, seedPartnerPricing, SHIPMENT, BRIEF_PARTNER_PRICING, BRIEF_PARTNER_CONTACT, SIM_PRODUCTS, SIM_SAVED, PREPAY, putPrepayCases, deletePrepayCases, SUBF, putSubsidyFollowShip, readSubsidyFollowShip, deleteSubsidyFollowShip, USERS, STOPPED_USERS, CASES, OFFICES, PARTNER, PARTNER_ORDER, PROJECT, NOSVC_CASE, putNoServiceCase, readCaseServiceType, deleteNoServiceCase, putNoAreaCase, deleteNoAreaCase, SENDQ, putSendQuoteCase, readSendQuote, deleteSendQuoteCase, GRPJ, putGroupJoinCases, readGroupJoinBase, deleteGroupJoinCases, GRPC, putGroupCreateCases, readGroupCreateState, deleteGroupCreateCases, GRPS, putGroupSendCases, readGroupSendState, deleteGroupSendCases, REPLYW, putReplyWaitActivities, PREFO, putPrefOffices, deletePrefOffices, readActivities, putMissingCaseReply, MISSING_CASE_ACT, putGroupReplyMarks, deleteReplyWaitData, readReplyWaitDays, TRIAGE, putTriageData, deleteTriageData, readTriageSettings, readRewardRates, deleteRewardRates } from "./seed.mjs";
import { yen } from "../../admin/js/money-format.js";
import { caseFigures, buildGroups } from "../../admin/js/simulator-model.js";
const EP = createRequire(import.meta.url)("../../functions/estimate-pricing.js"); // 料金の正本（売上シミュレーターの期待値）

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

const SCREEN_WORDS = { "offices-pref": "事業所", cases: "案件一覧", detail: "案件詳細", kanban: "カンバン", supply: "出荷・請求", others: "ほかの画面" };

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

// ===== 閲覧のみ（viewer）の止め方を確かめる部品（2026-12-12 2-1c・ズレ一覧 R5） =====
// 「止まっている」＝ボタン・選択欄・チェックボックス・ファイルは disabled、文字の欄は readOnly（値を選んでコピーできるように）。
// どれも「対象の要素が1つ以上あること」を先に確かめる（見つからないまま合格にしない＝偽の緑を防ぐ）。
const isLockedFn = (el) => !!(el.disabled || el.readOnly);
async function waitAttached(page, sel) {
  try { await page.locator(sel).first().waitFor({ state: "attached", timeout: WAIT }); }
  catch (_) { throw new Error(`対象が見つからない（確かめずに通るのを防ぐ）: ${sel}`); }
}
/** sel に当たる要素が1つ以上あり、すべて止まっている（止まるまで待つ） */
async function waitLockedAll(page, sel) {
  await waitAttached(page, sel);
  try {
    await page.waitForFunction((s) => [...document.querySelectorAll(s)].every((el) => el.disabled || el.readOnly), sel, { timeout: WAIT });
  } catch (_) {
    const open = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => !el.disabled && !el.readOnly)
      .map((el) => el.id || el.className || el.tagName), sel);
    throw new Error(`止まっていない: ${open.join(",").slice(0, 120)}`);
  }
}
/** sel に当たる要素が1つ以上あり、どれも止まっていない */
async function expectUsableAll(page, sel) {
  await waitAttached(page, sel);
  const bad = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => el.disabled || el.readOnly)
    .map((el) => el.id || el.className || el.tagName), sel);
  assert(bad.length === 0, `止まっている: ${bad.join(",").slice(0, 120)}`);
}
/**
 * 画面全体の見回り（閲覧のみ）: 読むための欄（data-viewer-ok の中・検索欄）以外の入力欄・選択欄は、ぜんぶ止まっている。
 * ドラッグできる要素（draggable=true）も残っていない。欄が1つも無い画面では使わない（0件で合格にしない）。
 */
async function sweepViewer(page) {
  const r = await page.evaluate(() => {
    const SKIP = new Set(["hidden", "submit", "button", "reset", "image", "search"]);
    const okArea = (el) => { const m = el.closest("[data-viewer-ok],[data-viewer-lock]"); return !!m && !m.hasAttribute("data-viewer-lock"); };
    const fields = [...document.querySelectorAll("input, select, textarea")]
      .filter((el) => !(el.tagName === "INPUT" && SKIP.has((el.getAttribute("type") || "").toLowerCase())) && !okArea(el));
    const open = fields.filter((el) => !el.disabled && !el.readOnly).map((el) => el.id || el.className || el.name || el.tagName);
    const drag = [...document.querySelectorAll('[draggable="true"]')].filter((el) => !okArea(el)).map((el) => el.className || el.tagName);
    return { total: fields.length, open, drag };
  });
  assert(r.total > 0, "入力欄・選択欄が1つも無い（確かめずに通るのを防ぐ）");
  assert(r.open.length === 0, `止まっていない欄 ${r.open.length}/${r.total}: ${r.open.join(",").slice(0, 140)}`);
  assert(r.drag.length === 0, `ドラッグできる要素: ${r.drag.join(",").slice(0, 100)}`);
}
/** スタッフ・管理者: 閲覧のみの止め（data-viewer-locked の印）が1つも付いていない */
async function sweepNotLocked(page) {
  const n = await page.locator("[data-viewer-locked]").count();
  assert(n === 0, `閲覧のみの止めが ${n} 個付いている`);
}
/** 合成の dragstart を送り、止められたか（defaultPrevented）と、カンバンの「ドラッグ中」の印が付いたかを返す */
const fireDragStart = (loc) => loc.evaluate((el) => {
  const ev = new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
  const notCanceled = el.dispatchEvent(ev);
  const dragging = el.classList.contains("dragging");
  el.dispatchEvent(new DragEvent("dragend", { bubbles: true })); // 後片付け（カンバンの印を外す）
  return { prevented: !notCanceled, dragging };
});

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
  page.on("dialog", (d) => { dialogs.push({ screen, msg: d.message(), type: d.type() }); d.accept().catch(() => {}); });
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
    // 担当営業を一覧から打って絞り込んで選ぶ（2026-12-20）。閲覧のみは名前だけ・ほかはボタン。開いても案件の画面へ移らない
    if (role === "viewer") {
      await check(role, "案件一覧", "担当営業の列に選ぶボタンが出ない（名前だけ）", async () => {
        assert(await page.locator("#casesBody [data-assignee-picker]").count() === 0, "ボタンが出ている");
      });
    } else {
      await check(role, "案件一覧", "担当営業のボタンで窓が開き、ローマ字で絞れる。案件の画面へは移らない", async () => {
        const before = page.url();
        await page.locator("#casesBody [data-assignee-picker]").first().click();
        await page.waitForSelector(".assignee-picker-input", { timeout: WAIT });
        assert(page.url() === before, `移った: ${page.url()}`);
        await page.locator(".assignee-picker-input").fill("uitest-staff");
        await page.waitForFunction((n) => {
          const t = [...document.querySelectorAll(".assignee-picker-opt")].map((x) => x.textContent);
          return t.length === 1 && t[0].includes(n);
        }, USERS.staff.name, { timeout: WAIT });
        await page.locator(".assignee-picker-input").fill("該当しない名前xyz");
        await waitText(page, ".assignee-picker-pop", ["該当する人がいません"]);
        await page.keyboard.press("Escape");
        assert(await page.locator(".assignee-picker-pop").count() === 0, "窓が閉じない");
        assert(page.url() === before, `移った: ${page.url()}`);
      });
    }
  }
  // 新規案件の入力欄（モーダル）。閲覧のみなら全部止まる・スタッフ・管理者は使える（2026-12-12 2-1c）
  const NEW_CASE_TEXT = "#corpName, #officeName, #contactName, #contactPhone, #contactEmail, #newCaseMemo, #newCity";
  if (role === "viewer") {
    await check(role, "案件一覧", "閲覧のみの帯が出る", () => waitText(page, "body", [VIEWER_BAR]));
    await check(role, "案件一覧", "「新規案件」が押せない", () => waitDisabled(page.locator("#newCaseBtn")));
    // 「新規案件」が押せないので、窓は画面のコードで開いて中を確かめる（念のため・別の道から開いても書けないこと）
    await check(role, "案件一覧", "新規案件の窓の「登録する」と入力欄・選択欄が止まっている", async () => {
      await page.evaluate(() => document.getElementById("newCaseModal").classList.add("open"));
      try {
        await waitDisabled(page.locator("#saveNewCaseBtn"));
        await waitLockedAll(page, NEW_CASE_TEXT);
        await waitLockedAll(page, "#newServiceType, #newPrefecture");
      } finally {
        // 不合格でも窓を閉じる（開いたままだと後の確かめが窓に隠れて、別の理由で落ちる）
        await page.evaluate(() => document.getElementById("newCaseModal").classList.remove("open"));
      }
    });
  } else if (role !== "trainee") {
    await check(role, "案件一覧", "閲覧のみの帯は出ない", async () => {
      assert(!(await page.locator("body").innerText()).includes(VIEWER_BAR), "帯が出ている");
    });
    await check(role, "案件一覧", "新規案件の「登録する」が押せる・入力欄・選択欄が使える", async () => {
      await page.click("#newCaseBtn");
      await page.locator("#newCaseModal.open").waitFor({ timeout: WAIT });
      assert(await page.locator("#saveNewCaseBtn").isEnabled(), "押せない");
      await expectUsableAll(page, NEW_CASE_TEXT);
      await expectUsableAll(page, "#newServiceType, #newPrefecture");
      await page.click("#cancelModalBtn");
    });
    // 都道府県と事業種別は必須（2026-12-13 P1）。空のまま登録を押すと、欄の下に理由が出て止まる（登録されない・案件詳細へ進まない）
    await check(role, "案件一覧", "新規案件: 都道府県・事業種別が空なら登録できない（欄の下に理由・窓は開いたまま）", async () => {
      const before = await page.locator("#casesBody tr[data-href]").count();
      await page.click("#newCaseBtn");
      await page.locator("#newCaseModal.open").waitFor({ timeout: WAIT });
      try {
        const prefOpts = await page.locator("#newPrefecture option").count();
        assert(prefOpts === 48, `都道府県の選択肢が48（選んでください＋47）でない: ${prefOpts}`);
        assert((await page.locator("#newPrefecture option").nth(1).textContent()) === "北海道" && (await page.locator("#newPrefecture option").nth(47).textContent()) === "沖縄県", "北から順になっていない");
        await page.fill("#officeName", "必須確認用の事業所");
        await page.click("#saveNewCaseBtn");
        await waitText(page, "#newPrefectureErr", ["都道府県を選んでください"]);
        await waitText(page, "#newServiceTypeErr", ["事業種別を選んでください"]);
        assert((await textOf(page, "#officeNameErr")).trim() === "", "事業所名の欄に理由が出ている");
        // 都道府県だけ選んでも、事業種別が空なら止まる
        await page.selectOption("#newPrefecture", "東京都");
        await page.click("#saveNewCaseBtn");
        assert((await textOf(page, "#newPrefectureErr")).trim() === "", "都道府県を選んだのに理由が残っている");
        await waitText(page, "#newServiceTypeErr", ["事業種別を選んでください"]);
        assert(await page.locator("#newCaseModal.open").count() === 1, "窓が閉じた");
        assert(new URL(page.url()).pathname.endsWith("/cases.html") || !page.url().includes("case-detail"), "案件詳細へ進んだ（登録された）");
        await page.click("#cancelModalBtn");
        assert((await page.locator("#officeName").inputValue()) === "" && (await page.locator("#newPrefecture").inputValue()) === "", "閉じても入力が残っている");
        assert((await textOf(page, "#newServiceTypeErr")).trim() === "", "閉じても理由が残っている");
        assert(await page.locator("#casesBody tr[data-href]").count() === before, "一覧の件数が変わった");
      } finally {
        await page.evaluate(() => document.getElementById("newCaseModal").classList.remove("open"));
      }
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
  // 読むための操作（検索・絞り込み・並べ替え）は、閲覧のみでもスタッフ・管理者でも同じように使える
  if (role !== "trainee") {
    const rows = () => page.locator("#casesBody tr[data-href]").count();
    const waitRows = (n) => page.waitForFunction((k) => document.querySelectorAll("#casesBody tr[data-href]").length === k, n, { timeout: WAIT });
    await check(role, "案件一覧", "検索欄に文字を入れると一覧が絞られる", async () => {
      await page.fill("#searchInput", OFFICES.A.officeName);
      await waitRows(1).catch(async () => { throw new Error(`絞られない（${await rows()}件）`); });
      assert((await textOf(page, "#casesBody")).includes(OFFICES.A.officeName), "残った行が違う");
      await page.fill("#searchInput", "");
      await waitRows(2);
    });
    // 2026-12-13 2-5b（S5・S6）: 文字のゆれを吸収し、案件番号・複数語でも探せる
    await check(role, "案件一覧", "検索はひらがな・全角英字・案件番号・複数語でも当たる（2-5b）", async () => {
      await page.fill("#searchInput", "てすと事業所Ａ");
      await waitRows(1).catch(async () => { throw new Error(`ひらがな・全角で絞られない（${await rows()}件）`); });
      assert((await textOf(page, "#casesBody")).includes(OFFICES.A.officeName), "ひらがな・全角: 残った行が違う");
      await page.fill("#searchInput", `#${CASES.A.caseNumber}`);
      await waitRows(1).catch(async () => { throw new Error(`案件番号で絞られない（${await rows()}件）`); });
      assert((await textOf(page, "#casesBody")).includes(OFFICES.A.officeName), "案件番号: 残った行が違う");
      await page.fill("#searchInput", "テスト　ｂ");
      await waitRows(1).catch(async () => { throw new Error(`複数語で絞られない（${await rows()}件）`); });
      assert((await textOf(page, "#casesBody")).includes(OFFICES.B.officeName), "複数語: 残った行が違う");
      await page.fill("#searchInput", "");
      await waitRows(2);
    });
    if (role === "admin") {
      // 2026-12-13 2-5b（S7）: 打って絞れる入力欄の部品そのものを、実際のブラウザで動かす
      await check(role, "案件一覧", "絞り込みの入力欄: 10件以上で出て・打つと選択肢が減り・選択とほかのコードの作り直しが壊れない（2-5b）", async () => {
        const r = await page.evaluate(async () => {
          const { attachSelectFilter } = await import("/js/select-filter.js");
          const wrap = document.createElement("div"); document.body.appendChild(wrap);
          const sel = document.createElement("select"); wrap.appendChild(sel);
          const fill = (n) => { sel.innerHTML = `<option value="">すべて</option>` + Array.from({ length: n }, (_, i) => `<option value="v${i}">${i % 2 ? "ケアプラン" : "デイサービス"}${i}</option>`).join("") + `<option value="__none__">未割当</option>`; };
          const tick = () => new Promise((res) => setTimeout(res, 0));
          fill(5);
          const input = attachSelectFilter(sel);
          await tick();
          const hiddenSmall = input.hidden;
          fill(12); await tick();
          const shownBig = !input.hidden;
          sel.value = "v2";
          input.value = "けあぷらん"; input.dispatchEvent(new Event("input"));
          const vals = [...sel.options].map((o) => o.value);
          const keptSelected = sel.value === "v2";
          input.value = ""; input.dispatchEvent(new Event("input"));
          const restored = [...sel.options].length;
          input.value = "けあぷらん"; input.dispatchEvent(new Event("input"));
          fill(12); await tick(); // ほかのコードが作り直したら、前の文字は消して全部を出す（窓の開き直し・レビュー中1）
          const afterRebuild = { n: [...sel.options].length, text: input.value };
          // 見出し（optgroup）は残す（レビュー中2）
          sel.innerHTML = `<option value="">すべて</option><optgroup label="自分"><option value="me">次田</option></optgroup><optgroup label="ほかの担当者">`
            + Array.from({ length: 10 }, (_, i) => `<option value="p${i}">${i % 2 ? "ケアプラン" : "デイ"}${i}</option>`).join("") + `</optgroup>`;
          await tick();
          input.value = "けあ"; input.dispatchEvent(new Event("input"));
          const groups = [...sel.querySelectorAll("optgroup")].map((g) => `${g.label}:${g.querySelectorAll("option").length}`);
          // 選択欄が使えないときは入力欄も使えない（レビュー中3）
          sel.disabled = true; await tick();
          const lockedWithSelect = input.disabled;
          wrap.remove();
          return { hiddenSmall, shownBig, vals, keptSelected, restored, afterRebuild, groups, lockedWithSelect };
        });
        assert(r.hiddenSmall, "5件でも入力欄が出ている");
        assert(r.shownBig, "12件で入力欄が出ない");
        assert(r.vals.join(",") === ",v1,v2,v3,v5,v7,v9,v11,__none__", `絞った結果: ${r.vals.join(",")}`);
        assert(r.keptSelected, "選んでいた値が外れた");
        assert(r.restored === 14, `空にしても全部に戻らない（${r.restored}件）`);
        assert(r.afterRebuild.n === 14 && r.afterRebuild.text === "", `作り直し後に前の文字が残る（${r.afterRebuild.n}件・「${r.afterRebuild.text}」）`);
        assert(r.groups.join(",") === "ほかの担当者:5", `見出し: ${r.groups.join(",")}`);
        assert(r.lockedWithSelect, "選択欄が使えないのに入力欄が使える");
      });
    }
    await check(role, "案件一覧", "絞り込み（ステータス）・並べ替え・「対象外も表示」が使える", async () => {
      await page.selectOption("#statusFilter", String(CASES.B.status));
      await waitRows(1).catch(async () => { throw new Error(`絞られない（${await rows()}件）`); });
      assert((await textOf(page, "#casesBody")).includes(OFFICES.B.officeName), "残った行が違う");
      await page.selectOption("#statusFilter", "");
      await waitRows(2);
      await expectUsableAll(page, "#sortSelect, #sourceFilter, #assigneeFilter, #prefFilter, #showArchived");
      await page.check("#showArchived"); await page.uncheck("#showArchived");
    });
  }
  if (role !== "trainee") {
    // 2026-12-22: 所在地の1列・「住所が未登録」は都道府県だけ・0件でも表を残して絞り込みを外せる
    await check(role, "案件一覧", "所在地の見出し・0件でも見出しが残り「絞り込みを全部外す」で戻る", async () => {
      const heads = (await page.locator("#casesTable thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
      assert(heads[2] === "所在地" && !heads.includes("地域") && !heads.includes("市町村"), `見出し: ${heads.join("/")}`);
      await page.fill("#searchInput", "どの案件にも当たらない言葉");
      await page.locator("#casesBody [data-clear-filters]").waitFor({ timeout: WAIT });
      assert(await page.locator("#casesTable thead").isVisible(), "見出しが消えた");
      assert(!(await page.locator("#emptyEl").isVisible()), "空の画面が出ている");
      await page.click("#casesBody [data-clear-filters]");
      await page.waitForFunction(() => document.querySelectorAll("#casesBody tr[data-href]").length === 2, null, { timeout: WAIT });
      assert((await page.inputValue("#searchInput")) === "", "検索欄が残っている");
    });
    await check(role, "案件一覧", "「住所が未登録」は都道府県だけ。選ぶと市町村は選べない", async () => {
      await putNoAreaCase();
      try {
        await page.locator('#prefFilter option[value="__none__"]').waitFor({ state: "attached", timeout: WAIT });
        assert(await page.locator('#regionFilter option[value="__none__"], #cityFilter option[value="__none__"]').count() === 0, "地域・市町村にも未登録がある");
        await page.selectOption("#prefFilter", "__none__");
        assert(await page.locator("#cityFilter").isDisabled(), "市町村が選べる");
        await page.waitForFunction(() => document.querySelectorAll("#casesBody tr[data-href]").length === 1, null, { timeout: WAIT });
        await page.selectOption("#prefFilter", "");
      } finally {
        await deleteNoAreaCase();
        await page.waitForFunction(() => document.querySelectorAll("#casesBody tr[data-href]").length === 2, null, { timeout: WAIT });
      }
    });
  }
  if (role === "viewer") {
    await check(role, "案件一覧", "見回り: 読むための欄（絞り込みの帯）以外の欄はぜんぶ止まっている", () => sweepViewer(page));
  } else if (role !== "trainee") {
    await check(role, "案件一覧", "見回り: 閲覧のみの止めは1つも付いていない", () => sweepNotLocked(page));
  }
  // メニューの業務の区分（?work=・2026-12-13 U1）。種の案件は A=状態3（見積・発注）・B=状態7（訪問・伴走支援）。ともに担当あり
  if (role !== "trainee") {
    const rowsNow = () => page.locator("#casesBody tr[data-href]").count();
    await check(role, "案件一覧", "メニュー「伴走支援の案件」(?work=visit)で、状態5〜8の案件だけ・帯と強調が出る・解除で戻る", async () => {
      await page.goto(`${BASE}/cases.html?emu=1&work=visit`);
      await waitText(page, "#casesBody", [OFFICES.B.officeName]);
      assert(!(await textOf(page, "#casesBody")).includes(OFFICES.A.officeName), "区分に入らない案件が出ている");
      assert(await rowsNow() === 1, `行が ${await rowsNow()} 件`);
      await waitText(page, "#workBanner", ["絞り込み中: 訪問・伴走支援（状態5〜8）"]);
      const active = await page.locator("#nav .nav-item.active").allInnerTexts();
      assert(active.length === 1 && active[0].trim() === "伴走支援の案件", `強調: ${active.join("|")}`);
      await page.click("#workClear");
      await waitText(page, "#casesBody", [OFFICES.A.officeName, OFFICES.B.officeName]);
      assert(!(await page.locator("#workBanner").isVisible()), "帯が残っている");
      assert(!page.url().includes("work="), "URL に work= が残っている");
      const after = await page.locator("#nav .nav-item.active").allInnerTexts();
      assert(after.length === 1 && after[0].trim() === "案件一覧（すべて）", `解除後の強調: ${after.join("|")}`);
    });
    await check(role, "案件一覧", "?work=intake: 担当ありの状態3・7は入らず0件・メニュー「新しい問い合わせ・担当待ち」が強調される", async () => {
      await page.goto(`${BASE}/cases.html?emu=1&work=intake`);
      await waitText(page, "#workBanner", ["絞り込み中: 受付・担当（状態1・2 と担当未決）"]);
      await page.locator("#casesBody [data-clear-filters]").waitFor({ timeout: WAIT });
      const active = await page.locator("#nav .nav-item.active").allInnerTexts();
      assert(active.length === 1 && active[0].trim() === "新しい問い合わせ・担当待ち", `強調: ${active.join("|")}`);
    });
    await check(role, "案件一覧", "メニューの見出しが業務の順の8つ（管理者以外は経理報告なし）", async () => {
      await page.goto(`${BASE}/cases.html?emu=1`);
      await page.locator("#nav .nav-section").first().waitFor({ timeout: WAIT });
      const secs = (await page.locator("#nav .nav-section").allInnerTexts()).map((x) => x.trim());
      assert(secs.join("/") === "今日やること/受付・担当/見積・発注/訪問・伴走支援/出荷・請求・入金/申請・完了/調べる/管理", secs.join("/"));
    });
    await page.goto(`${BASE}/cases.html?emu=1`);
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
      await page.locator("#casesBody tr[data-href]", { hasText: "【練習】あなたの担当 A" }).locator("td", { hasText: "【練習】あなたの担当 A" }).first().click();
      await page.waitForURL(/case-detail\.html\?id=practice-mine-/, { timeout: WAIT });
      await waitText(page, "#caseTitle", ["【練習】あなたの担当 A"]);
      assert((await page.title()).includes("【練習】あなたの担当 A"), `タイトル: ${await page.title()}`);
    });
    // 練習モードでは、練習用の名簿（自分と架空の人）から担当営業を選べる＝練習生が自分を担当にして練習できる（2026-12-13 2-4a）
    await check(role, "案件詳細", "練習モード: 担当営業の候補の先頭が自分（練習生でも自分を選べる）", async () => {
      await page.locator("#assigneeSelect").click();
      await page.waitForFunction(() => document.querySelectorAll(".assignee-picker-opt").length > 2, null, { timeout: WAIT });
      const v = await page.locator(".assignee-picker-opt").nth(1).textContent();
      await page.keyboard.press("Escape");
      assert(v.includes(user.name), `2行目（未割当の次）: ${v}`);
    });
    // 練習用の名簿にはロールもトレーナー名簿も無い。練習モードの印が無いと、トレーナーの候補が空になる（2-4a レビュー低4）
    await check(role, "案件詳細", "練習モード: トレーナーの候補は練習用の名簿の全員（自分が先頭）", async () => {
      await page.locator('.tabs [role="tab"][data-tab="onsite"]').click({ timeout: WAIT });
      await page.locator("#tab-onsite.active").waitFor({ timeout: WAIT });
      await page.waitForFunction(() => (document.getElementById("sc-perf-trainer")?.options.length || 0) >= 4, null, { timeout: WAIT })
        .catch(() => { throw new Error("トレーナーの候補が練習用の名簿で作られない"); });
      const vals = await page.locator("#sc-perf-trainer option").evaluateAll((os) => os.map((o) => o.value));
      assert(vals[1] === user.email, `トレーナーの候補の先頭: ${vals[1]}`);
      assert(vals.includes("practice-taro@example.jp") && vals.includes("practice-hanako@example.jp"), `候補: ${vals.join("・")}`);
    });
  } else {
    await check(role, "案件詳細", "一覧の行から開ける（タイトルに事業所名）", async () => {
      await page.goto(`${BASE}/cases.html?emu=1`);
      await waitText(page, "#casesBody", [OFFICES.A.officeName]);
      // 行のまん中は担当営業の窓のボタンに当たることがある（列の並び 2026-12-21）＝事業所名のセルを押す
      await page.locator("#casesBody tr[data-href]", { hasText: OFFICES.A.officeName }).locator("td", { hasText: OFFICES.A.officeName }).first().click();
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
      // 「連絡先を直す」は閲覧のみでは画面が隠す（見えない＝上の確かめは素通り）。隠れていても止めの印が付いていることを確かめる
      await check(role, "案件詳細", "「連絡先を直す」は隠れたうえで止めの印も付いている", async () => {
        await waitAttached(page, "#editContactBtn");
        await page.waitForFunction(() => document.getElementById("editContactBtn").getAttribute("data-viewer-locked") === "button",
          null, { timeout: WAIT });
      });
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
        await page.getByRole("button", { name: "状態を選ぶ" }).waitFor({ state: "visible", timeout: WAIT }); // 画面の描画が済んだ目印
        assert(!(await del.isVisible()), "出ている");
      }
    });

    // ===== ステータスの選択肢は constants.js から作る（2026-12-13 2-6a・ズレ一覧 M9） =====
    await check(role, "案件詳細", "ステータスの選択肢が正本（段の見出し・13のステータス・失注は「その他」）のとおりで、案件のステータスが選ばれている", async () => {
      const { STATUS_LABELS, PHASES, LOST } = await import("../../admin/js/constants.js");
      const mark = ["", "①", "②", "③", "④", "⑤"];
      const want = [...PHASES.map((p) => ({ label: `${mark[p.id]} ${p.label}`, opts: p.statuses.map((s) => `${s}:${STATUS_LABELS[s]}`) })),
        { label: "その他", opts: [`${LOST}:${STATUS_LABELS[LOST]}`] }];
      const sel = page.locator("#statusSelect");
      await page.waitForFunction(() => document.querySelectorAll("#statusSelect option").length > 0, null, { timeout: WAIT });
      const got = await sel.evaluate((el) => [...el.querySelectorAll("optgroup")].map((g) => ({ label: g.label,
        opts: [...g.querySelectorAll("option")].map((o) => `${o.value}:${o.dataset.origLabel || o.textContent}`) })));
      assert(JSON.stringify(got) === JSON.stringify(want), `選択肢が正本と違う: ${JSON.stringify(got)}`);
      // 選択欄は最初の選択肢（"1"）を必ず持つので、案件 A のステータス（3）になるまで待つ
      await page.waitForFunction((want) => document.getElementById("statusSelect")?.value === want, String(CASES.A.status), { timeout: WAIT });
    });

    // ===== 段階バー・確かめること・次にやること（2026-12-13 U4b）。案件 A は状態3（受注確定）・担当あり＝発注の区切りが全部済 =====
    await check(role, "案件詳細", "段階バー: 5つの大きな見出しが帯の上に出て、いまの段階が1つだけ強調される", async () => {
      await page.locator("#caseProgress .cp-phases .cp-phase").first().waitFor({ state: "visible", timeout: WAIT });
      const names = (await page.locator("#caseProgress .cp-phase .cp-phase-name").allInnerTexts()).map((x) => x.trim());
      assert(names.join("/") === "受付・受注/準備/伴走支援/申請・採択/完了・フォロー", names.join("/"));
      assert((await page.locator("#caseProgress .cp-phase-current").count()) === 1, "いまの見出しが1つでない");
      assert((await page.locator("#caseProgress .cp-phase-current .cp-phase-name").innerText()).trim() === "受付・受注", "状態3は受付・受注");
    });
    await check(role, "案件詳細", "確かめること: いまの区切り（発注）の項目が済（✓）で並ぶ", async () => {
      await page.locator("#caseProgress .cp-checks").waitFor({ state: "visible", timeout: WAIT });
      const t = (await page.locator("#caseProgress .cp-checks").innerText());
      assert(t.includes("発注") && t.includes("受注確定にした") && t.includes("担当営業が決まっている"), t);
      assert((await page.locator("#caseProgress .cp-check-done").count()) >= 2, "済の項目が2つ未満");
      assert((await page.locator("#caseProgress .cp-checks .visually-hidden").first().innerText()).includes("済"), "読み上げ用の「済」が無い");
    });
    await check(role, "案件詳細", "「?」: 確かめることの横とタブの横にマニュアルへのリンクが出る。入力欄の下に説明の行が出て aria-describedby でつながる", async () => {
      const q1 = page.locator("#caseProgress .cp-checks a.help-q");
      await q1.waitFor({ state: "visible", timeout: WAIT });
      assert(/\/manual\.html#s-[a-z0-9-]+$/.test(await q1.getAttribute("href")), "確かめることの「?」の行き先");
      assert((await q1.getAttribute("target")) === "_blank" && (await q1.getAttribute("aria-label")).startsWith("マニュアル: "), "「?」の属性");
      const q2 = page.locator("#tabHelp a.help-q");
      await q2.waitFor({ state: "visible", timeout: WAIT });
      assert((await q2.getAttribute("href")) === "/manual.html#s-case", "対応記録タブの「?」は s-case");
      const box = await q2.boundingBox();
      assert(box && box.width >= 24 && box.height >= 24, "「?」が24px未満");
      await page.locator('.tab[data-tab="shipping"]').click();
      assert((await page.locator("#tabHelp a.help-q").getAttribute("href")) === "/manual.html#s-shipnotice", "タブを替えても「?」が替わらない");
      await page.locator('.tab[data-tab="timeline"]').click();
      const hint = page.locator("#visitDateHint");
      await hint.waitFor({ state: "visible", timeout: WAIT });
      assert((await hint.innerText()).trim().length > 10, "説明の行が空");
      assert((await page.locator("#visitDateInput").getAttribute("aria-describedby")) === "visitDateHint", "aria-describedby でつながっていない");
    });
    await check(role, "案件詳細", "次にやること: 文とボタンが出る（全部済なら状態を進める案内）。ラベルは「次にやること」", async () => {
      await waitText(page, "#nextStep", ["次にやること", "状態を『担当営業決定』に進めます"]);
      assert(!(await page.locator("#nextStep").innerText()).includes("次の一手"), "旧ラベルが残っている");
      await page.locator("#nextStepBtn").waitFor({ state: "visible", timeout: WAIT });
    });
    if (role !== "viewer") {
      await check(role, "案件詳細", "次にやることのボタン: 押すと状態の選択欄へ移る（状態は変わらない）", async () => {
        await page.locator("#nextStepBtn").click({ timeout: WAIT });
        await page.waitForFunction(() => document.activeElement && document.activeElement.id === "statusSelect", null, { timeout: WAIT });
        assert((await page.locator("#statusSelect").inputValue()) === String(CASES.A.status), "状態が変わった");
      });
    } else {
      await check(role, "案件詳細", "次にやることのボタン: 行き先が入力欄（状態の選択欄）なので閲覧のみは押せない", () => waitDisabled(page.locator("#nextStepBtn")));
    }

    // ===== 編集の欄・書き込みのボタン（2026-12-12 2-1c・ズレ一覧 R5） =====
    // 案件 A は訪問予定日がある＝画面のコードが訪問の時刻・形式の欄を「使える」に戻す（閲覧のみは止め直されること）
    const DETAIL_SELECTS = "#statusSelect, #assigneeSelect, #visitFormatSelect, #referralSelect, #serviceTypeSelect, #activityType, #subsidyStatus";
    const DETAIL_TEXTS = "#visitDateInput, #visitTimeFromInput, #visitTimeToInput, #activitySubject, #activityBody, #grantAmount, #rejectionReason, #mailTo, #mailBody, #aiQuestion";
    const DETAIL_CHECKS = "#chk-bankbook, #chk-portal";
    // 案件 A（状態3・担当あり）の「次にやること」のボタンは「状態を選ぶ」（行き先が入力欄＝閲覧のみは止まる）。U4b 前は「担当営業を選ぶ」だった
    const pickAssignee = page.getByRole("button", { name: "状態を選ぶ", exact: true });
    const tabBtn = (name) => page.locator('.tabs [role="tab"]', { hasText: name });
    if (role === "viewer") {
      await check(role, "案件詳細", "次にやることのボタン（「状態を選ぶ」）が押せない", () => waitDisabled(pickAssignee));
      await check(role, "案件詳細", "「見積もりを作る」が押せない", () => waitDisabled(page.locator("#createQuoteBtn")));
      await check(role, "案件詳細", "AI のボタン（下書き・要約・報告文・質問）と写真の撮影・選択が押せない", async () => {
        await waitLockedAll(page, ".ai-btn");
        await waitLockedAll(page, "#cameraBtn, #galleryBtn");
      });
      await check(role, "案件詳細", "編集の選択欄（ステータス・担当・訪問の形式・紹介元・事業種別ほか）が止まっている", () => waitLockedAll(page, DETAIL_SELECTS));
      await check(role, "案件詳細", "編集の入力欄（訪問日・時刻・対応記録・口座・申請・メール・AI の質問）が止まっている", () => waitLockedAll(page, DETAIL_TEXTS));
      await check(role, "案件詳細", "書類チェックのチェックボックスが止まっている", () => waitLockedAll(page, DETAIL_CHECKS));
    } else {
      await check(role, "案件詳細", "次にやることのボタン（「状態を選ぶ」）・「見積もりを作る」・AI のボタンが押せる", async () => {
        await pickAssignee.waitFor({ state: "visible", timeout: WAIT });
        assert(await pickAssignee.isEnabled(), "次にやることのボタン（「状態を選ぶ」）が押せない");
        await page.locator("#createQuoteBtn").waitFor({ state: "attached", timeout: WAIT });
        assert(await page.locator("#createQuoteBtn").isEnabled(), "「見積もりを作る」が押せない");
        await expectUsableAll(page, ".ai-btn");
        await expectUsableAll(page, "#cameraBtn, #galleryBtn");
      });
      await check(role, "案件詳細", "編集の選択欄・入力欄・チェックボックスが使える（訪問日があるので時刻・形式も）", async () => {
        await page.waitForFunction(() => document.getElementById("visitFormatSelect")?.disabled === false, null, { timeout: WAIT })
          .catch(() => { throw new Error("訪問の形式が使えるにならない"); });
        await expectUsableAll(page, DETAIL_SELECTS);
        await expectUsableAll(page, DETAIL_TEXTS);
        await expectUsableAll(page, DETAIL_CHECKS);
      });
    }
    // ===== 人を選ぶ候補（2026-12-13 2-4a・ズレ一覧 P1・P2・P7／決定32）: 決まりは people-pick.js =====
    // 担当営業は <select> でなく、打って絞り込むボタン（assignee-picker.js）。開いて候補を読み、Escape で閉じる
    const optTexts = async (sel) => {
      if (sel === "#assigneeSelect") {
        await page.locator(sel).click();
        await page.waitForFunction(() => document.querySelectorAll(".assignee-picker-opt").length > 0, null, { timeout: WAIT });
        const t = (await page.locator(".assignee-picker-opt").allTextContents()).map((x) => x.replace(/（いま）$/, ""));
        await page.keyboard.press("Escape");
        return t;
      }
      return page.locator(`${sel} option`).allTextContents();
    };
    const NOT_PICKABLE = [USERS.trainee.name, USERS.viewer.name, STOPPED_USERS.inactive.name, STOPPED_USERS.noactive.name];
    // 閲覧のみは担当営業のボタンが止まっていて開けない（候補は読めない）。止まっていることだけ確かめる（2026-12-20）
    if (role === "viewer") await check(role, "案件詳細", "担当営業のボタンが止まっている（開けない）", () => waitDisabled(page.locator("#assigneeSelect")));
    if (role !== "viewer") await check(role, "案件詳細", "担当営業の候補: 有効なスタッフ・管理者だけ（練習生・閲覧のみ・停止中は出ない）。自分がいれば先頭", async () => {
      const t = await optTexts("#assigneeSelect");
      assert(t[0] === "未割当", `1行目: ${t[0]}`);
      const names = t.slice(1);
      assert([...names].sort().join(",") === [USERS.admin.name, USERS.staff.name].sort().join(","), `候補: ${names.join("・")}`);
      if (role !== "viewer") assert(names[0] === user.name, `先頭が自分でない: ${names[0]}`);
      for (const n of NOT_PICKABLE) assert(!t.some((x) => x.includes(n)), `${n} が出ている`);
    });
    if (role !== "viewer") {
      await check(role, "案件詳細", "実施者の候補: 練習生は区分が「トレーニング」のときだけ出る。トレーナーの候補に練習生は出ない（決定32）", async () => {
        await page.locator('.tabs [role="tab"][data-tab="onsite"]').click({ timeout: WAIT });
        await page.locator("#tab-onsite.active").waitFor({ timeout: WAIT });
        const radio = (v) => page.locator(`input[name="sc-perf-mode"][value="${v}"]`);
        const hasTrainee = () => page.evaluate((n) => [...document.querySelectorAll("#sc-perf-performer option")].some((o) => o.textContent.includes(n)), USERS.trainee.name);
        await radio("solo").check({ timeout: WAIT });
        assert(!(await hasTrainee()), "単独で練習生が出た");
        const solo = await optTexts("#sc-perf-performer");
        assert(solo[1] === user.name, `「選んでください」の次が自分でない: ${solo[1]}`);
        await radio("training").check({ timeout: WAIT });
        await page.waitForFunction((n) => [...document.querySelectorAll("#sc-perf-performer option")].some((o) => o.textContent.includes(n)), USERS.trainee.name, { timeout: WAIT })
          .catch(() => { throw new Error("トレーニングにしても練習生が出ない"); });
        // トレーナー名簿は 管理者・スタッフ・練習生（seed）。候補は名簿の有効なスタッフ・管理者だけで、自分が先頭
        await page.waitForFunction(() => (document.getElementById("sc-perf-trainer")?.options.length || 0) > 2, null, { timeout: WAIT })
          .catch(() => { throw new Error("トレーナーの候補が名簿から作られない"); });
        const tr = await optTexts("#sc-perf-trainer");
        assert(!tr.some((x) => x.includes(USERS.trainee.name)), `トレーナーの候補に練習生: ${tr.join("・")}`);
        assert(tr[0] === "—" && tr[1] === user.name, `トレーナーの候補の先頭: ${tr.slice(0, 2).join("・")}`);
        assert([...tr.slice(1)].sort().join(",") === [USERS.admin.name, USERS.staff.name].sort().join(","), `トレーナーの候補: ${tr.join("・")}`);
        await radio("observe").check({ timeout: WAIT });
        assert(!(await hasTrainee()), "見学で練習生が出た");
        for (const n of NOT_PICKABLE.slice(1)) assert(!(await optTexts("#sc-perf-performer")).some((x) => x.includes(n)), `${n} が出ている`);
        // 区分を変えて「未保存」になった入力を、読み直して捨てる。未保存なので離れるときの確認（beforeunload）が出るのが正しい
        screen = "detail-leave";
        await page.reload();
        screen = "detail";
        assert(dialogs.some((d) => d.screen === "detail-leave" && d.type === "beforeunload"), "未保存なのに離れるときの確認が出ない");
        await waitText(page, "#caseTitle", [OFFICES.A.officeName]);
      });
    }
    // タブの切り替えは読むための操作（閲覧のみでも使える）。「対応記録」へ戻れることも確かめる
    await check(role, "案件詳細", "タブを切り替えられる（書類チェック → 対応記録）", async () => {
      await tabBtn("書類チェック").click({ timeout: WAIT });
      await page.locator("#tab-documents.active").waitFor({ timeout: WAIT });
      await tabBtn("対応記録").click({ timeout: WAIT });
      await page.locator("#tab-timeline.active").waitFor({ timeout: WAIT });
    });
    if (role === "viewer") {
      await check(role, "案件詳細", "見回り: 読むための欄以外の欄はぜんぶ止まっている", () => sweepViewer(page));
    } else {
      await check(role, "案件詳細", "見回り: 閲覧のみの止めは1つも付いていない", () => sweepNotLocked(page));
    }
  }
  // ===== 見積もりを作る前に事業種別を聞く（2026-12-13 U6）: 事業種別が空の案件だけ。確かめたら案件を消す（一覧の件数を変えない） =====
  if (role === "staff") {
    try {
      await putNoServiceCase();
      await page.goto(`${BASE}/case-detail.html?id=${NOSVC_CASE.id}&emu=1`);
      await check(role, "案件詳細", "事業種別が空の案件: 「見積もりを作る」を開くと、作成ボタンが止まり、事業種別の選択欄が出る（事業所番号・都道府県の案内も出る）", async () => {
        await page.locator("#createQuoteBtn").waitFor({ state: "visible", timeout: WAIT });
        await page.waitForFunction(() => document.getElementById("createQuoteBtn")?.disabled === false, null, { timeout: WAIT });
        await page.locator("#createQuoteBtn").click({ timeout: WAIT });
        await page.locator("#cqSvcType").waitFor({ state: "visible", timeout: WAIT });
        assert(await page.locator("#createSubmit").isDisabled(), "作成ボタンが止まっていない");
        await waitText(page, "#createModal", ["事業種別を選んでください（プランの区分が決まります）"]);
        await page.locator("#cqOfficeNote").waitFor({ state: "visible", timeout: WAIT });
        assert((await textOf(page, "#cqOfficeNote")).includes("金額には関係しません"), "事業所番号・都道府県の案内の文");
      });
      await check(role, "案件詳細", "事業種別を選ぶと案件に保存され、プランが自動で選ばれ、作成ボタンが押せるようになる", async () => {
        await page.selectOption("#cqSvcType", "訪問介護", { timeout: WAIT });
        await page.waitForFunction(() => document.getElementById("createSubmit")?.disabled === false, null, { timeout: WAIT });
        assert((await page.locator("#cqPlan").inputValue()) === "houmon", "プランが自動で選ばれていない");
        assert((await readCaseServiceType()) === "訪問介護", `案件に保存されていない: ${await readCaseServiceType()}`);
        assert((await page.locator("#serviceTypeSelect").inputValue()) === "訪問介護", "案件詳細の事業種別の欄が更新されていない");
      });
    } finally {
      await deleteNoServiceCase();
    }
  }
  await noErrors("detail");

  // ===== 見積書を送る前の確認画面（2026-12-13 U8）: 保存済みPDFのある見積もりの案件だけ。確かめたら消す =====
  // 画面のエラーの数え（noErrors）は上で済ませた。ここの「詳細を見る」は通信の失敗（エミュレータに Functions が無い）も確かめるので、別の名前で数える
  screen = "send-confirm";
  if (role === "staff" || role === "viewer") {
    const sent = []; // 送る道（dryRun でない resendQuoteMail・saveQuotePdf）の呼び出し
    const onReq = (r) => {
      const u = r.url();
      if (/\/(resendQuoteMail|saveQuotePdf)(\?|$)/.test(u) && r.method() === "POST" && !/dryRun/.test(r.postData() || "")) sent.push(u);
    };
    page.on("request", onReq);
    try {
      await putSendQuoteCase();
      await page.goto(`${BASE}/case-detail.html?id=${SENDQ.caseId}&emu=1`);
      const btn = page.locator(`[data-resend-id="${SENDQ.quoteId}"]`);
      await btn.waitFor({ state: "visible", timeout: WAIT });
      if (role === "viewer") {
        await check(role, "案件詳細", "送付確認: 閲覧のみは「事業所へ送付」が押せない（今のまま）", () => waitDisabled(btn));
      } else {
        await check(role, "案件詳細", "送付確認: 「事業所へ送付」を押すとすぐ送らず確認画面が出る（宛先・件名・添付・見積の要点・2つのボタン・フォーカスは「この内容で送る」）", async () => {
          await page.waitForFunction(() => document.querySelector("[data-resend-id]")?.disabled === false, null, { timeout: WAIT });
          await btn.click({ timeout: WAIT });
          await page.locator("#qscSend").waitFor({ state: "visible", timeout: WAIT });
          const t = await textOf(page, "#qscSummary");
          for (const w of [SENDQ.email, `【NPO法人タダカヨ】お見積書（${SENDQ.estNo}）をお送りします`, `${SENDQ.estNo}.pdf`, `${SENDQ.estNo}（第1版）`, yen(SENDQ.totalIncl), "訪問・通所・短期滞在系"]) assert(t.includes(w), `「${w}」が出ていない: ${t.slice(0, 160)}`);
          const dlg = page.locator('#qscOverlay [role="dialog"]');
          assert((await dlg.getAttribute("aria-modal")) === "true" && !!(await dlg.getAttribute("aria-labelledby")), "dialog の属性");
          assert((await page.evaluate(() => document.activeElement?.id)) === "qscSend", "フォーカスが「この内容で送る」にない");
          assert((await textOf(page, "#qscOverlay")).includes("やめる") && (await textOf(page, "#qscOverlay")).includes("連絡先を直す"), "ボタン");
          assert(sent.length === 0, "確認の前に送る道が呼ばれた");
        });
        await check(role, "案件詳細", "送付確認: 「詳細を見る」で本文を取り寄せる（通信できないときは2文のお知らせ・押し直しで取り寄せ直せる）→ 本文は枠の中に全文", async () => {
          await page.route(/\/resendQuoteMail(\?|$)/, (route) => route.abort("failed"));
          await page.locator("#qscDetailBtn").click({ timeout: WAIT });
          await page.locator("#qscDetailError").waitFor({ state: "visible", timeout: WAIT });
          assert((await textOf(page, "#qscDetailError")).includes("本文を取り出せませんでした。"), "失敗の文");
          assert((await textOf(page, "#qscDetailBtn")) === "詳細を見る", "押し直せる形に戻っていない");
          await page.unroute(/\/resendQuoteMail(\?|$)/);
          const body = `（テスト用の本文）\n見積番号: ${SENDQ.estNo}（第1版）\n<b>タグは文字として出る</b>`;
          await page.route(/\/resendQuoteMail(\?|$)/, async (route) => {
            const h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
            if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: h });
            const post = JSON.parse(route.request().postData() || "{}");
            return route.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" },
              body: JSON.stringify({ result: { dryRun: post.data?.dryRun === true, to: SENDQ.email, cc: "kjk-staff@tadakayo.jp", subject: "s", text: body, attachmentName: `${SENDQ.estNo}.pdf` } }) });
          });
          await page.locator("#qscDetailBtn").click({ timeout: WAIT });
          await page.locator("#qscBody").waitFor({ state: "visible", timeout: WAIT });
          const shown = await page.locator("#qscBody").evaluate((el) => ({ text: el.textContent, html: el.innerHTML, tag: el.tagName }));
          assert(shown.tag === "PRE" && shown.text === body, "本文が全文ではない");
          assert(!shown.html.includes("<b>"), "本文の中のタグがエスケープされていない");
          assert(sent.length === 0, "詳細を見るで送る道が呼ばれた");
        });
        await check(role, "案件詳細", "送付確認: Esc で閉じる→フォーカスが元のボタンへ戻る。もう一度開いて「やめる」でも何も送られない（メールの送付済みの印も付かない）", async () => {
          await page.keyboard.press("Escape");
          await page.locator("#qscOverlay").waitFor({ state: "detached", timeout: WAIT });
          assert((await page.evaluate(() => document.activeElement?.getAttribute("data-resend-id"))) === SENDQ.quoteId, "フォーカスが元のボタンへ戻らない");
          await btn.click({ timeout: WAIT });
          await page.locator("#qscCancel").click({ timeout: WAIT });
          await page.locator("#qscOverlay").waitFor({ state: "detached", timeout: WAIT });
          await page.waitForTimeout(500);
          assert(sent.length === 0, `送る道が呼ばれた: ${sent.join(",")}`);
          assert((await readSendQuote()).mailedAt === null, "mailedAt が付いた");
        });
        await check(role, "案件詳細", "送付確認: 「連絡先を直す」は送らずに閉じて、連絡先を直す画面を開く", async () => {
          await btn.click({ timeout: WAIT });
          await page.locator("#qscFix").click({ timeout: WAIT });
          await page.locator("#qscOverlay").waitFor({ state: "detached", timeout: WAIT });
          await page.locator("#editContactModal.open").waitFor({ state: "visible", timeout: WAIT });
          assert(sent.length === 0, "送る道が呼ばれた");
          await page.locator("#editContactModal .btn-secondary").first().click({ timeout: WAIT }).catch(() => {});
        });
        await check(role, "案件詳細", "作り直す・値引き・作成の「メールで知らせる」の下に宛先が出る（作成: 案件のメール）", async () => {
          await page.reload();
          await page.locator("#createQuoteBtn").waitFor({ state: "visible", timeout: WAIT });
          await page.waitForFunction(() => document.getElementById("createQuoteBtn")?.disabled === false, null, { timeout: WAIT });
          await page.locator("#createQuoteBtn").click({ timeout: WAIT });
          await page.locator("#cqMail").waitFor({ state: "visible", timeout: WAIT });
          const line = await textOf(page, "#createModal [data-mail-to]");
          assert(line.includes(`宛先: ${SENDQ.email}`), `宛先の行: ${line}`);
        });
      }
    } finally {
      page.off("request", onReq);
      await page.unroute(/\/resendQuoteMail(\?|$)/).catch(() => {});
      await deleteSendQuoteCase();
    }
  }
  screen = "detail";

  // ===== 同じ法人の事業所とまとめる（2026-12-13 U9a）: 同じ法人の案件を足して確かめ、直後に消す。入れる操作そのものは Functions が要るのでここでは押さない（サーバー側は emulator テスト） =====
  screen = "group-join";
  if (role === "staff" || role === "viewer") {
    const writes = []; // 入れる・外す Callable の呼び出し
    const onReq2 = (r) => { if (/\/(staffJoinQuoteGroup|staffLeaveQuoteGroup)(\?|$)/.test(r.url()) && r.method() === "POST") writes.push(r.url()); };
    page.on("request", onReq2);
    try {
      await putGroupJoinCases();
      await page.goto(`${BASE}/case-detail.html?id=${GRPJ.base.caseId}&emu=1`);
      await page.locator("#quoteCard").waitFor({ state: "visible", timeout: WAIT });
      await page.waitForTimeout(1500); // 同じ法人の検索（非同期）が終わるのを待つ
      if (role === "viewer") {
        await check(role, "案件詳細", "まとめる: 閲覧のみには「同じ法人の事業所とまとめる」が出ない", async () => {
          assert((await page.locator("#groupJoinBtn").count()) === 0 && (await page.locator("#groupLeaveBtn").count()) === 0, "ボタンが出ている");
        });
      } else {
        const btn = page.locator("#groupJoinBtn");
        await check(role, "案件詳細", "まとめる: 同じ法人の他の案件があり、最新の見積もりが発行中なら「同じ法人の事業所とまとめる」が出る（外すは出ない）", async () => {
          await btn.waitFor({ state: "visible", timeout: WAIT });
          assert((await textOf(page, "#groupJoinBtn")).includes("同じ法人の事業所とまとめる"), "文言");
          assert((await page.locator("#groupLeaveBtn").count()) === 0, "まとめに入っていないのに「まとめから外す」が出ている");
        });
        await check(role, "案件詳細", "まとめる: 押すと画面が開く（dialog・警告2文・一覧・理由つきで選べない行・フォーカス）。何も送らず・何も書かない", async () => {
          await btn.click({ timeout: WAIT });
          await page.locator("#qgjList").waitFor({ state: "visible", timeout: WAIT });
          const dlg = page.locator('#qgjOverlay [role="dialog"]');
          assert((await dlg.getAttribute("aria-modal")) === "true" && !!(await dlg.getAttribute("aria-labelledby")), "dialog の属性");
          const t = await textOf(page, "#qgjOverlay");
          for (const w of ["まとめると、申し込みは全事業所で1件の承諾書になります。どれか1件でも承諾書が通らないと、どの事業所も受注確定になりません。", "まとめに入れても、メールは送りません。金額と版も変わりません。", GRPJ.cands[0].office, "やめる", "まとめに入れる"]) assert(t.includes(w), `「${w}」が出ていない`);
          const rowOf = (c) => page.locator(`#qgjList .qgj-row:has-text("${c.office}")`);
          const [b, c, d] = GRPJ.cands;
          assert(!(await rowOf(b).locator("input").isDisabled()), "入れられる行が選べない");
          assert((await rowOf(c).locator("input").isDisabled()) && (await textOf(page, `#qgjList .qgj-row:has-text("${c.office}")`)).includes("申し込み済みのため入れられません"), "申し込み済みの行");
          assert((await rowOf(d).locator("input").isDisabled()) && (await textOf(page, `#qgjList .qgj-row:has-text("${d.office}")`)).includes("有効期限が切れています"), "期限切れの行");
          assert((await page.locator("#qgjGo").isDisabled()), "何も選んでいないのに「まとめに入れる」が押せる");
          await rowOf(b).locator("input").check({ timeout: WAIT });
          assert(!(await page.locator("#qgjGo").isDisabled()), "選んだのに押せない");
          assert(writes.length === 0, "開いただけで書く道が呼ばれた");
        });
        await check(role, "案件詳細", "まとめる: Esc で閉じて、フォーカスが元のボタンへ戻る。何も書かれていない", async () => {
          await page.keyboard.press("Escape");
          await page.locator("#qgjOverlay").waitFor({ state: "detached", timeout: WAIT });
          assert((await page.evaluate(() => document.activeElement?.id)) === "groupJoinBtn", "フォーカスが元のボタンへ戻らない");
          await btn.click({ timeout: WAIT });
          await page.locator("#qgjCancel").click({ timeout: WAIT });
          await page.locator("#qgjOverlay").waitFor({ state: "detached", timeout: WAIT });
          await page.waitForTimeout(300);
          const g = await readGroupJoinBase();
          assert(writes.length === 0 && g.groupId === null && g.quoteGroupId === null, `書かれた: ${JSON.stringify(g)} ${writes.join(",")}`);
        });
      }
    } finally {
      page.off("request", onReq2);
      await deleteGroupJoinCases();
    }
  }
  screen = "detail";

  // ===== 同じ法人の事業所をまとめて見積もる（2026-12-13 U9b）: ステップ形式の画面を開いて進め、「作る」は押さずにやめる。作る操作そのものは Functions が要るのでここでは押さない（サーバー側は emulator テスト） =====
  screen = "group-create";
  if (role === "staff" || role === "viewer") {
    const writes = []; // まとめて作る Callable の呼び出し
    const onReq3 = (r) => { if (/\/staffCreateQuoteGroup(\?|$)/.test(r.url()) && r.method() === "POST") writes.push(r.url()); };
    page.on("request", onReq3);
    try {
      await putGroupCreateCases();
      await page.goto(`${BASE}/case-detail.html?id=${GRPC.base.caseId}&emu=1`);
      await page.locator("#quoteCard").waitFor({ state: "visible", timeout: WAIT });
      await page.waitForTimeout(1500); // 同じ法人の検索（非同期）が終わるのを待つ
      if (role === "viewer") {
        await check(role, "案件詳細", "まとめて作る: 閲覧のみには「同じ法人の事業所をまとめて見積もる」が出ない", async () => {
          assert((await page.locator("#groupCreateBtn").count()) === 0, "ボタンが出ている");
        });
      } else {
        const btn = page.locator("#groupCreateBtn");
        const step = () => textOf(page, "#qgjTitle");
        await check(role, "案件詳細", "まとめて作る: 同じ法人の他の案件があれば「同じ法人の事業所をまとめて見積もる」が出る", async () => {
          await btn.waitFor({ state: "visible", timeout: WAIT });
          assert((await textOf(page, "#groupCreateBtn")).includes("同じ法人の事業所をまとめて見積もる"), "文言");
        });
        await check(role, "案件詳細", "まとめて作る: 押すとステップ1の画面が開く（dialog・見出しにフォーカス・警告・メールを送らない旨）", async () => {
          await btn.click({ timeout: WAIT });
          await page.locator("#qgjOverlay").waitFor({ state: "visible", timeout: WAIT });
          const dlg = page.locator('#qgjOverlay [role="dialog"]');
          assert((await dlg.getAttribute("aria-modal")) === "true" && (await dlg.getAttribute("aria-labelledby")) === "qgjTitle", "dialog の属性");
          assert((await step()) === "ステップ1 / 5：法人", `見出し: ${await step()}`);
          assert((await page.evaluate(() => document.activeElement?.id)) === "qgjTitle", "見出しにフォーカスが無い");
          const t = await textOf(page, "#qgjOverlay");
          for (const w of [GRPC.corp, "まとめると、申し込みは全事業所で1件の承諾書になります。どれか1件でも承諾書が通らないと、どの事業所も受注確定になりません。", "作るだけで、メールは送りません。送るのは合計見積書の画面からです。", "0台"]) assert(t.includes(w), `「${w}」が出ていない`);
          assert(writes.length === 0, "開いただけで書く道が呼ばれた");
        });
        await check(role, "案件詳細", "まとめて作る: ステップ2は事業所の一覧（この案件は外せない・申し込み済みは理由つきで選べない・案件の無い事業所は薄く出て新規案件登録へのリンク）。1つ選ぶまで「次へ」は押せない", async () => {
          await page.locator("#qgcNext").click({ timeout: WAIT });
          await page.locator("#qgcList").waitFor({ state: "visible", timeout: WAIT });
          assert((await step()) === "ステップ2 / 5：事業所を選ぶ", `見出し: ${await step()}`);
          const row = (name) => page.locator(`#qgcList .qgj-row:has-text("${name}")`);
          assert((await row(GRPC.base.office).locator("input").isDisabled()) && (await row(GRPC.base.office).locator("input").isChecked()), "この案件がチェック済みで外せない形になっていない");
          assert(!(await row(GRPC.b.office).locator("input").isDisabled()), "選べる行が選べない");
          assert((await row(GRPC.c.office).locator("input").isDisabled()) && (await textOf(page, `#qgcList .qgj-row:has-text("${GRPC.c.office}")`)).includes("申し込み済み"), "申し込み済みの行");
          const miss = row(GRPC.noCaseOffice.office);
          assert((await textOf(page, `#qgcList .qgj-row:has-text("${GRPC.noCaseOffice.office}")`)).includes("先に新規案件登録をしてください"), "案件の無い事業所の案内");
          assert((await miss.locator("a").getAttribute("href")) === "/cases.html", "新規案件登録へのリンク");
          assert((await page.locator("#qgcNext").isDisabled()), "何も選んでいないのに「次へ」が押せる");
          await row(GRPC.b.office).locator("input").check({ timeout: WAIT });
          assert(!(await page.locator("#qgcNext").isDisabled()), "選んだのに押せない");
        });
        await check(role, "案件詳細", "まとめて作る: ステップ3は事業所ごとの入力。事業種別が空の事業所は選ぶまで「次へ」が押せず、選ぶとその案件に保存されてプランが自動で入る", async () => {
          await page.locator("#qgcNext").click({ timeout: WAIT });
          await page.locator("#qgcBlk1").waitFor({ state: "visible", timeout: WAIT });
          assert((await step()) === "ステップ3 / 5：台数・プラン", `見出し: ${await step()}`);
          assert((await page.locator("#qgcSvc0").count()) === 0, "事業種別が入っている事業所に選択欄が出ている");
          await page.locator("#qgcSvc1").waitFor({ state: "visible", timeout: WAIT });
          assert(await page.locator("#qgcNext").isDisabled(), "事業種別が空なのに「次へ」が押せる");
          await page.selectOption("#qgcSvc1", "訪問介護", { timeout: WAIT });
          await page.waitForFunction(() => document.getElementById("qgcNext")?.disabled === false, null, { timeout: WAIT });
          assert((await page.locator("#qgcPlan1").inputValue()) === "houmon", "プランが自動で選ばれていない");
          const st = await readGroupCreateState();
          assert(st.bServiceType === "訪問介護", `案件に保存されていない: ${st.bServiceType}`);
        });
        await check(role, "案件詳細", "まとめて作る: 補助対象が0台だと止まり（その事業所の欄にエラー）、直すと進める。0台（事業所が購入）の入力欄は出ない", async () => {
          assert((await page.locator("#qgcOwn,#cqOwn").count()) === 0, "0台の入力欄が出ている");
          await page.selectOption("#qgcBt0", "0", { timeout: WAIT });
          await page.locator("#qgcNext").click({ timeout: WAIT });
          await page.locator("#qgcErr0").waitFor({ state: "visible", timeout: WAIT });
          assert((await textOf(page, "#qgcErr0")).includes("1台以上"), "エラーの文");
          assert((await step()) === "ステップ3 / 5：台数・プラン", "進んでしまった");
          await page.selectOption("#qgcBt0", "1", { timeout: WAIT });
          await page.selectOption("#qgcUsb1", "1", { timeout: WAIT });
          await page.selectOption("#qgcBtx1", "1", { timeout: WAIT });
        });
        await check(role, "案件詳細", "まとめて作る: ステップ4の確認に事業所ごとの台数・合計と全体の合計・警告・メールを送らない旨が出る。作るボタンは「この内容で作る」", async () => {
          await page.locator("#qgcNext").click({ timeout: WAIT });
          await page.locator(".qgc-table").waitFor({ state: "visible", timeout: WAIT });
          assert((await step()) === "ステップ4 / 5：確認", `見出し: ${await step()}`);
          const a = EP.calcFromInput("houmon", { btQty: 1, usbQty: 0, btExtra: 0, usbExtra: 0 }).calc.totalIncl;
          const b = EP.calcFromInput("houmon", { btQty: 1, usbQty: 1, btExtra: 1, usbExtra: 0 }).calc.totalIncl;
          const t = await textOf(page, "#qgjOverlay");
          for (const w of [GRPC.base.office, GRPC.b.office, yen(a), yen(b), yen(a + b), "BT 1（追加1）・USB 1", "合計", "まとめると、申し込みは全事業所で1件の承諾書になります。", "作るだけで、メールは送りません。送るのは合計見積書の画面からです。"]) assert(t.includes(w), `「${w}」が出ていない`);
          assert((await textOf(page, "#qgcNext")) === "この内容で作る", "ボタンの文言");
          assert(writes.length === 0, "確認の画面で書く道が呼ばれた");
        });
        await check(role, "案件詳細", "まとめて作る: 「戻る」で前のステップへ戻れて入力が残る。Esc で閉じてフォーカスが元のボタンへ戻り、見積もりは作られていない", async () => {
          await page.locator("#qgcBack").click({ timeout: WAIT });
          await page.locator("#qgcBlk1").waitFor({ state: "visible", timeout: WAIT });
          assert((await page.locator("#qgcUsb1").inputValue()) === "1" && (await page.locator("#qgcBtx1").inputValue()) === "1", "入力が残っていない");
          await page.keyboard.press("Escape");
          await page.locator("#qgjOverlay").waitFor({ state: "detached", timeout: WAIT });
          assert((await page.evaluate(() => document.activeElement?.id)) === "groupCreateBtn", "フォーカスが元のボタンへ戻らない");
          await page.waitForTimeout(300);
          const g = await readGroupCreateState();
          assert(writes.length === 0 && g.baseGroupId === null && g.baseLatest === GRPC.base.quoteId && g.bLatest === null, `書かれた: ${JSON.stringify(g)} ${writes.join(",")}`);
        });
        await check(role, "案件詳細", "まとめて作る: 「この内容で作る」を押すと Callable に基準の案件と事業所ごとの入力（0台・伴走支援費なしの項目なし）を渡し、成功すると結果と「合計見積書を開く」が出る（Callable は差し替え）。失敗すると何も作られていない旨を出して押し直せる", async () => {
          const posts = [];
          let fail = true;
          const h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
          await page.route(/\/staffCreateQuoteGroup(\?|$)/, async (route) => {
            if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: h });
            const post = JSON.parse(route.request().postData() || "{}");
            posts.push(post.data);
            if (fail) return route.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ error: { status: "FAILED_PRECONDITION", message: "テスト用の失敗" } }) });
            return route.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ result: { ok: true, groupId: "g&1", size: 2,
              quotes: [{ caseId: GRPC.base.caseId, quoteId: "qa", estNo: "EST-9001", version: 2, totalIncl: 64000 }, { caseId: GRPC.b.caseId, quoteId: "qb", estNo: "EST-9002", version: 1, totalIncl: 78500 }] } }) });
          });
          try {
            await btn.click({ timeout: WAIT });
            await page.locator("#qgcNext").click({ timeout: WAIT }); // 1→2
            await page.locator("#qgcList").waitFor({ state: "visible", timeout: WAIT });
            await page.locator(`#qgcList .qgj-row:has-text("${GRPC.b.office}") input`).check({ timeout: WAIT });
            await page.locator("#qgcNext").click({ timeout: WAIT }); // 2→3
            await page.locator("#qgcBlk1").waitFor({ state: "visible", timeout: WAIT });
            await page.locator("#qgcNext").click({ timeout: WAIT }); // 3→4
            await page.locator(".qgc-table").waitFor({ state: "visible", timeout: WAIT });
            await page.locator("#qgcNext").click({ timeout: WAIT }); // 作る（失敗）
            await page.locator("#qgcError").waitFor({ state: "visible", timeout: WAIT });
            assert((await textOf(page, "#qgcError")).includes("1件も作られていません"), "失敗の文");
            assert((await step()) === "ステップ4 / 5：確認" && !(await page.locator("#qgcNext").isDisabled()), "失敗のあとに押し直せない");
            fail = false;
            await page.locator("#qgcNext").click({ timeout: WAIT }); // 作る（成功）
            await page.locator("#qgcDoc").waitFor({ state: "visible", timeout: WAIT });
            assert((await step()) === "ステップ5 / 5：作成", `見出し: ${await step()}`);
            const t = await textOf(page, "#qgjOverlay");
            for (const w of ["2事業所の見積もりを、1つのまとめ見積もりとして作りました。メールは送っていません。", "EST-9001", "EST-9002", GRPC.b.office]) assert(t.includes(w), `「${w}」が出ていない`);
            assert((await page.locator("#qgcDoc").getAttribute("href")) === `/quote-group-print.html?group=g%261&case=${GRPC.base.caseId}`, "合計見積書へのリンク");
            const d = posts[posts.length - 1];
            assert(d.baseCaseId === GRPC.base.caseId && d.entries.length === 2 && d.entries[0].caseId === GRPC.base.caseId && d.entries[1].caseId === GRPC.b.caseId, `渡した内容: ${JSON.stringify(d)}`);
            assert(d.entries.every((e) => !("ownReader" in e) && !("noAccompany" in e) && !("sendMail" in e) && e.plan === "houmon"), "0台・伴走支援費なし・メールの項目を渡している");
            assert(posts.length === 2, `押した回数と呼び出しが合わない: ${posts.length}`);
            await page.locator("#qgjCancel").click({ timeout: WAIT });
            await page.locator("#qgjOverlay").waitFor({ state: "detached", timeout: WAIT });
          } finally {
            writes.length = 0; // ここまでの呼び出しは差し替えた Callable への分（本物には何も書かれていない）。以降の確かめを0から数える
            await page.unroute(/\/staffCreateQuoteGroup(\?|$)/).catch(() => {});
          }
        });
        await check(role, "案件詳細", "まとめて作る: 開き直して「やめる」を押しても、何も作られない（外側を押しても閉じない）", async () => {
          await btn.click({ timeout: WAIT });
          await page.locator("#qgjOverlay").waitFor({ state: "visible", timeout: WAIT });
          await page.mouse.click(4, 4); // 外側
          assert((await page.locator("#qgjOverlay").count()) === 1, "外側を押して閉じた");
          await page.locator("#qgjCancel").click({ timeout: WAIT });
          await page.locator("#qgjOverlay").waitFor({ state: "detached", timeout: WAIT });
          const g = await readGroupCreateState();
          assert(writes.length === 0 && g.baseGroupId === null && g.bLatest === null, `書かれた: ${JSON.stringify(g)}`);
        });
      }
    } finally {
      page.off("request", onReq3);
      await deleteGroupCreateCases();
    }
  }
  screen = "detail";

  // ===== 合計見積書の「まとめて事業所へ送付」（2026-12-13 U9c）: 閲覧のみにはボタンが出ない。スタッフはPDFを作り、確認の画面（宛先の選択・件名・添付・要点・詳細）を開いて、
  //   「やめる」では何も送らない。送る操作は Callable を差し替えて（本物には繋がない）、渡す内容・二重に押せないことを確かめる =====
  screen = "group-send";
  if (role === "staff" || role === "viewer") {
    const sendPosts = []; // 差し替えた Callable への呼び出しの内容
    try {
      await putGroupSendCases();
      await page.goto(`${BASE}/quote-group-print.html?group=${GRPS.groupId}&emu=1`);
      await page.locator("#docHost .qdoc").waitFor({ state: "visible", timeout: WAIT });
      if (role === "viewer") {
        await check(role, "合計見積書", "まとめて送付: 閲覧のみには「まとめて事業所へ送付」が出ない（印刷・PDF保存は使える）", async () => {
          await page.waitForTimeout(500);
          assert(!(await page.locator("#sendGroupBtn").isVisible()), "ボタンが出ている");
          assert(await page.locator("#printBtn").isVisible(), "印刷のボタンが無い");
        });
      } else {
        const h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        let delayMs = 0;
        await page.route(/\/staffSendQuoteGroupMail(\?|$)/, async (route) => {
          if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: h });
          const post = JSON.parse(route.request().postData() || "{}").data;
          sendPosts.push(post);
          if (post.dryRun) {
            return route.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ result: { dryRun: true, to: post.to, cc: "kjk-staff@tadakayo.jp",
              subject: "（テスト用の件名）", text: `（テスト用の本文）\n宛先: ${post.to}\n<b>タグは文字として出る</b>`, attachmentNames: [] } }) });
          }
          if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
          return route.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ result: { ok: true, to: post.to, count: post.pdfs.length, part: post.part, parts: post.parts } }) });
        });
        const btn = page.locator("#sendGroupBtn");
        const realPosts = () => sendPosts.filter((p) => !p.dryRun);
        await check(role, "合計見積書", "まとめて送付: スタッフにはボタンが出る。押すとPDFを作り、確認の画面（宛先のラジオ・件名・添付・要点）が開く", async () => {
          await btn.waitFor({ state: "visible", timeout: WAIT });
          await btn.click({ timeout: WAIT });
          await page.locator("#qscOverlay").waitFor({ state: "visible", timeout: 60000 });
          const t = await textOf(page, "#qscOverlay");
          for (const w of ["まとめて事業所へ送ります", "【NPO法人タダカヨ】お見積書（3事業所分）をお送りします", "EST-UI-71.pdf、EST-UI-72.pdf、EST-UI-73.pdf", "EST-UI-71-total.pdf", "3事業所／合計 ¥195,000（税込）", GRPS.offices[0].office, "この内容で送る", "やめる", "詳細を見る"]) assert(t.includes(w), `「${w}」が出ていない: ${t.slice(0, 200)}`);
          assert((await page.locator('#qscOverlay input[name="qscTo"]').count()) === 2, "宛先の候補が2件（同じアドレスは1つ）になっていない");
          assert((await page.locator('#qscOverlay input[name="qscTo"]:checked').inputValue()) === "kyotsu@example.com", "既定の宛先が先頭の事業所の連絡先でない");
          assert(await btn.isDisabled(), "確認を出している間もボタンが押せる");
          assert(sendPosts.length === 0, "開いただけで送る道が呼ばれた");
        });
        await check(role, "合計見積書", "まとめて送付: 「詳細を見る」で本文の全文（サーバーの下見・タグは文字のまま）。宛先を選び直すと取り寄せ直し、送る道は呼ばれない", async () => {
          await page.locator("#qscDetailBtn").click({ timeout: WAIT });
          await page.locator("#qscBody").waitFor({ state: "visible", timeout: WAIT });
          const b1 = await textOf(page, "#qscBody");
          assert(b1.includes("（テスト用の本文）") && b1.includes("宛先: kyotsu@example.com") && b1.includes("<b>タグは文字として出る</b>"), `本文: ${b1}`);
          await page.locator('#qscOverlay input[name="qscTo"][value="betsu@example.com"]').check({ timeout: WAIT });
          await page.waitForFunction(() => document.getElementById("qscBody")?.textContent.includes("宛先: betsu@example.com"), null, { timeout: WAIT });
          const d = sendPosts[sendPosts.length - 1];
          assert(d.dryRun === true && d.to === "betsu@example.com" && d.groupId === GRPS.groupId && d.pdfs.length === 3 && d.pdfs.every((p) => !("pdfBase64" in p)) && !("groupPdfBase64" in d), `下見の内容: ${JSON.stringify(d).slice(0, 200)}`);
          assert(realPosts().length === 0, "下見で送る道が呼ばれた");
        });
        await check(role, "合計見積書", "まとめて送付: 「やめる」を押すと何も送らず・何も書かれず、ボタンがまた押せる", async () => {
          await page.locator("#qscCancel").click({ timeout: WAIT });
          await page.locator("#qscOverlay").waitFor({ state: "detached", timeout: WAIT });
          assert(realPosts().length === 0, "やめたのに送る道が呼ばれた");
          const st = await readGroupSendState();
          assert(st.every((x) => x.mailedAt === null && x.pdfPath === null), `書かれた: ${JSON.stringify(st)}`);
          assert(!(await btn.isDisabled()), "やめたのにボタンが押せない");
        });
        await check(role, "合計見積書", "まとめて送付: 「この内容で送る」で、選んだ宛先・事業所ごとのPDF・合計見積書のPDFを1通ぶん渡す（Callable は差し替え）。送っている間は二重に押せない", async () => {
          delayMs = 1200;
          await btn.click({ timeout: WAIT });
          await page.locator("#qscOverlay").waitFor({ state: "visible", timeout: 60000 });
          await page.locator('#qscOverlay input[name="qscTo"][value="betsu@example.com"]').check({ timeout: WAIT });
          await page.locator("#qscSend").click({ timeout: WAIT });
          await page.waitForFunction(() => document.getElementById("sendGroupBtn")?.disabled === true, null, { timeout: WAIT });
          await btn.click({ force: true, timeout: 2000 }).catch(() => {}); // 送っている間に押しても、何も起きない
          await page.waitForFunction(() => /メール: 送りました（3事業所）/.test(document.getElementById("infoLine")?.textContent || ""), null, { timeout: WAIT });
          const reals = realPosts();
          assert(reals.length === 1, `送る道の呼び出しが ${reals.length} 回（二重に送っている）`);
          const d = reals[0];
          assert(d.to === "betsu@example.com" && d.part === 1 && d.parts === 1 && d.groupId === GRPS.groupId, `渡した内容: ${JSON.stringify({ ...d, pdfs: "…", groupPdfBase64: "…" })}`);
          assert(d.pdfs.length === 3 && d.pdfs.map((p) => p.quoteId).join() === GRPS.offices.map((c) => c.quoteId).join() && d.pdfs.every((p) => typeof p.pdfBase64 === "string" && p.pdfBase64.startsWith("JVBERi")), "事業所のPDF");
          assert(typeof d.groupPdfBase64 === "string" && d.groupPdfBase64.startsWith("JVBERi"), "合計見積書のPDF（%PDF の base64）");
          await page.waitForFunction(() => document.getElementById("sendGroupBtn")?.disabled === false, null, { timeout: WAIT });
          const st = await readGroupSendState();
          assert(st.every((x) => x.mailedAt === null), "差し替えの Callable なのに本物へ書かれた");
          delayMs = 0;
        });
      }
    } finally {
      await page.unroute(/\/staffSendQuoteGroupMail(\?|$)/).catch(() => {});
      await deleteGroupSendCases();
    }
  }
  screen = "detail";

  // ===== カンバン（2026-12-12 2-1c）: ドラッグと状態の選択は書き込み。検索・絞り込み・並べ替えは読むための操作 =====
  screen = "kanban";
  await page.goto(`${BASE}/kanban.html?emu=1`);
  const cards = page.locator("#kanbanBoard .kanban-card");
  if (role === "trainee") {
    await check(role, "カンバン", "練習モードの帯が出て、本番の案件は出ない", async () => {
      await page.locator("#practiceBanner").waitFor({ state: "visible", timeout: WAIT });
      await waitText(page, "#kanbanBoard", ["【練習】あなたの担当 A"]);
      const t = await textOf(page, "#kanbanBoard");
      assert(!t.includes(OFFICES.A.officeName) && !t.includes(OFFICES.B.officeName), "本番の案件が見えている");
    });
    await check(role, "カンバン", "カードがドラッグできる（練習生は閲覧のみではない）", async () => {
      const n = await cards.count();
      assert(n > 0, "カードが無い（確かめずに通るのを防ぐ）");
      const nd = await page.evaluate(() => [...document.querySelectorAll("#kanbanBoard .kanban-card")].filter((c) => !c.draggable).length);
      assert(nd === 0, `ドラッグできないカード ${nd}件`);
    });
  } else {
    await check(role, "カンバン", "案件2件（テスト事業所A・B）のカードが出る", async () => {
      await waitText(page, "#kanbanBoard", [OFFICES.A.officeName, OFFICES.B.officeName]);
      assert(await cards.count() === 2, `カード ${await cards.count()} 件`);
    });
    if (role === "viewer") {
      await check(role, "カンバン", "閲覧のみの帯が出る", () => waitText(page, "body", [VIEWER_BAR]));
      await check(role, "カンバン", "カードがドラッグできない（draggable でない・dragstart が止まる）", async () => {
        await page.waitForFunction(() => {
          const cs = [...document.querySelectorAll("#kanbanBoard .kanban-card")];
          return cs.length > 0 && cs.every((c) => !c.draggable);
        }, null, { timeout: WAIT }).catch(() => { throw new Error("draggable のまま"); });
        const r = await fireDragStart(cards.first());
        assert(r.prevented && !r.dragging, `dragstart が止まらない（prevented=${r.prevented}・ドラッグ中の印=${r.dragging}）`);
      });
      await check(role, "カンバン", "カードの状態の選択欄が止まっている", () => waitLockedAll(page, "#kanbanBoard select.substatus"));
    } else {
      await check(role, "カンバン", "カードがドラッグできる・状態の選択欄が使える", async () => {
        const nd = await page.evaluate(() => [...document.querySelectorAll("#kanbanBoard .kanban-card")].filter((c) => !c.draggable).length);
        assert(nd === 0, `ドラッグできないカード ${nd}件`);
        const r = await fireDragStart(cards.first());
        assert(!r.prevented && r.dragging, `dragstart が止まっている（prevented=${r.prevented}・ドラッグ中の印=${r.dragging}）`);
        await expectUsableAll(page, "#kanbanBoard select.substatus");
      });
    }
    await check(role, "カンバン", "検索欄で絞られる・絞り込み・並べ替えが使える", async () => {
      await page.fill("#searchInput", OFFICES.B.officeName);
      await page.waitForFunction(() => document.querySelectorAll("#kanbanBoard .kanban-card").length === 1, null, { timeout: WAIT })
        .catch(async () => { throw new Error(`絞られない（${await cards.count()}件）`); });
      assert((await textOf(page, "#kanbanBoard")).includes(OFFICES.B.officeName), "残ったカードが違う");
      await page.fill("#searchInput", "");
      await page.waitForFunction(() => document.querySelectorAll("#kanbanBoard .kanban-card").length === 2, null, { timeout: WAIT });
      await page.selectOption("#sortSelect", "office");
      await page.selectOption("#sortSelect", "default");
      await expectUsableAll(page, "#sourceFilter, #assigneeFilter");
    });
    if (role === "viewer") {
      await check(role, "カンバン", "見回り: 読むための欄以外の欄はぜんぶ止まっている・ドラッグできる要素が無い", () => sweepViewer(page));
    } else {
      await check(role, "カンバン", "見回り: 閲覧のみの止めは1つも付いていない", () => sweepNotLocked(page));
    }
  }
  await noErrors("kanban");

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
    await check(role, "出荷・請求", "設定を読めたときは、設定の帯（2-3・M6）が出ていない", async () => {
      assert(!(await page.locator("#settingsBanner").isVisible()), "帯が出ている");
    });
    await check(role, "出荷・請求", "「新規出荷」が押せる", async () => {
      await page.locator("#newShipBtn").waitFor({ state: "attached", timeout: WAIT });
      assert(await page.locator("#newShipBtn").isEnabled(), "押せない");
    });
  }
  // ホームの「今日やること」の出荷のリンク（?todo=・2026-12-13 2-6c・W5）: 件数と同じ区分だけを出し、「すべて表示」で戻す。
  // 種の出荷は発送済（status: shipped）なので「発送済で請求書を出していない」に入り、「請求済で入金待ち」には入らない
  if (role === "admin") {
    // 出荷の読み込み前は空の一覧で描くので、まず段のバー（区分で絞る前の件数）に種の出荷1件が出るのを待ってから見る（2-6c レビュー中3）
    const shipsLoaded = () => page.waitForFunction(() => /すべて\s*1(\D|$)/.test(document.getElementById("shipStepBar")?.innerText || ""), null, { timeout: WAIT });
    await check(role, "出荷・請求", "?todo=unbilled で開くと、その区分の出荷だけと知らせが出る", async () => {
      await page.goto(`${BASE}/supply.html?emu=1&tab=shipments&todo=unbilled&assignee=all`);
      await shipsLoaded();
      await waitText(page, "#shipTodoNote", ["発送済で請求書を出していない", "（1件）"]);
      await waitText(page, "#shipBody", [OFFICES.A.officeName]);
    });
    await check(role, "出荷・請求", "?todo=unpaid で開くと、区分に入らない出荷は出ない・「すべて表示」で戻る", async () => {
      await page.goto(`${BASE}/supply.html?emu=1&tab=shipments&todo=unpaid&assignee=all`);
      await shipsLoaded();
      await waitText(page, "#shipTodoNote", ["請求済で入金待ち", "（0件）"]);
      assert(!(await page.locator("#shipBody").innerText()).includes(OFFICES.A.officeName), "区分に入らない出荷が出ている");
      await page.click("#shipTodoClear");
      await waitText(page, "#shipBody", [OFFICES.A.officeName]);
      assert(!(await page.locator("#shipTodoNote").isVisible()), "知らせが残っている");
      assert(!page.url().includes("todo="), "URL に todo= が残っている");
    });
    await page.goto(`${BASE}/supply.html?emu=1`);
  }
  // パートナー管理タブ（2026-12-12 2-1a・決定15）: 登録・編集・停止/有効化・削除は管理者だけ。スタッフには「発注案内」「宛名」だけ
  if (role === "admin" || role === "staff") {
    await check(role, "出荷・請求", role === "admin"
      ? "パートナー管理タブに「編集」「停止」「削除」「認定パートナーを追加」が出る（管理者）"
      : "パートナー管理タブに「編集」「停止」「削除」「認定パートナーを追加」が出ない（「発注案内」「宛名」は出る）", async () => {
      // タブのボタンは画面の準備（initTabs）が終わる前に押すと効かず、パートナー管理の欄が隠れたままになる（CI でときどき）。
      // ?tab=partners で開けば、準備の中でタブが開く
      await page.goto(`${BASE}/supply.html?emu=1&tab=partners`);
      await page.waitForFunction(() => document.getElementById("tab-partners")?.classList.contains("active"), null, { timeout: WAIT });
      await waitText(page, "#partnersBody", [PARTNER.partnerName]);
      // 行の文字が先に出て、ボタンが描き直しで後から出ることがある（CI で 12/13 に3回）。
      // 名前を含む行がほかのテストの登録で2行になると locator が1つに決まらず待ちが失敗していた（12/14）。名前が完全に一致する行を DOM で待つ
      const guideShown = await page.waitForFunction((name) => [...document.querySelectorAll("#partnersBody tr")]
        .some((tr) => tr.querySelector("strong")?.textContent.trim() === name && tr.querySelector(".guide-partner")
          && [...tr.querySelectorAll("a")].some((a) => a.textContent.includes("宛名"))),
      PARTNER.partnerName, { timeout: WAIT }).then(() => true, () => false);
      assert(guideShown, "「発注案内」が出ていない");
      // 見えているかは、名前が完全に一致する行の中を DOM で直接見る（locator の行の特定で揺れないように）。
      // 描き直しの途中で読むと一時的に見えないことがあるので、期待どおりになるまで待ち、待ちきれなかったときの状態で知らせる
      const want = role === "admin";
      // （ページの中で動く関数は文字列から作れない＝CSP のため、同じ判定を2か所に書く）
      const ok = await page.waitForFunction(([name, w]) => {
        const tr = [...document.querySelectorAll("#partnersBody tr")].find((x) => x.querySelector("strong")?.textContent.trim() === name);
        const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
        return !!tr && [...tr.querySelectorAll("a")].some((a) => a.textContent.includes("宛名") && vis(a))
          && vis(tr.querySelector(".edit-partner")) === w && vis(tr.querySelector(".toggle-partner")) === w
          && vis(tr.querySelector(".del-partner")) === w && vis(document.getElementById("newPartnerBtn")) === w;
      }, [PARTNER.partnerName, want], { timeout: WAIT }).then(() => true, () => false);
      const st = ok ? { 宛名: true, 編集: want, 停止: want, 削除: want, 認定パートナーを追加: want } : await page.evaluate((name) => {
        const tr = [...document.querySelectorAll("#partnersBody tr")].find((x) => x.querySelector("strong")?.textContent.trim() === name);
        const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
        return {
          宛名: !!tr && [...tr.querySelectorAll("a")].some((a) => a.textContent.includes("宛名") && vis(a)),
          編集: vis(tr?.querySelector(".edit-partner")), 停止: vis(tr?.querySelector(".toggle-partner")),
          削除: vis(tr?.querySelector(".del-partner")), 認定パートナーを追加: vis(document.getElementById("newPartnerBtn")),
        };
      }, PARTNER.partnerName);
      assert(st.宛名, "「宛名」が出ていない");
      const { 宛名: _a, ...shown } = st;
      const wrong = Object.entries(shown).filter(([, v]) => v !== want).map(([k]) => k);
      assert(wrong.length === 0, `${want ? "出ていない" : "出ている"}: ${wrong.join("・")}`);
    });
  }
  // ===== 編集の欄（2026-12-12 2-1c・ズレ一覧 R5） =====
  // 出荷・発注・入金・送付確認・在庫調整・追跡番号の窓の欄（窓は閉じていても欄は画面にある）と、受注の一覧の状態の選択欄
  const SUPPLY_TEXTS = "#shipOffice, #shipAddress, #shipDesired, #orderDate, #orderShipFee, #payAmount, #payDate, #cfBody, #stockQty";
  const SUPPLY_OTHERS = "#shipType, #shipOrigin, #shipSubsidyOn, #orderDropship, #refundMethod, #stockLocation, #trackFiles";
  const poStatus = "#poBody select.po-status";
  if (role === "viewer") {
    await check(role, "出荷・請求", "出荷・発注・入金などの窓の入力欄・選択欄・チェックボックス・ファイルが止まっている", async () => {
      await waitLockedAll(page, SUPPLY_TEXTS);
      await waitLockedAll(page, SUPPLY_OTHERS);
    });
  } else if (role !== "trainee") {
    await check(role, "出荷・請求", "出荷・発注・入金などの窓の入力欄・選択欄・チェックボックス・ファイルが使える", async () => {
      await expectUsableAll(page, SUPPLY_TEXTS);
      await expectUsableAll(page, SUPPLY_OTHERS);
    });
  }
  if (role !== "trainee") {
    // 読むための操作: 担当の絞り込み・並べ替え・タブの切り替え
    await check(role, "出荷・請求", "担当の絞り込み・並べ替えが使える（未割当で絞ると出荷が消え、全員で戻る）", async () => {
      await page.click('button.tab[data-tab="shipments"]');
      await page.locator("#tab-shipments.active").waitFor({ timeout: WAIT });
      await waitText(page, "#shipBody", [OFFICES.A.officeName]);
      await page.selectOption("#shipAssigneeFilter", "__none");
      await page.waitForFunction((n) => !document.getElementById("shipBody").innerText.includes(n), OFFICES.A.officeName, { timeout: WAIT })
        .catch(() => { throw new Error("絞られない"); });
      await page.selectOption("#shipAssigneeFilter", "");
      await waitText(page, "#shipBody", [OFFICES.A.officeName]);
      await page.selectOption("#shipSortSelect", "shipDateAsc");
      await page.selectOption("#shipSortSelect", "createdDesc");
    });
    // 「入荷待ち」は文言に「入荷」を含むので、以前は閲覧のみで止まっていた（読むための絞り込みなのに）
    await check(role, "出荷・請求", "発送の段の絞り込み（すべて・入荷待ち など）が使える", async () => {
      await expectUsableAll(page, "#shipStepBar .ship-step-chip");
      await page.click('#shipStepBar .ship-step-chip[data-step="wait"]');
      await page.locator('#shipStepBar .ship-step-chip[data-step="wait"][aria-pressed="true"]').waitFor({ timeout: WAIT });
      await page.click('#shipStepBar .ship-step-chip[data-step=""]');
      await waitText(page, "#shipBody", [OFFICES.A.officeName]);
    });
    await check(role, "出荷・請求", "受注のタブに切り替えられる（受注1件が出る）", async () => {
      await page.click('button.tab[data-tab="partnerorders"]');
      await page.locator("#tab-partnerorders.active").waitFor({ timeout: WAIT });
      await waitText(page, "#poBody", [PARTNER_ORDER.soNumber]);
    });
    if (role === "viewer") {
      await check(role, "出荷・請求", "受注の一覧の状態の選択欄が止まっている", () => waitLockedAll(page, poStatus));
      await check(role, "出荷・請求", "見回り: 読むための欄以外の欄はぜんぶ止まっている", () => sweepViewer(page));
    } else {
      await check(role, "出荷・請求", "受注の一覧の状態の選択欄が使える", () => expectUsableAll(page, poStatus));
      await check(role, "出荷・請求", "見回り: 閲覧のみの止めは1つも付いていない", () => sweepNotLocked(page));
    }
  }
  await noErrors("supply");

  // ===== 練習生のホーム: 育成コースの進み具合（2026-12-13 U2b・決定9）と「画面が新しくなりました」（決定10） =====
  // ロールで出し分ける: 練習生は育成コースのカード（はじめての方へは出ない）・スタッフ以上は今のカードのまま
  if (role === "trainee" || role === "staff") {
    screen = "home-trainee";
    await check(role, "ほかの画面", role === "trainee"
      ? "ホーム（練習生）: 育成コースの進み具合のカード（STEP・次にやること・ボタン）が出て、はじめての方へは出ない"
      : "ホーム（スタッフ）: 育成コースのカードは出ず、はじめての方へが今までどおり出る", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await page.locator("#todoList .todo-row").first().waitFor({ timeout: WAIT });
      if (role === "trainee") {
        await page.locator("#traineeCard").waitFor({ state: "visible", timeout: WAIT });
        await waitText(page, "#traineeCard", ["育成コースの進み具合", "いまは STEP1「はじめに」", "次にやること", "動画", "育成コースを開く"]);
        assert((await page.locator("#traineeCard a.btn").getAttribute("href")) === "/learning.html", "ボタンの行き先が違う");
        assert(!(await page.locator("#onboardingCard").isVisible()), "はじめての方へが出ている");
        assert(!(await page.locator("#traineeCard").innerText()).includes("残りの課題"), "STEP5 でないのに残りの課題が出ている");
      } else {
        await page.locator("#onboardingCard").waitFor({ state: "visible", timeout: WAIT });
        assert(!(await page.locator("#traineeCard").isVisible()), "育成コースのカードが出ている");
      }
    });
  }
  if (role === "trainee" || role === "viewer") {
    await check(role, "ほかの画面", "動画: 「画面が新しくなりました」は出ない（U1・U2 は v1.5・U11 は改修のお知らせ）", async () => {
      await page.goto(`${BASE}/videos.html?emu=1&v=U1`);
      await page.waitForFunction(() => document.getElementById("playerTitle")?.textContent.includes("単元1"), null, { timeout: WAIT });
      assert(!(await textOf(page, "body")).includes("画面が新しくなりました"), "お知らせが出ている");
      assert((await page.locator("#screenNotice").count()) === 0, "入れ物が残っている");
    });
    await check(role, "ほかの画面", "育成コース: STEP4 に「画面が新しくなりました」は出ない", async () => {
      await page.goto(`${BASE}/learning.html?emu=1`);
      await page.locator("#body-S4").waitFor({ state: "attached", timeout: WAIT });
      assert((await page.locator(".screen-change-notice").count()) === 0, "出ている");
    });
  }

  // ===== ほかの画面の「読むための操作」（2026-12-12 2-1c）: 閲覧のみでも使える・スタッフと同じ =====
  // 欄を止めるのが既定になったので、読むための欄（絞り込み・検索・自分の学習の記録）が止まっていないかを画面ごとに確かめる
  if (role === "viewer" || role === "staff") {
    screen = "others";
    const viewerBarOk = async () => { if (role === "viewer") await waitText(page, "body", [VIEWER_BAR]); };
    // ホームの既定は「自分の分」（2026-12-13 U2a）。種の案件B（担当=スタッフ・状態7に40日）が「止まっている案件」の赤になる
    await check(role, "ほかの画面", "ホーム: 初めて開くと「自分の分」・「止まっている案件」の行が自分の分で数えられ、全員分に切り替えると変わる", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await viewerBarOk();
      await page.locator("#todoList .todo-row", { hasText: "止まっている案件" }).waitFor({ timeout: WAIT });
      assert((await page.locator("#assigneeFilter").inputValue()) === "__me", "既定が「自分の分」でない");
      const row = page.locator("#todoList .todo-row", { hasText: "止まっている案件" });
      // 自分の分: スタッフは担当なので赤1件・閲覧のみの人は担当の案件が無いので「なし」
      await page.waitForFunction((want) => {
        const t = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("止まっている案件"))?.innerText || "";
        return t.includes(want);
      }, role === "staff" ? "赤1件" : "なし", { timeout: WAIT }).catch(() => { throw new Error("自分の分の件数が違う"); });
      assert((await row.locator("a.todo-open").getAttribute("href")) === "/cases.html?stale=warn&assignee=me", "リンクが違う（自分の分）");
      await page.selectOption("#assigneeFilter", "");
      await page.waitForFunction(() => {
        const t = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("止まっている案件"))?.innerText || "";
        return t.includes("赤1件");
      }, null, { timeout: WAIT }).catch(() => { throw new Error("全員分で赤1件にならない"); });
      assert((await row.locator("a.todo-open").getAttribute("href")) === "/cases.html?stale=warn&assignee=all", "リンクが違う（全員分）");
      if (role === "staff") {
        await page.selectOption("#assigneeFilter", "__me");
        await page.goto(`${BASE}/cases.html?emu=1&stale=warn&assignee=me`);
        await waitText(page, "#casesBody", [OFFICES.B.officeName, "テスト職員"]);
        assert(!(await page.locator("#casesBody").innerText()).includes(OFFICES.A.officeName), "止まっていない案件Aが出ている");
        assert((await page.locator("#staleFilter").inputValue()) === "warn", "?stale=warn が選択欄に入っていない");
      }
    });
    await check(role, "ほかの画面", "ホーム: 「誰の分を表示するか」が使える", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await viewerBarOk();
      await expectUsableAll(page, "#assigneeFilter");
      await page.selectOption("#assigneeFilter", "__me");
      await page.selectOption("#assigneeFilter", "");
    });
    await check(role, "ほかの画面", "予定: 担当・都道府県の絞り込みと、日・週・月の切り替えが使える", async () => {
      await page.goto(`${BASE}/schedule.html?emu=1`);
      await viewerBarOk();
      await expectUsableAll(page, "#assigneeFilter, #prefFilter");
      await page.selectOption("#assigneeFilter", "__none");
      await page.selectOption("#assigneeFilter", "");
      await page.click('[data-view="month"]'); await page.click('[data-view="week"]');
    });
    await check(role, "ほかの画面", "育成コース: 自分の伺える地域のチェックボックスと、動画の再生ボタンが使える（自分の記録は書ける）", async () => {
      await page.goto(`${BASE}/learning.html?emu=1`);
      await viewerBarOk();
      await expectUsableAll(page, "#areaChecks input[type=checkbox]");
      await expectUsableAll(page, "#areaSaveBtn");
      // 「約束します」など、画面が条件で止めるボタンもあるので、いつでも押せる「再生する」で確かめる
      await expectUsableAll(page, "#steps button[data-play]");
    });
    await check(role, "ほかの画面", "動画: 分類のタブを切り替えられる・目的の選択と動画の一覧が押せる", async () => {
      await page.goto(`${BASE}/videos.html?emu=1`);
      await viewerBarOk();
      await expectUsableAll(page, ".vtab");
      await page.locator(".vtab").nth(1).click({ timeout: WAIT });
      // 動画の題名に「記録」「報告」などがあると、以前は閲覧のみで止まっていた（見るだけのページなのに）
      await expectUsableAll(page, "#pathList .vpath, #videoList .vl-item");
      for (const tb of await page.locator(".vtab").all()) {
        await tb.click({ timeout: WAIT });
        await expectUsableAll(page, "#videoList .vl-item");
      }
    });
    if (role === "viewer") {
      for (const [file, label] of [["analytics.html", "集計"], ["report.html", "報告"]]) {
        await check(role, "ほかの画面", `${label}: 閲覧のみで開け、止まっていない欄・ドラッグが無い`, async () => {
          await page.goto(`${BASE}/${file}?emu=1`);
          await viewerBarOk();
          const r = await page.evaluate(() => {
            const SKIP = new Set(["hidden", "submit", "button", "reset", "image", "search"]);
            const okArea = (el) => { const m = el.closest("[data-viewer-ok],[data-viewer-lock]"); return !!m && !m.hasAttribute("data-viewer-lock"); };
            const open = [...document.querySelectorAll("input, select, textarea")]
              .filter((el) => !(el.tagName === "INPUT" && SKIP.has((el.getAttribute("type") || "").toLowerCase())) && !okArea(el))
              .filter((el) => !el.disabled && !el.readOnly).map((el) => el.id || el.tagName);
            const drag = document.querySelectorAll('[draggable="true"]').length;
            return { open, drag };
          });
          assert(r.open.length === 0 && r.drag === 0, `止まっていない欄: ${r.open.join(",")}／ドラッグ ${r.drag}`);
        });
      }
    }
    await check(role, "ほかの画面", "マニュアル: 検索欄に文字を入れられる", async () => {
      await page.goto(`${BASE}/manual.html?emu=1`);
      await viewerBarOk();
      await page.locator("#doc").waitFor({ state: "visible", timeout: WAIT });
      await page.fill("#mnSearch", "宛名");
    });
  }

  // ===== 事業所: 都道府県が未入力（2026-12-14 U11）=====
  // スタッフで確かめる。県が入っている事業所と県の無い住所の事業所を足して、確かめ終えたら消す。保存（Callable）は押さない（サーバー側は emulator テスト）
  if (role === "staff") {
    screen = "offices-pref";
    await putPrefOffices();
    try {
      await page.goto(`${BASE}/offices.html?emu=1`);
      const rowOf = (name) => page.locator(`#officesBody tr[data-key]`, { hasText: name });
      await check(role, "事業所", "県が未入力の事業所に「県が未入力」の印・住所から分かるときは「（推定）」、県が入っていれば印なし。一覧の上に件数のバッジ", async () => {
        await rowOf(PREFO.noPref.office).first().waitFor({ timeout: WAIT });
        const a = await rowOf(OFFICES.A.officeName).first().innerText();
        assert(a.includes("（推定）東京都") && a.includes("県が未入力"), `推定の表示: ${a.slice(0, 80)}`);
        const b = await rowOf(PREFO.noPref.office).first().innerText();
        assert(b.includes("県が未入力") && !b.includes("（推定）"), `推定できない行: ${b.slice(0, 80)}`);
        const w = await rowOf(PREFO.withPref.office).first().innerText();
        assert(w.includes("静岡県") && !w.includes("県が未入力") && !w.includes("（推定）"), `県のある行: ${w.slice(0, 80)}`);
        const t = await textOf(page, "#prefMissingBadge");
        assert(/^都道府県が未入力 \d+件$/.test(t.trim()), `バッジ: ${t}`);
        const n = Number(t.match(/(\d+)件/)[1]);
        assert(n >= 3, `未入力は seed の2件と確認用1件の3件以上のはず: ${n}`);
      });
      await check(role, "事業所", "「都道府県が未入力だけ」で、県が入っている事業所は消え、未入力の事業所は残る。選択は読み直しても残る", async () => {
        await page.check("#prefMissingOnly");
        await rowOf(PREFO.withPref.office).first().waitFor({ state: "detached", timeout: WAIT });
        assert((await rowOf(PREFO.noPref.office).count()) === 1 && (await rowOf(OFFICES.A.officeName).count()) === 1, "未入力の事業所が消えた");
        await page.reload();
        await rowOf(PREFO.noPref.office).first().waitFor({ timeout: WAIT });
        assert(await page.isChecked("#prefMissingOnly"), "選択が残っていない");
        assert((await rowOf(PREFO.withPref.office).count()) === 0, "読み直したら県のある事業所が出ている");
        await page.uncheck("#prefMissingOnly");
        await rowOf(PREFO.withPref.office).first().waitFor({ timeout: WAIT });
      });
      await check(role, "事業所", "都道府県の絞り込みの「都道府県が未入力」（__none__）は、データの県が空の事業所だけ", async () => {
        const label = await page.locator('#prefFilter option[value="__none__"]').innerText();
        assert(label.trim() === "都道府県が未入力", `表示名: ${label}`);
        await page.selectOption("#prefFilter", "__none__");
        await rowOf(PREFO.withPref.office).first().waitFor({ state: "detached", timeout: WAIT });
        assert((await rowOf(OFFICES.A.officeName).count()) === 1, "住所から推定できる未入力の事業所も出るはず");
        await page.selectOption("#prefFilter", "");
      });
      await check(role, "事業所", "編集の窓: 県が未入力なら、住所から推定した県が最初から選ばれ「住所から推定しました」が出る。県が入っていれば出ない・市区町村の欄がある", async () => {
        await rowOf(OFFICES.A.officeName).first().locator(".row-menu-btn").click();
        await page.locator('#rowMenu [data-act="edit"]').click();
        await page.locator("#editModal.open").waitFor({ timeout: WAIT });
        assert((await page.inputValue("#efPrefecture")) === "東京都", `選ばれた県: ${await page.inputValue("#efPrefecture")}`);
        assert((await page.locator("#efPrefecture option").count()) === 48, "選択肢は先頭の「選んでください」＋47");
        assert((await page.locator("#efPrefecture option").first().innerText()).trim() === "選んでください", "先頭の選択肢");
        assert((await textOf(page, "#efPrefHint")).includes("住所から推定しました。正しければそのまま保存してください"), "推定の注記");
        await page.selectOption("#efPrefecture", "大阪府");
        assert(!(await page.locator("#efPrefHint").isVisible()), "選び直したのに注記が残っている");
        await page.click("#editCancelBtn");
        await rowOf(PREFO.noPref.office).first().locator(".row-menu-btn").click();
        await page.locator('#rowMenu [data-act="edit"]').click();
        await page.locator("#editModal.open").waitFor({ timeout: WAIT });
        assert((await page.inputValue("#efPrefecture")) === "" && !(await page.locator("#efPrefHint").isVisible()), "推定できない事業所は未選択・注記なし");
        await page.click("#editCancelBtn");
        await rowOf(PREFO.withPref.office).first().locator(".row-menu-btn").click();
        await page.locator('#rowMenu [data-act="edit"]').click();
        await page.locator("#editModal.open").waitFor({ timeout: WAIT });
        assert((await page.inputValue("#efPrefecture")) === "静岡県" && (await page.inputValue("#efCity")) === "袋井市" && !(await page.locator("#efPrefHint").isVisible()), "県のある事業所は今の値・注記なし");
        await page.click("#editCancelBtn");
      });
    } finally { await deletePrefOffices(); }
    await noErrors("offices-pref");
  }

  const stray = dialogs.filter((d) => !(role === "trainee" && d.screen === "detail" && d.msg.includes("案件が見つかりません"))
    && !(d.screen === "detail-leave" && d.type === "beforeunload")); // 実施者の候補の検査で、未保存のまま読み直したときの確認（2-4a）
  await check(role, "全体", "思わぬ確認・お知らせ（alert/confirm）が出ていない", () =>
    assert(stray.length === 0, stray.map((d) => `${d.screen}: ${d.msg}`).join(" / ").slice(0, 160)));
  await ctx.close();
}

// 停止の人（2026-12-12 2-1d・ズレ一覧 R6）: active が false の人と、active の項目が無い人は、
// ログインしても案件一覧に入れず「このアカウントは停止されています」を見る（以前は項目が無い人は画面に入れ、データだけ読めなかった）
async function runStopped(browser) {
  for (const [key, user] of Object.entries(STOPPED_USERS)) {
    const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
    const page = await ctx.newPage();
    await check(key, "案件一覧", "「このアカウントは停止されています」が出て、一覧もメニューも出ない", async () => {
      await login(ctx, page, user);
      await waitText(page, "body", ["このアカウントは停止されています", user.email]);
      assert(await page.locator("table, #nav .nav-item").count() === 0, "一覧の表かメニューが出ている");
    });
    await ctx.close();
  }
}

// 売上シミュレーター（2026-12-12 2-2c・ズレ一覧 M3・決定24・25）: 管理者だけ。ほかの確認が全部終わってから種を入れる。
// 定価・上限は料金の正本、仕入は商品マスタの卸値（31台〜）から読み、前に保存した仕入値は使わず、保存すると文書から消える
async function runSimulator(browser) {
  const role = "admin", S = "売上シミュレーター";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  const cost = { costBT: SIM_PRODUCTS["cir415a-01"].wholesale31, costUSB: SIM_PRODUCTS["cir315a-02"].wholesale31, reward: SIM_SAVED.reward };
  let opened = false;
  await check(role, S, "管理者がログインして開ける", async () => {
    await seedSimulator();
    await login(ctx, page, USERS.admin);
    await page.goto(`${BASE}/simulator.html?emu=1`);
    await page.locator("#app").waitFor({ state: "visible", timeout: WAIT });
    opened = true;
  });
  if (!opened) { await ctx.close(); return; }
  await check(role, S, "仕入値は商品マスタの卸値（31台〜の段）で、前に保存した仕入値は使わない", async () => {
    const bt = await page.inputValue("#costBT"), usb = await page.inputValue("#costUSB");
    assert(bt === String(cost.costBT) && usb === String(cost.costUSB), `BT ${bt}・USB ${usb}（期待 ${cost.costBT}・${cost.costUSB}）`);
    assert(!(await page.locator("#costWarn").isVisible()), "「仕入値を読めませんでした」が出ている");
  });
  await check(role, S, "定価・区分の上限・最大台数は料金の正本から（説明文と区分の見出し）", async () => {
    const note = await textOf(page, "#priceNote");
    for (const v of [EP.BT_PRICE, EP.USB_PRICE, ...Object.values(EP.PLANS).map((p) => p.limit)]) assert(note.includes(yen(v)), `説明文に ${yen(v)} が無い`);
    const heads = await page.locator("tr.sim-grp").allInnerTexts();
    assert(JSON.stringify(heads.map((h) => h.trim())) === JSON.stringify(buildGroups(EP).map((g) => g.label)), `区分の見出し: ${heads.join(" | ").slice(0, 160)}`);
  });
  await check(role, S, "保存した件数・寄付額は読み込まれる", async () => {
    for (const [k, v] of Object.entries(SIM_SAVED.counts)) assert(await page.inputValue(`#cnt_${k}`) === String(v), `${k} の件数`);
    assert((await textOf(page, "#donSeg .seg.active")).includes(yen(SIM_SAVED.donation)), "寄付額");
  });
  await check(role, S, "1件の数字は見積もりと同じ計算（訪問・通所の BT×1・USB×3）", async () => {
    for (const [i, b, u] of [[1, 1, 0], [4, 0, 3]]) {
      const tr = page.locator("tr", { has: page.locator(`#cnt_houmon_${i}`) });
      const f = caseFigures(EP, "houmon", b, u, cost);
      const got = [await tr.locator(".rCR").innerText(), await tr.locator(".rBan").innerText(), await tr.locator(".rPer").innerText()];
      const want = [yen(f.crSales), yen(f.banSales), yen(f.perBase + SIM_SAVED.donation)];
      assert(JSON.stringify(got) === JSON.stringify(want), `houmon_${i}: ${got.join("・")}（期待 ${want.join("・")}）`);
    }
  });
  await check(role, S, "保存すると件数は残り、仕入値（costBT・costUSB）は文書から消える", async () => {
    await page.fill("#cnt_kyojyu_0", "5");
    await page.click("#saveBtn", { timeout: WAIT });
    await waitText(page, "#toast", ["件数を保存しました"]);
    const r = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents/appConfig/simulator`, { headers: { Authorization: "Bearer owner" } });
    const f = (await r.json()).fields || {};
    assert(!("costBT" in f) && !("costUSB" in f), `仕入値が残っている: ${Object.keys(f).join(",")}`);
    assert(f.counts?.mapValue?.fields?.kyojyu_0?.integerValue === "5", "件数（kyojyu_0）が保存されていない");
    assert(f.reward?.integerValue === String(SIM_SAVED.reward), "会員報酬が保存されていない");
  });
  await check(role, S, "ページのエラー（pageerror・console.error）が0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  await ctx.close();
}

// 「前払い」の印と、「次にやること」からタブへ移る動き（2026-12-28 藤田博之さん・齋藤さんの要望）
async function runPrepay(browser) {
  const role = "admin", S = "前払いの印";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo", viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  const shot = async (name) => { if (process.env.UI_SHOTS) await page.screenshot({ path: `${process.env.UI_SHOTS}/${name}.png` }); };
  const openCase = async (c) => {
    await page.goto(`${BASE}/case-detail.html?id=${c.id}&emu=1`);
    await waitText(page, "#nextStep", ["次にやること", "お金の流れ"]); // 出荷が届いたあと
  };
  const inView = () => page.waitForFunction(() => {
    const r = document.querySelector(".tab.active").getBoundingClientRect(), h = document.querySelector(".mobile-header")?.getBoundingClientRect();
    // 画面の上のほうに来ている（中身が短くて下まで動ききったときは、タブが全部見えていればよい）
    const end = Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 2;
    return scrollY > 0 && r.top >= (h?.height || 0) - 1 && r.bottom <= innerHeight && (r.top < innerHeight * 0.4 || end);
  }, null, { timeout: WAIT });
  try {
    await check(role, S, "一覧: 前払いの案件だけに「前払い」が出る", async () => {
      await putPrepayCases();
      await login(ctx, page, USERS.admin);
      await page.goto(`${BASE}/cases.html?emu=1`);
      const row = (c) => page.locator(`tr[data-href="/case-detail.html?id=${c.id}"]`);
      await row(PREPAY.before).locator(".prepay-badge").waitFor({ state: "attached", timeout: WAIT });
      assert((await row(PREPAY.before).locator(".prepay-badge").innerText()).trim() === "前払い", "印の文字");
      assert((await row(PREPAY.after).locator(".prepay-badge").count()) === 0, "後払いに出ている");
      await row(PREPAY.before).scrollIntoViewIfNeeded(); await shot("list");
    });
    await check(role, S, "詳細: ステータスの横に出る。後払いには出ない。出荷の記録だけが前払いでも出る", async () => {
      await openCase(PREPAY.after);
      assert((await page.locator("#prepayInfo .prepay-badge").count()) === 0, "後払いに出ている");
      await openCase(PREPAY.old);
      await page.locator("#prepayInfo .prepay-badge").waitFor({ state: "visible", timeout: WAIT });
      await openCase(PREPAY.before);
      await page.locator("#prepayInfo .prepay-badge").waitFor({ state: "visible", timeout: WAIT });
      await shot("detail");
    });
    await check(role, S, "「お金の流れ」のリンクで、出荷のタブが開いて見える位置まで動く", async () => {
      await page.evaluate(() => scrollTo(0, 0));
      await page.click("#nextStepMoneyLink");
      await inView();
      assert((await page.locator(".tab.active").getAttribute("data-tab")) === "shipping", "出荷のタブではない");
    });
    for (const [name, vp] of [["パソコン", { width: 1280, height: 720 }], ["スマホ", { width: 390, height: 780 }]]) {
      await check(role, S, `${name}: 「次にやること」のボタン（行き先がタブだけ）で、開いたタブが見える位置まで動く`, async () => {
        await page.setViewportSize(vp);
        await openCase(PREPAY.before);
        const label = await page.locator("#nextStepBtn").innerText();
        assert(label.includes("出荷・請求・入金へ"), `行き先: ${label}`);
        await page.evaluate(() => scrollTo(0, 0));
        await page.click("#nextStepBtn");
        await inView();
        assert((await page.evaluate(() => document.activeElement?.dataset?.tab)) === "shipping", "キーボードの位置");
        await shot(name === "スマホ" ? "tab-mobile" : "tab-pc");
      });
    }
    await check(role, S, "ページのエラー（pageerror・console.error）が0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  } finally {
    await deletePrepayCases().catch(() => {});
    await ctx.close();
  }
}

// 出荷の機種を直したとき、補助対象台数と請求額がずれない（案件 #795・2026-12-27）。商品（BT・USB）が要るのでシミュレーターのあとに動かす
async function runSubsidyFollow(browser) {
  const role = "admin", S = "出荷・請求（機種を直す）";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  let answer = true;
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { dialogs.push(d.message()); (answer ? d.accept() : d.dismiss()).catch(() => {}); });
  const qty = (sku, n) => page.fill(`#shipItems .qty-input[data-sku="${sku}"]`, String(n));
  const open = async (id = SUBF.shipId) => {
    dialogs.length = 0;
    await page.locator(`.edit-ship[data-id="${id}"]`).first().click({ timeout: WAIT });
    await page.locator("#shipModal.open").waitFor({ state: "visible", timeout: WAIT });
  };
  const saved = () => page.locator("#shipModal.open").waitFor({ state: "detached", timeout: WAIT }).catch(() => { throw new Error(`保存されない: ${dialogs.join(" / ").slice(0, 120)}`); });
  const targets = async () => `${await page.inputValue("#shipSubsidyBt")}・${await page.inputValue("#shipSubsidyUsb")}`;
  let opened = false;
  try {
    await check(role, S, "USB 3台・64,000円の出荷を修正で開ける", async () => {
      await putSubsidyFollowShip();
      await login(ctx, page, USERS.admin);
      await page.goto(`${BASE}/supply.html?emu=1&tab=shipments&assignee=all`);
      await open();
      assert(await targets() === "0・3", `補助対象: ${await targets()}`);
      opened = true;
    });
    if (!opened) return;
    await check(role, S, "BT 3台に直すと補助対象も BT 3台になり、確認なしで 64,000円のまま保存される", async () => {
      await qty("cir315a-02", 0); await qty("cir415a-01", 3);
      assert(await targets() === "3・0", `補助対象: ${await targets()}`);
      assert((await textOf(page, "#shipSubsidyBreakdown")).includes(yen(64000)), "内訳の合計");
      await page.click("#saveShipBtn"); await saved();
      const d = await readSubsidyFollowShip();
      assert(d.total === SUBF.total && d.bt === 3 && d.usb === 0, JSON.stringify(d));
      assert(dialogs.length === 0, dialogs.join(" / ").slice(0, 160));
    });
    await check(role, S, "補助対象が商品と食い違うままだと保存できない", async () => {
      await open();
      await page.fill("#shipSubsidyBt", "0"); await page.fill("#shipSubsidyUsb", "3");
      await page.click("#saveShipBtn");
      await page.waitForFunction(() => !document.getElementById("saveShipBtn").disabled, null, { timeout: WAIT });
      assert(dialogs.length === 1 && dialogs[0].includes("補助対象台数が、商品の台数より多く"), dialogs.join(" / ").slice(0, 160));
      assert((await readSubsidyFollowShip()).total === SUBF.total, "保存されている");
      await page.fill("#shipSubsidyBt", "3"); await page.fill("#shipSubsidyUsb", "0");
    });
    await check(role, S, "追加の2台で請求額が変わると確認が出る。キャンセルで保存せず、OKで保存する", async () => {
      dialogs.length = 0; answer = false;
      await qty("cir415a-01", 5);
      await page.click("#saveShipBtn");
      await page.waitForFunction(() => !document.getElementById("saveShipBtn").disabled, null, { timeout: WAIT });
      assert(dialogs.length === 1 && dialogs[0].includes(`${yen(64000)} → ${yen(93000)}`) && dialogs[0].includes(`見積もりの合計: ${yen(64000)}`), dialogs.join(" / ").slice(0, 200));
      assert((await readSubsidyFollowShip()).total === SUBF.total, "キャンセルしたのに保存されている");
      answer = true; await page.click("#saveShipBtn"); await saved();
      assert((await readSubsidyFollowShip()).total === 93000, "OKで保存されない");
    });
    await check(role, S, "送付先だけの修正では、金額も台数も変わらず、確認も出ない", async () => {
      await open();
      await page.fill("#shipAddress", "東京都テスト区9-9-9");
      await page.click("#saveShipBtn"); await saved();
      const d = await readSubsidyFollowShip();
      assert(d.total === 93000 && d.bt === 3 && d.usb === 0 && d.address === "東京都テスト区9-9-9", JSON.stringify(d));
      assert(dialogs.length === 0, dialogs.join(" / ").slice(0, 160));
    });
    await check(role, S, "補助対象の合計が区分の上限（3台）を超えると保存できない", async () => {
      await open();
      await qty("cir415a-01", 3); await qty("cir315a-02", 3); await page.fill("#shipSubsidyUsb", "3");
      await page.click("#saveShipBtn");
      await page.waitForFunction(() => !document.getElementById("saveShipBtn").disabled, null, { timeout: WAIT });
      assert(dialogs.length === 1 && dialogs[0].includes("上限（3台）を超えています"), dialogs.join(" / ").slice(0, 160));
      await page.evaluate(() => document.getElementById("shipModal").classList.remove("open"));
    });
    await check(role, S, "伴走支援費なしの出荷は、住所だけ直しても区分が残り、台数を変えると金額が正しく出る", async () => {
      await open(SUBF.noAccId);
      await page.fill("#shipAddress", "東京都テスト区8-8-8");
      await page.click("#saveShipBtn"); await saved();
      let d = await readSubsidyFollowShip(SUBF.noAccId);
      assert(d.total === 43000 && d.plan === "houmon" && d.bt === 3, JSON.stringify(d));
      await open(SUBF.noAccId);
      await qty("cir415a-01", 2);
      await page.click("#saveShipBtn"); await saved();
      d = await readSubsidyFollowShip(SUBF.noAccId);
      assert(d.total === 29000 && d.bt === 2, JSON.stringify(d));
    });
    await check(role, S, "ページのエラー（pageerror・console.error）が0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  } finally {
    await deleteSubsidyFollowShip().catch(() => {});
    await ctx.close();
  }
}

// 「募集のご案内」（説明資料・2026-12-12 2-2e・ズレ一覧 N10・決定28）: 管理者だけ。シミュレーターのあとに動かす。
// 卸価格が読めないときは作らずに知らせ、読めるときは料金・送料設定の卸価格の表と、正本から計算した粗利が出る（「パススルー」は出ない）
async function runPartnerBrief(browser) {
  const role = "admin", S = "募集のご案内";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  const open = async () => {
    await page.goto(`${BASE}/partner-admin.html?emu=1`);
    await waitText(page, "#rows", [PARTNER.partnerName]);
  };
  const briefBtn = () => page.locator(`button.doc-b[data-email="${PARTNER.email}"]`);
  let opened = false;
  await check(role, S, "管理者がログインして認定パートナーの画面を開ける", async () => {
    await login(ctx, page, USERS.admin);
    await open();
    opened = true;
  });
  if (!opened) { await ctx.close(); return; }
  await check(role, S, "料金・送料設定の卸価格が無いときは、説明資料を作らずに知らせる", async () => {
    await briefBtn().click({ timeout: WAIT });
    await page.waitForTimeout(300);
    assert(dialogs.some((m) => m.includes("料金・送料設定の卸価格") && m.includes("説明資料を作れません")), `知らせ: ${dialogs.join(" / ").slice(0, 160)}`);
    assert(!(await page.locator("#docModal.open").count()), "説明資料のプレビューが開いた");
  });
  await check(role, S, "卸価格だけで担当・連絡先が設定に無いときは、説明資料を作らずに知らせる（2-6c）", async () => {
    await seedPartnerPricing();
    await open();
    dialogs.length = 0;
    await briefBtn().click({ timeout: WAIT });
    await page.waitForTimeout(300);
    assert(dialogs.some((m) => m.includes("説明資料を作れません") && m.includes("認定パートナー向け資料の担当")), `知らせ: ${dialogs.join(" / ").slice(0, 160)}`);
    assert(!(await page.locator("#docModal.open").count()), "説明資料のプレビューが開いた");
  });
  await check(role, S, "卸価格と連絡先を入れると、設定の卸価格の表と正本から計算した粗利・設定の連絡先が出る（パススルーは出ない）", async () => {
    await seedPartnerPricing({ contact: true });
    await open();
    await briefBtn().click({ timeout: WAIT });
    await page.locator("#docModal.open").waitFor({ state: "visible", timeout: WAIT });
    const txt = await textOf(page, "#docPreview");
    for (const arr of Object.values(BRIEF_PARTNER_PRICING)) for (const v of arr) assert(txt.includes(yen(v)), `卸価格 ${yen(v)} が無い`);
    for (const s of ["約 ¥34,000〜¥54,000", "約 ¥34,000〜¥46,000", "約 ¥30,000〜¥34,000"]) assert(txt.includes(s), `粗利 ${s} が無い`);
    for (const p of Object.values(EP.PLANS)) assert(txt.includes(p.label) && txt.includes(yen(p.limit)), `上限 ${p.label}`);
    assert(!/パススルー|7,520|3,490/.test(txt), "古い卸価格の1文が残っている");
    assert(txt.includes(`担当：${BRIEF_PARTNER_CONTACT.partnerContactName} ／ ${BRIEF_PARTNER_CONTACT.partnerContactEmail}`), "設定の担当・メールが無い");
    assert(!txt.includes("yoshinao-tsukuda@"), "個人のメールが出ている");
  });
  await check(role, S, "ページのエラー（pageerror・console.error）が0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  await ctx.close();
}

// 独り立ちバッジ（2026-12-13 2-4b・決定30・31・ズレ一覧 P3・P5・P6・R7）: 管理者（トレーナー名簿にいる）がバッジ台帳を開く。
// 付ける相手の候補は有効な練習生だけ。台帳にロールの列。付けるときの確認と、付けたあとの文言に「スタッフに変わる」が出る。
// ユーザー管理: 新しく作る人の既定は練習生、いまの人はいまのロール。一覧に「独り立ち」の列があり、付けた人は「済」。
// （UI テストのエミュレータでは Functions は動かないので、ロールが実際に変わることは scripts/test-badge-role-emu.mjs で見る）
async function runBadgeFlow(browser) {
  const role = "admin", S = "独り立ちバッジ";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  let opened = false;
  await check(role, S, "管理者がログインしてバッジ台帳を開ける", async () => {
    await login(ctx, page, USERS.admin);
    await page.goto(`${BASE}/badges.html?emu=1`);
    await page.locator(`#gUser option[value="${USERS.trainee.email}"]`).waitFor({ state: "attached", timeout: WAIT });
    opened = true;
  });
  if (!opened) { await ctx.close(); return; }
  await check(role, S, "付ける相手の候補は有効な練習生だけ（スタッフ・管理者・閲覧のみ・停止中は出ない）", async () => {
    const vals = await page.$$eval("#gUser option", (os) => os.map((o) => o.value).filter(Boolean));
    assert(vals.length === 1 && vals[0] === USERS.trainee.email, `候補: ${vals.join(",")}`);
  });
  await check(role, S, "台帳の表に「ロール」の列がある", async () => {
    const th = await page.$$eval("#main table thead th", (a) => a.map((x) => x.textContent.trim()));
    assert(th.includes("ロール"), `見出し: ${th.join(",")}`);
  });
  await check(role, S, "付けるときの確認と付けたあとの文言に「スタッフに変わる」が出る", async () => {
    await page.selectOption("#gUser", USERS.trainee.email);
    await page.selectOption("#gBasis", "discretion");
    await page.fill("#gReason", "UIテスト");
    await page.click("#grantBtn");
    await page.locator("#gRoleNote").waitFor({ state: "visible", timeout: WAIT });
    assert(dialogs.some((m) => m.includes(USERS.trainee.name) && m.includes("スタッフに変わります")), `確認: ${dialogs.join(" / ").slice(0, 160)}`);
    const note = await textOf(page, "#gRoleNote");
    assert(note.includes("スタッフ"), `付けたあと: ${note.slice(0, 120)}`);
    await page.waitForFunction((em) => [...document.querySelectorAll("#badgeBody tr")].some((tr) => tr.textContent.includes(em) && tr.textContent.includes("練習生")),
      USERS.trainee.email, { timeout: WAIT });
  });
  await check(role, S, "ユーザー管理: 新しく作る人の既定は練習生・いまの人はいまのロール・「独り立ち」の列に済", async () => {
    await page.goto(`${BASE}/users.html?emu=1`);
    await page.locator("#newUserBtn").waitFor({ state: "visible", timeout: WAIT });
    const th = await page.$$eval("#main table thead th", (a) => a.map((x) => x.textContent.trim()));
    assert(th.includes("独り立ち"), `見出し: ${th.join(",")}`);
    await page.click("#newUserBtn");
    assert((await page.inputValue("#uRole")) === "trainee", `新規の既定: ${await page.inputValue("#uRole")}`);
    await page.click("#cancelUserBtn");
    await page.locator(`.edit-u[data-email="${USERS.staff.email}"]`).click({ timeout: WAIT });
    assert((await page.inputValue("#uRole")) === "staff", `スタッフの編集: ${await page.inputValue("#uRole")}`);
    await page.click("#cancelUserBtn");
    await page.waitForFunction((em) => [...document.querySelectorAll("#usersBody tr")].some((tr) => tr.textContent.includes(em) && tr.textContent.includes("済")),
      USERS.trainee.email, { timeout: WAIT });
  });
  await check(role, S, "ページのエラー（pageerror・console.error）が0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  await ctx.close();
}

// 設定を読めなかったとき（2026-12-12 2-3・ズレ一覧 M6・決定29）: 設定の読み込みの部品（settings-load.js）を、
// いつも「読めなかった」を返すものに差し替えて、出荷・請求／料金・送料設定／請求書の印刷を開く（管理者）。
// 帯で知らせ、出荷・発注を作る操作は止まり、一覧は見られる。料金・送料設定は保存できない。請求書は出ない
async function runSettingsFailed(browser) {
  const role = "admin", S = "設定を読めないとき";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const real = fs.readFileSync(path.join(ADMIN, "js", "settings-load.js"), "utf8");
  const head = "export async function readSettings(read) {";
  const failing = real.replace(head, `${head} return { data: {}, error: "ui-test-unavailable" };`);
  await ctx.route("**/js/settings-load.js", (r) => r.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", body: failing }));
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  let opened = false;
  await check(role, S, "差し替えの準備ができ、管理者が出荷・請求を開ける", async () => {
    assert(failing !== real, "settings-load.js の readSettings の書き出しが変わった（テストの差し替えを直す）");
    await login(ctx, page, USERS.admin);
    await page.goto(`${BASE}/supply.html?emu=1`);
    opened = true;
  });
  if (!opened) { await ctx.close(); return; }
  await check(role, S, "出荷・請求: 画面の上に帯が出る（理由と「一覧は見られます」）", () =>
    waitText(page, "#settingsBanner", ["読み込めませんでした", "一覧は見られます", "ui-test-unavailable"]));
  await check(role, S, "出荷・請求: 一覧は見られる（出荷1件が出る）", () => waitText(page, "#shipBody", [OFFICES.A.officeName]));
  await check(role, S, "出荷・請求: 「新規出荷」を押すと止めて知らせ、出荷の入力は開かない", async () => {
    await page.click('button.tab[data-tab="shipments"]');
    const n = dialogs.length;
    await page.click("#newShipBtn", { timeout: WAIT });
    await page.waitForTimeout(300);
    assert(dialogs.slice(n).some((m) => m.includes("出荷の作成・直し") && m.includes("止めています")), `知らせ: ${dialogs.slice(n).join(" / ").slice(0, 160)}`);
    assert(!(await page.locator("#shipModal.open").count()), "出荷の入力が開いた");
  });
  await check(role, S, "出荷・請求: 「新規発注」を押すと止めて知らせ、発注の入力は開かない", async () => {
    await page.click('button.tab[data-tab="orders"]');
    const n = dialogs.length;
    await page.click("#newOrderBtn", { timeout: WAIT });
    await page.waitForTimeout(300);
    assert(dialogs.slice(n).some((m) => m.includes("発注の作成・編集") && m.includes("止めています")), `知らせ: ${dialogs.slice(n).join(" / ").slice(0, 160)}`);
    assert(!(await page.locator("#orderModal.open").count()), "発注の入力が開いた");
  });
  await check(role, S, "料金・送料設定: 保存と「確定値をセット」が押せず、赤い知らせが出る", async () => {
    await page.goto(`${BASE}/pricing.html?emu=1`);
    await waitText(page, "#settingsLoadError", ["読み込めませんでした", "料金・送料の保存", "ui-test-unavailable"]);
    assert(await page.locator("#saveBtn").isDisabled(), "保存が押せる");
    assert(await page.locator("#setStdBtn").isDisabled(), "確定値をセットが押せる");
  });
  await check(role, S, "請求書の印刷: 書類を出さず、止めたことを知らせる", async () => {
    await page.goto(`${BASE}/supply-print.html?type=invoice&id=${SHIPMENT.id}&emu=1`);
    await waitText(page, "#body", ["読み込めませんでした", "請求書の作成", "ui-test-unavailable"]);
    // 知らせの文そのものに「振込先」が入るので、中身は要素の数と「登録番号」「御中」で見る
    const t = await textOf(page, "#body");
    assert(await page.locator("#body > *").count() === 1 && await page.locator('#body > p[role="alert"]').count() === 1, "知らせ以外の要素がある");
    assert(!t.includes("登録番号") && !t.includes("御中"), "請求書の中身が出ている");
  });
  await check(role, S, "ページのエラー（pageerror）が0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  await ctx.close();
}


// 「やりとり」と返事待ち（2026-12-13 U10）: 種に足した5件の対応記録で、一覧・ホームの件数・案件詳細の印・「返事があった」「対応不要」・設定の日数を確かめる。
// 閲覧のみ→管理者→スタッフの順（スタッフが記録を書き換えるので、読むだけの確認を先に済ませる）。終わったら対応記録と設定を消す
async function runReplyWait(browser) {
  await putReplyWaitActivities();
  try {
    for (const roleKey of ["viewer", "admin", "staff"]) await runReplyWaitRole(browser, roleKey);
  } finally {
    await deleteReplyWaitData().catch(() => {});
  }
}
async function runReplyWaitRole(browser, role) {
  const S = "やりとり・返事待ち";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  const rowSel = "#exTable tbody tr";
  const homeRow = () => page.locator("#todoList .todo-row", { hasText: "返事待ち" });
  const rowCount = () => page.locator(rowSel).count();
  const waitRows = (n) => page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length === k, [rowSel, n], { timeout: WAIT })
    .catch(async () => { throw new Error(`行が ${n} にならない（いま ${await rowCount()}）: ${(await page.locator("#exNote").innerText().catch(() => "")).slice(0, 80)}`); });
  let opened = false;
  await check(role, S, "ログインして「やりとり」を開ける（全員分・5件）", async () => {
    await login(ctx, page, USERS[role]);
    await page.goto(`${BASE}/exchanges.html?emu=1&assignee=all`);
    await waitRows(5);
    opened = true;
  });
  if (!opened) { await ctx.close(); return; }
  await check(role, S, "メニュー「調べる」に「やりとり（返事待ち）」があり、この画面で強調される", async () => {
    const active = (await page.locator("#nav .nav-item.active").allInnerTexts()).map((x) => x.trim());
    assert(active.length === 1 && active[0].includes("やりとり"), `強調: ${active.join("|")}`);
  });
  await check(role, S, "返事待ちの印は3件（案件が進んだものと印なしには出ない）・日数が出る", async () => {
    assert((await page.locator('[data-reply-badge="waiting"]').count()) === 3, "返事待ちの印が3件でない");
    const t = await textOf(page, `tr[data-act-id="${REPLYW.w1}"]`);
    assert(t.includes("返事待ち（5日）") && t.includes(OFFICES.A.officeName) && t.includes(REPLYW.subjects.w1) && t.includes("メール送信"), `w1: ${t.replace(/\s+/g, " ").slice(0, 120)}`);
    assert((await page.locator(`tr[data-act-id="${REPLYW.adv}"]`).getAttribute("data-reply-status")) === "advanced", "案件が進んだ記録が advanced でない");
    assert((await page.locator(`tr[data-act-id="${REPLYW.n1}"] [data-reply-badge]`).count()) === 0, "印なしに印が出ている");
  });
  await check(role, S, "「返事待ちだけ」で3件・期間の欄は止まる・外すと5件に戻る", async () => {
    await page.check("#waitingOnly");
    await waitRows(3);
    assert(await page.locator("#periodFilter").isDisabled(), "期間が止まっていない");
    await page.uncheck("#waitingOnly");
    await waitRows(5);
    await page.selectOption("#typeFilter", "phone_out");
    await waitRows(1);
    await page.selectOption("#typeFilter", "");
    await waitRows(5);
  });
  await check(role, S, "担当の絞り込み: 自分の分は、スタッフが担当なのでスタッフだけ5件・閲覧のみ・管理者は0件", async () => {
    await page.selectOption("#assigneeFilter", "__me");
    await waitRows(role === "staff" ? 5 : 0);
    await page.selectOption("#assigneeFilter", "");
    await waitRows(5);
  });
  if (role === "viewer") {
    await check(role, S, "閲覧のみ: 「返事があった」「対応不要にする」のボタンが無い・絞り込みは使える・ほかの欄は止まる", async () => {
      assert((await page.locator("[data-reply-act]").count()) === 0, "ボタンが出ている");
      await expectUsableAll(page, "#assigneeFilter, #periodFilter, #typeFilter, #waitingOnly");
      assert((await page.locator("#exTable [data-viewer-lock]").count()) === 0, "表の中に押せるボタンがある");
    });
    await check(role, S, "ホーム: 「返事待ち」の行（自分の分は なし・全員分は2件）", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await homeRow().waitFor({ timeout: WAIT });
      await waitText(page, "#todoList", ["返事待ち"]);
      await page.waitForFunction(() => (document.querySelector("#todoList")?.innerText || "").includes("返事待ち"), null, { timeout: WAIT });
      const txt = async () => (await homeRow().first().innerText()).replace(/\s+/g, " ");
      await page.waitForFunction(() => { const r = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("返事待ち")); return r && r.innerText.includes("なし"); }, null, { timeout: WAIT }).catch(() => { throw new Error("自分の分が「なし」にならない"); });
      assert((await homeRow().first().locator("a.todo-open").getAttribute("href")) === "/exchanges.html?waiting=1&minDays=3&assignee=me", "リンク（自分の分）");
      await page.selectOption("#assigneeFilter", "");
      await page.waitForFunction(() => { const r = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("返事待ち")); return r && r.innerText.includes("2件"); }, null, { timeout: WAIT }).catch(async () => { throw new Error(`全員分が2件にならない: ${await txt()}`); });
      assert((await homeRow().first().locator("a.todo-open").getAttribute("href")) === "/exchanges.html?waiting=1&minDays=3&assignee=all", "リンク（全員分）");
    });
    await check(role, S, "案件詳細: 時間線に「返事待ち（N日）」の印が出て、ボタンは出ない", async () => {
      await page.goto(`${BASE}/case-detail.html?id=${CASES.A.id}&emu=1`);
      await page.locator(`#timelineEl [data-act-id="${REPLYW.w1}"]`).waitFor({ timeout: WAIT });
      const t = await textOf(page, `#timelineEl [data-act-id="${REPLYW.w1}"]`);
      assert(t.includes("返事待ち（5日）"), `w1: ${t.replace(/\s+/g, " ").slice(0, 100)}`);
      assert((await page.locator("#timelineEl [data-reply-act]").count()) === 0, "ボタンが出ている");
    });
  }
  if (role === "staff") {
    await check(role, S, "ホーム: 「返事待ち」の行は自分の分で2件（既定3日を過ぎた2件だけ・1日前と進んだものは数えない）・全員分も2件", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await page.waitForFunction(() => { const r = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("返事待ち")); return r && r.innerText.includes("2件"); }, null, { timeout: WAIT })
        .catch(() => { throw new Error("自分の分が2件にならない"); });
      const hrefMe = await homeRow().first().locator("a.todo-open").getAttribute("href");
      assert(/^\/exchanges\.html\?waiting=1&minDays=\d+&assignee=me$/.test(hrefMe), `リンク（自分の分）: ${hrefMe}`); // 日数は設定の値（管理者の確認で 5 に変わっていることがある）
      await page.selectOption("#assigneeFilter", "");
      await page.waitForFunction(() => { const r = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("返事待ち")); return r && r.innerText.includes("2件"); }, null, { timeout: WAIT });
      await page.selectOption("#assigneeFilter", "__me");
    });
    await check(role, S, "ホームの「開く」から、返事待ち・3日以上・自分の分で「やりとり」が開く（件数がホームと同じ2件）", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await homeRow().first().locator("a.todo-open").click({ timeout: WAIT });
      await page.waitForURL(/\/exchanges/, { timeout: WAIT });
      await waitRows(2); // 画面が読み込まれてから確かめる（3日以上＝w1・w2。1日前の w3 は出ない）
      assert((await page.locator("#waitingOnly").isChecked()), "「返事待ちだけ」が入っていない");
      assert((await page.locator("#assigneeFilter").inputValue()) === "__me", "担当が自分でない");
    });
    await check(role, S, "案件詳細: 時間線に「返事待ち（N日）」の印とボタン2つ（返事待ちの行だけ）・「返事を待つ」は発信の種類だけで出る", async () => {
      await page.goto(`${BASE}/case-detail.html?id=${CASES.A.id}&emu=1`);
      await page.locator(`#timelineEl [data-act-id="${REPLYW.w1}"]`).waitFor({ timeout: WAIT });
      const t = await textOf(page, `#timelineEl [data-act-id="${REPLYW.w1}"]`);
      assert(t.includes("返事待ち（5日）") && t.includes("返事があった") && t.includes("対応不要にする"), `w1: ${t.replace(/\s+/g, " ").slice(0, 120)}`);
      assert((await page.locator(`#timelineEl [data-act-id="${REPLYW.n1}"] [data-reply-act]`).count()) === 0, "印なしにボタンが出ている");
      assert((await page.locator(`#timelineEl [data-act-id="${REPLYW.adv}"] [data-reply-act]`).count()) === 0, "進んだ記録にボタンが出ている");
      await page.selectOption("#activityType", "email_out");
      assert(await page.locator("#awaitReplyRow").isVisible(), "メール送信で「返事を待つ」が出ない");
      assert(!(await page.locator("#activityAwaitReply").isChecked()), "最初からチェックされている");
      await page.selectOption("#activityType", "phone_out");
      assert(await page.locator("#awaitReplyRow").isVisible(), "電話発信で「返事を待つ」が出ない");
      await page.selectOption("#activityType", "phone_in");
      assert(!(await page.locator("#awaitReplyRow").isVisible()), "電話着信で「返事を待つ」が出ている");
    });
    await check(role, S, "「返事があった」の窓: 開くと中にフォーカスが入り、Esc で閉じて押したボタンに戻る（記録は変わらない）", async () => {
      await page.goto(`${BASE}/exchanges.html?emu=1&assignee=all&waiting=1`);
      await page.locator(`tr[data-act-id="${REPLYW.w1}"]`).waitFor({ timeout: WAIT });
      const before = (await readActivities()).length;
      const trigger = page.locator(`tr[data-act-id="${REPLYW.w1}"] [data-reply-act="replied"]`);
      await trigger.focus();
      await trigger.click({ timeout: WAIT });
      await page.locator("#replyModal.open").waitFor({ timeout: WAIT });
      assert(await page.evaluate(() => !!document.activeElement?.closest("#replyModal")), "窓の中にフォーカスが入っていない");
      for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); assert(await page.evaluate(() => !!document.activeElement?.closest("#replyModal")), `Tab で窓の外に出た（${i + 1}回目）`); }
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector("#replyModal.open"), null, { timeout: WAIT });
      assert(await page.evaluate((id) => document.activeElement?.getAttribute("data-reply-id") === id && document.activeElement?.getAttribute("data-reply-act") === "replied", REPLYW.w1), "閉じたあと、押したボタンにフォーカスが戻っていない");
      assert((await readActivities()).length === before, "Esc で記録が増えた");
    });
    await check(role, S, "「返事があった」: 窓で電話（着信）とメモを選ぶと、返事の記録が1件増え、元の記録は返事ありで外れる", async () => {
      await page.goto(`${BASE}/exchanges.html?emu=1&assignee=all&waiting=1`);
      await page.locator(`tr[data-act-id="${REPLYW.w1}"]`).waitFor({ timeout: WAIT });
      const before = (await readActivities()).length;
      await page.locator(`tr[data-act-id="${REPLYW.w1}"] [data-reply-act="replied"]`).click({ timeout: WAIT });
      await page.locator("#replyModal.open").waitFor({ timeout: WAIT });
      assert((await page.locator('input[name="replyChoice"]:checked').inputValue()) === "email_in", "既定がメール受信でない");
      assert((await page.locator('input[name="replyChoice"]').count()) === 3, "選択肢が3つでない");
      await page.check('input[name="replyChoice"][value="phone_in"]');
      await page.fill("#replyNote", "UIテスト: 来週で調整");
      await page.click("#replyOk");
      await page.waitForFunction((id) => !document.querySelector(`tr[data-act-id="${id}"]`), REPLYW.w1, { timeout: WAIT });
      const all = await readActivities();
      assert(all.length === before + 1, `記録が1件増えていない（${before}→${all.length}）`);
      const orig = all.find((a) => a.id === REPLYW.w1), reply = all.find((a) => a.replyToActivityId === REPLYW.w1);
      assert(orig && orig.replyState === "replied", `元の記録: ${JSON.stringify(orig)}`);
      assert(reply && reply.type === "phone_in" && reply.body.includes("UIテスト: 来週で調整") && reply.caseId === CASES.A.id, `返事の記録: ${JSON.stringify(reply)}`);
    });
    await check(role, S, "「対応不要にする」: 確認のあと、記録は残り、印だけが外れる", async () => {
      await page.goto(`${BASE}/exchanges.html?emu=1&assignee=all&waiting=1`);
      await page.locator(`tr[data-act-id="${REPLYW.w2}"]`).waitFor({ timeout: WAIT });
      const before = (await readActivities()).length, n = dialogs.length;
      await page.locator(`tr[data-act-id="${REPLYW.w2}"] [data-reply-act="closed"]`).click({ timeout: WAIT });
      await page.waitForFunction((id) => !document.querySelector(`tr[data-act-id="${id}"]`), REPLYW.w2, { timeout: WAIT });
      assert(dialogs.slice(n).some((m) => m.includes("対応不要")), `確認が出ていない: ${dialogs.slice(n).join("/").slice(0, 80)}`);
      const all = await readActivities();
      assert(all.length === before, "対応不要で記録が増減した");
      assert(all.find((a) => a.id === REPLYW.w2)?.replyState === "closed", "closed になっていない");
      // 期間の絞り込みでは「対応不要」の印で出る
      await page.uncheck("#waitingOnly");
      await page.locator(`tr[data-act-id="${REPLYW.w2}"][data-reply-status="closed"]`).waitFor({ timeout: WAIT });
    });
    await check(role, S, "ホーム: 返事待ちの行は、2件とも外れたので「なし」", async () => {
      await page.goto(`${BASE}/dashboard.html?emu=1`);
      await page.waitForFunction(() => { const r = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("返事待ち")); return r && r.innerText.includes("なし"); }, null, { timeout: WAIT });
    });
    await check(role, S, "案件詳細: 「返事を待つ」にチェックして記録すると、印つきで残り、古い返事待ちは閉じる（同じ案件に印は1つ）", async () => {
      await page.goto(`${BASE}/case-detail.html?id=${CASES.A.id}&emu=1`);
      await page.locator("#activityType").waitFor({ timeout: WAIT });
      await page.selectOption("#activityType", "email_out");
      await page.fill("#activityBody", "UIテスト: 返事を待つ記録");
      await page.check("#activityAwaitReply");
      await page.getByRole("button", { name: "対応記録を追加" }).click({ timeout: WAIT });
      await page.waitForFunction(() => document.getElementById("timelineEl").innerText.includes("UIテスト: 返事を待つ記録"), null, { timeout: WAIT });
      await page.waitForFunction(() => document.querySelectorAll('#timelineEl [data-reply-badge="waiting"]').length === 1, null, { timeout: WAIT }); // 同じ案件の古い返事待ち（w3）は閉じたので、待ちは新しい1件だけ
      // 画面は書き込みの前に手元の表示を先に変えることがあるので、エミュレータに古い印の閉じが届くまで待ってから確かめる（CI で偶発失敗していた）
      let acts = [];
      const until = Date.now() + WAIT;
      do {
        acts = await readActivities();
        const m0 = acts.find((a) => a.body.includes("UIテスト: 返事を待つ記録"));
        if (m0 && acts.find((a) => a.id === REPLYW.w3)?.replyState === "closed") break;
        await new Promise((r) => setTimeout(r, 200));
      } while (Date.now() < until);
      const mine = acts.find((a) => a.body.includes("UIテスト: 返事を待つ記録"));
      assert(mine && mine.awaitReply && mine.replyState === "waiting" && mine.type === "email_out", `書かれた記録: ${JSON.stringify(mine)}`);
      const w3 = acts.find((a) => a.id === REPLYW.w3);
      assert(w3 && w3.replyState === "closed" && w3.closedReason === "superseded" && w3.supersededBy === mine.id, `古い印が閉じていない: ${JSON.stringify(w3)}`);
      assert((await readActivities()).find((a) => a.id === REPLYW.n1)?.replyState !== "closed", "印のない記録まで閉じた");
      await page.waitForFunction(() => !document.getElementById("activityAwaitReply").checked, null, { timeout: WAIT }).catch(() => { throw new Error("記録のあとチェックが残っている"); });
      // チェックなしの記録には印が付かない
      await page.fill("#activityBody", "UIテスト: 待たない記録");
      await page.getByRole("button", { name: "対応記録を追加" }).click({ timeout: WAIT });
      await page.waitForFunction(() => document.getElementById("timelineEl").innerText.includes("UIテスト: 待たない記録"), null, { timeout: WAIT });
      const plain = (await readActivities()).find((a) => a.body.includes("UIテスト: 待たない記録"));
      assert(plain && !plain.awaitReply && plain.replyState === "", `印なしの記録: ${JSON.stringify(plain)}`);
    });
    await check(role, S, "案件が見つからない記録: 一覧に出るがボタンは出ず、「案件が見つかりません」と出る", async () => {
      await putMissingCaseReply();
      await page.goto(`${BASE}/exchanges.html?emu=1&assignee=all&waiting=1`);
      const row = page.locator(`tr[data-act-id="${MISSING_CASE_ACT}"]`);
      await row.waitFor({ timeout: WAIT });
      assert((await row.locator("[data-reply-act]").count()) === 0, "ボタンが出ている");
      assert((await row.innerText()).includes("案件が見つかりません"), "「案件が見つかりません」が出ていない");
    });
    await check(role, S, "まとめ見積もりの返事待ち: 一覧は1行（法人名・まとめ2事業所）。「返事があった」で事業所を選ぶと、まとめの2件が一度に外れ、返事の記録は選んだ事業所に1件だけ入る", async () => {
      await putGroupReplyMarks("ui-grp-x", { a: "ui-act-gx-a", b: "ui-act-gx-b" });
      await page.goto(`${BASE}/exchanges.html?emu=1&assignee=all&waiting=1`);
      const row = page.locator('tr[data-group-id="ui-grp-x"]');
      await row.waitFor({ timeout: WAIT });
      assert((await row.count()) === 1, "まとめが1行になっていない");
      assert((await row.innerText()).includes("まとめ 2事業所"), `行: ${(await row.innerText()).replace(/\s+/g, " ").slice(0, 80)}`);
      assert((await page.locator("tr[data-act-id=ui-act-gx-b], tr[data-act-id=ui-act-gx-a]").count()) === 1, "まとめの記録が畳まれていない");
      await row.locator('[data-reply-act="replied"]').click({ timeout: WAIT });
      await page.locator("#replyModal.open").waitFor({ timeout: WAIT });
      assert((await page.locator("#replyGroupNote").innerText()).includes("同じまとめの2事業所の返事待ちも外れます"), "まとめの注記が出ていない");
      assert((await page.locator("#replyCase option").count()) === 2, "事業所の選択肢が2つでない");
      await page.selectOption("#replyCase", CASES.B.id);
      await page.fill("#replyNote", "UIテスト: まとめの返事");
      await page.click("#replyOk");
      await page.waitForFunction(() => !document.querySelector('tr[data-group-id="ui-grp-x"][data-reply-status="waiting"]'), null, { timeout: WAIT });
      const all = await readActivities();
      assert(all.find((a) => a.id === "ui-act-gx-a")?.replyState === "replied" && all.find((a) => a.id === "ui-act-gx-b")?.replyState === "replied", "まとめの2件が両方 replied でない");
      const reps = all.filter((a) => a.body.includes("UIテスト: まとめの返事"));
      assert(reps.length === 1 && reps[0].caseId === CASES.B.id && reps[0].body.includes("まとめ（2事業所）の返事"), `返事の記録: ${JSON.stringify(reps)}`);
    });
    await check(role, S, "案件詳細: まとめの印の「対応不要にする」は、同じまとめの事業所の分も外し、確認の文に事業所数が出る", async () => {
      await putGroupReplyMarks("ui-grp-y", { a: "ui-act-gy-a", b: "ui-act-gy-b" });
      const n = dialogs.length;
      await page.goto(`${BASE}/case-detail.html?id=${CASES.A.id}&emu=1`);
      const btn = page.locator('#timelineEl [data-act-id="ui-act-gy-a"] [data-reply-act="closed"]');
      await btn.waitFor({ timeout: WAIT });
      await btn.click({ timeout: WAIT });
      await page.waitForFunction(() => !document.querySelector('#timelineEl [data-act-id="ui-act-gy-a"] [data-reply-act]'), null, { timeout: WAIT });
      assert(dialogs.slice(n).some((m) => m.includes("同じまとめの2事業所の返事待ちも外れます")), `確認の文: ${dialogs.slice(n).join("/").slice(0, 100)}`);
      // 画面は書き込みの前に手元の表示を先に変える（ボタンが消える）ので、エミュレータに届くまで待ってから確かめる
      let all = [];
      const until = Date.now() + WAIT;
      do {
        all = await readActivities();
        if (all.find((a) => a.id === "ui-act-gy-a")?.replyState === "closed" && all.find((a) => a.id === "ui-act-gy-b")?.replyState === "closed") break;
        await new Promise((r) => setTimeout(r, 200));
      } while (Date.now() < until);
      assert(all.find((a) => a.id === "ui-act-gy-a")?.replyState === "closed" && all.find((a) => a.id === "ui-act-gy-b")?.replyState === "closed", "まとめの2件が両方 closed でない");
    });
  }
  if (role === "admin") {
    await check(role, S, "設定: 「返事待ちをホームに出すまでの日数」の欄が既定3で出る", async () => {
      await page.goto(`${BASE}/settings.html?emu=1`);
      await page.locator("#replyWaitDays").waitFor({ timeout: WAIT });
      assert((await page.inputValue("#replyWaitDays")) === "3", `既定: ${await page.inputValue("#replyWaitDays")}`);
    });
    await check(role, S, "設定: 0・31・小数・空は保存できず（理由が出る）、5 は保存できる", async () => {
      for (const bad of ["0", "31", "1.5", ""]) {
        await page.fill("#replyWaitDays", bad);
        await page.click("#saveBtn");
        await waitText(page, "#saveStatus", ["保存できません", "1"]);
        assert((await readReplyWaitDays()) === null, `不正な値 "${bad}" が保存された`);
      }
      // 振り分け担当が空の行があると設定全体が保存できない（2026-12-14 必須化）。先に空の行を埋める
      await page.click("#triageBulkBtn");
      const rwBp = page.locator('#triageBulk .triage-picker');
      await rwBp.waitFor({ timeout: WAIT });
      await rwBp.locator(`input.triage-pick[value="${USERS.admin.email}"]`).check();
      await rwBp.locator(".triage-ok").click();
      await page.waitForFunction(() => document.querySelectorAll("#triageList .triage-row-bad").length === 0, null, { timeout: WAIT });
      await page.fill("#replyWaitDays", "5");
      await page.click("#saveBtn");
      await page.waitForFunction(() => !(document.getElementById("saveStatus")?.innerText || "").includes("保存できません"), null, { timeout: WAIT });
      const t0 = Date.now();
      while ((await readReplyWaitDays()) !== 5) { if (Date.now() - t0 > WAIT) throw new Error(`保存されない: ${await readReplyWaitDays()}`); await page.waitForTimeout(200); }
    });
  }
  await check(role, S, "ボタン以外の知らせ（alert・confirm）が出ていない・ページのエラーが0件", () => {
    const stray = dialogs.filter((m) => !m.includes("対応不要"));
    assert(stray.length === 0, `想定外の知らせ: ${stray.join(" / ").slice(0, 120)}`);
    assert(errs.length === 0, errs.join(" / ").slice(0, 160));
  });
  await ctx.close();
}


// 「伴走実績・報酬」（2026-12-14 第3段・第4段）: Callable（getRewardReport・closeRewardMonth・reopenRewardMonth）は Functions のエミュレータを動かさず、
// 画面の読み方・書き方の確認のために差し替える（本物の数え方・権限は scripts/test-reward-emu.mjs が確かめる）。
// 管理者は表・CSV・締める・単価、スタッフ・閲覧のみは自分の分だけで締めるボタンも単価も無いことを確かめる。練習モードでは代役が動き、画面が壊れない
const RW = {
  month: "2026-11", next: "2026-12",
  L: (id, no, user, role, amount) => ({ caseId: id, caseNumber: no, officeName: `事業所${no}`, serviceType: "訪問介護", invoiceNo: `INV-${no}`, userId: user, userName: user, role, amount, month: "2026-11" }),
};
function rwFixture(scope, state) {
  const sa = "uitest-staff@tadakayo.jp", tr = "triage@example.com", ot = "other@example.com";
  const all = [
    { userId: sa, userName: "テスト職員", count: 1, total: 15000, lines: [RW.L("rw1", 101, sa, "performer", 15000)] },
    { userId: tr, userName: "振り分けの人", count: 1, total: 1000, lines: [RW.L("rw1", 101, tr, "triage", 1000)] },
    { userId: ot, userName: "トレーナーの人", count: 1, total: 15000, lines: [RW.L("rw2", 102, ot, "trainer", 15000)] },
  ];
  const people = scope === "all" ? all : all.slice(0, 1);
  const ojt = scope === "all" ? [{ userId: "t1@example.com", userName: "練習生一", month: { [RW.month]: 1 }, cumulative: 1, over: false }, { userId: "t2@example.com", userName: "練習生二", month: { [RW.month]: 2 }, cumulative: 4, over: true }] : [];
  const almost = [{ caseId: "rw3", caseNumber: 103, officeName: "事業所103", reason: "no-invoice" }, { caseId: "rw4", caseNumber: 104, officeName: "事業所104", reason: "no-record" }];
  const totals = { count: people.reduce((a, x) => a + x.count, 0), total: people.reduce((a, x) => a + x.total, 0), people: people.length };
  return (month) => ({
    ok: true, month, scope, viewer: sa, rates: scope === "all" ? { performer: 15000, trainee: 5000, triage: 1000 } : null,
    report: { people, ojt, almost, totals },
    closing: state.closed && month === RW.month ? { closedAt: "2026-12-02T01:15:00.000Z", closedBy: "uitest-admin@tadakayo.jp", closedByName: "テスト管理者" } : null,
    diffs: month === RW.next && state.closed ? [{ month: RW.month, lines: [
      { kind: "added", fromMonth: RW.month, caseId: "rw5", caseNumber: 105, officeName: "事業所105", userId: sa, userName: "テスト職員", role: "performer", amount: 15000, month: RW.month, invoiceNo: "" },
      { kind: "removed", fromMonth: RW.month, caseId: "rw1", caseNumber: 101, officeName: "事業所101", userId: tr, userName: "振り分けの人", role: "triage", amount: 1000, month: RW.month, invoiceNo: "", movedTo: RW.next }] }] : [],
    closedMonths: state.closed ? [RW.month] : [], generatedAt: "2026-12-14T00:00:00.000Z",
  });
}
// 請求の状況（2027-01-01・getRewardClaims）: 未請求1件・別の人が請求済みの未請求1件・請求済み1件。スタッフ・閲覧のみは自分の分だけ
function rwClaims(role, state) {
  const R = (no, user, name, x = {}) => ({ key: `rw${no}__${user}__support`, caseId: `rw${no}`, caseNumber: no, officeName: `事業所${no}`, serviceType: "訪問介護", userId: user, userName: name, slot: "support", roles: ["performer"],
    recordDate: "2026-11-05", invoiceDate: "2026-11-10", month: "2026-11", reason: null, due: 15000, claims: [], claimed: 0, state: "unclaimed", conflict: false, ...x });
  const C = (id, month) => ({ id, month, amount: 15000, source: "crm", note: "", claimedByName: "", claimedAt: null, paidDate: month === "2026-11" ? state.paidDate || "" : "" });
  const sa = "uitest-staff@tadakayo.jp", ot = "other@example.com";
  const rows = [R(201, sa, "テスト職員"), R(202, ot, "トレーナーの人", { conflict: true }), R(203, sa, "テスト職員", { state: "claimed", claimed: 15000, claims: [C("rw203c", "2026-11")] })];
  for (const x of rows) if (state.claimed.includes(x.key)) Object.assign(x, { state: "claimed", claimed: 15000, claims: [C(x.key, "2026-12")] });
  return { ok: true, scope: role === "admin" ? "all" : "self", canClaim: role !== "viewer", rows: role === "admin" ? rows : rows.filter((x) => x.userId === sa), closedMonths: state.closed ? [RW.month] : [], nowMonth: "2026-12" };
}
async function rwStub(page, role, state) {
  const h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
  const j = (b) => ({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify(b) });
  const build = rwFixture(role === "admin" ? "all" : "self", state);
  await page.route(/\/(getRewardReport|closeRewardMonth|reopenRewardMonth|getRewardClaims|markRewardClaimed|cancelRewardClaim|markRewardPaid|undoRewardPaid)(\?|$)/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: h });
    const name = /\/(getRewardReport|closeRewardMonth|reopenRewardMonth|getRewardClaims|markRewardClaimed|cancelRewardClaim|markRewardPaid|undoRewardPaid)/.exec(req.url())[1];
    const data = JSON.parse(req.postData() || "{}").data || {};
    state.calls.push({ name, data });
    if (name === "getRewardReport") return route.fulfill(j({ result: build(data.month) }));
    if (name === "getRewardClaims") return route.fulfill(j({ result: rwClaims(role, state) }));
    if (name === "markRewardClaimed") { state.claimed.push(...data.items); return route.fulfill(j({ result: { ok: true } })); }
    if (name === "cancelRewardClaim" && role === "admin") { state.claimed = state.claimed.filter((k) => k !== data.claimId); return route.fulfill(j({ result: { ok: true } })); }
    if (role !== "admin") return route.fulfill(j({ error: { status: "PERMISSION_DENIED", message: "この操作は管理者だけができます" } }));
    if (name === "markRewardPaid") { state.paidDate = data.paidDate; return route.fulfill(j({ result: { ok: true } })); }
    if (name === "undoRewardPaid") { state.paidDate = ""; return route.fulfill(j({ result: { ok: true } })); }
    state.closed = name === "closeRewardMonth";
    return route.fulfill(j({ result: { ok: true, month: data.month } }));
  });
}
async function runRewards(browser) {
  for (const role of ["admin", "staff", "viewer"]) await runRewardsRole(browser, role);
  await runRewardsPractice(browser);
}
async function runRewardsRole(browser, role) {
  const S = "伴走実績・報酬";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo", acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_|net::/.test(m.text())) errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  const state = { closed: false, calls: [], claimed: [] };
  await rwStub(page, role, state);
  const url = (m = RW.month) => `${BASE}/rewards.html?emu=1&month=${m}`;
  const bodyText = () => textOf(page, "#bodyEl");
  let opened = false;
  await check(role, S, "ログインして「伴走実績・報酬」を開ける", async () => {
    await login(ctx, page, USERS[role]);
    await page.goto(url());
    await page.locator("#bodyEl").waitFor({ state: "visible", timeout: WAIT });
    opened = true;
  });
  if (!opened) { await ctx.close(); return; }
  await check(role, S, "メニュー「調べる」に「伴走実績・報酬」があり、この画面で強調される。画面の一番上に数え方の説明", async () => {
    const active = (await page.locator("#nav .nav-item.active").allInnerTexts()).map((x) => x.trim());
    assert(active.length === 1 && active[0].includes("伴走実績・報酬"), `強調: ${active.join("|")}`);
    assert((await textOf(page, "#rwIntro")).includes("記録と請求書の両方がそろった件を、遅いほうの月で数えます"), "説明が無い");
    assert((await page.locator("#monthSel").inputValue()) === RW.month, "月の既定");
  });
  await check(role, S, "請求の状況: 月ごとの請求数・未請求の一覧が出る。スタッフは自分の分だけ・閲覧のみは請求できない・取り消すボタンは管理者だけ", async () => {
    await page.locator("#rcRows").waitFor({ state: "visible", timeout: WAIT });
    assert((await textOf(page, '#rcMonths tr[data-claim-month="2026-11"]')).includes("1件"), "11月の請求数");
    assert((await page.locator("#rcRows tr[data-claim-key]").count()) === (role === "admin" ? 2 : 1), "未請求の行の数");
    if (role !== "admin") assert(!(await textOf(page, "#claimCard")).includes("トレーナーの人"), "ほかの人の名前");
    assert((await page.locator("[data-rc-pick]").count()) === { admin: 2, staff: 1, viewer: 0 }[role], "選べる行の数");
    await page.selectOption("#rcState", "claimed");
    assert((await page.locator("#rcRows tr[data-claim-key]").count()) === 1 && (await page.locator("[data-rc-pick]").count()) === 0, "請求済みはロックされる（選べない）");
    assert((await page.locator("[data-rc-cancel]").count()) === (role === "admin" ? 1 : 0), "取り消すボタン");
    await page.selectOption("#rcState", "unclaimed");
  });
  if (role !== "viewer") await check(role, S, "請求済みにする: まとめて選ぶと「別の人が請求済み」は入らない・確認の窓 → 月つきで渡る → 一覧が請求済みになる", async () => {
    const key = "rw201__uitest-staff@tadakayo.jp__support", n = dialogs.length;
    await page.check("#rcAll");
    assert((await page.locator("[data-rc-pick]:checked").count()) === 1 && (await textOf(page, "#rcMarkText")).includes("1件（¥15,000）"), await textOf(page, "#rcMarkText"));
    await page.selectOption("#rcClaimMonth", "2026-12");
    await page.click("#rcMark");
    await page.locator('#rcMonths tr[data-claim-month="2026-12"]').waitFor({ state: "visible", timeout: WAIT });
    const c = state.calls.filter((x) => x.name === "markRewardClaimed");
    assert(c.length === 1 && c[0].data.month === "2026-12" && c[0].data.items.join() === key && dialogs.length === n + 1, JSON.stringify(c));
    if (role === "staff") { dialogs.pop(); return; } // スタッフの確認の窓はこの1回だけ（下の「管理者の操作のときだけ」から除く）
    await page.selectOption("#rcState", "claimed");
    await page.click(`[data-rc-cancel="${key}"]`);
    await page.click("#rcCancelBtn");
    await waitText(page, "#toast", ["理由"]);
    assert(!state.calls.some((x) => x.name === "cancelRewardClaim"), "理由なしで取り消した");
    await page.fill("#rcReason", "月の間違い");
    await page.click("#rcCancelBtn");
    await page.locator('#rcMonths tr[data-claim-month="2026-12"]').waitFor({ state: "detached", timeout: WAIT });
    assert(state.calls.find((x) => x.name === "cancelRewardClaim").data.reason === "月の間違い", "理由が渡らない");
  });
  await check(role, S, "支払いの欄: 月ごとの表に「まだ」。付けるボタンは管理者だけ", async () => {
    const t = await textOf(page, '#rcMonths tr[data-claim-month="2026-11"]');
    assert(t.includes("まだ") && (await page.locator("[data-rc-paid]").count()) === (role === "admin" ? 1 : 0), t);
  });
  if (role === "admin") await check(role, S, "支払い済みにする: 日付なしは止まる → 件数・金額つきで渡る → 月と案件に「支払い済み」・請求は取り消せない → 理由つきで取り消すと戻る", async () => {
    const calls = (n) => state.calls.filter((x) => x.name === n);
    await page.click('[data-rc-paid="mark"]');
    await page.click("#rcPaidBtn");
    await waitText(page, "#toast", ["支払った日"]);
    assert(!calls("markRewardPaid").length, "日付なしで渡った");
    await page.fill("#rcPaidDate", "2026-12-25");
    await page.click("#rcPaidBtn");
    await waitText(page, "#rcMonths", ["支払い済み", "2026/12/25"]);
    const d = calls("markRewardPaid")[0].data;
    assert(d.month === "2026-11" && d.userId === "" && d.count === 1 && d.total > 0 && d.paidDate === "2026-12-25", JSON.stringify(d));
    await page.selectOption("#rcState", "paid");
    assert((await page.locator("[data-rc-paid-date]").count()) === 1 && (await page.locator("[data-rc-cancel]").count()) === 0, "案件ごとの表示");
    await page.click('[data-rc-paid="undo"]');
    await page.fill("#rcPaidReason", "日付の間違い");
    await page.click("#rcPaidBtn");
    await page.locator('[data-rc-paid="mark"]').waitFor({ state: "visible", timeout: WAIT });
    assert(calls("undoRewardPaid")[0].data.reason === "日付の間違い", "理由");
    await page.selectOption("#rcState", "unclaimed");
  });
  if (role === "admin") {
    await check(role, S, "管理者: 人ごとの表（3人・件数・金額は3桁区切り）と合計・全員分の表示", async () => {
      assert((await page.locator("#rwPeople tr[data-person]").count()) === 3, "人の行が3つでない");
      const t = await textOf(page, "#rwPeople");
      assert(t.includes("テスト職員") && t.includes("¥15,000") && t.includes("¥31,000"), `表: ${t.replace(/\s+/g, " ").slice(0, 160)}`);
      assert((await textOf(page, "#rwScope")).includes("全員分"), "全員分の表示");
    });
    await check(role, S, "行の「内訳を見る」で、案件番号・事業所・サービス種別・請求書番号・役・金額が開く／閉じる", async () => {
      const row = page.locator('tr[data-rw-detail="0"]');
      assert(await row.isHidden(), "最初から開いている");
      await page.locator('[data-rw-toggle="0"]').click({ timeout: WAIT });
      await row.waitFor({ state: "visible", timeout: WAIT });
      const t = (await row.innerText()).replace(/\s+/g, " ");
      assert(t.includes("#101 事業所101") && t.includes("訪問介護") && t.includes("INV-101") && t.includes("実施者") && t.includes("¥15,000"), t);
      assert((await row.locator('a[href="/case-detail.html?id=rw1"]').count()) === 1, "案件へのリンク");
      await page.locator('[data-rw-toggle="0"]').click();
      assert(await row.isHidden(), "閉じない");
    });
    await check(role, S, "OJT の表: 3回を超えた練習生の行だけ色が付き「3回を超えています」が出る", async () => {
      assert((await page.locator("#rwOjt tr[data-ojt]").count()) === 2, "OJT の行が2つでない");
      assert((await page.locator('#rwOjt tr[data-over="1"]').count()) === 1, "色の付く行が1つでない");
      const over = (await page.locator('#rwOjt tr[data-over="1"]').innerText()).replace(/\s+/g, " ");
      assert(over.includes("練習生二") && over.includes("4回") && over.includes("3回を超えています"), over);
      assert((await page.locator('#rwOjt tr[data-ojt="t1@example.com"]').getAttribute("data-over")) === null, "超えていない人に色");
    });
    await check(role, S, "あと一歩の一覧: 記録だけ／請求書だけ・案件へのリンク", async () => {
      assert((await page.locator("#rwAlmost tr[data-almost]").count()) === 2, "行が2つでない");
      const t = await textOf(page, "#rwAlmost");
      assert(t.includes("請求書がまだありません") && t.includes("実施の記録がありません") && (await page.locator('#rwAlmost a[href="/case-detail.html?id=rw3"]').count()) === 1, t.slice(0, 160));
    });
    await check(role, S, "CSV: 押すとダウンロードされ、先頭に BOM・見出し・内訳の行（氏名・役・案件番号・金額）が入る", async () => {
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: WAIT }), page.locator("#csvBtn").click()]);
      assert(dl.suggestedFilename() === "伴走実績・報酬_2026-11.csv", dl.suggestedFilename());
      const buf = fs.readFileSync(await dl.path());
      assert(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF, "BOM が無い");
      const txt = buf.toString("utf8").slice(1);
      assert(txt.startsWith("月,氏名,役,案件番号,事業所,サービス種別,請求書番号,金額\r\n") && txt.includes("2026-11,uitest-staff@tadakayo.jp,実施者,101,事業所101,訪問介護,INV-101,15000"), txt.slice(0, 160));
      assert(txt.trim().split("\r\n").length === 4, "行数が4（見出し＋3行）でない");
    });
    await check(role, S, "単価: 管理者の欄が出て既定の値が入る。正の整数でないと保存しない（トーストで知らせる）・保存すると appConfig/settings.rewardRates に入る", async () => {
      assert((await page.locator("#ratePerformer").inputValue()) === "15000" && (await page.locator("#rateTrainee").inputValue()) === "5000" && (await page.locator("#rateTriage").inputValue()) === "1000", "既定の値");
      await page.fill("#rateTrainee", "0");
      await page.click("#rateSaveBtn");
      await waitText(page, "#toast", ["練習生"]);
      assert((await readRewardRates()) === null, "不正な値が保存された");
      await page.fill("#rateTrainee", "6000");
      const before = state.calls.length;
      await page.click("#rateSaveBtn");
      const t0 = Date.now();
      while (!(await readRewardRates())) { if (Date.now() - t0 > WAIT) throw new Error("保存されない"); await page.waitForTimeout(200); }
      const r = await readRewardRates();
      assert(r.performer === 15000 && r.trainee === 6000 && r.triage === 1000, JSON.stringify(r));
      const t1 = Date.now();
      while (state.calls.length === before) { if (Date.now() - t1 > WAIT) throw new Error("保存のあと読み直さない"); await page.waitForTimeout(100); }
      await deleteRewardRates();
    });
    await check(role, S, "月を締める: 「◯月を締める」→ 確認の窓 → closeRewardMonth（月つき）→「締め済み（日時・誰）」が出る・月の選択肢に（締め済み）", async () => {
      assert((await textOf(page, "#closeBtn")).includes("11月を締める"), "ボタンの文言");
      const n = dialogs.length;
      await page.click("#closeBtn");
      await page.locator("#rwClosed").waitFor({ state: "visible", timeout: WAIT });
      assert(dialogs.length === n + 1 && /2026年11月を締めます/.test(dialogs[n]), `確認の窓: ${dialogs[n]}`);
      const c = state.calls.filter((x) => x.name === "closeRewardMonth");
      assert(c.length === 1 && c[0].data.month === RW.month, JSON.stringify(c));
      const t = await textOf(page, "#rwClosed");
      assert(t.includes("締め済み") && t.includes("2026-12-02 10:15") && t.includes("テスト管理者"), t.replace(/\s+/g, " "));
      assert((await page.locator("#monthSel option:checked").innerText()).includes("締め済み"), "選択肢に（締め済み）");
    });
    await check(role, S, "締めを外す: 理由が空だと外さない・理由を入れて確認すると reopenRewardMonth に理由つきで渡り、締めるボタンに戻る", async () => {
      await page.click("#reopenOpenBtn");
      await page.locator("#reopenForm").waitFor({ state: "visible", timeout: WAIT });
      await page.click("#reopenBtn");
      await waitText(page, "#toast", ["理由"]);
      assert(state.calls.filter((x) => x.name === "reopenRewardMonth").length === 0, "理由なしで呼んだ");
      await page.fill("#reopenReason", "請求書の取り消しを反映");
      await page.click("#reopenBtn");
      await page.locator("#closeBtn").waitFor({ state: "visible", timeout: WAIT });
      const c = state.calls.filter((x) => x.name === "reopenRewardMonth");
      assert(c.length === 1 && c[0].data.month === RW.month && c[0].data.reason === "請求書の取り消しを反映", JSON.stringify(c));
    });
    await check(role, S, "締め後の差分: 締めた月の次の月に、追加・取り消しの行（案件・人・役・金額・区分）が出る。締めていない月には出ない", async () => {
      await page.click("#closeBtn"); // もう一度締める（確認の窓は自動で承諾）
      await page.locator("#rwClosed").waitFor({ state: "visible", timeout: WAIT });
      await page.selectOption("#monthSel", RW.next);
      await page.locator("#rwDiffTotal").waitFor({ state: "visible", timeout: WAIT });
      assert((await page.locator("#diffEl tr[data-diff]").count()) === 2, "差分が2行でない");
      const a = (await page.locator('#diffEl tr[data-diff="added"]').innerText()).replace(/\s+/g, " ");
      const r = (await page.locator('#diffEl tr[data-diff="removed"]').innerText()).replace(/\s+/g, " ");
      assert((await textOf(page, '#diffEl h3[data-diff-month="2026-11"]')).includes("2026年11月分"), "元の月の見出し");
      assert(r.includes("2026年12月に移りました"), `移った月の表示: ${r}`);
      const tot = await textOf(page, "#rwDiffTotal");
      assert(tot.includes("2件") && tot.includes("¥14,000"), `差分の合計: ${tot}`);
      assert(a.includes("#105") && a.includes("テスト職員") && a.includes("実施者") && a.includes("¥15,000") && a.includes("締め後に追加"), a);
      assert(r.includes("#101") && r.includes("振り分けの人") && r.includes("振り分け") && r.includes("¥1,000") && r.includes("締め後に取り消し"), r);
      assert((await page.evaluate(() => location.search)) === `?month=${RW.next}`, "URL に月が入る");
      await page.selectOption("#monthSel", RW.month);
      await page.locator("#rwClosed").waitFor({ state: "visible", timeout: WAIT });
      assert((await page.locator("#diffEl tr[data-diff]").count()) === 0, "締めた月自身に差分が出ている");
    });
    await check(role, S, "締めたあとは「締めを外す…」だけ（二重に締めるボタンは出ない）・金額の書式は3桁区切り", async () => {
      assert((await page.locator("#closeBtn").count()) === 0 && (await page.locator("#reopenOpenBtn").count()) === 1, "ボタン");
      assert(!/¥\d{4,}/.test(await bodyText()), "3桁区切りでない金額がある");
    });
    await check(role, S, "L5: まだ終わっていない月は締められない（締めるボタンは出ず、理由が出る）", async () => {
      await page.goto(url("2099-01"));
      await page.locator("#bodyEl").waitFor({ state: "visible", timeout: WAIT });
      assert((await page.locator("#closeBtn").count()) === 0, "締めるボタンが出ている");
      assert((await textOf(page, "#rwNotEnded")).includes("まだ終わっていない"), await textOf(page, "#closeEl"));
    });
  } else {
    await check(role, S, "自分の分だけ: 自分の行（1人・¥15,000）だけで、ほかの人の名前・人ごとの表・締めるボタン・単価・CSV が無い", async () => {
      const t = await bodyText();
      assert(t.includes("テスト職員") && t.includes("¥15,000") && t.includes("INV-101"), t.replace(/\s+/g, " ").slice(0, 160));
      assert(!t.includes("振り分けの人") && !t.includes("トレーナーの人") && !t.includes("練習生"), "ほかの人の名前が出ている");
      assert((await page.locator("#rwPeople").count()) === 0, "人ごとの表がある");
      assert((await page.locator("#closeBtn, #reopenOpenBtn, #rateSaveBtn, #ratePerformer").count()) === 0, "管理者の操作が出ている");
      assert(await page.locator("#csvBtn").isHidden(), "CSV が出ている");
      assert(await page.locator("#closeEl").isHidden() && await page.locator("#ratesEl").isHidden(), "管理者の欄が見えている");
      assert((await textOf(page, "#rwScope")).includes("あなたの分だけ"), "表示の範囲");
    });
    await check(role, S, "OJT の欄は自分の分が無ければ出ない・あと一歩は出る", async () => {
      assert(await page.locator("#ojtCard").isHidden(), "OJT の欄が出ている");
      assert((await page.locator("#rwAlmost tr[data-almost]").count()) === 2, "あと一歩");
    });
    await check(role, S, "月を変えられる（月の選択は読むための欄）・変えると Callable に月が渡る", async () => {
      await expectUsableAll(page, "#monthSel");
      await page.selectOption("#monthSel", "2026-10");
      const t0 = Date.now();
      while (!state.calls.some((c) => c.name === "getRewardReport" && c.data.month === "2026-10")) { if (Date.now() - t0 > WAIT) throw new Error("月が渡らない"); await page.waitForTimeout(100); }
    });
    if (role === "viewer") {
      await check(role, S, "閲覧のみ: 見るだけの画面でも自分の分が読める（ボタンの止め方に引っかからない）", async () => {
        await page.waitForFunction(() => document.querySelector("#bodyEl")?.style.display !== "none", null, { timeout: WAIT });
        assert((await page.locator("#errEl").isHidden()), "エラーが出ている");
      });
    }
  }
  await check(role, S, "知らせの窓（confirm）は管理者の操作のときだけ・ページのエラーが0件", () => {
    if (role !== "admin") assert(dialogs.length === 0, `想定外の知らせ: ${dialogs.join(" / ").slice(0, 120)}`);
    assert(errs.length === 0, errs.join(" / ").slice(0, 160));
  });
  await ctx.close();
}
// 練習モード（管理者が練習中）: Callable が練習用の代役に替わり、練習DBの記録から数える。画面が壊れず、月は締めない・単価は変えられない
async function runRewardsPractice(browser) {
  const role = "admin", S = "伴走実績・報酬（練習モード）";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [], real = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_|net::/.test(m.text())) errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { d.accept().catch(() => {}); });
  page.on("request", (r) => { if (/\/(getRewardReport|closeRewardMonth|reopenRewardMonth|getRewardClaims|markRewardClaimed|cancelRewardClaim|markRewardPaid|undoRewardPaid)(\?|$)/.test(r.url())) real.push(r.url()); });
  await check(role, S, "練習モードで開ける: 本物の Callable は呼ばず、代役が練習DBから数える（空でも壊れない）。単価の欄は止まる", async () => {
    await login(ctx, page, USERS[role]);
    await page.evaluate(() => localStorage.setItem("crm.mode", "practice"));
    await page.goto(`${BASE}/rewards.html?emu=1&month=${RW.month}`);
    await page.locator("#bodyEl").waitFor({ state: "visible", timeout: WAIT });
    assert((await textOf(page, "#peopleEl")).includes("数えた報酬はありません"), (await textOf(page, "#peopleEl")).slice(0, 100));
    assert((await textOf(page, "#rwScope")).includes("全員分"), "全員分");
    assert(await page.locator("#ratePerformer").isDisabled() && await page.locator("#rateSaveBtn").isDisabled(), "単価の欄が止まっていない");
    assert(real.length === 0, `本物の Callable を呼んだ: ${real.join(",")}`);
  });
  await check(role, S, "月を締めるを押しても締めない（代役が「練習モードのため」と知らせる・本物は呼ばない）", async () => {
    await page.click("#closeBtn");
    await page.locator("#practiceNotice").waitFor({ state: "visible", timeout: WAIT });
    assert((await textOf(page, "#practiceNotice")).includes("月は締めていません"), await textOf(page, "#practiceNotice"));
    assert((await page.locator("#closeBtn").count()) === 1 && real.length === 0, "締まった・本物を呼んだ");
  });
  await check(role, S, "ページのエラーが0件", () => assert(errs.length === 0, errs.join(" / ").slice(0, 160)));
  await ctx.close();
}

// 振り分け担当と「振り分け待ち」（2026-12-14 第1段）: 設定の「振り分け担当」（管理者だけ・47県・候補・保存）と、ホームの「振り分け待ち」の行・案件一覧の絞り込み。
// 閲覧のみ→スタッフ→管理者の順（管理者が設定を書き換えるので最後）。終わったら足した案件・事業所・設定を消す
async function runTriage(browser) {
  await putTriageData();
  try {
    for (const roleKey of ["viewer", "staff", "admin"]) await runTriageRole(browser, roleKey);
  } finally {
    await deleteTriageData().catch(() => {});
  }
}
async function runTriageRole(browser, role) {
  const S = "振り分け担当";
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
  page.on("dialog", (d) => { d.accept().catch(() => {}); });
  // ホームの「今日やること」の行（件数が合うまで待つ）。admin＝全部（東京・大阪・県が不明の3件）／スタッフ＝受け持つ大阪府の1件／閲覧のみ＝受け持ちなしで行そのものが出ない
  const expected = { admin: 3, staff: 1, viewer: 0 }[role];
  const triRow = () => page.locator("#todoList .todo-row", { hasText: "振り分け待ち" });
  await check(role, S, `ログインしてホームを開ける`, async () => {
    await login(ctx, page, USERS[role]);
    await page.goto(`${BASE}/dashboard.html?emu=1`);
    await page.locator("#todoList .todo-row").first().waitFor({ timeout: WAIT });
  });
  if (expected > 0) {
    await check(role, S, `ホーム: 「振り分け待ち」の行が ${expected}件（${role === "admin" ? "全部・県が不明を含む" : "自分が受け持つ県の分だけ"}。完了・失注・担当ありは数えない）`, async () => {
      await page.waitForFunction((n) => { const r = [...document.querySelectorAll("#todoList .todo-row")].find((x) => x.innerText.includes("振り分け待ち")); return r && r.innerText.includes(`${n}件`); }, expected, { timeout: WAIT })
        .catch(async () => { throw new Error(`件数が ${expected} にならない: ${(await page.locator("#todoList").innerText()).replace(/\s+/g, " ").slice(0, 200)}`); });
    });
    await check(role, S, "「開く」で案件一覧が「振り分け待ち」の絞り込みで開き、同じ件数だけ出る", async () => {
      await Promise.all([page.waitForURL(/cases\.html\?[^#]*triage=wait/, { timeout: WAIT }), triRow().locator("a.todo-open").click()]);
      await page.waitForFunction((n) => document.querySelectorAll("#casesBody tr[data-href]").length === n && document.getElementById("triageFilter")?.value === "wait", expected, { timeout: WAIT })
        .catch(async () => { throw new Error(`一覧が ${expected} 件・絞り込み「振り分け待ち」にならない: 行 ${await page.locator("#casesBody tr[data-href]").count()}・選択 ${await page.locator("#triageFilter").inputValue().catch(() => "?")}`); });
      const t = await page.locator("#casesBody").innerText();
      assert(!t.includes("振分完了") && !t.includes("振分失注") && !t.includes("振分担当あり"), "完了・失注・担当ありの案件が出ている");
      if (role === "staff") assert(t.includes("振分大阪") && !t.includes("振分東京") && !t.includes("振分不明"), `スタッフの一覧: ${t.replace(/\s+/g, " ").slice(0, 120)}`);
      if (role === "admin") assert(t.includes("振分東京") && t.includes("振分大阪") && t.includes("振分不明"), `管理者の一覧: ${t.replace(/\s+/g, " ").slice(0, 120)}`);
    });
    await check(role, S, "絞り込みを「すべて」に戻すと、ほかの案件も出る", async () => {
      await page.selectOption("#triageFilter", "");
      await page.waitForFunction((n) => document.querySelectorAll("#casesBody tr[data-href]").length > n, expected, { timeout: WAIT });
    });
  } else {
    await check(role, S, "ホーム: 受け持ちが無い人には「振り分け待ち」の行が出ない（0件の行を並べない）", async () => {
      await page.waitForFunction(() => (document.querySelector("#todoList")?.innerText || "").includes("止まっている案件"), null, { timeout: WAIT });
      await page.waitForTimeout(800); // 事業所・案件が届いたあとで出ないこと
      assert((await triRow().count()) === 0, "行が出ている");
    });
    await check(role, S, "案件一覧の絞り込みに「振り分け待ち」があり、選ぶと0件になる", async () => {
      await page.goto(`${BASE}/cases.html?emu=1&triage=wait`);
      await page.locator("#triageFilter").waitFor({ timeout: WAIT });
      await page.waitForFunction(() => document.getElementById("triageFilter").value === "wait" && !!document.querySelector("#casesBody [data-clear-filters]"), null, { timeout: WAIT });
    });
  }
  // 設定: 管理者だけ（ほかのロールは画面に入れない）
  await check(role, S, role === "admin" ? "設定: 「振り分け担当」が47県＋「県が分からない問い合わせ」の48行で出る（空の行は「未設定」）" : "設定: 管理者でないと「振り分け担当」を見られない", async () => {
    await page.goto(`${BASE}/settings.html?emu=1`);
    if (role !== "admin") {
      await page.waitForFunction(() => (document.body.innerText || "").includes("管理者のみ"), null, { timeout: WAIT });
      assert((await page.locator("#triageList .triage-row").count()) === 0, "管理者でないのに行が出ている");
      return;
    }
    await page.waitForFunction(() => document.querySelectorAll("#triageList .triage-row").length === 48, null, { timeout: WAIT });
    const tokyo = await page.locator('#triageList .triage-row[data-pref="東京都"]').innerText();
    assert(tokyo.includes("未設定"), `東京都: ${tokyo}`);
    const unk = await page.locator('#triageList .triage-row[data-pref="unknownPref"]').innerText();
    assert(unk.includes("県が分からない問い合わせ") && unk.includes("未設定"), `県が分からない問い合わせ: ${unk}`);
    const osaka = await page.locator('#triageList .triage-row[data-pref="大阪府"]').innerText();
    assert(osaka.includes(USERS[TRIAGE.osakaTriager].name) && !osaka.includes("未設定"), `大阪府（保存済み）: ${osaka}`);
  });
  if (role === "admin") {
    await check(role, S, "設定: 6つのタブ・保存の帯は常に見える・変えると「保存していない変更があります」と印が出る（人を選ぶ欄の中は数えない）", async () => {
      assert((await page.locator("#settingsTabs [role=tab]").count()) === 6, "タブが6つでない");
      assert((await page.locator("#saveBar").isVisible()) && (await page.locator("#saveBtn").isVisible()), "保存の帯が見えない");
      await page.locator('#triageList .triage-row[data-pref="北海道"] .triage-edit').click();
      await page.locator('.triage-picker[data-pref="北海道"] input.triage-pick').first().check();
      assert(!(await page.locator("#saveBar").evaluate((e) => e.classList.contains("is-dirty"))), "人を選ぶ欄の途中で変更扱いになっている");
      await page.locator('.triage-picker[data-pref="北海道"] .triage-cancel').click();
      await page.click("#tabbtn-seikyu");
      await page.fill("#billingBankName", "テスト銀行");
      await waitText(page, "#saveStatus", ["保存していない変更があります", "請求・経理"]);
      assert(!(await page.locator("#tabbtn-seikyu .tab-dirty").isHidden()), "タブに印が出ていない");
      assert(await page.locator("#saveBtn").isVisible(), "別のタブで保存ボタンが見えない");
      await page.fill("#billingBankName", "");
      await page.click("#tabbtn-uketsuke");
    });
    await check(role, S, "設定: 候補はトレーナー名簿の人が先頭・練習生と閲覧のみは出ない", async () => {
      await page.locator('#triageList .triage-row[data-pref="北海道"] .triage-edit').click();
      const pk = page.locator('.triage-picker[data-pref="北海道"]');
      await pk.waitFor({ timeout: WAIT });
      const t = await pk.innerText();
      assert(t.includes(USERS.admin.name) && t.includes(USERS.staff.name), `候補: ${t.replace(/\s+/g, " ")}`);
      assert(!t.includes(USERS.trainee.name) && !t.includes(USERS.viewer.name), "練習生・閲覧のみが候補に出ている");
      assert(t.indexOf("トレーナーの人") >= 0 && (t.indexOf("スタッフ・管理者") < 0 || t.indexOf("トレーナーの人") < t.indexOf("スタッフ・管理者")), "トレーナーが先頭でない");
    });
    await check(role, S, "設定: 北海道に2人選んでも、空の行が残っていれば保存できない（理由を出し・空の行を赤にし・何も保存されない）", async () => {
      const pk = page.locator('.triage-picker[data-pref="北海道"]');
      await pk.locator(`input.triage-pick[value="${USERS.admin.email}"]`).check();
      await pk.locator(`input.triage-pick[value="${USERS.staff.email}"]`).check();
      await pk.locator(".triage-ok").click();
      await page.waitForFunction((n) => document.querySelector('#triageList .triage-row[data-pref="北海道"]')?.innerText.includes(n), USERS.admin.name, { timeout: WAIT });
      await page.click("#saveBtn");
      await page.waitForFunction(() => (document.getElementById("saveStatus")?.innerText || "").includes("振り分け担当が空の県があります"), null, { timeout: WAIT });
      const msg = await page.locator("#saveStatus").innerText();
      assert(msg.includes("東京都") && msg.includes("県が分からない問い合わせ") && !msg.includes("北海道"), `メッセージ: ${msg}`);
      assert((await page.locator("#triageList .triage-row-bad").count()) === 46, `赤い行 ${await page.locator("#triageList .triage-row-bad").count()}`); // 47県のうち北海道・大阪府以外の45＋県が不明
      await page.waitForTimeout(800);
      const saved = await readTriageSettings();
      assert(Object.keys(saved || {}).length === 1 && saved["大阪府"], `保存されてしまった: ${JSON.stringify(Object.keys(saved || {}))}`);
    });
    await check(role, S, "設定: 「全部の県に同じ人を入れる」は空の行だけに入れる（入っている北海道・大阪府は変えない）→ 保存すると48行になる", async () => {
      await page.click("#triageBulkBtn");
      const bp = page.locator('#triageBulk .triage-picker');
      await bp.waitFor({ timeout: WAIT });
      await bp.locator(`input.triage-pick[value="${USERS.admin.email}"]`).check();
      await bp.locator(".triage-ok").click();
      await page.waitForFunction(() => document.querySelectorAll("#triageList .triage-row-bad").length === 0 && !(document.getElementById("triageList").innerText || "").includes("未設定"), null, { timeout: WAIT });
      await page.click("#saveBtn");
      const t0 = Date.now();
      let saved = null;
      while (Object.keys((saved = await readTriageSettings()) || {}).length !== 48) { if (Date.now() - t0 > WAIT) throw new Error(`保存されない（行の数 ${Object.keys(saved || {}).length}）`); await page.waitForTimeout(200); }
      assert(Object.values(saved).every((v) => v.length >= 1 && v.every((e) => e)), "空の行がある");
      assert(JSON.stringify(saved["北海道"]) === JSON.stringify([USERS.admin.email, USERS.staff.email]), `北海道: ${JSON.stringify(saved["北海道"])}`);
      assert(JSON.stringify(saved["大阪府"]) === JSON.stringify([USERS.staff.email]), `大阪府（入っていた行は変えない）: ${JSON.stringify(saved["大阪府"])}`);
      assert(JSON.stringify(saved["東京都"]) === JSON.stringify([USERS.admin.email]), `東京都（空→一括）: ${JSON.stringify(saved["東京都"])}`);
      assert(JSON.stringify(saved["unknownPref"]) === JSON.stringify([USERS.admin.email]), `県が不明（空→一括）: ${JSON.stringify(saved["unknownPref"])}`);
    });
    await check(role, S, "設定: 大阪府の人を全員外して決めると、また「未設定」になり、保存できない（保存済みの値は変わらない）", async () => {
      await page.locator('#triageList .triage-row[data-pref="大阪府"] .triage-edit').click();
      const pk = page.locator('.triage-picker[data-pref="大阪府"]');
      await pk.waitFor({ timeout: WAIT });
      await pk.locator("input.triage-pick:checked").first().uncheck();
      await pk.locator(".triage-ok").click();
      await page.waitForFunction(() => document.querySelector('#triageList .triage-row[data-pref="大阪府"]')?.innerText.includes("未設定"), null, { timeout: WAIT });
      await page.click("#saveBtn");
      await page.waitForFunction(() => (document.getElementById("saveStatus")?.innerText || "").includes("振り分け担当が空の県があります：大阪府"), null, { timeout: WAIT });
      assert((await page.locator('#triageList .triage-row-bad[data-pref="大阪府"]').count()) === 1, "大阪府の行が赤くならない");
      await page.waitForTimeout(500);
      assert(JSON.stringify((await readTriageSettings())?.["大阪府"]) === JSON.stringify([USERS.staff.email]), "保存済みの大阪府が変わった");
    });
  }
  await check(role, S, "ページのエラーが0件", () => { assert(errs.length === 0, errs.join(" / ").slice(0, 160)); });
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
  console.log("== 停止の人（active が false・項目なし）");
  await runStopped(browser);
  if (roles.includes("admin")) {
    console.log("== 売上シミュレーター（管理者）");
    await runSimulator(browser);
    // 出荷の機種を直したときの補助対象台数と請求額（商品が要るので、シミュレーターのあと）
    await runSubsidyFollow(browser);
    await runPrepay(browser);
    console.log("== 募集のご案内（管理者）");
    await runPartnerBrief(browser);
    console.log("== 設定を読めないとき（管理者・2-3）");
    await runSettingsFailed(browser);
    console.log("== 独り立ちバッジ（管理者・2-4b）"); // バッジを1件書くので最後に回す
    await runBadgeFlow(browser);
  }
  if (roles.includes("admin") && roles.includes("staff") && roles.includes("viewer")) {
    console.log("== やりとりと返事待ち（閲覧のみ・スタッフ・管理者・U10）"); // 対応記録と設定を書き換えて消すので最後に回す
    await runReplyWait(browser);
    console.log("== 振り分け担当と振り分け待ち（閲覧のみ・スタッフ・管理者・第1段）"); // 案件・事業所・設定を足して消すので最後に回す
    await runTriage(browser);
  }
  if (roles.includes("admin") && roles.includes("staff") && roles.includes("viewer")) {
    console.log("== 伴走実績・報酬（管理者・スタッフ・閲覧のみ・練習モード・第3・4段）");
    await runRewards(browser);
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
