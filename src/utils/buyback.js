// 국고 되팔기 안내 단가. 서버(functions/buybackRules.js)와 같은 식 — 어긋나면 안내보다 적게 들어온다(buyback.test.js 가 대조).
const RATIO = 0.7;
const positive = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

export function buybackQuote({ storePrice, fairPrice, basePrice, paidUnitPrice }) {
  const store = positive(storePrice);
  if (!store) return null;
  const fair = positive(fairPrice), paid = positive(paidUnitPrice);
  const cap = fair || paid || positive(basePrice);
  const lower = cap !== null && cap < store;
  const basisPrice = lower ? cap : store;
  const basis = !lower ? "store" : fair ? "fair" : paid ? "paid" : "baseline";
  return { unitPrice: Math.max(1, Math.round(basisPrice * RATIO)), basisPrice, basis };
}

/** 상점 물건 + 내 보유 문서들로 안내값을 낸다. 서버처럼 문서 번호가 물건 번호와 같은 것을 먼저 본다. */
export function quoteFor(storeItem, ownedDocs = []) {
  if (!storeItem) return null;
  const mine = ownedDocs.filter((d) => d && (d.itemId === storeItem.id || d.id === storeItem.id));
  const owned = mine.find((d) => d.id === storeItem.id) || mine[0];
  return buybackQuote({ storePrice: storeItem.price, fairPrice: storeItem.fairPrice, basePrice: storeItem.basePrice, paidUnitPrice: owned?.lastPurchaseUnitPrice });
}

export const BUYBACK_REASON = {
  store: "지금 상점가의 70%예요.",
  fair: "제값의 70%예요. 품절이나 이벤트로 잠깐 오른 만큼은 빼고 쳐 줘요.",
  paid: "내가 샀던 값의 70%예요. 이 물건은 값이 올라도 산 값까지만 쳐 줘요.",
  baseline: "처음 값의 70%예요. 이 물건은 값이 올라도 처음 값까지만 쳐 줘요.",
};
