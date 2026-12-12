// お金の決まり（消費税・税抜・税込）の正本。2026-12-12 CRM改良 2-2a（ズレ一覧 M1・N4・M2）
//
// 決まり（計画書の決定2・18・20・21／決め事台帳 D-MONEY-10・11）:
//   ・消費税は切り捨て。
//       税込から: 消費税＝floor(税込×10/110)、税抜＝税込−消費税
//       税抜から: 消費税＝floor(税抜×10/100)、税込＝税抜＋消費税
//   ・請求書1枚・税率ごとに1回だけ計算する（インボイス制度）。明細の行ごとに丸めない（呼ぶ側が小計を渡す）
//   ・税込→税抜→税込 は、10%を足してちょうどその税込になる整数の税抜があれば、必ず元に戻る。
//     無い金額（税込のおよそ11分の1。料金表ではゆうパックの 1,770・2,210・2,980・3,860円、レターパックの9通 5,400円・20通 12,000円）は
//     1円多くなる（決定20・12/12）
//   ・税率は10%だけ（軽減税率8%の品物は扱っていない）
//
// 計算はこのファイルだけに書く。ほかのファイルで 1.1・10/110・0.1 を掛けたり割ったりしない
// （scripts/test-money-rules.mjs と scripts/guard-ledger.mjs の tax-calc-single が見張る）。
// import は持たない（画面からも Node のテストからも読めるように）。

export const TAX_PERCENT = 10;

// 数でないもの（undefined・null・空文字・"abc"）は 0 として扱う（以前の Number(x)||0 と同じ）
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };

/** 税込の金額に含まれる消費税（切り捨て） */
export function taxOfIncl(incl) { return Math.floor(num(incl) * TAX_PERCENT / (100 + TAX_PERCENT)); }
/** 税込 → 税抜（税込 − 含まれる消費税） */
export function exclOfIncl(incl) { return num(incl) - taxOfIncl(incl); }
/** 税抜の金額にかかる消費税（切り捨て） */
export function taxOfExcl(excl) { return Math.floor(num(excl) * TAX_PERCENT / 100); }
/** 税抜 → 税込（税抜 ＋ 消費税） */
export function inclOfExcl(excl) { return num(excl) + taxOfExcl(excl); }
