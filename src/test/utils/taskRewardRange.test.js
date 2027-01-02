// 화면 안내의 최솟값 = 서버 뽑기 표의 최솟값. 서버 표를 고치고 화면을 안 고치면 여기서 빨강.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TASK_REWARD_MIN, TASK_REWARD_HINT } from "../../utils/taskRewardRange";

const src = readFileSync("functions/index.js", "utf8");
const table = src.slice(src.indexOf("const TASK_REWARD_TABLES"), src.indexOf("function generateTaskReward"));
const minOf = (key) => {
  const block = table.match(new RegExp(`${key}: \\[([\\s\\S]*?)\\]`))[1];
  return Math.min(...[...block.matchAll(/amount: (\d+)/g)].map((m) => Number(m[1])));
};
describe("할일 보상 안내", () => {
  it("⭐ 현금·쿠폰 최솟값이 서버 표와 같다", () => {
    expect(TASK_REWARD_MIN).toEqual({ cash: minOf("cash"), coupon: minOf("coupon") });
  });
  it("안내 글", () => expect(TASK_REWARD_HINT).toBe("끝내면 보상 뽑기 · 현금 1천부터 또는 쿠폰 1장부터"));
});
