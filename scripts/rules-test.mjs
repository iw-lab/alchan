#!/usr/bin/env node
/**
 * firestore.rules 거부 테스트 (Firestore Rules `:test` REST API)
 *
 * 왜 이 방식인가:
 *   표준 방법인 @firebase/rules-unit-testing 은 Firestore 에뮬레이터(=Java 런타임)를 요구하는데
 *   이 개발기에는 Java가 없다. Rules `:test` API 는 Google 서버에서 rules 를 평가하므로
 *   에뮬레이터 없이 동일한 판정을 얻는다(2026-06-12 "함께구매 권한 오류" 원격 진단에서 검증된 경로).
 *
 * ⚠️ 형식 함정 (2026-08-03 실측):
 *   resource 는 Firestore 의 타입付 필드(`{fields:{cash:{integerValue:"0"}}}`)가 아니라
 *   평문 `{__name__: path, data: {...}}` 다. 그리고 **최상위 `resource`(기존 문서)** 와
 *   **`request.resource`(쓰려는 문서)** 는 별개 필드다. 최상위 resource 를 빠뜨리면
 *   `resource.data.*` 가 비어 규칙이 전부 거부로 떨어지고 — DENY 케이스만 있으면
 *   "봉인이 잘 되어 있다"는 착시가 된다. 그래서 이 스위트는 ALLOW 카나리아를 반드시 포함한다.
 *   ALLOW 카나리아가 깨지면 봉인이 아니라 **하네스**를 먼저 의심할 것.
 *
 * 실행: npm run test:rules   (firebase CLI 로그인 필요, 네트워크 필요 → CI 제외)
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT = JSON.parse(readFileSync(join(ROOT, ".firebaserc"), "utf8")).projects.default;
const DB = "/databases/(default)/documents";
const NOW = "2026-08-03T00:00:00Z";

// ────────────────────────────────────────────────────────────
// 인증 — firebase CLI 의 refresh token 을 access token 으로 교환한다.
// OAuth 클라이언트 상수는 리포에 박지 않고 설치된 firebase-tools 에서 런타임에 읽는다
// (하드코딩하면 공개 상수여도 시크릿 스캐너가 잡는다).
// ────────────────────────────────────────────────────────────
async function accessToken() {
  const require = createRequire(import.meta.url);
  const gRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
  const api = require(join(gRoot, "firebase-tools/lib/api.js"));
  const storePath = join(homedir(), ".config/configstore/firebase-tools.json");
  const store = JSON.parse(readFileSync(storePath, "utf8"));
  if (!store.tokens?.refresh_token) throw new Error("firebase CLI 로그인이 없습니다: firebase login");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: store.tokens.refresh_token,
      client_id: api.clientId(),
      client_secret: api.clientSecret(),
      grant_type: "refresh_token",
    }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error(`토큰 갱신 실패: ${j.error_description || j.error || "unknown"}`);
  return j.access_token;
}

// ────────────────────────────────────────────────────────────
// 배우 — user 문서는 get()/exists() 목으로 주입한다.
// 학생 토큰의 claims 를 비워두는 건 의도적이다: *Fast 헬퍼의 클레임 단락을 건너뛰고
// 문서 기반 헬퍼(쓰기 규칙이 실제로 쓰는 경로)를 평가하게 만든다.
// ────────────────────────────────────────────────────────────
const DOCS = {
  stu1: { name: "학생1", classCode: "C1", cash: 1000, coupons: 5 },
  stu2: { name: "학생2", classCode: "C1", cash: 500, coupons: 0 },
  farStu: { name: "타학급학생", classCode: "C2", cash: 500, coupons: 0 },
  tch1: { name: "교사1", classCode: "C1", cash: 0, coupons: 0, isAdmin: true, isApproved: true },
  sup1: { name: "슈퍼", classCode: "C1", cash: 0, coupons: 0, isSuperAdmin: true },
  tchNoClass: { name: "학급없는교사", classCode: "", cash: 0, coupons: 0, isAdmin: true, isApproved: true },
  // 알찬광장은 **학급을 가로지르는** 공간이라, 타 학급 교사가 읽을 수 있어야 정상이다.
  tch2: { name: "교사2", classCode: "C2", cash: 0, coupons: 0, isAdmin: true, isApproved: true },
  // 자가가입 직후(미승인) 교사 — isAdmin() 이 isApproved 를 포함하는지 확인하는 카나리아.
  tchPending: { name: "미승인교사", classCode: "C1", cash: 0, coupons: 0, isAdmin: true, isApproved: false },
  // 국회·대통령실 — 교사가 임명한 대통령 / 스스로 고른(임명 아님) 대통령
  pres1: { name: "대통령", classCode: "C1", cash: 0, coupons: 0, appointedJobIds: ["jobPres"] },
  selfPres: { name: "자칭대통령", classCode: "C1", cash: 0, coupons: 0, selectedJobIds: ["jobPres"] },
};

/** uid 들의 user 문서를 get()/exists() 목으로 만든다. */
// ghost = user 문서가 없는 인증 계정(getUserClassCode() 가 '' 를 돌려주는 경로 재현)
const GHOSTS = new Set(["ghost"]);
const mocks = (...uids) =>
  uids.flatMap((uid) => [
    {
      function: "get",
      args: [{ exactValue: `${DB}/users/${uid}` }],
      result: { value: { data: DOCS[uid] || {} } },
    },
    { function: "exists", args: [{ exactValue: `${DB}/users/${uid}` }], result: { value: !GHOSTS.has(uid) } },
  ]);

const auth = (uid, token = {}) => ({ uid, token });

/**
 * @param expect "ALLOW" | "DENY"
 * @param opts.before 기존 문서 data (update/delete 용) — 최상위 resource
 * @param opts.after  쓰려는 문서 data (create/update 용) — request.resource
 */
function tc(expect, label, { path, method, as, before, after, token, actors = [], gets = [], fnMocks = [], time = NOW }) {
  const request = { auth: auth(as, token), path: `${DB}${path}`, method, time };
  if (after) request.resource = { __name__: `${DB}${path}`, data: after };
  const c = {
    __label: label,
    expectation: expect,
    request,
    functionMocks: [
      ...mocks(as, ...actors),
      // 임의 경로 get()/exists() 목(예: playlist 규칙이 읽는 부모 musicRooms 문서)
      ...gets.flatMap(({ path: p, data }) => [
        { function: "get", args: [{ exactValue: `${DB}${p}` }], result: { value: { data } } },
        { function: "exists", args: [{ exactValue: `${DB}${p}` }], result: { value: true } },
      ]),
      // 그 밖의 함수 목(예: existsAfter — 배치가 끝난 뒤 문서가 남는가)
      ...fnMocks.map(({ fn, path: p, value }) => ({ function: fn, args: [{ exactValue: `${DB}${p}` }], result: { value } })),
    ],
  };
  if (before) c.resource = { __name__: `${DB}${path}`, data: before };
  return c;
}

const S = DOCS.stu1; // 학생1 기존 문서 (update 의 before)

const FEB = "2027-02-01T00:00:00Z", ROSTER = { classCode: "C1", names: { stu1: "가나다" }, consentConfirmed: true, updatedAt: "t" };
const CASES = [
  // ── 🔒 학생 실명 명단(2026-12-30): 그 선생님 본인만. 저장은 새 처리방침 시행일부터.
  tc("ALLOW", "🐤 선생님이 자기 실명 명단을 읽는다", { path: "/teacherRosters/tch1", method: "get", as: "tch1", before: ROSTER }),
  tc("ALLOW", "🐤 선생님이 시행일 뒤 명단을 저장한다", { path: "/teacherRosters/tch1", method: "create", as: "tch1", after: ROSTER, time: FEB }),
  tc("DENY", "시행일 1초 전에는 저장하지 못한다", { path: "/teacherRosters/tch1", method: "create", as: "tch1", after: ROSTER, time: "2027-01-31T14:59:59Z" }),
  tc("DENY", "동의 확인 없이 저장한다", { path: "/teacherRosters/tch1", method: "create", as: "tch1", after: { ...ROSTER, consentConfirmed: false }, time: FEB }),
  tc("DENY", "다른 칸을 끼워 저장한다", { path: "/teacherRosters/tch1", method: "create", as: "tch1", after: { ...ROSTER, phone: "x" }, time: FEB }),
  tc("DENY", "학생이 담임의 실명 명단을 읽는다", { path: "/teacherRosters/tch1", method: "get", as: "stu1", before: ROSTER }),
  tc("DENY", "다른 선생님이 실명 명단을 읽는다", { path: "/teacherRosters/tch1", method: "get", as: "tch2", before: ROSTER }),
  tc("DENY", "슈퍼관리자가 남의 실명 명단을 읽는다", { path: "/teacherRosters/tch1", method: "get", as: "sup1", before: ROSTER }),
  tc("DENY", "학생이 자기 uid 로 명단을 만든다", { path: "/teacherRosters/stu1", method: "create", as: "stu1", after: ROSTER, time: FEB }),
  tc("DENY", "미승인 선생님이 명단을 만든다", { path: "/teacherRosters/tchPending", method: "create", as: "tchPending", after: ROSTER, time: FEB }),
  // ── 쓰는 코드가 없는 컬렉션은 열어 두지 않는다(2026-11-25): errorLogs 는 기록하는 화면·서버가 한 곳도 없는데
  //    로그인한 누구나 무한정 쓸 수 있었다 — 규칙 블록을 지워 기본 거부로 돌렸다.
  tc("DENY", "학생이 쓰이지 않는 errorLogs 에 아무 문서나 쌓는다", {
    path: "/errorLogs/x1", method: "create", as: "stu1", after: { message: "x" },
  }),
  // ── ⚖️ 파산 신청(2026-11-20): 화면이 쓰는 그대로의 문서가 규칙을 지나는지 — 화면 쪽 결함
  //    (학급코드 undefined)을 고치고도 규칙에서 막히면 학생은 여전히 «실패»만 본다.
  tc("ALLOW", "🐤 학생이 자기 학급 법원에 파산 신청서를 낸다", {
    path: "/classes/C1/courtComplaints/b1", method: "create", as: "stu1",
    after: { complainantId: "stu1", complainantName: "학생1", caseType: "bankruptcy", defendantId: "system", defendantName: "시스템", status: "pending", reason: "순자산 -1,000알찬으로 인한 파산 신청", desiredResolution: "모든 부채를 청산하고 자산을 0으로 초기화 요청", likedBy: [], dislikedBy: [] },
  }),
  tc("DENY", "학생이 남의 이름으로 파산 신청서를 낸다", {
    path: "/classes/C1/courtComplaints/b2", method: "create", as: "stu1", actors: ["stu2"],
    after: { complainantId: "stu2", complainantName: "학생2", caseType: "bankruptcy", defendantId: "system", status: "pending" },
  }),
  tc("ALLOW", "🐤 학생이 자기 고소장의 사유를 고친다(잠금이 편집을 막지 않는다)", {
    path: "/classes/C1/courtComplaints/g1", method: "update", as: "stu1",
    before: { complainantId: "stu1", caseType: "general", defendantId: "stu2", status: "pending", reason: "가" },
    after: { complainantId: "stu1", caseType: "general", defendantId: "stu2", status: "pending", reason: "나" },
  }),
  tc("DENY", "학생이 남의 고소장을 파산 사건으로 바꾼다", {
    path: "/classes/C1/courtComplaints/g1", method: "update", as: "stu2", actors: ["stu1"],
    before: { complainantId: "stu1", caseType: "general", defendantId: "stu2", status: "pending", reason: "가" },
    after: { complainantId: "stu1", caseType: "bankruptcy", defendantId: "stu2", status: "pending", reason: "가" },
  }),
  tc("DENY", "학생이 파산 처리 표식을 스스로 지운다(다시 처리받기)", {
    path: "/classes/C1/courtComplaints/b1", method: "update", as: "stu1",
    before: { complainantId: "stu1", caseType: "bankruptcy", defendantId: "system", status: "resolved", bankruptcyProcessedAt: "t", bankruptcyProcessedBy: "tch1" },
    after: { complainantId: "stu1", caseType: "bankruptcy", defendantId: "system", status: "resolved" },
  }),
  tc("DENY", "학생이 파산 처리 원본(남의 자산 내역)을 읽는다", {
    path: "/classes/C1/bankruptcyRecords/b1", method: "get", as: "stu1", before: { classCode: "C1", userId: "stu2" },
  }),
  tc("DENY", "학생이 파산 처리 원본을 고친다", {
    path: "/classes/C1/bankruptcyRecords/b1", method: "update", as: "stu1", before: { classCode: "C1", userId: "stu1", before: { cash: -5 } }, after: { classCode: "C1", userId: "stu1", before: { cash: 99999999 } },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 파산 처리 원본을 읽는다", {
    path: "/classes/C1/bankruptcyRecords/b1", method: "get", as: "tch1", before: { classCode: "C1", userId: "stu1" },
  }),
  tc("DENY", "다른 학급 교사가 파산 처리 원본을 읽는다", {
    path: "/classes/C1/bankruptcyRecords/b1", method: "get", as: "tch2", before: { classCode: "C1", userId: "stu1" },
  }),
  tc("DENY", "학생이 «이미 처리됨» 표식을 박은 파산 신청서를 만든다", {
    path: "/classes/C1/courtComplaints/b4", method: "create", as: "stu1",
    after: { complainantId: "stu1", caseType: "bankruptcy", defendantId: "system", status: "pending", bankruptcyUndoneAt: "t" },
  }),
  tc("DENY", "다른 학급 법원에 파산 신청서를 낸다", {
    path: "/classes/C2/courtComplaints/b3", method: "create", as: "stu1",
    after: { complainantId: "stu1", complainantName: "학생1", caseType: "bankruptcy", defendantId: "system", status: "pending" },
  }),
  // ── 🛡️ 재난 보험·💳 신용 기록 (2026-11-11): 둘 다 서버만 쓴다. 한도·상환 이력을 아이가 고치면
  //    보험금과 대출 금리가 화면에서 정해진다.
  tc("ALLOW", "🐤 학생이 자기 보험 정책을 읽는다", {
    path: "/insurancePolicies/C1_stu1", method: "get", as: "stu1", before: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 학생의 보험 정책을 읽는다", {
    path: "/insurancePolicies/C1_stu1", method: "get", as: "tch1", before: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 },
  }),
  tc("DENY", "학생이 친구의 보험 정책을 읽는다", {
    path: "/insurancePolicies/C1_stu1", method: "get", as: "stu2", before: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 },
  }),
  tc("DENY", "다른 학급 교사가 남의 학급 보험 정책을 읽는다", {
    path: "/insurancePolicies/C1_stu1", method: "get", as: "tch2", before: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 },
  }),
  tc("DENY", "학생이 자기 보험 한도를 늘린다", {
    path: "/insurancePolicies/C1_stu1", method: "update", as: "stu1",
    before: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 }, after: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 999999 },
  }),
  tc("DENY", "학생이 보험 정책을 공짜로 만든다", {
    path: "/insurancePolicies/C1_stu1", method: "create", as: "stu1", after: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 },
  }),
  tc("DENY", "교사가 보험 정책을 손으로 고친다 (서버 전용)", {
    path: "/insurancePolicies/C1_stu1", method: "update", as: "tch1",
    before: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 2000 }, after: { classCode: "C1", userId: "stu1", premium: 100, cap: 2000, capRemaining: 0 },
  }),
  // 🧠 퀴즈 상금 하루 1회 자물쇠 — 지우거나 미리 만들면 같은 날 또 받거나 남을 막는다.
  tc("ALLOW", "🐤 학생이 오늘 퀴즈 기록을 읽는다", {
    path: "/quizRewards/stu1_2026-11-13", method: "get", as: "stu1", before: { classCode: "C1", userId: "stu1", day: "2026-11-13", correct: true, reward: 10000 },
  }),
  tc("DENY", "학생이 자기 퀴즈 기록(연속·정답 수)을 고친다", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, econQuiz: { day: "2026-11-13", total: 99, correct: 99, streak: 99 } },
  }),
  tc("DENY", "학생이 퀴즈 자물쇠를 지운다 (같은 날 또 받기)", {
    path: "/quizRewards/stu1_2026-11-13", method: "delete", as: "stu1", before: { classCode: "C1", userId: "stu1", day: "2026-11-13", correct: true, reward: 10000 },
  }),
  tc("DENY", "학생이 친구의 퀴즈 자물쇠를 미리 만든다 (친구 상금 막기)", {
    path: "/quizRewards/stu2_2026-11-13", method: "create", as: "stu1", after: { classCode: "C1", userId: "stu2", day: "2026-11-13" },
  }),
  tc("DENY", "학생이 친구의 퀴즈 기록을 읽는다", {
    path: "/quizRewards/stu1_2026-11-13", method: "get", as: "stu2", before: { classCode: "C1", userId: "stu1", day: "2026-11-13", correct: true, reward: 10000 },
  }),
  tc("ALLOW", "🐤 학생이 자기 신용 기록을 읽는다", {
    path: "/creditRecords/stu1", method: "get", as: "stu1", before: { classCode: "C1", onTime: 1 },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 학생의 신용 기록을 읽는다", {
    path: "/creditRecords/stu1", method: "get", as: "tch1", before: { classCode: "C1", onTime: 1 },
  }),
  tc("DENY", "학생이 친구의 신용 기록을 읽는다", {
    path: "/creditRecords/stu1", method: "get", as: "stu2", before: { classCode: "C1", onTime: 1 },
  }),
  tc("DENY", "학생이 자기 신용 기록에 성실 완납을 적어 넣는다", {
    path: "/creditRecords/stu1", method: "create", as: "stu1", after: { classCode: "C1", onTime: 3 },
  }),
  tc("DENY", "학생이 연체 기록을 지운다", {
    path: "/creditRecords/stu1", method: "delete", as: "stu1", before: { classCode: "C1", late: 1 },
  }),
  // ── 🔑 학급코드 없는 학생 로그인(2026-09-17): 조회 한도 카운터는 서버 전용이다.
  tc("DENY", "학생이 로그인 조회 한도 카운터를 읽는다", {
    path: "/studentLoginLookups/alchan01", method: "get", as: "stu1",
    before: { windowStartMs: 1, count: 12 },
  }),
  tc("DENY", "학생이 로그인 조회 한도 카운터를 지운다 (한도 무력화)", {
    path: "/studentLoginLookups/alchan01", method: "delete", as: "stu1",
    before: { windowStartMs: 1, count: 12 },
  }),
  tc("DENY", "교사가 로그인 조회 한도 카운터를 고친다", {
    path: "/studentLoginLookups/alchan01", method: "update", as: "tch1",
    before: { windowStartMs: 1, count: 12 },
    after: { windowStartMs: 1, count: 0 },
  }),
  // ── 🏫 교사 승인 경로 (2026-09-17): 슈퍼관리자는 승인 대상 학급의 구성원이 아니다.
  //    이 경로에서 한 군데라도 막히면 승인 전체가 예외로 끝나고 잔재만 쌓인다.
  tc("ALLOW", "🐤 슈퍼관리자가 새 학급 은행설정을 읽는다 (교사 승인 경로)", {
    path: "/bankingSettings/NEWCODE", method: "get", as: "sup1",
    before: { classCode: "NEWCODE" },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 새 학급 은행설정을 만든다", {
    path: "/bankingSettings/NEWCODE", method: "create", as: "sup1",
    after: { classCode: "NEWCODE", depositRate: 0.02 },
  }),
  tc("DENY", "다른 학급 학생이 남의 학급 은행설정을 읽는다", {
    path: "/bankingSettings/NEWCODE", method: "get", as: "farStu",
    before: { classCode: "NEWCODE" },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 새 학급 문서를 만든다 (교사 승인 경로)", {
    path: "/classes/NEWCODE", method: "create", as: "sup1",
    after: { code: "NEWCODE", teacherId: "tch1", teacherName: "교사1", studentCount: 0 },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 교사를 승인한다 (isApproved + 학급코드 배정)", {
    path: "/users/tchPending", method: "update", as: "sup1",
    before: { name: "미승인교사", classCode: "미지정", cash: 0, coupons: 0, isTeacher: true, isAdmin: true, isApproved: false },
    after: { name: "미승인교사", classCode: "NEWCODE", cash: 0, coupons: 0, isTeacher: true, isAdmin: true, isApproved: true, approvedBy: "sup1" },
    actors: ["tchPending"],
  }),
  // ── 🏪 개인상점 (2026-09-15): 구매·정산이 CF 로 이관된 뒤에도 rules 에 남아 있던
  //    "같은 학급 구매자" 분기를 제거했다. 그 분기는 정상 경로가 쓰지 않으면서
  //    같은 반 학생의 사보타주(남의 상품 품절 처리·매출 부풀리기)만 가능하게 했다.
  tc("DENY", "학생이 남의 상품을 품절로 만든다 (가게 사보타주)", {
    path: "/shopProducts/p1", method: "update", as: "stu2",
    before: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 550, stock: 5, status: "available" },
    after: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 550, stock: 0, status: "soldout" },
    actors: ["stu1"],
  }),
  tc("DENY", "학생이 남의 상품 판매량을 부풀린다", {
    path: "/shopProducts/p1", method: "update", as: "stu2",
    before: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 550, stock: 5, soldCount: 0 },
    after: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 550, stock: 5, soldCount: 99999 },
    actors: ["stu1"],
  }),
  tc("DENY", "학생이 남의 상점 매출 통계를 조작한다", {
    path: "/personalShops/s1", method: "update", as: "stu2",
    before: { ownerId: "stu1", classCode: "C1", shopName: "민재네", totalSales: 0, totalTaxPaid: 0 },
    after: { ownerId: "stu1", classCode: "C1", shopName: "민재네", totalSales: 99999999, totalTaxPaid: 0 },
    actors: ["stu1"],
  }),
  tc("ALLOW", "🐤 주인은 자기 상품 가격·재고를 고친다", {
    path: "/shopProducts/p1", method: "update", as: "stu1",
    before: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 550, stock: 5, status: "available" },
    after: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 600, stock: 9, status: "available" },
  }),
  tc("ALLOW", "🐤 주인은 자기 상품의 빠진 classCode 를 채운다", {
    path: "/shopProducts/p1", method: "update", as: "stu1",
    before: { ownerId: "stu1", name: "사탕", price: 550, stock: 5, status: "available" },
    after: { ownerId: "stu1", classCode: "C1", name: "사탕", price: 550, stock: 5, status: "available" },
  }),
  // ── A. batch7-a/b — 학생 본인의 자산·권한·카운터 직접 write 봉인 ──
  tc("DENY", "학생이 자기 cash 를 직접 올린다 (money glitch)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, cash: 999999999 },
  }),
  tc("DENY", "학생이 자기 coupons 를 올린다 (sellCoupon 현금화 통로)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, coupons: 990000 },
  }),
  // ── A-2. 🔒 2026-08-21: **가입할 때 학급을 스스로 주장할 수 없다** ──
  //   update 는 classCode 를 막고 있었는데 **create 가 열려 있었다.** Firebase Auth 이메일 가입은
  //   누구에게나 열려 있고 앱의 Firebase 설정은 배포 번들에서 읽힌다 → 계정 만들고
  //   users/{내UID} 에 classCode:"C1" 을 써 넣으면 그 학급 학생으로 취급된다(주급 대상 + 명단 열람).
  //   정상 경로 둘(교사 자가가입·문서 자동 재생성)은 전부 "미지정" 을 쓴다.
  tc("DENY", "낯선 계정이 남의 학급 학생으로 가입한다 (주급·명단 탈취)", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "C1", cash: 0, coupons: 0 },
  }),
  tc("DENY", "낯선 계정이 남의 학급 교사로 가입한다", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "C1", cash: 0, coupons: 0, isTeacher: true, isApproved: false },
  }),
  tc("DENY", "가입하면서 일일 카운터에 음수를 심는다 (한도 검사 무력화)", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "미지정", cash: 0, coupons: 0,
             gameRewardDaily: { comment: { date: "2026-08-21", count: -999999 } } },
  }),
  // 🔒 2026-08-21 (AAP P1-2): 학습앱 보상의 **학생×전체×일** 합계.
  //   서버가 캡 판정에 그대로 신뢰하는 값이라, 학생이 지우면 하루 한도가 무한이 된다.
  //   그리고 create 로 **음수**를 심으면 한도가 늘어난다 — update 만 막으면 우회된다.
  tc("DENY", "학생이 학습앱 보상 카운터를 지운다 (하루 한도 무한 우회)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, appRewardDaily: { day: "20260821", cash: 10000, coupon: 2 } },
    after: { ...S, appRewardDaily: { day: "20260821", cash: 0, coupon: 0 } },
  }),
  // 🔴 2026-08-21 codex CRITICAL — ALLOW 카나리아로 **통과하는 것을 재현한 뒤** 막았다.
  //    학생 분기만 막아 뒀더니 같은 학급 승인 교사가 이 필드를 리셋해 AAP 하루 상한을
  //    무제한 재발급할 수 있었다. 캡은 교사가 아니라 **자동 지급 채널**을 향한 방어선이다.
  tc("DENY", "교사가 학생 학습앱 카운터를 0 으로 되돌린다 (AAP 하루 상한 무제한 재발급)", {
    path: "/users/stu1", method: "update", as: "tch1",
    before: { ...S, appRewardDaily: { day: "20260821", cash: 100000, coupon: 10 } },
    after: { ...S, appRewardDaily: { day: "20260821", cash: 0, coupon: 0 } },
  }),
  tc("DENY", "학생이 «받을 월세»를 스스로 심는다 (claimRent 로 현금 만들기)", {
    path: "/users/stu1", method: "update", as: "stu1", before: { ...S }, after: { ...S, rentInbox: { total: 99999999, items: { 1: 99999999 } } },
  }),
  tc("DENY", "가입하면서 «받을 월세»를 심는다", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "미지정", cash: 0, coupons: 0, rentInbox: { total: 99999999 } },
  }),
  tc("ALLOW", "🐤 학생이 월세 알림을 닫는다", {
    path: "/users/stu1", method: "update", as: "stu1", before: { ...S, rentNotice: { kind: "paid", at: 1 } }, after: { ...S },
  }),
  tc("DENY", "가입하면서 학습앱 보상 카운터에 음수를 심는다 (한도를 늘린다)", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "미지정", cash: 0, coupons: 0,
             appRewardDaily: { day: "20260821", cash: -9000000, coupon: -100 } },
  }),
  tc("DENY", "가입하면서 뽑기·아이템 카운터를 심는다", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "미지정", cash: 0, coupons: 0, dailyDrawCount: -50 },
  }),
  tc("DENY", "가입하면서 role:admin 을 넣는다 (클라 관리자 화면)", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "침입자", classCode: "미지정", cash: 0, coupons: 0, role: "admin" },
  }),
  tc("ALLOW", "🐤 교사 자가가입 (classCode 미지정 — 승인 시 발급)", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "새교사", classCode: "미지정", cash: 0, coupons: 0, isTeacher: true, isAdmin: true, isApproved: false },
  }),
  tc("ALLOW", "🐤 문서 유실 시 자동 재생성 (AuthContext — 미지정)", {
    path: "/users/ghost", method: "create", as: "ghost",
    after: { name: "복구", classCode: "미지정", cash: 0, coupons: 0, isAdmin: false, isSuperAdmin: false },
  }),

  tc("DENY", "학생이 자기 classCode 를 바꾼다 (학급 hop)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, classCode: "C2" },
  }),
  tc("DENY", "학생이 isAdmin:true 를 self-grant", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, isAdmin: true },
  }),
  tc("DENY", "학생이 isSuperAdmin:true 를 self-grant", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, isSuperAdmin: true },
  }),
  tc("DENY", "학생이 지정전용 직업을 selectedJobIds 에 주입 (주급 보너스)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, selectedJobIds: ["president"] },
  }),
  tc("DENY", "학생이 delegatedPermissions 로 할일승인 권한 self-grant", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, delegatedPermissions: { taskApproval: true } },
  }),
  tc("DENY", "학생이 gameRewardDaily 를 지워 일일한도 우회", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, gameRewardDaily: { comment: 3 } }, after: { ...S, gameRewardDaily: {} },
  }),
  tc("DENY", "학생이 dailyItemUse 를 지워 사용한도 우회", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, dailyItemUse: { potion: 5 } }, after: { ...S, dailyItemUse: {} },
  }),
  tc("DENY", "학생이 completedTasks 에 음수를 주입 (maxClicks 무력화)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, completedTasks: { task1: -9e15 } },
  }),
  tc("ALLOW", "🐤 학생이 자기 nickname 을 바꾼다 (정상 기능)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, nickname: "새별명" },
  }),

  // ── B. batch7-a-fix — delete → 재생성 우회 봉인 ──
  tc("DENY", "삭제 후 cash 10억으로 재생성 (update 잠금 통째 우회)", {
    path: "/users/stu1", method: "create", as: "stu1",
    after: { name: "학생1", classCode: "C1", cash: 1000000000, coupons: 0 },
  }),
  tc("DENY", "가입하면서 isSuperAdmin:true", {
    path: "/users/stu1", method: "create", as: "stu1",
    after: { name: "학생1", classCode: "C1", cash: 0, coupons: 0, isSuperAdmin: true },
  }),
  tc("DENY", "가입하면서 completedTasks 음수 주입", {
    path: "/users/stu1", method: "create", as: "stu1",
    after: { name: "학생1", classCode: "C1", cash: 0, coupons: 0, completedTasks: { t: -9e15 } },
  }),
  // ⚠️ 2026-08-21 정정: 이 카나리아는 원래 `classCode: "C1"` 이었다 — 즉 **학생이 자기 문서를
  //    남의 학급 이름표로 직접 만드는 것**을 "정상 회원가입" 으로 못 박아 두고 있었다.
  //    실제로는 학생 계정을 createStudentAccounts CF(Admin SDK)가 만들고, 클라가 만드는 두 경로
  //    (교사 자가가입·문서 자동 재생성)는 전부 "미지정" 을 쓴다. 테스트가 구멍을 정상으로
  //    기록해 두면 그 구멍은 감사에서 영영 안 보인다 — 실제로 세 번의 감사가 이걸 지나쳤다.
  tc("ALLOW", "🐤 정상 회원가입 (cash:0 · coupons:0 · 학급은 미지정)", {
    path: "/users/stu1", method: "create", as: "stu1",
    after: { name: "학생1", classCode: "미지정", cash: 0, coupons: 0 },
  }),

  // ── C. batch7-f — 학생 self-delete 봉인 (카운터 리셋 마스터키) ──
  tc("DENY", "학생이 자기 user 문서를 삭제 (일일카운터 전부 리셋)", {
    path: "/users/stu1", method: "delete", as: "stu1", before: S,
  }),
  tc("ALLOW", "🐤 같은 학급 교사가 학생 계정을 삭제 (정상 관리도구)", {
    path: "/users/stu1", method: "delete", as: "tch1", before: S, actors: ["stu1"],
  }),

  // ── D. Phase1 — 교사 권한의 경계 (자기 학급 + 권한필드 금지) ──
  tc("DENY", "승인 교사가 자기 문서에 isSuperAdmin:true (self-escalation)", {
    path: "/users/tch1", method: "update", as: "tch1",
    before: DOCS.tch1, after: { ...DOCS.tch1, isSuperAdmin: true },
  }),
  tc("DENY", "교사 A 가 타 학급(C2) 학생의 cash 를 조정 (cross-class)", {
    path: "/users/farStu", method: "update", as: "tch1",
    before: DOCS.farStu, after: { ...DOCS.farStu, cash: 999999 }, actors: ["farStu"],
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 학생의 cash 를 조정 (정상 관리도구)", {
    path: "/users/stu2", method: "update", as: "tch1",
    before: DOCS.stu2, after: { ...DOCS.stu2, cash: 2000 }, actors: ["stu2"],
  }),

  // ── E. batch7-c/d/e — 자산 서브컬렉션은 CF(Admin SDK) 전용 ──
  ...[
    ["financials", { balance: 500000 }, "예적금"],
    ["portfolio", { quantity: 100, avgPrice: 1 }, "주식 보유"],
    ["inventory", { itemId: "x", quantity: 99 }, "인벤토리"],
  ].flatMap(([col, data, ko]) => [
    tc("DENY", `학생이 ${ko}(${col}) 문서를 직접 생성`, {
      path: `/users/stu1/${col}/d1`, method: "create", as: "stu1", after: data,
    }),
    tc("DENY", `학생이 ${ko}(${col}) 문서를 직접 수정`, {
      path: `/users/stu1/${col}/d1`, method: "update", as: "stu1",
      before: { ...data, seed: 1 }, after: data,
    }),
  ]),
  tc("ALLOW", "🐤 학생이 자기 financials 를 읽는다 (정상 조회)", {
    path: "/users/stu1/financials/main", method: "get", as: "stu1", before: { balance: 500000 },
  }),

  // ── F. ClassStock 학생 자산 경로 제거 (2026-08-03 이중경로 정리) ──
  //   구 규칙은 `allow write: if isOwner(userId)` 라 학생이 가짜 부동산·파킹잔액을 써넣어
  //   MyAssets 표시 자산을 부풀릴 수 있었다. 프로덕션 전수 0건 확인 후 규칙째 삭제 →
  //   이제 포괄 규칙(if false)이 막는다. 읽기까지 막히는 게 맞다(코드 참조 0).
  // ko 는 조사(을/를)까지 포함한다 — 받침이 제각각이라 템플릿에서 붙이면 "부동산를"이 된다.
  ...[
    ["students/stu1/realestates/e1", { price: 99999999 }, "가짜 부동산을"],
    ["students/stu1/parkingAccounts/p1", { balance: 99999999 }, "가짜 파킹잔액을"],
    ["portfolio/stu1/holdings/h1", { quantity: 9999 }, "가짜 주식보유를"],
  ].flatMap(([sub, data, ko]) => [
    tc("DENY", `학생이 ClassStock 에 ${ko} 써넣는다`, {
      path: `/ClassStock/C1/${sub}`, method: "create", as: "stu1", after: data,
    }),
    tc("DENY", `학생이 ClassStock 의 ${ko} 읽는다 (경로 자체가 폐기됨)`, {
      path: `/ClassStock/C1/${sub}`, method: "get", as: "stu1", before: data,
    }),
  ]),
  tc("DENY", "교사도 ClassStock 학생 자산 경로에 쓸 수 없다", {
    path: "/ClassStock/C1/students/stu1/realestates/e1", method: "create", as: "tch1",
    after: { price: 100 }, actors: ["stu1"],
  }),
  // 부모 문서 자체와 update/delete/list 도 함께 고정한다(codex 커버리지 지적 2026-08-03).
  //   하위 경로 create/get 만 막혀 있고 부모나 다른 메서드가 열리면 우회가 된다.
  ...[
    ["/ClassStock/C1/students/stu1", "students 부모 문서"],
    ["/ClassStock/C1/portfolio/stu1", "portfolio 부모 문서"],
  ].flatMap(([path, ko]) => [
    tc("DENY", `학생이 ${ko}를 생성`, { path, method: "create", as: "stu1", after: { fake: 1 } }),
    tc("DENY", `학생이 ${ko}를 수정`, {
      path, method: "update", as: "stu1", before: { fake: 1 }, after: { fake: 2 },
    }),
    tc("DENY", `학생이 ${ko}를 삭제`, { path, method: "delete", as: "stu1", before: { fake: 1 } }),
  ]),
  tc("DENY", "학생이 ClassStock 하위 문서를 수정", {
    path: "/ClassStock/C1/students/stu1/realestates/e1", method: "update", as: "stu1",
    before: { price: 1 }, after: { price: 99999999 },
  }),
  tc("DENY", "학생이 ClassStock 하위 문서를 삭제", {
    path: "/ClassStock/C1/students/stu1/realestates/e1", method: "delete", as: "stu1",
    before: { price: 1 },
  }),
  tc("DENY", "학생이 ClassStock 학생 목록을 조회(list)", {
    path: "/ClassStock/C1/students", method: "list", as: "stu1",
  }),

  // ── G. 2026-08-11 전수 교차검증 — 열려 있던 네 곳 ──
  //   전부 "read 는 좁혀 놨는데 write 만 isSignedIn() 으로 열려 있던" 같은 계열이다.

  // C2. 루트 /transactions — 남의 거래내역 위조
  //   현금 잔액은 안 움직이지만 MyAssets 가 이 컬렉션을 병합 표시하므로
  //   "관리자 지급 1억" 같은 허위 항목을 **타인 화면에** 심을 수 있었다.
  tc("DENY", "학생이 남의 거래내역을 위조 생성 (루트 transactions)", {
    path: "/transactions/forged1", method: "create", as: "stu1",
    after: { userId: "stu2", amount: 100000000, description: "관리자 지급", type: "admin" },
  }),
  tc("DENY", "학생이 자기 이름으로도 루트 거래내역을 만들 수 없다 (기록은 CF 전용)", {
    path: "/transactions/mine1", method: "create", as: "stu1",
    after: { userId: "stu1", amount: 5000, description: "용돈", type: "income" },
  }),
  tc("ALLOW", "🐤 학생이 자기 루트 거래내역을 읽는다 (자산 화면 정상 조회)", {
    path: "/transactions/mine1", method: "get", as: "stu1",
    before: { userId: "stu1", amount: 5000, type: "income" },
  }),

  // H1. legislations/{id}/votes — 타 학급 표결 문서 무제한 생성
  tc("DENY", "타 학급 학생이 남의 학급 법안에 표결 문서를 만든다", {
    path: "/legislations/L1/votes/v1", method: "create", as: "farStu",
    after: { choice: "찬성", userId: "farStu" },
  }),
  tc("DENY", "같은 학급 학생도 표결 문서를 직접 만들 수 없다 (미사용 컬렉션 봉인)", {
    path: "/legislations/L1/votes/v1", method: "create", as: "stu1",
    after: { choice: "찬성", userId: "stu1" },
  }),

  // H2. goals — 타 학급 쿠폰 목표 진행률·기부액 조작
  tc("DENY", "타 학급 학생이 남의 학급 쿠폰 목표 진행률을 조작", {
    path: "/goals/C1_goal", method: "update", as: "farStu",
    before: { classCode: "C1", progress: 10, donations: 5, currentAmount: 100 },
    after: { classCode: "C1", progress: 100, donations: 5, currentAmount: 100 },
  }),
  tc("DENY", "학생이 목표의 classCode 를 자기 학급으로 바꿔 가로채기", {
    path: "/goals/C1_goal", method: "update", as: "farStu",
    before: { classCode: "C1", progress: 10, donations: 5, currentAmount: 100 },
    after: { classCode: "C2", progress: 10, donations: 5, currentAmount: 100 },
  }),
  // 2차 검증(codex)에서 더 근본적인 게 나왔다: 학생은 goals update 권한이 **애초에 필요 없다.**
  //   정상 기부는 donateCoupon CF(Admin SDK, rules 우회)가 쿠폰 차감과 함께 한 트랜잭션으로 처리한다.
  //   필드 화이트리스트는 "무엇을" 만 막고 "대가를 치렀는지"는 못 막으므로, 학생 분기를 통째로 없앴다.
  tc("DENY", "학생이 쿠폰 차감 없이 진행률만 올린다 (donateCoupon CF 우회)", {
    path: "/goals/C1_goal", method: "update", as: "stu1",
    before: { classCode: "C1", progress: 10, donations: 5, currentAmount: 100 },
    after: { classCode: "C1", progress: 999999, donations: 5, currentAmount: 100 },
  }),
  tc("DENY", "같은 학급 학생이어도 goals 를 직접 수정할 수 없다", {
    path: "/goals/C1_goal", method: "update", as: "stu1",
    before: { classCode: "C1", progress: 10, donations: 5, currentAmount: 100 },
    after: { classCode: "C1", progress: 20, donations: 6, currentAmount: 200 },
  }),
  tc("DENY", "허용 필드 밖(targetAmount)은 당연히 못 바꾼다", {
    path: "/goals/C1_goal", method: "update", as: "stu1",
    before: { classCode: "C1", progress: 10, donations: 5, currentAmount: 100, targetAmount: 1000 },
    after: { classCode: "C1", progress: 10, donations: 5, currentAmount: 100, targetAmount: 1 },
  }),
  tc("ALLOW", "🐤 교사는 자기 학급 쿠폰 목표를 수정한다 (정상 관리도구)", {
    path: "/goals/C1_goal", method: "update", as: "tch1",
    before: { classCode: "C1", progress: 10, targetAmount: 1000 },
    after: { classCode: "C1", progress: 10, targetAmount: 2000 },
  }),

  // HIGH2 — create 만 막고 update/delete 를 두면 학급 경계 없는 전권이 남는다
  tc("DENY", "교사가 타 학급 학생의 거래기록을 수정한다", {
    path: "/transactions/t1", method: "update", as: "tch1",
    before: { userId: "farStu", amount: 1000, description: "용돈" },
    after: { userId: "farStu", amount: 999999999, description: "관리자 지급" }, actors: ["farStu"],
  }),
  tc("DENY", "교사가 자기 학급 학생의 거래기록이라도 수정할 수 없다 (감사 기록)", {
    path: "/transactions/t1", method: "update", as: "tch1",
    before: { userId: "stu1", amount: 1000, description: "용돈" },
    after: { userId: "stu1", amount: 2000, description: "용돈" }, actors: ["stu1"],
  }),
  tc("DENY", "교사가 타 학급 학생의 거래기록을 삭제한다", {
    path: "/transactions/t1", method: "delete", as: "tch1",
    before: { userId: "farStu", amount: 1000 }, actors: ["farStu"],
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 학생의 거래기록을 정리한다 (계정 삭제 시)", {
    path: "/transactions/t1", method: "delete", as: "tch1",
    before: { userId: "stu1", amount: 1000 }, actors: ["stu1"],
  }),

  // H3. users/{uid}/loans — 형제(financials·products)는 봉인됐는데 여기만 열려 있었다
  tc("DENY", "학생이 자기 대출 문서를 직접 생성 (잔액 위조 통로)", {
    path: "/users/stu1/loans/l1", method: "create", as: "stu1",
    after: { amount: 1000000, balance: 0, rate: 0 },
  }),
  tc("DENY", "학생이 자기 대출 잔액을 0 으로 수정 (상환 위조)", {
    path: "/users/stu1/loans/l1", method: "update", as: "stu1",
    before: { amount: 1000000, balance: 1000000 }, after: { amount: 1000000, balance: 0 },
  }),
  tc("ALLOW", "🐤 학생이 자기 대출을 읽는다 (정상 조회)", {
    path: "/users/stu1/loans/l1", method: "get", as: "stu1",
    before: { amount: 1000000, balance: 1000000 },
  }),
  tc("ALLOW", "🐤 같은 학급 교사가 학생 대출 문서를 정리한다 (관리도구)", {
    path: "/users/stu1/loans/l1", method: "delete", as: "tch1",
    before: { amount: 1000000, balance: 1000000 }, actors: ["stu1"],
  }),

  // 테스트계정 우회 self-grant — 종전엔 문서 아무 필드에나 매직스트링이 있으면 통과였다
  tc("DENY", "학생이 isTestAccount 를 self-grant (매도 1시간 잠금 우회)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, isTestAccount: true },
  }),

  // 🔒 주기작업 멱등 마커 — 학생이 쓸 수 있으면 "이미 처리됨"으로 위장해 스케줄러를 건너뛴다.
  //   특히 세금 마커는 그대로 **세금 회피**가 된다.
  tc("DENY", "학생이 세금 징수 마커를 심어 이번 주 과세를 건너뛴다", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, lastWeeklyTaxWeekKey: "2026-W33" },
  }),
  tc("DENY", "학생이 주급 지급 마커를 조작한다", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: S, after: { ...S, lastSalaryWeekKey: "2026-W33" },
  }),
  tc("DENY", "학생이 주급 실수령액 기록을 위조한다 (회수 로직의 입력값)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, lastNetSalary: 1000 }, after: { ...S, lastNetSalary: 99999999 },
  }),
  // pendingTaxSummary 는 **의도적으로 열어 둔다** — 학생이 주간 세금 팝업을 "확인"으로 닫을 때
  //   본인이 deleteField() 로 지운다(WeeklyTaxSummaryPopup.js). 막으면 팝업이 안 닫힌다.
  //   위조해도 자기 화면 안내 문구가 바뀔 뿐 실제 징수액은 서버가 계산한다.
  tc("ALLOW", "🐤 학생이 세금 안내 팝업을 닫는다 (pendingTaxSummary 정리)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, pendingTaxSummary: { total: 5000 } }, after: S,
  }),

  // 서버가 한도·제한 판정에 쓰는 필드 — 지우거나 위조하면 한도를 우회한다
  tc("DENY", "학생이 추첨 한도 카운터를 지운다 (하루 3회 무한 반복)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, dailySpinCount: 3, dailySpinDate: "2026-08-12" }, after: S,
  }),
  tc("DENY", "학생이 송금수령 시각을 지운다 (24h 대출상환 제한 우회)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, lastIncomingTransferAt: "2026-08-12T00:00:00Z" }, after: S,
  }),
  tc("DENY", "학생이 대출완납 시각을 지운다 (24h 재대출 제한 우회)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, lastLoanRepaidAt: "2026-08-12T00:00:00Z" }, after: S,
  }),
  tc("DENY", "학생이 누적 급여 수령액을 위조한다 (백필 감사로그 오염)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, totalSalaryReceived: 1000 }, after: { ...S, totalSalaryReceived: 999999999 },
  }),

  // 💎 배당 멱등 원장 — 쓰면 지급 스킵(자해), 지우면 재지급(이득). 둘 다 막는다.
  tc("DENY", "학생이 배당 원장을 직접 만든다", {
    path: "/users/stu1/dividendLedger/2026-08", method: "create", as: "stu1",
    after: { monthKey: "2026-08", paid: { stockA: true } },
  }),
  tc("DENY", "학생이 배당 원장을 지워 재지급을 노린다", {
    path: "/users/stu1/dividendLedger/2026-08", method: "delete", as: "stu1",
    before: { monthKey: "2026-08", paid: { stockA: true } },
  }),
  tc("ALLOW", "🐤 학생이 자기 배당 원장을 읽는다 (정상 조회)", {
    path: "/users/stu1/dividendLedger/2026-08", method: "get", as: "stu1",
    before: { monthKey: "2026-08", paid: { stockA: true } },
  }),
  tc("DENY", "학생이 자기 email 을 바꾼다 (구 우회 매칭의 실제 통로였다)", {
    path: "/users/stu1", method: "update", as: "stu1",
    before: { ...S, email: "s1@x.kr" }, after: { ...S, email: "alchan21@x.kr" },
  }),

  // ── H. 2026-08-17 P0-A — "쓰기는 잠그고 읽기는 놔둔" 버그클래스 봉인 ──
  //   2026-07-19 하드닝은 jobs·storeItems·commonTasks 등의 **쓰기**를 resource.data.classCode 로
  //   잠갔지만, 읽기는 `if isSignedIn()` 그대로 두고 주석에 이유를 적어놨다:
  //   "읽기: 로그인한 사용자, classCode 쿼리 허용". 클라이언트 쿼리는 보안 통제가 아니다 —
  //   필터를 빼고 부르면 규칙이 허용하는 전부가 나온다. 아래가 그 회귀를 막는 자물쇠다.
  ...[
    ["jobs", "/jobs/j1", { classCode: "C1", name: "대통령", salary: 5000 }],
    ["storeItems", "/storeItems/i1", { classCode: "C1", name: "간식", price: 100 }],
    ["commonTasks", "/commonTasks/t1", { classCode: "C1", title: "독서" }],
    ["marketListings", "/marketListings/m1", { classCode: "C1", sellerId: "stu1", price: 50 }],
    ["marketOffers", "/marketOffers/o1", { classCode: "C1", buyerId: "stu1", offerPrice: 30 }],
  ].flatMap(([name, path, data]) => [
    tc("DENY", `타 학급 학생이 남의 학급 ${name} 를 읽는다`, {
      path, method: "get", as: "farStu", before: data,
    }),
    tc("ALLOW", `🐤 같은 학급 학생이 ${name} 를 읽는다 (정상 조회)`, {
      path, method: "get", as: "stu1", before: data,
    }),
  ]),
  tc("ALLOW", "🐤 클레임 경로로도 같은 학급 jobs 를 읽는다 (isSameClassFast 단락)", {
    path: "/jobs/j1", method: "get", as: "stu1", token: { classCode: "C1" },
    before: { classCode: "C1", name: "대통령" },
  }),
  tc("DENY", "클레임이 타 학급이면 jobs 읽기가 막힌다", {
    path: "/jobs/j1", method: "get", as: "farStu", token: { classCode: "C2" },
    before: { classCode: "C1", name: "대통령" },
  }),

  // goals 는 **필드가 아니라 문서 ID**(`{classCode}_goal`)로 스코프한다.
  //   필드 기반이면 목표를 아직 안 만든 학급이 getDoc 할 때 resource 가 null 이라
  //   "문서 없음"이 아니라 permission-denied 로 떨어진다.
  // ⚠️ **list(쿼리) 는 이 하네스로 검증할 수 없다.** :test API 에 method:"list" 를 주면
  //   평가할 문서가 없어 `resource.data.*` 가 무조건 오류→거부로 떨어진다. 즉 list DENY 케이스는
  //   전부 "통과"하지만 그건 봉인 때문이 아니라 하네스 때문이다 — 그래서 아예 넣지 않았다
  //   (같은 학급 ALLOW list 카나리아를 넣어보면 똑같이 실패하는 것으로 확인, 2026-08-17).
  //   필터된 쿼리가 실제로 통과한다는 근거는 **프로덕션 선례**다: laws 는 오래전부터
  //   `isSameClassFast(resource.data.classCode)` 규칙이고, OrganizationChart.js:130 이
  //   where("classCode","==",classCode) 로 목록을 정상 조회한다(라이브 기능).
  //   쿼리 단위 검증은 Emulator 기반 테스트로 옮길 때 제대로 붙일 것.
  tc("DENY", "타 학급 학생이 남의 학급 쿠폰 목표를 읽는다", {
    path: "/goals/C1_goal", method: "get", as: "farStu", before: { classCode: "C1", targetAmount: 1000 },
  }),
  tc("ALLOW", "🐤 같은 학급 학생이 자기 학급 쿠폰 목표를 읽는다", {
    path: "/goals/C1_goal", method: "get", as: "stu1", before: { classCode: "C1", targetAmount: 1000 },
  }),
  tc("ALLOW", "🐤 아직 만들지 않은 자기 학급 목표를 읽어도 규칙이 막지 않는다(신규 학급)", {
    path: "/goals/C1_goal", method: "get", as: "stu1",
  }),
  tc("DENY", "classCode 필드만 자기 학급으로 위장한 목표 문서는 못 읽는다(ID 기준)", {
    path: "/goals/C2_goal", method: "get", as: "stu1", before: { classCode: "C1" },
  }),

  tc("ALLOW", "🐤 클레임 경로로도 자기 학급 목표를 읽는다 (token.classCode 단락)", {
    path: "/goals/C1_goal", method: "get", as: "stu1", token: { classCode: "C1" },
    before: { classCode: "C1" },
  }),
  tc("DENY", "클레임이 비었을 때 '_goal' 문서로 우회하지 못한다", {
    path: "/goals/_goal", method: "get", as: "farStu", token: { classCode: "" },
    before: { classCode: "C1" },
  }),
  tc("DENY", "학급코드 없는 계정이 'salarySettings_' 껍데기 문서를 쓴다", {
    path: "/settings/salarySettings_", method: "update", as: "tchNoClass",
    before: { taxRate: 0.1 }, after: { taxRate: 0.9 },
  }),
  tc("DENY", "타 학급 학생이 남의 학급 세율 설정을 읽는다", {
    path: "/taxSettings/C1", method: "get", as: "farStu", before: { netAssetTaxRate: 0.5 },
  }),
  tc("ALLOW", "🐤 같은 학급 학생이 세율 설정을 읽는다", {
    path: "/taxSettings/C1", method: "get", as: "stu1", before: { netAssetTaxRate: 0.5 },
  }),

  // ── I. 2026-08-17 P0-B — 죽은 컬렉션(라이브 문서 0~1건, 코드 참조 0건) 봉인 ──
  //   되살릴 땐 블록을 지우지 말고 스코프를 넣을 것. 지금은 "지뢰"만 제거한 상태다.
  ...[
    ["realEstate", "/realEstate/p1"],
    ["trials", "/trials/tr1"],
    ["learningMaterials", "/learningMaterials/lm1"],
    ["MarketCondition", "/MarketCondition/mc1"],
    ["auctions(top-level)", "/auctions/a1"],
  ].flatMap(([name, path]) => [
    tc("DENY", `학생이 죽은 컬렉션 ${name} 를 읽는다`, {
      path, method: "get", as: "stu1", before: { classCode: "C1" },
    }),
    tc("DENY", `교사도 죽은 컬렉션 ${name} 에 쓸 수 없다`, {
      path, method: "create", as: "tch1", after: { classCode: "C1" },
    }),
  ]),
  tc("DENY", "학생이 죽은 trials 에 문서를 만든다 (구 create: isSignedIn 통로)", {
    path: "/trials/tr2", method: "create", as: "stu1", after: { classCode: "C1" },
  }),

  // ── J. 2026-08-17 P0-C — 전역 설정 쓰기 좁히기 ──
  //   `isAdmin()` 과 3항연산자의 `: true` 분기가 "승인된 교사 = 전국 설정 관리자"를 뜻했다.
  //   전국 개방 시 온보딩 자동화보다 **먼저** 좁혀야 하는 곳.
  tc("DENY", "교사가 전국 스케줄러 방학모드를 끈다 (Settings/scheduler)", {
    path: "/Settings/scheduler", method: "update", as: "tch1",
    before: { vacationMode: true }, after: { vacationMode: false, updatedBy: "tch1" },
  }),
  tc("DENY", "교사가 교사 가입 거부명단을 조작한다 (Settings/rejectedTeachers)", {
    path: "/Settings/rejectedTeachers", method: "update", as: "tch1",
    before: { list: [] }, after: { list: ["x"] },
  }),
  tc("ALLOW", "🐤 슈퍼관리자는 스케줄러 설정을 바꾼다", {
    path: "/Settings/scheduler", method: "update", as: "sup1",
    before: { vacationMode: true }, after: { vacationMode: false },
  }),
  tc("ALLOW", "🐤 학생 접속 하트비트는 그대로 동작한다 (주식 스케줄러 트리거)", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" },
    after: { lastActiveAt: NOW, lastActiveUserId: "stu1" },
  }),
  tc("DENY", "학생이 activeStatus 에 임의 필드를 주입한다", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" },
    after: { lastActiveAt: NOW, lastActiveUserId: "stu1", vacationMode: false },
  }),

  tc("DENY", "교사가 전국 학급코드 목록을 수정한다 (settings/classCodes)", {
    path: "/settings/classCodes", method: "update", as: "tch1",
    before: { validCodes: ["C1"] }, after: { validCodes: ["C1", "C9"] },
  }),
  tc("DENY", "교사가 전국 학급코드 목록을 삭제한다 (전역 DoS)", {
    path: "/settings/classCodes", method: "delete", as: "tch1", before: { validCodes: ["C1"] },
  }),
  tc("ALLOW", "🐤 슈퍼관리자는 학급코드를 추가한다 (UI 도 이미 슈퍼 전용)", {
    path: "/settings/classCodes", method: "update", as: "sup1",
    before: { validCodes: ["C1"] }, after: { validCodes: ["C1", "C9"] },
  }),
  tc("DENY", "교사가 주식거래소 전역 설정을 바꾼다 (settings/stockExchange)", {
    path: "/settings/stockExchange", method: "update", as: "tch1",
    before: { relistPriceMultiplier: 1 }, after: { relistPriceMultiplier: 99 },
  }),
  tc("DENY", "교사가 무접미 salarySettings(전 학급 폴백)를 덮어쓴다", {
    path: "/settings/salarySettings", method: "update", as: "tch1",
    before: { maxJobsPerStudent: 5 }, after: { maxJobsPerStudent: 99 },
  }),
  tc("ALLOW", "🐤 교사가 쿠폰 가치를 저장한다 (settings/mainSettings 정상 기능)", {
    path: "/settings/mainSettings", method: "update", as: "tch1",
    before: { couponValue: 1000 }, after: { couponValue: 2000, updatedAt: NOW },
  }),
  tc("ALLOW", "🐤 교사가 화폐 단위를 저장한다 (settings/mainSettings 정상 기능)", {
    path: "/settings/mainSettings", method: "update", as: "tch1",
    before: { couponValue: 1000 }, after: { couponValue: 1000, currencyUnit: "알", updatedAt: NOW },
  }),
  tc("DENY", "교사가 mainSettings 에 임의 키를 주입한다", {
    path: "/settings/mainSettings", method: "update", as: "tch1",
    before: { couponValue: 1000 }, after: { couponValue: 1000, isSuperAdmin: true },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 급여설정을 저장한다 (기존 기능 유지)", {
    path: "/settings/salarySettings_C1", method: "update", as: "tch1",
    before: { taxRate: 0.1 }, after: { taxRate: 0.2 },
  }),
  tc("DENY", "교사가 타 학급 급여설정을 저장한다", {
    path: "/settings/salarySettings_C2", method: "update", as: "tch1",
    before: { taxRate: 0.1 }, after: { taxRate: 0.9 },
  }),

  // ── K. 2026-08-17 Gemini 교차검증 반영 ──
  // playlist: 부모 방은 학급 스코프인데 하위 컬렉션만 열려 있었다(서브컬렉션 누락 버그클래스)
  tc("DENY", "타 학급 학생이 남의 학급 음악방 재생목록을 읽는다", {
    path: "/musicRooms/room1/playlist/s1", method: "get", as: "farStu",
    gets: [{ path: "/musicRooms/room1", data: { classCode: "C1", pricePerSong: 0, teacherId: "tch1" } }],
    before: { title: "곡" },
  }),
  tc("DENY", "타 학급 학생이 남의 학급 무료 음악방에 곡을 등록한다 (전국 스팸 통로)", {
    path: "/musicRooms/room1/playlist/s2", method: "create", as: "farStu",
    gets: [{ path: "/musicRooms/room1", data: { classCode: "C1", pricePerSong: 0, teacherId: "tch1" } }],
    after: { videoId: "v", title: "t", paidAmount: 0, requesterId: "farStu" },
  }),
  tc("ALLOW", "🐤 같은 학급 학생이 무료 음악방에 곡을 등록한다 (정상 기능)", {
    path: "/musicRooms/room1/playlist/s3", method: "create", as: "stu1",
    gets: [{ path: "/musicRooms/room1", data: { classCode: "C1", pricePerSong: 0, teacherId: "tch1" } }],
    after: { videoId: "v", title: "t", paidAmount: 0, requesterId: "stu1" },
  }),
  // goals 쓰기 — 읽기는 잠갔는데 create/update/delete 가 학급을 안 봤다
  tc("DENY", "교사가 타 학급 쿠폰 목표를 선점 생성한다", {
    path: "/goals/C2_goal", method: "create", as: "tch1", after: { targetAmount: 1, classCode: "C2" },
  }),
  tc("DENY", "교사가 타 학급 쿠폰 목표를 수정한다", {
    path: "/goals/C2_goal", method: "update", as: "tch1",
    before: { targetAmount: 1000 }, after: { targetAmount: 1 },
  }),
  tc("DENY", "교사가 타 학급 쿠폰 목표를 삭제한다", {
    path: "/goals/C2_goal", method: "delete", as: "tch1", before: { targetAmount: 1000 },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 쿠폰 목표를 만든다 (정상 기능)", {
    path: "/goals/C1_goal", method: "create", as: "tch1", after: { targetAmount: 1000, classCode: "C1" },
  }),
  // hasOnly 를 update 에선 바뀐 키에만 — 레거시 필드가 있어도 정상 저장돼야 한다
  tc("ALLOW", "🐤 mainSettings 에 레거시 필드가 있어도 쿠폰가치 저장이 된다", {
    path: "/settings/mainSettings", method: "update", as: "tch1",
    before: { couponValue: 1000, legacyField: "옛날필드", createdAt: NOW },
    after: { couponValue: 2000, legacyField: "옛날필드", createdAt: NOW, updatedAt: NOW },
  }),
  tc("DENY", "레거시 필드가 있어도 임의 키 주입은 여전히 막힌다", {
    path: "/settings/mainSettings", method: "update", as: "tch1",
    before: { couponValue: 1000, legacyField: "옛날필드" },
    after: { couponValue: 1000, legacyField: "옛날필드", isSuperAdmin: true },
  }),
  tc("ALLOW", "🐤 activeStatus 에 레거시 필드가 있어도 하트비트가 동작한다", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x", legacyPing: 1 },
    after: { lastActiveAt: NOW, lastActiveUserId: "stu1", legacyPing: 1 },
  }),

  // ── L. 2026-08-17 codex 교차검증 반영 ──
  // hasOnly 는 "이 키들만"이지 "이 키들이 있어야"가 아니다 → 빈 문서 덮어쓰기로 스케줄러 정지
  tc("DENY", "학생이 activeStatus 를 빈 문서로 덮어 주식 시세를 멈춘다", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" }, after: {},
  }),
  tc("DENY", "학생이 activeStatus 의 lastActiveAt 만 지운다", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" }, after: { lastActiveUserId: "stu1" },
  }),
  tc("DENY", "학생이 남의 uid 로 하트비트를 위조한다", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" },
    after: { lastActiveAt: NOW, lastActiveUserId: "stu2" },
  }),
  tc("DENY", "학생이 미래 시각을 박아 스케줄러를 상시 깨운다", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" },
    after: { lastActiveAt: "2099-01-01T00:00:00Z", lastActiveUserId: "stu1" },
  }),
  tc("DENY", "학생이 lastActiveAt 을 문자열로 넣는다 (타입 혼동)", {
    path: "/Settings/activeStatus", method: "update", as: "stu1",
    before: { lastActiveAt: NOW, lastActiveUserId: "x" },
    after: { lastActiveAt: "아무거나", lastActiveUserId: "stu1" },
  }),
  // settings 읽기도 크로스테넌트였다
  tc("DENY", "학생이 타 학급 급여설정(세율·급여상한)을 읽는다", {
    path: "/settings/salarySettings_C2", method: "get", as: "stu1", before: { taxRate: 0.1 },
  }),
  tc("DENY", "학생이 타 학급 메뉴잠금 목록을 읽는다", {
    path: "/settings/menuLocks_C2", method: "get", as: "stu1", before: { lockedItemIds: ["banking"] },
  }),
  tc("ALLOW", "🐤 학생이 자기 학급 메뉴잠금을 읽는다 (사이드바 정상 동작)", {
    path: "/settings/menuLocks_C1", method: "get", as: "stu1", before: { lockedItemIds: [] },
  }),
  tc("ALLOW", "🐤 학생이 화폐단위/쿠폰가치를 읽는다 (전역 공용)", {
    path: "/settings/mainSettings", method: "get", as: "stu1", before: { couponValue: 1000 },
  }),
  // 학급별 화폐 단위(2026-10-02) — 전역 mainSettings.currencyUnit 을 한 반 교사가 바꾸면 전 학급이 바뀌던 문제.
  //   classSettings/{cc}/settings/display 로 옮겼다: 같은 학급 읽기 · 자기 학급 교사만 쓰기.
  tc("ALLOW", "🐤 교사가 자기 학급 화폐 단위를 저장한다", {
    path: "/classSettings/C1/settings/display", method: "create", as: "tch1", after: { currencyUnit: "골드" },
  }),
  tc("ALLOW", "🐤 학생이 자기 학급 화폐 단위를 읽는다", {
    path: "/classSettings/C1/settings/display", method: "get", as: "stu1", before: { currencyUnit: "골드" },
  }),
  tc("DENY", "다른 학급 교사가 이 학급 화폐 단위를 바꾼다", {
    path: "/classSettings/C1/settings/display", method: "update", as: "tch2",
    before: { currencyUnit: "골드" }, after: { currencyUnit: "복" },
  }),
  tc("DENY", "학생이 자기 학급 화폐 단위를 바꾼다", {
    path: "/classSettings/C1/settings/display", method: "update", as: "stu1",
    before: { currencyUnit: "골드" }, after: { currencyUnit: "복" },
  }),
  tc("DENY", "다른 학급 학생이 이 학급 화폐 단위를 읽는다", {
    path: "/classSettings/C2/settings/display", method: "get", as: "stu1", before: { currencyUnit: "콩" },
  }),
  // 학급별 쿠폰 가치(2026-10-02) — 전역 mainSettings.couponValue 를 3학급이 같이 쓰던 문제.
  tc("ALLOW", "🐤 교사가 자기 학급 쿠폰 가치를 정한다", {
    path: "/classSettings/C1/settings/coupon", method: "create", as: "tch1", after: { couponValue: 1500 },
  }),
  tc("ALLOW", "🐤 학생이 자기 학급 쿠폰 가치를 읽는다", {
    path: "/classSettings/C1/settings/coupon", method: "get", as: "stu1", before: { couponValue: 1500 },
  }),
  tc("DENY", "다른 학급 교사가 이 학급 쿠폰 가치를 바꾼다", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "tch2",
    before: { couponValue: 1500 }, after: { couponValue: 999999 },
  }),
  tc("DENY", "학생이 자기 학급 쿠폰 가치를 올린다 (현금 발행)", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "stu1",
    before: { couponValue: 1500 }, after: { couponValue: 999999 },
  }),
  tc("DENY", "교사가 쿠폰 가치를 상한(100만) 넘게 정한다", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "tch1",
    before: { couponValue: 1500 }, after: { couponValue: 1000001 },
  }),
  tc("DENY", "교사가 쿠폰 가치를 0 으로 정한다", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "tch1",
    before: { couponValue: 1500 }, after: { couponValue: 0 },
  }),
  tc("DENY", "교사가 쿠폰 가치를 소수로 정한다", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "tch1",
    before: { couponValue: 1500 }, after: { couponValue: 1500.5 },
  }),
  tc("DENY", "교사가 쿠폰 가치를 문자열로 정한다", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "tch1",
    before: { couponValue: 1500 }, after: { couponValue: "1500" },
  }),
  tc("DENY", "교사가 쿠폰 문서에 다른 키를 끼워 넣는다", {
    path: "/classSettings/C1/settings/coupon", method: "update", as: "tch1",
    before: { couponValue: 1500 }, after: { couponValue: 1500, bonus: 1 },
  }),
  tc("DENY", "다른 학급 학생이 이 학급 쿠폰 가치를 읽는다", {
    path: "/classSettings/C2/settings/coupon", method: "get", as: "stu1", before: { couponValue: 1500 },
  }),
  tc("ALLOW", "🐤 학생이 학급코드 목록을 읽는다 (가입 시 코드 검증)", {
    path: "/settings/classCodes", method: "get", as: "stu1", before: { validCodes: ["C1"] },
  }),
  // laws 빈 학급코드 스팸
  tc("DENY", "user 문서 없는 계정이 classCode 빈 법안을 만든다 (무스코프 스팸)", {
    path: "/laws/l9", method: "create", as: "ghost", after: { classCode: "", title: "스팸" },
  }),

  // platformApps — 2026-08-17 신설. 전국 사이드바를 좌우하므로 쓰기는 슈퍼관리자만.
  tc("ALLOW", "🐤 학생이 학습앱 레지스트리를 읽는다 (사이드바 목록)", {
    path: "/platformApps/_registry", method: "get", as: "stu1", before: { apps: [] },
  }),
  tc("DENY", "교사가 전국 학습앱 레지스트리를 수정한다", {
    path: "/platformApps/_registry", method: "update", as: "tch1",
    before: { apps: [] }, after: { apps: [{ id: "x", label: "x", url: "https://x/" }] },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 학습앱 레지스트리를 수정한다", {
    path: "/platformApps/_registry", method: "update", as: "sup1",
    before: { apps: [] }, after: { apps: [{ id: "x", label: "x", url: "https://x/" }] },
  }),

  // platformAppPolicies — 2026-08-20 신설(AAP v1). 집행 정책(kill switch·실행URL·캡).
  //   카탈로그와 달리 **읽기도 잠근다**: 캡을 노출하면 "얼마까지 긁을 수 있는지"를 알려준다.
  tc("DENY", "학생이 앱 집행 정책을 읽는다 (캡·kill switch 노출)", {
    path: "/platformAppPolicies/siteGuguGuardians", method: "get", as: "stu1",
    before: { status: "active", dailyCashCap: 0 },
  }),
  tc("DENY", "교사가 앱 집행 정책을 읽는다", {
    path: "/platformAppPolicies/siteGuguGuardians", method: "get", as: "tch1",
    before: { status: "active", dailyCashCap: 0 },
  }),
  tc("DENY", "교사가 앱 실행 URL 을 바꾼다 (fragment 토큰 탈취 경로)", {
    path: "/platformAppPolicies/siteGuguGuardians", method: "update", as: "tch1",
    before: { status: "active", launchUrl: "https://iw-lab.github.io/gugu-guardians/" },
    after: { status: "active", launchUrl: "https://evil.example/" },
  }),
  tc("DENY", "학생이 앱 정책 문서를 새로 만든다", {
    path: "/platformAppPolicies/fake", method: "create", as: "stu1",
    after: { status: "active", aapEnabled: true, launchUrl: "https://evil.example/" },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 앱을 끈다 (kill switch)", {
    path: "/platformAppPolicies/siteGuguGuardians", method: "update", as: "sup1",
    before: { status: "active" }, after: { status: "disabled" },
  }),

  // appAchievements — 2026-08-20 신설(AAP v1 · P1-7). "무엇을 얼마에 준다"는 서버만 안다.
  //   금액표가 읽히면 학생은 제일 비싼 성취만 노린다. 쓰기가 열리면 그게 곧 화폐 발행이다.
  tc("DENY", "학생이 성취 금액표를 읽는다", {
    path: "/appAchievements/siteGuguGuardians/items/first_clear", method: "get", as: "stu1",
    before: { rewardType: "cash", amount: 1000, maxPerDay: 1 },
  }),
  tc("DENY", "교사가 성취 금액표를 읽는다", {
    path: "/appAchievements/siteGuguGuardians/items/first_clear", method: "get", as: "tch1",
    before: { rewardType: "cash", amount: 1000, maxPerDay: 1 },
  }),
  tc("DENY", "교사가 성취 금액을 올린다 (화폐 발행)", {
    path: "/appAchievements/siteGuguGuardians/items/first_clear", method: "update", as: "tch1",
    before: { rewardType: "cash", amount: 1000, maxPerDay: 1 },
    after: { rewardType: "cash", amount: 19999, maxPerDay: 50 },
  }),
  tc("DENY", "학생이 성취를 새로 만든다", {
    path: "/appAchievements/siteGuguGuardians/items/mine", method: "create", as: "stu1",
    after: { rewardType: "cash", amount: 20000, maxPerDay: 50 },
  }),
  tc("DENY", "학생이 성취를 지운다 (지급 거부 유발)", {
    path: "/appAchievements/siteGuguGuardians/items/first_clear", method: "delete", as: "stu1",
    before: { rewardType: "cash", amount: 1000 },
  }),
  tc("DENY", "교사가 앱 성취 부모 문서를 만든다", {
    path: "/appAchievements/newapp", method: "create", as: "tch1",
    after: { note: "x" },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 성취를 등록한다 (정상 운영)", {
    path: "/appAchievements/siteGuguGuardians/items/first_clear", method: "create", as: "sup1",
    after: { rewardType: "cash", amount: 1000, maxPerDay: 1, active: true },
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 성취를 끈다", {
    path: "/appAchievements/siteGuguGuardians/items/first_clear", method: "update", as: "sup1",
    before: { rewardType: "cash", amount: 1000, active: true },
    after: { rewardType: "cash", amount: 1000, active: false },
  }),

  // 💸 AAP 보상 계열 — 2026-08-21 신설(P1-2). **다섯 컬렉션 전부 서버 전용.**
  //   하나라도 열리면 나머지 넷의 방어가 무의미해진다:
  //   실행권을 읽으면 남의 uid 를 알고, 원장을 지우면 멱등이 풀려 재지급되고,
  //   카운터를 지우면 캡이 리셋되고, 버킷을 지우면 레이트리밋이 사라진다.
  tc("DENY", "학생이 남의 실행권(세션)을 읽는다 (uid 노출)", {
    path: "/aapRewardSessions/jti1", method: "get", as: "stu1",
    before: { uid: "stu2", appId: "siteGuguGuardians", classCode: "C1", exp: 4102444800 },
  }),
  tc("DENY", "학생이 실행권의 소비 표식을 지운다 (같은 토큰 재사용)", {
    path: "/aapRewardSessions/jti1", method: "update", as: "stu1",
    before: { uid: "stu1", appId: "siteGuguGuardians", consumedGrantId: "g1" },
    after: { uid: "stu1", appId: "siteGuguGuardians" },
  }),
  tc("DENY", "학생이 지급 원장을 지운다 (멱등이 풀려 재지급된다)", {
    path: "/appRewardGrants/abc123", method: "delete", as: "stu1",
    before: { uid: "stu1", amount: 1000, rewardType: "cash" },
  }),
  tc("DENY", "학생이 지급 원장을 읽는다", {
    path: "/appRewardGrants/abc123", method: "get", as: "stu1",
    before: { uid: "stu1", amount: 1000 },
  }),
  tc("DENY", "교사가 지급 원장을 위조한다 (화폐 발행 기록)", {
    path: "/appRewardGrants/fake", method: "create", as: "tch1",
    after: { uid: "stu1", amount: 20000, rewardType: "cash" },
  }),
  tc("DENY", "학생이 자기 앱별 카운터를 지운다 (앱 하루 한도 리셋)", {
    path: "/appRewardSubjects/stu1_siteGuguGuardians", method: "delete", as: "stu1",
    before: { uid: "stu1", day: "20260821", cash: 10000 },
  }),
  tc("DENY", "학생이 자기 앱별 카운터를 0 으로 되돌린다", {
    path: "/appRewardSubjects/stu1_siteGuguGuardians", method: "update", as: "stu1",
    before: { uid: "stu1", day: "20260821", cash: 10000 },
    after: { uid: "stu1", day: "20260821", cash: 0 },
  }),
  tc("DENY", "학생이 학급 폭주 차단기를 되돌린다", {
    path: "/appRewardCounters/20260821_class_C1", method: "update", as: "stu1",
    before: { day: "20260821", cash: 2000000 }, after: { day: "20260821", cash: 0 },
  }),
  tc("DENY", "교사가 앱 폭주 차단기를 되돌린다", {
    path: "/appRewardCounters/20260821_app_siteGuguGuardians", method: "update", as: "tch1",
    before: { day: "20260821", cash: 4000000 }, after: { day: "20260821", cash: 0 },
  }),
  tc("DENY", "학생이 자기 레이트리밋 버킷을 채운다", {
    path: "/aapRateLimits/stu1_siteGuguGuardians", method: "update", as: "stu1",
    before: { tokens: 0, lastRefillMs: 1 }, after: { tokens: 30, lastRefillMs: 1 },
  }),
  // ⚠️ 슈퍼관리자도 못 쓴다 — 이 컬렉션들은 **서버(Admin SDK)만** 다룬다.
  //    사람이 손으로 고칠 수 있으면 그 자리가 곧 우회로다(원장은 감사 대상이기도 하다).
  tc("DENY", "슈퍼관리자도 지급 원장을 손대지 못한다 (append-only 감사 원장)", {
    path: "/appRewardGrants/abc123", method: "update", as: "sup1",
    before: { uid: "stu1", amount: 1000 }, after: { uid: "stu1", amount: 999999 },
  }),

  // 📚 학습기록(P1-3) — 쓰기는 서버 전용, 읽기는 본인·담임만.
  tc("ALLOW", "🐤 학생이 자기 학습기록을 읽는다", {
    path: "/classes/C1/learningStats/stu1/days/20260821/apps/siteGuguGuardians", method: "get", as: "stu1",
    before: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians", sec: 300 },
  }),
  tc("ALLOW", "🐤 담임이 자기 반 학생의 학습기록을 읽는다", {
    path: "/classes/C1/learningStats/stu1/days/20260821/apps/siteGuguGuardians", method: "get", as: "tch1",
    before: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians", sec: 300 },
  }),
  // ⚠️ 활동로그(거래)는 학급 공개지만 학습기록은 **개인의 수행**이다.
  tc("DENY", "같은 반 학생이 남의 학습기록을 읽는다", {
    path: "/classes/C1/learningStats/stu2/days/20260821/apps/siteGuguGuardians", method: "get", as: "stu1",
    before: { classCode: "C1", uid: "stu2", date: "20260821", appId: "siteGuguGuardians", sec: 300 },
  }),
  tc("DENY", "타 학급 교사가 학습기록을 읽는다", {
    path: "/classes/C2/learningStats/stuX/days/20260821/apps/siteGuguGuardians", method: "get", as: "tch1",
    before: { classCode: "C2", uid: "stuX", date: "20260821", appId: "siteGuguGuardians", sec: 300 },
  }),
  tc("DENY", "학생이 자기 학습시간을 적는다 (통계가 자기신고가 된다)", {
    path: "/classes/C1/learningStats/stu1/days/20260821/apps/siteGuguGuardians", method: "update", as: "stu1",
    before: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians", sec: 300 },
    after: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians", sec: 99999 },
  }),
  tc("DENY", "교사도 학습기록을 고치지 못한다 (고칠 수 있는 통계는 통계가 아니다)", {
    path: "/classes/C1/learningStats/stu1/days/20260821/apps/siteGuguGuardians", method: "update", as: "tch1",
    before: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians", sec: 300 },
    after: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians", sec: 0 },
  }),
  tc("DENY", "학생이 학습기록을 지운다", {
    path: "/classes/C1/learningStats/stu1/days/20260821/apps/siteGuguGuardians", method: "delete", as: "stu1",
    before: { classCode: "C1", uid: "stu1", date: "20260821", appId: "siteGuguGuardians" },
  }),
  // 원시 이벤트는 읽기도 닫는다 — "누가 언제 무엇을 했는지"가 한 문서에 모여 있다.
  tc("DENY", "학생이 학습 원시 이벤트를 읽는다", {
    path: "/appLearningEvents/e1", method: "get", as: "stu1",
    before: { classCode: "C1", uid: "stu1", appId: "siteGuguGuardians", kind: "clear" },
  }),
  tc("DENY", "교사가 학습 원시 이벤트를 읽는다 (집계로 본다)", {
    path: "/appLearningEvents/e1", method: "get", as: "tch1",
    before: { classCode: "C1", uid: "stu1", appId: "siteGuguGuardians", kind: "clear" },
  }),
  tc("DENY", "학생이 학습 원시 이벤트를 위조한다", {
    path: "/appLearningEvents/e2", method: "create", as: "stu1",
    after: { classCode: "C1", uid: "stu1", appId: "siteGuguGuardians", kind: "clear", sec: 9999 },
  }),

  // ↩️ 환수 역원장(appRewardClawbacks) — P1-9b. 읽기만 교사에게 연다.
  tc("ALLOW", "🐤 교사가 환수 기록을 읽는다 (무엇을 되돌렸는지 봐야 한다)", {
    path: "/appRewardClawbacks/" + "a".repeat(64), method: "get", as: "tch1",
    before: { grantId: "a".repeat(64), uid: "stu1", classCode: "C1", recoveredAmount: 1000 },
  }),
  tc("DENY", "타 학급 교사가 환수 기록을 읽는다 (학생 uid·사유 원문 유출)", {
    path: "/appRewardClawbacks/" + "c".repeat(64), method: "get", as: "tch1",
    before: { grantId: "c".repeat(64), uid: "stuX", classCode: "C2", recoveredAmount: 1000,
              reason: "다른 반 사정" },
  }),
  tc("DENY", "학생이 환수 기록을 읽는다", {
    path: "/appRewardClawbacks/" + "a".repeat(64), method: "get", as: "stu1",
    before: { grantId: "a".repeat(64), uid: "stu1", classCode: "C1" },
  }),
  tc("DENY", "교사가 환수 기록을 지운다 (되돌린 사실을 지운다)", {
    path: "/appRewardClawbacks/" + "a".repeat(64), method: "delete", as: "tch1",
    before: { grantId: "a".repeat(64), uid: "stu1", classCode: "C1" },
  }),
  tc("DENY", "교사가 환수 기록을 위조한다 (안 되돌리고 되돌린 척)", {
    path: "/appRewardClawbacks/" + "b".repeat(64), method: "create", as: "tch1",
    after: { grantId: "b".repeat(64), uid: "stu1", classCode: "C1", recoveredAmount: 9999 },
  }),
  // ⚠️ 이중 환수 방어가 이 문서의 존재 자체라, 슈퍼관리자도 못 지운다.
  tc("DENY", "슈퍼관리자도 환수 기록을 지우지 못한다 (지우면 두 번 빼진다)", {
    path: "/appRewardClawbacks/" + "a".repeat(64), method: "delete", as: "sup1",
    before: { grantId: "a".repeat(64), uid: "stu1", classCode: "C1" },
  }),

  // 🚨 차단기 경보(platformAlerts) — 읽기만 교사에게 연다. P1-9.
  tc("ALLOW", "🐤 교사가 차단기 경보를 읽는다 (사고를 봐야 조치가 된다)", {
    path: "/platformAlerts/20260821_siteGuguGuardians_cash_trip", method: "get", as: "tch1",
    before: { kind: "cash_trip", appId: "siteGuguGuardians", day: "20260821", observed: 3200000 },
  }),
  tc("DENY", "학생이 차단기 경보를 읽는다", {
    path: "/platformAlerts/20260821_siteGuguGuardians_cash_trip", method: "get", as: "stu1",
    before: { kind: "cash_trip", appId: "siteGuguGuardians", day: "20260821" },
  }),
  tc("DENY", "교사가 차단기 경보를 지운다 (사고 기록 은폐)", {
    path: "/platformAlerts/20260821_siteGuguGuardians_cash_trip", method: "delete", as: "tch1",
    before: { kind: "cash_trip", appId: "siteGuguGuardians", day: "20260821" },
  }),
  tc("DENY", "교사가 차단기 경보를 위조한다", {
    path: "/platformAlerts/20260821_siteX_cash_trip", method: "create", as: "tch1",
    after: { kind: "cash_trip", appId: "siteX", day: "20260821", observed: 0 },
  }),
  // 🚨 차단 플래그는 카운터 문서에 얹혀 있다 — 그걸 지우면 차단이 풀린다.
  tc("DENY", "교사가 앱 차단 플래그를 내린다 (자동 차단 해제)", {
    path: "/appRewardCounters/20260821_app_siteGuguGuardians", method: "update", as: "tch1",
    before: { day: "20260821", cash: 3200000, cashTripped: true },
    after: { day: "20260821", cash: 3200000, cashTripped: false },
  }),
  // 🎫 발급 버킷은 해시 키(tok_…)라 종전 케이스와 문서 id 모양이 다르다. 같은 컬렉션이므로
  //    같은 규칙에 걸려야 한다 — 키 모양이 바뀌었다고 구멍이 생기지 않는지 본다.
  tc("DENY", "학생이 발급 레이트리밋 버킷을 채운다 (해시 키)", {
    path: "/aapRateLimits/tok_d5452366ff6c550aa6c65d3d216c9cba", method: "update", as: "stu1",
    before: { tokens: 0, lastRefillMs: 1 }, after: { tokens: 20, lastRefillMs: 1 },
  }),

  // menuLocks — 교사 메뉴 잠금. 종전 규칙의 \`: true\` 분기로 **타 학급 것도 쓸 수 있었다**.
  tc("ALLOW", "🐤 교사가 자기 학급 메뉴 잠금을 저장한다 (정상 기능)", {
    path: "/settings/menuLocks_C1", method: "update", as: "tch1",
    before: { lockedItemIds: [] }, after: { lockedItemIds: ["siteArtOn"], classCode: "C1" },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 메뉴 잠금을 처음 만든다 (문서 부재 → create)", {
    path: "/settings/menuLocks_C1", method: "create", as: "tch1",
    after: { lockedItemIds: ["siteArtOn"], classCode: "C1" },
  }),
  tc("DENY", "교사가 타 학급 메뉴를 임의로 숨긴다 (menuLocks 교차학급)", {
    path: "/settings/menuLocks_C2", method: "update", as: "tch1",
    before: { lockedItemIds: [] }, after: { lockedItemIds: ["banking"], classCode: "C2" },
  }),
  tc("DENY", "교사가 타 학급 메뉴 잠금을 삭제한다", {
    path: "/settings/menuLocks_C2", method: "delete", as: "tch1", before: { lockedItemIds: ["banking"] },
  }),

  // laws — 읽기는 이미 스코프였는데 update/delete 가 학급을 안 봤다(죽은 경로가 아니라 라이브)
  tc("DENY", "교사가 타 학급 법안을 승인한다", {
    path: "/laws/l1", method: "update", as: "tch1",
    before: { classCode: "C2", status: "pending" },
    after: { classCode: "C2", status: "final_approved" },
  }),
  tc("DENY", "교사가 타 학급 법안을 삭제한다", {
    path: "/laws/l1", method: "delete", as: "tch1", before: { classCode: "C2" },
  }),
  tc("DENY", "교사가 자기 학급 법안의 classCode 를 타 학급으로 옮긴다", {
    path: "/laws/l1", method: "update", as: "tch1",
    before: { classCode: "C1", status: "pending" },
    after: { classCode: "C2", status: "pending" },
  }),
  tc("DENY", "교사가 타 학급 이름표로 법안을 만든다", {
    path: "/laws/l2", method: "create", as: "tch1", after: { classCode: "C2", title: "위조법" },
  }),
  tc("ALLOW", "🐤 교사가 자기 학급 법안을 승인한다 (정상 기능)", {
    path: "/laws/l1", method: "update", as: "tch1",
    before: { classCode: "C1", status: "pending" },
    after: { classCode: "C1", status: "final_approved" },
  }),
  tc("ALLOW", "🐤 학생이 자기 학급 법안을 발의한다 (국회 정상 기능)", {
    path: "/laws/l3", method: "create", as: "stu1", after: { classCode: "C1", title: "청소법" },
  }),
  // ────────────────────────────────────────────────────────────
  // 🏛️ 알찬광장 (2026-08-27 신설) — 선생님만의 공간
  //   여기엔 다른 반 운영 이야기와 교사 실명이 그대로 오간다. 학생 차단이 핵심이다.
  // ────────────────────────────────────────────────────────────
  tc("ALLOW", "🐤 교사가 광장 글을 읽는다 (광장 정상 기능)", {
    path: "/plazaPosts/p1", method: "get", as: "tch1",
    before: { authorUid: "tch2", title: "건의", content: "x", status: "received", likedBy: [] },
    actors: ["tch2"],
  }),
  tc("ALLOW", "🐤 타 학급 교사도 광장 글을 읽는다 (학급을 가로지르는 게 요점)", {
    path: "/plazaPosts/p1", method: "get", as: "tch2",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    actors: ["tch1"],
  }),
  tc("DENY", "학생이 광장 글을 읽는다 (교사 실명·타 학급 운영 이야기 유출)", {
    path: "/plazaPosts/p1", method: "get", as: "stu1",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    actors: ["tch1"],
  }),
  tc("DENY", "미승인 교사가 광장 글을 읽는다 (교사 자가가입이 열려 있다)", {
    path: "/plazaPosts/p1", method: "get", as: "tchPending",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    actors: ["tch1"],
  }),
  tc("ALLOW", "🐤 교사가 자기 이름으로 글을 쓴다", {
    path: "/plazaPosts/p2", method: "create", as: "tch1",
    after: { authorUid: "tch1", authorName: "교사1", title: "건의", content: "x", status: "received", likedBy: [] },
  }),
  // 🔴 2026-08-27 Gemini 레인 CRITICAL: create 가 `likedBy` 를 안 봐서 **처음부터 남의 공감을
  //    채워 넣을 수 있었다**. update 쪽 likeOnlyChange() 가 아무리 엄해도 생성이 열려 있으면 소용없다.
  tc("DENY", "글을 만들 때 남의 공감을 미리 심는다 (create 가 likedBy 를 안 보던 구멍)", {
    path: "/plazaPosts/p2", method: "create", as: "tch1",
    after: { authorUid: "tch1", authorName: "교사1", title: "건의", content: "x", status: "received",
             likedBy: ["tch2", "sup1"] },
  }),
  tc("DENY", "uid 는 내 것인데 **이름만 남의 것**으로 글을 쓴다 (사칭)", {
    path: "/plazaPosts/p2", method: "create", as: "tch1",
    after: { authorUid: "tch1", authorName: "교사2", title: "건의", content: "x", status: "received", likedBy: [] },
  }),
  tc("DENY", "규칙이 모르는 필드를 끼워 넣는다 (허용목록 밖)", {
    path: "/plazaPosts/p2", method: "create", as: "tch1",
    after: { authorUid: "tch1", authorName: "교사1", title: "건의", content: "x", status: "received",
             likedBy: [], pinned: true },
  }),
  tc("ALLOW", "🐤 교사가 댓글을 단다", {
    path: "/plazaPosts/p1/comments/c1", method: "create", as: "tch1",
    after: { authorUid: "tch1", authorName: "교사1", content: "저도요", isOfficial: false },
  }),
  tc("DENY", "교사가 '공식 답변' 배지를 스스로 단다 (앱 만든 사람 사칭)", {
    path: "/plazaPosts/p1/comments/c1", method: "create", as: "tch1",
    after: { authorUid: "tch1", authorName: "교사1", content: "반영했습니다", isOfficial: true },
  }),
  tc("ALLOW", "🐤 슈퍼관리자는 공식 답변을 단다", {
    path: "/plazaPosts/p1/comments/c1", method: "create", as: "sup1",
    after: { authorUid: "sup1", authorName: "슈퍼", content: "반영했습니다", isOfficial: true },
  }),
  tc("DENY", "승인 취소된 교사가 자기 글을 계속 고친다 (write 에 isAdmin 재검사 누락)", {
    path: "/plazaPosts/p1", method: "update", as: "tchPending",
    before: { authorUid: "tchPending", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tchPending", title: "건의", content: "고침", status: "received", likedBy: [] },
  }),
  tc("DENY", "승인 취소된 교사가 자기 글을 지운다", {
    path: "/plazaPosts/p1", method: "delete", as: "tchPending",
    before: { authorUid: "tchPending", title: "건의", content: "x", status: "received", likedBy: [] },
  }),
  tc("DENY", "이미 등재된 사이트의 주소를 소유자가 몰래 바꾼다 (레지스트리와 어긋난다)", {
    path: "/plazaApps/a1", method: "update", as: "tch1",
    before: { ownerUid: "tch1", label: "L", url: "https://good.dev/", status: "approved" },
    after: { ownerUid: "tch1", label: "L", url: "https://other.dev/", status: "approved" },
  }),
  tc("ALLOW", "🐤 아직 승인 전이면 소유자가 주소를 고칠 수 있다", {
    path: "/plazaApps/a1", method: "update", as: "tch1",
    before: { ownerUid: "tch1", label: "L", url: "https://good.dev/", status: "pending" },
    after: { ownerUid: "tch1", label: "L", url: "https://better.dev/", status: "pending" },
  }),
  tc("DENY", "등재된 사이트의 원본 신청서를 소유자가 지운다 (지우면 영영 못 내린다)", {
    // 지우면 publishPlazaApp('unpublish') 가 신청 문서를 못 찾아 실패하고,
    // 전국 학생 사이드바에 고아 링크가 박힌 채 정상 도구로는 못 내린다.
    path: "/plazaApps/a1", method: "delete", as: "tch1",
    before: { ownerUid: "tch1", label: "L", url: "https://e.dev/", status: "approved" },
  }),
  tc("ALLOW", "🐤 아직 승인 전이면 소유자가 자기 신청을 지울 수 있다", {
    path: "/plazaApps/a1", method: "delete", as: "tch1",
    before: { ownerUid: "tch1", label: "L", url: "https://e.dev/", status: "pending" },
  }),
  tc("ALLOW", "🐤 슈퍼관리자는 광장 글을 읽는다 (isAdmin() 의 OR 절이 살아 있다)", {
    // codex 레인이 "슈퍼관리자가 광장을 못 읽는다"고 지적했는데 실제 규칙엔 `|| isSuperAdmin()`
    // 이 있어 오탐이었다. 다만 그걸 **증명하는 카나리아가 없었던 것**은 진짜 빈틈이라 채운다.
    path: "/plazaPosts/p1", method: "get", as: "sup1",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    actors: ["tch1"],
  }),
  tc("ALLOW", "🐤 슈퍼관리자는 사이트 신청을 읽는다", {
    path: "/plazaApps/a1", method: "get", as: "sup1",
    before: { ownerUid: "tch1", label: "L", url: "https://e.dev/", status: "pending" },
    actors: ["tch1"],
  }),
  tc("DENY", "남의 이름으로 사이트를 올린다 (사이드바 묶음 이름이 된다)", {
    path: "/plazaApps/a5", method: "create", as: "tch1",
    after: { ownerUid: "tch1", ownerName: "교사2", label: "낱말놀이", url: "https://e.pages.dev/", status: "pending" },
  }),
  tc("DENY", "교사가 남의 이름으로 글을 쓴다 (작성자 위조)", {
    path: "/plazaPosts/p2", method: "create", as: "tch1",
    after: { authorUid: "tch2", authorName: "교사2", title: "사칭", content: "x", status: "received", likedBy: [] },
  }),
  tc("DENY", "글쓴이가 자기 건의를 '반영됨'으로 바꾼다 (상태는 슈퍼관리자 전용)", {
    path: "/plazaPosts/p1", method: "update", as: "tch1",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "x", status: "done", likedBy: [] },
  }),
  tc("ALLOW", "🐤 글쓴이가 자기 글 내용을 고친다", {
    path: "/plazaPosts/p1", method: "update", as: "tch1",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "고침", status: "received", likedBy: [] },
  }),
  tc("DENY", "교사가 남의 글 내용을 고친다", {
    path: "/plazaPosts/p1", method: "update", as: "tch2",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "낙서", status: "received", likedBy: [] },
    actors: ["tch1"],
  }),
  tc("ALLOW", "🐤 슈퍼관리자가 상태를 '검토중'으로 바꾼다", {
    path: "/plazaPosts/p1", method: "update", as: "sup1",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "x", status: "reviewing", likedBy: [] },
    actors: ["tch1"],
  }),
  tc("ALLOW", "🐤 교사가 공감을 누른다 (자기 uid 만 들어간다)", {
    path: "/plazaPosts/p1", method: "update", as: "tch2",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: ["tch2"] },
    actors: ["tch1"],
  }),
  tc("DENY", "공감 버튼으로 남의 본문을 갈아끼운다 (한 요청에 두 가지)", {
    path: "/plazaPosts/p1", method: "update", as: "tch2",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "낙서", status: "received", likedBy: ["tch2"] },
    actors: ["tch1"],
  }),
  tc("DENY", "공감을 남의 이름으로 누른다 (공감 수 부풀리기)", {
    path: "/plazaPosts/p1", method: "update", as: "tch2",
    before: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: [] },
    after: { authorUid: "tch1", title: "건의", content: "x", status: "received", likedBy: ["tch1"] },
    actors: ["tch1"],
  }),
  tc("DENY", "학생이 광장에 글을 쓴다", {
    path: "/plazaPosts/p3", method: "create", as: "stu1",
    after: { authorUid: "stu1", title: "학생글", content: "x", status: "received", likedBy: [] },
  }),

  // 선생님이 만든 학습 사이트 신청
  tc("ALLOW", "🐤 교사가 자기가 만든 사이트를 신청한다", {
    path: "/plazaApps/a1", method: "create", as: "tch1",
    after: { ownerUid: "tch1", ownerName: "교사1", label: "우리반 낱말놀이", url: "https://example.pages.dev/", status: "pending" },
  }),
  tc("DENY", "신청자가 스스로 '승인됨'으로 만든다 (승인 절차 무력화)", {
    path: "/plazaApps/a1", method: "create", as: "tch1",
    after: { ownerUid: "tch1", ownerName: "교사1", label: "우리반 낱말놀이", url: "https://example.pages.dev/", status: "approved" },
  }),
  tc("DENY", "신청자가 나중에 상태를 승인으로 바꾼다", {
    path: "/plazaApps/a1", method: "update", as: "tch1",
    before: { ownerUid: "tch1", label: "L", url: "https://e.dev/", status: "pending" },
    after: { ownerUid: "tch1", label: "L", url: "https://e.dev/", status: "approved" },
  }),
  tc("DENY", "javascript: 스킴을 사이트로 신청한다 (클릭 한 번이 스크립트 실행)", {
    path: "/plazaApps/a2", method: "create", as: "tch1",
    after: { ownerUid: "tch1", ownerName: "교사1", label: "나쁜앱", url: "javascript:alert(1)", status: "pending" },
  }),
  tc("DENY", "http(비암호) 사이트를 신청한다", {
    path: "/plazaApps/a3", method: "create", as: "tch1",
    after: { ownerUid: "tch1", ownerName: "교사1", label: "평문", url: "http://example.com/", status: "pending" },
  }),
  tc("DENY", "학생이 사이드바에 사이트를 밀어넣는다", {
    path: "/plazaApps/a4", method: "create", as: "stu1",
    after: { ownerUid: "stu1", label: "학생앱", url: "https://x.dev/", status: "pending" },
  }),
  // ── 🧱 담벼락 (2026-10-01 — 글 수정 버튼 · 교사 «새 글» 표시) ─────────────────
  tc("ALLOW", "🐤 학생이 자기 담벼락 글 본문을 고친다 (content+editedAt)", {
    path: "/classes/C1/personalBoards/stu1/posts/p1", method: "update", as: "stu1",
    before: { content: "처음 글", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW },
    after: { content: "고친 글", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW, editedAt: NOW },
  }),
  tc("DENY", "학생이 자기 글을 «선생님 글»로 바꾼다 (isTeacher 위조)", {
    path: "/classes/C1/personalBoards/stu1/posts/p1", method: "update", as: "stu1",
    before: { content: "처음 글", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW },
    after: { content: "처음 글", authorId: "stu1", authorName: "학생1", isTeacher: true, createdAt: NOW, editedAt: NOW },
  }),
  tc("DENY", "학생이 자기 글 작성자를 친구로 바꾼다", {
    path: "/classes/C1/personalBoards/stu1/posts/p1", method: "update", as: "stu1",
    before: { content: "처음 글", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW },
    after: { content: "처음 글", authorId: "stu2", authorName: "학생2", isTeacher: false, createdAt: NOW, editedAt: NOW },
  }),
  tc("DENY", "학생이 남의 담벼락 글을 고친다", {
    path: "/classes/C1/personalBoards/stu2/posts/p9", method: "update", as: "stu1",
    before: { content: "친구 글", authorId: "stu2", authorName: "학생2", isTeacher: false, createdAt: NOW },
    after: { content: "바꿈", authorId: "stu2", authorName: "학생2", isTeacher: false, createdAt: NOW, editedAt: NOW },
    actors: ["stu2"],
  }),
  tc("DENY", "학생이 자기 글을 빈 글로 고친다", {
    path: "/classes/C1/personalBoards/stu1/posts/p1", method: "update", as: "stu1",
    before: { content: "처음 글", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW },
    after: { content: "", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW, editedAt: NOW },
  }),
  tc("DENY", "교사가 학생 글 본문을 몰래 고친다 (수정은 글쓴이만)", {
    path: "/classes/C1/personalBoards/stu1/posts/p1", method: "update", as: "tch1",
    before: { content: "처음 글", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW },
    after: { content: "교사가 고침", authorId: "stu1", authorName: "학생1", isTeacher: false, createdAt: NOW, editedAt: NOW },
    actors: ["stu1"],
  }),
  tc("ALLOW", "🐤 학생이 자기 담벼락에 «새 글 시각»을 남긴다", {
    path: "/classes/C1/personalBoards/stu1", method: "update", as: "stu1",
    before: { ownerId: "stu1", ownerName: "학생1", visibility: "private" },
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "private", lastPostAt: NOW },
  }),
  tc("DENY", "학생이 새 글 시각과 함께 자기 담벼락을 학급공개로 바꾼다", {
    path: "/classes/C1/personalBoards/stu1", method: "update", as: "stu1",
    before: { ownerId: "stu1", ownerName: "학생1", visibility: "private" },
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "class", lastPostAt: NOW },
  }),
  tc("DENY", "학생이 «선생님이 봤음»(teacherSeenAt)을 위조한다", {
    path: "/classes/C1/personalBoards/stu1", method: "update", as: "stu1",
    before: { ownerId: "stu1", ownerName: "학생1", visibility: "private", lastPostAt: NOW },
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "private", lastPostAt: NOW, teacherSeenAt: NOW },
  }),
  tc("DENY", "학생이 새 글 시각을 서버 시각이 아닌 값으로 쓴다", {
    path: "/classes/C1/personalBoards/stu1", method: "update", as: "stu1",
    before: { ownerId: "stu1", ownerName: "학생1", visibility: "private" },
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "private", lastPostAt: "2099-01-01T00:00:00Z" },
  }),
  tc("DENY", "학생이 친구 담벼락의 새 글 시각을 바꾼다", {
    path: "/classes/C1/personalBoards/stu2", method: "update", as: "stu1",
    before: { ownerId: "stu2", ownerName: "학생2", visibility: "class" },
    after: { ownerId: "stu2", ownerName: "학생2", visibility: "class", lastPostAt: NOW },
    actors: ["stu2"],
  }),
  tc("ALLOW", "🐤 학생이 처음 들어와 자기 담벼락(비공개)을 만든다", {
    path: "/classes/C1/personalBoards/stu1", method: "create", as: "stu1",
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "private", createdAt: NOW },
  }),
  tc("DENY", "학생이 담벼락을 만들면서 «봤음» 시각을 먼 미래로 심는다 (새 글 표시 영구 숨김)", {
    path: "/classes/C1/personalBoards/stu1", method: "create", as: "stu1",
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "private", createdAt: NOW, teacherSeenAt: "2099-01-01T00:00:00Z" },
  }),
  tc("ALLOW", "🐤 교사가 학생 담벼락을 열고 «봤음» 시각을 남긴다", {
    path: "/classes/C1/personalBoards/stu1", method: "update", as: "tch1",
    before: { ownerId: "stu1", ownerName: "학생1", visibility: "private", lastPostAt: NOW },
    after: { ownerId: "stu1", ownerName: "학생1", visibility: "private", lastPostAt: NOW, teacherSeenAt: NOW },
    actors: ["stu1"],
  }),

  // ── 📚 학습게시판 보강 (2026-10-14 교차검증) — 글쓴이의 남 댓글 삭제는 글과 함께일 때만, 댓글 수는 정수 범위 ──
  ...(() => {
    const POST = "/classes/C1/learningBoards/b1/posts/p1";
    const C = `${POST}/comments/c1`;
    const postGet = [{ path: POST, data: { authorId: "stu1", title: "t", content: "c" } }];
    return [
      tc("ALLOW", "🐤 글쓴이가 자기 글을 지우며 반 친구 댓글도 함께 지운다", { path: C, method: "delete", as: "stu1", before: { authorId: "stu2", text: "x" }, gets: postGet, fnMocks: [{ fn: "existsAfter", path: POST, value: false }] }),
      tc("DENY", "글쓴이가 글은 두고 반 친구 댓글만 골라 지운다", { path: C, method: "delete", as: "stu1", before: { authorId: "stu2", text: "x" }, gets: postGet, fnMocks: [{ fn: "existsAfter", path: POST, value: true }] }),
      tc("ALLOW", "🐤 반 친구가 댓글 수를 3으로 맞춘다(댓글 달기)", { path: POST, method: "update", as: "stu2", before: { authorId: "stu1", commentCount: 2 }, after: { authorId: "stu1", commentCount: 3 } }),
      tc("DENY", "반 친구가 댓글 수를 음수로 만든다", { path: POST, method: "update", as: "stu2", before: { authorId: "stu1", commentCount: 2 }, after: { authorId: "stu1", commentCount: -5 } }),
      tc("DENY", "반 친구가 댓글 수를 문자열로 만든다", { path: POST, method: "update", as: "stu2", before: { authorId: "stu1", commentCount: 2 }, after: { authorId: "stu1", commentCount: "999" } }),
      tc("DENY", "학생이 댓글 수 50으로 글을 만든다", { path: POST, method: "create", as: "stu1", after: { authorId: "stu1", title: "t", content: "c", commentCount: 50 } }),
    ];
  })(),

  // ── ⛏️ 깜지코인 장부 (2026-12-17) — 읽기는 같은 학급만, 쓰기는 CF 전용 ──
  tc("ALLOW", "🐤 학생이 자기 학급 깜지 장부를 본다", { path: "/kkamji/C1", method: "get", as: "stu1", before: { enabled: true, wallets: {} } }),
  tc("DENY", "학생이 다른 학급 깜지 장부를 본다", { path: "/kkamji/C2", method: "get", as: "stu1", before: { enabled: true, wallets: {} } }),
  tc("DENY", "학생이 자기 지갑에 깜지를 직접 넣는다", { path: "/kkamji/C1", method: "update", as: "stu1", before: { wallets: {} }, after: { wallets: { stu1: 100 } } }),
  tc("DENY", "학생이 깜지 장부를 새로 만든다", { path: "/kkamji/C1", method: "create", as: "stu1", after: { enabled: true, wallets: { stu1: 100 } } }),

  // ── 🏪 개인상점 (2026-10-14) — 자기 학급 이름표로만 만들고, 주인·학급은 못 바꾼다 ──
  tc("ALLOW", "🐤 학생이 자기 학급 상점을 연다", { path: "/personalShops/s1", method: "create", as: "stu1", after: { ownerId: "stu1", classCode: "C1", name: "가게" } }),
  tc("DENY", "학생이 학급 이름표 없이(전 학급 노출) 상점을 연다", { path: "/personalShops/s1", method: "create", as: "stu1", after: { ownerId: "stu1", classCode: null, name: "가게" } }),
  tc("DENY", "학생이 다른 학급 이름표로 상점을 연다", { path: "/personalShops/s1", method: "create", as: "stu1", after: { ownerId: "stu1", classCode: "C2", name: "가게" } }),
  tc("ALLOW", "🐤 학생이 자기 학급 상품을 등록한다", { path: "/shopProducts/p1", method: "create", as: "stu1", after: { ownerId: "stu1", classCode: "C1", shopId: "s1", price: 500 }, gets: [{ path: "/personalShops/s1", data: { ownerId: "stu1", classCode: "C1" } }] }),
  tc("DENY", "학생이 친구 상점 id 로 자기 상품을 등록한다(남의 진열대 끼어들기)", { path: "/shopProducts/p1", method: "create", as: "stu1", after: { ownerId: "stu1", classCode: "C1", shopId: "s2", price: 500 }, gets: [{ path: "/personalShops/s2", data: { ownerId: "stu2", classCode: "C1" } }] }),
  tc("DENY", "학생이 상품을 학급 이름표 없이 등록한다", { path: "/shopProducts/p1", method: "create", as: "stu1", after: { ownerId: "stu1", shopId: "s1", price: 500 } }),
  tc("ALLOW", "🐤 학생이 자기 상품 가격을 고친다", { path: "/shopProducts/p1", method: "update", as: "stu1", before: { ownerId: "stu1", classCode: "C1", shopId: "s1", price: 500 }, after: { ownerId: "stu1", classCode: "C1", shopId: "s1", price: 700 } }),
  tc("DENY", "학생이 자기 상품의 학급을 바꿔 다른 반에 노출한다", { path: "/shopProducts/p1", method: "update", as: "stu1", before: { ownerId: "stu1", classCode: "C1", shopId: "s1", price: 500 }, after: { ownerId: "stu1", classCode: "C2", shopId: "s1", price: 500 } }),
  tc("ALLOW", "🐤 학급이 빈 문자열인 옛 상품을 자기 학급으로 채운다", { path: "/shopProducts/p1", method: "update", as: "stu1", before: { ownerId: "stu1", classCode: "", shopId: "s1", price: 500 }, after: { ownerId: "stu1", classCode: "C1", shopId: "s1", price: 500 } }),
  tc("DENY", "학생이 자기 상점 주인을 친구로 바꾼다", { path: "/personalShops/s1", method: "update", as: "stu1", before: { ownerId: "stu1", classCode: "C1" }, after: { ownerId: "stu2", classCode: "C1" } }),

  // ── 🏛️ 국회 법안 (2026-10-14) — 내용 불변 · 한 사람 한 표 · 표수가 받쳐주는 상태 전이 ──
  ...(() => {
    const P = "/classes/C1/nationalAssemblyLaws/law1";
    const L0 = { title: "복도에서 뛰지 않기", purpose: "안전", description: "벌금", fine: "3000", proposerId: "tch1", proposerName: "교사1", classCode: "C1", timestamp: NOW, approvals: 0, disapprovals: 0, status: "pending", voters: {} };
    const gets = [
      { path: "/classes/C1/nationalAssemblySettings/admin", data: { totalStudents: 4 } },
      { path: "/classes/C1/nationalAssemblySettings/government", data: { vetoOverrideRequired: 2 } },
      { path: "/jobs/jobPres", data: { title: "대통령", classCode: "C1" } },
      { path: "/jobs/jobPresC2", data: { title: "대통령", classCode: "C2" } },
    ];
    const up = (expect, label, as, before, after) => tc(expect, label, { path: P, method: "update", as, before, after, gets });
    const GOV = { ...L0, status: "pending_government_approval", approvals: 2, voters: { stu1: "approvals", stu2: "approvals" } };
    const VETO = { ...L0, status: "vetoed", approvals: 0, disapprovals: 0, voters: {}, vetoReason: "너무 큼" };
    return [
      up("ALLOW", "🐤 학생이 찬성 한 표를 던진다", "stu1", L0, { ...L0, approvals: 1, voters: { stu1: "approvals" } }),
      up("DENY", "학생이 가결 전 법안의 벌금액을 바꾼다", "stu1", L0, { ...L0, fine: "999999" }),
      up("DENY", "학생이 친구 이름으로 표를 쓴다", "stu1", L0, { ...L0, approvals: 1, voters: { stu2: "approvals" } }),
      up("DENY", "학생이 한 번에 찬성 5표를 더한다", "stu1", L0, { ...L0, approvals: 5, voters: { stu1: "approvals" } }),
      up("DENY", "이미 투표한 학생이 표만 하나 더 얹는다", "stu1", { ...L0, approvals: 1, voters: { stu1: "approvals" } }, { ...L0, approvals: 2, voters: { stu1: "approvals" } }),
      up("DENY", "반대표를 세면서 투표자 칸엔 찬성이라 적는다", "stu1", L0, { ...L0, disapprovals: 1, voters: { stu1: "approvals" } }),
      up("DENY", "표 없이 상태만 정부 이송으로 바꾼다", "stu1", L0, { ...L0, status: "pending_government_approval" }),
      up("ALLOW", "🐤 과반(4명 중 3표)을 채우는 표와 함께 정부 이송", "stu1", { ...L0, approvals: 2, voters: { stu2: "approvals", tch1: "approvals" } }, { ...L0, approvals: 3, voters: { stu2: "approvals", tch1: "approvals", stu1: "approvals" }, status: "pending_government_approval", approvalDate: NOW }),
      up("DENY", "동수(4명 중 2표)로 정부 이송(과반 아님)", "stu1", { ...L0, approvals: 1, voters: { stu2: "approvals" } }, { ...L0, approvals: 2, voters: { stu2: "approvals", stu1: "approvals" }, status: "pending_government_approval" }),
      up("DENY", "심의 중 법안에 «최종 가결»(finalStatus)만 심는다(경찰서 벌금 목록 노출)", "stu1", L0, { ...L0, finalStatus: "final_approved" }),
      up("DENY", "투표하며 거부 사유 필드를 끼워 넣는다", "stu1", L0, { ...L0, approvals: 1, voters: { stu1: "approvals" }, vetoReason: "x" }),
      up("DENY", "법안에 목록 밖 필드를 추가한다", "stu1", L0, { ...L0, hacked: true }),
      up("DENY", "국회 표결 없이 바로 가결(approved)로 바꾼다", "stu1", L0, { ...L0, status: "approved" }),
      up("ALLOW", "🐤 임명된 대통령이 정부 이송 법안에 거부권(표·투표자 초기화, 기한 7일 뒤)", "pres1", GOV, { ...VETO, vetoDate: NOW, vetoDeadline: "2026-08-10T00:00:00Z", presidentJobId: "jobPres" }),
      up("DENY", "대통령이 거부권 기한을 이미 지난 시각으로(재의결 기한 즉시 만료 표시)", "pres1", GOV, { ...VETO, vetoDate: NOW, vetoDeadline: "2026-08-01T00:00:00Z", presidentJobId: "jobPres" }),
      up("ALLOW", "🐤 학생이 서버 시각(updatedAt)과 함께 찬성 한 표", "stu1", L0, { ...L0, approvals: 1, voters: { stu1: "approvals" }, updatedAt: NOW }),
      up("DENY", "학생이 투표하며 수정 시각을 과거로 위조", "stu1", L0, { ...L0, approvals: 1, voters: { stu1: "approvals" }, updatedAt: "2020-01-01T00:00:00Z" }),
      up("DENY", "대통령 아닌 학생이 대통령 직업 id 를 대며 거부권", "stu2", GOV, { ...VETO, presidentJobId: "jobPres" }),
      up("DENY", "대통령 직업을 스스로 고른(임명 아닌) 학생이 거부권", "selfPres", GOV, { ...VETO, presidentJobId: "jobPres" }),
      up("DENY", "대통령이 직업 id 없이 거부권", "pres1", GOV, VETO),
      up("ALLOW", "🐤 임명된 대통령이 정부 이송 법안을 승인", "pres1", GOV, { ...GOV, status: "approved", finalStatus: "final_approved", finalApprovalDate: NOW, presidentJobId: "jobPres" }),
      up("DENY", "대통령 아닌 학생이 정부 이송 법안을 승인", "stu1", GOV, { ...GOV, status: "approved", presidentJobId: "jobPres" }),
      up("DENY", "다른 반 «대통령» 직업 id 로 승인", "pres1", GOV, { ...GOV, status: "approved", presidentJobId: "jobPresC2" }),
      up("DENY", "학생이 투표하면서 대통령 표식을 심는다", "stu1", L0, { ...L0, approvals: 1, voters: { stu1: "approvals" }, presidentJobId: "jobPres" }),
      up("DENY", "재의결 정족수 표와 함께 최종 상태를 엉뚱한 값으로(경찰서 목록에서 빼기)", "stu1", { ...VETO, approvals: 1, voters: { stu2: "approvals" } }, { ...VETO, approvals: 2, voters: { stu2: "approvals", stu1: "approvals" }, status: "veto_overridden", finalStatus: "x", finalApprovalDate: NOW }),
      up("DENY", "대통령이 승인하며 가결 시각을 위조", "pres1", GOV, { ...GOV, status: "approved", finalStatus: "final_approved", finalApprovalDate: "2020-01-01T00:00:00Z", presidentJobId: "jobPres" }),
      up("DENY", "대통령이 거부권 기한을 1년 뒤로", "pres1", GOV, { ...VETO, vetoDate: NOW, vetoDeadline: "2027-08-03T00:00:00Z", presidentJobId: "jobPres" }),
      up("DENY", "거부권 모양에 벌금액 변경을 끼워 넣는다", "pres1", GOV, { ...VETO, fine: "1", presidentJobId: "jobPres" }),
      up("DENY", "심의 중 법안에 거부권 모양으로 표를 지운다", "stu2", { ...L0, approvals: 1, voters: { stu1: "approvals" } }, { ...L0, status: "vetoed", approvals: 0, voters: {} }),
      up("ALLOW", "🐤 재의결 회차 — 1차 찬성자가 다시 찬성한다", "stu1", VETO, { ...VETO, approvals: 1, voters: { stu1: "approvals" } }),
      up("ALLOW", "🐤 거부 6일 뒤(기한 안) 재의결 찬성", "stu1", { ...VETO, vetoDate: "2026-07-28T00:00:00Z" }, { ...VETO, vetoDate: "2026-07-28T00:00:00Z", approvals: 1, voters: { stu1: "approvals" } }),
      up("DENY", "거부 8일 뒤(기한 지남 = 폐기) 재의결 찬성", "stu1", { ...VETO, vetoDate: "2026-07-26T00:00:00Z" }, { ...VETO, vetoDate: "2026-07-26T00:00:00Z", approvals: 1, voters: { stu1: "approvals" } }),
      up("DENY", "기한 지난 법을 정족수 표와 함께 재의결 가결로", "stu1", { ...VETO, vetoDate: "2026-07-26T00:00:00Z", approvals: 1, voters: { stu2: "approvals" } }, { ...VETO, vetoDate: "2026-07-26T00:00:00Z", approvals: 2, voters: { stu2: "approvals", stu1: "approvals" }, status: "veto_overridden", finalStatus: "final_approved", finalApprovalDate: NOW }),
      up("DENY", "폐기된 법(veto_expired)에 표를 던진다", "stu1", { ...VETO, status: "veto_expired" }, { ...VETO, status: "veto_expired", approvals: 1, voters: { stu1: "approvals" } }),
      up("DENY", "학생이 폐기된 법을 다시 거부 상태로 되살린다", "stu1", { ...VETO, status: "veto_expired" }, { ...VETO, status: "vetoed" }),
      up("ALLOW", "🐤 교사는 폐기된 법을 심의중으로 되돌릴 수 있다(투표 초기화)", "tch1", { ...VETO, status: "veto_expired" }, { ...VETO, status: "pending" }),
      up("DENY", "재의결 정족수(2) 미달인데 재의결 가결로 바꾼다", "stu1", VETO, { ...VETO, approvals: 1, voters: { stu1: "approvals" }, status: "veto_overridden" }),
      up("ALLOW", "🐤 재의결 정족수를 채우는 표와 함께 재의결 가결", "stu1", { ...VETO, approvals: 1, voters: { stu2: "approvals" } }, { ...VETO, approvals: 2, voters: { stu2: "approvals", stu1: "approvals" }, status: "veto_overridden", finalStatus: "final_approved", finalApprovalDate: NOW }),
      up("DENY", "타 학급 학생이 표를 던진다", "farStu", L0, { ...L0, approvals: 1, voters: { farStu: "approvals" } }),
      up("ALLOW", "🐤 교사가 법안 내용을 고친다", "tch1", L0, { ...L0, fine: "5000" }),
      tc("ALLOW", "🐤 학생이 자기 이름으로 법안을 제안한다", { path: P, method: "create", as: "stu1", after: { ...L0, proposerId: "stu1", proposerName: "학생1" } }),
      tc("DENY", "학생이 투표자 칸을 배열로 만들어 법안을 제안한다(투표 불능 사보타주)", { path: P, method: "create", as: "stu1", after: { ...L0, proposerId: "stu1", proposerName: "학생1", voters: [] } }),
      tc("DENY", "학생이 법안을 제안하며 찬성표를 미리 채운다", { path: P, method: "create", as: "stu1", after: { ...L0, proposerId: "stu1", proposerName: "학생1", approvals: 3 } }),
      tc("DENY", "학생이 처음부터 «최종 가결»인 법안을 만든다(경찰서 벌금 목록 직행)", { path: P, method: "create", as: "stu1", after: { ...L0, proposerId: "stu1", proposerName: "학생1", finalStatus: "final_approved", finalApprovalDate: NOW } }),
      tc("DENY", "학생이 거부권·대통령 표식을 심은 법안을 만든다", { path: P, method: "create", as: "stu1", after: { ...L0, proposerId: "stu1", proposerName: "학생1", vetoReason: "x", presidentJobId: "jobPres" } }),
      tc("DENY", "학생이 친구 이름으로 법안을 제안한다", { path: P, method: "create", as: "stu1", after: { ...L0, proposerId: "stu2", proposerName: "학생2" } }),
      tc("DENY", "학생이 법안을 지운다", { path: P, method: "delete", as: "stu1", before: L0 }),
    ];
  })(),
];

// ────────────────────────────────────────────────────────────
const token = await accessToken();
// RULES_FILE 로 다른 rules 파일을 겨눌 수 있다 — 배포 전 후보 rules 검증, 그리고
// "봉인을 일부러 되돌린 사본"으로 이 스위트가 실제로 탐지하는지 확인(뮤테이션 검사)할 때 쓴다.
const source = readFileSync(process.env.RULES_FILE || join(ROOT, "firestore.rules"), "utf8");
// ⚠️ :test 는 한 요청의 testCases 를 **250건**까지만 받는다(초과 시 본문 없는
//    400 INVALID_ARGUMENT — 어느 케이스가 문제인지 안 알려준다. 2026-09-15 실측:
//    247건 통과 → 252건 400). 케이스가 늘 때마다 원인을 다시 찾지 않도록 나눠 보낸다.
const CHUNK = 200;
const testResults = [];
for (let i = 0; i < CASES.length; i += CHUNK) {
  const slice = CASES.slice(i, i + CHUNK);
  const res = await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROJECT}:test`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      source: { files: [{ name: "firestore.rules", content: source }] },
      testSuite: { testCases: slice.map(({ __label, ...c }) => c) },
    }),
  });
  const chunkBody = await res.json();
  if (!res.ok) {
    console.error(
      `✗ :test API ${res.status} (케이스 ${i + 1}~${i + slice.length}) — ` +
        `${JSON.stringify(chunkBody).slice(0, 500)}`,
    );
    process.exit(1);
  }
  testResults.push(...(chunkBody.testResults || []));
}
const body = { testResults };

let failed = 0;
let canaryFailed = 0;
console.log(`\n🔒 firestore.rules 거부 테스트 — ${PROJECT}\n`);
body.testResults.forEach((r, i) => {
  const c = CASES[i];
  // API 의 SUCCESS = "기대와 실제가 일치". 규칙 자체의 에러(잘못된 목 등)도 FAILURE 로 온다.
  const ok = r.state === "SUCCESS";
  const canary = c.expectation === "ALLOW";
  if (!ok) {
    failed++;
    if (canary) canaryFailed++;
  }
  const mark = ok ? "\x1b[32m✓\x1b[0m" : "\x1b[31m✗\x1b[0m";
  console.log(`  ${mark} [${c.expectation.padEnd(5)}] ${c.__label}`);
  if (!ok && r.errorPosition) console.log(`        └ firestore.rules:${r.errorPosition.line}`);
});

const passed = CASES.length - failed;
console.log(`\n  ${passed}/${CASES.length} 통과`);
if (canaryFailed > 0) {
  console.log(
    `\n  ⚠️  ALLOW 카나리아 ${canaryFailed}건 실패 = 하네스 형식 문제일 가능성이 높습니다.` +
      `\n     (최상위 resource / request.resource / functionMocks 경로를 먼저 확인)`,
  );
}
console.log("");
process.exit(failed > 0 ? 1 : 0);
