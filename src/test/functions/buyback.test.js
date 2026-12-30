import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUYBACK_REASON, buybackQuote, quoteFor } from "../../utils/buyback";

const server = createRequire(import.meta.url)("../../../functions/buybackRules.js");
const VALUES = [undefined, null, 0, -5, NaN, "abc", 1, 200, "1650000", 1650000, 28429949, 1000.5];

describe("국고 되팔기 — 안내한 값 = 들어오는 값", () => {
  it("화면과 서버가 모든 조합에서 같은 답을 낸다", () => {
    for (const storePrice of VALUES) for (const fairPrice of VALUES) for (const basePrice of VALUES) for (const paidUnitPrice of VALUES) {
      const input = { storePrice, fairPrice, basePrice, paidUnitPrice };
      if (JSON.stringify(buybackQuote(input)) !== JSON.stringify(server.buybackQuote(input))) expect.fail(JSON.stringify(input));
    }
  });
  it("장사 허용: 싸게 산 물건·선물도 오른 제값의 70%", () => {
    expect(quoteFor({ id: "a", price: 3230684, fairPrice: 3230684, basePrice: 206250 }, [{ id: "a", itemId: "a", lastPurchaseUnitPrice: 206250 }])).toMatchObject({ unitPrice: 2261479, basis: "store" });
    expect(quoteFor({ id: "a", price: 28429948, fairPrice: 25845407, basePrice: 1650000 }, [{ id: "a", itemId: "a" }])).toMatchObject({ unitPrice: 18091785, basis: "fair" });
  });
  it("싹쓸이(품절마다 +10%)로는 학급이 다 짜도 돈을 못 번다", () => {
    let price = 1000, spent = 0;
    for (let round = 0; round < 13; round++) { spent += price * 10; price = Math.round(price * 1.1); }
    expect(price * 0.7 * 130, "막지 않으면 이득이다").toBeGreaterThan(spent);
    expect(server.buybackQuote({ storePrice: price, fairPrice: 1000 }).unitPrice * 130).toBeLessThan(spent);
  });
  it("제값이 없는 물건은 낸 값·물가 기준선까지만", () => {
    expect(server.buybackQuote({ storePrice: 3000, basePrice: 500, paidUnitPrice: 1000 })).toMatchObject({ unitPrice: 700, basis: "paid" });
    expect(server.buybackQuote({ storePrice: 3000, basePrice: 500 })).toMatchObject({ unitPrice: 350, basis: "baseline" });
  });
  it("보유 문서가 둘이면 서버처럼 물건 번호와 같은 문서를 본다", () => {
    expect(quoteFor({ id: "a", price: 1000 }, [{ id: "zz", itemId: "a", lastPurchaseUnitPrice: 100 }, { id: "a", itemId: "a", lastPurchaseUnitPrice: 500 }]).unitPrice).toBe(350);
  });
  it("화면 두 곳이 상점가 × 0.7 을 따로 계산하지 않는다", () => {
    for (const f of ["src/contexts/ItemContext.js", "src/pages/my-items/MyItems.js"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("quoteFor(");
      expect(src, f).not.toMatch(/price\s*\*\s*0\.7/);
    }
    expect(Object.keys(BUYBACK_REASON)).toEqual(["store", "fair", "paid", "baseline"]);
  });
});
