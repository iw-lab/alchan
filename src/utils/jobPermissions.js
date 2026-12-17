// src/utils/jobPermissions.js
// 직업 판정 공용 헬퍼 (클라이언트 표시·UI 게이팅 전용).
//
// ⚠️ 여기 있는 함수는 "보여줄지 말지"만 결정한다. 실제 권한·급여는 서버가 다시 판정한다
//    (functions/jobUtils.js). 클라이언트 판정은 보안 경계가 아니다 — 2026-07-13 교차검증에서
//    학생이 users 문서를 직접 write 해 대통령을 자가임명하던 결함이 확인됐고, 그 뒤로
//    selectedJobIds·appointedJobIds는 rules에서 학생 write가 막혀 있다.
//
// 데이터 규약:
//   selectedJobIds  = 학생이 고른 일반 직업 (saveSelectedJobs callable 경유로만 저장)
//   appointedJobIds = 교사가 지정한 지정 전용 직업 (관리자만 write)

// appointedOnly 플래그가 없는 구버전 직업 문서용 fallback (functions/jobUtils.js와 동일 목록)
// 🔒 court-lock(2026-07-18, codex CRITICAL): 판사·경찰청장 추가(서버 functions/jobUtils.js와 동일 목록 유지).
//   합의금 CF에서 cash 권한을 갖는 역할이라 self-select 시 갈취 가능 → 대통령/국무총리처럼 임명 전용으로 강제.
//   클라 UI(Dashboard RESTRICTED_JOB_TITLES)에서도 학생 self-select 목록에서 제외됨(사용자 결정 2026-07-18).
// 🔒 tax-lock(2026-07-21): 국세청 직원 추가(서버 functions/jobUtils.js와 동일 목록 유지). 주간 세금 징수
//   권한을 갖는 역할이라 self-select 시 전교생 자산 갈취 가능 → 임명 전용으로 강제, Dashboard 자가선택 제외.
export const APPOINTED_FALLBACK_TITLES = ["대통령", "국무총리", "판사", "경찰청장", "국세청 직원", "국세청장", "알찬은행장"];

// 세금 권한(주간 징수·세금정산) 직함 — 학급마다 «국세청 직원»을 «국세청장»으로 바꿔 쓴다(2026-12-17). 둘 다 임명 전용.
export const TAX_CHIEF_TITLES = ["국세청 직원", "국세청장"];

export const isAppointedOnlyJob = (job) =>
  !!job &&
  (job.appointedOnly === true || APPOINTED_FALLBACK_TITLES.includes(job.title));

/** 어떤 형태로 저장돼 있든 문자열 id 배열로 정규화 (구버전 데이터 방어) */
export const toJobIdArray = (raw) => {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.keys(raw)
      : [];
  return arr.filter((id) => typeof id === "string" && id.length > 0);
};

/** 학생이 실제로 가진 직업 id 전체 = 교사 지정 + 본인 선택 (중복 제거) */
export const getEffectiveJobIds = (userDoc) => [
  ...new Set([
    ...toJobIdArray(userDoc?.appointedJobIds),
    ...toJobIdArray(userDoc?.selectedJobIds),
  ]),
];

/**
 * 기소 담당 직함인지 — 학급마다 이름을 바꿔 쓴다(«검찰총장» → «기소청장», 2026-10-29).
 * 이름 하나로 비교하던 때 이름을 바꾸자 기소·기각 버튼이 통째로 사라졌다(2026-11-02).
 */
export const isProsecutorTitle = (title) =>
  typeof title === "string" && /검찰|기소/.test(title);

/** 유효 직업 중 기소 담당 직함이 있는지 — 화면 권한 표시용 */
export const hasProsecutorJob = (userDoc, jobs) => {
  if (!userDoc || !Array.isArray(jobs) || jobs.length === 0) return false;
  const ids = getEffectiveJobIds(userDoc);
  return jobs.some((job) => ids.includes(job.id) && isProsecutorTitle(job.title));
};

/** 유효 직업 중 해당 직함이 있는지 — 화면 권한 표시용 */
export const hasJobTitle = (userDoc, jobs, title) => {
  if (!userDoc || !Array.isArray(jobs) || jobs.length === 0) return false;
  const ids = getEffectiveJobIds(userDoc);
  return jobs.some((job) => ids.includes(job.id) && job.title === title);
};

/**
 * 교사 임명(appointedJobIds)으로만 해당 직함을 가졌는지 — 임명 전용 권력직 UI 게이팅용.
 * hasJobTitle과 달리 selectedJobIds(학생 자가선택)는 무시한다. 서버(jobUtils.js)의
 * appointed-only 판정과 동일한 의미로, 학생이 자가선택한 임명 전용 직업엔 버튼을 노출하지 않는다.
 * ⚠️ 표시용일 뿐, 실제 권한은 서버가 재검증한다.
 */
export const hasAppointedJobTitle = (userDoc, jobs, title) => {
  if (!userDoc || !Array.isArray(jobs) || jobs.length === 0) return false;
  const appointedIds = toJobIdArray(userDoc?.appointedJobIds);
  return jobs.some((job) => appointedIds.includes(job.id) && [].concat(title).includes(job.title));
};

/**
 * 직업으로 할일을 승인할 수 있는 범위 — 화면 표시용(서버 functions/jobUtils.js
 * `taskApproverScope` 와 같은 규칙, 2026-11-14 사용자 결정).
 *   · 임명된 국무총리 → "all"(자기 것만 빼고 전부 — 대통령의 할일 포함)
 *   · 임명된 대통령 → 학급에 국무총리 직업이 있으면 "approverOnly"(국무총리가 올린 할일만),
 *     국무총리 직업이 아예 없으면 "all"(옛 기본 직업엔 국무총리가 없다)
 *   · 그 밖 → null
 * ⚠️ 표시용. 실제 권한은 서버가 승인 트랜잭션 안에서 다시 판정한다.
 */
export const TASK_APPROVER_TITLE = "국무총리";
export const TASK_APPROVER_FALLBACK_TITLE = "대통령";
export const taskApproverScope = (userDoc, jobs) => {
  if (!userDoc || !Array.isArray(jobs) || jobs.length === 0) return null;
  if (hasAppointedJobTitle(userDoc, jobs, TASK_APPROVER_TITLE)) return "all";
  if (!hasAppointedJobTitle(userDoc, jobs, TASK_APPROVER_FALLBACK_TITLE)) return null;
  const classHasApproverJob = jobs.some((j) => j?.title === TASK_APPROVER_TITLE);
  return classHasApproverJob ? "approverOnly" : "all";
};
/** 모든 할일을 승인할 수 있는 학생인지(범위 "all"). */
export const isTaskApproverByJob = (userDoc, jobs) =>
  taskApproverScope(userDoc, jobs) === "all";

// 깜지 등록·낼 깜지를 함께 맡는 임명 전용 직업 — 화면 표시용(서버 kkamjiService MANAGER_TITLES 가 다시 판정)
export const KKAMJI_MANAGER_TITLES = ["대통령", "알찬은행장"];
