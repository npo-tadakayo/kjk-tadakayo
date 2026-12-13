#!/usr/bin/env node
// 「決め事がコードで守られているか」を CI で見張る（ラチェット方式）。
//
// 使い方（リポジトリ直下で）: node scripts/guard-ledger.mjs
//   依存なし（fs・path・url だけ）。本番・エミュレータには繋がない。
//
// 判定（scripts/ledger-known-gaps.json に「今は崩れていてよいもの」を載せる）:
//   ・既知でないチェックが失敗            → 赤（決め事が崩れた）
//   ・既知のチェックが成功                → 赤（ズレが直った＝ledger-known-gaps.json から外す）
//   ・件数型（count）は既知に max を持つ:  件数 > max は赤（増えた）／件数 < max も赤（max を下げる）／= は緑
//     件数が 0 になったら既知から外す
// 終了コード: 全部が PASS か既知 → 0 ／ 1つでも赤 → 1
//
// ズレID は docs/CRM_ズレ一覧.md の ID（この文書は別ブランチ）。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KNOWN_PATH = path.join(ROOT, "scripts", "ledger-known-gaps.json");
const KNOWN = JSON.parse(fs.readFileSync(KNOWN_PATH, "utf8"));

// ---------- ファイル走査の道具 ----------
const TEXT_EXT = new Set([".js", ".mjs", ".html", ".json", ".css", ".md"]);
const SKIP_DIR = new Set(["node_modules", ".git", "vendor"]);

function walk(rel, exts = [".js", ".mjs"]) {
  const out = [];
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return out;
  const rec = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) rec(path.join(d, e.name)); }
      else if (exts.includes(path.extname(e.name))) out.push(path.relative(ROOT, path.join(d, e.name)));
    }
  };
  rec(abs);
  return out;
}
function topFiles(exts) { // リポジトリ直下のファイルだけ（再帰しない）
  return fs.readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isFile() && exts.includes(path.extname(e.name))).map((e) => e.name);
}
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;
const codeFiles = () => [...walk("admin/js"), ...walk("js"), ...walk("functions")];

/** ファイル群から正規表現（g）に合う箇所を集める: [{file,line,text}] */
function grepFiles(files, re, { skipComment = false } = {}) {
  const hits = [];
  for (const f of files) {
    const src = read(f);
    const lines = src.split("\n");
    lines.forEach((ln, i) => {
      if (skipComment && ln.trim().startsWith("//")) return;
      const m = ln.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"));
      if (m) for (const x of m) hits.push({ file: f, line: i + 1, text: x });
    });
  }
  return hits;
}

/**
 * src[openIdx]（"("）から対応する ")" までを読み、引数（トップレベルのカンマ区切り）を返す。
 * 文字列・テンプレートリテラル・コメント内の括弧は無視する。
 */
function callArgs(src, openIdx) {
  const args = []; let depth = 0, start = openIdx + 1, i = openIdx;
  const skipStr = (q) => { // 文字列の終わりまで進める（i は終わりの引用符の位置で止める）
    for (i++; i < src.length; i++) {
      if (src[i] === "\\") { i++; continue; }
      if (q === "`" && src[i] === "$" && src[i + 1] === "{") { // テンプレート内の式
        let d = 0;
        for (i++; i < src.length; i++) {
          if (src[i] === "{") d++;
          else if (src[i] === "}") { d--; if (d === 0) break; }
          else if (src[i] === '"' || src[i] === "'" || src[i] === "`") skipStr(src[i]);
        }
        continue;
      }
      if (src[i] === q) return;
    }
  };
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") { skipStr(c); continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2); if (i < 0) break; i++; continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) { const last = src.slice(start, i); if (last.trim()) args.push(last); return args; }
    } else if (c === "," && depth === 1) { args.push(src.slice(start, i)); start = i + 1; }
  }
  return args;
}
/** src 中の `name(` 呼び出しをすべて拾う: [{idx,line,args}] */
function findCalls(src, nameRe) {
  const out = [];
  const re = new RegExp(nameRe.source + "\\s*\\(", "g");
  let m;
  while ((m = re.exec(src))) {
    const open = m.index + m[0].length - 1;
    out.push({ idx: m.index, line: lineOf(src, m.index), args: callArgs(src, open) });
  }
  return out;
}
/** `function name(...) { ... }` の本体を取り出す（無ければ null） */
function functionBody(src, name) {
  const m = new RegExp(`function\\s+${name}\\s*\\(`).exec(src);
  if (!m) return null;
  const open = src.indexOf("{", src.indexOf(")", m.index));
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") d++;
    else if (src[i] === "}") { d--; if (d === 0) return { body: src.slice(open, i + 1), line: lineOf(src, m.index) }; }
  }
  return null;
}
const importMod = async (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

// ---------- チェック定義 ----------
// 返り値: bool型 → { ok, detail, hits }／ count型 → { count, hits }
const checks = [];
const bool = (id, zure, desc, run) => checks.push({ id, zure, desc, kind: "bool", run });
const count = (id, zure, desc, run) => checks.push({ id, zure, desc, kind: "count", run });
const at = (h) => `${h.file}:${h.line}`;

// 決め事: 送料の税込→税抜は「消費税を切り捨て」（税抜＝税込−floor(税込×10/110)）。 ズレID: M1/N4
// 緑にするには: ship-fee-rules.js の taxExclOf を、税込 − Math.floor(税込*10/110) に直す。
// （ESM を import して実際に呼ぶ。import できなければ関数本体の正規表現で判定する）
bool("tax-floor-ship", "M1/N4", "送料の税込→税抜は消費税を切り捨て（taxExclOf(600)=546）", async () => {
  const f = "admin/js/ship-fee-rules.js";
  try {
    const m = await importMod(f);
    const v = m.taxExclOf(600);
    return { ok: v === 546, detail: `taxExclOf(600)=${v}（期待 546）`, hits: [{ file: f, line: lineOf(read(f), read(f).indexOf("export function taxExclOf")) }] };
  } catch (e) {
    // フォールバック: 本体が Math.floor を使い、Math.round(…/1.1) でないこと
    const src = read(f); const fb = functionBody(src, "taxExclOf");
    const ok = !!fb && /Math\.floor/.test(fb.body) && !/Math\.round/.test(fb.body);
    return { ok, detail: `import 不可（${e.message.slice(0, 40)}）→正規表現で判定`, hits: fb ? [{ file: f, line: fb.line }] : [] };
  }
});

// 決め事: 料金表の全料金 v は 税抜に直して税10%を足すと元に戻る（税込→税抜→税込の往復）。 ズレID: M1/N4
// ただし「10%を足してちょうど v になる整数の税抜」が無い料金は、どう計算しても戻せない。その料金は1円多い（v+1）ことを確かめる
// （決定20・2026-12-12 次田さん。料金表ではゆうパックの 1,770・2,210・2,980・3,860円、レターパックの9通・20通）。
// 緑にするには: taxExclOf を切り捨て方式（money-rules.js の exclOfIncl）にする。
bool("tax-roundtrip-postage", "M1/N4", "料金表（レターパック1〜30通・ゆうパック）の全料金が 税込→税抜→税込 で元に戻る（戻せない料金は1円多い・決定20）", async () => {
  const f = "admin/js/supply-pricing.js";
  const { taxExclOf } = await importMod("admin/js/ship-fee-rules.js");
  const sp = await importMod(f);
  const vals = [...Array.from({ length: 30 }, (_, i) => sp.LETTERPACK_FEE_DEF * (i + 1)), ...Object.values(sp.YUPACK_ROWS_DEF || {}).flat()];
  const back = (v) => { const t = taxExclOf(v); return t + Math.floor(t / 10); };
  const reachable = (v) => { const e = Math.floor(v * 100 / 110); return [e - 1, e, e + 1, e + 2].some((x) => x >= 0 && x + Math.floor(x / 10) === v); };
  const bad = vals.filter((v) => (reachable(v) ? back(v) !== v : back(v) !== v + 1));
  const plus1 = [...new Set(vals.filter((v) => !reachable(v)))];
  return { ok: bad.length === 0, detail: `${vals.length}件中 ${bad.length}件がずれる${bad.length ? `（例 ${bad.slice(0, 3).join("・")}）` : ""}・戻せない料金 ${plus1.length}件（${plus1.join("・")}）は1円多い`, hits: [{ file: f, line: lineOf(read(f), read(f).indexOf("LETTERPACK_FEE_DEF")) }] };
});

// 決め事: 税抜への換算に Math.round(x/1.1) を使わない（切り捨てに統一）。 ズレID: M1
// 緑にするには: Math.round(…/1.1) を税込−floor(税込*10/110) の共通関数に置き換え、件数を0にする。
count("no-round-div-1_1", "M1", "Math.round( の中で /1.1 を使う箇所", async () => {
  const hits = [];
  for (const f of codeFiles()) {
    const src = read(f);
    for (const c of findCalls(src, /Math\.round/)) {
      if (c.args.some((a) => /\/\s*1\.1(?![\d])/.test(a))) hits.push({ file: f, line: c.line });
    }
  }
  return { count: hits.length, hits };
});

// 決め事: 消費税・税抜・税込の計算は admin/js/money-rules.js の1か所だけ（2026-12-12 2-2a）。 ズレID: M1/M2
// 緑にするには: 1.1・10/110・0.1 を掛けたり割ったりしている箇所を money-rules.js の関数（taxOfIncl・exclOfIncl・taxOfExcl・inclOfExcl）に置き換える。
bool("tax-calc-single", "M1/M2", "税の計算（1.1・10/110・0.1・11/10 などの掛け算・割り算）を money-rules.js の外でしていない（admin/js・js・functions・admin の HTML）", async () => {
  const re = /10\s*\/\s*110(?![\d])|100\s*\/\s*110(?![\d])|110\s*\/\s*100(?![\d])|\*\s*11\s*\/\s*10(?![\d])|\/\s*1\.10?(?![\d])|\*\s*1\.10?(?![\d])|\*\s*0?\.10?(?![\d])/;
  const hits = [];
  const htmls = fs.readdirSync(path.join(ROOT, "admin")).filter((f) => f.endsWith(".html")).map((f) => path.join("admin", f)); // 画面の HTML に直接書いたスクリプト
  for (const f of [...codeFiles(), ...htmls]) {
    if (f === path.join("admin", "js", "money-rules.js")) continue;
    const isHtml = f.endsWith(".html");
    let inScript = !isHtml; // HTML は <script> の中だけを見る（説明文の中の式は拾わない）
    read(f).split("\n").forEach((ln, i) => {
      if (isHtml) {
        if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(ln)) inScript = true;
        const was = inScript;
        if (/<\/script>/i.test(ln)) inScript = false;
        if (!was) return;
      }
      const tr = ln.trim();
      if (tr.startsWith("//") || tr.startsWith("*")) return;
      if (re.test(ln.replace(/\/\/.*$/, ""))) hits.push({ file: f, line: i + 1 });
    });
  }
  return { ok: hits.length === 0, detail: `${hits.length}件${hits.length ? `（${hits.slice(0, 3).map(at).join("・")}）` : ""}`, hits };
});

// 決め事: 担当営業の名前は assigneeLabel（assignee-label.js）で出す。案件の写し（assignedUserName）を
// `x.assignedUserName || "未割当"` のように直接の表示に使わない（ユーザー管理で名前を直しても古いまま残るため）。 U2a（2026-12-13）
// 緑の条件: admin/js の中で、`assignedUserName ||` の直後が「未割当」「（不明）」の文字列になる行が assignee-label.js 以外に無い。
//   ※ 予定（予定の画面・ホームの今日の訪問）は assigneeNameOf が users 優先で解決した名前を使い、「担当未割当」を出す別の文脈なので対象外。
bool("assignee-label-single", "U2a", "担当の名前の表示で `assignedUserName || \"未割当\"` と直書きしていない（assignee-label.js の assigneeLabel を使う）", async () => {
  const re = /assignedUserName\s*\|\|\s*["'`](未割当|（不明）)["'`]/;
  const hits = [];
  for (const f of codeFiles()) {
    if (f === path.join("admin", "js", "assignee-label.js")) continue;
    if (!f.startsWith(path.join("admin", "js"))) continue;
    read(f).split("\n").forEach((ln, i) => {
      const tr = ln.trim();
      if (tr.startsWith("//") || tr.startsWith("*")) return;
      if (re.test(ln.replace(/\/\/.*$/, ""))) hits.push({ file: f, line: i + 1 });
    });
  }
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: 都道府県の並びは localeCompare（五十音）でなく、北から南の公式順（area.js の PREFECTURES）。 ズレID: S1
// 緑にするには: cases.js の都道府県リストと schedule-core.js の prefecturesOf を PREFECTURES の添字順で並べる。
bool("prefecture-order", "S1", "都道府県の並びを localeCompare で決めていない（cases.js・schedule-core.js）", async () => {
  const hits = [];
  const f1 = "admin/js/cases.js"; const s1 = read(f1);
  const re = /_area\?\.prefecture\)\s*\.filter\(Boolean\)\)\]([^;]*);/g; let m;
  while ((m = re.exec(s1))) if (/localeCompare/.test(m[1])) hits.push({ file: f1, line: lineOf(s1, m.index) });
  const f2 = "admin/js/schedule-core.js";
  try {
    const { prefecturesOf } = await importMod(f2);
    const { PREFECTURES } = await importMod("admin/js/area.js");
    const sample = [...PREFECTURES].reverse().slice(0, 12).map((prefecture) => ({ prefecture }));
    const got = prefecturesOf(sample).join(",");
    const want = [...PREFECTURES].filter((p) => sample.some((e) => e.prefecture === p)).join(",");
    if (got !== want) hits.push({ file: f2, line: lineOf(read(f2), read(f2).indexOf("export function prefecturesOf")) });
  } catch (_) { // import 不可なら正規表現
    const fb = functionBody(read(f2), "prefecturesOf");
    if (fb && /localeCompare/.test(fb.body)) hits.push({ file: f2, line: fb.line });
  }
  return { ok: hits.length === 0, detail: `${hits.length}箇所が五十音順`, hits };
});

// 決め事: 新しく作るユーザーのロールの既定は練習生（trainee）。いまの人はいまのロールのまま。 ズレID: P5（2026-12-13 2-4b で緑）
// 緑の条件: users.js の roleForForm が「いまの人は u.role（未設定はスタッフ）、新しい人は ROLE.TRAINEE」で、選択欄の既定（selected）も練習生。
bool("new-user-trainee", "P5", "ユーザー編集のロール既定値が trainee（users.js の roleForForm・users.html の selected）", async () => {
  const f = "admin/js/users.js"; const src = read(f); const html = read("admin/users.html");
  const m = /const roleForForm\s*=\s*\(u\)\s*=>([^;]+);/.exec(src);
  const wired = /\$\("uRole"\)\.value\s*=\s*roleForForm\(u\)/.test(src);
  // 式を取り出して実際に評価する（新しい人＝練習生・いまの人＝いまのロール・ロール未設定＝スタッフ）
  let rule = false;
  try {
    const f2 = new Function("ROLE", `return (u) =>${m[1]};`);
    const R = { STAFF: "staff", TRAINEE: "trainee", ADMIN: "admin" };
    const g = f2(R);
    rule = g(null) === "trainee" && g({}) === "trainee" && g({ _id: "a", role: "staff" }) === "staff"
      && g({ _id: "a", role: "admin" }) === "admin" && g({ _id: "a" }) === "staff";
  } catch (_) { rule = false; }
  const sel = /<option value="trainee" selected>/.test(html) && !/<option value="staff" selected>/.test(html);
  const ok = wired && rule && sel;
  return { ok, detail: ok ? "新しい人は練習生・いまの人はいまのロール" : `roleForForm=${rule ? "OK" : "NG"} 結線=${wired ? "OK" : "NG"} 選択欄=${sel ? "OK" : "NG"}`,
    hits: m ? [{ file: f, line: lineOf(src, m.index) }] : [] };
});

// 決め事: 独り立ちバッジを付けられる相手は有効な練習生だけ（決定31）。画面の候補（people-pick.js の BADGE）と保存の前（buildGrant）の両方で止める。 ズレID: P3（2026-12-13 2-4b）
bool("badge-target-trainee", "P3", "バッジの相手は練習生だけ（buildGrant が止める・バッジ台帳の候補は PURPOSE.BADGE）", async () => {
  const hits = [];
  let rule = false, pick = false;
  try {
    const SE = await importMod("admin/js/support-evaluation.js");
    const P = await importMod("admin/js/people-pick.js");
    const users = ["trainee", "staff", "admin", "viewer"].map((role) => ({ _id: `${role}@x`, name: role, role, active: true }))
      .concat([{ _id: "tr@x", name: "トレーナー", role: "staff", active: true }]);
    const ctx = { users, rosterIds: ["tr@x"], grants: [], evaluations: [], actorId: "tr@x", actor: "t", now: 1 };
    const ok = (id) => !SE.buildGrant({ userId: id, date: "2026-12-14", basis: "discretion", reason: "x" }, ctx).error;
    rule = ok("trainee@x") && !ok("staff@x") && !ok("admin@x") && !ok("viewer@x");
    pick = P.peopleChoices(users, P.PURPOSE.BADGE, {}).map((c) => c.id).join(",") === "trainee@x";
  } catch (_) { rule = false; }
  const f = "admin/js/badges.js"; const src = read(f);
  const fbr = functionBody(src, "render");
  const wired = !!fbr && /peopleChoices\(\s*users\s*,\s*PURPOSE\.BADGE/.test(fbr.body);
  if (!wired) hits.push({ file: f, line: 1 });
  const ok = rule && pick && wired;
  return { ok, detail: ok ? "練習生だけ" : `buildGrant=${rule ? "OK" : "NG"} 候補=${pick ? "OK" : "NG"} 台帳の結線=${wired ? "OK" : "NG"}`, hits };
});

// 決め事: バッジが付いたら、サーバーが練習生をスタッフに変える（決定30）。 ズレID: P4（2026-12-13 2-4b）
// 緑の条件: index.js が本番の supportBadges の作成を見張り（onSupportBadgeCreated）、判定 planRoleChange が練習生だけを変える。
// ここは判定と結線だけ。ハンドラが判定どおりに書くか（名簿の読み直し・何度呼ばれても同じ）は scripts/test-badge-role-emu.mjs（エミュレータ）が見る。
bool("badge-role-watch", "P4", "バッジの作成をサーバーが見張り、練習生だけをスタッフに変える（functions/badge-role-watch.js）", async () => {
  const f = "functions/index.js"; const idx = read(f);
  const i = idx.indexOf("exports.onSupportBadgeCreated =");
  const b = i < 0 ? "" : idx.slice(i, idx.indexOf("\n);", i));
  const wired = /onDocumentCreated\(/.test(b) && /document: "supportBadges\/\{badgeId\}"/.test(b) && /database: "\(default\)"/.test(b);
  let rule = false;
  try {
    const { createRequire } = await import("node:module");
    const W = createRequire(path.join(ROOT, "functions", "index.js"))(path.join(ROOT, "functions", "badge-role-watch.js"));
    const ch = (role) => W.planRoleChange({ userId: "x" }, { role, active: true }).change;
    rule = ch("trainee") && !ch("staff") && !ch("admin") && !ch("viewer") && !ch(undefined);
  } catch (_) { rule = false; }
  const ok = wired && rule;
  return { ok, detail: ok ? "見張りあり・練習生だけ" : `結線=${wired ? "OK" : "NG"} 判定=${rule ? "OK" : "NG"}`, hits: i < 0 ? [{ file: f, line: 1 }] : [] };
});

// 決め事: 担当営業の候補はロールで絞る（有効なスタッフ・管理者だけ。練習生・閲覧のみ・倉庫は出さない＝D-ROLE-03）。 ズレID: P1
// 2026-12-13 2-4a: 絞り込みは人を選ぶ部品 people-pick.js の PURPOSE.ASSIGNEE に移した。
// 緑の条件: renderAssigneeSelect が PURPOSE.ASSIGNEE で選択肢を作り、その決まりが練習生・閲覧のみ・倉庫・無効を出さない（部品を import して実際に呼ぶ）。
bool("assignee-role-filter", "P1", "担当営業の候補をロールで絞っている（renderAssigneeSelect → people-pick.js の ASSIGNEE）", async () => {
  const f = "admin/js/case-detail.js"; const fb = functionBody(read(f), "renderAssigneeSelect");
  if (!fb) return { ok: false, detail: "関数が見つからない", hits: [] };
  const uses = /PURPOSE\.ASSIGNEE/.test(fb.body) && /(peopleOptionsHtml|peopleChoices)\(/.test(fb.body);
  let rule = false;
  try {
    const P = await importMod("admin/js/people-pick.js");
    const roles = ["staff", "admin", "trainee", "viewer", "warehouse"];
    const us = roles.map((role) => ({ _id: `${role}@x`, name: role, role, active: true })).concat([{ _id: "off@x", name: "off", role: "staff", active: false }]);
    const got = P.peopleChoices(us, P.PURPOSE.ASSIGNEE, {}).map((c) => c.id).sort().join(",");
    rule = got === "admin@x,staff@x";
  } catch (_) { rule = false; }
  const ok = uses && rule;
  return { ok, detail: !uses ? "renderAssigneeSelect が部品の ASSIGNEE を使っていない" : !rule ? "ASSIGNEE の候補に練習生・閲覧のみ・倉庫・無効が入る" : "部品の ASSIGNEE で絞っている", hits: [{ file: f, line: fb.line }] };
});

// 決め事: 人を選ぶプルダウン（担当営業・実施者・トレーナー・持ち出す人・担当トレーナー）は people-pick.js の決まり1つで作る。
//   並びは「自分→名前順」。実施者に練習生を出すのはトレーニングのときだけ（決定32）。 ズレID: P2・P7（2026-12-13 2-4a）
// 緑の条件: 各画面の関数が部品を使い、その場で localeCompare で並べ替えていない。
bool("people-pick-single", "P2/P7", "人を選ぶ候補を people-pick.js で作っている（案件詳細・実施の記録・持ち出す人・担当トレーナー）", async () => {
  const spots = [
    ["admin/js/case-detail.js", "renderAssigneeSelect", /PURPOSE\.ASSIGNEE/],
    ["admin/js/support-checklist.js", "fillPerfOptions", /PURPOSE\.PERFORMER[\s\S]*mode\s*:\s*currentPerfMode\(\)[\s\S]*PURPOSE\.TRAINER/],
    ["admin/js/supply.js", "loadPickupUsers", /PURPOSE\.PICKUP/],
    ["admin/js/learning.js", "trainerOptions", /sortPeople\(/],
    ["admin/js/support-performance.js", "peopleOptionsHtml", /pickOptionsHtml\(/],
  ];
  const hits = [];
  for (const [f, name, need] of spots) {
    const fb = functionBody(read(f), name);
    if (!fb || !need.test(fb.body) || /localeCompare/.test(fb.body)) hits.push({ file: f, line: fb ? fb.line : 0 });
  }
  return { ok: hits.length === 0, detail: hits.length ? `${hits.length}か所が部品を使っていない（${hits.map(at).join("・")}）` : "5か所とも部品を使っている", hits };
});

// 決め事: 案件（cases）の削除は管理者だけ。個別ルール match /cases/ で delete: if isAdmin()。 ズレID: R1
// 緑にするには: firestore.rules に match /cases/{id} を足し、delete は isAdmin() だけにする（create/update は職員）。
bool("cases-delete-admin", "R1", "firestore.rules に cases の個別ルールがあり、delete は管理者だけ", async () => {
  const f = "firestore.rules"; const src = read(f);
  const m = /match\s+\/cases\/\{[^}]*\}\s*\{/.exec(src);
  if (!m) return { ok: false, detail: "match /cases/ の個別ルールが無い（全体の包括ルールで職員が削除できる）", hits: [{ file: f, line: lineOf(src, src.indexOf("match /{coll}/{document=**}")) }] };
  let d = 0, end = src.length;
  for (let i = m.index + m[0].length - 1; i < src.length; i++) {
    if (src[i] === "{") d++; else if (src[i] === "}") { d--; if (d === 0) { end = i; break; } }
  }
  const body = src.slice(m.index, end);
  const del = /allow\s+[^:;]*\bdelete\b[^:;]*:\s*if\s+([^;]+);/.exec(body);
  const ok = !!del && /^\s*isAdmin\(\)\s*$/.test(del[1]);
  return { ok, detail: del ? `delete の条件: ${del[1].trim()}` : "delete の許可が無い／書き方が違う", hits: [{ file: f, line: lineOf(src, m.index) }] };
});

// 決め事: onSnapshot には、必ずエラー用の3つ目の引数を付ける（落ちたまま黙らない）。 ズレID: W1
// 緑にするには: cases.js・kanban.js の onSnapshot(ref, 成功, エラー) に、画面へエラーを出す関数を足す。
bool("snapshot-error-handler", "W1", "cases.js・kanban.js の onSnapshot すべてにエラー用の引数がある", async () => {
  const hits = []; let total = 0;
  for (const f of ["admin/js/cases.js", "admin/js/kanban.js"]) {
    const src = read(f);
    for (const c of findCalls(src, /\bonSnapshot/)) {
      if (/^\s*import/.test(src.slice(src.lastIndexOf("\n", c.idx) + 1, c.idx + 10))) continue;
      total++;
      if (c.args.length < 3) hits.push({ file: f, line: c.line });
    }
  }
  return { ok: hits.length === 0, detail: `${total}箇所中 ${hits.length}箇所に無い`, hits };
});

// 決め事: お金・書類を設定から決める画面は、設定（appConfig/settings）を黙って読まない。読めなかったら知らせて操作を止める。 ズレID: M6
//   （2026-12-12 CRM改良 2-3・決定29。読み込みは admin/js/settings-load.js の readSettings に1つ。テストは scripts/test-settings-load.mjs）
// 緑にするには: try{ getDoc(…"appConfig","settings"…) }catch(_){} をやめ、readSettings で読んで error のときに止める。
bool("settings-load-single", "M6", "出荷・請求／印刷／宛名／料金・送料設定／認定事業者の画面が、設定を readSettings で読み、黙って既定値に落とさない", async () => {
  const SILENT = /try\s*\{[^{}]*getDoc\(\s*doc\(\s*db\s*,\s*"appConfig"\s*,\s*"settings"\s*\)\s*\)[^{}]*\}\s*catch\s*\(\s*_?\s*\)\s*\{\s*\}/g;
  const hits = []; let total = 0;
  for (const f of ["admin/js/supply.js", "admin/js/supply-print.js", "admin/js/letterpack-print.js", "admin/js/pricing.js", "admin/js/partner-admin.js"]) {
    const src = read(f);
    for (const m of src.matchAll(SILENT)) hits.push({ file: f, line: lineOf(src, m.index), text: "黙って読む" });
    const reads = (src.match(/getDoc\(\s*doc\(\s*db\s*,\s*"appConfig"\s*,\s*"settings"\s*\)\s*\)/g) || []).length;
    const viaHelper = (src.match(/readSettings\(\s*\(\)\s*=>\s*getDoc\(\s*doc\(\s*db\s*,\s*"appConfig"\s*,\s*"settings"\s*\)\s*\)\s*\)/g) || []).length;
    total += reads;
    if (reads !== viaHelper) hits.push({ file: f, line: 1, text: `設定を読む ${reads} か所のうち readSettings を通すのは ${viaHelper} か所` });
  }
  return { ok: hits.length === 0, detail: `設定を読む ${total} か所・問題 ${hits.length} 件`, hits };
});

// 決め事: ステータス名の表は constants.js の STATUS_LABELS だけ（二重管理しない）。 ズレID: M9
// 緑にするには: report.js の独自の STATUS_LABELS を消し、constants.js から import する。
bool("status-labels-single", "M9", "report.js が独自のステータス名の表を持たない", async () => {
  const f = "admin/js/report.js"; const src = read(f);
  const own = /\b(const|let|var)\s+STATUS_LABELS\s*=/.exec(src);
  const imp = /import\s*\{[^}]*\bSTATUS_LABELS\b[^}]*\}\s*from\s*["'][^"']*constants\.js["']/.test(src);
  return { ok: !own && imp, detail: own ? "独自の表を持っている" : (imp ? "" : "constants.js から import していない"), hits: own ? [{ file: f, line: lineOf(src, own.index) }] : [] };
});

// 決め事: 案件詳細のステータスの選択肢も constants.js（STATUS_LABELS・PHASES）から作る（HTML に直書きしない）。 ズレID: M9（2-6a）
// 崩れたら: case-detail.html の #statusSelect の <option> を消し、case-detail.js の fillStatusOptions に任せる。
bool("status-options-single", "M9", "案件詳細のステータスの選択肢を HTML に直書きしていない（case-detail.html #statusSelect）", async () => {
  const f = "admin/case-detail.html"; const src = read(f);
  const m = /<select[^>]*id="statusSelect"[^>]*>([\s\S]*?)<\/select>/.exec(src);
  if (!m) return { ok: false, detail: "#statusSelect が見つからない", hits: [] };
  const opt = /<option\b/.exec(m[1]);
  return { ok: !opt, detail: opt ? "選択肢を直書きしている" : "", hits: opt ? [{ file: f, line: lineOf(src, m.index) }] : [] };
});

// 決め事: 日付・時刻の表示は日本時間（timeZone: "Asia/Tokyo"）。端末の時計の設定に左右されない。 ズレID: M11（2-6a）
// 崩れたら: toLocaleDateString / toLocaleTimeString と、年月日・時刻を出す toLocaleString に timeZone: "Asia/Tokyo" を足す。
//   （数値の桁区切りの toLocaleString は対象外。functions は日付の整形が0件＝12/13 の洗い出し）
//   見ないもの: 書式を変数で渡す toLocaleString("ja-JP", OPTS)・書式なしの toLocaleString("ja-JP")（数値と見分けられない）・HTML の中の script・
//   getFullYear / getDate で組み立てる日付（→ 12/13 第3段 3-3 で jst-date.js に集約済み。jst-date-single-source が見張る）
bool("date-jst", "M11", "画面のコード（admin/js・js）の日付・時刻の整形に timeZone: \"Asia/Tokyo\" がある", async () => {
  const hits = [];
  for (const f of [...walk("admin/js"), ...walk("js")]) {
    const src = read(f);
    const re = /\.toLocale(DateString|TimeString|String)\(/g; let m;
    while ((m = re.exec(src))) {
      const args = callArgs(src, m.index + m[0].length - 1).join(",");
      if (m[1] === "String" && !/\b(year|month|day|hour|minute|weekday)\s*:/.test(args)) continue; // 数値の桁区切り
      if (!/timeZone\s*:\s*["']Asia\/Tokyo["']/.test(args)) hits.push({ file: f, line: lineOf(src, m.index), text: m[0] });
    }
  }
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: 認定パートナー向けの書類（partner-doc.js）も「接続サポート等経費（伴走支援費）」と書く（D-MONEY-18・12/13 決定4）。 ズレID: M12（2-6a）
// 崩れたら: 「伴走支援費」を単独で書かず、「接続サポート等経費（伴走支援費）」にする（コメントは対象外）。
bool("partner-doc-fee-name", "M12", "認定パートナー向けの書類（partner-doc.js）で「伴走支援費」を単独で使っていない", async () => {
  const hits = grepFiles(["admin/js/partner-doc.js"], /(?<!（)伴走支援費(?!）)/g, { skipComment: true });
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: マニュアルは画面の実際のタブ名で書く。出荷の画面に「在庫・発注」というタブは無い（タブは「在庫・商品」「発注（→AB Circle）」）。 ズレID: W2（2-6a・12/13 決定5）
bool("manual-supply-tabs", "W2", "マニュアル2本に「「在庫・発注」タブ」と書いていない（実際のタブ名で書く）", async () => {
  const hits = grepFiles(["MANUAL.md", "admin/manual.html"], /「在庫・発注」タブ/g);
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: ステータス欄の説明（data-tip）は実際の動きのとおり（失注は理由を選ぶ・完了は取りこぼしの確認・8〜12 は請求書の確認・承諾書の流れの止め）。 ズレID: W6（2-6a）
bool("status-tip", "W6", "案件詳細のステータス欄の説明が、承諾書の流れの止めと請求書の確認に触れている", async () => {
  const f = "admin/case-detail.html"; const src = read(f);
  const m = /id="statusSelect"[^>]*data-tip="([^"]*)"|data-tip="([^"]*)"[^>]*id="statusSelect"/.exec(src);
  const tip = m ? (m[1] || m[2]) : "";
  const ok = /承諾書/.test(tip) && /請求書/.test(tip) && /理由/.test(tip) && !/伴走支援実施済以降/.test(tip);
  return { ok, detail: ok ? "" : "説明が実際の動きと合っていない", hits: ok ? [] : [{ file: f, line: m ? lineOf(src, m.index) : 1 }] };
});

// 決め事: 画面内マニュアル（admin/manual.html）と MANUAL.md は片方だけ直さない（1本化は改修後に決める・12/13 決定9）。 ズレID: W7（2-6a）
// 崩れたら: 両方の「最終更新:」の先頭の日付をそろえる（直した日・直した中身を両方に書く）。
bool("manual-twin-date", "W7", "MANUAL.md と画面内マニュアルの「最終更新」の先頭の日付が同じ", async () => {
  const d = (f) => (/最終更新:\s*(\d{4}-\d{2}-\d{2})/.exec(read(f)) || [])[1] || "";
  const a = d("MANUAL.md"), b = d("admin/manual.html");
  return { ok: !!a && a === b, detail: `MANUAL.md ${a || "なし"}／manual.html ${b || "なし"}`, hits: a === b ? [] : [{ file: "admin/manual.html", line: 1 }] };
});

// 決め事: シミュレーターに料金を直書きしない（定価・上限・最大台数は estimate-pricing.js、仕入は商品マスタの卸値）。 ズレID: M3（2-2c で直した・決定24・25）
// 崩れたら: simulator.js・simulator-model.js・simulator.html に足した料金の数字を消し、正本から読む（scripts/test-simulator-model.mjs も赤になる）。
// 対象の数字: 定価 14,500・6,500／上限 64,000・55,000・42,000／仕入の段 BT 7,650・7,520・7,050・USB-A 3,580・3,490・2,950
//   （USB の 11〜30台 3,000 は寄付の 3,000 と区別できないので見ない）
const SIM_PRICE_LITERAL = /(?<![\d,.])(14,?500|6,?500|64,?000|55,?000|42,?000|7,?650|7,?520|7,?050|3,?580|3,?490|2,?950)(?!\d)/g;
bool("simulator-price-single", "M3", "売上シミュレーター（simulator.js・simulator-model.js・simulator.html）に料金の数字を直書きしていない", async () => {
  const hits = grepFiles(["admin/js/simulator.js", "admin/js/simulator-model.js", "admin/simulator.html"], SIM_PRICE_LITERAL);
  return { ok: hits.length === 0, detail: hits.length ? `${hits.length}件` : "0件", hits };
});

// 決め事: 認定パートナー向けの「募集のご案内」（partner-doc.js の briefingHTML）に料金の数字を直書きしない。
//   上限・伴走支援費は estimate-pricing.js、卸価格は料金・送料設定（appConfig.settings.partnerPricing）、粗利はそこから計算。
//   「パススルー」（卸は AB Circle 仕入と同額）とも書かない（2026-06-13 の決定と食い違う）。 ズレID: N10（2-2e で直した・決定28）
// 崩れたら: briefingHTML に足した金額を消し、briefingPricing（正本と設定から作る）の値を使う（scripts/test-partner-doc.mjs も赤になる）。
//   見る範囲は「// ---- 説明資料の金額」の印からファイルの最後まで（金額の計算 briefingPricing と briefingHTML。協定書は範囲外）・コメント行は除く。
//   金額は「¥ のあとに1〜9」「3桁区切り」「4桁以上の数字（年は除く）」で拾う。出力の検査は scripts/test-partner-doc.mjs（ありえない値に差し替える）。
const BRIEF_PRICE_LITERAL = /¥\s*[1-9][\d,]*|(?<![\d#])\d{1,3},\d{3}(?!\d)|(?<![\d#\w])[1-9]\d{3,}(?![\d年])/g;
bool("partner-doc-price-single", "N10", "募集のご案内（partner-doc.js の金額の計算と briefingHTML）に料金の数字を直書きせず、「パススルー」とも書いていない", async () => {
  const f = "admin/js/partner-doc.js"; const src = read(f);
  const i = src.indexOf("// ---- 説明資料の金額");
  if (i < 0 || src.indexOf("export function briefingHTML") < i) return { ok: false, detail: "説明資料の金額の印が見つからない", hits: [] };
  const hits = [];
  const masked = src.slice(i).split("\n").map((l) => (/^\s*\/\//.test(l) ? "" : l)).join("\n"); // コメント行は空にして行番号を保つ
  for (const m of masked.matchAll(BRIEF_PRICE_LITERAL)) hits.push({ file: f, line: lineOf(src, i + m.index), text: m[0] });
  const pass = /パススルー/.exec(src);
  if (pass) hits.push({ file: f, line: lineOf(src, pass.index), text: "パススルー" });
  return { ok: hits.length === 0, detail: hits.length ? `${hits.length}件` : "0件", hits };
});

// 決め事: 事業所を直したら、まだ出していない出荷の届け先の写しも直す（下書きは直す・依頼済みは直さず知らせる）。
//   ズレID: N6（2-2d で直した・決定26・27・D-SHIP-10）
// 崩れたら: functions/index.js の updateOffice から syncOfficeShipments を呼び、判定は office-merge の shipmentSyncPlan を使う。
//   練習モードの代役（practice-stubs.js）も同じにする（scripts/test-office-merge-emu.mjs の 13 と test-office-ui.mjs も赤になる）。
bool("office-ship-sync", "N6", "事業所の編集（updateOffice と練習モードの代役）が、まだ出していない出荷の届け先の写しを shipmentSyncPlan で直している", async () => {
  const fn = read("functions/index.js"), st = read("admin/js/practice-stubs.js");
  const i = fn.indexOf("exports.updateOffice = onCall(");
  const ub = i < 0 ? "" : fn.slice(i, fn.indexOf("\nexports.", i + 10));
  const sync = fn.slice(Math.max(0, fn.indexOf("async function syncOfficeShipments")), i < 0 ? undefined : i);
  const okFn = /await syncOfficeShipments\(/.test(ub) && /om\.shipmentSyncPlan\(/.test(sync);
  const okSt = /await syncOfficeShipmentsPractice\(/.test(st) && /shipmentSyncPlan\(before, after/.test(st);
  return { ok: okFn && okSt, detail: !okFn ? "updateOffice が出荷の届け先を直していない" : (!okSt ? "練習モードの代役が出荷の届け先を直していない" : ""), hits: [] };
});

// 決め事: HTMLエスケープ関数は admin/js/html-escape.js の esc 1つ（& < > " ' の5文字・null と undefined だけ空。12/13 2-7 決定1）。 ズレID: M7
// 残り（max 1）: 公開の承諾書ページ js/order-consent-page.js は import できない普通のスクリプトなので、同じ中身の写しを持つ（12/13 2-7 決定2）。
// 崩れたら: 足した自前の関数を消し、import { esc } from "./html-escape.js" にする（scripts/test-html-escape.mjs）
// 名前ではなく中身（"&amp;" や "&lt;" に置き換える正規表現）で数える。名前の違う関数（例 escH）やその場の置き換えも拾う（2-7 レビュー低1・低2）
count("escape-fn-count", "M7", "HTMLの文字の自前の置き換え（& や < を置き換える正規表現）の数（admin/js・js。正本 html-escape.js を除く）", async () => {
  const hits = grepFiles([...walk("admin/js"), ...walk("js")].filter((f) => !f.endsWith("html-escape.js")),
    /\.replace\(\/&\/g,\s*["']&amp;["']\)|\.replace\(\/<\/g,\s*["']&lt;["']\)|\/\[&<>"']*\]\/g/g, { skipComment: true });
  // 1行に「& と <」のように並んでいても、置き換えの塊1つとして数える
  const lines = [...new Map(hits.map((h) => [`${h.file}:${h.line}`, h])).values()];
  return { count: lines.length, hits: lines };
});

// 決め事: ロールの判定は admin/js/role-rules.js に集約し、画面のコードでロールの文字列を直接比べない。 ズレID: M10（2026-12-12 2-1d）
// 数えるもの（コメント行・行末のコメントを除く）: ロール名（admin・staff・viewer・trainee・warehouse）との比較（x === "admin"・"admin" === x）、
//   ロール名を含む配列（["admin","staff"]・["warehouse"]）、.includes("admin")。
//   ロールでない同じ単語は数えない: allow（許可の段階 "viewer"/"editor"/"admin"/"warehouse"）・createdVia（見積もりの作り手 "staff"/"web"）。
// 除くファイル: role-rules.js（正本）／warehouse-rules.js（Functions とバイト単位で共有する保管場所の判定。
//   ロールの部分は scripts/test-role-rules.mjs が role-rules.js と同じ答えか確かめる）。
// 残り（max）: 人を選ぶ候補の絞り込み6件（2-4a で supply.js の1件を people-pick.js に移した。残りは 2-4b の育成で直す）と、
//   sidebar.js の3件（module でない古い形式で import できない。メニューの出し分けだけで、画面に入れるかは gateRole が決める）。
// 緑にするには: 比較を role-rules.js の hasRole・isAdmin・canEdit・roleAllows に置き換える（max を下げていく）。
const ROLE_LITERAL_RE = (() => {
  const Q = `["'](admin|staff|viewer|trainee|warehouse)["']`;
  // ロールでない同じ単語（allow・createdVia）は外す。=== の2文字目から一致しないよう、直前が = か ! の位置も外す
  const notRole = "(?<![!=])(?<!\\b(?:allow|createdVia)\\s*)";
  return new RegExp(`${notRole}[!=]==?\\s*${Q}|${Q}\\s*[!=]==?|\\[\\s*(?:["'][^"']*["']\\s*,\\s*)*${Q}\\s*[,\\]]|\\.includes\\(\\s*${Q}\\s*\\)`, "g");
})();
count("role-literal-count", "M10", "画面のコードでのロールの直書き（admin/js・role-rules.js と warehouse-rules.js を除く）", async () => {
  const files = walk("admin/js").filter((f) => !/\/(role-rules|warehouse-rules)\.js$/.test(f));
  const hits = [];
  for (const f of files) read(f).split("\n").forEach((ln, i) => {
    if (ln.trim().startsWith("//")) return;
    const code = ln.replace(/\s\/\/.*$/, ""); // 行末のコメントも除く
    const m = code.match(ROLE_LITERAL_RE); // 1行に比較が2つあっても1件と数える（行で数える）
    if (m) hits.push({ file: f, line: i + 1, text: m[0] });
  });
  return { count: hits.length, hits };
});

// 決め事: 円の表示は admin/js/money-format.js（Functions は写しの functions/money-format.js）の yen を通す。自前の yen を作らない・その場で "¥" を付けない
//   （決定22: マイナスは −¥1,000／決定23: 空と0円は今の見え方＝会計は未確認・報告書は —）。 ズレID: M5
// 例外: 見積もりの価格ロジック estimate-pricing.js（公開ページと同じ中身の普通のスクリプトで読み込めない・正の整数だけ）。公開ページは yen-public（N9）で数える。
const YEN_DEF = /\bfunction\s+(yen|fmtYen|yenText|yenH|yenL|jpy)\s*\(|\b(const|let|var)\s+(yen|fmtYen|yenText|yenH|yenL|jpy)\s*=/;
bool("yen-single", "M5", "円の表示関数の定義と、その場で「¥」を付ける整形が money-format.js の外に無い（admin/js・functions・admin の HTML）", async () => {
  const inline = /(["'`]¥["'`]\s*\+)|¥\$\{/; // 「¥${yen(x)}」も ¥ が二重になるので拾う
  const own = new Set([["admin", "js", "money-format.js"], ["functions", "money-format.js"], ["admin", "js", "estimate-pricing.js"], ["functions", "estimate-pricing.js"]].map((a) => path.join(...a)));
  const hits = [];
  const htmls = fs.readdirSync(path.join(ROOT, "admin")).filter((f) => f.endsWith(".html")).map((f) => path.join("admin", f)); // 画面の HTML に直接書いたスクリプト
  for (const f of [...walk("admin/js"), ...walk("functions"), ...htmls]) {
    if (own.has(f)) continue;
    const isHtml = f.endsWith(".html");
    let inScript = !isHtml; // HTML は <script> の中だけを見る
    read(f).split("\n").forEach((ln, i) => {
      if (isHtml) {
        if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(ln)) inScript = true;
        const was = inScript;
        if (/<\/script>/i.test(ln)) inScript = false;
        if (!was) return;
      }
      const tr = ln.trim();
      if (tr.startsWith("//") || tr.startsWith("*")) return;
      const code = ln.replace(/\/\/.*$/, "");
      if (YEN_DEF.test(code) || inline.test(code)) hits.push({ file: f, line: i + 1 });
    });
  }
  return { ok: hits.length === 0, detail: `${hits.length}件${hits.length ? `（${hits.slice(0, 3).map(at).join("・")}）` : ""}`, hits };
});

// 決め事: 公開ページの円の表示も money-format.js と同じ決まりにする。 ズレID: N9
// 緑にするには: 公開ページ（mitsumori.html・js/order-consent-page.js）は普通のスクリプトで部品を読み込めない。
//   公開ページを出す回で、写しを1つにして一致テストで縛る（max を下げていく）。
count("yen-public", "N9", "公開ページの円の表示関数の自前の定義（js・ルート直下の html）", async () => {
  const hits = grepFiles([...walk("js"), ...topFiles([".html"])], new RegExp(YEN_DEF.source, "g"));
  return { count: hits.length, hits };
});

// 決め事: 旧電話番号は対外的に使わない。連絡先はサポートデスクの番号だけ。 ズレID: D-NAME-02
// 緑にするには: 旧番号が出たら、サポートデスクの番号に直す。（文字列は連結して作る＝表記チェックに引っかからないように）
count("old-phone-zero", "D-NAME-02", "旧電話番号がコード（admin・js・functions・ルート直下の html）に0件", async () => {
  const old = "050-6872" + "-9884";
  const files = [...walk("admin", [...TEXT_EXT]), ...walk("js", [...TEXT_EXT]), ...walk("functions", [...TEXT_EXT]), ...topFiles([".html"])];
  const hits = grepFiles(files, new RegExp(old.replace(/-/g, "[-‐ー−]"), "g"));
  return { count: hits.length, hits };
});

// 決め事: 法人名は NPO法人タダカヨ。登記上の正式名称の別表記を使わない。 ズレID: D-NAME-01
// 緑にするには: 見つかった箇所を「NPO法人タダカヨ」に直す。（文字列は連結して作る）
count("corp-name", "D-NAME-01", "旧表記の法人名がコードと MANUAL.md に0件", async () => {
  const bad = "特定非営利活動法人" + "タダカヨ";
  const files = [...walk("admin", [...TEXT_EXT]), ...walk("js", [...TEXT_EXT]), ...walk("functions", [...TEXT_EXT]), ...topFiles([".html"]), "MANUAL.md"];
  return { count: grepFiles(files, new RegExp(bad, "g")).length, hits: grepFiles(files, new RegExp(bad, "g")) };
});

// 決め事: 画面・書類での呼び名は決定7（「認定事業者」の件数を増やさない。直すたびに max を下げる）。 ズレID: 決定7
// 緑にするには: 画面・書類の「認定事業者」を決定どおりの呼び名に直し、known の max を実測値まで下げる。
// マニュアルの変更履歴の行（「| 2026-09-13 |」で始まる表の行）と「最終更新:」の行は過去の記録なので、言葉の見張りでは数えない
const isHistoryLine = (h) => {
  if (!(h.file === "MANUAL.md" || h.file.endsWith("manual.html"))) return false;
  const ln = read(h.file).split("\n")[h.line - 1] || "";
  return /^\|\s*20\d\d-\d\d-\d\d/.test(ln) || ln.includes("最終更新:") || ln.includes("data-old-names"); // 呼び名の移り変わりを説明する FAQ（画面内マニュアル）も過去の経緯
};

// 決め事: 呼び名は「認定パートナー」（12/12 決定・12/13 2-6b 決定7）。画面・書類・公開ページ・Chat とメールの文面・MANUAL.md に「認定事業者」を書かない。 ズレID: W3（2-6b）
// 例外: 協定書 第9条の「認定パートナー（旧称：認定事業者）」だけ（すでに結んだ協定書の名前の使用をそのまま続けられるように）。
//   過去の記録（docs・HANDOFF・技術メモの経緯・マニュアルの変更履歴と最終更新の行）と、画面に出ないコメントは数えない。
bool("partner-name-count", "W3", "画面・書類・公開ページ・Functions の文面・MANUAL.md に「認定事業者」が無い（協定書の旧称の1か所を除く・コメント行を除く）", async () => {
  const files = [...walk("admin", [".html", ".css"]), ...walk("admin/js"), ...walk("js"), ...topFiles([".html"]), ...walk("functions", [".js", ".mjs", ".cjs"]), "MANUAL.md"];
  const hits = grepFiles(files, /(?<!旧称：)認定事業者/g, { skipComment: true }).filter((h) => !isHistoryLine(h));
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: 状態5 の名前は「担当営業決定」（12/13 2-6b 決定6）。「担当者」は事業所の窓口の方の意味だけにする。 ズレID: W4（2-6b）
// 例外: 前の名前で残った対応記録を読むための STATUS_LABEL_ALIASES（constants.js）だけ。
bool("status5-name", "W4", "画面・Functions・MANUAL.md に旧名「担当者決定」が無い（読み替えの表 STATUS_LABEL_ALIASES を除く・コメント行を除く）", async () => {
  const files = [...walk("admin", [".html", ".css"]), ...walk("admin/js"), ...walk("js"), ...walk("functions", [".js", ".mjs", ".cjs"]), "MANUAL.md"];
  const hits = grepFiles(files, /担当者決定/g, { skipComment: true })
    .filter((h) => !isHistoryLine(h))
    .filter((h) => !/STATUS_LABEL_ALIASES|^\s*5:\s*\["担当者決定"\]/.test(read(h.file).split("\n")[h.line - 1]));
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: 言葉の正本は docs/CRM_用語集.md（12/13 2-6b 決定3）。 ズレID: W3（2-6b）
bool("glossary-exists", "W3", "用語集 docs/CRM_用語集.md があり、認定パートナー・担当営業・出荷と発送・見積もりと見積書を書いている", async () => {
  const f = "docs/CRM_用語集.md";
  if (!fs.existsSync(path.join(ROOT, f))) return { ok: false, detail: "用語集が無い", hits: [] };
  const src = read(f);
  const need = ["認定パートナー", "担当営業", "出荷", "発送", "見積もり", "見積書", "接続サポート等経費（伴走支援費）"].filter((w) => !src.includes(w));
  return { ok: need.length === 0, detail: need.length ? `書いていない言葉: ${need.join("・")}` : "", hits: [] };
});

// 決め事: 書類に出す人名（発注書の代表者・発注者・印、見積書の担当、認定パートナー向け資料の連絡先）はコードに書かず、
//   設定（appConfig/settings）から読む。空なら書類を作らずに止める（12/13 2-6 決定2・2-6c）。 ズレID: M8（2-6c）
// 崩れたら: 足した人名を消し、admin/js/doc-people.js の poPeople・quoteIssuerStaff・partnerContact を通す（scripts/test-doc-people.mjs）
bool("doc-people-from-settings", "M8", "発注書・見積書・説明資料・公開の見積もりページに人名を直書きしていない（コメント行を除く）", async () => {
  const files = ["admin/js/po-doc.js", "admin/js/supply-print.js", "admin/js/supply.js", "admin/js/quote-doc.js",
    "admin/js/quote-group-doc.js", "admin/js/partner-doc.js", "admin/js/partner-admin.js", "admin/settings.html", "mitsumori.html"];
  // HTML コメントの部分だけを除いてから探す（同じ行に人名とコメントがあっても見逃さない）
  const NAME = /次田|佐藤\s?拡史|yoshinao-tsukuda@/;
  const hits = grepFiles(files, /次田|佐藤\s?拡史|yoshinao-tsukuda@/g, { skipComment: true })
    .filter((h) => NAME.test(read(h.file).split("\n")[h.line - 1].replace(/<!--.*?-->/g, "")));
  return { ok: hits.length === 0, detail: `${hits.length}件`, hits };
});

// 決め事: 団体の代表電話番号（サポートデスク）の正本は admin/js/org-contact.js の ORG_PHONE 1つ（12/13 第3段 3-2 決定）。 ズレID: T3-2
// 写し（import できないので同じ番号を書いてある）: warehouse-rules.js と functions/warehouse-rules.mjs（import なしの共有部品）・
//   admin/manual.html・mitsumori.html・js/order-consent-page.js（公開ページ）。承諾書の文面（consent-document.js 2つ）は凍結なので対象外。
//   設定の partnerContactPhone（別の連絡先）の欄（admin/settings.html）は、入力例として同じ番号が書いてあるだけなので除く。
// 崩れたら: 直書きした番号を ORG_PHONE に置き換える（admin/js の部品）。写しの番号が違うときは org-contact.js の番号に揃える
//   （warehouse-rules.js を直したら cp admin/js/warehouse-rules.js functions/warehouse-rules.mjs）
bool("org-phone-single-source", "T3-2", "代表電話番号の直書きが、正本 org-contact.js・決めた写し・承諾書の文面の外に無く、写しの番号が正本と同じ（コメント行を除く）", async () => {
  const SRC = "admin/js/org-contact.js";
  const COPIES = ["admin/js/warehouse-rules.js", "functions/warehouse-rules.mjs", "admin/manual.html", "mitsumori.html", "js/order-consent-page.js"];
  const FROZEN = ["admin/js/consent-document.js", "functions/consent-document.js"]; // 承諾書の文面は凍結（D-ORDER-02）
  const PLACEHOLDER = ["admin/settings.html"]; // partnerContactPhone 欄の入力例（placeholder）。別の連絡先の欄なので、番号の例として残す
  const allowed = new Set([SRC, ...COPIES, ...FROZEN, ...PLACEHOLDER]);
  const adminHtml = fs.readdirSync(path.join(ROOT, "admin")).filter((f) => f.endsWith(".html")).map((f) => path.join("admin", f));
  const files = [...walk("admin/js", [...TEXT_EXT]), ...walk("js", [...TEXT_EXT]), ...walk("functions", [...TEXT_EXT]), ...topFiles([".html"]), ...adminHtml, ...walk("scripts/quote-cover")]; // 見積の表紙（社外に出す）も（3-2 レビュー低4）
  const m = fs.existsSync(path.join(ROOT, SRC)) ? read(SRC).match(/ORG_PHONE\s*=\s*["']([^"']+)["']/) : null;
  if (!m) return { ok: false, detail: "org-contact.js に ORG_PHONE が無い", hits: [] };
  const src = m[1];
  // 探す番号の型は正本の値から作る（区切りの揺れも拾う）。番号を変えたあとに新しい番号を直書きしても見逃さない（3-2 レビュー低1）。
  // 今の番号（050-8894-9502）も、番号を変えたあとの取り残しとして探し続ける
  const sepRe = (tel) => tel.replace(/\D/g, "").replace(/^(\d{3})(\d{4})(\d{4})$/, "$1[-‐ー−]?$2[-‐ー−]?$3");
  const PHONE = new RegExp([...new Set([sepRe(src), sepRe("050-8894-9502")])].join("|"), "g");
  const stray = grepFiles(files.filter((f) => !allowed.has(f)), PHONE, { skipComment: true });
  const wrong = [];
  for (const f of COPIES) {
    if (!fs.existsSync(path.join(ROOT, f))) { wrong.push({ file: f, line: 0 }); continue; }
    // 写しに正本の番号が無ければずれ。正本と違う「今の番号の取り残し」もずれ。
    // 写しにある別の正当な番号（例: 別の保管場所の電話）は数えない（3-2 レビュー低2）
    if (!read(f).includes(src)) wrong.push({ file: f, line: 0 });
    for (const h of grepFiles([f], PHONE, { skipComment: true })) if (h.text !== src) wrong.push(h);
  }
  const hits = [...stray, ...wrong];
  return { ok: hits.length === 0, detail: `${stray.length}件の直書き・${wrong.length}件の写しのずれ${hits.length ? `（${hits.slice(0, 3).map(at).join("・")}）` : ""}`, hits };
});

// 決め事: 日付の組み立て（年・月・日・時・曜日を取り出す）は、端末の時計のゲッター（getFullYear / getMonth / getDate / getHours / getDay）を使わず、
//   JST 固定の正本 admin/js/jst-date.js を通す（12/13 第3段 3-3 決定）。 ズレID: T3-3
//   端末の時計の地域が日本以外・JST の 0:00〜9:00 のとき、入金予定日・期限が1日ずれるのを防ぐ。getUTC* は端末の時計に左右されないので対象外。
//   許可: 正本 jst-date.js ／ zip-store.js（ZIP の DOS 日時は仕様上ローカル時刻で書く決まり。JST に直すと仕様と合わない）。
//   公開ページ mitsumori.html は admin の部品を import できないので、jst-date.js と同じ式の写し（jstParts・jstAddMonths）を中に持つ。
//   写しは getUTC* で書いてあり許可リストには入れない（ゲッターを使い始めたら赤）。写しが消えていないかも見る。
//   独自の JST ヘルパを持つ import なしのファイル（first-contact.js＝functions とバイト同一・order-consent-rules.js＝Functions の写し）は
//   端末の時計のゲッターを使っていないので、この見張りの対象外（jst-date.js のヘッダに理由を書いてある）。
// 崩れたら: ゲッターで組み立てている箇所を jstParts / jstYmd / jstJaDate / jstMonthKey / jstMonthEnd（admin/js/jst-date.js）に置き換える。
//   本当にローカル時刻が要る箇所（ZIP のような仕様上の例外）だけ ALLOWED に足し、理由を上に書く。functions と js/vendor・admin/js/vendor は対象外。
bool("jst-date-single-source", "T3-3", "画面のコード（admin/js・js・html）に端末の時計で日付を組み立てる書き方（getFullYear などのゲッター・setMonth などのセッター・new Date(年, 月, …)）が無い（正本 jst-date.js・zip-store.js を除く・コメント行を除く）。公開ページは JST の写しを持つ", async () => {
  const ALLOWED = new Set(["admin/js/jst-date.js", "admin/js/zip-store.js"]);
  const adminHtml = fs.readdirSync(path.join(ROOT, "admin")).filter((f) => f.endsWith(".html")).map((f) => path.join("admin", f));
  const files = [...walk("admin/js"), ...walk("js"), ...topFiles([".html"]), ...adminHtml].filter((f) => !ALLOWED.has(f));
  // ゲッターに加え、端末の時計で日付を動かすセッター（setMonth など）と、端末の時計で日付を作る new Date(年, 月, …) も拾う（3-3 レビュー低3）
  const hits = grepFiles(files, /\.(getFullYear|getMonth|getDate|getHours|getMinutes|getSeconds|getDay|setFullYear|setMonth|setDate|setHours|setMinutes)\(|new Date\(\s*[^()'"`,]+,/g, { skipComment: true });
  const copyOk = fs.existsSync(path.join(ROOT, "mitsumori.html")) && /function jstParts\(/.test(read("mitsumori.html")) && /function jstAddMonths\(/.test(read("mitsumori.html"));
  const hasSrc = fs.existsSync(path.join(ROOT, "admin/js/jst-date.js"));
  const ok = hits.length === 0 && copyOk && hasSrc;
  return { ok, detail: `${hits.length}件の端末の時計のゲッター${hits.length ? `（${hits.slice(0, 3).map(at).join("・")}）` : ""}${copyOk ? "" : " / mitsumori.html の JST の写しが無い"}${hasSrc ? "" : " / 正本 jst-date.js が無い"}`, hits };
});

// 決め事: ホームの「今日やること」の出荷のリンクは、件数と同じ区分（ship-flow.js の todoKeyOf）で出荷の画面を絞って開く（12/13 2-6c）。 ズレID: W5（2-6c）
// 崩れたら: dashboard.js のリンクに &todo=<区分> を付け、supply.js の ?todo= の受け口（todoFilter）を戻す
bool("home-ship-links", "W5", "ホームの出荷のリンク5つが ?todo= を渡し、出荷の画面がそれを todoKeyOf で受け取る", async () => {
  const dash = read("admin/js/dashboard.js"), sup = read("admin/js/supply.js");
  const keys = ["draft", "requested", "unbilled", "unpaid", "noReceipt"];
  const missing = keys.filter((k) => !dash.includes(`/supply.html?tab=shipments&todo=${k}"`));
  const recv = /get\("todo"\)/.test(sup) && /todoKeyOf\(s\)===todoFilter/.test(sup);
  return { ok: missing.length === 0 && recv, detail: [missing.length ? `渡していない区分: ${missing.join("・")}` : "", recv ? "" : "出荷の画面に受け口が無い"].filter(Boolean).join(" / "), hits: [] };
});

// ---------- 実行と判定 ----------
const fmtHits = (hits) => hits.slice(0, 3).map(at).join(", ") + (hits.length > 3 ? " ほか" : "");
let red = 0, pass = 0, known = 0;
const seen = new Set();

// count 型の既知のズレは、上限 max（0以上の整数）が必須。無いと増えても減っても気づけない
for (const c of checks) {
  const k = KNOWN[c.id];
  if (c.kind === "count" && k && !(Number.isInteger(k.max) && k.max >= 0)) {
    red++; console.log(`FAIL  ledger-known-gaps.json の ${c.id} に上限 max（整数）が無い`);
  }
}

for (const c of checks) {
  seen.add(c.id);
  const k = KNOWN[c.id];
  let r;
  try { r = await c.run(); } catch (e) { r = { crashed: true, detail: e.message }; }
  const head = `[${c.zure}] ${c.id}: ${c.desc}`;

  // チェック自体が動かなかったときは、既知のズレでも必ず赤（ファイルの改名などで見張りが黙って死ぬのを防ぐ）
  if (r.crashed || (c.kind === "count" && !Number.isFinite(r.count))) {
    red++; console.log(`FAIL  ${head} — チェックが動かなかった（${r.detail ?? "件数が数値でない"}）。ファイル名や書き方が変わったなら、チェックを直す`);
    continue;
  }

  if (c.kind === "bool") {
    const where = r.hits?.length ? ` 場所: ${fmtHits(r.hits)}` : "";
    if (!k) {
      if (r.ok) { pass++; console.log(`PASS  ${head}${r.detail ? ` (${r.detail})` : ""}`); }
      else { red++; console.log(`FAIL  ${head} — 決め事が崩れた。${r.detail}${where}`); }
    } else if (r.ok) {
      red++; console.log(`FAIL  ${head} — ズレが直ったので ledger-known-gaps.json から ${c.id} を外す`);
    } else { known++; console.log(`既知  ${head} — ${r.detail}${where}`); }
  } else {
    const n = r.count; const where = r.hits?.length ? ` 場所: ${fmtHits(r.hits)}` : "";
    if (!k) {
      if (n === 0) { pass++; console.log(`PASS  ${head} (0件)`); }
      else { red++; console.log(`FAIL  ${head} — ${n}件ある（0件が決め事）${where}`); }
    } else if (n === 0) {
      red++; console.log(`FAIL  ${head} — 0件になったので ledger-known-gaps.json から ${c.id} を外す`);
    } else if (n > k.max) {
      red++; console.log(`FAIL  ${head} — 増えた: ${n}件（既知の上限 ${k.max}）${where}`);
    } else if (n < k.max) {
      red++; console.log(`FAIL  ${head} — 減った: ${n}件（既知の上限 ${k.max}）。ledger-known-gaps.json の ${c.id} の max を ${n} に下げる`);
    } else { known++; console.log(`既知  ${head} — ${n}件（上限 ${k.max} と同じ）${where}`); }
  }
}

for (const id of Object.keys(KNOWN)) {
  if (!seen.has(id)) { red++; console.log(`FAIL  ledger-known-gaps.json に、チェックの無い id がある: ${id}（外す）`); }
}

console.log(`\n集計: PASS ${pass} ／ 既知のズレ ${known} ／ 赤 ${red}（全${checks.length}チェック）`);
if (red) { console.log("→ 赤あり。決め事が崩れたか、ledger-known-gaps.json の更新が要ります。"); process.exit(1); }
console.log("→ OK（崩れなし）。");
