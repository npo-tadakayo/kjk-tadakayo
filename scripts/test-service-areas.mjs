// 伺える地域（2026-12-03 次田さん決定）のテスト。node scripts/test-service-areas.mjs
//   ・admin/js/service-areas.js の純粋関数（並べ替え・地方のまとまり・表示文字列・絞り込み・保存する値）
//   ・learning-core.js の一覧の行と CSV に「伺える地域」が入っていること
//   ・learning.js / learning.html / users.js / users.html / firestore.rules への配線（静的チェック）
// 本人の書き込みの可否（本人OK・他人NG・余計な項目NG・知らない県名NG・48件NG）は scripts/test-rules.mjs（エミュレータ）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as SA from "../admin/js/service-areas.js";
import { PREFECTURES, REGIONS } from "../admin/js/area.js";
import * as L from "../admin/js/learning-core.js";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

// ---------- 純粋関数 ----------
t("PREFECTURES は area.js のものをそのまま使う（47件）", () => {
  assert.equal(SA.PREFECTURES, PREFECTURES);
  assert.equal(PREFECTURES.length, 47);
});

t("地方のまとまり: 8地方・47都道府県を過不足なく・PREFECTURES の順", () => {
  assert.deepEqual(SA.AREA_GROUPS.map((g) => g.region), REGIONS);
  assert.deepEqual(SA.AREA_GROUPS.flatMap((g) => g.prefs), PREFECTURES);
  const by = Object.fromEntries(SA.AREA_GROUPS.map((g) => [g.region, g.prefs]));
  assert.deepEqual(by["北海道"], ["北海道"]);
  assert.equal(by["東北"][0], "青森県"); assert.equal(by["東北"].at(-1), "福島県");
  assert.equal(by["関東"][0], "茨城県"); assert.equal(by["関東"].at(-1), "神奈川県");
  assert.equal(by["中部"][0], "新潟県"); assert.equal(by["中部"].at(-1), "愛知県");
  assert.equal(by["近畿"][0], "三重県"); assert.equal(by["近畿"].at(-1), "和歌山県");
  assert.equal(by["中国"][0], "鳥取県"); assert.equal(by["中国"].at(-1), "山口県");
  assert.equal(by["四国"][0], "徳島県"); assert.equal(by["四国"].at(-1), "高知県");
  assert.equal(by["九州・沖縄"][0], "福岡県"); assert.equal(by["九州・沖縄"].at(-1), "沖縄県");
});

t("normalizeAreas: 北海道→沖縄県の順・重複と知らない名前を捨てる", () => {
  assert.deepEqual(SA.normalizeAreas(["沖縄県", "東京都", "北海道", "東京都"]), ["北海道", "東京都", "沖縄県"]);
  assert.deepEqual(SA.normalizeAreas(["東京", "大阪府", "", null, 13, "Tokyo"]), ["大阪府"]);
  assert.deepEqual(SA.normalizeAreas(undefined), []);
  assert.deepEqual(SA.normalizeAreas("東京都"), []);
  assert.deepEqual(SA.normalizeAreas([...PREFECTURES].reverse()), PREFECTURES);
});

t("isValidAreas: ルールと同じ条件（配列・47件まで・都道府県名だけ）", () => {
  assert.equal(SA.isValidAreas([]), true);
  assert.equal(SA.isValidAreas(PREFECTURES), true);
  assert.equal(SA.isValidAreas([...PREFECTURES, "東京都"]), false); // 48件
  assert.equal(SA.isValidAreas(["東京"]), false);
  assert.equal(SA.isValidAreas("東京都"), false);
  assert.equal(SA.isValidAreas(null), false);
});

t("areasText: 未入力／伺える地域なし／県名を「・」でつなぐ（詰めない）", () => {
  assert.equal(SA.areasText(undefined), "未入力");
  assert.equal(SA.areasText(null), "未入力");
  assert.equal(SA.areasText([]), "伺える地域なし");
  assert.equal(SA.areasText(["福岡県", "東京都"]), "東京都・福岡県");
  const kanto = ["茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都"];
  assert.equal(SA.areasText(kanto), kanto.join("・")); // 「関東6県」のように詰めない
  assert.equal(SA.hasEnteredAreas([]), true);
  assert.equal(SA.hasEnteredAreas(undefined), false);
});

t("matchesAreaFilter: すべて／未入力の人／1県", () => {
  assert.equal(SA.matchesAreaFilter(undefined, ""), true);
  assert.equal(SA.matchesAreaFilter(["東京都"], SA.AREA_FILTER_ALL), true);
  assert.equal(SA.matchesAreaFilter(undefined, SA.AREA_FILTER_NONE), true);
  assert.equal(SA.matchesAreaFilter(null, SA.AREA_FILTER_NONE), true);
  assert.equal(SA.matchesAreaFilter([], SA.AREA_FILTER_NONE), false); // 「伺える地域なし」は入力済み
  assert.equal(SA.matchesAreaFilter(["東京都", "千葉県"], "千葉県"), true);
  assert.equal(SA.matchesAreaFilter(["東京都"], "千葉県"), false);
  assert.equal(SA.matchesAreaFilter(undefined, "千葉県"), false);
  assert.equal(SA.matchesAreaFilter([], "千葉県"), false);
});

t("areaFilterOptions: すべて → 未入力 → 47都道府県", () => {
  const o = SA.areaFilterOptions();
  assert.equal(o.length, 49);
  assert.equal(o[0].value, ""); assert.equal(o[1].value, SA.AREA_FILTER_NONE);
  assert.deepEqual(o.slice(2).map((x) => x.value), PREFECTURES);
});

t("countByRegion: 地方ごとの選んだ数", () => {
  const c = Object.fromEntries(SA.countByRegion(["東京都", "千葉県", "沖縄県", "東京"]).map((x) => [x.region, x]));
  assert.equal(c["関東"].selected, 2); assert.equal(c["関東"].total, 7);
  assert.equal(c["九州・沖縄"].selected, 1); assert.equal(c["北海道"].selected, 0);
});

t("areaCheckboxesHtml: 8つの fieldset・47のチェックボックス・選んだものに checked・エスケープ", () => {
  const h = SA.areaCheckboxesHtml(["東京都", "沖縄県"], { cls: "x-area", idPrefix: "x" });
  assert.equal((h.match(/<fieldset /g) || []).length, 8);
  assert.equal((h.match(/type="checkbox"/g) || []).length, 47);
  assert.equal((h.match(/ checked>/g) || []).length, 2);
  assert.match(h, /value="東京都" data-area-group="2" checked>/);
  assert.match(h, /class="x-area"/);
  assert.equal((h.match(/data-area-region=/g) || []).length, 8);
  // id は重複しない
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.doesNotMatch(SA.areaCheckboxesHtml([], { cls: '"><script>' }), /<script>/);
});

t("readCheckedAreas / toggleRegion: 画面の部品（簡易のDOMで）", () => {
  const mk = (value, group, checked) => ({ value, checked, dataset: { areaGroup: String(group) } });
  const boxes = [mk("沖縄県", 7, true), mk("東京都", 2, true), mk("千葉県", 2, false)];
  const root = {
    querySelectorAll(sel) {
      if (/:checked$/.test(sel)) return boxes.filter((b) => b.checked);
      const g = /data-area-group="(\d+)"/.exec(sel)?.[1];
      return boxes.filter((b) => b.dataset.areaGroup === g);
    },
  };
  assert.deepEqual(SA.readCheckedAreas(root), ["東京都", "沖縄県"]);
  const btn = { dataset: { areaRegion: "2", areaCls: "sa-pref" } };
  SA.toggleRegion(root, btn); // 関東が全部選ばれていない → 全部選ぶ
  assert.deepEqual(boxes.filter((b) => b.dataset.areaGroup === "2").map((b) => b.checked), [true, true]);
  SA.toggleRegion(root, btn); // 全部選ばれている → 全部外す
  assert.deepEqual(boxes.filter((b) => b.dataset.areaGroup === "2").map((b) => b.checked), [false, false]);
});

t("areasPatch: 保存するのは2項目だけ・並べ替え済み・時刻はサーバー時刻", () => {
  const ts = { __ts: 1 };
  const p = SA.areasPatch(["沖縄県", "北海道", "北海道", "東京"], () => ts);
  assert.deepEqual(Object.keys(p).sort(), ["serviceAreas", "serviceAreasUpdatedAt"]);
  assert.deepEqual(p.serviceAreas, ["北海道", "沖縄県"]);
  assert.equal(p.serviceAreasUpdatedAt, ts);
  assert.deepEqual(SA.areasPatch([], () => ts).serviceAreas, []); // 0件＝「伺える地域なし」として保存できる
});

// ---------- 一覧の行・CSV（learning-core.js） ----------
t("memberRows: users.serviceAreas を行に持つ（配列でなければ null＝未入力）", () => {
  const rows = L.memberRows({
    users: [
      { _id: "a@x.jp", name: "A", role: "staff", active: true, serviceAreas: ["東京都", "千葉県"] },
      { _id: "b@x.jp", name: "B", role: "trainee", active: true },
      { _id: "c@x.jp", name: "C", role: "staff", active: true, serviceAreas: [] },
    ],
  }, {});
  const by = Object.fromEntries(rows.map((r) => [r.email, r]));
  assert.deepEqual(by["a@x.jp"].serviceAreas, ["東京都", "千葉県"]);
  assert.equal(by["b@x.jp"].serviceAreas, null);
  assert.deepEqual(by["c@x.jp"].serviceAreas, []);
  // 都道府県の絞り込みとボタンの絞り込みを併用できる
  const chiba = rows.filter((r) => SA.matchesAreaFilter(r.serviceAreas, "千葉県"));
  assert.deepEqual(L.filterMembers(chiba, "all").map((r) => r.email), ["a@x.jp"]);
  assert.deepEqual(L.filterMembers(rows.filter((r) => SA.matchesAreaFilter(r.serviceAreas, SA.AREA_FILTER_NONE)), "none").map((r) => r.email), ["b@x.jp"]);
});

t("memberCsv: 「伺える地域」の列（ロールの右）", () => {
  const heads = L.MEMBER_CSV_COLUMNS.map(([h]) => h);
  assert.equal(heads.indexOf("伺える地域"), heads.indexOf("ロール") + 1);
  const base = { email: "y@x.jp", roleLabel: "スタッフ", training: { label: "完了", at: null, manual: false },
    badge: null, trainer: false, course: { label: "未受講", manual: false }, support: { solo: 0, training: 0, observe: 0 },
    assignedDone: 0, lastAt: null, next: "" };
  const lines = L.memberCsv([
    { ...base, name: "A", serviceAreas: ["千葉県", "東京都"] },
    { ...base, name: "B", serviceAreas: null },
    { ...base, name: "C", serviceAreas: [] },
  ]).slice(1).split("\r\n");
  const col = (line) => line.split(",")[heads.indexOf("伺える地域")];
  assert.equal(col(lines[1]), "千葉県・東京都");
  assert.equal(col(lines[2]), "未入力");
  assert.equal(col(lines[3]), "伺える地域なし");
});

// ---------- 配線（静的チェック） ----------
t("learning.js: 本人のカード・本番DBへの保存・一覧の列・絞り込み・CSV", () => {
  const js = src("../admin/js/learning.js");
  assert.match(js, /import \* as SA from "\/js\/service-areas\.js";/);
  // 本人の保存は本番DB（prod）・本人の users・2項目だけ（areasPatch）・merge
  assert.match(js, /setDoc\(doc\(prod, "users", me\.email\), SA\.areasPatch\(list, serverTimestamp\), \{ merge: true \}\)/);
  assert.doesNotMatch(js, /setDoc\(doc\(db, "users"/); // 練習DBには書かない
  assert.match(js, /getDoc\(doc\(prod, "users", me\.email\)\)/);
  // 練習生でも出す（カードの描画は練習生の return より前）
  const body = js.slice(js.indexOf("onAuthStateChanged(auth"));
  assert.ok(body.indexOf("renderAreaCard()") > 0 && body.indexOf("renderAreaCard()") < body.indexOf('hasRole(myRole, ROLE.TRAINEE)) return'), "練習生の return より前でカードを描く");
  // 未入力の目印
  assert.match(js, /classList\.toggle\("is-missing", !entered\)/);
  assert.match(js, /まだ選ばれていません/);
  // 一覧: 名前の右隣に列・colspan を合わせる・絞り込みは併用・CSV も絞り込みに従う
  assert.match(js, /<th scope="col">名前<\/th><th scope="col">伺える地域<\/th>/);
  const ths = (js.match(/<th scope="col">/g) || []).length;
  assert.match(js, new RegExp(`colspan="${ths}"`), `colspan が列の数（${ths}）と合っていない`);
  assert.match(js, /const areaRows = \(\) => rows\.filter\(\(r\) => \(r\.noUser \? !areaKey : SA\.matchesAreaFilter\(r\.serviceAreas, areaKey\)\)\)/);
  assert.match(js, /L\.filterMembers\(areaRows\(\), f\.key\)/);
  assert.match(js, /L\.filterMembers\(areaRows\(\), filterKey\)/);
  assert.equal((js.match(/L\.filterMembers\(rows,/g) || []).length, 0, "都道府県の絞り込みを通さない filterMembers が残っている");
  assert.match(js, /\$\("memberAreaFilter"\)\.addEventListener\("change"/);
});

t("learning.html: カード・保存ボタン（閲覧のみでも押せる）・絞り込みのセレクト", () => {
  const html = src("../admin/learning.html");
  for (const id of ["areaCard", "areaStatus", "areaChecks", "areaSaveBtn", "areaEditBtn", "areaForm", "memberAreaFilter"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /id="areaSaveBtn" data-viewer-ok/);
  // カードは育成のステップより上
  assert.ok(html.indexOf('id="areaCard"') < html.indexOf('id="steps"'));
});

t("users.js / users.html: 一覧に表示・モーダルで編集・変えたときだけ書く", () => {
  const js = src("../admin/js/users.js");
  const html = src("../admin/users.html");
  assert.match(js, /import \* as SA from "\/js\/service-areas\.js";/);
  assert.match(js, /SA\.areasText\(u\.serviceAreas\)/);
  assert.match(js, /SA\.areaCheckboxesHtml\(/);
  assert.match(js, /SA\.readCheckedAreas\(\$\("uAreas"\),"u-area"\)/);
  assert.match(js, /if\(changed\) Object\.assign\(data, SA\.areasPatch\(areas, serverTimestamp\)\)/);
  assert.match(js, /getProdFirestore\(app\)/); // 練習中でも本番の users
  assert.match(html, /<th>ロール<\/th><th>独り立ち<\/th><th>伺える地域<\/th>/);
  assert.match(html, /id="uAreas"/);
  // 表の見出しの数と行のセルの数が合っている
  const th = (html.match(/<thead><tr>(.*?)<\/tr><\/thead>/)[1].match(/<th>/g) || []).length;
  const rowTpl = js.slice(js.indexOf("$(\"usersBody\").innerHTML"), js.indexOf("</tr>`).join"));
  assert.equal((rowTpl.match(/<td[ >]/g) || []).length, th, "ユーザー一覧の列の数が見出しと合わない");
});

t("firestore.rules: 本人が serviceAreas だけ書ける道（onboarding の道とは別の OR）", () => {
  const r = src("../firestore.rules");
  const m = r.slice(r.indexOf("match /users/{email} {"), r.indexOf("match /products/{sku}"));
  assert.match(m, /allow write: if isAdmin\(\)/);
  assert.match(m, /affectedKeys\(\)\.hasOnly\(\["onboardingDismissedAt"\]\)/); // 既存の道は残す
  assert.match(m, /affectedKeys\(\)\.hasOnly\(\["serviceAreas", "serviceAreasUpdatedAt"\]\)/);
  assert.match(m, /request\.resource\.data\.serviceAreas is list/);
  assert.match(m, /request\.resource\.data\.serviceAreas\.size\(\) <= 47/);
  assert.match(m, /request\.resource\.data\.serviceAreasUpdatedAt == request\.time/);
  // 2つの道は別の OR（同じ括弧に混ぜない）
  assert.match(m, /onboardingDismissedAt == request\.time\s*\)[\s\S]*?\|\| \(/);
  // hasOnly の都道府県名は PREFECTURES と完全に一致（順も同じ）
  const list = /serviceAreas\.hasOnly\(\[([\s\S]*?)\]\)/.exec(m)[1];
  const names = [...list.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(names, PREFECTURES);
  // 本人の道の条件: @tadakayo.jp・本人
  const path = m.slice(m.indexOf('hasOnly(["serviceAreas"') - 200, m.indexOf('hasOnly(["serviceAreas"'));
  assert.match(path, /emailIsTadakayo\(\) && request\.auth\.token\.email == email/);
  // 末尾の「その他すべて」は users に書かせない（従来どおり）
  assert.match(r, /!\(coll in \["users",/);
});

t("レビュー対応（2026-12-03）: ユーザー管理にいない行は「—」で未入力に数えない・権限の拒否は出し分け・ルールは重複不可", () => {
  const core = readFileSync(new URL("../admin/js/learning-core.js", import.meta.url), "utf8");
  const lj = readFileSync(new URL("../admin/js/learning.js", import.meta.url), "utf8");
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(core, /noUser: !u,/);
  assert.match(core, /r\.noUser \? "" : areasText/);
  assert.match(lj, /r\.noUser \? !areaKey : SA\.matchesAreaFilter/);
  assert.match(lj, /if \(r\.noUser\) return/);
  assert.match(lj, /e\.code === "permission-denied"/);
  assert.match(rules, /serviceAreas\.toSet\(\)\.size\(\) == request\.resource\.data\.serviceAreas\.size\(\)/);
});

console.log(`test-service-areas: ${n} 件 OK`);
