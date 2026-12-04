// admin/js/consent-signed-files.js — 署名済みの承諾書のファイル（PDF・画像）を保存する・一覧を読む・開く（2026-12-04）。
// 判定と文面は consent-signed-files-rules.js（純粋関数）。画面は quote-admin.js（見積もりカード）。
//
// ・保存: Storage consents/{トークン}/signed/{ミリ秒}_{ファイルID}.{拡張子} に置いてから、
//         Firestore consentSignedFiles/{ファイルID} に記録（追加だけ・ルールで上書き・削除を止める）。
//         最後に案件の対応記録（activities・type memo）に「承諾書の署名済みファイルを保存（ファイル名）」を1件。
// ・download token 付きの公開URLは作らない・保存しない（getDownloadURL は使わず、開くたびに getBlob で中身を読む）。
//   getBlob はバケットの CORS 設定が要る。読めなかったときだけ、その場で getDownloadURL を取って開く（保存はしない）。
// ・練習モードでは保存しない（Storage は本番のバケットしかないため。st.js の uploadBytes も練習中は止める）。
import { collection, query, where, getDocs, doc, setDoc, addDoc, serverTimestamp, isPracticeMode } from "/js/fs.js";
import { ref as storageRef, uploadBytes, getBlob, getDownloadURL } from "/js/st.js";
import {
  SIGNED_FILES_COLLECTION, PRACTICE_NOTE, validateSignedFiles, extOf, buildSignedFilePath, buildSignedFileRecord,
  signedFilesActivity, mergeSignedFiles, isValidConsentToken, openModeOf, safeBlobType, cleanFileName,
} from "/js/consent-signed-files-rules.js";

/** この案件で保存したファイルと、この承諾書（まとめ見積もりで他の案件から保存したものを含む）のファイルを、新しい順に */
export async function loadSignedFiles(db, { caseId, token }) {
  const col = collection(db, SIGNED_FILES_COLLECTION);
  const reads = [getDocs(query(col, where("caseId", "==", String(caseId))))];
  if (isValidConsentToken(token)) reads.push(getDocs(query(col, where("consentToken", "==", token))));
  const snaps = await Promise.all(reads);
  return mergeSignedFiles(...snaps.map((s) => s.docs.map((d) => ({ _id: d.id, ...d.data() }))));
}

/**
 * ファイルを保存する。1件ずつ「Storage に置く → 記録する」。途中で失敗したら、そこで止めて結果を返す（保存済みのものは残る）。
 * @returns {Promise<{saved:string[], error?:string}>}  saved は保存できたファイル名
 */
export async function uploadSignedFiles({ db, storage, caseId, token, files, email, userName, userId = null, displayNo = "", onProgress }) {
  if (isPracticeMode()) return { saved: [], error: PRACTICE_NOTE };
  if (!isValidConsentToken(token)) return { saved: [], error: "承諾書の記録が見つからないため、ファイルを保存できません" };
  if (!email) return { saved: [], error: "ログインしている人のメールが分からないため、保存できません" };
  const v = validateSignedFiles(files);
  if (v.error) return { saved: [], error: v.error };
  const saved = [];
  let error = "";
  for (let i = 0; i < v.files.length; i++) {
    const f = v.files[i];
    if (onProgress) onProgress(i + 1, v.files.length, f.name);
    try {
      const fileRef = doc(collection(db, SIGNED_FILES_COLLECTION));
      const path = buildSignedFilePath({ token, fileId: fileRef.id, nowMs: Date.now(), ext: extOf(f.file, f.contentType) });
      await uploadBytes(storageRef(storage, path), f.file, { contentType: f.contentType });
      const rec = buildSignedFileRecord({ token, caseId: String(caseId), path, name: f.name, contentType: f.contentType, size: f.size, email, userName });
      try {
        await setDoc(fileRef, { ...rec, uploadedAt: serverTimestamp() });
      } catch (e) {
        // Storage には置けたが記録だけ失敗。1回だけやり直す（同じファイルID＝同じ記録なので二重にならない）
        await setDoc(fileRef, { ...rec, uploadedAt: serverTimestamp() });
      }
      saved.push(f.name);
    } catch (e) {
      error = `「${f.name}」を保存できませんでした: ${(e && e.message) || e}`;
      break;
    }
  }
  if (saved.length) {
    try {
      const act = signedFilesActivity({ names: saved, displayNo, failed: v.files.length - saved.length });
      await addDoc(collection(db, "activities"), {
        caseId: String(caseId), type: "memo", occurredAt: serverTimestamp(),
        userId: userId || null, userName: userName || email, subject: act.subject, body: act.body, attachmentUrls: [],
      });
    } catch (e) {
      error = [error, `ファイルは保存しましたが、対応記録に残せませんでした: ${(e && e.message) || e}`].filter(Boolean).join("\n");
    }
  }
  return error ? { saved, error } : { saved };
}

/**
 * 保存したファイルを開く（クリックのその場で呼ぶ。ポップアップを止められないよう、表示するものは先にタブを開く）。
 * PDF・JPEG・PNG などは新しいタブで表示、HEIC などは保存（ダウンロード）。
 */
export async function openSignedFile(storage, rec) {
  const mode = openModeOf(rec && rec.contentType);
  const w = mode === "view" ? window.open("", "_blank") : null;
  if (w) { try { w.document.title = "読み込み中…"; w.document.body.textContent = "ファイルを読み込んでいます…"; } catch (_) { /* 何もしない */ } }
  const r = storageRef(storage, String(rec.path));
  try {
    const blob = await getBlob(r);
    const url = URL.createObjectURL(new Blob([blob], { type: safeBlobType(rec.contentType) }));
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    if (w) { w.opener = null; w.location.href = url; return; }
    const a = document.createElement("a");
    a.href = url; a.download = cleanFileName(rec.name); a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  } catch (e) {
    // getBlob が使えない（バケットの CORS が未設定など）ときだけ、その場で URL を取って開く（どこにも保存しない）
    try {
      const url = await getDownloadURL(r);
      if (w) { w.opener = null; w.location.href = url; return; }
      window.open(url, "_blank", "noopener");
    } catch (e2) {
      if (w) w.close();
      throw new Error(`ファイルを開けませんでした: ${(e2 && e2.message) || e2}`);
    }
  }
}
