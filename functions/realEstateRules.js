// 🏠 부동산 공용 판정(순수). 매물 문서에는 name 칸이 없는 것이 정상이다 — undefined 를 Firestore 에 쓰면 트랜잭션 전체가 실패한다
//   (2026-05-22~12-30 월세·구매가 매 건 실패한 원인).
const DAY = 24 * 60 * 60 * 1000;
const DORMANT_DAYS = 70; // 방학(최대 약 9주)보다 길게

const propertyLabel = (p, id) => (p && p.name) || `매물 #${(p && p.id) || id}`;

// 입주·배정·구매는 모두 lastRentPayment 를 찍는다. 납부일이 없거나 마지막 납부가 70일 넘게 지난 계약은 자동으로 다시 걷지 않는다 — 몇 달 멈췄다가 예고 없이 돈이 빠지지 않게.
//   선생님이 «월세 징수»를 누르면 lastRentPayment 가 새로 찍혀 그 다음 주부터 다시 자동이다.
const isRentDormant = (lastPaidMs, nowMs) => !Number.isFinite(lastPaidMs) || nowMs - lastPaidMs > DORMANT_DAYS * DAY;

// 기본 세팅(2026-12-30 사용자 결정): 1,200만 · 주 10% · 한 사람 2채 · 금요일. 화면 기본값(RealEstateRegistry DEFAULT_SETTINGS)과 같아야 한다.
const DEFAULT_RENT_PERCENT = 10;
const DEFAULT_RENT_DAY = 5;
const MIN_GAP_DAYS = 6; // 월요일에 직접 걷고 금요일에 또 걷히지 않게 — 방금 낸 학생(입주 첫 월세·수동 징수·요일 변경)에게 또 걷지 않는다
const MAX_ARREARS_WEEKS = 4;

/** 월세 요일(1=월 … 5=금). 없거나 이상하면 금요일. */
const rentDayOf = (settings) => {
  const d = Number(settings && settings.rentDay);
  return Number.isInteger(d) && d >= 1 && d <= 5 ? d : DEFAULT_RENT_DAY;
};

const paidRecently = (lastPaidMs, nowMs) => Number.isFinite(lastPaidMs) && nowMs - lastPaidMs < MIN_GAP_DAYS * DAY;

/**
 * 이번에 얼마를 걷나. 현금은 0 아래로 내리지 않고 모자란 만큼은 «밀린 월세»로 남긴다(최대 4주치).
 * @return {{paid: number, arrears: number, due: number}}
 */
function splitRent({ rent, arrears = 0, cash }) {
  if (!Number.isFinite(rent) || rent < 0) throw new Error(`월세 값이 숫자가 아님: ${rent}`);
  const due = Math.floor(rent) + Math.max(0, Math.floor(Number(arrears) || 0));
  const paid = Math.min(due, Math.max(0, Math.floor(Number(cash) || 0)));
  return { due, paid, arrears: Math.min(due - paid, Math.floor(rent) * MAX_ARREARS_WEEKS) };
}

/** 밀린 월세는 그 세입자 것일 때만 센다(이사 오면 앞사람 빚을 물려받지 않는다). */
const arrearsOf = (p) => (p && p.rentArrears && p.rentArrears.tenantId === p.tenantId ? Number(p.rentArrears.amount) || 0 : 0);

/** 더 살 수 있나. 설정에 maxOwned 가 없는 예전 학급은 제한이 없다. */
const ownLimitReached = (settings, ownedCount) => {
  const max = Number(settings && settings.maxOwned);
  return Number.isFinite(max) && max > 0 && ownedCount >= max;
};

/**
 * 집을 살 때 누가 사나: 세입자가 있으면 그대로 살고(산 학생은 집주인), 빈집이면 사는 곳이 없는 학생만 들어간다.
 * @return {"keepTenant"|"moveIn"|"leaveEmpty"}
 */
function occupancyAfterPurchase({ tenantId, buyerId, buyerLivesElsewhere }) {
  if (tenantId === buyerId) return "moveIn";
  if (tenantId) return "keepTenant";
  return buyerLivesElsewhere ? "leaveEmpty" : "moveIn";
}

module.exports = {
  DORMANT_DAYS, DEFAULT_RENT_PERCENT, DEFAULT_RENT_DAY, MIN_GAP_DAYS, MAX_ARREARS_WEEKS,
  propertyLabel, isRentDormant, rentDayOf, paidRecently, splitRent, arrearsOf, ownLimitReached, occupancyAfterPurchase,
};
