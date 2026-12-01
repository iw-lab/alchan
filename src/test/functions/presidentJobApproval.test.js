/**
 * 임명된 대통령은 학생들의 직업 신청을 허가·거절할 수 있다(2026-12-01 사용자
 * «대통령 직업 승인 가능하도록 수정해줘» · «대통령이 권한 직업까지 승인하게 해줘. 그리고 기능을 끄고 켤 수 있도록»).
 *
 * 선생님이 범위를 고른다: off(끔) · general(일반 직업만 = 설정 없는 학급의 기본) · all(권한 직업까지).
 * 범위와 상관없이 대통령에게 막히는 것: 자기 신청 · «대통령» 자리 · 대통령의 신청 · 지워진 직업.
 * 위임만 받은 학생 · 직업 없는 학생은 못 한다.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { canProcessJobApplication, presidentScopeOf } from "../../../functions/jobApprovalPower.js";

const base = {
  isAdmin: false, isPresident: true, presidentScope: "all", appointedJob: false,
  jobIsApproverTitle: false, isSelf: false, applicantIsPresident: false,
};

describe("직업 신청 처리 권한 판정", () => {
  it("⭐ 임명된 대통령은 남의 일반 직업 신청을 처리할 수 있다 (general·all)", () => {
    expect(canProcessJobApplication(base).ok).toBe(true);
    expect(canProcessJobApplication({ ...base, presidentScope: "general" }).ok).toBe(true);
  });

  it("⭐ 범위가 all 이면 대통령은 권한(지정 전용) 직업 신청도 처리한다", () => {
    expect(canProcessJobApplication({ ...base, appointedJob: true }).ok).toBe(true);
  });

  it("⭐ 범위가 general 이면 권한 직업은 선생님만", () => {
    const v = canProcessJobApplication({ ...base, presidentScope: "general", appointedJob: true });
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/선생님/);
  });

  it("⭐ 범위가 off·빠짐·이상한 값이면 대통령은 일반·권한 직업 모두 못 한다", () => {
    for (const presidentScope of ["off", undefined, null, true, "ALL", "", 1]) {
      for (const appointedJob of [false, true]) {
        const v = canProcessJobApplication({ ...base, presidentScope, appointedJob });
        expect(v.ok).toBe(false);
        expect(v.reason).toMatch(/꺼/);
      }
    }
  });

  it("⭐ 꺼져 있어도 교사는 그대로 처리한다", () => {
    expect(canProcessJobApplication({ ...base, isAdmin: true, isPresident: false, presidentScope: "off", appointedJob: true }).ok).toBe(true);
  });

  it("⭐ «대통령» 자리 신청은 어느 범위에서도 대통령이 허가·거절 못 한다 — 승인권자는 선생님만 정한다", () => {
    for (const presidentScope of ["general", "all"]) {
      const v = canProcessJobApplication({ ...base, presidentScope, appointedJob: true, jobIsApproverTitle: true });
      expect(v.ok).toBe(false);
      expect(v.reason).toMatch(/대통령 자리/);
    }
    // 지정 전용 표시가 빠진 «대통령» 직업 문서여도 막는다
    expect(canProcessJobApplication({ ...base, appointedJob: false, jobIsApproverTitle: true }).ok).toBe(false);
    expect(canProcessJobApplication({ ...base, isAdmin: true, isPresident: false, appointedJob: true, jobIsApproverTitle: true }).ok).toBe(true);
  });

  it("⭐ 직업 문서가 없으면(삭제·다른 학급·못 읽음) 대통령은 못 건드린다 — 닫힌 쪽이 기본", () => {
    for (const bad of [undefined, null, "false", 0, 1]) {
      expect(canProcessJobApplication({ ...base, appointedJob: bad }).ok).toBe(false);
      expect(canProcessJobApplication({ ...base, jobIsApproverTitle: bad }).ok).toBe(false);
    }
  });

  it("⭐ 대통령도 자기 신청은 못 처리한다", () => {
    expect(canProcessJobApplication({ ...base, isSelf: true }).ok).toBe(false);
    expect(canProcessJobApplication({ ...base, isSelf: true, appointedJob: true }).ok).toBe(false);
  });

  it("⭐ 대통령끼리 서로 허가 못 한다 — 신청자가 대통령이면(모르면도) 선생님만", () => {
    for (const applicantIsPresident of [true, undefined, null, "false", 0]) {
      for (const appointedJob of [false, true]) {
        const v = canProcessJobApplication({ ...base, applicantIsPresident, appointedJob });
        expect(v.ok).toBe(false);
        expect(v.reason).toMatch(/선생님/);
      }
    }
    expect(canProcessJobApplication({ ...base, isAdmin: true, isPresident: false, applicantIsPresident: true }).ok).toBe(true);
  });

  it("⭐ 대통령이 아닌 학생은 못 한다 — isPresident 가 진짜 true 일 때만", () => {
    for (const isPresident of [false, undefined, null, "true", 1]) {
      expect(canProcessJobApplication({ ...base, isPresident, appointedJob: true }).ok).toBe(false);
    }
  });

  it("교사는 직업이 지워졌어도 판정을 지난다(종전대로) · 자기 신청만 막힌다", () => {
    expect(canProcessJobApplication({ isAdmin: true, isPresident: false, appointedJob: undefined, isSelf: false }).ok).toBe(true);
    expect(canProcessJobApplication({ isAdmin: true, isPresident: false, appointedJob: false, isSelf: true }).ok).toBe(false);
  });

  it("막을 때는 사람이 읽을 까닭을 준다", () => {
    expect(canProcessJobApplication({ ...base, appointedJob: undefined }).reason).toMatch(/선생님/);
    expect(canProcessJobApplication({ ...base, isSelf: true }).reason).toMatch(/본인/);
  });
});

describe("범위 판정 — 설정 문서 읽기", () => {
  it("⭐ 문서가 없으면 general(권한 직업은 선생님이 직접 켜야 열린다)", () => {
    expect(presidentScopeOf(undefined)).toBe("general");
    expect(presidentScopeOf(null)).toBe("general");
  });
  it("⭐ 세 값은 그대로, 그 밖(빠짐·옛 필드·이상한 값)은 off", () => {
    for (const v of ["off", "general", "all"]) expect(presidentScopeOf({ presidentScope: v })).toBe(v);
    for (const v of ["ALL", true, 1, null, undefined, {}]) expect(presidentScopeOf({ presidentScope: v })).toBe("off");
    expect(presidentScopeOf({ presidentCanApprove: true })).toBe("off");
  });
});

describe("firestore.rules — 범위 설정 문서", () => {
  const RULES = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
  it("⭐ 값은 세 가지뿐·키는 둘뿐·지우지 못한다(지우면 꺼 둔 학급이 다시 열린다)", () => {
    expect(RULES).toMatch(/settingId != 'jobApproval' \|\| \(\s*request\.resource\.data\.keys\(\)\.hasOnly\(\['presidentScope', 'updatedAt'\]\) &&\s*request\.resource\.data\.presidentScope in \['off', 'general', 'all'\]/);
    expect(RULES).toMatch(/allow delete: if isClassAdmin\(classCode\) && settingId != 'coupon' && settingId != 'jobApproval';/);
  });
});

describe("index.js 배선", () => {
  const INDEX = readFileSync(resolve(process.cwd(), "functions/index.js"), "utf8");
  const fn = INDEX.slice(
    INDEX.indexOf("exports.processJobApplication = onCall"),
    INDEX.indexOf("exports.processJobApplication = onCall") + 16000,
  );
  const tx = fn.slice(fn.indexOf("db.runTransaction"));

  it("⭐ 판정 함수를 트랜잭션 안에서 부른다", () => {
    expect(tx).toContain("canProcessJobApplication(");
  });

  it("⭐ 대통령 여부는 트랜잭션 안에서 다시 읽은 호출자 문서·직업으로 판정한다", () => {
    expect(tx).toMatch(/transaction\.get\(\s*callerRef\s*\)/);
    expect(tx).toMatch(/isPresident:\s*!tooManyAppointed && hasJobTitle\(callerData, freshJobMap, JOB_APPROVER_TITLE\)/);
    // 직업 문서도 트랜잭션 안에서 다시 읽은 것만 쓴다 — 바깥 스냅샷(jobMap)으로 대통령을 인정하지 않는다.
    expect(tx).toMatch(/const d = await transaction\.get\(db\.collection\("jobs"\)\.doc\(id\)\);\s*if \(d\.exists && d\.data\(\)\.classCode === classCode\) freshJobMap\.set/);
    expect(tx).not.toMatch(/hasJobTitle\([^)]*, jobMap, JOB_APPROVER_TITLE\)/);
  });

  it("⭐ 판정이 상태를 바꾸는 쓰기보다 먼저다", () => {
    const gate = tx.indexOf("canProcessJobApplication(");
    expect(gate).toBeGreaterThan(-1);
    expect(tx.indexOf("transaction.update(")).toBeGreaterThan(gate);
  });

  it("⭐ 신청자의 대통령 여부도 트랜잭션 안에서 읽어 넘긴다 — 다른 학급·임명 직업 과다면 «모른다»", () => {
    expect(tx).toMatch(/applicantKnown =\s*!!studentData && studentData\.classCode === classCode && !tooManyAppointed/);
    expect(tx).toMatch(/applicantIsPresident: applicantKnown\s*\?\s*hasJobTitle\(studentData, freshJobMap, JOB_APPROVER_TITLE\)\s*:\s*undefined/);
    expect(tx).toMatch(/appointedIds\.length > MAX_APPOINTED_READS/);
  });

  it("⭐ 범위는 트랜잭션 안에서 읽은 학급 설정 문서로 정하고, «대통령» 자리인지도 방금 읽은 직업 문서로 넘긴다", () => {
    expect(tx).toMatch(/transaction\.get\(\s*jobApprovalSettingRef\s*\)/);
    expect(tx).toMatch(/presidentScope: presidentScopeOf\(settingDoc\.exists \? settingDoc\.data\(\) : null\)/);
    expect(tx).toMatch(/jobIsApproverTitle: jobInClass \? jobInClass\.title === JOB_APPROVER_TITLE : undefined/);
    expect(tx).toMatch(/appointedJob: jobInClass \? isAppointedJob\(jobInClass\) : undefined/);
    expect(fn).toContain('db.collection("classSettings").doc(classCode).collection("settings").doc(JOB_APPROVAL_SETTING_ID)');
  });

  it("⭐ 위임(delegatedPermissions)으로는 열리지 않는다", () => {
    const code = fn.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    expect(code).not.toContain("delegatedPermissions");
  });
});
