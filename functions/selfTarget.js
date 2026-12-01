/**
 * 돈 보내기·가져오기(adminCashAction)에서 «자기 자신 대상»을 막을지 — 단일 진실원.
 *
 * 교사가 아닌데 권한이 있는 학생(위임·대통령)은 원래 자기 자신을 대상으로 삼지 못했다
 * (자기 돈을 스스로 찍어내거나 지우는 길). 2026-12-01 사용자 «대통령이 자기 자신에게
 * 스스로 돈을 보낼 수 있게 해줘» — **교사가 임명한 대통령의 보내기(send)만** 연다.
 *
 * 그대로 막히는 것:
 *   · 위임만 받은 학생이 자기에게 보내기
 *   · 대통령·위임 학생이 자기 돈을 가져오기·없애기
 * 교사는 이 판정에 걸리지 않는다(종전대로 자기 자신도 고를 수 있다).
 *
 * 닫힌 쪽이 기본이다: byJob 이 정확히 true, action 이 정확히 "send" 일 때만 연다.
 *
 * @param {{isDelegated:boolean, byJob:boolean, action:string, targetId:string, uid:string}} p
 * @return {boolean} true 면 이 대상을 건너뛴다
 */
function isSelfTargetBlocked({ isDelegated, byJob, action, targetId, uid }) {
  if (!isDelegated) return false;
  if (targetId !== uid) return false;
  return !(byJob === true && action === "send");
}

module.exports = { isSelfTargetBlocked };
