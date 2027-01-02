import { describe, it, expect } from "vitest";
import { formatKoreanShort, formatShopPrice } from "../../utils/numberFormatter";

describe("formatKoreanShort — 카드·목록의 짧은 금액", () => {
  it.each([
    [8004402719, "80억 440만"], [17200120, "1720만"], [9500, "9500"], [0, "0"], [10000, "1만"],
    [1234567890123, "1조 2345억"], [-17200120, "-1720만"], ["17,200,120", "1720만"], [100000000, "1억"],
  ])("%s → %s", (n, want) => expect(formatKoreanShort(n)).toBe(want));
  it("⭐ 올림하지 않는다 — 실제보다 많아 보이면 안 된다", () => expect(formatKoreanShort(19999)).toBe("1만"));
  it("숫자가 아니면 0", () => { expect(formatKoreanShort(undefined)).toBe("0"); expect(formatKoreanShort(NaN, "알찬")).toBe("0알찬"); });
  it("⭐ 상점 값은 만 아래를 버리지 않는다(싸 보이면 안 된다)", () => expect(formatShopPrice(12345, "알찬")).toBe("1만 2345알찬"));
});
