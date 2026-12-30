// 개인정보처리방침 다음 판 — 고지 띠·처리방침 화면·실명 명단이 같은 날짜를 쓴다.
// ⚠️ firestore.rules 의 teacherRosters 도 같은 밀리초를 들고 있다(시험이 대조한다).
export const NEXT_POLICY = {
  version: "2027-02-01",
  label: "2027년 2월 1일",
  ms: Date.parse("2027-02-01T00:00:00+09:00"), // 1801407600000
};
export const isNextPolicyOn = (now = Date.now()) => now >= NEXT_POLICY.ms;
