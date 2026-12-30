// 계정 완전 삭제 — 누구를 지울 수 있는지와, 화면 세 곳이 모두 서버 함수를 쓰는지.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { blockReason, canDeleteSelf, isFreshLogin } = createRequire(import.meta.url)("../../../functions/accountDeletionRules.js");
const read = (p) => readFileSync(p, "utf8");
const T = { uid: "t1", classCode: "AAA111" };

describe("deleteAccounts 판정", () => {
  it("우리 반 학생만 지울 수 있다", () => {
    expect(blockReason(T, "s1", { classCode: "AAA111" })).toBe("");
    expect(blockReason(T, "s1", { classCode: "BBB222" })).not.toBe("");
    expect(blockReason(T, "s1", {})).not.toBe("");
    expect(blockReason(T, "s1", null)).not.toBe("");
  });
  it("미지정·빈 학급끼리는 같은 반이 아니다", () => {
    expect(blockReason({ ...T, classCode: "미지정" }, "s1", { classCode: "미지정" })).not.toBe("");
    expect(blockReason({ ...T, classCode: undefined }, "s1", {})).not.toBe("");
  });
  it.each(["isAdmin", "isTeacher", "isSuperAdmin"])("%s 계정은 못 지운다", (k) => {
    expect(blockReason(T, "x", { classCode: "AAA111", [k]: true })).not.toBe("");
  });
  it("자기 자신은 목록으로 못 지운다", () => {
    expect(blockReason(T, "t1", { classCode: "AAA111" })).not.toBe("");
  });
  it("⭐ 학생은 스스로 못 지운다(지우고 다시 만들어 하루 한도를 되돌리는 길)", () => {
    expect(canDeleteSelf({ classCode: "AAA111" })).toBe(false);
    expect(canDeleteSelf(undefined)).toBe(false);
    expect(canDeleteSelf({ isAdmin: true })).toBe(true);
    expect(read("functions/accountDeletionService.js")).toMatch(/self === true\) \{\s*if \(!canDeleteSelf\(userData\)\) throw/);
  });
  it("본인 탈퇴는 5분 안에 비밀번호를 확인했을 때만", () => {
    expect(isFreshLogin(1000, 1000e3 + 299e3)).toBe(true);
    expect(isFreshLogin(1000, 1000e3 + 301e3)).toBe(false);
    expect(isFreshLogin(undefined, Date.now())).toBe(false);
  });
});

describe("화면이 users 문서만 지우지 않는다", () => {
  it.each(["src/components/StudentManager.js", "src/pages/my-profile/MyProfile.js"])("⭐ %s", (f) => {
    const s = read(f);
    expect(s).toContain('"deleteAccounts"');
    expect(s).not.toMatch(/\bdeleteDoc\(|\bdeleteUser\(/);
  });
  it("⭐ users 문서는 맨 끝에 지운다 — 먼저 지우면 중간 실패 뒤 다시 못 지운다", () => {
    const s = read("functions/accountDeletionService.js");
    const body = s.slice(s.indexOf("async function wipeAccount"), s.indexOf("async function recountClass"));
    const at = ["await wipeRecords(userRef);", "deleteUser(uid)", "await userRef.delete()"].map((t) => body.indexOf(t));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(s).not.toMatch(/recursiveDelete\((userRef|db\.collection)/);
  });
});
