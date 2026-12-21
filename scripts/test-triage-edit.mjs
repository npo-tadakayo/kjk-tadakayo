// 案件の画面の「振り分けた人」の決まり（admin/js/triage-edit.js・2026-12-21 決定2〜4）を確かめる。
// 実行: node scripts/test-triage-edit.mjs
import { canChangeTriage, triagedDateText, monthLabel, closedTriageWarning, triageToastText } from "../admin/js/triage-edit.js";

let pass = 0, fail = 0;
const eq = (a, b, m) => { if (a === b) pass++; else { fail++; console.error(`FAIL ${m}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); } };

const settings = { triageAssignees: { "大阪府": ["Tri@tadakayo.jp"], unknownPref: ["unk@tadakayo.jp"] } };
eq(canChangeTriage({ isAdmin: true, myEmail: "a@tadakayo.jp", settings, prefecture: "東京都" }), true, "管理者はどの県でも");
eq(canChangeTriage({ isAdmin: false, myEmail: "tri@tadakayo.jp", settings, prefecture: "大阪府" }), true, "その県の振り分け担当（大文字小文字は同じ）");
eq(canChangeTriage({ isAdmin: false, myEmail: "tri@tadakayo.jp", settings, prefecture: "東京都" }), false, "ほかの県の担当は変えられない");
eq(canChangeTriage({ isAdmin: false, myEmail: "unk@tadakayo.jp", settings, prefecture: "" }), true, "県が分からない案件は unknownPref の人");
eq(canChangeTriage({ isAdmin: false, myEmail: "unk@tadakayo.jp", settings, prefecture: "大阪府" }), false, "県が分かる案件では unknownPref の人は変えられない");
eq(canChangeTriage({ isAdmin: false, myEmail: "x@tadakayo.jp", settings: {}, prefecture: "大阪府" }), false, "設定が無ければ管理者だけ");
eq(canChangeTriage({ isAdmin: true, myEmail: "a@tadakayo.jp", settings, prefecture: "", practice: true }), false, "練習モードでは変えない（名前だけ）");

eq(triagedDateText(new Date("2026-12-13T16:00:00Z")), "2026/12/14", "振り分けた日は JST");
eq(triagedDateText({ toMillis: () => Date.parse("2026-12-14T03:00:00Z") }), "2026/12/14", "Timestamp の形も読める");
eq(triagedDateText(null), "", "無ければ空");
eq(monthLabel("2026-10"), "10月", "月の見出し");
eq(closedTriageWarning({ month: "2026-10", prevName: "大阪 振分", newName: "職員 一郎", rate: 1000 }),
  "10月分の報酬は締めてあります。変えると、次の締めで差分（大阪 振分 −¥1,000／職員 一郎 ＋¥1,000）として精算されます。", "締めた月の警告（単価は設定から）");
eq(closedTriageWarning({ month: "2026-01", prevName: "", newName: "B", rate: 1200 }).includes("（（なし） −¥1,200／B ＋¥1,200）"), true, "単価を変えた設定・前の人なし");
eq(triageToastText("職員 一郎"), "振り分けた人を「職員 一郎」にしました", "知らせ");

console.log(`test-triage-edit: ${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
