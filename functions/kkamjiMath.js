/**
 * ⛏️ 깜지코인 장부 계산 — 순수 함수(firebase 의존 없음 → 단위 테스트 가능).
 *
 * 장부는 학급마다 문서 하나(kkamji/{classCode})다: 지갑·장터 물건이 한 문서에 있어
 * «지갑 합 + 장터에 걸린 수 = 채굴 − 사용» 이 트랜잭션 하나로 지켜진다.
 * 인출(종이로 돌려줌)하면 지갑에서 빠지고 papersOut 에 쌓인다 — 다시 넣기는 그 장수까지만.
 */
const DEFAULT_PRICE = 1000000; // 깜지 1장 = 국고가 사 주는 값(기본 100만)
const MAX_PRICE = 100000000;
const MAX_SHEETS = 100; // 한 번에 확인·거래하는 최대 장수
const GOV = "government"; // 정부(국고) 지갑 열쇠 — 선생님 uid 대신 고정 열쇠라 선생님이 여럿이어도 하나다
const MAX_DUE = 1000; // 한 학생에게 쌓일 수 있는 «낼 깜지»
const MAX_OFFER_PRICE = 1000000000; // 개인상점 상품 단가 상한과 같다
const MAX_OPEN_OFFERS = 5; // 한 학생이 장터에 동시에 올릴 수 있는 수
const VAT_RATE = 0.1; // 개인상점과 같은 부가세 — 다르면 세금 없는 송금 통로가 된다

const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
const isSheets = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_SHEETS;
const isPrice = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_PRICE;
const isOfferPrice = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_OFFER_PRICE;

/** 저장된 문서 → 정상 범위로 정리한 장부. 문서가 없으면 «꺼짐». */
function readState(data) {
  const d = data || {};
  return {
    enabled: d.enabled === true,
    price: isPrice(d.price) ? d.price : DEFAULT_PRICE,
    wallets: d.wallets || {},
    mined: d.mined || {},
    offers: d.offers || {},
    selfMined: d.selfMined || {}, // 대통령·알찬은행장이 «자기 깜지»를 스스로 등록한 장수(선생님 화면에 표시)
    papersOut: count(d.papersOut), // 인출해서 밖에 나간 종이 깜지(학급 전체) — 종이는 손바뀜이 되므로 학생별로 안 센다
    due: d.due || {}, // 학생별 «낼 깜지» 장수(선생님이 정함 → 학생이 submit 으로 낸다)
  };
}

const walletOf = (state, uid) => count(state.wallets[uid]);
const dueOf = (state, uid) => count(state.due[uid]);
const openOffersOf = (state, uid) => Object.values(state.offers).filter((o) => o.sellerId === uid).length;

/** 벌금을 깜지로 낼 때 필요한 장수와 거스름돈. 벌금은 이미 현금에서 빠졌으므로 깜지 값 전부가 돌아간다. */
function finePlan(fine, price) {
  const sheets = Math.ceil(fine / price);
  return { sheets, credit: sheets * price, change: sheets * price - fine };
}

/** 장터 거래 금액(구매자가 내는 돈 = 판매자 몫 + 부가세). */
function saleAmounts(unitPrice, sheets) {
  const seller = unitPrice * sheets;
  const tax = Math.round(unitPrice * VAT_RATE) * sheets;
  return { seller, tax, total: seller + tax };
}

module.exports = {
  GOV, DEFAULT_PRICE, MAX_PRICE, MAX_SHEETS, MAX_DUE, MAX_OFFER_PRICE, MAX_OPEN_OFFERS, VAT_RATE,
  isSheets, isPrice, isOfferPrice, readState, walletOf, dueOf, openOffersOf, finePlan, saleAmounts,
};
