// 日付の組み立ての正本（admin/js/jst-date.js）のテスト。node scripts/test-jst-date.mjs
// 端末の時計の地域（TZ）に左右されないこと: TZ=UTC / TZ=America/Los_Angeles / TZ=Asia/Tokyo の3つで同じ結果になる。
// このファイル自身が、3つの TZ で自分を子プロセスとして走らせて確かめる（2026-12-13 第3段 3-3）。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  jstToMs, jstParts, jstYmd, jstJaDate, jstMonthKey, jstDateTimeStr, isValidJstYmd, jstMidnightMs,
  shiftMonth, monthEndYmd, jstMonthEnd, jstAddMonths,
} from "../admin/js/jst-date.js";
import { calcExpectedDeposit } from "../admin/js/case-detail-util.js";
import { deadlineLabel } from "../admin/js/constants.js";
import { dueDateOf } from "../admin/js/supply-rules.js";
import { jstDateOf } from "../admin/js/record-gaps-case.js";
import { jstDateTime } from "../admin/js/consent-signed-files-rules.js";

const TZS = ["UTC", "America/Los_Angeles", "Asia/Tokyo"];
if (!process.env.JST_DATE_CHILD) {
  // 親: 3つの TZ で子を走らせる（子が落ちたら親も落とす）
  const self = fileURLToPath(import.meta.url);
  for (const tz of TZS) {
    const r = spawnSync(process.execPath, [self], { env: { ...process.env, TZ: tz, JST_DATE_CHILD: "1" }, encoding: "utf8" });
    if (r.status !== 0) { console.error(`✗ TZ=${tz}\n${r.stdout}${r.stderr}`); process.exit(1); }
    console.log(`TZ=${tz}: ${r.stdout.trim()}`);
  }
  console.log(`合計: ${TZS.length}/${TZS.length} 合格（jst-date・TZ ${TZS.join("・")}）`);
  process.exit(0);
}

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

t("2026-12-31T15:30:00Z は JST で 2027-01-01 00:30（年またぎ）", () => {
  const p = jstParts(new Date("2026-12-31T15:30:00Z"));
  assert.deepEqual([p.y, p.m, p.d, p.hh, p.mm, p.dow], [2027, 1, 1, 0, 30, 5]); // 2027-01-01 は金曜
  assert.equal(jstYmd("2026-12-31T15:30:00Z"), "2027-01-01");
  assert.equal(jstYmd("2026-12-31T15:30:00Z", ""), "20270101");
  assert.equal(jstJaDate("2026-12-31T15:30:00Z"), "2027年1月1日");
  assert.equal(jstMonthKey("2026-12-31T15:30:00Z"), "2027-01");
  assert.equal(jstDateTimeStr("2026-12-31T15:30:00Z"), "2027-01-01 00:30");
});
t("境界: JST 23:59:59 は当日・0:00:00 は翌日", () => {
  assert.equal(jstYmd("2026-12-13T14:59:59Z"), "2026-12-13"); // 23:59:59 JST
  assert.equal(jstYmd("2026-12-13T15:00:00Z"), "2026-12-14"); // 0:00:00 JST
  assert.equal(jstDateTimeStr("2026-12-13T14:59:59Z"), "2026-12-13 23:59");
});
t("入力の形: Date・ミリ秒・Timestamp 相当（toDate・toMillis・seconds）・{_ts}・YYYY-MM-DD", () => {
  const iso = "2026-03-31T16:00:00Z"; // = 2026-04-01 01:00 JST
  const ms = Date.parse(iso);
  assert.equal(jstYmd(new Date(iso)), "2026-04-01");
  assert.equal(jstYmd(ms), "2026-04-01");
  assert.equal(jstYmd({ toDate: () => new Date(iso) }), "2026-04-01");
  assert.equal(jstYmd({ toMillis: () => ms }), "2026-04-01");
  assert.equal(jstYmd({ seconds: ms / 1000, nanoseconds: 0 }), "2026-04-01");
  assert.equal(jstYmd({ _ts: iso }), "2026-04-01");
  assert.equal(jstYmd("2026-04-01"), "2026-04-01");
  assert.equal(jstParts("2026-04-01").dow, 3); // 水曜
  assert.equal(jstToMs(0), 0);
});
t("読めない入力は null／空文字", () => {
  for (const v of [null, undefined, "", "でたらめ", NaN, {}, new Date("x")]) {
    assert.equal(jstParts(v), null); assert.equal(jstYmd(v), ""); assert.equal(jstJaDate(v), "");
    assert.equal(jstMonthKey(v), ""); assert.equal(jstDateTimeStr(v), ""); assert.equal(jstMonthEnd(v, 2), null);
  }
});
t("年月キーと shiftMonth: 年末年始・年またぎの月の戻り", () => {
  assert.deepEqual(shiftMonth(2027, 1, -1), { y: 2026, m: 12 });
  assert.deepEqual(shiftMonth(2027, 1, -5), { y: 2026, m: 8 });
  assert.deepEqual(shiftMonth(2026, 12, 1), { y: 2027, m: 1 });
  assert.deepEqual(shiftMonth(2026, 12, 2), { y: 2027, m: 2 });
  assert.deepEqual(shiftMonth(2026, 1, -13), { y: 2024, m: 12 });
  assert.equal(jstMonthKey("2026-12-31T14:59:59Z"), "2026-12");
  assert.equal(jstMonthKey("2026-12-31T15:00:00Z"), "2027-01");
});
t("翌々月末（振込予定日）: 11月・12月・1月・うるう年の2月", () => {
  assert.equal(monthEndYmd(2026, 11, 2), "2027-01-31");
  assert.equal(monthEndYmd(2026, 12, 2), "2027-02-28");
  assert.equal(monthEndYmd(2027, 12, 2), "2028-02-29"); // 2028 はうるう年
  assert.equal(monthEndYmd(2027, 1, 2), "2027-03-31");
  assert.equal(monthEndYmd(2026, 10, 2), "2026-12-31");
  assert.equal(monthEndYmd(2028, 2, 2), "2028-04-30");
  assert.equal(monthEndYmd(2026, 11, 1), "2026-12-31"); // 翌月末（dueDateOf と同じ）
  assert.equal(monthEndYmd(2027, 12, 1), "2028-01-31");
  assert.equal(jstYmd(jstMonthEnd("2026-11-15", 2)), "2027-01-31");
  assert.equal(jstYmd(jstMonthEnd("2026-12-31", 2)), "2027-02-28");
  assert.equal(jstYmd(jstMonthEnd("2027-01-31", 2)), "2027-03-31");
  assert.equal(jstYmd(jstMonthEnd("2027-12-01", 2)), "2028-02-29");
  assert.equal(jstMonthEnd("2026-11-15", 2).getTime(), Date.parse("2027-01-31T00:00:00+09:00")); // 0:00 JST
});
t("calcExpectedDeposit（case-detail-util.js）: 申請日 → 翌々月末の 0:00 JST", () => {
  assert.equal(calcExpectedDeposit(""), null);
  assert.equal(calcExpectedDeposit(null), null);
  const exp = (s) => jstJaDate(calcExpectedDeposit(s));
  assert.equal(exp("2026-11-15"), "2027年1月31日");
  assert.equal(exp("2026-12-01"), "2027年2月28日");
  assert.equal(exp("2027-12-31"), "2028年2月29日");
  assert.equal(exp("2027-01-31"), "2027年3月31日");
  assert.equal(jstYmd(calcExpectedDeposit("2026-11-01")), "2027-01-31"); // 保存する expectedDepositDate（toYmdJst）と同じ日
});
t("jstAddMonths（見積書の有効期限）: 同じ日・月末は繰り上がる（setMonth と同じ）", () => {
  assert.equal(jstYmd(jstAddMonths("2026-12-13", 1)), "2027-01-13");
  assert.equal(jstYmd(jstAddMonths("2026-01-31", 1)), "2026-03-03");
  assert.equal(jstYmd(jstAddMonths(new Date("2026-12-31T15:30:00Z"), 1)), "2027-02-01"); // JST は 2027-01-01 → 1か月後
});
t("jstMidnightMs・isValidJstYmd", () => {
  assert.equal(jstMidnightMs("2026-01-01"), Date.parse("2026-01-01T00:00:00+09:00"));
  assert.equal(jstMidnightMs("2026-02-30"), null);
  assert.equal(jstMidnightMs("2026/10/21"), null);
  assert.equal(jstMidnightMs(""), null);
  assert.equal(isValidJstYmd("2028-02-29"), true);
  assert.equal(isValidJstYmd("2027-02-29"), false);
});
t("すでに JST で動いていた呼び出し元の結果が変わらない（deadlineLabel・dueDateOf・jstDateOf・jstDateTime）", () => {
  assert.equal(deadlineLabel(new Date("2027-03-12T23:59:59+09:00")), "2027年3月12日");
  assert.equal(deadlineLabel(new Date("2027-03-11T15:00:00Z")), "2027年3月12日"); // 0:00 JST
  assert.equal(dueDateOf({ invoicedAt: "2026-11-10" }), "2026-12-31");
  assert.equal(dueDateOf({ invoicedAt: "2026-12-10" }), "2027-01-31");
  assert.equal(dueDateOf({ invoicedAt: "2027-01-31" }), "2027-02-28");
  assert.equal(dueDateOf({ invoicedAt: "2027-12-05" }), "2028-01-31");
  assert.equal(jstDateOf("2026-11-10T15:00:00.000Z"), "2026-11-11");
  assert.equal(jstDateTime({ toDate: () => new Date("2026-12-31T15:30:00Z") }), "2027-01-01 00:30");
  assert.equal(jstDateTime(null), "");
});
t("画面のコードにゲッターの直書きが戻っていない（5か所は jst-date.js 経由）", () => {
  const src = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8");
  for (const p of ["admin/js/constants.js", "admin/js/case-detail-util.js", "admin/js/case-detail.js", "admin/js/dashboard.js", "admin/js/supply-rules.js"]) {
    assert.doesNotMatch(src(p), /\.(getFullYear|getMonth|getDate|getHours|getDay)\(/, p);
    assert.match(src(p), /jst-date\.js/, p);
  }
});

console.log(`${n}/${n} 合格（jst-date）`);
