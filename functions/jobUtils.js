/**
 * 직업(jobs) 판정 공용 헬퍼 — 서버가 유일한 진실원.
 *
 * 배경(2026-07-13 FULL 교차검증):
 *   학생은 자기 users 문서를 직접 write 할 수 있어서, 클라이언트의 "지정 전용 직업 제외"
 *   필터는 보안 경계가 아니었다(devtools로 우회 가능). 실제로 selectedJobIds에 대통령
 *   직업 id를 넣으면 주급 보너스·할일 승인 권한까지 자가 획득됐다.
 *
 * 해결(B안):
 *   - appointedJobIds = 교사가 지정한 직업(지정 전용). rules상 관리자만 write.
 *   - selectedJobIds  = 학생이 고른 직업. saveSelectedJobs callable 경유로만 write.
 *   서버는 저장값을 신뢰하지 않고 매번 아래 규칙으로 재검증한다:
 *     · 존재하지 않는 직업 id(유령) 무시
 *     · 중복 id 제거 (중복으로 상한·보너스를 부풀리던 결함 차단)
 *     · selectedJobIds에 섞인 지정 전용 직업은 무효 (자가임명 차단)
 *     · appointedJobIds에 섞인 일반 직업은 무효 (경로 오염 차단)
 */

// ⚠️ 기본값을 이 파일에서 다시 적지 않는다. 급여 상수의 정본은 salaryUtils.SALARY 하나이고,
//    클라이언트(src/utils/salaryCalculator.js)와의 동기화도 이미 테스트로 묶여 있다
//    (src/test/utils/salaryConstantsSync.test.js). 여기에 5 를 또 적으면 그게 세 번째 사본이다.
const { SALARY } = require("./salaryUtils");

// appointedOnly 플래그가 없는 구버전 직업 문서용 fallback (클라 Dashboard.js와 동일 목록 유지)
// 🔒 court-lock(2026-07-18, codex CRITICAL): 판사·경찰청장 추가. 이 역할들은 합의금 CF
//   (processTrialSettlement·processCourtSettlement·processSettlement)에서 cash 이동 권한을 가지는데,
//   appointedOnly가 아니면 학생이 saveSelectedJobs로 스스로 선택→hasJobTitle 통과→피해자 자산 갈취가 가능했다.
//   대통령/국무총리와 동일하게 '임명 전용'으로 강제 — self-select 인스턴스는 resolveStudentJobs에서 무효화되고
//   교사가 appointedJobIds로 임명한 경우에만 유효(사용자 결정 2026-07-18).
// 🔒 tax-lock(2026-07-21, 사용자 결정): 국세청 직원 추가. collectWeeklyTaxesByOfficer CF에서
//   전교생 자산을 차감하는 주간 세금 징수 권한을 갖는데, 임명 전용이 아니면 학생이 saveSelectedJobs로
//   스스로 국세청 직원을 선택→hasJobTitle 통과→전교생 자산 갈취(반복 징수)가 가능하다. 판사·경찰청장과
//   동일하게 교사 appointedJobIds 임명자만 유효.
const APPOINTED_FALLBACK_TITLES = ["대통령", "국무총리", "판사", "경찰청장", "국세청 직원", "국세청장", "알찬은행장"];
// 세금 권한(주간 징수·세금정산) 직함 — 학급마다 «국세청 직원»을 «국세청장»으로 바꿔 쓴다(2026-12-17). 둘 다 임명 전용.
const TAX_CHIEF_TITLES = ["국세청 직원", "국세청장"];

const isAppointedJob = (jobData) =>
  !!jobData &&
  (jobData.appointedOnly === true ||
    APPOINTED_FALLBACK_TITLES.includes(jobData.title));

/** 어떤 형태로 저장돼 있든 문자열 id 배열로 정규화 (구버전 데이터·타입 오염 방어) */
const toJobIdArray = (raw) => {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.keys(raw)
      : [];
  return arr.filter((id) => typeof id === "string" && id.length > 0);
};

const dedupe = (ids) => [...new Set(ids)];

/** jobs 스냅샷 → Map<jobId, jobData> (해당 classCode 직업만) */
const buildJobMap = (jobsSnap) => {
  const map = new Map();
  jobsSnap.forEach((doc) => map.set(doc.id, doc.data()));
  return map;
};

/**
 * 학생의 유효 직업을 재계산한다. 저장값이 오염돼 있어도 여기서 전부 걸러진다.
 *
 * 개수 상한은 '지정 + 선택 합계'에 적용한다(기존 경제와 동일 — 대통령도 슬롯을 차지했다).
 * 교사 지정 직업이 우선 슬롯을 갖고, 남는 슬롯만큼만 학생 선택 직업이 인정된다.
 *
 * @param {object} userData users 문서 데이터
 * @param {Map<string, object>} jobMap 같은 학급 직업 맵
 * @param {number} maxJobsPerStudent 직업 개수 상한(지정 + 선택 합계 기준)
 * @returns {{selected: string[], appointed: string[], all: string[]}}
 */
const resolveStudentJobs = (userData, jobMap, maxJobsPerStudent) => {
  // 호출부가 이미 clampMaxJobs 를 거친 값을 넘기지만, 직접 호출(테스트·미래의 새 경로)에
  // 대비한 폴백이다. 여기에 5 를 리터럴로 적으면 정본이 또 하나 생긴다(2026-08-20 codex NIT).
  const cap =
    Number.isInteger(maxJobsPerStudent) && maxJobsPerStudent >= 1
      ? maxJobsPerStudent
      : SALARY.DEFAULT_MAX_JOBS;

  const appointed = dedupe(toJobIdArray(userData?.appointedJobIds)).filter(
    (id) => jobMap.has(id) && isAppointedJob(jobMap.get(id)),
  );

  // 지정 직업이 슬롯을 먼저 차지하고, 남은 슬롯만큼만 학생 선택분을 인정
  const remainingSlots = Math.max(0, cap - appointed.length);
  const selected = dedupe(toJobIdArray(userData?.selectedJobIds))
    .filter((id) => jobMap.has(id) && !isAppointedJob(jobMap.get(id)))
    .slice(0, remainingSlots);

  return { selected, appointed, all: [...appointed, ...selected] };
};

/**
 * 유효 직업 중 해당 직함(title)을 가진 직업이 있는지 — 권한 판정용.
 *
 * ⚠️ 권한 판정에는 개수 상한을 적용하지 않는다. 상한은 급여(farming 방지) 장치이지
 *    권한 장치가 아니며, 상한 때문에 잘린 직업의 권한을 부당하게 거부하면 안 된다
 *    (예: 교사가 상한을 6으로 올린 학급에서 6번째로 고른 경찰청장).
 *    자가임명 차단은 상한이 아니라 appointedJobIds 분리 + rules가 담당한다.
 */
const hasJobTitle = (userData, jobMap, title) => {
  const appointed = dedupe(toJobIdArray(userData?.appointedJobIds)).filter(
    (id) => jobMap.has(id) && isAppointedJob(jobMap.get(id)),
  );
  const selected = dedupe(toJobIdArray(userData?.selectedJobIds)).filter(
    (id) => jobMap.has(id) && !isAppointedJob(jobMap.get(id)),
  );
  return [...appointed, ...selected].some(
    (id) => [].concat(title).includes(jobMap.get(id)?.title), // 직함 하나 또는 여럿
  );
};

/**
 * 직업 개수 상한을 안전한 범위로 조인다.
 *
 * 왜 함수로 뽑았나: 이 다섯 줄이 **네 곳에 복붙**돼 있었다(주급 배치·주급 스케줄러·
 * saveSelectedJobs·processJobApplication). 이 저장소는 정확히 이 실패모드로
 * 주급 과다지급 사고를 낸 적이 있고(salaryUtils.js 헤더 주석 참고), 그래서 급여 공식은
 * 순수 함수로 봉인해 뒀다. 상한도 급여를 정하는 값이니 같은 대접을 한다.
 *
 * 하한 1·상한 20 클램프는 **설정 문서가 변조돼도 급여 캡이 무력화되지 않게** 하는 방어다.
 *
 * @param {*} raw settings 문서의 maxJobsPerStudent 원값
 * @return {number} 1~20 사이의 정수
 */
const clampMaxJobs = (raw) =>
  Number.isInteger(raw) && raw >= 1 ? Math.min(20, raw) : SALARY.DEFAULT_MAX_JOBS;

/**
 * 직업으로 할일을 승인할 수 있는 범위 — 호출부 processTaskApproval 주석 참고.
 *   · 임명된 국무총리 → "all"(자기 것만 빼고 전부. 대통령의 할일도 국무총리가 승인한다)
 *   · 임명된 대통령 → 학급에 국무총리 직업이 있으면 "approverOnly"(국무총리가 올린 할일만),
 *     국무총리 직업이 아예 없으면 "all"(옛 기본 직업 8종에는 국무총리가 없다)
 *   · 그 밖 → null
 * 2026-11-14 사용자 결정: «대통령 할일은 국무총리가, 국무총리 할일은 대통령이. 둘 다 없으면 선생님».
 */
const TASK_APPROVER_TITLE = "국무총리";
const TASK_APPROVER_FALLBACK_TITLE = "대통령";
const taskApproverScope = (userData, jobMap) => {
  if (hasJobTitle(userData, jobMap, TASK_APPROVER_TITLE)) return "all";
  if (!hasJobTitle(userData, jobMap, TASK_APPROVER_FALLBACK_TITLE)) return null;
  const classHasApproverJob = [...jobMap.values()].some(
    (j) => j?.title === TASK_APPROVER_TITLE,
  );
  return classHasApproverJob ? "approverOnly" : "all";
};
/** 모든 할일을 승인할 수 있는 학생인지(범위 "all"). */
const isTaskApproverByJob = (userData, jobMap) =>
  taskApproverScope(userData, jobMap) === "all";

module.exports = {
  TASK_APPROVER_TITLE,
  TASK_APPROVER_FALLBACK_TITLE,
  isTaskApproverByJob,
  taskApproverScope,
  APPOINTED_FALLBACK_TITLES,
  TAX_CHIEF_TITLES,
  isAppointedJob,
  toJobIdArray,
  buildJobMap,
  resolveStudentJobs,
  hasJobTitle,
  clampMaxJobs,
};
