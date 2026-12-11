// 見積もりの料金の正本（estimate-pricing.js）の出力を、入力の組み合わせ全部で集める（test-no-accompany.mjs と固定の出力の作り直しで共用）。
// 「伴走支援費なし」（2026-12-10）を足す前後で、今までの見積もりの金額が1円も変わらないことを見張るための材料。
module.exports = function pricingGrid(P) {
  const out = [];
  for (const plan of ["houmon", "kyojyu", "other"]) {
    for (let bt = 0; bt <= 3; bt++) for (let usb = 0; usb <= 3; usb++) for (let btx = 0; btx <= 2; btx++) for (let usbx = 0; usbx <= 2; usbx++) {
      const calc = P.computeAmounts(plan, bt, usb, btx, usbx);
      const ci = P.calcFromInput(plan, { btQty: bt, usbQty: usb, btExtra: btx, usbExtra: usbx });
      const amounts = P.quoteAmounts(calc);
      const saved = P.calcOfSavedQuote({ plan, items: P.buildItems({ btQty: bt, usbQty: usb, btExtra: btx, usbExtra: usbx, usbConnector: "A" }), amounts });
      out.push({ k: [plan, bt, usb, btx, usbx].join(","), calc, ci, amounts, saved, items: P.buildItems({ btQty: bt, usbQty: usb, btExtra: btx, usbExtra: usbx, usbConnector: "C" }) });
    }
    for (const own of [1, 6500, 11800, 14500, 41999, 42000, 64000, 99999]) {
      out.push({ k: `${plan},own,${own}`, ci: P.calcFromInput(plan, { ownReader: true, ownReaderIncl: own }),
        saved: P.calcOfSavedQuote({ plan, items: [], amounts: P.quoteAmounts(P.computeOwnReaderAmounts(plan, own)) }) });
    }
  }
  return out;
};
