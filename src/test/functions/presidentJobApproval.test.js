/**
 * 임명된 대통령은 학생들의 직업 신청을 허가·거절할 수 있다(2026-12-01 사용자
 * «대통령 직업 승인 가능하도록 수정해줘»).
 *
 * 열리는 것: 교사가 임명한 대통령이 **남의 · 일반 직업** 신청을 처리하는 것.
 * 그대로 막히는 것:
 *   · 지정 전용 직업(대통령·국무총리·판사·경찰청장·국세청 직원) 신청 — 선생님만
 *   · 자기 신청
 *   · 위임만 받은 학생 · 직업 없는 학생
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { canProcessJobApplication } from "../../../functions/jobApprovalPower.js";

const base = { isAdmin: false, isPresident: true, appointedJob: false, isSelf: false, applicantIsPresident: false };

describe("직업 신청 처리 권한 판정", () => {
  it("⭐ 임명된 대통령은 남의 일반 직업 신청을 처리할 수 있다", () => {
    expect(canProcessJobApplication(base).ok).toBe(true);
  });

  it("⭐ 대통령도 지정 전용 직업 신청은 못 건드린다(선생님만)", () => {
    expect(canProcessJobApplication({ ...base, appointedJob: true }).ok).toBe(false);
  });

  it("⭐ 직업 성격을 모르면(삭제·못 읽음) 대통령은 못 건드린다 — 닫힌 쪽이 기본", () => {
    for (const appointedJob of [undefined, null, "false", 0]) {
      expect(canProcessJobApplication({ ...base, appointedJob }).ok).toBe(false);
    }
  });

  it("⭐ 대통령도 자기 신청은 못 처리한다", () => {
    expect(canProcessJobApplication({ ...base, isSelf: true }).ok).toBe(false);
  });

  it("⭐ 대통령끼리 서로 허가 못 한다 — 신청자가 대통령이면(모르면도) 선생님만", () => {
    for (const applicantIsPresident of [true, undefined, null, "false", 0]) {
      const v = canProcessJobApplication({ ...base, applicantIsPresident });
      expect(v.ok).toBe(false);
      expect(v.reason).toMatch(/선생님/);
    }
    expect(canProcessJobApplication({ ...base, isAdmin: true, isPresident: false, applicantIsPresident: true }).ok).toBe(true);
  });

  it("⭐ 대통령이 아닌 학생은 못 한다 — isPresident 가 진짜 true 일 때만", () => {
    for (const isPresident of [false, undefined, null, "true", 1]) {
      expect(canProcessJobApplication({ ...base, isPresident }).ok).toBe(false);
    }
  });

  it("교사는 지정 전용 직업도 처리한다(종전대로) · 자기 신청만 막힌다", () => {
    expect(canProcessJobApplication({ isAdmin: true, isPresident: false, appointedJob: true, isSelf: false }).ok).toBe(true);
    expect(canProcessJobApplication({ isAdmin: true, isPresident: false, appointedJob: undefined, isSelf: false }).ok).toBe(true);
    expect(canProcessJobApplication({ isAdmin: true, isPresident: false, appointedJob: false, isSelf: true }).ok).toBe(false);
  });

  it("막을 때는 사람이 읽을 까닭을 준다", () => {
    expect(canProcessJobApplication({ ...base, appointedJob: true }).reason).toMatch(/선생님/);
    expect(canProcessJobApplication({ ...base, isSelf: true }).reason).toMatch(/본인/);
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
    expect(tx).toMatch(/isPresident: hasJobTitle\(callerData, freshJobMap, JOB_APPROVER_TITLE\)/);
    // 직업 문서도 트랜잭션 안에서 다시 읽은 것만 쓴다 — 바깥 스냅샷(jobMap)으로 대통령을 인정하지 않는다.
    expect(tx).toMatch(/const d = await transaction\.get\(db\.collection\("jobs"\)\.doc\(id\)\);\s*if \(d\.exists && d\.data\(\)\.classCode === classCode\) freshJobMap\.set/);
    expect(tx).not.toMatch(/hasJobTitle\([^)]*, jobMap, JOB_APPROVER_TITLE\)/);
  });

  it("⭐ 판정이 상태를 바꾸는 쓰기보다 먼저다", () => {
    const gate = tx.indexOf("canProcessJobApplication(");
    expect(gate).toBeGreaterThan(-1);
    expect(tx.indexOf("transaction.update(")).toBeGreaterThan(gate);
  });

  it("⭐ 신청자의 대통령 여부도 트랜잭션 안에서 읽어 넘긴다", () => {
    expect(tx).toMatch(/applicantIsPresident: studentData\s*\?\s*hasJobTitle\(studentData, freshJobMap, JOB_APPROVER_TITLE\)\s*:\s*undefined/);
  });

  it("⭐ 위임(delegatedPermissions)으로는 열리지 않는다", () => {
    const code = fn.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    expect(code).not.toContain("delegatedPermissions");
  });
});
