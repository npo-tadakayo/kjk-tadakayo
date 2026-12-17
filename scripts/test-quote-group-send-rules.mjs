// 合計見積書の「まとめて事業所へ送付」（U9c）の判定・確認の中身・結線のテスト。node scripts/test-quote-group-send-rules.mjs
//   ・admin/js/quote-group-send-rules.js … 1通10事業所に分ける・宛先の候補・件名（（1/2）・【再送】）・サーバーの確かめ
//   ・admin/js/quote-group-send-model.js … 確認の画面に出す中身
//   ・結線（Callable・練習の代役・画面のボタン・確認の部品の拡張）
// Firestore には触れない。functions 側のコピー（.mjs）が正本と同じ答えを出すことも確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../admin/js/quote-group-send-rules.js";
import * as RF from "../functions/quote-group-send-rules.mjs";
import * as M from "../admin/js/quote-group-send-model.js";
import { confirmHtml } from "../admin/js/quote-send-confirm.js";

const rd = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const office = (i, o = {}) => ({ caseId: `c${i}`, officeName: `事業所${i}`, groupIndex: i, contactEmail: `office${i}@example.test`,
  quote: { id: `q${i}`, status: "issued", estNo: `EST-2026-${String(100 + i).padStart(4, "0")}`, version: 1, mailedAt: null, amounts: { totalIncl: 10000 * (i + 1) } }, ...o });
const offices = (k) => Array.from({ length: k }, (_, i) => office(i));

t("splitParts: 10以下は1通・11〜20は2通で同じ数に近づける（10＋1にしない）・空は []", () => {
  const sizes = (k) => R.splitParts(Array.from({ length: k }, (_, i) => i)).map((p) => p.length);
  assert.deepEqual(sizes(0), []);
  assert.deepEqual(sizes(1), [1]);
  assert.deepEqual(sizes(10), [10]);
  assert.deepEqual(sizes(11), [6, 5]);
  assert.deepEqual(sizes(20), [10, 10]);
  assert.deepEqual(sizes(21), [7, 7, 7]);
  for (let k = 1; k <= 45; k++) { const s = sizes(k); assert.ok(s.every((x) => x >= 1 && x <= 10), String(k)); assert.equal(s.reduce((a, b) => a + b, 0), k); }
  // 順序は保つ
  assert.deepEqual(R.splitParts([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11]]);
});

t("件名: 公開のまとめ送付と同じ文面（付けるものが無ければ一字一句同じ）・（1/2）・【再送】", () => {
  assert.equal(R.groupMailSubject({ count: 3 }), "【NPO法人タダカヨ】お見積書（3事業所分）をお送りします");
  assert.equal(R.groupMailSubject({ count: 6, part: 1, parts: 2 }), "【NPO法人タダカヨ】お見積書（6事業所分）をお送りします（1/2）");
  assert.equal(R.groupMailSubject({ count: 5, part: 2, parts: 2 }), "【NPO法人タダカヨ】お見積書（5事業所分）をお送りします（2/2）");
  assert.equal(R.groupMailSubject({ count: 3, resend: true }), "【再送】【NPO法人タダカヨ】お見積書（3事業所分）をお送りします");
  assert.equal(R.groupMailSubject({ count: 3, part: 2, parts: 3, resend: true }), "【再送】【NPO法人タダカヨ】お見積書（3事業所分）をお送りします（2/3）");
  assert.equal(R.partMark(1, 1), "");
  // 公開の経路（functions/index.js）の件名の元と同じ文字であること
  assert.match(rd("functions/index.js"), /quoteGroupMailText\(saves\.map/);
});

t("【再送】の規則: この通の見積書がすべて送付済みのときだけ", () => {
  assert.equal(R.isResendMail([]), false);
  assert.equal(R.isResendMail([{ mailedAt: null }]), false);
  assert.equal(R.isResendMail([{ mailedAt: new Date() }]), true);
  assert.equal(R.isResendMail([{ mailedAt: new Date() }, { mailedAt: null }]), false, "1つでも未送付があれば再送にしない");
  assert.equal(R.isResendMail([{ mailedAt: new Date() }, { mailedAt: new Date() }]), true);
});

t("splitSendable: 発行中だけ送る・申し込み済み/期限切れ/旧版は理由つきで送らない・groupIndex の順", () => {
  const list = [office(2), office(0), office(1, { quote: { ...office(1).quote, status: "accepted" } }), office(3, { quote: { ...office(3).quote, status: "expired" } }),
    office(4, { quote: { ...office(4).quote, status: "superseded" } }), { caseId: "x", officeName: "見積なし", quote: null }];
  const { send, skipped } = R.splitSendable(list);
  assert.deepEqual(send.map((o) => o.caseId), ["c0", "c2"]);
  assert.deepEqual(skipped.map((s) => s.code), ["accepted", "expired", "not_issued", "not_issued"]);
  assert.ok(skipped.every((s) => s.reason));
});

t("recipientCandidates: 案件のいまのメールを優先・同じアドレス（大文字小文字違い）は1つに・形が正しくないものは出さない・既定は先頭の事業所", () => {
  const list = [
    office(1, { contactEmail: "B@Example.test" }),
    office(0, { contactEmail: " a@example.test " }),
    office(2, { contactEmail: "b@example.test" }),
    office(3, { contactEmail: "", quote: { ...office(3).quote, contactEmail: "old3@example.test" } }),
    office(4, { contactEmail: "bad address" }),
    office(5, { contactEmail: "" }),
  ];
  const c = R.recipientCandidates(list);
  assert.deepEqual(c.map((x) => x.email), ["a@example.test", "B@Example.test", "old3@example.test"]);
  assert.deepEqual(c[1].officeNames, ["事業所1", "事業所2"]);
  assert.deepEqual(c.map((x) => x.isDefault), [true, false, false]);
  assert.deepEqual(R.recipientCandidates([]), []);
  assert.deepEqual(R.recipientCandidates([office(0, { contactEmail: "" })]), []);
});

t("matchRecipient: 候補（案件のいまのメール・見積もりのメール）にあるものだけ。大文字小文字は区別しない", () => {
  const list = [office(0, { quote: { ...office(0).quote, contactEmail: "old0@example.test" } }), office(1)];
  assert.equal(R.matchRecipient(list, "OFFICE1@example.test"), "office1@example.test");
  assert.equal(R.matchRecipient(list, "old0@example.test"), "old0@example.test");
  assert.equal(R.matchRecipient(list, "stranger@example.test"), "");
  assert.equal(R.matchRecipient(list, ""), "");
});

t("checkSendRequest: 正常・10超・重複・まとめの外/旧版・発行中でない・宛先が候補外", () => {
  const members = offices(12);
  const ids = (a, b) => Array.from({ length: b - a }, (_, i) => `q${a + i}`);
  const ok = R.checkSendRequest({ members, quoteIds: ids(0, 3), to: "office1@example.test" });
  assert.equal(ok.ok, true); assert.equal(ok.to, "office1@example.test"); assert.equal(ok.offices.length, 3);
  assert.equal(R.checkSendRequest({ members, quoteIds: ids(0, 10), to: "office0@example.test" }).ok, true);
  assert.equal(R.checkSendRequest({ members, quoteIds: ids(0, 11), to: "office0@example.test" }).code, "too_many");
  assert.equal(R.checkSendRequest({ members, quoteIds: [], to: "office0@example.test" }).code, "no_quotes");
  assert.equal(R.checkSendRequest({ members, quoteIds: ["q1", "q1"], to: "office0@example.test" }).code, "duplicate");
  assert.equal(R.checkSendRequest({ members, quoteIds: ["q1", "qOLD"], to: "office0@example.test" }).code, "not_member");
  const acc = members.map((m) => (m.caseId === "c2" ? { ...m, quote: { ...m.quote, status: "accepted" } } : m));
  assert.equal(R.checkSendRequest({ members: acc, quoteIds: ["q1", "q2"], to: "office0@example.test" }).code, "not_issued");
  assert.equal(R.checkSendRequest({ members, quoteIds: ["q1"], to: "stranger@example.test" }).code, "bad_recipient");
  assert.equal(R.checkSendRequest({ members, quoteIds: ["q1"], to: "" }).code, "bad_recipient");
});

t("期限切れ: status が issued のままでも validUntil が今以前なら送らない（画面もサーバーも）", () => {
  const NOW = Date.parse("2026-12-13T00:00:00Z");
  const exp = (i, until) => office(i, { quote: { ...office(i).quote, validUntil: { toMillis: () => until } } });
  assert.equal(R.sendBlockCode({ status: "issued", validUntil: NOW - 1 }, NOW), "expired");
  assert.equal(R.sendBlockCode({ status: "issued", validUntil: NOW }, NOW), "expired", "ちょうどは切れ");
  assert.equal(R.sendBlockCode({ status: "issued", validUntil: NOW + 1000 }, NOW), "");
  assert.equal(R.sendBlockCode({ status: "issued" }, NOW), "", "validUntil が無ければ期限なし扱い");
  assert.equal(R.sendBlockCode({ status: "issued", validUntil: new Date(NOW - 1) }, NOW), "expired");
  const { send, skipped } = R.splitSendable([exp(0, NOW - 86400000), exp(1, NOW + 86400000)], NOW);
  assert.deepEqual(send.map((o) => o.caseId), ["c1"]);
  assert.deepEqual(skipped.map((s) => [s.office.caseId, s.code]), [["c0", "expired"]]);
  const members = [exp(0, NOW - 1000), exp(1, NOW + 86400000)];
  // 2026-12-17: 1事業所でも期限切れがあれば、渡された見積書に入っていなくても、まとめ全体を断る（以前は期限切れだけ外して送っていた）
  const bad = R.checkSendRequest({ members, quoteIds: ["q0"], to: "office0@example.test", nowMs: NOW });
  assert.equal(bad.ok, false); assert.equal(bad.code, "group_expired"); assert.match(bad.reason, /事業所0/);
  assert.equal(R.checkSendRequest({ members, quoteIds: ["q1"], to: "office1@example.test", nowMs: NOW }).code, "group_expired", "期限切れの事業所を外した依頼でも断る");
  assert.equal(R.checkSendRequest({ members, quoteIds: ["q0", "q1"], to: "office1@example.test", nowMs: NOW }).code, "group_expired");
  assert.equal(R.checkSendRequest({ members: [exp(0, NOW + 1000), exp(1, NOW + 86400000)], quoteIds: ["q0", "q1"], to: "office1@example.test", nowMs: NOW }).ok, true, "期限内ならそのまま送れる");
  assert.deepEqual(RF.checkSendRequest({ members, quoteIds: ["q1"], to: "office1@example.test", nowMs: NOW }).code, "group_expired", "functions 側のコピーも同じ");
  assert.deepEqual(R.expiredOffices(members, NOW).map((e) => e.office.caseId), ["c0"]);
  assert.equal(R.expiredOffices([office(0, { quote: { ...office(0).quote, status: "accepted", validUntil: NOW - 1 } })], NOW).length, 0, "申し込み済みは期限切れに数えない");
  assert.equal(M.buildSendPlan(members, NOW).expired.length, 1);
  assert.equal(M.buildSendPlan([exp(0, NOW - 1000), exp(1, NOW + 1000)], NOW).count, 1);
});

t("10MB超の通は自動で半分に分け直す（1事業所になるまで・合計見積書は全通に数える）", () => {
  const MB = 1_000_000;
  const sizeOf = (o) => o.size;
  const ofs = (...sizes) => sizes.map((size, i) => ({ caseId: `c${i}`, size }));
  // 上限内ならそのまま
  assert.deepEqual(M.fitParts([ofs(1 * MB, 1 * MB)], sizeOf, 1 * MB, 13.4 * MB).map((p) => p.length), [2]);
  // 4事業所×4MB＋合計1MB＝17MB → 2＋2（それぞれ9MB）
  assert.deepEqual(M.fitParts([ofs(4 * MB, 4 * MB, 4 * MB, 4 * MB)], sizeOf, 1 * MB, 13.4 * MB).map((p) => p.length), [2, 2]);
  // 6事業所×3MB＋合計1MB → 6→3＋3（10MB）で収まる
  assert.deepEqual(M.fitParts([ofs(3 * MB, 3 * MB, 3 * MB, 3 * MB, 3 * MB, 3 * MB)], sizeOf, 1 * MB, 13.4 * MB).map((p) => p.length), [3, 3]);
  // 1事業所でも超えるものは、それ以上分けない（サーバーが断る）
  assert.deepEqual(M.fitParts([ofs(20 * MB, 1 * MB)], sizeOf, 1 * MB, 13.4 * MB).map((p) => p.length), [1, 1]);
  // 順序を保つ
  assert.deepEqual(M.fitParts([ofs(5 * MB, 5 * MB, 5 * MB)], sizeOf, 1 * MB, 13.4 * MB).flat().map((o) => o.caseId), ["c0", "c1", "c2"]);
  // 計画に反映: 件名（1/2）（2/2）・添付名・通の数
  const list = offices(4).map((o) => ({ ...o, size: 4 * MB }));
  const plan = M.buildSendPlan(list, undefined, { sizeOf: (o) => o.size, totalLen: 1 * MB });
  assert.equal(plan.parts.length, 2);
  assert.deepEqual(plan.parts.map((p) => [p.part, p.parts, p.offices.length]), [[1, 2, 2], [2, 2, 2]]);
  assert.match(plan.parts[1].subject, /（2\/2）$/);
  assert.equal(M.MAX_PART_BASE64, 13_400_000);
  assert.match(rd("functions/index.js"), /totalLen > 13_400_000/, "サーバーの上限は変えていない");
});

t("functions 側のコピー（.mjs）は正本と同じ答え", () => {
  assert.equal(rd("admin/js/quote-group-send-rules.js"), rd("functions/quote-group-send-rules.mjs"));
  assert.deepEqual(RF.splitParts([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), R.splitParts([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]));
  assert.equal(RF.groupMailSubject({ count: 2, part: 1, parts: 2, resend: true }), R.groupMailSubject({ count: 2, part: 1, parts: 2, resend: true }));
  assert.equal(RF.MAX_OFFICES_PER_MAIL, 10);
});

t("buildSendPlan: 12事業所 → 6＋6の2通・各通に件名（1/2）（2/2）・添付名・合計見積書の添付名は全通で同じ", () => {
  const plan = M.buildSendPlan(offices(12));
  assert.equal(plan.parts.length, 2);
  assert.deepEqual(plan.parts.map((p) => p.offices.length), [6, 6]);
  assert.match(plan.parts[0].subject, /（6事業所分）をお送りします（1\/2）$/);
  assert.match(plan.parts[1].subject, /（2\/2）$/);
  assert.equal(plan.totalName, "EST-2026-0100-total.pdf");
  for (const p of plan.parts) assert.equal(p.attachmentNames[p.attachmentNames.length - 1], plan.totalName);
  assert.deepEqual(plan.parts[0].attachmentNames.slice(0, 2), ["EST-2026-0100.pdf", "EST-2026-0101.pdf"]);
  assert.equal(plan.count, 12);
  assert.equal(plan.grandTotal, 10000 * (12 * 13 / 2));
  assert.equal(plan.candidates[0].email, "office0@example.test");
});

t("buildSendPlan: 一部が送付済みの通は【再送】にしない・全部が送付済みの通だけ【再送】", () => {
  const list = offices(12).map((o, i) => (i < 6 ? { ...o, quote: { ...o.quote, mailedAt: new Date() } } : o));
  const plan = M.buildSendPlan(list);
  assert.equal(plan.parts[0].resend, true); assert.match(plan.parts[0].subject, /^【再送】/);
  assert.equal(plan.parts[1].resend, false); assert.doesNotMatch(plan.parts[1].subject, /【再送】/);
  const mixed = offices(3).map((o, i) => (i === 0 ? { ...o, quote: { ...o.quote, mailedAt: new Date() } } : o));
  assert.equal(M.buildSendPlan(mixed).parts[0].resend, false);
});

t("buildSendPlan: 申し込み済みは送らない側に出る。合計見積書の添付名は申し込み済みを含むまとめ全体の先頭から", () => {
  const list = offices(3); list[0] = { ...list[0], quote: { ...list[0].quote, status: "accepted" } };
  const plan = M.buildSendPlan(list);
  assert.equal(plan.count, 2); assert.equal(plan.skipped.length, 1);
  assert.equal(plan.totalName, "EST-2026-0100-total.pdf");
});

t("officesFromRows: 画面の行から事業所の材料（案件のいまのメール・見積もりのID）", () => {
  const rows = [{ kase: { _id: "cA", contactEmail: "a@example.test" }, quote: { _id: "qA", officeName: "A事業所", groupIndex: 0, estNo: "E1", status: "issued" } }, { kase: { _id: "cB" }, quote: null }];
  const o = M.officesFromRows(rows);
  assert.equal(o.length, 1); assert.equal(o[0].caseId, "cA"); assert.equal(o[0].quote.id, "qA"); assert.equal(o[0].contactEmail, "a@example.test");
});

t("確認の中身: 宛先のラジオ（既定は先頭の事業所）・件名と添付が通ごと・要点・送らない事業所・宛先なし/送る見積書なしは押せない", () => {
  const list = offices(12); list[11] = { ...list[11], quote: { ...list[11].quote, status: "accepted" } };
  const s = M.groupConfirmSummary(M.buildSendPlan(list));
  assert.equal(s.canSend, true);
  assert.match(s.toHtml, /name="qscTo" value="office0@example.test" checked/);
  assert.equal((s.toHtml.match(/type="radio"/g) || []).length, 12);
  assert.match(s.subjectHtml, /1通目: .*（1\/2）/); assert.match(s.subjectHtml, /2通目: .*（2\/2）/);
  assert.match(s.attachHtml, /EST-2026-0100-total\.pdf/);
  assert.match(s.estHtml, /11事業所／合計/);
  assert.match(s.noteHtml, /送らない事業所:.*事業所11（申し込み済みのため送りません）/);
  const html = confirmHtml(s);
  assert.match(html, /まとめて事業所へ送ります（2通）/); assert.match(html, /この内容で送る/); assert.match(html, /詳細を見る/); assert.match(html, /やめる/);
  const noTo = M.groupConfirmSummary(M.buildSendPlan(offices(2).map((o) => ({ ...o, contactEmail: "" }))));
  assert.equal(noTo.canSend, false); assert.match(noTo.reason, /連絡先/);
  const none = M.groupConfirmSummary(M.buildSendPlan(offices(2).map((o) => ({ ...o, quote: { ...o.quote, status: "accepted" } }))));
  assert.equal(none.canSend, false); assert.match(none.reason, /送る見積書がありません/);
  // 1通だけなら通の番号を出さない
  const one = M.groupConfirmSummary(M.buildSendPlan(offices(3)));
  assert.doesNotMatch(one.subjectHtml, /通目/); assert.doesNotMatch(one.subjectHtml, /（1\/1）/);
});

t("確認の中身: エスケープ（宛先・事業所名に HTML があっても出ない）", () => {
  const list = offices(2).map((o, i) => ({ ...o, officeName: `<b>事業所${i}</b>` }));
  const s = M.groupConfirmSummary(M.buildSendPlan(list));
  assert.doesNotMatch(s.toHtml + s.estHtml, /<b>事業所/);
});

t("結線: Callable・練習の代役・画面のボタン・確認の部品（onSend に宛先を渡す）", () => {
  const fn = rd("functions/index.js");
  assert.match(fn, /exports\.staffSendQuoteGroupMail = onCall\(/);
  assert.match(fn, /requireStaff\(request, \{ allow: "editor" \}\)[\s\S]{0,400}?quote-group-send|exports\.staffSendQuoteGroupMail[\s\S]{0,800}requireStaff\(request, \{ allow: "editor" \}\)/);
  assert.match(fn, /checkSendRequest\(\{ members, quoteIds/);
  assert.match(fn, /QuoteGuard\.checkQuotePdf\(p\.pdfBase64\)/);
  assert.match(rd("admin/js/practice-stubs.js"), /async staffSendQuoteGroupMail\(/);
  const page = rd("admin/quote-group-print.html");
  assert.match(page, /id="sendGroupBtn"/); assert.match(page, /まとめて事業所へ送付/); assert.match(page, /canEdit\(myRole\)/);
  assert.match(page, /html2pdf\.bundle\.min\.js/);
  const ui = rd("admin/js/quote-group-send-ui.js");
  assert.match(ui, /PDFを作っています（/); assert.match(ui, /dataset\.busy/);
  assert.match(rd("admin/js/quote-send-confirm.js"), /name="qscTo"/);
});

console.log(`合計: ${n}/${n} 合格`);
