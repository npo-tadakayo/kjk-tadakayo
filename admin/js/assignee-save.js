// admin/js/assignee-save.js — 担当営業の保存の正本（案件の画面と案件一覧の両方がここを通る・2026-12-20）
//
// 書くのは次の2つだけ。画面ごとに別の書き方をしない（Chat 通知と振り分けの記録が同じに動くように）。
//   1) 案件: assignedUserId / assignedUserName / updatedAt / assignedBy / assignedAt
//      ・assignedBy / assignedAt は「誰が担当を決めたか」。Functions（onCaseAssigned）がこれで画面からの割り当てを見分け、
//        自分で自分を担当にしたときはメンションしない（設計 §3 N1）。
//      ・⚠️ triagedBy* は書かない（firestore.rules の caseTriageUntouched が止める）。
//      ・⚠️ 統合（mergeInto）で担当を書き換えるときは assignedBy を書かない（通知を出さないため）。
//   2) 対応記録（activities）: 「担当営業変更 → 名前|未割当」・本文「変更前: 前の表示名」
// ブラウザ専用（Firestore の部品を /js/fs.js から読む）。候補の決まりは people-pick.js、名前の出し方は assignee-label.js。
import { doc, collection, updateDoc, addDoc, serverTimestamp } from "/js/fs.js";
import { assigneeLabel, userNameMap } from "/js/assignee-label.js";

function userDisplayName(u) { return (u && (u.name || u._id)) || ""; }

/**
 * 練習モードの担当の名簿（自分と架空の人）。練習DBに users は置かない＝本番の職員名簿を練習に出さない。
 * currentUser は Firebase Auth のユーザー（email・displayName）
 */
export function practiceUsers(currentUser) {
  return [
    { _id: currentUser?.email || "", name: currentUser?.displayName || currentUser?.email || "", active: true },
    { _id: "practice-taro@example.jp", name: "練習 太郎", active: true },
    { _id: "practice-hanako@example.jp", name: "練習 花子", active: true },
  ];
}

/**
 * 担当営業を保存する。
 *   args: { db, caseId, case（画面で持っている案件。保存後に担当を書き換える）, users, currentUser, value（人のメール。空は未割当）,
 *           onSaved（案件を書いた直後・記録を書く前に呼ぶ。画面の描き直し用・省略可）}
 * 戻り値: { id, name, prevName }（name は未割当なら null）
 */
export async function saveAssigneeToCase({ db, caseId, case: kase, users, currentUser, value, onSaved }) {
  const prevName = assigneeLabel(kase, userNameMap(users)); // 変更前の表示名（ID からユーザー一覧で引く・2026-12-13 U2a）
  const id = value || null;
  let name = null;
  if (id) {
    const u = (users || []).find((x) => x._id === id);
    // users から引けないとき（削除済みなど）は、いま案件に入っている氏名を保つ
    name = userDisplayName(u) || kase.assignedUserName || id;
  }
  await updateDoc(doc(db, "cases", caseId), {
    assignedUserId: id, assignedUserName: name, updatedAt: serverTimestamp(),
    assignedBy: currentUser?.email || null, assignedAt: serverTimestamp(),
  });
  kase.assignedUserId = id;
  kase.assignedUserName = name;
  if (typeof onSaved === "function") onSaved({ id, name, prevName });
  // 誰がいつ担当を変えたか追えるようにタイムラインへ記録
  await addDoc(collection(db, "activities"), {
    caseId, type: "memo", occurredAt: serverTimestamp(),
    userId: currentUser?.uid || null,
    userName: currentUser?.displayName || currentUser?.email || "",
    subject: `担当営業変更 → ${name || "未割当"}`, body: `変更前: ${prevName}`, attachmentUrls: [],
  });
  return { id, name, prevName };
}

/** 保存後に出す知らせの文（案件の画面と一覧で同じ） */
export function assigneeToastText(name) {
  return name ? `担当営業を「${name}」にしました` : "担当営業を未割当にしました";
}
