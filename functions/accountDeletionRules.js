// 계정 완전 삭제의 판정만(순수 함수) — 되돌릴 수 없는 삭제라 «불명확하면 막는다».
const MAX_TARGETS = 100;
const FRESH_LOGIN_SEC = 300; // 본인 탈퇴는 비밀번호를 다시 넣은 지 5분 안에만

/**
 * 지우면 안 되는 까닭. 지워도 되면 빈 문자열.
 * @param {{uid: string, classCode: string}} caller 부른 선생님
 * @param {string} targetUid 대상
 * @param {object|null} target 대상 users 문서(없으면 null)
 * @return {string} 까닭
 */
function blockReason(caller, targetUid, target) {
  if (targetUid === caller.uid) return "자기 자신은 여기서 지울 수 없습니다.";
  if (!target) return "학생 정보를 찾을 수 없습니다.";
  if (target.isAdmin === true || target.isTeacher === true || target.isSuperAdmin === true) return "선생님·관리자 계정은 지울 수 없습니다.";
  if (!caller.classCode || caller.classCode === "미지정" || target.classCode !== caller.classCode) return "우리 학급 학생이 아닙니다.";
  return "";
}

/**
 * @param {number|undefined} authTimeSec 토큰의 auth_time(초)
 * @param {number} nowMs 지금(ms)
 * @return {boolean} 방금 비밀번호를 확인했는가
 */
function isFreshLogin(authTimeSec, nowMs) {
  return Number.isFinite(authTimeSec) && nowMs / 1000 - authTimeSec <= FRESH_LOGIN_SEC;
}

/**
 * 본인 탈퇴는 선생님 계정만. 학생이 스스로 지우고 다시 만들면 하루 한도(보상·뽑기)가 전부 처음으로 돌아가
 * 무제한으로 돈을 벌 수 있다 — 그래서 firestore.rules 도 학생 자가삭제를 막는다(2026-07 결정). 화면 조건과 같다.
 * @param {object} userData 부른 사람의 users 문서
 * @return {boolean} 되는가
 */
function canDeleteSelf(userData) {
  return userData?.isAdmin === true || userData?.isTeacher === true || userData?.isSuperAdmin === true;
}

module.exports = { MAX_TARGETS, FRESH_LOGIN_SEC, blockReason, canDeleteSelf, isFreshLogin };
