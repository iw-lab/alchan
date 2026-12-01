/**
 * 직업 신청(jobApplications)을 누가 허가·거절할 수 있는가 — 단일 진실원.
 *
 * 원래는 교사만 할 수 있었다(직업 수가 주급을 정한다).
 *   · 2026-12-01 사용자 «대통령 직업 승인 가능하도록 수정해줘» — **교사가 임명한 대통령**에게 연다.
 *   · 같은 날 «대통령이 권한 직업까지 승인하게 해줘. 그리고 기능을 끄고 켤 수 있도록» —
 *     학급 교사가 범위를 고른다(classSettings/{학급}/settings/jobApproval.presidentScope):
 *       "off"     대통령은 못 한다
 *       "general" 일반 직업만 (설정 문서가 없는 학급의 기본 = 첫 배포 때의 동작)
 *       "all"     권한 직업(국무총리·판사·경찰청장·국세청 직원 등 지정 전용)까지
 *     기본을 "all" 로 두지 않는 까닭: 이 앱은 여러 선생님이 쓴다 — 스위치를 본 적 없는 학급에서
 *     대통령이 갑자기 판사·국세청 직원을 앉힐 수 있게 되면 안 된다(수정 전 교차검증 3계열 일치).
 *
 * 범위와 상관없이 대통령에게 막히는 것:
 *   · 자기 신청(누구도 스스로 처리하지 못한다)
 *   · «대통령» 자리 신청 — 승인권자를 대통령이 스스로 늘리면 선생님의 해임을 서로 되돌릴 수 있다
 *     (A 가 B 를 대통령으로 → 선생님이 A 해임 → B 가 A 를 다시 대통령으로). 승인권자는 선생님만 정한다.
 *   · 신청자가 대통령인 신청 — 대통령이 둘 이상일 때 서로 허가해 주급·권한을 올리는 담합 차단
 *   · 직업 문서가 없는 신청(삭제·다른 학급) — 무엇을 주는지 모르면 못 건드린다
 * 위임(delegatedPermissions)만 받은 학생은 대상이 아니다 — 이 함수에 위임 인자가 없다.
 *
 * 닫힌 쪽이 기본이다: 값이 «정확히» 기대한 것일 때만 연다(빠짐·이상한 값은 전부 거부).
 *
 * @param {{isAdmin:boolean, isPresident:boolean, presidentScope:string, appointedJob:boolean,
 *          jobIsApproverTitle:boolean, isSelf:boolean, applicantIsPresident:boolean}} p
 *   presidentScope = presidentScopeOf(설정 문서)
 *   appointedJob = 방금 트랜잭션 안에서 읽은 직업 문서가 지정 전용인가(문서가 없으면 undefined)
 *   jobIsApproverTitle = 그 직업이 «대통령» 자리인가(문서가 없으면 undefined)
 *   applicantIsPresident = 신청자가 지금 이 학급의 임명된 대통령인가(모르면 undefined)
 * @return {{ok:boolean, reason:string}}
 */
function canProcessJobApplication({
  isAdmin, isPresident, presidentScope, appointedJob, jobIsApproverTitle, isSelf, applicantIsPresident,
}) {
  if (isSelf) return { ok: false, reason: "본인의 신청은 처리할 수 없습니다." };
  if (isAdmin === true) return { ok: true, reason: "" };
  if (isPresident !== true) {
    return { ok: false, reason: "직업 승인 권한이 없습니다. 화면을 새로 고쳐 주세요." };
  }
  if (presidentScope !== "general" && presidentScope !== "all") {
    return { ok: false, reason: "선생님이 대통령 직업 승인을 꺼 두었습니다." };
  }
  if (applicantIsPresident !== false) {
    return { ok: false, reason: "대통령의 신청은 선생님만 처리할 수 있습니다." };
  }
  if ((appointedJob !== true && appointedJob !== false) || (jobIsApproverTitle !== true && jobIsApproverTitle !== false)) {
    return { ok: false, reason: "지워진 직업의 신청은 선생님만 정리할 수 있습니다." };
  }
  if (jobIsApproverTitle === true) {
    return { ok: false, reason: "대통령 자리는 선생님만 허가하거나 거절할 수 있습니다." };
  }
  if (appointedJob === true && presidentScope !== "all") {
    return { ok: false, reason: "권한이 붙는 직업은 선생님만 처리할 수 있습니다. (선생님이 «권한 직업까지»로 바꾸면 대통령도 할 수 있어요)" };
  }
  return { ok: true, reason: "" };
}

const PRESIDENT_SCOPES = ["off", "general", "all"];

/**
 * 학급 설정 문서 → 대통령의 직업 승인 범위.
 *   · 문서가 없으면 "general"(스위치를 만든 적 없는 학급 = 2026-12-01 첫 배포 때의 동작 그대로)
 *   · presidentScope 가 세 값 중 하나면 그 값, 그 밖(빠짐·이상한 값)은 "off"
 * @param {object|null|undefined} settingData 문서 데이터(없으면 null/undefined)
 * @return {"off"|"general"|"all"}
 */
function presidentScopeOf(settingData) {
  if (settingData === undefined || settingData === null) return "general";
  return PRESIDENT_SCOPES.includes(settingData.presidentScope) ? settingData.presidentScope : "off";
}

const JOB_APPROVER_TITLE = "대통령";
const JOB_APPROVAL_SETTING_ID = "jobApproval";
// 한 사람의 임명 직업이 이보다 많으면(비정상) 대통령 여부를 다 못 잰다 → 대통령은 처리 못 한다.
const MAX_APPOINTED_READS = 40;

module.exports = {
  canProcessJobApplication,
  presidentScopeOf,
  PRESIDENT_SCOPES,
  JOB_APPROVER_TITLE,
  JOB_APPROVAL_SETTING_ID,
  MAX_APPOINTED_READS,
};
