// 業務報告で請求済みの報酬を、請求の記録（rewardClaims）に取り込む（2027-01-01・最初の1回だけ使う）。
//   node scripts/import-reward-claims.mjs --file <JSON>            書かずに、何件をどう入れるかだけ出す（既定）
//   node scripts/import-reward-claims.mjs --file <JSON> --apply    取り込む。すでにある記録は変えない・取り消した記録は戻さない。中身を変えた JSON での2回目は止める
// JSON: [{ caseNumber, userName, slot("support"か"triage"), month, amount, date, note }]。人の報酬が入るので、JSON はリポジトリに置かない。
// タダカヨの認証で動かす: zsh -ic 'gcp run tadakayo node scripts/import-reward-claims.mjs --file …'
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { claimIdOf } from "../admin/js/reward-core.js";

export const nameKey = (s) => String(s || "").normalize("NFKC").replace(/\s/g, "").replace(/﨑/g, "崎").replace(/髙/g, "高").replace(/斎|齊/g, "齋");

/** 取り込む行 → 書く文書。同じ案件・人の2件目からは、文書IDの末尾に番号を付ける（画面では「二重に請求」と出る） */
export function planImport(items, cases, users, canceledIds = []) {
  const canceled = new Set(canceledIds);
  const byNum = new Map(cases.map((c) => [Number(c.caseNumber), c]));
  const byName = new Map();
  for (const u of users) { const k = nameKey(u.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(u); }
  const docs = [], errors = [], seen = new Map();
  for (const it of items) {
    const us = byName.get(nameKey(it.userName)) || [];
    const c = it.caseNumber == null ? null : byNum.get(Number(it.caseNumber));
    if (us.length !== 1) { errors.push({ it, why: us.length ? "同じ名前の人が2人以上います" : "CRM に登録がない人です" }); continue; }
    if (it.caseNumber != null && !c) { errors.push({ it, why: "案件が見つかりません" }); continue; }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(it.month || "") || !(Number.isInteger(it.amount) && it.amount > 0)) { errors.push({ it, why: "月か金額の形が正しくありません" }); continue; }
    if (!["support", "triage"].includes(it.slot)) { errors.push({ it, why: "区分（slot）がありません" }); continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || "")) { errors.push({ it, why: "日付の形が正しくありません" }); continue; }
    const userId = String(us[0].id).toLowerCase();
    const base = c ? claimIdOf(c.id, userId, it.slot) : `unknown__${userId}__${it.slot}__${it.date}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const id = n === 1 ? base : `${base}__${n}`;
    if (canceled.has(id)) { errors.push({ it, why: "取り消した記録なので、戻しません" }); continue; }
    docs.push({ id, data: {
      caseId: c ? c.id : "", caseNumber: c ? c.caseNumber : "", officeName: c ? c.officeName || "" : "", serviceType: c ? c.serviceType || "" : "",
      userId, userName: us[0].name, slot: it.slot, roles: [], amount: it.amount, doneMonth: null, month: it.month, source: "import", reportDate: it.date || "", note: it.note || "",
    } });
  }
  return { docs, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : ""; };
  const apply = process.argv.includes("--apply");
  const items = JSON.parse(readFileSync(arg("--file"), "utf8"));
  const require = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../functions/index.js"));
  const admin = require("firebase-admin");
  admin.initializeApp({ projectId: process.env.FIRESTORE_EMULATOR_HOST ? process.env.GCLOUD_PROJECT : "kjk-tadakayo" });
  const db = admin.firestore();
  const [hs, old, cs, us] = await Promise.all([db.collection("rewardClaimHistory").select("claimId").get(), db.collection("rewardClaims").where("source", "==", "import").select().get(), db.collection("cases").select("caseNumber", "officeName", "serviceType").get(), db.collection("users").select("name").get()]);
  const { docs, errors } = planImport(items, cs.docs.map((d) => ({ id: d.id, ...d.data() })), us.docs.map((d) => ({ id: d.id, ...d.data() })), hs.docs.map((d) => d.data().claimId));
  const sum = (l) => l.reduce((s, x) => s + x.data.amount, 0);
  const existing = docs.length ? (await db.getAll(...docs.map((d) => db.collection("rewardClaims").doc(d.id)))).filter((s) => s.exists).length : 0;
  console.log(`読んだ行 ${items.length}／取り込める ${docs.length}件・${sum(docs).toLocaleString()}円（すでにある ${existing}件）／取り込めない ${errors.length}件`);
  for (const m of [...new Set(docs.map((d) => d.data.month))].sort()) { const l = docs.filter((d) => d.data.month === m); console.log(`  ${m}: ${l.length}件 ${sum(l).toLocaleString()}円`); }
  for (const e of errors) console.log(`  取り込めない: #${e.it.caseNumber ?? "—"} ${e.it.userName} ${e.it.month} ${e.it.amount}円 … ${e.why}`);
  for (const d of docs.filter((x) => /__\d+$/.test(x.id) && !x.id.startsWith("unknown"))) console.log(`  二重: #${d.data.caseNumber} ${d.data.officeName} ${d.data.userName}`);
  const closed = (await db.collection("rewardClosings").get()).docs.map((d) => d.id);
  const hit = [...new Set(docs.map((d) => d.data.month))].filter((m) => closed.includes(m));
  if (hit.length) { console.error(`締めてある月があるので取り込めません: ${hit.join("・")}`); process.exit(1); }
  const stray = old.docs.filter((d) => !docs.some((x) => x.id === d.id)).map((d) => d.id);
  if (stray.length) { console.error(`前に取り込んだ記録のうち、今回の JSON に無いものがあります（二重になるので止めます）: ${stray.join("・")}`); process.exit(1); }
  if (!apply) { console.log("書き込んでいません（--apply で取り込み）"); process.exit(0); }
  let made = 0, kept = 0;
  for (const d of docs) {
    try { await db.collection("rewardClaims").doc(d.id).create({ ...d.data, claimedAt: admin.firestore.FieldValue.serverTimestamp(), claimedBy: "import", claimedByName: "業務報告から取り込み" }); made++; }
    catch (e) { if (e.code === 6) kept++; else throw e; }
  }
  console.log(`取り込みました ${made}件（すでにあった ${kept}件はそのまま）`);
}
