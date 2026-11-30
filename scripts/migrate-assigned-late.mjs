// 「後から担当を登録」の印（cases.assignedLate = { at, reason, recordedBy }）を、2026-11-30 の整理で
// 担当者欄に後から担当を入れた13件に付ける移行スクリプト（2026-11-30）。
//
// 番号と理由の正本: タダカヨ_project/06_介護情報基盤事業/経理月次レポート_試作_202610/build_moushikomi_list.py の LATE（そのまま転記）。
// 画面（案件一覧の「次にやること」列）は、この項目があれば印と理由を出す（admin/js/next-action.js の assignedLateOf）。
//
// 使い方（リポジトリ直下で。タダカヨの gcloud を使うので gcp run で包む）:
//   zsh -ic 'gcp run tadakayo node scripts/migrate-assigned-late.mjs'            既定＝dry-run（読むだけ。書く予定を表示）
//   zsh -ic 'gcp run tadakayo node scripts/migrate-assigned-late.mjs --apply'    本番に書く（🔴 次田さんの了承のあとだけ）
//
// ・既に assignedLate がある案件は書かない（何度流しても同じ結果）
// ・案件番号が見つからない・2件以上ある・アーカイブ済みのものは書かずに報告する
// ・書くのは assignedLate だけ（updateMask で他の項目には触らない）。updatedAt も変えない（「止まり具合」の日数を動かさないため）
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { listAll, accessToken } from "./lib/firestore-rest-readonly.mjs";

const PROJECT = "kjk-tadakayo";
const AT = "2026-11-30";
const C = "Chatで担当が決まっていたが、CRMの担当者欄に入っていなかった。";
export const LATE = {
  226: C + "PMスペース 10/8 次田が島袋さんに暫定で依頼（後々調整）",
  299: C + "TMスペース 11/11 次田の依頼に島袋さんが了承（法人単位：栄寿園）",
  300: C + "TMスペース 11/11 次田の依頼に島袋さんが了承（法人単位：栄寿園）",
  343: C + "TMスペース 10/23 次田の初期連絡の依頼に畑野さんが了承",
  446: C + "TMスペース 11/10 次田の依頼に脇山さんが了承",
  458: C + "TMスペース 11/11 次田の依頼に宮﨑さんが了承",
  539: C + "TMスペース 11/19 次田の依頼に、11/20 宮﨑さんが了承（和気えんじゅの里 2事業所）",
  548: C + "TMスペース 11/19 次田の依頼に、11/20 宮﨑さんが了承（和気えんじゅの里 2事業所）",
  641: C + "受付通知スペース 11/27 新垣さんが手上げ（知り合いの事業所）",
  659: C + "受付通知スペース 11/28 次田の依頼に高畑さんが了承（蜂須賀さんがリモートで協力）",
  661: C + "受付通知スペース 11/29 次田の依頼に蜂須賀さんが了承（訪問に合わせて対応）",
  394: C + "重複の整理（11/30）のときに、Chatの記録から村松さんを入れた",
  146: "担当が決まっていなかった（Chatにも記録なし）。11/30 次田が決定：滋賀県の他の10件がすべて藤田さんの担当のため",
};

/** 案件の一覧から、書く予定（plan）と書かない理由（skip）を作る。純粋関数（テストから呼ぶ） */
export function planAssignedLate(cases, late = LATE) {
  const plan = [], skip = [];
  for (const [num, reason] of Object.entries(late)) {
    const hits = cases.filter((c) => Number(c.caseNumber) === Number(num));
    if (hits.length !== 1) { skip.push({ caseNumber: Number(num), why: hits.length ? `同じ番号が${hits.length}件` : "見つからない" }); continue; }
    const c = hits[0];
    if (c.archived) { skip.push({ caseNumber: Number(num), why: "アーカイブ済み" }); continue; }
    if (c.assignedLate) { skip.push({ caseNumber: Number(num), why: "既に印がある" }); continue; }
    plan.push({ id: c._id, caseNumber: Number(num), assignee: c.assignedUserName || c.assignedUserId || "",
      noAssignee: !(c.assignedUserId || c.assignee), value: { at: AT, reason, recordedBy: "scripts/migrate-assigned-late.mjs" } });
  }
  return { plan, skip };
}

async function patch(id, value, token) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/cases/${encodeURIComponent(id)}`
    + `?updateMask.fieldPaths=assignedLate&currentDocument.exists=true`;
  const body = { fields: { assignedLate: { mapValue: { fields: {
    at: { stringValue: value.at }, reason: { stringValue: value.reason }, recordedBy: { stringValue: value.recordedBy } } } } } };
  const res = await fetch(url, { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
}

const isMain = !!process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const apply = process.argv.includes("--apply");
  const token = accessToken();
  const cases = await listAll(PROJECT, "cases", { token });
  const { plan, skip } = planAssignedLate(cases);
  console.log(`${apply ? "【本番に書く】" : "【dry-run・書かない】"} 対象 ${Object.keys(LATE).length}件 → 書く ${plan.length}件／書かない ${skip.length}件`);
  for (const p of plan) console.log(`  #${p.caseNumber} 担当 ${p.assignee || "（なし）"}${p.noAssignee ? " ⚠ 担当者欄が空" : ""}： ${p.value.reason}`);
  for (const s of skip) console.log(`  書かない #${s.caseNumber}: ${s.why}`);
  if (apply) {
    for (const p of plan) { await patch(p.id, p.value, token); console.log(`  書いた #${p.caseNumber}`); }
  } else {
    console.log("（--apply を付けると本番に書きます。次田さんの了承のあとだけ）");
  }
}
