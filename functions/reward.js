// 伴走実績・報酬の Callable（2026-12-14 第3段・第4段）。数え方そのものは reward-core.mjs（正本 admin/js/reward-core.js のコピー）。
//   getRewardReport({ month })      … その月の報告。管理者は全員分、それ以外（スタッフ・閲覧のみ）は自分の分だけ。締めた月は締めた数字
//   closeRewardMonth({ month })     … 管理者だけ。その月の全員分を rewardClosings/{月} に固定して保存。二重には締めない
//   reopenRewardMonth({ month, reason }) … 管理者だけ。締めを外す。外した記録（理由つき）は rewardClosings/{月}/history に残る
//
// 決めたこと（設計 docs の「第3段・第4段」。迷って決めた点は報告に書いた）
//   ・読む量を絞る: 実施の記録（supportChecklists・performance だけ）は performance.date が対象月の末日以前のものだけ、
//     出荷（shipments・必要な項目だけ）は invoicedAt が対象月の末日以前のものだけ読む（どちらも日付の文字列の範囲検索＝索引の追加は要らない）。
//     1回の呼び出しで読み込みは1回。前の月たちの数え直しも同じ読み込み結果から作る（上限は見ている月の末日）。
//     案件は、その2つに出てくる案件だけを getAll で読む（必要な項目だけ）。完了した月は記録と請求書の遅いほうの月なので、
//     対象月の末日より後の日付は、その月の数字にも「あと一歩」にも影響しない（OJT の累積は「その月の終わりまで」の数になる）。
//   ・締めた月の数字は動かさない。画面には「締め後の差分」（前の月たちを今の記録・請求書で数え直した結果との違い）を出す（M1・台帳の考え方）:
//       月 M を締めるとき、スナップショットに report（M の数字）と carried（その時点で出ていた「締め済みの前の月たちの差分」の行・各行に元の月 fromMonth）を保存。
//       締めた月の支払い＝ M の数字 ＋ carried。
//       締め済みの月 X の「まだ払っていない差分」＝ いまの数え方での X の行 と、X で払った行（X のスナップショットの行 ＋ X より後に締めた月の carried の X 分の追加 − 取り消し）との違い。
//       getRewardReport(M) は M より前の締め済みのすべての月について、これを月ごとに出す。M が締め済みなら保存した carried をそのまま返す。
//     比べるときの単価は、その月を締めたときの単価（単価を変えただけで全行が差分に出ないように）。比べる単位は 案件・人・役・金額
//   ・差分の取り消し行には、いまの完了月があれば movedTo（取り消し→再発行で別の月に移ったとき。二重に払わないための目印）
//   ・月が終わってから（JST で翌月1日以降）だけ締められる（当月は締められない）。非管理者には締めた管理者のメールは返さない
//   ・非管理者には、ほかの人の行・氏名・金額を一切返さない（人・OJT・あと一歩・差分とも、サーバーで絞ってから返す）
//   ・練習生は requireStaff が止める（練習モードでは画面が練習用の代役を使う）
// index.js から require("./reward")(deps) で作る。

let _rc;
const loadReward = () => (_rc ||= import("./reward-core.mjs"));

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const validMonth = (m) => typeof m === "string" && MONTH_RE.test(m);
const monthEnd = (m) => `${m}-31`; // 日付の文字列の範囲検索の上端（その月のどの日より後ろ）
const CASE_FIELDS = ["caseNumber", "officeName", "serviceType", "assignedUserId", "assignedUserName", "triagedBy", "triagedByName"];
const GETALL_CHUNK = 300;
const REASON_MAX = 500;

function prevMonth(m) {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
}
function jstMonthNow(ms = Date.now()) {
  const t = new Date(ms + 9 * 3600e3);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
}
const idOf = (s) => String(s || "").trim().toLowerCase();

const keyOf = (l) => [l.caseId, l.userId, l.role, l.amount].join("|");
const flat = (people) => (Array.isArray(people) ? people : []).flatMap((p) => p.lines || []);
const sortLines = (a, b) => (String(a.caseNumber).localeCompare(String(b.caseNumber), "ja", { numeric: true }))
  || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0) || (a.kind < b.kind ? -1 : 1);
const slim = (l) => ({
  caseId: l.caseId, caseNumber: l.caseNumber, officeName: l.officeName, userId: l.userId, userName: l.userName,
  role: l.role, amount: l.amount, month: l.month, invoiceNo: l.invoiceNo || "",
});

/** 払った行（Map: キー→行）と、いま数え直した数字（livePeople）の違い。比べる単位は 案件・人・役・金額 */
function diffAgainstPaid(paid, livePeople) {
  const now = new Map(flat(livePeople).map((l) => [keyOf(l), l]));
  const out = [];
  for (const [k, l] of now) if (!paid.has(k)) out.push({ ...l, kind: "added" });
  for (const [k, l] of paid) if (!now.has(k)) out.push({ ...l, kind: "removed" });
  out.sort(sortLines);
  return out.map((l) => ({ kind: l.kind, ...slim(l) }));
}
/** 締めた数字（snapshot.people）と、いま数え直した数字（live.people）の行の違い */
function diffLines(snapshotPeople, livePeople) {
  return diffAgainstPaid(new Map(flat(snapshotPeople).map((l) => [keyOf(l), l])), livePeople);
}

/** 締め済みの月 x で、すでに払った行。x のスナップショットの行 ＋ x より後に締めた月の carried の x 分（追加は足し・取り消しは引く） */
function paidLinesOf(x, closings) {
  const own = closings.find((c) => c.month === x);
  const paid = new Map(flat((own && own.data.report && own.data.report.people) || []).map((l) => [keyOf(l), l]));
  for (const c of closings) { // 月の昇順
    if (c.month <= x) continue;
    for (const l of c.data.carried || []) {
      if (l.fromMonth !== x) continue;
      if (l.kind === "added") paid.set(keyOf(l), l); else paid.delete(keyOf(l));
    }
  }
  return paid;
}

/** 管理者でない人に返す形に絞る（その人の行だけ）。締めた数字・差分にも使う */
function onlyViewer(report, viewerId) {
  const v = idOf(viewerId);
  const people = (report.people || []).filter((p) => p.userId === v);
  return {
    ...report,
    people,
    ojt: (report.ojt || []).filter((o) => o.userId === v),
    totals: { count: people.reduce((s, x) => s + x.count, 0), total: people.reduce((s, x) => s + x.total, 0), people: people.length },
  };
}
const onlyViewerLines = (lines, viewerId) => lines.filter((l) => l.userId === idOf(viewerId));

/** その月の請求の記録の合計（件数・金額・人ごと）。締めるときに一緒に固定する */
function claimSummary(list) {
  const people = new Map();
  let count = 0, total = 0;
  for (const c of list || []) {
    const id = idOf(c.userId), a = Number(c.amount) || 0;
    if (!people.has(id)) people.set(id, { userId: id, userName: c.userName || id, count: 0, total: 0 });
    const p = people.get(id);
    p.count++; p.total += a; count++; total += a;
  }
  return { count, total, people: [...people.values()].sort((a, b) => (a.userId < b.userId ? -1 : 1)) };
}

module.exports = function makeReward(deps) {
  // firebase-functions はここで読む（helpers だけを読むテストは、functions の依存を入れていない CI でも動くように）
  const { onCall, HttpsError } = require("firebase-functions/v2/https");
  const { db, admin, requireStaff, SA_BATCH } = deps;
  const FV = admin.firestore.FieldValue;
  const closingRef = (m) => db.collection("rewardClosings").doc(m);

  async function loadRates(RC) {
    let s = {};
    try { const snap = await db.collection("appConfig").doc("settings").get(); if (snap.exists) s = snap.data(); } catch (e) {
      console.warn("reward: settings の読み取りに失敗（既定の単価で数えます）", e && e.message);
    }
    return RC.ratesFrom(s);
  }

  // 対象月の末日以前の記録と請求書を読み、案件を必要な分だけ読む（必要な項目だけ）
  async function loadData(month) {
    const end = monthEnd(month);
    const [scSnap, shSnap] = await Promise.all([
      db.collection("supportChecklists").where("performance.date", "<=", end).select("performance").get(),
      db.collection("shipments").where("invoicedAt", "<=", end).select("caseId", "status", "invoicedAt", "soNumber").get(),
    ]);
    const performances = {};
    const ids = new Set();
    for (const d of scSnap.docs) {
      const p = (d.data() || {}).performance;
      if (p && typeof p === "object" && p.date) { performances[d.id] = p; ids.add(d.id); }
    }
    const shipments = [];
    for (const d of shSnap.docs) {
      const s = d.data() || {};
      if ((s.status === "invoiced" || s.status === "paid") && s.caseId) {
        shipments.push({ caseId: String(s.caseId), status: s.status, invoicedAt: s.invoicedAt, soNumber: s.soNumber || "" });
        ids.add(String(s.caseId));
      }
    }
    const list = [...ids];
    const cases = [];
    for (let i = 0; i < list.length; i += GETALL_CHUNK) {
      const refs = list.slice(i, i + GETALL_CHUNK).map((id) => db.collection("cases").doc(id));
      const snaps = await db.getAll(...refs, { fieldMask: CASE_FIELDS });
      for (const s of snaps) if (s.exists) cases.push({ _id: s.id, ...s.data() });
    }
    return { cases, performances, shipments };
  }

  // 締めてある月（月の昇順）。文書そのものを読む（数は月の数だけ）
  async function loadClosings() {
    const snap = await db.collection("rewardClosings").get();
    return snap.docs.map((d) => ({ month: d.id, data: d.data() })).sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  }

  /**
   * month より前の、締め済みのすべての月の「まだ払っていない差分」を、元の月ごとにまとめて返す（全員分）。
   * data は month の末日までの読み込み結果（1回分）。月ごとの数え直しは同じ結果から、その月を締めたときの単価で作る
   */
  function pendingDiffs(RC, data, closings, month, rates, { withMoved }) {
    const cmap = withMoved ? new Map(data.cases.map((k) => [k._id, k])) : null;
    const groups = [];
    for (const c of closings) {
      if (c.month >= month) continue;
      const crates = (c.data.report && c.data.report.rates) || rates;
      const live = RC.buildMonthlyReport({ ...data, rates: crates, month: c.month });
      const lines = diffAgainstPaid(paidLinesOf(c.month, closings), live.people).map((l) => {
        const out = { ...l, fromMonth: c.month };
        if (withMoved && l.kind === "removed") {
          const kase = cmap.get(l.caseId);
          if (kase) {
            const comp = RC.completionOf(kase, data.performances[l.caseId], data.shipments);
            if (comp.done && comp.month && comp.month !== l.month) out.movedTo = comp.month;
          }
        }
        return out;
      });
      if (lines.length) groups.push({ month: c.month, lines });
    }
    return groups;
  }
  const groupByFrom = (lines) => {
    const m = new Map();
    for (const l of lines || []) { if (!m.has(l.fromMonth)) m.set(l.fromMonth, []); m.get(l.fromMonth).push(l); }
    return [...m.keys()].sort().map((k) => ({ month: k, lines: m.get(k) }));
  };

  const tsIso = (t) => (t && typeof t.toDate === "function" ? t.toDate().toISOString() : null);
  function closingInfo(c, isAdmin) {
    return { closedAt: tsIso(c.closedAt), closedBy: isAdmin ? c.closedBy || "" : "", closedByName: c.closedByName || "" };
  }
  function requireMonth(data) {
    const month = data && data.month;
    if (!validMonth(month)) throw new HttpsError("invalid-argument", "月は YYYY-MM の形で指定してください");
    return month;
  }

  const getRewardReport = onCall(
    { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request, { allow: "viewer" });
      const month = requireMonth(request.data);
      const isAdmin = me.user && me.user.role === "admin";
      const viewerId = isAdmin ? "" : idOf(me.email);
      const RC = await loadReward();
      const rates = await loadRates(RC);
      const closings = await loadClosings();
      const closedMonths = closings.map((c) => c.month);
      const cur = closings.find((c) => c.month === month);

      let report, closing = null, diffs, almostSkipped = false;
      if (cur && !isAdmin) {
        // 非管理者が締め済みの月を見る: 締めた数字と保存した carried だけで足りる＝読み込みを省く
        const c = cur.data;
        const snap = onlyViewer(c.report || {}, viewerId);
        report = { people: snap.people || [], ojt: snap.ojt || [], almost: [], totals: snap.totals || { count: 0, total: 0, people: 0 } };
        closing = closingInfo(c, false);
        diffs = groupByFrom(onlyViewerLines(c.carried || [], viewerId));
        almostSkipped = true;
      } else {
        const data = await loadData(month); // 1回だけ読む（前の月たちの数え直しも、これから作る）
        const live = RC.buildMonthlyReport({ ...data, rates, month, viewerId: viewerId || undefined });
        report = { people: live.people, ojt: live.ojt, almost: live.almost, totals: live.totals };
        if (cur) {
          const c = cur.data; // 管理者: 締めた数字と、締めたときに持ち越した差分。今の数字では動かさない
          report = { people: (c.report && c.report.people) || [], ojt: (c.report && c.report.ojt) || [], almost: live.almost, totals: (c.report && c.report.totals) || { count: 0, total: 0, people: 0 } };
          closing = closingInfo(c, true);
          diffs = groupByFrom(c.carried || []);
        } else {
          diffs = pendingDiffs(RC, data, closings, month, rates, { withMoved: true });
          if (!isAdmin) diffs = diffs.map((g) => ({ ...g, lines: onlyViewerLines(g.lines, viewerId) })).filter((g) => g.lines.length);
        }
      }

      return {
        ok: true, month, scope: isAdmin ? "all" : "self", viewer: idOf(me.email),
        rates: isAdmin ? rates : null,
        report, closing, diffs, closedMonths, almostSkipped, generatedAt: new Date().toISOString(),
      };
    }
  );

  const closeRewardMonth = onCall(
    { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request, { allow: "admin" });
      const month = requireMonth(request.data);
      if (month >= jstMonthNow()) throw new HttpsError("failed-precondition", "まだ終わっていない月は締められません。月が終わった翌月1日から締められます");
      const RC = await loadReward();
      const rates = await loadRates(RC);
      const closings = await loadClosings();
      const data = await loadData(month);
      const rep = RC.buildMonthlyReport({ ...data, rates, month });
      // この月の支払い＝この月の数字 ＋ 画面に出ていた「締め済みの前の月たちの差分」。差分も一緒に固定する
      const carried = pendingDiffs(RC, data, closings, month, rates, { withMoved: false }).flatMap((g) => g.lines);
      const ref = closingRef(month);
      // 二重に締めない（同時に2人が押しても1つだけ）。この月に「請求済み」にした件数・金額も一緒に固定する（2027-01-01・reward-claim.js）。
      // 請求の記録を同じトランザクションで読む＝締めと同時に請求が足されても、数から漏れない
      const claims = await db.runTransaction(async (tx) => {
        const [cur, cs] = await Promise.all([tx.get(ref), tx.get(db.collection("rewardClaims").where("month", "==", month))]);
        if (cur.exists) throw new HttpsError("already-exists", "この月はすでに締めてあります。画面を読み込み直してください");
        const sum = claimSummary(cs.docs.map((d) => d.data()));
        tx.create(ref, {
          month, status: "closed",
          report: { people: rep.people, ojt: rep.ojt, totals: rep.totals, rates },
          carried, claims: sum,
          closedAt: FV.serverTimestamp(), closedBy: me.email, closedByName: me.name,
        });
        return sum;
      });
      return { ok: true, month, totals: rep.totals, carriedCount: carried.length, claims: { count: claims.count, total: claims.total } };
    }
  );

  const reopenRewardMonth = onCall(
    { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request, { allow: "admin" });
      const month = requireMonth(request.data);
      const reason = String((request.data && request.data.reason) || "").trim();
      if (!reason) throw new HttpsError("invalid-argument", "締めを外す理由を入れてください");
      if (reason.length > REASON_MAX) throw new HttpsError("invalid-argument", `理由は ${REASON_MAX} 字までです`);
      const ref = closingRef(month);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new HttpsError("failed-precondition", "この月は締めていません。画面を読み込み直してください");
        const c = snap.data();
        tx.set(ref.collection("history").doc(), {
          reopenedAt: FV.serverTimestamp(), reopenedBy: me.email, reopenedByName: me.name, reason,
          previous: { closedAt: c.closedAt || null, closedBy: c.closedBy || "", closedByName: c.closedByName || "", report: c.report || null, claims: c.claims || null },
        });
        tx.delete(ref);
      });
      return { ok: true, month };
    }
  );

  return { getRewardReport, closeRewardMonth, reopenRewardMonth, internals: { loadData, loadRates } }; // internals は reward-claim.js が使う（同じ読み方・同じ単価）
};

module.exports.helpers = { validMonth, prevMonth, jstMonthNow, monthEnd, diffLines, diffAgainstPaid, paidLinesOf, onlyViewer, onlyViewerLines, claimSummary };
