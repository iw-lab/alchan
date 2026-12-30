// 월세 화면 계산(순수). 규칙 정본은 functions/realEstateRules.js — 요일 기본값·최소 간격은 시험이 대조한다.
import { formatKoreanNumber, getCurrencyUnit } from "./numberFormatter";

export const RENT_DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
export const RECOMMENDED = { basePrice: 12000000, rentPercentage: 10, maxOwned: 2, rentDay: 5 };
export const MIN_GAP_DAYS = 6;
const DAY = 86400000, KST = 9 * 3600000, OPEN = 8.5 * 3600000; // 월세는 08:30

export const money = (n) => `${formatKoreanNumber(Math.round(Number(n) || 0))} ${getCurrencyUnit()}`;
export const rentDayOf = (s) => { const d = Number(s?.rentDay); return Number.isInteger(d) && d >= 1 && d <= 5 ? d : RECOMMENDED.rentDay; };

/** 다음 월세가 걷히는 시각(ms). lastPaidMs 가 가까우면(6일 안) 한 주 건너뛴다. */
export function nextRentMs(rentDay, now, lastPaidMs) {
  const midnight = Math.floor((now + KST) / DAY) * DAY - KST;
  let t = midnight + ((rentDay - new Date(now + KST).getUTCDay() + 7) % 7) * DAY + OPEN;
  if (t <= now) t += 7 * DAY;
  if (Number.isFinite(lastPaidMs) && t - lastPaidMs < MIN_GAP_DAYS * DAY) t += 7 * DAY;
  return t;
}
export const rentDateText = (ms) => { const d = new Date(ms + KST); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${RENT_DAY_NAMES[d.getUTCDay()]}요일`; };
export const kstDate = (ms) => new Date(ms + KST).toISOString().slice(0, 10);
/** 70일 넘게 멈춘 계약 — 선생님이 «월세 걷기»를 눌러야 다시 시작한다(서버 isRentDormant 와 같다). */
export const isPaused = (lastPaidMs, now) => !Number.isFinite(lastPaidMs) || now - lastPaidMs > 70 * DAY;
export const arrearsOf = (p) => (p?.rentArrears && p.rentArrears.tenantId === p.tenantId ? Number(p.rentArrears.amount) || 0 : 0);
export const inboxTotal = (userDoc) => Math.max(0, Math.floor(Number(userDoc?.rentInbox?.total) || 0));
