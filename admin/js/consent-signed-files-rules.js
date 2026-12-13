// admin/js/consent-signed-files-rules.js — 署名済みの承諾書のファイル（PDF・画像）の保存（2026-12-04）の判定と文面。
// 純粋関数だけを置く（DOM・Firestore・Storage に触れない・import は jst-date.js だけ）。テスト: node scripts/test-consent-signed-files.mjs
// 呼び出し元: admin/js/consent-signed-files.js（保存・一覧・開く）／admin/js/quote-admin.js（画面）
//
// 背景: 承諾書 v1.2 §7「署名済みの書面またはその写しを当法人が受け取り、本書の記録として保管（当法人が管理する記録システム）」。
//   紙・スキャンで受け取った承諾書の写しを CRM に置く場所が無かったので作る。
//
// 置き場所（storage.rules・firestore.rules と同じ形。ルールを変えたらここも直す）
//   Storage   consents/{承諾書のトークン}/signed/{ミリ秒}_{ファイルID}.{拡張子}
//             読む＝users に登録・active の職員（練習生・倉庫を除く）／置く＝担当・管理者（閲覧のみ・練習生・倉庫は不可）・PDF か画像・10MB未満
//             上書き・削除はだれもできない（ファイル名にミリ秒とファイルIDを入れて重ならないようにする）
//             置けるのは、先に作った下の記録と path・保存した人・種類・大きさが一致するファイルだけ
//   Firestore consentSignedFiles/{ファイルID} = { consentToken, caseId, path, name, contentType, size, uploadedBy, uploadedByName?, uploadedAt }
//             追加だけ（update・delete はだれもできない）。承諾書の文書（consentRequests）には書かない
//             （consentRequests はトークンを知っていればだれでも get できる＝職員のメールやファイル名をお客様側に見せないため）

import { jstDateTimeStr } from "./jst-date.js"; // 日付の組み立ての正本（JST固定・2026-12-13 第3段 3-3）

export const SIGNED_FILE_MAX_BYTES = 10 * 1024 * 1024; // 10MB 未満（storage.rules と同じ）
export const SIGNED_FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/heic,image/heif,image/webp,image/gif,.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.gif";
export const SIGNED_FILES_COLLECTION = "consentSignedFiles";
export const MAX_FILES_PER_UPLOAD = 10;
export const MAX_NAME_LEN = 200;

export const NO_FILE_NOTE = "署名済みの承諾書のPDF・画像は、あとから見積もりカードの「署名済みの承諾書のファイル」で追加できます。";
export const FILE_HELP = "PDF か画像（JPEG・PNG・HEIC など）、1ファイル10MB未満、いくつでも（1回に10ファイルまで）。保存したファイルは消したり差し替えたりできません。";
export const PRACTICE_NOTE = "練習モードでは、ファイルは保存しません（本番では保存されます）。";
// 記録はあるのに Storage にファイルが無い（記録を作ったあと、アップロードに失敗した）とき
export const MISSING_FILE_TEXT = "ファイルが保存されていません（もう一度追加してください）";

const EXT_BY_TYPE = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heif",
  "image/webp": "webp", "image/gif": "gif",
};
const TYPE_BY_EXT = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", heif: "image/heif",
  webp: "image/webp", gif: "image/gif",
};

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const FILE_ID_RE = /^[A-Za-z0-9]{10,40}$/;
const CASE_ID_RE = /^[^/]{1,200}$/;

/** 承諾書のトークンとして使える形か（ルールと同じ。正規表現の記号を混ぜさせないため） */
export function isValidConsentToken(t) { return typeof t === "string" && TOKEN_RE.test(t); }
/** ファイルIDとして使える形か（Firestore の自動ID＝英数字20文字を想定） */
export function isValidFileId(id) { return typeof id === "string" && FILE_ID_RE.test(id); }

/**
 * ファイルの種類（contentType）を決める。PDF と画像だけ（SVG は中にスクリプトを持てるので入れない）。
 * ブラウザが種類を空で渡すとき（Chrome の HEIC など）は拡張子から決める。決まらなければ ""。
 */
export function contentTypeOf(file) {
  const f = file || {};
  const t = String(f.type || "").toLowerCase().trim();
  const ext = (String(f.name || "").toLowerCase().match(/\.([a-z0-9]{1,5})$/) || [])[1] || "";
  if (t === "application/pdf") return t;
  if (/^image\/[a-z0-9.+-]+$/.test(t)) return /svg/.test(t) ? "" : t;
  if (!t && TYPE_BY_EXT[ext]) return TYPE_BY_EXT[ext];
  return "";
}

/** 保存するときの拡張子（小文字・英数字1〜5文字）。種類から決まらなければ元のファイル名から、それも無ければ bin */
export function extOf(file, contentType) {
  const byType = EXT_BY_TYPE[contentType];
  if (byType) return byType;
  const m = String((file && file.name) || "").toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : "bin";
}

/** 表示用のファイル名（制御文字・パスの区切りを空白に、前後の空白を取り、200文字まで）。空なら「名前なし」 */
export function cleanFileName(name) {
  const s = String(name == null ? "" : name).replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, MAX_NAME_LEN);
  return s || "名前なし";
}

/**
 * 選んだファイルを確かめる。通れば {files:[{file, contentType, name, size}]}、通らなければ {error}。
 * 0件は {files:[]}（添付は任意）。
 */
export function validateSignedFiles(list) {
  const arr = Array.from(list || []);
  if (!arr.length) return { files: [] };
  if (arr.length > MAX_FILES_PER_UPLOAD) return { error: `1回に追加できるのは${MAX_FILES_PER_UPLOAD}ファイルまでです（${arr.length}ファイル選ばれています）` };
  const out = [];
  for (const f of arr) {
    const name = cleanFileName(f && f.name);
    const contentType = contentTypeOf(f);
    if (!contentType) return { error: `PDF か画像だけ追加できます: ${name}` };
    const size = Number(f && f.size);
    if (!Number.isFinite(size) || size <= 0) return { error: `中身が空のファイルは追加できません: ${name}` };
    if (size >= SIGNED_FILE_MAX_BYTES) return { error: `1ファイル10MB未満にしてください: ${name}（${(size / 1024 / 1024).toFixed(1)}MB）` };
    out.push({ file: f, contentType, name, size });
  }
  return { files: out };
}

/** Storage の置き場所。consents/{トークン}/signed/{ミリ秒}_{ファイルID}.{拡張子}（形が違えば例外） */
export function buildSignedFilePath({ token, fileId, nowMs, ext }) {
  if (!isValidConsentToken(token)) throw new Error("承諾書のトークンの形が正しくありません");
  if (!isValidFileId(fileId)) throw new Error("ファイルIDの形が正しくありません");
  const ms = Math.floor(Number(nowMs));
  if (!Number.isFinite(ms) || ms <= 0) throw new Error("時刻が正しくありません");
  const e = String(ext || "").toLowerCase();
  if (!/^[a-z0-9]{1,5}$/.test(e)) throw new Error("拡張子の形が正しくありません");
  return `consents/${token}/signed/${ms}_${fileId}.${e}`;
}

/**
 * consentSignedFiles に入れる記録（uploadedAt はサーバー時刻を呼び出し側で足す）。
 * uploadedBy はログインしている本人のメール（ルールが request.auth.token.email と同じか確かめる）。
 */
export function buildSignedFileRecord({ token, caseId, path, name, contentType, size, email, userName }) {
  if (!isValidConsentToken(token)) throw new Error("承諾書のトークンの形が正しくありません");
  if (typeof caseId !== "string" || !CASE_ID_RE.test(caseId)) throw new Error("案件IDが正しくありません");
  const rec = {
    consentToken: token, caseId, path: String(path), name: cleanFileName(name), contentType: String(contentType),
    size: Math.floor(Number(size)), uploadedBy: String(email || ""),
  };
  const nm = String(userName || "").trim().slice(0, 100);
  if (nm) rec.uploadedByName = nm;
  return rec;
}

/** 対応記録（activities・type memo）に残す1件。names は保存できたファイル名 */
export function signedFilesActivity({ names, displayNo = "", failed = 0 } = {}) {
  const list = (names || []).map(cleanFileName);
  const joined = list.join("・");
  const subject = `承諾書の署名済みファイルを保存（${joined.length > 120 ? `${joined.slice(0, 120)}…` : joined}）`;
  const body = [
    displayNo ? `承諾書: ${displayNo}` : "",
    `保存したファイル: ${list.length}件`,
    ...list.map((n) => `・${n}`),
    failed ? `保存できなかったファイル: ${failed}件（もう一度追加してください）` : "",
  ].filter(Boolean).join("\n");
  return { subject, body };
}

const toMs = (v) => {
  if (v == null || v === "") return 0;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.toDate === "function") return v.toDate().getTime();
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : 0;
};

/** 日時（Timestamp など）→ JST の "YYYY-MM-DD HH:MM"。取れなければ "" */
export function jstDateTime(v) {
  const ms = toMs(v);
  if (!ms) return "";
  return jstDateTimeStr(ms);
}

/** いくつかの読み取り結果（案件ごと・承諾書ごと）をまとめ、同じIDは1つにして、新しい順に並べる */
export function mergeSignedFiles(...lists) {
  const byId = new Map();
  for (const l of lists) for (const r of (l || [])) if (r && r._id && !byId.has(r._id)) byId.set(r._id, r);
  return [...byId.values()].sort((a, b) => toMs(b.uploadedAt) - toMs(a.uploadedAt) || String(a._id).localeCompare(String(b._id)));
}

/** 一覧の1行の材料 */
export function signedFileLine(rec) {
  const r = rec || {};
  return {
    name: cleanFileName(r.name),
    by: String(r.uploadedByName || r.uploadedBy || "—"),
    at: jstDateTime(r.uploadedAt) || "保存中",
    kind: r.contentType === "application/pdf" ? "PDF" : /^image\//.test(String(r.contentType || "")) ? "画像" : "ファイル",
    sizeText: Number(r.size) > 0 ? `${Math.max(1, Math.round(Number(r.size) / 1024)).toLocaleString("ja-JP")}KB` : "",
    missing: r._missing === true,
  };
}

/** 開くときのやり方。PDF と表示できる画像は新しいタブで表示、それ以外（HEIC など）は保存（ダウンロード） */
const VIEWABLE = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"];
export function openModeOf(contentType) {
  return VIEWABLE.includes(String(contentType || "")) ? "view" : "download";
}
/** 開くときの Blob の種類（表示するものは決まった種類だけ。それ以外は application/octet-stream にして中身を実行させない） */
export function safeBlobType(contentType) {
  return VIEWABLE.includes(String(contentType || "")) ? String(contentType) : "application/octet-stream";
}
