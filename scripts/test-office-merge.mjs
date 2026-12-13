// 事業所の編集・統合の判定（admin/js/office-merge.js・純粋関数）のテスト。node scripts/test-office-merge.mjs
// 設計: docs/顧客情報の修正メニュー_設計_20261024.md §7。Firestore には触れない。
// Functions 側のコピー（functions/office-merge.mjs）も同じ結果になることを確かめる。
import assert from "node:assert/strict";
import * as A from "../admin/js/office-merge.js";
import * as Fn from "../functions/office-merge.mjs";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const ta = async (name, fn) => { try { await fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };

for (const [label, M] of [["admin", A], ["functions", Fn]]) {
  t(`${label}: 公開する名前`, () => {
    assert.deepEqual(Object.keys(M).sort(), [
      "ADDRESS_PART_FIELDS", "EDITABLE_FIELDS", "PREFECTURE_NAMES", "TO_RESTORE_FIELDS", "buildAliases", "canRestoreTo", "checkMerge", "composeOfficeAddress", "dupCandidates", "dupGroupCount", "nameMatchesOffice",
      "normAddr", "normName", "normPhone", "pickRestorable", "resolveKeep", "resolveMergedId", "resolveMergedIdAsync",
      "shipmentSyncActivity", "shipmentSyncActivityId", "shipmentSyncPlan", "validatePatch",
    ]);
    assert.deepEqual(M.EDITABLE_FIELDS, ["officeName", "corpName", "address", "phone", "postalCode"]);
    assert.deepEqual(M.ADDRESS_PART_FIELDS, ["prefecture", "city"]);
  });
}
const M = A;

t("normName: 空白・括弧・中黒・全角半角・大文字", () => {
  assert.equal(M.normName("（株）タダカヨ　訪問介護"), M.normName("(株)タダカヨ訪問介護"));
  assert.equal(M.normName("「ケア」【センター】"), "ケアセンター");
  assert.equal(M.normName("ケア・プラン"), "ケアプラン");
  assert.equal(M.normName("ケア･プラン"), "ケアプラン"); // 半角中黒
  assert.equal(M.normName("ＡＢＣ　Care"), "abccare");
  assert.equal(M.normName("ｶﾌﾞｼｷ"), "カブシキ");
  assert.equal(M.normName(null), "");
  assert.equal(M.normName(undefined), "");
  assert.equal(M.normName("  "), "");
});

t("normPhone / normAddr", () => {
  assert.equal(M.normPhone("03-1234-5678"), "0312345678");
  assert.equal(M.normPhone("０３（１２３４）５６７８"), "0312345678");
  assert.equal(M.normPhone(null), "");
  assert.equal(M.normAddr("大阪府 豊中市　１－２"), "大阪府豊中市1-2");
  assert.equal(M.normAddr(undefined), "");
});

t("validatePatch: 正常（前後空白を除く・入れた項目だけ）", () => {
  assert.deepEqual(M.validatePatch({ officeName: "  新しい名前 ", phone: "03-1" }), { ok: true, patch: { officeName: "新しい名前", phone: "03-1" } });
  assert.deepEqual(M.validatePatch({ corpName: "" }), { ok: true, patch: { corpName: "" } }); // 法人名は空にできる
  const all = { officeName: "a", corpName: "b", address: "c", phone: "d", postalCode: "e" };
  assert.deepEqual(M.validatePatch(all), { ok: true, patch: all });
  assert.equal(M.validatePatch({ address: "x".repeat(200) }).ok, true);
  assert.equal(M.validatePatch({ address: "  " + "x".repeat(200) + "  " }).ok, true); // 空白を除いて200字
});

t("validatePatch: 拒否", () => {
  for (const bad of [null, undefined, "x", 1, [], [{ officeName: "a" }]]) {
    const r = M.validatePatch(bad);
    assert.equal(r.ok, false); assert.equal(typeof r.error, "string");
  }
  assert.equal(M.validatePatch({}).ok, false);                       // 変更なし
  assert.match(M.validatePatch({ archived: true }).error, /archived/); // 知らない項目
  assert.equal(M.validatePatch({ officeName: "a", mergedInto: "x" }).ok, false);
  assert.equal(M.validatePatch({ officeName: "" }).ok, false);        // 事業所名は空にできない
  assert.equal(M.validatePatch({ officeName: "　 " }).ok, false);
  assert.equal(M.validatePatch({ phone: 312345678 }).ok, false);      // 文字列以外
  assert.equal(M.validatePatch({ phone: null }).ok, false);
  assert.equal(M.validatePatch({ address: "x".repeat(201) }).ok, false);
});

t("resolveKeep: 指定どおり・省略は to・片方が空なら値のある方", () => {
  const from = { officeName: "旧", corpName: "法人F", address: "", phone: "06-1", postalCode: "" };
  const to = { officeName: "新", corpName: "", address: "東京都", phone: "03-1", postalCode: "" };
  assert.deepEqual(M.resolveKeep(from, to, { officeName: "from", phone: "to" }),
    { officeName: "旧", corpName: "法人F", address: "東京都", phone: "03-1", postalCode: "" });
  assert.deepEqual(M.resolveKeep(from, to, {}),
    { officeName: "新", corpName: "法人F", address: "東京都", phone: "03-1", postalCode: "" }); // corpName は to が空 → from
  assert.deepEqual(M.resolveKeep(from, to, { address: "from" }).address, "東京都");           // from が空 → to
  assert.deepEqual(M.resolveKeep(from, to).officeName, "新");
  assert.deepEqual(M.resolveKeep(from, to, { officeName: "bogus" }).officeName, "新");          // 不正値は to
  assert.deepEqual(M.resolveKeep({ officeName: "  空白 " }, {}, {}).officeName, "空白");         // 前後空白を除く
  assert.deepEqual(M.resolveKeep(null, null, null), { officeName: "", corpName: "", address: "", phone: "", postalCode: "" });
  // 残す値は EDITABLE_FIELDS だけ
  assert.deepEqual(Object.keys(M.resolveKeep({ aliases: ["x"], mergedInto: "y" }, {}, {})), M.EDITABLE_FIELDS);
});

t("buildAliases: 和集合・最終名と空を除く・normName で重複除去（最初の表記）", () => {
  const to = { officeName: "タダカヨ訪問", aliases: ["旧A", "（株）旧B"] };
  const from = { officeName: "タダカヨ 訪問介護", aliases: ["(株)旧B", "旧C", "", null] };
  assert.deepEqual(M.buildAliases(to, from, "タダカヨ訪問"), ["旧A", "（株）旧B", "旧C", "タダカヨ 訪問介護"]);
  // 最終名が from の名前なら、to の旧名が aliases に入る
  assert.deepEqual(M.buildAliases(to, from, "タダカヨ　訪問介護"), ["旧A", "（株）旧B", "旧C", "タダカヨ訪問"]);
  // 最終名は表記違いでも除く
  assert.deepEqual(M.buildAliases({ officeName: "A B" }, { officeName: "AB" }, "ＡＢ"), []);
  assert.deepEqual(M.buildAliases({}, {}, "x"), []);
  assert.deepEqual(M.buildAliases(null, null, ""), []);
  // 編集で旧名を足す形（updateOffice）
  assert.deepEqual(M.buildAliases({ aliases: ["前の前"], officeName: "前" }, {}, "今"), ["前の前", "前"]);
  // 前の名前に戻したら aliases から外れる
  assert.deepEqual(M.buildAliases({ aliases: ["前の前"], officeName: "前" }, {}, "前の前"), ["前"]);
});

t("checkMerge: 拒否の条件", () => {
  const o = { officeName: "x" };
  assert.deepEqual(M.checkMerge(o, o, "a", "a").code, "invalid-argument");
  assert.equal(M.checkMerge(o, o, "", "b").code, "invalid-argument");
  assert.equal(M.checkMerge(o, o, "a", null).code, "invalid-argument");
  assert.equal(M.checkMerge(o, o, 1, "b").code, "invalid-argument");
  assert.equal(M.checkMerge(null, o, "a", "b").code, "not-found");
  assert.equal(M.checkMerge(o, undefined, "a", "b").code, "not-found");
  assert.equal(M.checkMerge(o, { mergedInto: "c" }, "a", "b").code, "failed-precondition");
  assert.equal(M.checkMerge({ mergedInto: "c", mergeStatus: "done" }, o, "a", "b").code, "failed-precondition");
  assert.equal(M.checkMerge({ mergedInto: "c", mergeStatus: "running" }, o, "a", "b").code, "failed-precondition");
  const done = M.checkMerge({ mergedInto: "b", mergeStatus: "done" }, o, "a", "b");
  assert.equal(done.ok, false); assert.equal(done.code, "failed-precondition"); assert.match(done.error, /統合済み/);
  // to が統合済みなら、再開でも断る（統合先が別に消えた）
  assert.equal(M.checkMerge({ mergedInto: "b", mergeStatus: "running" }, { mergedInto: "z" }, "a", "b").code, "failed-precondition");
  // 画面に出す文言は日本語
  for (const r of [M.checkMerge(o, o, "a", "a"), M.checkMerge(null, o, "a", "b")]) assert.match(r.error, /[ぁ-んァ-ン一-龥]/);
});

t("checkMerge: 正常・再開", () => {
  assert.deepEqual(M.checkMerge({ officeName: "x" }, { officeName: "y" }, "a", "b"), { ok: true, resume: false });
  assert.deepEqual(M.checkMerge({ mergedInto: "b", mergeStatus: "running" }, {}, "a", "b"), { ok: true, resume: true });
  assert.deepEqual(M.checkMerge({ archived: true }, {}, "a", "b"), { ok: true, resume: false }); // 非表示の事業所も統合できる
});

t("resolveMergedId: 鎖・循環・行き先なし・5段まで", () => {
  const db = {
    a: { mergedInto: "b" }, b: { mergedInto: "c" }, c: {},
    x: { mergedInto: "y" }, y: { mergedInto: "x" },       // 循環
    m: { mergedInto: "gone" },                             // 行き先が無い
    s: { mergedInto: "s" },                                // 自分自身
    h0: { mergedInto: "h1" }, h1: { mergedInto: "h2" }, h2: { mergedInto: "h3" }, h3: { mergedInto: "h4" },
    h4: { mergedInto: "h5" }, h5: { mergedInto: "h6" }, h6: {},
  };
  const get = (id) => db[id];
  assert.equal(M.resolveMergedId("a", get), "c");
  assert.equal(M.resolveMergedId("b", get), "c");
  assert.equal(M.resolveMergedId("c", get), "c");
  assert.equal(M.resolveMergedId("x", get), "y");      // y→x で循環に気づいて止まる
  assert.equal(M.resolveMergedId("y", get), "x");
  assert.equal(M.resolveMergedId("m", get), "m");
  assert.equal(M.resolveMergedId("s", get), "s");
  assert.equal(M.resolveMergedId("nothing", get), "nothing");
  assert.equal(M.resolveMergedId("h0", get), "h5");    // 5段で止まる
  assert.equal(M.resolveMergedId("h1", get), "h6");
  assert.equal(M.resolveMergedId("", get), "");
  assert.equal(M.resolveMergedId(null, get), null);
});

await ta("resolveMergedIdAsync: 同期版と同じ結果・読む回数", async () => {
  const db = { a: { mergedInto: "b" }, b: { mergedInto: "c" }, c: {}, x: { mergedInto: "y" }, y: { mergedInto: "x" }, m: { mergedInto: "gone" } };
  let reads = 0;
  const get = async (id) => { reads++; return db[id]; };
  assert.equal(await M.resolveMergedIdAsync("a", get), "c");
  assert.equal(reads, 3);
  assert.equal(await M.resolveMergedIdAsync("x", get), "y");
  assert.equal(await M.resolveMergedIdAsync("m", get), "m");
  assert.equal(await M.resolveMergedIdAsync("c", get), "c");
  assert.equal(await M.resolveMergedIdAsync("", get), "");
  assert.equal(await Fn.resolveMergedIdAsync("a", get), "c");
});

t("nameMatchesOffice: 完全一致は必ず true（従来の findActiveCase と互換）", () => {
  assert.equal(M.nameMatchesOffice("A事業所", "A事業所", null), true);
  assert.equal(M.nameMatchesOffice("", "", null), true);
  assert.equal(M.nameMatchesOffice(undefined, "", undefined), true);
  assert.equal(M.nameMatchesOffice("", undefined, {}), true);
  // 記号だけで正規化すると空になる名前も、完全一致なら true
  assert.equal(M.nameMatchesOffice("（）", "（）", null), true);
});

t("nameMatchesOffice: 正規化・事業所の現在名・aliases", () => {
  const office = { officeName: "タダカヨ訪問介護", aliases: ["旧タダカヨ", "（株）昔の名前"] };
  assert.equal(M.nameMatchesOffice("タダカヨ 訪問介護", "別の写し", office), true); // 現在名と正規化一致
  assert.equal(M.nameMatchesOffice("旧タダカヨ", "タダカヨ訪問介護", office), true);
  assert.equal(M.nameMatchesOffice("(株)昔の名前", "x", office), true);
  assert.equal(M.nameMatchesOffice("Ａ事業所", "a事業所", null), true);              // 写しと正規化一致
  assert.equal(M.nameMatchesOffice("別の事業所", "タダカヨ訪問介護", office), false);
  assert.equal(M.nameMatchesOffice("", "タダカヨ訪問介護", office), false);           // 空は一致させない
  assert.equal(M.nameMatchesOffice("（）", "x", { officeName: "【】" }), false);       // 正規化で空どうしは一致させない
  assert.equal(M.nameMatchesOffice("旧タダカヨ", "x", { aliases: "旧タダカヨ" }), false); // aliases が配列でなければ見ない
  assert.equal(M.nameMatchesOffice("x", "y", undefined), false);
});

t("pickRestorable: いまも残す側を指すものだけ", () => {
  const ids = ["c1", "c2", "c3", "c4"];
  const cur = { c1: "to", c2: "other", c3: "to" }; // c4 は削除済み
  assert.deepEqual(M.pickRestorable(ids, cur, "to"), ["c1", "c3"]);
  assert.deepEqual(M.pickRestorable(ids, new Map(Object.entries(cur)), "to"), ["c1", "c3"]);
  assert.deepEqual(M.pickRestorable(ids, (id) => cur[id], "to"), ["c1", "c3"]);
  assert.deepEqual(M.pickRestorable(ids, cur, ""), []);
  assert.deepEqual(M.pickRestorable(null, cur, "to"), []);
  assert.deepEqual(M.pickRestorable(["toString"], {}, "to"), []); // 継承したプロパティを拾わない
});

t("canRestoreTo: 統合のあと to が編集されていないときだけ戻す", () => {
  assert.deepEqual(M.TO_RESTORE_FIELDS, ["officeName", "corpName", "address", "phone", "postalCode", "prefecture", "city", "addressDetail"]);
  const wrote = { officeName: "残す名", corpName: "法人", address: "大阪府豊中市1", phone: "06", postalCode: "", prefecture: "大阪府", city: "豊中市", addressDetail: "1" };
  assert.equal(M.canRestoreTo({ ...wrote, aliases: ["x"], updatedAt: 1 }, wrote), true); // 対象外の項目は見ない
  assert.equal(M.canRestoreTo({ ...wrote, phone: "07" }, wrote), false);
  assert.equal(M.canRestoreTo({ ...wrote, city: "吹田市" }, wrote), false);
  assert.equal(M.canRestoreTo({ ...wrote, postalCode: undefined }, wrote), true);        // 空と未設定は同じ
  assert.equal(M.canRestoreTo({ ...wrote, officeName: " 残す名 " }, wrote), true);       // 前後空白は同じ
  assert.equal(M.canRestoreTo(wrote, null), false);                                      // 記録が無い（古い統合）
  assert.equal(M.canRestoreTo(null, wrote), false);
});

t("dupCandidates: 名前・電話・住所・自分と統合済みを除く・理由の多い順", () => {
  const me = { id: "1", officeName: "タダカヨ訪問", phone: "03-1234-5678", address: "東京都千代田区1-1" };
  const offices = [
    me,
    { id: "2", officeName: "タダカヨ 訪問", phone: "", address: "" },                         // 名前だけ
    { id: "3", officeName: "別", phone: "0312345678", address: "東京都 千代田区1-1" },         // 電話＋住所
    { id: "4", officeName: "（タダカヨ訪問）", phone: "03-1234-5678", address: "東京都千代田区1-1" }, // 全部
    { id: "5", officeName: "タダカヨ訪問", mergedInto: "1" },                                 // 統合済み
    { id: "6", officeName: "無関係", phone: "1234", address: "大阪府" },
  ];
  assert.deepEqual(M.dupCandidates(me, offices), [
    { id: "4", reasons: ["name", "phone", "address"] },
    { id: "3", reasons: ["phone", "address"] },
    { id: "2", reasons: ["name"] },
  ]);
  // 電話は9桁以上のときだけ・空の名前・空の住所では一致させない
  const short = { id: "a", officeName: "", phone: "1234", address: "" };
  assert.deepEqual(M.dupCandidates(short, [short, { id: "b", officeName: "", phone: "1234", address: "" }]), []);
  assert.deepEqual(M.dupCandidates(null, offices), []);
  assert.deepEqual(M.dupCandidates(me, null), []);
});

t("dupGroupCount: つながる組の数（鎖・統合済み除外・1件は数えない）", () => {
  assert.equal(M.dupGroupCount([]), 0);
  assert.equal(M.dupGroupCount(null), 0);
  // a-b は名前、b-c は電話、c-d は住所 → 鎖で1組。e-f は名前で1組。g は単独
  const offices = [
    { id: "a", officeName: "X事業所", phone: "", address: "" },
    { id: "b", officeName: "X 事業所", phone: "0311112222", address: "" },
    { id: "c", officeName: "Y", phone: "03-1111-2222", address: "大阪府1" },
    { id: "d", officeName: "Z", phone: "", address: "大阪府 1" },
    { id: "e", officeName: "E", phone: "", address: "" },
    { id: "f", officeName: "Ｅ", phone: "", address: "" },
    { id: "g", officeName: "G", phone: "0999999999", address: "" },
  ];
  assert.equal(M.dupGroupCount(offices), 2);
  // 鎖の真ん中が統合済みなら切れる（a と c・d は別。a は単独になる）
  const cut = offices.map((o) => (o.id === "b" ? { ...o, mergedInto: "a" } : o));
  assert.equal(M.dupGroupCount(cut), 2); // c-d と e-f
  // 統合済みとだけ重なるものは組にならない
  assert.equal(M.dupGroupCount([{ id: "1", officeName: "P" }, { id: "2", officeName: "P", mergedInto: "1" }]), 0);
  // 短い電話・空の値ではつながらない
  assert.equal(M.dupGroupCount([{ id: "1", phone: "123" }, { id: "2", phone: "123" }, { id: "3" }, { id: "4" }]), 0);
});


// ===== 事業所を直したとき、まだ出していない出荷の届け先をどうするか（2-2d・N6・決定26・27） =====
{
  const before = { officeName: "旧名事業所", corpName: "旧法人", address: "東京都千代田区1-1-1", postalCode: "100-0001", phone: "03-1111-2222" };
  const copy = { officeName: "旧名事業所", company: "旧法人", address: "東京都千代田区1-1-1", postal: "100-0001", phone: "03-1111-2222" };
  const after = { ...before, address: "東京都千代田区2-2-2", phone: "03-3333-4444" };
  t("shipmentSyncPlan: 下書きで写しの項目は直す（変わった項目だけ）", () => {
    const r = M.shipmentSyncPlan(before, after, { status: "draft", ...copy });
    assert.equal(r.action, "update");
    assert.deepEqual(r.patch, { address: "東京都千代田区2-2-2", phone: "03-3333-4444" });
    assert.deepEqual(r.changes, [
      { label: "住所", from: "東京都千代田区1-1-1", to: "東京都千代田区2-2-2" },
      { label: "電話", from: "03-1111-2222", to: "03-3333-4444" },
    ]);
  });
  t("shipmentSyncPlan: 依頼済みは書かずに知らせる（決定26）", () => {
    const r = M.shipmentSyncPlan(before, after, { status: "requested", ...copy });
    assert.equal(r.action, "notify");
    assert.deepEqual(Object.keys(r.patch), ["address", "phone"]);
  });
  t("shipmentSyncPlan: 発送済み以降・取り消し・状態なし（発送済み扱い）は触らない", () => {
    for (const status of ["shipped", "invoiced", "paid", "canceled", undefined, ""]) {
      const r = M.shipmentSyncPlan(before, after, { status, ...copy });
      assert.equal(r.action, "none", String(status));
      assert.deepEqual(r.patch, {}, String(status));
    }
  });
  t("shipmentSyncPlan: 出荷の値が事業所と違う（別の届け先）項目は触らない", () => {
    const r = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, address: "神奈川県横浜市9-9-9" });
    assert.equal(r.action, "update");
    assert.deepEqual(r.patch, { phone: "03-3333-4444" });
    const r2 = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, address: "神奈川県横浜市9-9-9", phone: "045-000-0000" });
    assert.equal(r2.action, "none");
  });
  t("shipmentSyncPlan: 全角半角・空白・ハイフンの違いは写しとみなす", () => {
    const r = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, address: "東京都千代田区１－１－１ ", phone: "0311112222" });
    // 住所は NFKC で「１－１－１」→「1-1-1」になり、空白を除けば同じ。電話は数字だけで比べる
    assert.deepEqual(r.patch, { address: "東京都千代田区2-2-2", phone: "03-3333-4444" });
    const p = M.shipmentSyncPlan(before, { ...before, postalCode: "100-0002" }, { status: "draft", ...copy, postal: "1000001" });
    assert.deepEqual(p.patch, { postal: "100-0002" });
  });
  t("shipmentSyncPlan: 宛名（事業所名・法人名）も写しなら直す（決定27）", () => {
    const a2 = { ...before, officeName: "新名事業所", corpName: "新法人" };
    const r = M.shipmentSyncPlan(before, a2, { status: "draft", ...copy, officeName: "旧名　事業所", company: "（旧法人）" });
    assert.deepEqual(r.patch, { officeName: "新名事業所", company: "新法人" });
    assert.deepEqual(r.changes.map((c) => c.label), ["事業所名", "法人名"]);
  });
  t("shipmentSyncPlan: 出荷の空の項目は埋めない・事業所で空にした項目は消さない", () => {
    const r = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, address: "", phone: "" });
    assert.equal(r.action, "none");
    const cleared = M.shipmentSyncPlan(before, { ...before, phone: "" }, { status: "draft", ...copy });
    assert.equal(cleared.action, "none");
    // 直す前の事業所の値が空なら、出荷に値があっても写しではない
    const r3 = M.shipmentSyncPlan({ ...before, phone: "" }, after, { status: "draft", ...copy });
    assert.deepEqual(r3.patch, { address: "東京都千代田区2-2-2" });
  });
  t("shipmentSyncPlan: 書き方だけの直し・すでに新しい値の出荷は何もしない", () => {
    const cosmetic = M.shipmentSyncPlan(before, { ...before, address: "東京都千代田区１－１－１" }, { status: "draft", ...copy });
    assert.equal(cosmetic.action, "none");
    const done = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, address: "東京都千代田区2-2-2", phone: "03-3333-4444" });
    assert.equal(done.action, "none");
  });
  t("shipmentSyncActivity: 下書きは直した記録・依頼済みは直し方の案内・none は null", () => {
    const u = M.shipmentSyncActivity("SH-1", M.shipmentSyncPlan(before, after, { status: "draft", ...copy }), "職員A");
    assert.equal(u.subject, "出荷 SH-1 の届け先を直しました（事業所の変更に合わせて）");
    assert.match(u.body, /事業所の住所・電話を直したので/);
    assert.match(u.body, /・住所: 東京都千代田区1-1-1 → 東京都千代田区2-2-2\n・電話: 03-1111-2222 → 03-3333-4444$/);
    assert.match(u.body, /実行者: 職員A/);
    const q = M.shipmentSyncActivity("SH-2", M.shipmentSyncPlan(before, after, { status: "requested", ...copy }), "職員A");
    assert.equal(q.subject, "⚠ 出荷 SH-2 の届け先は直す前のままです（出荷を依頼済み）");
    assert.match(q.body, /自動では直していません/);
    assert.match(q.body, /「送付先・数量を直す」で直してから、出荷指示を再送してください/);
    assert.equal(M.shipmentSyncActivity("SH-3", M.shipmentSyncPlan(before, after, { status: "shipped", ...copy }), "職員A"), null);
    assert.equal(M.shipmentSyncActivity("SH-3", null, "職員A"), null);
    assert.match(M.shipmentSyncActivity("", M.shipmentSyncPlan(before, after, { status: "draft", ...copy }), "").subject, /（番号なし）/);
  });
  t("shipmentSyncPlan: 郵便番号と住所は1組（片方が別の届け先なら両方触らない）", () => {
    const moved = { ...before, postalCode: "525-0002", address: "滋賀県草津市B町3-3" };
    // 郵便番号だけ事業所と同じで、住所は別の届け先 → 郵便番号も直さない
    const r = M.shipmentSyncPlan(before, moved, { status: "draft", ...copy, address: "東京都千代田区1-1-1 別棟" });
    assert.equal(r.action, "none");
    // 住所だけ事業所と同じで、郵便番号は別 → 住所も直さない（電話など組の外は直る）
    const r2 = M.shipmentSyncPlan(before, { ...moved, phone: "077-000-0000" }, { status: "draft", ...copy, postal: "999-9999" });
    assert.deepEqual(r2.patch, { phone: "077-000-0000" });
    // 郵便番号が空の出荷は、住所が写しなら住所だけ直す（空は埋めない）
    const r3 = M.shipmentSyncPlan(before, moved, { status: "draft", ...copy, postal: "" });
    assert.deepEqual(r3.patch, { address: "滋賀県草津市B町3-3" });
  });
  t("shipmentSyncPlan: 住所のハイフンの仲間（− ‐ ― ー）は同じとみなす", () => {
    for (const h of ["\u2212", "\u2010", "\u2015", "\u30fc", "\uff0d"]) {
      const r = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, address: `東京都千代田区1${h}1${h}1` });
      assert.equal(r.patch.address, "東京都千代田区2-2-2", `ハイフン U+${h.codePointAt(0).toString(16)}`);
    }
  });
  t("shipmentSyncPlan: 請求書・領収証を送った下書きは書かずに知らせる（why=issued）", () => {
    for (const k of ["invoiceMailedAt", "receiptMailedAt", "receiptIssuedAt"]) {
      const r = M.shipmentSyncPlan(before, after, { status: "draft", ...copy, [k]: "2026-12-12" });
      assert.equal(r.action, "notify", k); assert.equal(r.why, "issued", k);
    }
    assert.equal(M.shipmentSyncPlan(before, after, { status: "requested", ...copy, invoiceMailedAt: "x" }).why, "requested");
    assert.equal(M.shipmentSyncPlan(before, after, { status: "draft", ...copy }).why, "");
    const a = M.shipmentSyncActivity("SH-9", M.shipmentSyncPlan(before, after, { status: "draft", ...copy, invoiceMailedAt: "x" }), "職員A");
    assert.equal(a.subject, "⚠ 出荷 SH-9 の届け先は直す前のままです（請求書・領収証を送付済み）");
    assert.match(a.body, /書類を送り直すかどうかも確かめてください/);
  });
  t("shipmentSyncActivityId: 同じ編集の呼び直しは同じ ID・別の編集や別の出荷は違う ID", () => {
    const plan = M.shipmentSyncPlan(before, after, { status: "requested", ...copy });
    const id = M.shipmentSyncActivityId("ship1", plan, "1700000000000");
    assert.equal(id, M.shipmentSyncActivityId("ship1", plan, "1700000000000"));
    assert.match(id, /^shipsync_ship1_[0-9a-z]+$/);
    assert.notEqual(id, M.shipmentSyncActivityId("ship1", plan, "1700000000001"));
    assert.notEqual(id, M.shipmentSyncActivityId("ship2", plan, "1700000000000"));
    assert.notEqual(id, M.shipmentSyncActivityId("ship1", M.shipmentSyncPlan(before, { ...after, phone: "03-9" }, { status: "requested", ...copy }), "1700000000000"));
    assert.match(M.shipmentSyncActivityId("a/b c", plan, ""), /^shipsync_a_b_c_/); // 文書 ID に使えない文字は _ に
  });
  t("shipmentSyncPlan: 引数が欠けても落ちない", () => {
    for (const args of [[], [null, null, null], [before, null, { status: "draft" }], [null, after, { status: "draft", ...copy }]]) {
      const r = M.shipmentSyncPlan(...args);
      assert.equal(r.action, "none");
      assert.deepEqual(r.changes, []);
    }
  });
}


// ===== 都道府県が未入力の事業所を直す（2026-12-14 U11）=====
import { PREFECTURES as AREA_PREFS } from "../admin/js/area.js";
t("都道府県の一覧は area.js の PREFECTURES と同じ（47）", () => {
  assert.deepEqual(A.PREFECTURE_NAMES, AREA_PREFS); assert.equal(A.PREFECTURE_NAMES.length, 47);
});
t("validatePatch: 都道府県は空か47のどれか・市区町村は200字まで・文字だけ", () => {
  assert.deepEqual(A.validatePatch({ prefecture: "静岡県", city: " 袋井市 " }), { ok: true, patch: { prefecture: "静岡県", city: "袋井市" } });
  assert.deepEqual(A.validatePatch({ prefecture: "" }), { ok: true, patch: { prefecture: "" } });
  for (const bad of ["静岡", "Shizuoka", "東京", "北海道県", "静岡県 "+"x"]) {
    const r = A.validatePatch({ prefecture: bad }); assert.equal(r.ok, false, bad); assert.equal(r.error, "都道府県は一覧から選んでください");
  }
  assert.equal(A.validatePatch({ city: "あ".repeat(201) }).ok, false);
  assert.equal(A.validatePatch({ city: "あ".repeat(200) }).ok, true);
  assert.equal(A.validatePatch({ prefecture: 12 }).ok, false);
  assert.equal(A.validatePatch({ addressDetail: "x" }).ok, false); // 番地は直接は直せない（住所から決まる）
  assert.equal(Fn.validatePatch({ prefecture: "静岡" }).ok, false);
});
t("EDITABLE_FIELDS は変わらない: 統合（resolveKeep）に都道府県・市区町村は入らない", () => {
  const r = A.resolveKeep({ prefecture: "静岡県", city: "袋井市", address: "a" }, { prefecture: "大阪府", city: "x", address: "b" }, {});
  assert.deepEqual(Object.keys(r), ["officeName", "corpName", "address", "phone", "postalCode"]);
  assert.equal("prefecture" in r, false);
});
t("composeOfficeAddress: 県の無い住所＋選んだ県 → 「県＋住所」に直り、県・市区町村・番地がそろう", () => {
  for (const M of [A, Fn]) {
    const r = M.composeOfficeAddress({ address: "袋井市下山梨2-10-29", prefecture: "" }, { prefecture: "静岡県" });
    assert.deepEqual(r, { ok: true, fields: { address: "静岡県袋井市下山梨2-10-29", prefecture: "静岡県", city: "袋井市", addressDetail: "下山梨2-10-29" } });
  }
});
t("composeOfficeAddress: 住所の県と選んだ県が違う → エラー（保存を止める）", () => {
  const r = A.composeOfficeAddress({ address: "", prefecture: "" }, { address: "大阪府豊中市1-2", prefecture: "静岡県" });
  assert.deepEqual(r, { ok: false, error: "住所の都道府県（大阪府）と選んだ都道府県（静岡県）が違います" });
  // 住所は変えず県だけ選んだ場合も、今の住所の県と比べる
  assert.equal(A.composeOfficeAddress({ address: "大阪府豊中市1-2" }, { prefecture: "静岡県" }).ok, false);
});
t("composeOfficeAddress: 住所に県が無く県も選ばない → 今の県を消さない（県の無い住所は今の県で直す）", () => {
  const r = A.composeOfficeAddress({ address: "", prefecture: "静岡県", city: "袋井市" }, { address: "袋井市下山梨2-10-29" });
  assert.equal(r.ok, true); assert.equal(r.fields.prefecture, "静岡県"); assert.equal(r.fields.address, "静岡県袋井市下山梨2-10-29");
  // 県が空の prefecture を patch に入れても今の県は消えない
  const r2 = A.composeOfficeAddress({ address: "袋井市1", prefecture: "静岡県" }, { prefecture: "", address: "袋井市2" });
  assert.equal(r2.fields.prefecture, "静岡県");
  assert.deepEqual(A.composeOfficeAddress({ address: "x", prefecture: "静岡県" }, { prefecture: "" }), { ok: true, fields: {} });
  // 今も県が決まらないときは、今まで通り（県は空・番地に住所ぜんぶ・住所は変えない）
  assert.deepEqual(A.composeOfficeAddress({ address: "", prefecture: "" }, { address: "どこか不明な住所1-2" }),
    { ok: true, fields: { address: "どこか不明な住所1-2", prefecture: "", city: "", addressDetail: "どこか不明な住所1-2" } });
});
t("composeOfficeAddress: 住所が空で県だけ → prefecture のみ（address・番地は空のまま）", () => {
  assert.deepEqual(A.composeOfficeAddress({ address: "", prefecture: "" }, { prefecture: "静岡県" }),
    { ok: true, fields: { address: "", prefecture: "静岡県", city: "", addressDetail: "" } });
  assert.deepEqual(A.composeOfficeAddress({ address: "" }, { prefecture: "静岡県", city: "袋井市" }).fields,
    { address: "", prefecture: "静岡県", city: "袋井市", addressDetail: "" });
});
t("composeOfficeAddress: 住所は変えず県だけ選ぶ（今の住所に県が無い）→ 住所が「県＋住所」に直る", () => {
  const r = A.composeOfficeAddress({ address: "袋井市下山梨2-10-29", prefecture: "" }, { prefecture: "静岡県" });
  assert.equal(r.fields.address, "静岡県袋井市下山梨2-10-29");
});
t("composeOfficeAddress: 県のある住所は、見た目を変えずに県・市区町村・番地へ分ける（今の splitOfficeAddress と同じ）", () => {
  assert.deepEqual(A.composeOfficeAddress({}, { address: "大阪府豊中市新千里東町1-2-3" }).fields,
    { address: "大阪府豊中市新千里東町1-2-3", prefecture: "大阪府", city: "豊中市", addressDetail: "新千里東町1-2-3" });
  // 政令市は区まで・郡部は郡を除く
  assert.equal(A.composeOfficeAddress({}, { address: "大阪府大阪市北区1-1" }).fields.city, "大阪市北区");
  assert.equal(A.composeOfficeAddress({}, { address: "沖縄県島尻郡八重瀬町1-1" }).fields.city, "");
});
t("composeOfficeAddress: 郵便番号が先頭の住所は、郵便番号を残し、分割には使わない", () => {
  const r = A.composeOfficeAddress({}, { address: "〒437-0123 袋井市下山梨2-10-29", prefecture: "静岡県" });
  assert.deepEqual(r.fields, { address: "〒437-0123 静岡県袋井市下山梨2-10-29", prefecture: "静岡県", city: "袋井市", addressDetail: "下山梨2-10-29" });
  const r2 = A.composeOfficeAddress({}, { address: "〒437-0123 静岡県袋井市下山梨2-10-29" });
  assert.deepEqual(r2.fields, { address: "〒437-0123 静岡県袋井市下山梨2-10-29", prefecture: "静岡県", city: "袋井市", addressDetail: "下山梨2-10-29" });
});
t("composeOfficeAddress: 市区町村だけ選んだとき（住所に市が無い）は住所の前に足す・違う市はエラー", () => {
  const r = A.composeOfficeAddress({ address: "下山梨2-10-29", prefecture: "静岡県" }, { city: "袋井市" });
  assert.deepEqual(r.fields, { address: "静岡県袋井市下山梨2-10-29", prefecture: "静岡県", city: "袋井市", addressDetail: "下山梨2-10-29" });
  const e = A.composeOfficeAddress({ address: "静岡県袋井市下山梨2-10-29", prefecture: "静岡県", city: "袋井市" }, { city: "磐田市" });
  assert.equal(e.ok, false);
});
t("composeOfficeAddress: 何も変わらなければ fields は空", () => {
  assert.deepEqual(A.composeOfficeAddress({ address: "静岡県袋井市1" }, { phone: "1" }), { ok: true, fields: {} });
  assert.deepEqual(A.composeOfficeAddress({ address: "静岡県袋井市1" }, { address: "静岡県袋井市1" }), { ok: true, fields: {} });
});
t("composeOfficeAddress（レビュー指摘）: 県が決まらないとき今の市区町村を消さない", () => {
  const r = A.composeOfficeAddress({ address: "", prefecture: "", city: "新宿区" }, { address: "新宿区西新宿1-1" });
  assert.equal(r.fields.city, "新宿区");
});
t("composeOfficeAddress（レビュー指摘）: 住所の途中に県名がある → 県を二重にせず止める", () => {
  const r = A.composeOfficeAddress({ address: "株式会社A 静岡県浜松市中区1-1", prefecture: "" }, { prefecture: "静岡県" });
  assert.equal(r.ok, false);
});
t("composeOfficeAddress（レビュー指摘）: 郡部で町村名を入れても住所に二重に入らない", () => {
  const r = A.composeOfficeAddress({ address: "沖縄県島尻郡八重瀬町字富盛1", prefecture: "沖縄県", city: "" }, { city: "八重瀬町" });
  assert.deepEqual(r.fields, { address: "沖縄県島尻郡八重瀬町字富盛1", prefecture: "沖縄県", city: "八重瀬町", addressDetail: "字富盛1" });
  const r2 = A.composeOfficeAddress({ address: "島尻郡八重瀬町字富盛1", prefecture: "" }, { prefecture: "沖縄県", city: "八重瀬町" });
  assert.equal(r2.fields.address, "沖縄県島尻郡八重瀬町字富盛1");
});
t("composeOfficeAddress: 町名に「市」が入る郡部の町（市川三郷町など）と、名前に「市」が入る郡（余市郡）を郡部として読む", () => {
  const r = A.composeOfficeAddress({ address: "山梨県西八代郡市川三郷町岩間5000番地", prefecture: "", city: "西八代郡市" }, { prefecture: "山梨県", city: "西八代郡市川三郷町" });
  assert.deepEqual(r.fields, { address: "山梨県西八代郡市川三郷町岩間5000番地", prefecture: "山梨県", city: "西八代郡市川三郷町", addressDetail: "岩間5000番地" });
  for (const a of ["山梨県西八代郡市川三郷町岩間5000番地", "富山県中新川郡上市町横法音寺1", "北海道余市郡余市町黒川町1"]) {
    const x = A.composeOfficeAddress({ address: "" }, { address: a });
    assert.ok(!/市$/.test(x.fields.city), `${a} → ${x.fields.city}`); // 「西八代郡市」「中新川郡上市」「余市」で切らない
  }
  assert.equal(A.composeOfficeAddress({ address: "" }, { address: "奈良県大和郡山市北郡山町248" }).fields.city, "大和郡山市");
  assert.equal(A.composeOfficeAddress({ address: "" }, { address: "福岡県小郡市小郡255" }).fields.city, "小郡市");
  assert.equal(A.composeOfficeAddress({ address: "" }, { address: "千葉県市川市八幡1-1-1" }).fields.city, "市川市");
});
console.log(`OK test-office-merge: ${n} 件合格`);
