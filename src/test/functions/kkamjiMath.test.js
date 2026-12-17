/** ⛏️ 깜지코인 장부 계산 — 값·장수·거스름돈·부가세, 그리고 화면 식 = 서버 식. */
import { describe, it, expect, vi } from "vitest";
import * as M from "../../../functions/kkamjiMath.js";

vi.mock("../../firebase", () => ({ functions: {}, httpsCallable: () => async () => ({ data: {} }) }));
vi.mock("../../firebase/db/kkamji", () => ({ fetchKkamji: async () => null }));
const { offerTotal, fineSheets } = await import("../../utils/kkamji");

describe("깜지코인 계산", () => {
  it("문서가 없으면 꺼짐·1장 100만", () => {
    expect(M.readState(undefined)).toMatchObject({ enabled: false, price: 1_000_000, wallets: {}, offers: {} });
  });
  it("깨진 값은 기본값으로 — 돈 계산에 들이지 않는다", () => {
    for (const price of ["1000000", -5, 0, 1.5, Infinity, NaN, M.MAX_PRICE + 1]) expect(M.readState({ price }).price).toBe(1_000_000);
    expect(M.walletOf(M.readState({ wallets: { a: "9", b: -3, c: 2 } }), "a")).toBe(0);
    expect(M.walletOf(M.readState({ wallets: { b: -3 } }), "b")).toBe(0);
    for (const papersOut of [undefined, "3", -1, 1.5]) expect(M.readState({ papersOut }).papersOut).toBe(0);
    expect(M.readState({ papersOut: 3 }).papersOut).toBe(3);
  });
  it("장수는 1~100 정수만", () => {
    for (const n of [0, -1, 1.5, "1", NaN, 101]) expect(M.isSheets(n)).toBe(false);
    expect(M.isSheets(1) && M.isSheets(100)).toBe(true);
  });
  it("벌금은 올림 장수 · 남는 값은 거스름돈", () => {
    expect(M.finePlan(500_000, 1_000_000)).toEqual({ sheets: 1, credit: 1_000_000, change: 500_000 });
    expect(M.finePlan(1_000_000, 1_000_000)).toEqual({ sheets: 1, credit: 1_000_000, change: 0 });
    expect(M.finePlan(1_000_001, 1_000_000).sheets).toBe(2);
  });
  it("장터: 구매자가 내는 돈 = 판매자 몫 + 부가세 10%", () => {
    expect(M.saleAmounts(1_200_000, 3)).toEqual({ seller: 3_600_000, tax: 360_000, total: 3_960_000 });
  });
  it("화면이 보여 주는 값 = 서버가 계산하는 값", () => {
    for (const [unitPrice, sheets] of [[1, 1], [5, 7], [1_234_567, 13], [999_999, 100]]) {
      expect(offerTotal({ unitPrice, sheets })).toBe(M.saleAmounts(unitPrice, sheets).total);
    }
    for (const fine of [1, 999_999, 1_000_001, 7_300_000]) {
      const { sheets, change } = M.finePlan(fine, 1_000_000);
      expect(fineSheets(fine, 1_000_000)).toEqual({ sheets, change });
    }
  });
});
