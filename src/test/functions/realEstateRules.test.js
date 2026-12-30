// 매물에 name 이 없는 것이 정상 — undefined 를 쓰면 월세·구매 트랜잭션이 통째로 실패한다(2026-05-22~12-30 실제 사고).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { propertyLabel, isRentDormant, DORMANT_DAYS } from "../../../functions/realEstateRules";
const D = 864e5;
describe("부동산 공용 판정", () => {
  it("이름이 없으면 번호로 부르고 undefined 는 나오지 않는다", () => {
    expect(propertyLabel({ id: "3" }, "3")).toBe("매물 #3"); expect(propertyLabel({}, "7")).toBe("매물 #7"); expect(propertyLabel({ name: "창가" }, "1")).toBe("창가");
  });
  it("70일 넘게 멈춘 계약만 쉬는 것으로 본다(방학 9주는 그대로 이어진다)", () => {
    expect(isRentDormant(0, 63 * D)).toBe(false); expect(isRentDormant(0, DORMANT_DAYS * D)).toBe(false); expect(isRentDormant(0, 71 * D)).toBe(true); expect(isRentDormant(undefined, 71 * D)).toBe(true);
  });
  it("⭐ 서버가 매물 이름을 그대로 기록하지 않는다", () => {
    for (const f of ["functions/index.js", "functions/scheduler-http.js"]) expect(readFileSync(f, "utf8")).not.toMatch(/propertyName: (propertyData|fresh|property|prop)\.name,/);
  });
});
