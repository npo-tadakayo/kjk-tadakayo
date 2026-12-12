// admin/js/role-rules.js — 役割（ロール）の判定の正本（画面側）。2026-12-12 CRM改良 2-1d（ズレ一覧 M10・R6）
// 純粋関数だけ（import なし・node のテストからそのまま読める）。
// 画面のコードはロールの文字列（"admin" など）を直接比べず、ここの関数と ROLE を使う。
//
// サーバー側の判定との関係:
//   ・functions/accept-flow.js の roleAllows（Callable の requireStaff。Functions は CommonJS なのでそちらに同じ判定を持つ）
//   ・warehouse-rules.js の canUseLocation のロールの部分（倉庫の画面）
//     → この2つとは scripts/test-role-rules.mjs が全組み合わせで同じ答えになることを確かめる
//   ・firestore.rules の isRegistered / isEditor / isAdmin
//     → scripts/test-rules.mjs（エミュレータ）が代表の組み合わせで確かめる
//
// ロール: admin（管理者）／staff（スタッフ）／viewer（閲覧のみ）／trainee（練習生）／warehouse（倉庫）。
// ロールが未設定の登録者は、スタッフと同じに扱う（Functions も同じ）。ただし firestore.rules だけは
// 「読めるが書けない」（isEditor が .role を直接読み、項目が無いと評価エラーになる）。本番の該当は0人（2026-12-12 実測・ズレ一覧 N8）。
// 有効（active）は true のときだけ。項目が無い・文字列の "true" は無効
// （R6: 以前の画面は「項目が無ければ有効」で、サーバー〔rules の active == true〕と食い違っていた）。

export const ROLE = Object.freeze({
  ADMIN: "admin",
  STAFF: "staff",
  VIEWER: "viewer",
  TRAINEE: "trainee",
  WAREHOUSE: "warehouse",
});

/** ロールの表示名（画面の一覧・バッジ台帳など。2026-12-13 2-4b） */
export const ROLE_LABEL = Object.freeze({
  admin: "管理者", staff: "スタッフ", viewer: "閲覧のみ", trainee: "練習生", warehouse: "倉庫",
});
/** その人のロールの表示名（未設定はスタッフ・知らないロールはそのまま） */
export function roleLabel(user) {
  const r = roleOf(user);
  if (r === "") return ROLE_LABEL.staff;
  return ROLE_LABEL[r] || String(r);
}

/** 登録（users の文書の中身）のロール。未設定は ""（スタッフと同じ扱い）。文字でない値もそのまま返す（一致させない） */
export function roleOf(user) {
  return user && user.role != null ? user.role : "";
}

/** そのロールのどれかか（有効かどうかは見ない。「この人は練習生か」など人の種類を見るとき） */
export function hasRole(user, ...roles) {
  const r = roleOf(user);
  return typeof r === "string" && roles.includes(r);
}

/** 有効な登録か（active が true のときだけ） */
export function isActiveUser(user) {
  return !!user && user.active === true;
}

/**
 * その操作をしてよいか。allow:
 *   "viewer"    … 有効な登録者（練習生・倉庫を除く）なら誰でも
 *   "editor"    … 上のうち、閲覧のみ（viewer）でない人
 *   "admin"     … 管理者だけ
 *   "warehouse" … 倉庫の画面。倉庫の人と、管理者・スタッフ・ロール未設定の登録者
 * 知らない指定は通さない。functions/accept-flow.js の roleAllows と同じ判定（変えるときは両方を直す）。
 */
export function roleAllows(user, allow = "editor") {
  if (!isActiveUser(user)) return false;
  const role = roleOf(user);
  if (role === ROLE.TRAINEE) return false; // 練習生は本番の操作をどれもできない（練習モードで使う）
  if (allow === "warehouse") return role === ROLE.WAREHOUSE || role === ROLE.ADMIN || role === ROLE.STAFF || role === "";
  if (role === ROLE.WAREHOUSE) return false; // 倉庫の人は倉庫の画面だけ
  if (allow === "admin") return role === ROLE.ADMIN;
  if (allow === "editor") return role !== ROLE.VIEWER;
  if (allow === "viewer") return true;
  return false;
}

/** 管理者か（有効な管理者だけ） */
export const isAdmin = (user) => roleAllows(user, "admin");
/** 書き込めるか（閲覧のみ・練習生・倉庫・無効でない） */
export const canEdit = (user) => roleAllows(user, "editor");
/** 倉庫の画面を使えるか（保管場所ごとの判定は warehouse-rules.js の canUseLocation） */
export const canUseWarehouse = (user) => roleAllows(user, "warehouse");

/**
 * ログインした人の登録から、画面で使うロールの情報を作る（role.js の getMyRole が使う）。
 * ロール未設定は "staff"、active は true のときだけ true。
 */
export function roleInfoOf(data) {
  const d = data || {};
  return { role: d.role || ROLE.STAFF, active: d.active === true, name: d.name || "" };
}
