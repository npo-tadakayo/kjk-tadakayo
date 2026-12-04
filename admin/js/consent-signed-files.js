// admin/js/consent-signed-files.js — 署名済みの承諾書のファイル（PDF・画像）を保存する・一覧を読む・開く（2026-12-04）。
// 判定と文面は consent-signed-files-rules.js（純粋関数）。画面は quote-admin.js（見積もりカード）。
//
// ・保存（1ファイルずつ）: ①Firestore consentSignedFiles/{ファイルID} に記録を作る（追加だけ・ルールで直す・消すを止める）
//         → ②Storage consents/{トークン}/signed/{ミリ秒}_{ファイルID}.{拡張子} に置く（Storage のルールが①の記録との一致を見る）
//         → ③案件の対応記録（activities・type memo）に「承諾書の署名済みファイルを保存（ファイル名）」を1件。
//   ②で失敗したら記録だけが残り、一覧に「ファイルが保存されていません」と出る（隠れた孤立ファイルより、見える欠落を選ぶ・
//   2026-12-04 独立レビュー 中-2）。③はファイルごとに置いた直後に書く（途中で画面を閉じても、置けた分の記録は残る・低-6）。
// ・URL はどこにも保存しない。開くたびに getBlob で中身を読む（getDownloadURL は使わない）。
//   SDK でアップロードすると Storage 側のメタデータに download token が付くことがあるが、それを読み出す・保存することはしない。
//   getBlob はバケットの CORS 設定が要る（本番は admin の3つの origin を許可済み。プレビューチャネルの origin は入っていない）。
// ・練習モードでは保存しない（Storage は本番のバケットしかないため。st.js の uploadBytes も練習中は止める）。
import { collection, query, where, getDocs, getDoc, doc, setDoc, addDoc, serverTimestamp, isPracticeMode } from "/js/fs.js";
import { ref as storageRef, uploadBytes, getBlob, getMetadata } from "/js/st.js";
import {
  SIGNED_FILES_COLLECTION, PRACTICE_NOTE, MISSING_FILE_TEXT, validateSignedFiles, extOf, buildSignedFilePath, buildSignedFileRecord,
  signedFilesActivity, mergeSignedFiles, isValidConsentToken, openModeOf, safeBlobType, cleanFileName,
} from "/js/consent-signed-files-rules.js";

const codeOf = (e) => String((e && e.code) || "");

/**
 * この案件で保存したファイルと、この承諾書（まとめ見積もりで他の案件から保存したものを含む）のファイルを、新しい順に。
 * storage を渡すと、記録はあるのに Storage にファイルが無いもの（アップロードの失敗）に _missing:true を付ける。
 */
export async function loadSignedFiles(db, { caseId, token, storage = null }) {
  const col = collection(db, SIGNED_FILES_COLLECTION);
  const reads = [getDocs(query(col, where("caseId", "==", String(caseId))))];
  if (isValidConsentToken(token)) reads.push(getDocs(query(col, where("consentToken", "==", token))));
  const snaps = await Promise.all(reads);
  const list = mergeSignedFiles(...snaps.map((s) => s.docs.map((d) => ({ _id: d.id, ...d.data() }))));
  if (storage && !isPracticeMode()) {
    await Promise.all(list.map(async (r) => {
      try { await getMetadata(storageRef(storage, String(r.path))); }
      catch (e) { if (codeOf(e) === "storage/object-not-found") r._missing = true; } // ほかの失敗（通信など）は分からないので印を付けない
    }));
  }
  return list;
}

/**
 * 記録を作る。失敗したら、同じ ID の記録がもう自分の名前でできているか確かめ、できていれば成功として扱う（返事だけが届かなかった場合）。
 * 権限の拒否（permission-denied）は、やり直しても通らないのでやり直さない（独立レビュー 低-3）。それ以外は1回だけやり直す。
 */
async function createRecord(fileRef, data, email) {
  try { await setDoc(fileRef, data); return; }
  catch (e) {
    let snap = null;
    try { snap = await getDoc(fileRef); } catch (_) { /* 読めなければ下へ */ }
    if (snap && snap.exists() && snap.get("uploadedBy") === email) return;
    if (codeOf(e) === "permission-denied" || /permission/i.test(codeOf(e))) throw e;
    await setDoc(fileRef, data);
  }
}

/**
 * ファイルを保存する。1件ずつ「記録 → Storage → 対応記録」。途中で失敗したら、そこで止めて結果を返す（保存済みのものは残る）。
 * @returns {Promise<{saved:string[], error?:string}>}  saved は保存できたファイル名
 */
export async function uploadSignedFiles({ db, storage, caseId, token, files, email, userName, userId = null, displayNo = "", onProgress }) {
  if (isPracticeMode()) return { saved: [], error: PRACTICE_NOTE };
  if (!isValidConsentToken(token)) return { saved: [], error: "承諾書の記録が見つからないため、ファイルを保存できません" };
  if (!email) return { saved: [], error: "ログインしている人のメールが分からないため、保存できません" };
  const v = validateSignedFiles(files);
  if (v.error) return { saved: [], error: v.error };
  const saved = [];
  const errors = [];
  for (let i = 0; i < v.files.length; i++) {
    const f = v.files[i];
    if (onProgress) onProgress(i + 1, v.files.length, f.name);
    let recorded = false;
    try {
      const fileRef = doc(collection(db, SIGNED_FILES_COLLECTION));
      const path = buildSignedFilePath({ token, fileId: fileRef.id, nowMs: Date.now(), ext: extOf(f.file, f.contentType) });
      const rec = buildSignedFileRecord({ token, caseId: String(caseId), path, name: f.name, contentType: f.contentType, size: f.size, email, userName });
      await createRecord(fileRef, { ...rec, uploadedAt: serverTimestamp() }, email);
      recorded = true;
      await uploadBytes(storageRef(storage, path), f.file, { contentType: f.contentType });
      saved.push(f.name);
    } catch (e) {
      errors.push(`「${f.name}」を保存できませんでした${recorded ? `（一覧に「${MISSING_FILE_TEXT}」と出ます）` : ""}: ${(e && e.message) || e}`);
      break;
    }
    // 置けた直後に対応記録を1件（途中で閉じても、置けた分は記録に残る）
    try {
      const act = signedFilesActivity({ names: [f.name], displayNo });
      await addDoc(collection(db, "activities"), {
        caseId: String(caseId), type: "memo", occurredAt: serverTimestamp(),
        userId: userId || null, userName: userName || email, subject: act.subject, body: act.body, attachmentUrls: [],
      });
    } catch (e) {
      errors.push(`「${f.name}」は保存しましたが、対応記録に残せませんでした: ${(e && e.message) || e}`);
    }
  }
  return errors.length ? { saved, error: errors.join("\n") } : { saved };
}

/**
 * 保存したファイルを開く（クリックのその場で呼ぶ。ポップアップを止められないよう、表示するものは先にタブを開く）。
 * PDF・JPEG・PNG などは新しいタブで表示、HEIC などは保存（ダウンロード）。読めなければエラー（公開アドレスを取って代わりに開くことはしない）。
 */
export async function openSignedFile(storage, rec) {
  if (rec && rec._missing) throw new Error(`${cleanFileName(rec.name)}: ${MISSING_FILE_TEXT}`);
  const mode = openModeOf(rec && rec.contentType);
  const w = mode === "view" ? window.open("", "_blank") : null;
  if (w) { try { w.document.title = "読み込み中…"; w.document.body.textContent = "ファイルを読み込んでいます…"; } catch (_) { /* 何もしない */ } }
  try {
    const blob = await getBlob(storageRef(storage, String(rec.path)));
    const url = URL.createObjectURL(new Blob([blob], { type: safeBlobType(rec.contentType) }));
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    if (w) { w.opener = null; w.location.href = url; return; }
    const a = document.createElement("a");
    a.href = url; a.download = cleanFileName(rec.name); a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  } catch (e) {
    if (w) w.close();
    if (codeOf(e) === "storage/object-not-found") throw new Error(`${cleanFileName(rec.name)}: ${MISSING_FILE_TEXT}`);
    throw new Error(`ファイルを開けませんでした（${codeOf(e) || (e && e.message) || e}）。`
      + "画面を読み込み直してもう一度押してください。続くときは、プレビュー用のアドレスではなく本番の管理画面から開いてください。");
  }
}
