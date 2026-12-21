// admin/js/assignee-label.js — 担当営業の名前の出し方の正本（純粋関数・画面や Firestore に依存しない）
// テスト: node scripts/test-assignee-label.mjs
//
// 案件の assignedUserName は「担当を決めた時点の名前の写し」で、ユーザー管理で名前を直しても古いまま残る。
// 画面に出す名前は、assignedUserId からユーザー一覧（users）で引いた表示名を正にする（2026-12-13 U2a）。
//   ・担当の ID が無い                 → 「未割当」
//   ・ID があり、ユーザーが見つかる     → そのユーザーの表示名
//   ・ID があるのにユーザーが見つからない → 案件の写しの名前（無い・メールアドレスのときは「（不明）」）
// ※ 見張り（scripts/guard-ledger.mjs）が、この関数の外で `assignedUserName ||` と直書きして表示していないかを数える。

export const UNASSIGNED_LABEL = "未割当";
export const UNKNOWN_ASSIGNEE_LABEL = "（不明）";

const normId = (s) => String(s || "").trim().toLowerCase();

/** users（doc id=メール・name）だけから作る「ID → 表示名」の対応表。大文字小文字は同じ人。 */
export function userNameMap(users) {
  const m = new Map();
  for (const u of users || []) {
    const id = normId(u && (u._id || u.id || u.email));
    const name = String((u && u.name) || "").trim();
    if (id && name) m.set(id, name);
  }
  return m;
}

/**
 * 案件の担当の表示名。namesById は userNameMap（または buildUserNames）の結果。無くても（null）動く。
 * メールアドレスを画面に出さない（写しにアドレスが入っていても使わない）。
 */
export function assigneeLabel(kase, namesById) {
  const id = normId(kase && kase.assignedUserId);
  if (!id) return UNASSIGNED_LABEL;
  const fromUsers = namesById && typeof namesById.get === "function" ? namesById.get(id) : "";
  if (fromUsers) return fromUsers;
  const copy = String((kase && kase.assignedUserName) || "").trim();
  return copy && !copy.includes("@") ? copy : UNKNOWN_ASSIGNEE_LABEL;
}

/**
 * 振り分けた人の表示名（2026-12-21 決定2）。triagedBy（メール）からユーザー一覧で引き、見つからなければ写し（triagedByName）。
 * 振り分けた人がいない案件は ""（画面は「—」を出す）。メールアドレスは画面に出さない。
 */
export function triagedLabel(kase, namesById) {
  const id = normId(kase && kase.triagedBy);
  if (!id) return "";
  const fromUsers = namesById && typeof namesById.get === "function" ? namesById.get(id) : "";
  if (fromUsers) return fromUsers;
  const copy = String((kase && kase.triagedByName) || "").trim();
  return copy && !copy.includes("@") ? copy : UNKNOWN_ASSIGNEE_LABEL;
}

/**
 * ID →名前の対応表（users を優先し、足りない分は名前の入っている案件の写しで補う）。
 * 予定（訪問カレンダー）・ホームの今日の訪問が使う。
 */
export function buildUserNames(users, cases) {
  const m = new Map();
  for (const c of cases || []) {
    const id = normId(c && c.assignedUserId);
    if (id && c.assignedUserName && !m.has(id)) m.set(id, c.assignedUserName);
  }
  for (const [id, name] of userNameMap(users)) m.set(id, name);
  return m;
}
