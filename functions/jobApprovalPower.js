/**
 * 직업 신청(jobApplications)을 누가 허가·거절할 수 있는가 — 단일 진실원.
 *
 * 원래는 교사만 할 수 있었다(직업 수가 주급을 정한다). 2026-12-01 사용자
 * «대통령 직업 승인 가능하도록 수정해줘» — **교사가 임명한 대통령**에게 연다.
 *
 * 대통령에게 열리는 것은 «남의 · 일반 직업» 신청뿐이다.
 *   · 지정 전용 직업(대통령·국무총리·판사·경찰청장·국세청 직원, appointedOnly)은
 *     남의 자산을 움직이는 권력직이라 여전히 선생님만 준다(거절도 선생님만 — 대통령이
 *     경쟁자의 청문회 신청을 지워 버리지 못하게).
 *   · 자기 신청은 누구도 스스로 처리하지 못한다.
 *   · 신청자가 대통령이면(대통령이 둘 이상인 학급) 선생님만 — 서로 허가해 주급을 올리는 담합 차단.
 *   · 위임(delegatedPermissions)만 받은 학생은 대상이 아니다 — 이 함수에 위임 인자가 없다.
 *
 * 닫힌 쪽이 기본이다: isPresident 가 정확히 true, appointedJob·applicantIsPresident 가 정확히 false 일 때만 연다
 * (직업 문서를 못 읽어 성격을 모르면 대통령은 못 건드린다).
 *
 * @param {{isAdmin:boolean, isPresident:boolean, appointedJob:boolean, isSelf:boolean, applicantIsPresident:boolean}} p
 *   applicantIsPresident = 신청자가 지금 임명된 대통령인가(신청자 문서가 없으면 undefined)
 *   appointedJob = 방금 트랜잭션 안에서 읽은 직업 문서가 지정 전용인가(문서가 없으면 undefined)
 * @return {{ok:boolean, reason:string}}
 */
function canProcessJobApplication({ isAdmin, isPresident, appointedJob, isSelf, applicantIsPresident }) {
  if (isSelf) return { ok: false, reason: "본인의 신청은 처리할 수 없습니다." };
  if (isAdmin === true) return { ok: true, reason: "" };
  if (isPresident !== true) {
    return { ok: false, reason: "직업 승인 권한이 없습니다. 화면을 새로 고쳐 주세요." };
  }
  if (applicantIsPresident !== false) {
    return { ok: false, reason: "대통령의 신청은 선생님만 처리할 수 있습니다." };
  }
  if (appointedJob !== false) {
    return { ok: false, reason: "이 직업은 선생님만 허가하거나 거절할 수 있습니다." };
  }
  return { ok: true, reason: "" };
}

const JOB_APPROVER_TITLE = "대통령";

module.exports = { canProcessJobApplication, JOB_APPROVER_TITLE };
