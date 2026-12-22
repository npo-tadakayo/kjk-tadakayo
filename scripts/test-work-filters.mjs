// メニューの業務の区分（admin/js/work-filters.js）と sidebar.js の結線のテスト。node scripts/test-work-filters.mjs
// 2026-12-13 U1「メニューを業務の順に」。Firestore には触れない。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchWork, workInfo, WORK_FILTERS, isAssigneeUndecided } from "../admin/js/work-filters.js";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const k = (status, assignedUserId) => ({ status, ...(assignedUserId ? { assignedUserId } : {}) });
const hits = (key) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].filter((s) => matchWork(k(s, "u1"), key));
const hitsNoOwner = (key) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].filter((s) => matchWork(k(s), key));

t("quote: 状態2・3（担当の有無に関係なし）", () => {
  assert.deepEqual(hits("quote"), [2, 3]);
  assert.deepEqual(hitsNoOwner("quote"), [2, 3]);
});
t("visit: 状態5〜8", () => {
  assert.deepEqual(hits("visit"), [5, 6, 7, 8]);
  assert.deepEqual(hitsNoOwner("visit"), [5, 6, 7, 8]);
});
t("apply: 状態9〜13（13 を含む・失注4は入らない）", () => {
  assert.deepEqual(hits("apply"), [9, 10, 11, 12, 13]);
  assert.equal(matchWork(k(4), "apply"), false);
});
t("intake: 状態1・2、または担当未決（受注確定以降で assignedUserId なし）", () => {
  assert.deepEqual(hits("intake"), [1, 2]); // 担当ありなら 1・2 だけ
  assert.deepEqual(hitsNoOwner("intake"), [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13]); // 失注4は担当未決でも入らない
});
t("失注（4）はどの区分にも入らない", () => {
  for (const key of Object.keys(WORK_FILTERS)) {
    assert.equal(matchWork(k(4), key), false, key);
    assert.equal(matchWork(k(4, "u1"), key), false, key);
  }
});
t("担当未決は ?assigned=none と同じ判定（cases.js の ENGAGED_STATUSES）", () => {
  assert.equal(isAssigneeUndecided(k(3)), true);
  assert.equal(isAssigneeUndecided(k(3, "u1")), false);
  assert.equal(isAssigneeUndecided(k(1)), false);
  assert.equal(isAssigneeUndecided(k(4)), false);
  assert.equal(isAssigneeUndecided(k(13)), true);
  assert.equal(isAssigneeUndecided(k(3, "")), true); // 空文字は未決
});
t("status が文字列でも同じ（Firestore の古い値・URL 由来）", () => {
  assert.equal(matchWork({ status: "2" }, "quote"), true);
  assert.equal(matchWork({ status: "13" }, "apply"), true);
  assert.equal(matchWork({ status: "4" }, "apply"), false);
  assert.equal(matchWork({ status: "3" }, "intake"), true);
  assert.equal(matchWork({ status: "3", assignedUserId: "u1" }, "intake"), false);
});
t("知らない・空の区分は絞り込まない（true）／壊れた案件は落ちない", () => {
  for (const key of ["", undefined, null, "xxx"]) assert.equal(matchWork(k(4), key), true);
  assert.equal(matchWork({}, "quote"), false);
  assert.equal(matchWork(null, "visit"), false);
  assert.equal(matchWork({ status: "abc" }, "apply"), false);
});
t("表示用の名前（絞り込み中の帯の文面）", () => {
  assert.deepEqual(workInfo("intake"), { label: "受付・担当", desc: "状態1・2 と担当未決" });
  assert.equal(workInfo("zzz"), null);
  assert.deepEqual(Object.keys(WORK_FILTERS).sort(), ["apply", "intake", "quote", "visit"]);
});

// ===== sidebar.js・cases.js・cases.html の結線 =====
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
t("sidebar: 見出しの順（8つ）と、?work= の値が work-filters.js の区分と一致", () => {
  const sb = read("admin/js/sidebar.js");
  const groups = sb.slice(sb.indexOf("var GROUPS = ["), sb.indexOf("var WAREHOUSE_GROUPS"));
  const titles = [...groups.matchAll(/\{ title: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(titles, ["今日やること", "受付・担当", "見積・発注", "訪問・伴走支援", "出荷・請求・入金", "申請・完了", "調べる", "管理"]);
  const works = [...groups.matchAll(/\/cases\.html\?work=(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(works, ["intake", "quote", "visit", "apply"]);
  assert.deepEqual([...works].sort(), Object.keys(WORK_FILTERS).sort());
  const known = sb.match(/var KNOWN_WORK = \{([^}]*)\}/)[1];
  assert.deepEqual([...known.matchAll(/(\w+):/g)].map((m) => m[1]).sort(), Object.keys(WORK_FILTERS).sort());
  // 見出しごとの項目（案件一覧（すべて）は「調べる」・経理報告は adminOnly のまま）
  assert.match(groups, /title: "調べる", items: \[\s*\["\/cases\.html", "ti-list-search", "案件一覧（すべて）"\]/);
  assert.match(groups, /\["\/accounting\.html", "ti-report-money", "経理報告", "adminOnly"\]/);
});
t("sidebar: isActive は ?work= を完全一致で見る（実行して確かめる）", () => {
  const sb = read("admin/js/sidebar.js");
  const body = sb.slice(sb.indexOf("var KNOWN_WORK"), sb.indexOf("function link("));
  const run = (path, search, href) => new Function("location", `${body}; return isActive(${JSON.stringify(href)}, ${JSON.stringify(path)});`)({ search });
  const items = ["/cases.html", "/cases.html?work=intake", "/cases.html?work=quote", "/cases.html?work=visit", "/cases.html?work=apply", "/dashboard.html"];
  const active = (path, search) => items.filter((h) => run(path, search, h));
  assert.deepEqual(active("/cases", ""), ["/cases.html"]);
  assert.deepEqual(active("/cases.html", "?work=intake"), ["/cases.html?work=intake"]);
  assert.deepEqual(active("/cases", "?work=apply"), ["/cases.html?work=apply"]);
  assert.deepEqual(active("/cases", "?work=zzz"), ["/cases.html"]); // 知らない値は全件扱い
  assert.deepEqual(active("/cases", "?status=3"), ["/cases.html"]);
  assert.deepEqual(active("/case-detail", "?id=abc"), ["/cases.html"]);
  assert.deepEqual(active("/dashboard", ""), ["/dashboard.html"]);
});
t("cases: ?work= を受けて matchWork で絞り、解除ボタンで URL から外す", () => {
  const js = read("admin/js/cases.js"), html = read("admin/cases.html");
  assert.match(js, /matchAssignedNone\(c\) && matchWork\(c, workKey\)/);
  assert.match(js, /searchParams\.delete\("work"\)/);
  assert.match(js, /history\.replaceState/);
  assert.match(js, /clearWork\(\); \/\/ \?work= を外して描き直す/); // 0件の「絞り込みを全部外す」でも外す
  assert.match(html, /id="workBanner"/);
  assert.match(html, /id="workClear"/);
  // 既存の ?status= / ?assigned=none / ?assignee= はそのまま
  assert.match(js, /urlParams\.get\("assigned"\) === "none"/);
  assert.match(js, /urlParams\.get\("assignee"\) === "me"/);
});

console.log(`合計: ${n}/${n} 合格`);
