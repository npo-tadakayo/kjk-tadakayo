// 報酬の請求の記録（2027-01-01）。「請求」＝担当者が業務報告シートに入れて、法人に報酬を請求したこと。
//   getRewardClaims()                        … 案件 × 人の一覧（未請求・請求済み・まだ請求できない）。管理者は全員分、それ以外は自分の分だけ
//   markRewardClaimed({ items, month })      … 請求済みにする。スタッフは自分の分だけ・管理者は全員分。金額はサーバーが数え直した額（画面の額は使わない）
//   cancelRewardClaim({ claimId, reason })   … 管理者だけ。請求の記録を取り消す（理由つきで rewardClaimHistory に残す）
// 請求済みの記録は動かせない（ロック）: 更新する関数は無く、消せるのは管理者だけ。請求した月を締めたら、その月の記録は足せない・取り消せない。
// 置き場 rewardClaims・rewardClaimHistory はクライアントから読み書きできない（firestore.rules）。文書IDは 案件__人__枠＝同じものは二重に作れない。
let _rc;
const loadReward = () => (_rc ||= import("./reward-core.mjs"));
const MAX_ITEMS = 100;
const REASON_MAX = 500;
const idOf = (s) => String(s || "").trim().toLowerCase();

module.exports = function makeRewardClaim(deps) {
  const { onCall, HttpsError } = require("firebase-functions/v2/https");
  const { db, admin, requireStaff, SA_BATCH, loadData, loadRates } = deps;
  const { validMonth, jstMonthNow } = require("./reward").helpers;
  const FV = admin.firestore.FieldValue;
  const opts = { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH };
  const claims = db.collection("rewardClaims");
  const closingRef = (m) => db.collection("rewardClosings").doc(m);
  const isAdminOf = (me) => !!(me.user && me.user.role === "admin");

  async function loadRows(RC, viewerId) {
    // 請求の記録は全員分を読む（別の人が先に請求した案件を見つけるため）。返すのは viewerId の行だけ（buildClaimRows が絞る）
    const [data, rates, snap] = await Promise.all([loadData(jstMonthNow()), loadRates(RC), claims.get()]);
    return RC.buildClaimRows({ ...data, rates, claims: snap.docs.map((d) => ({ _id: d.id, ...d.data() })), viewerId });
  }
  const outClaim = (c) => ({
    id: c._id, month: c.month, amount: c.amount, source: c.source || "crm", note: c.note || "", claimedByName: c.claimedByName || "",
    claimedAt: c.claimedAt && typeof c.claimedAt.toDate === "function" ? c.claimedAt.toDate().toISOString() : null,
  });

  const getRewardClaims = onCall(opts, async (request) => {
    const me = await requireStaff(request, { allow: "viewer" });
    const isAdmin = isAdminOf(me);
    const RC = await loadReward();
    const [rows, closings] = await Promise.all([
      loadRows(RC, isAdmin ? undefined : idOf(me.email)),
      db.collection("rewardClosings").select("month").get(),
    ]);
    return {
      ok: true, scope: isAdmin ? "all" : "self", canClaim: (me.user && me.user.role) !== "viewer",
      rows: rows.map((r) => ({ ...r, claims: r.claims.map(outClaim) })),
      closedMonths: closings.docs.map((d) => d.id).sort(), nowMonth: jstMonthNow(), generatedAt: new Date().toISOString(),
    };
  });

  const markRewardClaimed = onCall(opts, async (request) => {
    const me = await requireStaff(request);
    const isAdmin = isAdminOf(me);
    const d = request.data || {};
    const month = d.month;
    if (!validMonth(month)) throw new HttpsError("invalid-argument", "請求した月は YYYY-MM の形で指定してください");
    if (month > jstMonthNow()) throw new HttpsError("failed-precondition", "先の月では請求済みにできません");
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) throw new HttpsError("invalid-argument", "請求済みにする件を選んでください");
    if (items.length > MAX_ITEMS) throw new HttpsError("invalid-argument", `一度に選べるのは ${MAX_ITEMS} 件までです`);
    if (items.some((k) => typeof k !== "string" || !k)) throw new HttpsError("invalid-argument", "選んだ件の形が正しくありません");
    const RC = await loadReward();
    const byKey = new Map((await loadRows(RC, isAdmin ? undefined : idOf(me.email))).map((r) => [r.key, r]));
    const picked = [...new Set(items)].map((k) => byKey.get(k));
    if (picked.some((r) => !r)) throw new HttpsError("permission-denied", "選んだ件に、あなたの分でないものか、もう無いものがあります。画面を読み込み直してください");
    const bad = picked.find((r) => r.state !== "unclaimed");
    if (bad) throw new HttpsError("failed-precondition", `#${bad.caseNumber} ${bad.officeName} は「${RC.CLAIM_STATE_LABEL[bad.state]}」なので、請求済みにできません。画面を読み込み直してください`);
    const clash = !isAdmin && picked.find((r) => r.conflict);
    if (clash) throw new HttpsError("failed-precondition", `#${clash.caseNumber} ${clash.officeName} は、別の人がもう請求しています。管理者に確かめてください`);
    // 全部まとめて書く（1件でも重なれば1件も書かない）。締めの文書も同じトランザクションで読む＝締めと同時でも混ざらない
    await db.runTransaction(async (tx) => {
      const refs = picked.map((r) => claims.doc(r.key));
      const [cl, ...snaps] = await tx.getAll(closingRef(month), ...refs);
      if (cl.exists) throw new HttpsError("failed-precondition", "この月はもう締めてあります。締めていない月を選んでください");
      if (snaps.some((s) => s.exists)) throw new HttpsError("already-exists", "選んだ件に、もう請求済みのものがあります。画面を読み込み直してください");
      picked.forEach((r, i) => tx.create(refs[i], {
        caseId: r.caseId, caseNumber: r.caseNumber, officeName: r.officeName, serviceType: r.serviceType,
        userId: r.userId, userName: r.userName, slot: r.slot, roles: r.roles, amount: r.due, doneMonth: r.month, month, source: "crm",
        claimedAt: FV.serverTimestamp(), claimedBy: me.email, claimedByName: me.name,
      }));
    });
    return { ok: true, month, count: picked.length, total: picked.reduce((s, r) => s + r.due, 0) };
  });

  const cancelRewardClaim = onCall(opts, async (request) => {
    const me = await requireStaff(request, { allow: "admin" });
    const d = request.data || {};
    const claimId = String(d.claimId || "");
    const reason = String(d.reason || "").trim();
    if (!claimId || claimId.includes("/")) throw new HttpsError("invalid-argument", "取り消す件を指定してください");
    if (!reason) throw new HttpsError("invalid-argument", "取り消す理由を入れてください");
    if (reason.length > REASON_MAX) throw new HttpsError("invalid-argument", `理由は ${REASON_MAX} 字までです`);
    const ref = claims.doc(claimId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("failed-precondition", "この請求の記録はもうありません。画面を読み込み直してください");
      const c = snap.data();
      const cl = await tx.get(closingRef(c.month));
      if (cl.exists) throw new HttpsError("failed-precondition", "請求した月が締めてあるので、取り消せません。先に、その月の締めを外してください");
      tx.create(db.collection("rewardClaimHistory").doc(), {
        claimId, previous: c, reason, canceledAt: FV.serverTimestamp(), canceledBy: me.email, canceledByName: me.name,
      });
      tx.delete(ref);
    });
    return { ok: true };
  });

  return { getRewardClaims, markRewardClaimed, cancelRewardClaim };
};
