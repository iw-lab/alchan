// 🏠 부동산 공용 판정(순수). 매물 문서에는 name 칸이 없는 것이 정상이다 — undefined 를 Firestore 에 쓰면 트랜잭션 전체가 실패한다
//   (2026-05-22~12-30 월세·구매가 매 건 실패한 원인).
const DAY = 24 * 60 * 60 * 1000;
const DORMANT_DAYS = 70; // 방학(최대 약 9주)보다 길게

const propertyLabel = (p, id) => (p && p.name) || `매물 #${(p && p.id) || id}`;

// 입주·배정·구매는 모두 lastRentPayment 를 찍는다. 납부일이 없거나 마지막 납부가 70일 넘게 지난 계약은 자동으로 다시 걷지 않는다 — 몇 달 멈췄다가 예고 없이 돈이 빠지지 않게.
//   선생님이 «월세 징수»를 누르면 lastRentPayment 가 새로 찍혀 그 다음 주부터 다시 자동이다.
const isRentDormant = (lastPaidMs, nowMs) => !Number.isFinite(lastPaidMs) || nowMs - lastPaidMs > DORMANT_DAYS * DAY;

module.exports = { DORMANT_DAYS, propertyLabel, isRentDormant };
