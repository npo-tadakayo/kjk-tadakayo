// 署名済みの承諾書のファイル（PDF・画像）の保存（2026-12-04）のテスト。node scripts/test-consent-signed-files.mjs
//   ①判定の純粋関数（admin/js/consent-signed-files-rules.js）
//   ②画面の結線（quote-admin.js・consent-signed-files.js・case-detail.js）: URL を保存しない・承諾書の文書に書かない・練習モードで保存しない
//   ③ルールの形（firestore.rules・storage.rules）が画面の置き場所と合っている
// ルールそのものの合否はエミュレータで scripts/test-rules.mjs（「署名済みの承諾書のファイル」の節）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const R = await import("../admin/js/consent-signed-files-rules.js");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const file = (name, type, size = 1000) => ({ name, type, size });
const TOK = "0123456789abcdef0123456789abcdef";
const FID = "AbCdEfGhIj0123456789";

// ===== ① 純粋関数 =====
t("種類: 大文字の SVG も不可（低-2）", () => {
  assert.equal(R.contentTypeOf(file("a.SVG", "IMAGE/SVG+XML")), "");
  assert.equal(R.contentTypeOf(file("a.svg", "Image/Svg+Xml")), "");
  assert.match(R.validateSignedFiles([file("A.SVG", "IMAGE/SVG+XML")]).error, /PDF か画像/);
  assert.equal(R.safeBlobType("IMAGE/SVG+XML"), "application/octet-stream");
});
t("種類: PDF と画像だけ。SVG・HTML・空は不可。種類が空なら拡張子から（HEIC）", () => {
  assert.equal(R.contentTypeOf(file("a.pdf", "application/pdf")), "application/pdf");
  assert.equal(R.contentTypeOf(file("a.jpg", "image/jpeg")), "image/jpeg");
  assert.equal(R.contentTypeOf(file("a.PNG", "IMAGE/PNG")), "image/png");
  assert.equal(R.contentTypeOf(file("a.heic", "image/heic")), "image/heic");
  assert.equal(R.contentTypeOf(file("a.heic", "")), "image/heic");
  assert.equal(R.contentTypeOf(file("a.HEIF", "")), "image/heif");
  assert.equal(R.contentTypeOf(file("a.pdf", "")), "application/pdf");
  assert.equal(R.contentTypeOf(file("a.svg", "image/svg+xml")), "");
  assert.equal(R.contentTypeOf(file("a.html", "text/html")), "");
  assert.equal(R.contentTypeOf(file("a.txt", "text/plain")), "");
  assert.equal(R.contentTypeOf(file("a.docx", "")), "");
  assert.equal(R.contentTypeOf(file("a.pdf", "application/octet-stream")), "");
  assert.equal(R.contentTypeOf(null), "");
});

t("確かめ: 0件は通る（添付は任意）・10MB未満・10ファイルまで・空のファイルは不可", () => {
  assert.deepEqual(R.validateSignedFiles([]), { files: [] });
  assert.deepEqual(R.validateSignedFiles(undefined), { files: [] });
  const ok = R.validateSignedFiles([file("署名済み.pdf", "application/pdf", 2048), file("写真.heic", "", 5000)]);
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.files.map((f) => [f.name, f.contentType, f.size]), [["署名済み.pdf", "application/pdf", 2048], ["写真.heic", "image/heic", 5000]]);
  assert.equal(R.validateSignedFiles([file("a.pdf", "application/pdf", 10 * 1024 * 1024 - 1)]).error, undefined);
  assert.match(R.validateSignedFiles([file("大きい.pdf", "application/pdf", 10 * 1024 * 1024)]).error, /10MB未満.*大きい\.pdf/);
  assert.match(R.validateSignedFiles([file("a.pdf", "application/pdf", 0)]).error, /空/);
  assert.match(R.validateSignedFiles([file("a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")]).error, /PDF か画像/);
  assert.match(R.validateSignedFiles([file("a.svg", "image/svg+xml")]).error, /PDF か画像/);
  const many = Array.from({ length: 11 }, (_, i) => file(`${i}.pdf`, "application/pdf"));
  assert.match(R.validateSignedFiles(many).error, /10ファイルまで/);
  assert.equal(R.validateSignedFiles(many.slice(0, 10)).error, undefined);
});

t("ファイル名: 制御文字・パスの区切りを空白に・200文字まで・空なら「名前なし」", () => {
  assert.equal(R.cleanFileName("  a\nb/c\\d.pdf "), "a b c d.pdf");
  assert.equal(R.cleanFileName(""), "名前なし");
  assert.equal(R.cleanFileName("x".repeat(300)).length, 200);
});

t("置き場所: consents/{トークン}/signed/{ミリ秒}_{ファイルID}.{拡張子}・形が違えば例外", () => {
  assert.equal(R.buildSignedFilePath({ token: TOK, fileId: FID, nowMs: 1733300000000, ext: "pdf" }), `consents/${TOK}/signed/1733300000000_${FID}.pdf`);
  assert.throws(() => R.buildSignedFilePath({ token: "tok1", fileId: FID, nowMs: 1, ext: "pdf" }));
  assert.throws(() => R.buildSignedFilePath({ token: `${TOK}/..`, fileId: FID, nowMs: 1, ext: "pdf" }));
  assert.throws(() => R.buildSignedFilePath({ token: TOK, fileId: ".*", nowMs: 1, ext: "pdf" }));
  assert.throws(() => R.buildSignedFilePath({ token: TOK, fileId: FID, nowMs: 0, ext: "pdf" }));
  assert.throws(() => R.buildSignedFilePath({ token: TOK, fileId: FID, nowMs: 1, ext: "p/df" }));
  assert.equal(R.extOf(file("a.JPEG", "image/jpeg"), "image/jpeg"), "jpg");
  assert.equal(R.extOf(file("a.heic", ""), "image/heic"), "heic");
  assert.equal(R.extOf(file("a.tiff", "image/tiff"), "image/tiff"), "tiff");
  assert.equal(R.extOf(file("noext", "image/x-foo"), "image/x-foo"), "bin");
});

t("記録: 決まった項目だけ・保存した人の名前は任意・URL は入れない", () => {
  const rec = R.buildSignedFileRecord({ token: TOK, caseId: "c1", path: "p", name: "a\n.pdf", contentType: "application/pdf", size: 12.7, email: "s@tadakayo.jp", userName: "次田" });
  assert.deepEqual(Object.keys(rec).sort(), ["caseId", "consentToken", "contentType", "name", "path", "size", "uploadedBy", "uploadedByName"].sort());
  assert.equal(rec.size, 12);
  assert.equal(rec.name, "a .pdf");
  const r2 = R.buildSignedFileRecord({ token: TOK, caseId: "c1", path: "p", name: "a.pdf", contentType: "application/pdf", size: 1, email: "s@tadakayo.jp" });
  assert.equal("uploadedByName" in r2, false);
  assert.throws(() => R.buildSignedFileRecord({ token: TOK, caseId: "a/b", path: "p", name: "a", contentType: "x", size: 1, email: "e" }));
  assert.ok(!JSON.stringify(rec).includes("http"));
});

t("対応記録: 件名「承諾書の署名済みファイルを保存（ファイル名）」・本文に件数と名前", () => {
  const a = R.signedFilesActivity({ names: ["署名済み.pdf", "2枚目.jpg"], displayNo: "C-2026-0001" });
  assert.equal(a.subject, "承諾書の署名済みファイルを保存（署名済み.pdf・2枚目.jpg）");
  assert.match(a.body, /承諾書: C-2026-0001/);
  assert.match(a.body, /保存したファイル: 2件/);
  assert.match(a.body, /・2枚目\.jpg/);
  const b = R.signedFilesActivity({ names: ["x".repeat(200) + ".pdf"], failed: 1 });
  assert.ok(b.subject.length < 160);
  assert.match(b.body, /保存できなかったファイル: 1件/);
});

t("一覧: 同じIDは1つ・新しい順・1行の材料（JST）", () => {
  const ts = (ms) => ({ toMillis: () => ms });
  const a = { _id: "A", uploadedAt: ts(Date.UTC(2026, 11, 4, 0, 0)), name: "a.pdf", contentType: "application/pdf", size: 2048, uploadedBy: "s@tadakayo.jp", uploadedByName: "次田" };
  const b = { _id: "B", uploadedAt: ts(Date.UTC(2026, 11, 4, 1, 0)), name: "b.jpg", contentType: "image/jpeg", size: 500, uploadedBy: "t@tadakayo.jp" };
  const m = R.mergeSignedFiles([a], [b, a]);
  assert.deepEqual(m.map((x) => x._id), ["B", "A"]);
  assert.deepEqual(R.signedFileLine(a), { name: "a.pdf", by: "次田", at: "2026-12-04 09:00", kind: "PDF", sizeText: "2KB", missing: false });
  assert.equal(R.signedFileLine(b).by, "t@tadakayo.jp");
  assert.equal(R.signedFileLine(b).kind, "画像");
  assert.equal(R.signedFileLine({ name: "x", uploadedAt: null }).at, "保存中");
});

t("開き方: PDF・JPEG・PNG などは表示、HEIC・その他は保存。Blob の種類は決まったものだけ", () => {
  assert.equal(R.openModeOf("application/pdf"), "view");
  assert.equal(R.openModeOf("image/png"), "view");
  assert.equal(R.openModeOf("image/heic"), "download");
  assert.equal(R.openModeOf("text/html"), "download");
  assert.equal(R.safeBlobType("image/jpeg"), "image/jpeg");
  assert.equal(R.safeBlobType("image/svg+xml"), "application/octet-stream");
  assert.equal(R.safeBlobType("text/html"), "application/octet-stream");
});

t("文言: 法人名・電話番号を書かない（画面の案内）", () => {
  for (const s of [R.NO_FILE_NOTE, R.FILE_HELP, R.PRACTICE_NOTE]) {
    assert.ok(!/特定非営利活動法人/.test(s));
    assert.ok(!/\d{2,4}-\d{2,4}-\d{3,4}/.test(s));
  }
  assert.match(R.NO_FILE_NOTE, /あとから/);
});

// ===== ② 結線 =====
const io = read("admin/js/consent-signed-files.js");
const qa = read("admin/js/quote-admin.js");
const cd = read("admin/js/case-detail.js");
t("保存: Storage は st.js 経由（練習モードでは保存しない）・練習モードは最初に止める", () => {
  assert.match(io, /from "\/js\/st\.js"/);
  assert.ok(!/firebase-storage\.js/.test(io), "Storage の SDK を直接読まない（st.js の練習モードの止めを通す）");
  assert.match(io, /if \(isPracticeMode\(\)\) return \{ saved: \[\], error: PRACTICE_NOTE \}/);
});
t("URL を保存しない: getDownloadURL の結果を Firestore に書かない（開くときだけ）", () => {
  const upload = io.slice(io.indexOf("export async function uploadSignedFiles"), io.indexOf("export async function openSignedFile"));
  assert.ok(!/getDownloadURL/.test(upload), "保存の処理で URL を取らない");
  assert.ok(!/downloadURL|pdfUrl|\burl\b/i.test(upload.replace(/attachmentUrls: \[\]/, "")), "記録に URL を入れない");
  assert.match(io, /await getBlob\(storageRef\(storage, String\(rec\.path\)\)\)/);
  // 独立レビュー 低-1: getBlob が失敗しても getDownloadURL で代わりに開かない（URL を取る処理がどこにも無い）
  const ioCode = io.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"); // 説明のコメントは除く
  assert.ok(!/getDownloadURL/.test(ioCode), "getDownloadURL を使わない");
});
t("保存の順: 記録を先に作り、そのあと Storage に置く（孤立ファイルを作らない・独立レビュー 中-2）", () => {
  const up = io.slice(io.indexOf("export async function uploadSignedFiles"), io.indexOf("export async function openSignedFile"));
  const iRec = up.indexOf("await createRecord(");
  const iPut = up.indexOf("await uploadBytes(");
  assert.ok(iRec > 0 && iPut > 0 && iRec < iPut, "createRecord → uploadBytes の順");
});
t("記録のやり直し: 自分の記録がもうあれば成功扱い・permission-denied はやり直さない（低-3）", () => {
  const cr = io.slice(io.indexOf("async function createRecord"), io.indexOf("export async function uploadSignedFiles"));
  assert.match(cr, /snap\.exists\(\) && snap\.get\("uploadedBy"\) === email\) return;/);
  assert.match(cr, /permission-denied/);
  assert.ok(cr.indexOf("permission-denied") < cr.lastIndexOf("await setDoc(fileRef, data)"));
});
t("対応記録はファイルごとに、置いた直後に書く（低-6）", () => {
  const up = io.slice(io.indexOf("export async function uploadSignedFiles"), io.indexOf("export async function openSignedFile"));
  const loop = up.slice(up.indexOf("for (let i = 0;"));
  assert.ok(loop.indexOf("await uploadBytes(") < loop.indexOf('collection(db, "activities")'));
  assert.ok(loop.indexOf('collection(db, "activities")') < loop.indexOf("return errors.length"), "ループの中で書く");
  assert.match(loop, /signedFilesActivity\(\{ names: \[f\.name\], displayNo \}\)/);
});
t("記録だけでファイルが無いもの: 一覧に印・開こうとしたら分かりやすい文", () => {
  assert.match(io, /storage\/object-not-found"\) r\._missing = true/);
  assert.match(io, /if \(rec && rec\._missing\) throw new Error/);
  assert.match(qa, /MISSING_FILE_TEXT/);
  assert.match(qa, /loadSignedFiles\(ctx\.db, \{ caseId: ctx\.caseId, token, storage: ctx\.storage \}\)/);
  assert.equal(R.signedFileLine({ name: "a.pdf", _missing: true }).missing, true);
  assert.equal(R.signedFileLine({ name: "a.pdf" }).missing, false);
  assert.match(R.MISSING_FILE_TEXT, /もう一度追加/);
});
t("承諾書の文書（consentRequests）には書かない（だれでも get できるため）", () => {
  assert.ok(!/consentRequests/.test(io));
  const sec = qa.slice(qa.indexOf("// ---- 署名済みの承諾書のファイル（2026-12-04）----"), qa.indexOf("function practiceToggleHtml"));
  assert.ok(sec.length > 100);
  assert.ok(!/setDoc|updateDoc|arrayUnion/.test(sec));
});
t("対応記録（activities・type memo）に1件残す", () => {
  assert.match(io, /addDoc\(collection\(db, "activities"\), \{\s*caseId: String\(caseId\), type: "memo"/);
  assert.equal((io.match(/collection\(db, "activities"\)/g) || []).length, 1);
});
t("受け取りのダイアログ: 添付欄・確定の前に確かめる・確定のあとに保存（承諾書のトークンで）", () => {
  assert.match(qa, /id="acFiles" type="file" accept="\$\{esc\(SIGNED_FILE_ACCEPT\)\}" multiple/);
  assert.match(qa, /NO_FILE_NOTE/);
  const sub = qa.slice(qa.indexOf("async function submitAccept"), qa.indexOf("function showReconsentResult"));
  assert.ok(sub.indexOf("validateSignedFiles(pickedFiles)") < sub.indexOf("await fn(built.payload)"), "確定の前に確かめる");
  assert.ok(sub.indexOf("await fn(built.payload)") < sub.indexOf("uploadSignedFiles("), "確定のあとに保存");
  assert.match(sub, /const cToken = r\.data && r\.data\.consentToken;/);
});
t("見積もりカード: 一覧・開く・追加（閲覧のみの人には追加を出さない）", () => {
  assert.match(qa, /data-signed-file=/);
  assert.match(qa, /openSignedFile\(ctx\.storage, rec\)/);
  assert.match(qa, /id="signedFileAdd"/);
  assert.match(qa, /const canEditFiles = \(\) =>/);
  assert.match(cd, /canEdit: \(\) => canCopy/);
  assert.match(cd, /userEmail: currentUser\?\.email/);
});

// ===== ③ ルールの形が画面の置き場所と合っている =====
const fr = read("firestore.rules");
const sr = read("storage.rules");
t("firestore.rules: consentSignedFiles は追加だけ・その他すべての書き込みから外す", () => {
  const m = fr.slice(fr.indexOf("match /consentSignedFiles/{fileId}"), fr.indexOf("match /leadTokens/{token}"));
  assert.match(m, /allow read: if isRegistered\(\);/);
  assert.match(m, /allow create: if isEditor\(\)/);
  assert.match(m, /allow update, delete: if false;/);
  assert.match(m, /uploadedAt == request\.time/);
  assert.match(m, /uploadedBy == request\.auth\.token\.email/);
  assert.match(m, /contentType\.lower\(\)\.matches\('image\/svg\.\*'\)/);
  assert.match(m, /consentRequests\/\$\(request\.resource\.data\.consentToken\)\)\.data\.get\('kind', ''\) == 'order'/);
  assert.match(fr, /"learningProgress", "consentSignedFiles"(, "rewardClosings")?\]\);/); // rewardClosings は 2026-12-14 第4段で足した
});
t("storage.rules: consents/{token}/signed は職員だけ読める・担当と管理者だけ置ける・上書き・削除なし", () => {
  const m = sr.slice(sr.indexOf("match /consents/{token}/signed/{fileName}"), sr.indexOf("match /quotes/{caseId}/{fileName}"));
  assert.match(m, /allow read: if isRegisteredStaff\(\);/);
  assert.match(m, /userDoc\(\)\.active == true/);
  assert.match(m, /resource == null/);
  assert.match(m, /contentType\.lower\(\)\.matches\('image\/svg\.\*'\)/);
  assert.match(m, /fileRec\(\)\.path == 'consents\/' \+ token \+ '\/signed\/' \+ fileName/);
  assert.match(m, /fileRec\(\)\.uploadedBy == request\.auth\.token\.email/);
  assert.match(m, /fileRec\(\)\.size == request\.resource\.size/);
  assert.match(m, /fileRec\(\)\.contentType == request\.resource\.contentType/);
  assert.match(m, /request\.resource\.size < 10 \* 1024 \* 1024/);
  assert.match(m, /allow update, delete: if false;/);
  assert.match(m, /\['viewer', 'trainee', 'warehouse'\]/);
});
t("置き場所の形: 画面の buildSignedFilePath がルールの正規表現に合う", () => {
  const p = R.buildSignedFilePath({ token: TOK, fileId: FID, nowMs: Date.now(), ext: "heic" });
  const [, token, , name] = p.split("/");
  assert.match(token, /^[A-Za-z0-9_-]{16,128}$/);
  assert.match(name, /^[0-9]{10,16}_[A-Za-z0-9]{10,40}[.][a-z0-9]{1,5}$/);
  assert.match(p, new RegExp(`^consents/${token}/signed/[0-9]{10,16}_${FID}[.][a-z0-9]{1,5}$`));
  assert.equal(name.split(/[_.]/)[1], FID, "Storage のルールが fileName.split('[_.]')[1] で記録のIDを取り出せる");
});

console.log(`署名済みの承諾書のファイル: ${n}件 合格`);
