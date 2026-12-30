/**
 * hourlySchedulerV2 한 틱이 무엇을 할지 — 시각만 보고 정하는 순수 함수(시험용으로 분리).
 *
 * 2026-12-08 예약 작업 합치기: 주간 경제(월·금 08:30)와 월간 배당(09:00)이 따로 갖던
 * Cloud Scheduler job 을 없애고, hourlySchedulerV2 를 "0,30 * * * *"(KST)로 돌리며 여기서 가른다.
 *   - :30 틱(분 ≥ 30) → 월·금 8시면 주간 경제, 그 밖엔 아무것도 안 한다.
 *   - :00 틱(분 < 30) → 종전 매시간 일 + 9시면서 «1~7일이거나 금요일»이면 배당 시도.
 *
 * ⚠️ 배당 조건이 «첫 금요일»이 아닌 이유(2026-12-08 실측): 옛 크론 "0 9 1-7 * 5" 는 날짜·요일을 둘 다 정하면
 *    «그리고»가 아니라 «또는»으로 도는 유닉스 크론 규칙이라 1~7일 매일 + 매주 금요일에 돌았다. 월 1회는
 *    dividendService 의 기간 잠금(monthKey)이 막아서, 실제 지급은 **매월 1일 09:00**(12월 = 12/1 화 09:00:10 완료)이었다.
 *    학생이 겪어 온 날짜를 바꾸지 않으려고 같은 발사 집합을 그대로 옮긴다. 지급일을 «첫 금요일»로 바꾸려면 따로 정할 일.
 * 분을 «정확히 0/30»이 아니라 «30 미만/이상»으로 가르는 이유: 함수가 늦게 깨어나 :31 에 시작해도 놓치지 않게.
 * @param {number} nowMs  Date.now()
 */
function scheduleTickPlan(nowMs) {
  const kst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const minute = kst.getUTCMinutes();
  const hour = kst.getUTCHours();
  const day = kst.getUTCDay(); // 0=일 … 5=금
  const halfTick = minute >= 30;
  return {
    halfTick,
    hour,
    day,
    weeklyEconomy: halfTick && hour === 8 && (day === 1 || day === 5),
    // 월세 요일은 학급이 정한다(예고 때문에 매일). 금요일은 주간 경제가 세금 다음에 함께 한다.
    rentTick: halfTick && hour === 8 && day !== 5,
    monthlyDividend: !halfTick && hour === 9 && (kst.getUTCDate() <= 7 || day === 5),
  };
}

module.exports = { scheduleTickPlan };
