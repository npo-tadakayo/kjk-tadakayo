// 1件ずつ作った見積もりを「まとめ見積もり」に入れる／外すときの判定（2026-12-13 画面の改良 第4弾 U9a）。末尾に「まとめて作る」（U9b）の判定・並び・引き継ぎも持つ
//
// 純粋関数だけ（画面とサーバーで同じ判定を使う）。正本はこのファイル。functions/quote-group-join-rules.mjs はバイト単位で同じコピー
// （functions は CommonJS で ESM を require できないため。scripts/check-shared-sync.sh が一致を見張る）。
//
// 入れる（join）とは: 版は作り直さず・金額も変えず・メールも送らずに、
//   各案件の「最新の見積もり」に groupId・groupIndex・groupSize を書き、案件に quoteGroupId を書くこと。
//   まとめの所属は案件の quoteGroupId（合計見積書・重複候補）と、見積もりの groupId（承諾書・申込の全員一括）の両方が見るので、
//   どの事業所にも両方をそろえて書く。
//
// 入力の「案件の材料」（entry）:
//   { caseId, corpName, officeName, caseNumber, quoteGroupId, latestQuoteId,
//     quotes: [{ id, version, status, validUntil, groupId, groupIndex, estNo, corpName }] }   … その案件の見積もり全版
//   validUntil は Firestore の Timestamp（toMillis/toDate）・Date・ミリ秒のどれでもよい。

export const MAX_GROUP_SIZE = 20; // 承諾書・申込で1回に扱える事業所数（accept の 1〜20 と同じ）

// 画面に出す理由（短い日本語）
export const REASONS = {
  no_quote: "見積もりがありません",
  accepted: "申し込み済みのため入れられません",
  not_issued: "発行中の見積もりではありません",
  not_latest: "最新の版ではありません",
  expired: "有効期限が切れています",
  other_group: "別のまとめに入っています",
  group_conflict: "まとめの記録がずれています（管理者に確認してください）",
  already: "まとめに入っています",
  corp_missing: "法人名が入っていません",
  corp_diff: "法人名が違います",
  group_accepted: "このまとめには申し込み済みの事業所があるため、追加できません",
  group_accepted_leave: "このまとめには申し込み済みの事業所があるため、外せません。",
  stamp_missing: "まとめの印が欠けています（入れ直せます）",
  // まとめて作る（U9b）
  accepted_create: "申し込み済みです（見積もりの変更は「内容を変更する」から）",
  archived: "対象外（アーカイブ）の案件です",
  member: "いまのまとめに入っています（新しい版を作り直します）",
};
export const TOO_MANY = `1つのまとめに入れられるのは${MAX_GROUP_SIZE}事業所までです`;

/** 法人名の比べ方。全角・半角をそろえ（NFKC）、空白（全角含む）の連続を1つにして前後を除く。これ以上は直さない（株式会社の有無・括弧は別の法人とみなす） */
export function normalizeCorpName(s) {
  return String(s == null ? "" : s).normalize("NFKC").replace(/[\s　]+/g, " ").trim();
}

/** 時刻をミリ秒に。読めなければ null */
export function tsMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof v.toMillis === "function") { const t = v.toMillis(); return Number.isFinite(t) ? t : null; }
  if (typeof v.toDate === "function") { const t = v.toDate().getTime(); return Number.isFinite(t) ? t : null; }
  const sec = v.seconds != null ? v.seconds : v._seconds;
  if (sec != null) return Number(sec) * 1000;
  return null;
}

const qid = (q) => (q && (q.id != null ? q.id : q._id)) || "";
const ver = (q) => Number(q && q.version) || 0;

/** その案件の最新の見積もり。案件の latestQuoteId が指すものを優先、無ければ旧版でない中で最も版が高いもの */
export function pickLatest(entry) {
  const list = Array.isArray(entry && entry.quotes) ? entry.quotes.filter(Boolean) : [];
  if (!list.length) return null;
  const byId = entry.latestQuoteId ? list.find((q) => qid(q) === entry.latestQuoteId) : null;
  if (byId) return byId;
  return list.filter((q) => q.status !== "superseded").sort((a, b) => ver(b) - ver(a))[0] || null;
}

/** この案件が入っているまとめのID（見積もりの groupId が正・無ければ案件の quoteGroupId）。両方あって違うなら conflict */
export function groupOf(entry) {
  const latest = pickLatest(entry);
  const qg = (latest && latest.groupId) || "";
  const cg = (entry && entry.quoteGroupId) || "";
  if (qg && cg && qg !== cg) return { id: qg, conflict: true };
  return { id: qg || cg || "", conflict: false };
}

/**
 * まとめの印（見積もりの groupId）が、案件の quoteGroupId と同じまとめを指していないか。
 * 古い改版が groupId を落とした案件（案件には quoteGroupId があるが、最新の見積もりに groupId が無い）がこれ。
 * 見積もりの groupId が別のまとめを指す（conflict）ものはここに含めない。
 */
export function stampMissing(entry) {
  const latest = pickLatest(entry);
  return !!(latest && !latest.groupId && entry && entry.quoteGroupId);
}

/** 最新の見積もりにまとめの印（groupId）が入っている事業所か。gid を渡すと、そのまとめの印か */
export function isStamped(entry, gid) {
  const latest = pickLatest(entry);
  return !!(latest && latest.groupId && (!gid || latest.groupId === gid));
}

/** 案件の法人名（案件に無ければ最新の見積もりの法人名） */
export function corpOf(entry) {
  const latest = pickLatest(entry);
  return (entry && entry.corpName) || (latest && latest.corpName) || "";
}

/**
 * 1件が「まとめに入れられる状態か」（法人名・今のまとめは見ない）。
 * 発行中（issued）・最新の版・有効期限内・この案件に申し込み済みの版が無い。
 * @returns {{ok:boolean, code?:string, reason?:string, latest?:object}}
 */
export function judgeQuoteState(entry, nowMs) {
  const list = Array.isArray(entry && entry.quotes) ? entry.quotes.filter(Boolean) : [];
  const latest = pickLatest(entry);
  const ng = (code) => ({ ok: false, code, reason: REASONS[code] });
  if (!latest) return ng("no_quote");
  if (list.some((q) => q.status === "accepted")) return ng("accepted");
  if (list.some((q) => qid(q) !== qid(latest) && ver(q) > ver(latest))) return ng("not_latest");
  if (latest.status === "expired") return ng("expired");
  if (latest.status !== "issued") return ng("not_issued");
  const until = tsMs(latest.validUntil);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (until != null && until <= now) return ng("expired");
  return { ok: true, latest };
}

/**
 * 入れてよい案件かを一覧で判定する。
 * @param {object} p
 * @param {object} p.base        基準の案件（entry）。この案件のまとめ（無ければ新しいまとめ）に、candidates を入れる
 * @param {object[]} p.candidates 入れたい案件（entry）。base と同じ案件は無視する
 * @param {object[]} [p.members]  base がすでに入っているまとめの、base 以外の事業所（entry）。申し込み済みの確認と人数の数え上げに使う
 * @param {number} [p.nowMs]
 * @returns {{ ok:boolean, message:string, baseOk:boolean, baseReason:string, groupId:string,
 *   results:{caseId:string, ok:boolean, already?:boolean, code?:string, reason?:string}[],
 *   joinIds:string[], existingCount:number, maxNew:number }}
 *   ok … 入れられる事業所が1件以上あり、できあがるまとめが2〜MAX_GROUP_SIZE事業所に収まる。message は ok でないときの理由
 */
export function checkJoinCandidates({ base, candidates, members = [], nowMs } = {}) {
  const baseState = judgeQuoteState(base, nowMs);
  const baseGroup = groupOf(base);
  let baseReason = baseState.ok ? "" : baseState.reason;
  if (!baseReason && baseGroup.conflict) baseReason = REASONS.group_conflict;
  const baseCorp = normalizeCorpName(corpOf(base));
  if (!baseReason && !baseCorp) baseReason = REASONS.corp_missing;

  const mates = (Array.isArray(members) ? members : []).filter((m) => m && m.caseId !== base.caseId);
  // すでに入っている事業所の人数（base を入れて数える。グループを持たない base は 1）
  // 印が欠けている事業所（案件だけ quoteGroupId がある）は、入れ直すまでまとめの人数に数えない
  const existingCount = (baseGroup.id ? 1 + mates.filter((m) => isStamped(m, baseGroup.id)).length : 1);
  if (!baseReason && mates.some((m) => {
    const list = Array.isArray(m.quotes) ? m.quotes : [];
    return list.some((q) => q && q.status === "accepted");
  })) baseReason = REASONS.group_accepted;

  const seen = new Set([base.caseId]);
  const results = [];
  for (const c of Array.isArray(candidates) ? candidates : []) {
    if (!c || seen.has(c.caseId)) continue;
    seen.add(c.caseId);
    const g = groupOf(c);
    if (g.conflict) { results.push({ caseId: c.caseId, ok: false, code: "group_conflict", reason: REASONS.group_conflict }); continue; }
    if (g.id && baseGroup.id && g.id === baseGroup.id) {
      if (stampMissing(c)) { // まとめの印が欠けている: 発行中・期限内・申し込み済みなし なら、入れ直せる（印を書き直す）
        const st2 = judgeQuoteState(c, nowMs);
        results.push(st2.ok ? { caseId: c.caseId, ok: true, restamp: true, reason: REASONS.stamp_missing } : { caseId: c.caseId, ok: false, code: st2.code, reason: st2.reason });
        continue;
      }
      results.push({ caseId: c.caseId, ok: false, already: true, code: "already", reason: REASONS.already });
      continue;
    }
    if (g.id) { results.push({ caseId: c.caseId, ok: false, code: "other_group", reason: REASONS.other_group }); continue; }
    const corp = normalizeCorpName(corpOf(c));
    if (!corp) { results.push({ caseId: c.caseId, ok: false, code: "corp_missing", reason: REASONS.corp_missing }); continue; }
    if (baseCorp && corp !== baseCorp) { results.push({ caseId: c.caseId, ok: false, code: "corp_diff", reason: REASONS.corp_diff }); continue; }
    const st = judgeQuoteState(c, nowMs);
    if (!st.ok) { results.push({ caseId: c.caseId, ok: false, code: st.code, reason: st.reason }); continue; }
    results.push({ caseId: c.caseId, ok: true });
  }
  const joinIds = results.filter((r) => r.ok).map((r) => r.caseId);
  const maxNew = Math.max(0, MAX_GROUP_SIZE - existingCount);

  let message = "";
  if (baseReason) message = `この案件はまとめに入れられません（${baseReason}）`;
  else if (!joinIds.length) message = "まとめに入れられる事業所がありません";
  else if (joinIds.length > maxNew) message = TOO_MANY;
  return { ok: !message, message, baseOk: !baseReason, baseReason, groupId: baseGroup.id, results, joinIds, existingCount, maxNew };
}

const idxOf = (m) => (Number.isFinite(Number(m && m.groupIndex)) && m.groupIndex != null ? Number(m.groupIndex) : null);

/**
 * まとめに入れたあとの、各事業所の groupIndex（0始まり・公開の見積もりページと同じ）と groupSize を決める。
 * 並びは、すでに入っている事業所を groupIndex の小さい順（無いものは最後・渡した順）、そのあとに新しく入れる事業所（渡した順）。
 * @param {{caseId:string, quoteId:string, groupIndex?:number}[]} existing  すでに入っている事業所（base を含める）
 * @param {{caseId:string, quoteId:string}[]} joiners
 * @returns {{caseId:string, quoteId:string, groupIndex:number, groupSize:number}[]}
 */
export function planGroupAssignment(existing, joiners) {
  const ex = (existing || []).map((m, i) => ({ m, i })).sort((a, b) => {
    const ai = idxOf(a.m), bi = idxOf(b.m);
    if (ai == null && bi == null) return a.i - b.i;
    if (ai == null) return 1;
    if (bi == null) return -1;
    return ai - bi || a.i - b.i;
  }).map((x) => x.m);
  const all = [...ex, ...(joiners || [])];
  return all.map((m, i) => ({ caseId: m.caseId, quoteId: m.quoteId, groupIndex: i, groupSize: all.length }));
}

/**
 * まとめから1件外したあとの計画。
 * @param {{caseId:string, quoteId:string, groupIndex?:number}[]} members  いま入っている事業所（外す案件を含む）
 * @param {string} leaveCaseId
 * @returns {{ok:boolean, message?:string, remaining:object[], dissolve:boolean}}
 *   remaining … 残る事業所の新しい groupIndex・groupSize（dissolve が true なら残りも全員まとめから外す）
 *   dissolve … 残りが1事業所以下になるので、まとめそのものをなくす
 */
export function planLeave(members, leaveCaseId) {
  const list = members || [];
  if (!list.some((m) => m.caseId === leaveCaseId)) return { ok: false, message: "この案件はまとめに入っていません", remaining: [], dissolve: false };
  const rest = list.filter((m) => m.caseId !== leaveCaseId);
  if (rest.length < 2) return { ok: true, remaining: rest.map((m) => ({ caseId: m.caseId, quoteId: m.quoteId })), dissolve: true };
  return { ok: true, remaining: planGroupAssignment(rest, []), dissolve: false };
}

/**
 * 外してよい状態か（最新の見積もりが発行中で、この案件に申し込み済みの版が無い。期限切れは外してよい）。
 * members … いまのまとめの、この案件以外の事業所（entry）。**1つでも申し込み済みの版があれば外せない**
 * （申し込み済みの事業所の見積もりから、まとめの印を剥がさないため。承諾書にはまとめのIDが残っている）。
 * @returns {{ok:boolean, code?:string, reason?:string, latest?:object}}
 */
export function canLeaveState(entry, members = []) {
  const list = Array.isArray(entry && entry.quotes) ? entry.quotes.filter(Boolean) : [];
  const latest = pickLatest(entry);
  if (!latest) return { ok: false, code: "no_quote", reason: REASONS.no_quote };
  if (list.some((q) => q.status === "accepted")) return { ok: false, code: "accepted", reason: "申し込み済みのため外せません" };
  if (latest.status !== "issued") return { ok: false, code: "not_issued", reason: "発行中の見積もりではないため外せません" };
  const mates = (Array.isArray(members) ? members : []).filter((m) => m && m.caseId !== (entry && entry.caseId));
  if (mates.some((m) => (Array.isArray(m.quotes) ? m.quotes : []).some((q) => q && q.status === "accepted"))) {
    return { ok: false, code: "group_accepted", reason: REASONS.group_accepted_leave };
  }
  return { ok: true, latest };
}

// ---- まとめて作る（2026-12-13 画面の改良 第4弾 U9b）----
// 同じ法人の事業所の見積もりを、1つのまとめ見積もりとして一度に作る（Callable staffCreateQuoteGroup と画面の2段目の選択）。
// 作れるのは「新しい見積もりを作れる案件」＝申し込み済みの版が無い・アーカイブされていない案件。見積もりが無くてもよい（最初の版になる）。
// すでにまとめに入っている案件は、同じまとめなら作り直せる（新しい版は同じ groupIndex を引き継ぐ）。別のまとめの案件は作れない。

/** その案件が「新しい見積もりを作れる状態か」（申し込み済みの版が無い・アーカイブされていない）。法人名・まとめは見ない */
export function judgeCreateState(entry) {
  const list = Array.isArray(entry && entry.quotes) ? entry.quotes.filter(Boolean) : [];
  const ng = (code) => ({ ok: false, code, reason: REASONS[code] });
  if (entry && entry.archived) return ng("archived");
  if (list.some((q) => q.status === "accepted")) return ng("accepted_create");
  return { ok: true };
}

/**
 * 作れる案件かを一覧で判定する。
 * @param {object} p
 * @param {object} p.base        基準の案件（entry・まとめの法人はこの案件）
 * @param {object[]} p.candidates 作りたい案件（entry）。base と同じ案件は無視する
 * @param {object[]} [p.members]  base がすでに入っているまとめの、base 以外の事業所（entry）
 * @returns {{ baseOk:boolean, baseReason:string, groupId:string, results:{caseId:string, ok:boolean, member?:boolean, code?:string, reason?:string}[], okIds:string[] }}
 */
export function checkCreateCandidates({ base, candidates, members = [] } = {}) {
  const baseGroup = groupOf(base);
  const baseState = judgeCreateState(base);
  let baseReason = baseState.ok ? "" : baseState.reason;
  if (!baseReason && baseGroup.conflict) baseReason = REASONS.group_conflict;
  const baseCorp = normalizeCorpName(corpOf(base));
  if (!baseReason && !baseCorp) baseReason = REASONS.corp_missing;
  const mates = (Array.isArray(members) ? members : []).filter((m) => m && m.caseId !== base.caseId);
  if (!baseReason && mates.some((m) => (Array.isArray(m.quotes) ? m.quotes : []).some((q) => q && q.status === "accepted"))) baseReason = REASONS.group_accepted;

  const seen = new Set([base.caseId]);
  const results = [];
  for (const c of Array.isArray(candidates) ? candidates : []) {
    if (!c || seen.has(c.caseId)) continue;
    seen.add(c.caseId);
    const ng = (code) => results.push({ caseId: c.caseId, ok: false, code, reason: REASONS[code] });
    const g = groupOf(c);
    if (g.conflict) { ng("group_conflict"); continue; }
    if (g.id && !(baseGroup.id && g.id === baseGroup.id)) { ng("other_group"); continue; }
    const corp = normalizeCorpName(corpOf(c));
    if (!corp) { ng("corp_missing"); continue; }
    if (baseCorp && corp !== baseCorp) { ng("corp_diff"); continue; }
    const st = judgeCreateState(c);
    if (!st.ok) { ng(st.code); continue; }
    const member = !!(g.id && baseGroup.id && g.id === baseGroup.id);
    results.push({ caseId: c.caseId, ok: true, ...(member ? { member: true, reason: stampMissing(c) ? REASONS.stamp_missing : REASONS.member } : {}) });
  }
  return { baseOk: !baseReason, baseReason, groupId: baseGroup.id, results, okIds: results.filter((r) => r.ok).map((r) => r.caseId) };
}

/** 作ったあとのまとめの事業所数（いまのまとめの事業所と、今回作る事業所の和集合。base は必ず入る） */
export function groupSizeAfterCreate({ base, members = [], entryIds = [] } = {}) {
  const all = new Set(entryIds);
  all.add(base.caseId);
  if (groupOf(base).id) (Array.isArray(members) ? members : []).forEach((m) => { if (m && m.caseId) all.add(m.caseId); });
  return all.size;
}

/**
 * まとめて作ったあとの、各事業所の groupIndex（0始まり）と groupSize。
 * すでにまとめに入っている事業所は今の groupIndex の順のまま（作り直す事業所も同じ位置）、新しく入る事業所は渡した順にそのあとへ。
 * @param {{caseId:string, quoteId?:string, groupIndex?:number}[]} existing  いまのまとめの事業所（base を含める。まとめに入っていなければ空）
 * @param {string[]} entryCaseIds  今回作る事業所（渡した順）
 */
export function planCreateAssignment(existing, entryCaseIds) {
  const have = new Set((existing || []).map((m) => m.caseId));
  const joiners = (entryCaseIds || []).filter((id, i, a) => !have.has(id) && a.indexOf(id) === i).map((id) => ({ caseId: id, quoteId: "" }));
  return planGroupAssignment(existing, joiners).map((p) => ({ caseId: p.caseId, groupIndex: p.groupIndex, groupSize: p.groupSize }));
}

/**
 * 見積もりの新しい版に引き継ぐ、まとめの印（reviseQuote・staffCreateQuote・U9b）。
 * **前の版（作り直しの元・置き換える版）の groupId が、案件の quoteGroupId と同じときだけ**引き継ぐ。
 * 案件に quoteGroupId があるのに前の版に groupId が無い（古い改版が落とした）案件は、何も引き継がない
 * （引き継ぐと、承諾書の判定で勝手にまとめに戻ってしまう）。まとめに戻すのは、職員の操作（U9a の入れる・U9b のまとめて作る）だけ。
 * 案件に quoteGroupId が無く、前の版にだけ groupId があるときは、前の版のまとめを残す（印を落とさない）。
 * groupIndex・groupSize は、前の版の値を写す。まとめに入っていなければ null。
 */
export function carryGroupFields(caseGroupId, prev) {
  const pg = (prev && prev.groupId) || "";
  if (!pg) return null;
  if (caseGroupId && caseGroupId !== pg) return null;
  const out = { groupId: pg };
  if (prev.groupIndex != null && Number.isFinite(Number(prev.groupIndex))) out.groupIndex = Number(prev.groupIndex);
  if (prev.groupSize != null && Number.isFinite(Number(prev.groupSize))) out.groupSize = Number(prev.groupSize);
  return out;
}
