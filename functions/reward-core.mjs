// 伴走実績と報酬の数え方（2026-12-14 第2段・R1〜R3 決定済み）。
//
// 「完了」＝実施の記録（supportChecklists/{案件}.performance.date）と、取り消していない請求書（shipments の status が invoiced か paid で
// invoicedAt あり）の両方がそろった案件。単位は案件1件。完了した月＝記録の日付と請求書の発行日（JST）の遅いほうの月。
// 報酬の役（単価は appConfig/settings.rewardRates。無ければ DEFAULT_RATES）:
//   solo     実施者に performer
//   training トレーナーに performer の単価（役 trainer）・実施者（練習生）に trainee の単価（役 trainee）。OJT 1回に数える
//   observe  実施者に performer（見学した人には付けない・OJT に数えない）【R1】
//   振り分けた人（cases.triagedBy）に triage。triagedBy が無ければ付けない。同じ人が複数の役なら、それぞれ足す【R2】
// OJT の回数: 練習生ごと・記録の日付の月で数える（完了かどうかは問わない）。累積が 3 回を超えたら over【R3】
//
// 純粋関数だけ（DOM・Firestore・import なし）。正本はこのファイル。functions/reward-core.mjs はバイト単位で同じコピー
// （functions は CommonJS で ESM を require できないため。scripts/check-shared-sync.sh が一致を見張る）。
// 日付は自前の JST 変換（+9時間して UTC の部品で読む。端末の時計の地域に左右されない）。
// テスト: node scripts/test-reward-core.mjs

export const DEFAULT_RATES = Object.freeze({ performer: 15000, trainee: 5000, triage: 1000 });
export const OJT_LIMIT = 3;
export const ROLE_LABEL = Object.freeze({ performer: "実施者", trainer: "トレーナー", trainee: "練習生", triage: "振り分け" });

const JST_MS = 9 * 3600e3;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad2 = (n) => String(n).padStart(2, "0");

/** いろいろな形の日時 → JST の "YYYY-MM-DD"。読めなければ "" */
function ymdOf(v) {
  if (v == null || v === "") return "";
  let ms;
  if (typeof v === "string") {
    const s = v.trim();
    if (YMD.test(s)) return s;
    ms = Date.parse(s);
  } else if (typeof v === "number") ms = v;
  else if (v instanceof Date) ms = v.getTime();
  else if (typeof v === "object") {
    if (typeof v.toMillis === "function") ms = v.toMillis();
    else if (typeof v.toDate === "function") ms = v.toDate().getTime();
    else if (typeof v.seconds === "number") ms = v.seconds * 1000;
    else if (typeof v._seconds === "number") ms = v._seconds * 1000;
    else if (typeof v._ts === "string") ms = Date.parse(v._ts);
  }
  if (!Number.isFinite(ms)) return "";
  const t = new Date(ms + JST_MS);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}
const monthOf = (ymd) => (ymd ? ymd.slice(0, 7) : "");
const idOf = (s) => String(s || "").trim().toLowerCase(); // 人はメール（小文字）でまとめる
const caseIdOf = (k) => String((k && (k._id || k.id)) || "");
const invoiceNoOf = (s) => String((s && s.soNumber) || "").replace(/^SH/, "INV"); // invoice-doc.js の invoiceNoOf と同じ式

/** appConfig/settings から単価。rewardRates の各値が正の整数ならそれ、無ければ既定 */
export function ratesFrom(settings) {
  const r = (settings && settings.rewardRates) || {};
  const pick = (k) => (Number.isInteger(r[k]) && r[k] > 0 ? r[k] : DEFAULT_RATES[k]);
  return { performer: pick("performer"), trainee: pick("trainee"), triage: pick("triage") };
}

// performance は { date, … } そのもの、または supportChecklists の文書（.performance を持つ）のどちらでもよい
function perfOf(p) {
  if (!p || typeof p !== "object") return null;
  if (p.performance && typeof p.performance === "object" && p.date == null) return p.performance;
  return p;
}

/** 取り消していない請求書のうち、最初に発行したもの（同じ日なら請求書番号の小さいほう）。無ければ null */
function firstInvoice(kase, shipments) {
  const id = caseIdOf(kase);
  const list = (Array.isArray(shipments) ? shipments : [])
    .filter((s) => s && id && String(s.caseId || "") === id && (s.status === "invoiced" || s.status === "paid"))
    .map((s) => ({ date: ymdOf(s.invoicedAt), no: invoiceNoOf(s) }))
    .filter((x) => x.date);
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no < b.no ? -1 : a.no > b.no ? 1 : 0));
  return list[0] || null;
}

/** 案件の完了判定。月は記録の日付と請求書の発行日（JST）の遅いほう */
export function completionOf(kase, performance, shipments) {
  const p = perfOf(performance);
  const recordDate = p ? ymdOf(p.date) : "";
  const inv = firstInvoice(kase, shipments);
  const invoiceDate = inv ? inv.date : "";
  const invoiceNo = inv ? inv.no : "";
  if (!recordDate) return { done: false, month: null, recordDate, invoiceDate, invoiceNo, reason: "no-record" };
  if (!invoiceDate) return { done: false, month: null, recordDate, invoiceDate, invoiceNo, reason: "no-invoice" };
  const late = recordDate >= invoiceDate ? recordDate : invoiceDate;
  return { done: true, month: monthOf(late), recordDate, invoiceDate, invoiceNo, reason: null };
}

/** 完了した案件の報酬の行（人 × 役）。完了していなければ [] */
export function rewardLines(kase, performance, completion, rates) {
  if (!completion || !completion.done) return [];
  const p = perfOf(performance) || {};
  const r = rates || DEFAULT_RATES;
  const base = {
    caseId: caseIdOf(kase), caseNumber: kase.caseNumber == null ? "" : kase.caseNumber, officeName: kase.officeName || "",
    serviceType: kase.serviceType || "", invoiceNo: completion.invoiceNo || "", month: completion.month,
  };
  const out = [];
  const add = (id, name, role, amount) => {
    const userId = idOf(id);
    if (userId) out.push({ userId, userName: name || userId, role, amount, ...base });
  };
  if (p.mode === "training") {
    add(p.trainerId, p.trainerName, "trainer", r.performer);
    add(p.performerId, p.performerName, "trainee", r.trainee);
  } else if (p.mode === "solo" || p.mode === "observe") {
    add(p.performerId, p.performerName, "performer", r.performer);
  }
  add(kase.triagedBy, kase.triagedByName, "triage", r.triage);
  return out;
}

function perfMapOf(performances) {
  const map = new Map();
  if (Array.isArray(performances)) {
    for (const x of performances) if (x) map.set(String(x.caseId || x._id || x.id || ""), x.performance || x);
  } else if (performances && typeof performances === "object") {
    for (const k of Object.keys(performances)) map.set(k, performances[k]);
  }
  return map;
}

/**
 * 月ごとの報告。
 *   performances: { 案件ID: performance } か [{ caseId, performance }]（supportChecklists の文書でもよい）
 *   viewerId を渡したら、その人の行だけ（OJT もその人だけ・almost は自分が実施者・トレーナー・担当の案件だけ）
 *   almost は月に関係なく、いま「あと一歩」の案件すべて（記録だけ／請求書だけ。どちらも無い案件は出さない）
 */
export function buildMonthlyReport({ cases, performances, shipments, rates, month, viewerId } = {}) {
  const r = rates || DEFAULT_RATES;
  const pmap = perfMapOf(performances);
  const viewer = viewerId ? idOf(viewerId) : "";
  const people = new Map();
  const ojt = new Map();
  const almost = [];
  for (const kase of Array.isArray(cases) ? cases : []) {
    if (!kase) continue;
    const id = caseIdOf(kase);
    const perf = perfOf(pmap.get(id));
    const comp = completionOf(kase, perf, shipments);
    if (comp.done) {
      if (comp.month === month) {
        for (const ln of rewardLines(kase, perf, comp, r)) {
          let pr = people.get(ln.userId);
          if (!pr) people.set(ln.userId, (pr = { userId: ln.userId, userName: ln.userName, count: 0, total: 0, lines: [], _cases: new Set() }));
          pr.lines.push(ln);
          pr.total += ln.amount;
          pr._cases.add(ln.caseId);
          pr.count = pr._cases.size;
        }
      }
    } else if (comp.recordDate || comp.invoiceDate) {
      const mine = !viewer || [perf && perf.performerId, perf && perf.trainerId, kase.assignedUserId].some((x) => idOf(x) === viewer);
      if (mine) almost.push({ caseId: id, caseNumber: kase.caseNumber == null ? "" : kase.caseNumber, officeName: kase.officeName || "", reason: comp.reason });
    }
    if (perf && perf.mode === "training" && ymdOf(perf.date) && idOf(perf.performerId)) {
      const uid = idOf(perf.performerId);
      let o = ojt.get(uid);
      if (!o) ojt.set(uid, (o = { userId: uid, userName: perf.performerName || uid, month: {}, cumulative: 0, over: false }));
      const m = monthOf(ymdOf(perf.date));
      o.month[m] = (o.month[m] || 0) + 1;
      o.cumulative += 1;
      o.over = o.cumulative > OJT_LIMIT;
    }
  }
  const byName = (a, b) => (a.userName < b.userName ? -1 : a.userName > b.userName ? 1 : a.userId < b.userId ? -1 : 1);
  let peopleOut = [...people.values()].map(({ _cases, ...x }) => x).sort(byName);
  let ojtOut = [...ojt.values()].sort(byName);
  if (viewer) {
    peopleOut = peopleOut.filter((x) => x.userId === viewer);
    ojtOut = ojtOut.filter((x) => x.userId === viewer);
  }
  const totals = { count: peopleOut.reduce((s, x) => s + x.count, 0), total: peopleOut.reduce((s, x) => s + x.total, 0), people: peopleOut.length };
  return { month: month || null, people: peopleOut, ojt: ojtOut, almost, totals };
}

/**
 * CSV 用の行（最初の行が見出し）。列: 月・氏名・役・案件番号・事業所・サービス種別・請求書番号・金額
 * diffs（締め後の差分・[{ month, lines }]）を渡すと、その行も最後に足す。月は元の月・役の列は「差分（◯月分）」＋役・取り消しの金額はマイナス
 */
export function reportCsvRows(report, diffs) {
  const rows = [["月", "氏名", "役", "案件番号", "事業所", "サービス種別", "請求書番号", "金額"]];
  for (const p of (report && report.people) || []) {
    for (const l of p.lines) {
      rows.push([l.month, l.userName, ROLE_LABEL[l.role] || l.role, l.caseNumber, l.officeName, l.serviceType, l.invoiceNo, l.amount]);
    }
  }
  for (const g of Array.isArray(diffs) ? diffs : []) {
    const mo = Number(String(g.month || "").slice(5, 7));
    for (const l of g.lines || []) {
      const role = `差分（${mo}月分）${ROLE_LABEL[l.role] || l.role}${l.kind === "removed" ? "・取り消し" : ""}`;
      rows.push([l.month || g.month, l.userName, role, l.caseNumber, l.officeName, l.serviceType || "", l.invoiceNo, l.kind === "removed" ? -l.amount : l.amount]);
    }
  }
  return rows;
}

// ===== 請求の記録（2027-01-01）=====
// 「請求」＝担当者が業務報告シートに入れて、法人に報酬を請求したこと。案件 × 人 × 枠（伴走支援／振り分け）につき1件を rewardClaims に残す。
// 完了の判定と金額は上の数え方（completionOf・rewardLines）のまま。ここは「請求の記録」と突き合わせるだけ。
export const CLAIM_SLOT_LABEL = Object.freeze({ support: "伴走支援", triage: "振り分け" });
export const CLAIM_STATE_LABEL = Object.freeze({
  unclaimed: "未請求", claimed: "請求済み", waiting: "まだ請求できない",
  notready: "請求済み・記録か請求書なし", mismatch: "請求済み・金額が違う", noline: "請求済み・記録の人と違う",
  duplicate: "二重に請求", nocase: "請求済み・案件が不明",
});
/** 請求はあるが、確かめる必要がある状態 */
export const CLAIM_PROBLEM = Object.freeze(["duplicate", "noline", "mismatch", "notready", "nocase"]);
export const claimSlotOf = (role) => (role === "triage" ? "triage" : "support");
/** 請求の記録の文書ID。同じ案件・人・枠は同じIDになる＝二重に作れない */
export const claimIdOf = (caseId, userId, slot) => `${String(caseId)}__${idOf(userId)}__${slot === "triage" ? "triage" : "support"}`;

/**
 * 請求の一覧（案件 × 人 × 枠で1行）。
 *   claims: rewardClaims の文書 [{ _id, caseId, caseNumber, officeName, userId, userName, slot, amount, month, … }]
 *   viewerId を渡したら、その人の行だけ（ほかの人の請求とのぶつかりを見つけるため、claims は全員分を渡す）
 *   conflict: 未請求だが、同じ案件・枠で、別の人が記録の額より多く（または記録では報酬が付かないのに）もう請求している
 */
export function buildClaimRows({ cases, performances, shipments, rates, claims, viewerId } = {}) {
  const r = rates || DEFAULT_RATES;
  const pmap = perfMapOf(performances);
  const viewer = viewerId ? idOf(viewerId) : "";
  const byCase = new Map(); // 請求書は案件ごとにまとめておく（案件の数 × 出荷の数 の総当たりにしない）
  for (const s of Array.isArray(shipments) ? shipments : []) {
    const k = String((s && s.caseId) || "");
    if (k) { if (!byCase.has(k)) byCase.set(k, []); byCase.get(k).push(s); }
  }
  const rows = new Map();
  const comps = new Map();
  const rowOf = (caseId, userId, slot, base) => {
    const key = claimIdOf(caseId, userId, slot);
    if (!rows.has(key)) rows.set(key, { key, caseId, userId: idOf(userId), slot, due: 0, roles: [], month: null, reason: null, claims: [], ...base });
    return rows.get(key);
  };
  for (const kase of Array.isArray(cases) ? cases : []) {
    if (!kase) continue;
    const id = caseIdOf(kase);
    const perf = perfOf(pmap.get(id));
    const comp = completionOf(kase, perf, byCase.get(id) || []);
    comps.set(id, comp);
    const base = {
      caseNumber: kase.caseNumber == null ? "" : kase.caseNumber, officeName: kase.officeName || "", serviceType: kase.serviceType || "",
      recordDate: comp.recordDate, invoiceDate: comp.invoiceDate,
    };
    if (comp.done) {
      for (const ln of rewardLines(kase, perf, comp, r)) {
        const row = rowOf(id, ln.userId, claimSlotOf(ln.role), { ...base, userName: ln.userName });
        row.due += ln.amount; row.roles.push(ln.role); row.month = comp.month;
      }
    } else if (comp.recordDate || comp.invoiceDate) {
      const who = comp.recordDate
        ? [[perf.mode === "training" ? perf.trainerId : "", perf.trainerName], [perf.performerId, perf.performerName]]
        : [[kase.assignedUserId, kase.assignedUserName]]; // 記録が無いので、実施した人はまだ分からない（担当を出す）
      for (const [uid, name] of who) if (idOf(uid)) rowOf(id, uid, "support", { ...base, userName: name || idOf(uid) }).reason = comp.reason;
    }
  }
  for (const c of Array.isArray(claims) ? claims : []) {
    if (!c) continue;
    const id = String(c.caseId || "");
    const slot = c.slot === "triage" ? "triage" : "support";
    const comp = comps.get(id);
    const row = rowOf(id || `?${c._id || ""}`, c.userId, slot, {
      caseNumber: c.caseNumber == null ? "" : c.caseNumber, officeName: c.officeName || "", serviceType: c.serviceType || "", userName: c.userName || idOf(c.userId),
      recordDate: comp ? comp.recordDate : "", invoiceDate: comp ? comp.invoiceDate : "",
    });
    row.claims.push(c);
  }
  // 記録の額より多い請求が先に入っている案件・枠（実施した人・役・振り分けた人が、請求のあとで変わった等）。ほかの人がもう一度請求すると二重払いになる
  const over = new Map(); // 案件|枠 → 多く請求している人
  for (const x of rows.values()) {
    if (!comps.get(x.caseId)?.done || !x.claims.some((c) => (Number(c.amount) || 0) > x.due)) continue;
    const k = `${x.caseId}|${x.slot}`;
    if (!over.has(k)) over.set(k, new Set());
    over.get(k).add(x.userId);
  }
  const clash = (row) => [...(over.get(`${row.caseId}|${row.slot}`) || [])].some((u) => u !== row.userId);
  const out = [];
  for (const row of rows.values()) {
    if (viewer && row.userId !== viewer) continue;
    const claimed = row.claims.reduce((s, c) => s + (Number(c.amount) || 0), 0);
    const comp = comps.get(row.caseId);
    let state;
    if (!row.claims.length) state = row.due > 0 ? "unclaimed" : "waiting";
    else if (row.caseId.startsWith("?")) state = "nocase";
    else if (row.claims.length > 1) state = "duplicate";
    else if (!comp || !comp.done) state = "notready";
    else if (!row.due) state = "noline";
    else state = claimed === row.due ? "claimed" : "mismatch";
    if (state === "notready" && !row.reason) row.reason = comp ? comp.reason : "no-record";
    out.push({ ...row, caseId: row.caseId.startsWith("?") ? "" : row.caseId, claimed, state, conflict: state === "unclaimed" && clash(row) });
  }
  const num = (a, b) => String(a.caseNumber).localeCompare(String(b.caseNumber), "ja", { numeric: true });
  return out.sort((a, b) => (a.userName < b.userName ? -1 : a.userName > b.userName ? 1 : num(a, b) || (a.key < b.key ? -1 : 1)));
}

/** 人ごとの合計。未請求・請求済み・確かめる件 */
export function claimPeople(rows) {
  const m = new Map();
  for (const r of rows || []) {
    if (!m.has(r.userId)) m.set(r.userId, { userId: r.userId, userName: r.userName, claimedCount: 0, claimedTotal: 0, unclaimedCount: 0, unclaimedTotal: 0, waiting: 0, problems: 0 });
    const p = m.get(r.userId);
    p.claimedCount += r.claims.length; p.claimedTotal += r.claimed;
    if (r.state === "unclaimed") { p.unclaimedCount++; p.unclaimedTotal += r.due; }
    if (r.state === "waiting") p.waiting++;
    if (CLAIM_PROBLEM.includes(r.state)) p.problems++;
  }
  return [...m.values()].sort((a, b) => (a.userName < b.userName ? -1 : a.userName > b.userName ? 1 : 0));
}

/** 請求した月ごとの件数・金額・人数（新しい月が上） */
export function claimMonths(rows) {
  const m = new Map();
  for (const r of rows || []) for (const c of r.claims) {
    if (!m.has(c.month)) m.set(c.month, { month: c.month, count: 0, total: 0, support: 0, triage: 0, paidCount: 0, paidTotal: 0, _d: new Set(), _p: new Set() });
    const x = m.get(c.month);
    x.count++; x[r.slot]++; x.total += Number(c.amount) || 0; x._p.add(r.userId);
    if (c.paidDate) { x.paidCount++; x.paidTotal += Number(c.amount) || 0; x._d.add(c.paidDate); } // 支払い済み（2027-01-02）
  }
  return [...m.values()].map(({ _p, _d, ...x }) => ({ ...x, people: _p.size, paidDates: [..._d].sort() })).sort((a, b) => (a.month < b.month ? 1 : -1));
}

/** 支払いの記録の対象の選択肢。請求した月の、人ごとの請求の記録の ID・金額（paid=false: 支払い待ち／true: 支払い済み）。最初の行は全員（userId は空）。
 *  支払った日が2つ以上あるときは、日ごとの行も足す（片方の日だけ取り消せるように） */
export function paidPeople(rows, month, paid) {
  const m = new Map();
  for (const r of rows || []) for (const c of r.claims) {
    if (c.month !== month || !!c.paidDate !== !!paid) continue;
    for (const [userId, userName, date] of [["", "全員", ""], ["", "全員", c.paidDate], [r.userId, r.userName, ""], [r.userId, r.userName, c.paidDate]].filter((x, i) => i % 2 === 0 || x[2])) {
      const k = `${userId}|${date}`;
      if (!m.has(k)) m.set(k, { userId, userName, date, ids: [], dates: [], total: 0, problems: 0 });
      const x = m.get(k);
      x.ids.push(c.id); x.total += Number(c.amount) || 0; if (CLAIM_PROBLEM.includes(r.state)) x.problems++;
      if (c.paidDate && !x.dates.includes(c.paidDate)) x.dates.push(c.paidDate);
    }
  }
  const out = [...m.values()].filter((x) => !x.date || m.get(`${x.userId}|`).dates.length > 1);
  for (const x of out) x.dates.sort();
  const key = (x) => [x.userId ? 1 : 0, x.userName, x.userId, x.date].join("\u0000");
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** 請求の一覧の CSV 用の行 */
export function claimCsvRows(rows) {
  const out = [["氏名", "区分", "案件番号", "事業所", "サービス種別", "役", "実施日", "請求書の日", "完了した月", "報酬の額", "請求した額", "請求した月", "支払った日", "状態"]];
  for (const r of rows || []) {
    out.push([r.userName, CLAIM_SLOT_LABEL[r.slot], r.caseNumber, r.officeName, r.serviceType, r.roles.map((x) => ROLE_LABEL[x]).join("・"), r.recordDate, r.invoiceDate,
      r.month || "", r.due, r.claimed, r.claims.map((c) => c.month).join("・"), r.claims.map((c) => c.paidDate || "").filter(Boolean).join("・"), CLAIM_STATE_LABEL[r.state] + (r.conflict ? "（別の人が請求済み）" : "")]);
  }
  return out;
}
