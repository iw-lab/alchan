// 💰 국고 되팔기 단가(순수). 화면 안내(src/utils/buyback.js)와 같은 식이어야 한다 —
//   2026-12-31: 서버만 «낸 값 상한»을 쓰고 화면은 «지금 상점가 70%»로 안내해, 1,990만이라 보고 팔면 115만이 들어왔다.
//   두 파일이 같은 답을 내는지는 src/test/functions/buyback.test.js 가 돌려 본다.
const TREASURY_BUYBACK_RATIO = 0.7;
const positive = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/**
 * 싸게 사서 물가가 오른 뒤 되파는 것은 장사로 허용한다(2026-12-31 사용자 결정) — 산 값은 따지지 않고 min(지금 상점가, 제값)의 70%.
 * 제값(fairPrice) = 선생님이 정한 값 + 금요일 자동 물가. 품절 인상(+10%)은 안 들어간다 — 넣으면 싹쓸이로 값을 스스로 올려
 *   국고에서 끝없이 돈을 빼 간다(130개 사면 하루 3.4배). 제값이 없는 물건(가격 변동 제외 등)은 품절 인상을 가려낼 수 없어 종전대로 낸 값·물가 기준선까지만.
 * @return {{unitPrice: number, basisPrice: number, basis: "store"|"fair"|"paid"|"baseline"}|null} 상점가가 이상하면 null
 */
function buybackQuote({ storePrice, fairPrice, basePrice, paidUnitPrice }) {
  const store = positive(storePrice);
  if (!store) return null;
  const fair = positive(fairPrice), paid = positive(paidUnitPrice);
  const cap = fair || paid || positive(basePrice);
  const lower = cap !== null && cap < store;
  const basisPrice = lower ? cap : store;
  const basis = !lower ? "store" : fair ? "fair" : paid ? "paid" : "baseline";
  return { unitPrice: Math.max(1, Math.round(basisPrice * TREASURY_BUYBACK_RATIO)), basisPrice, basis };
}

module.exports = { TREASURY_BUYBACK_RATIO, buybackQuote };
