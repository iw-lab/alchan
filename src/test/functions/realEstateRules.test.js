// 매물에 name 이 없는 것이 정상 — undefined 를 쓰면 월세·구매 트랜잭션이 통째로 실패한다(2026-05-22~12-30 실제 사고).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { propertyLabel, isRentDormant, DORMANT_DAYS, splitRent, arrearsOf, ownLimitReached, occupancyAfterPurchase, rentDayOf, paidRecently, MIN_GAP_DAYS, DEFAULT_RENT_DAY, DEFAULT_RENT_PERCENT } from "../../../functions/realEstateRules";
import { isPaused } from "../../utils/rent";
import * as UI from "../../utils/rent";
const D = 864e5;
describe("부동산 공용 판정", () => {
  it("이름이 없으면 번호로 부르고 undefined 는 나오지 않는다", () => {
    expect(propertyLabel({ id: "3" }, "3")).toBe("매물 #3"); expect(propertyLabel({}, "7")).toBe("매물 #7"); expect(propertyLabel({ name: "창가" }, "1")).toBe("창가");
  });
  it("70일 넘게 멈춘 계약만 쉬는 것으로 본다(방학 9주는 그대로 이어진다)", () => {
    expect(isRentDormant(0, 63 * D)).toBe(false); expect(isRentDormant(0, DORMANT_DAYS * D)).toBe(false); expect(isRentDormant(0, 71 * D)).toBe(true); expect(isRentDormant(undefined, 71 * D)).toBe(true);
  });
  it("⭐ 돈이 모자라면 가진 만큼만 걷고 나머지는 밀린다(마이너스 없음, 최대 4주치)", () => {
    expect(splitRent({ rent: 100, cash: 1000 })).toEqual({ due: 100, paid: 100, arrears: 0 });
    expect(splitRent({ rent: 100, arrears: 50, cash: 120 })).toEqual({ due: 150, paid: 120, arrears: 30 });
    expect(splitRent({ rent: 100, cash: -500 })).toEqual({ due: 100, paid: 0, arrears: 100 });
    expect(splitRent({ rent: 100, arrears: 400, cash: 0 }).arrears).toBe(400);
    expect(() => splitRent({ rent: NaN, cash: 1 })).toThrow(); expect(() => splitRent({ rent: "5", cash: 1 })).toThrow();
  });
  it("밀린 월세는 그 세입자 것만", () => {
    expect(arrearsOf({ tenantId: "a", rentArrears: { tenantId: "a", amount: 5 } })).toBe(5); expect(arrearsOf({ tenantId: "b", rentArrears: { tenantId: "a", amount: 5 } })).toBe(0);
  });
  it("⭐ 산 뒤 누가 사나: 세입자는 그대로, 빈집은 집 없는 학생만 들어간다", () => {
    expect(occupancyAfterPurchase({ tenantId: "x", buyerId: "me", buyerLivesElsewhere: false })).toBe("keepTenant");
    expect(occupancyAfterPurchase({ tenantId: "me", buyerId: "me" })).toBe("moveIn");
    expect(occupancyAfterPurchase({ tenantId: null, buyerId: "me", buyerLivesElsewhere: true })).toBe("leaveEmpty");
    expect(occupancyAfterPurchase({ tenantId: null, buyerId: "me", buyerLivesElsewhere: false })).toBe("moveIn");
  });
  it("소유 한도: 설정이 있는 학급만", () => { expect(ownLimitReached({ maxOwned: 2 }, 2)).toBe(true); expect(ownLimitReached({ maxOwned: 2 }, 1)).toBe(false); expect(ownLimitReached({}, 9)).toBe(false); expect(ownLimitReached({ maxOwned: 0 }, 9)).toBe(false); });
  it("⭐ 화면과 서버의 기본값이 같다", () => {
    expect(UI.RECOMMENDED.rentDay).toBe(DEFAULT_RENT_DAY); expect(UI.RECOMMENDED.rentPercentage).toBe(DEFAULT_RENT_PERCENT); expect(UI.MIN_GAP_DAYS).toBe(MIN_GAP_DAYS);
    for (const s of [{}, { rentDay: 3 }, { rentDay: 9 }, { rentDay: "2" }]) expect(UI.rentDayOf(s)).toBe(rentDayOf(s));
  });
  it("⭐ 월요일에 직접 걷으면 그 주 금요일에는 또 걷지 않고, 다음 주 금요일에는 걷는다", () => {
    const mon = Date.parse("2027-01-04T08:30:00+09:00"); expect(paidRecently(mon, mon + 4 * D)).toBe(true); expect(paidRecently(mon + 4 * D, mon + 11 * D)).toBe(false);
    for (const d of [0, 69, 71]) expect(isPaused(0, d * D)).toBe(isRentDormant(0, d * D)); expect(isPaused(undefined, 1)).toBe(true);
  });
  it("다음 월세날: 08:30 이 지나면 다음 주, 방금 냈으면 한 주 건너뛴다", () => {
    const t = (x) => Date.parse(`${x}+09:00`);
    expect(UI.nextRentMs(5, t("2026-12-30T17:00:00"))).toBe(t("2027-01-01T08:30:00"));
    expect(UI.nextRentMs(5, t("2027-01-01T08:31:00"))).toBe(t("2027-01-08T08:30:00"));
    const paid = t("2026-12-30T10:00:00"); expect(UI.nextRentMs(5, t("2026-12-30T17:00:00"), paid)).toBe(t("2027-01-08T08:30:00")); expect(paidRecently(paid, t("2027-01-01T08:30:00"))).toBe(true);
    expect(UI.rentDateText(t("2027-01-01T08:30:00"))).toBe("1월 1일 금요일");
  });
  it("⭐ 서버가 매물 이름을 그대로 기록하지 않는다", () => {
    for (const f of ["functions/index.js", "functions/scheduler-http.js", "functions/rentService.js"]) expect(readFileSync(f, "utf8")).not.toMatch(/propertyName: (propertyData|fresh|property|prop)\.name,/);
  });
});
