// 独り立ちバッジ → ロールをスタッフに（2026-12-13 計画書の決定30・ズレ一覧 P4・CRM改良 2-4b）。
//
// 本番の supportBadges に記録が作られたら、その人（users/{userId}）が練習生ならスタッフに変える。
//   ・バッジを付けられるのはトレーナー名簿の人（firestore.rules）。名簿のスタッフはロールを変えられない（users は管理者だけ）ので、
//     サーバーが代わりに変える。付与の入口（バッジ台帳の特別裁量・評価シート）が増えても、ここは変えずに効く
//   ・だれのバッジで変わったかを、ユーザーの記録（roleChangedByBadge）に残す
//   ・練習生でない人（スタッフ・管理者・閲覧のみ・倉庫・ロール未設定）、停止中の人、users にいない人は何もしない
//   ・バッジを作った人（grantedById）がいまのトレーナー名簿（appConfig/supportTrainers の ids）にいなければ何もしない
//     （ルールは作成者の名簿を確かめるが、相手のロールは確かめない＝名簿の人が画面を通さずに作った記録でもロールを上げる経路になるので、
//       ここでも名簿を読み直して一段重ねる・2-4b レビュー）。名簿の文書が無いときも何もしない
//   ・一時的な失敗は投げ直して Functions に再試行させる（index.js の retry: true。何度呼ばれても同じ結果なので安全）
//   ・同じバッジで何度呼ばれても同じ結果（トランザクションで読み直し、練習生のときだけ書く）
//   ・練習モードのバッジは練習DB に入るので、ここは動かない（index.js の database: "(default)"）
//   ・Chat には知らせない（画面の付与のあとの文言と、ユーザー管理の「独り立ち」の列で分かる）
//
// 記録・ログに利用者の個人情報は入れない（職員のメール・名前だけ）。
// index.js から require("./badge-role-watch")({ db, admin }) で作る。判定は planRoleChange（純粋関数・scripts/test-badge-flow.mjs）。
// エミュレータのテスト: scripts/test-badge-role-emu.mjs
"use strict";

/**
 * そのバッジでロールを変えるか。user は users の文書の中身（無ければ null）。
 * opts.rosterIds（いまのトレーナー名簿・null は名簿の文書が無い）を渡したときは、作った人が名簿にいるかも見る。
 * → { change: boolean, reason: "trainee" | "no-user-id" | "not-trainer" | "no-user" | "inactive" | "not-trainee" }
 */
function planRoleChange(badge, user, opts) {
  const o = opts || {};
  if (!badge || !badge.userId) return { change: false, reason: "no-user-id" };
  if (o.rosterIds !== undefined) {
    const ids = Array.isArray(o.rosterIds) ? o.rosterIds.map((x) => String(x).trim().toLowerCase()) : [];
    if (!ids.includes(String(badge.grantedById || "").trim().toLowerCase())) return { change: false, reason: "not-trainer" };
  }
  if (!user) return { change: false, reason: "no-user" };
  if (user.active !== true) return { change: false, reason: "inactive" };
  if (user.role !== "trainee") return { change: false, reason: "not-trainee" };
  return { change: true, reason: "trainee" };
}

module.exports = function makeBadgeRoleWatch({ db, admin }) {
  const FieldValue = admin.firestore.FieldValue;

  // users の文書を引く（文書ID はメールの小文字。バッジの userId が大文字まじりでも見つける）
  async function userRefOf(tx, userId) {
    const exact = db.collection("users").doc(String(userId));
    const snap = await tx.get(exact);
    if (snap.exists) return { ref: exact, snap };
    const low = String(userId).trim().toLowerCase();
    if (low === String(userId)) return { ref: exact, snap };
    const ref = db.collection("users").doc(low);
    return { ref, snap: await tx.get(ref) };
  }

  async function handleBadgeCreated(event) {
    const snap = event && event.data;
    const badge = snap && typeof snap.data === "function" ? snap.data() : null;
    const badgeId = (event && event.params && event.params.badgeId) || (snap && snap.id) || "";
    if (!badge || !badge.userId) { console.log("onSupportBadgeCreated: skip", JSON.stringify({ badgeId, reason: "no-user-id" })); return { change: false, reason: "no-user-id" }; }
    let result;
    try {
     result = await db.runTransaction(async (tx) => {
      const roster = await tx.get(db.collection("appConfig").doc("supportTrainers"));
      const rosterIds = roster.exists && Array.isArray(roster.data().ids) ? roster.data().ids : null;
      const { ref, snap: us } = await userRefOf(tx, badge.userId);
      const user = us.exists ? us.data() : null;
      const plan = planRoleChange(badge, user, { rosterIds });
      if (!plan.change) return { ...plan, userId: ref.id };
      tx.update(ref, {
        role: "staff",
        roleChangedAt: FieldValue.serverTimestamp(),
        roleChangedFrom: "trainee",
        roleChangedByBadge: {
          badgeId,
          grantedById: badge.grantedById || "",
          grantedByName: badge.grantedByName || "",
          grantedDate: badge.grantedDate || "",
          basis: badge.basis || "",
        },
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { ...plan, userId: ref.id };
     });
    } catch (e) {
      console.error("onSupportBadgeCreated: failed (retry)", JSON.stringify({ badgeId, userId: badge.userId, error: String(e && e.message || e) }));
      throw e; // Functions に再試行させる
    }
    console.log("onSupportBadgeCreated", JSON.stringify({ badgeId, userId: result.userId, change: result.change, reason: result.reason }));
    return result;
  }

  return { handleBadgeCreated };
};
module.exports.planRoleChange = planRoleChange;
