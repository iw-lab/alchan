// 레벨은 머리줄과 프로필이 같아야 한다 — 머리줄만 0 을 1 로 바꿔 보였다
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { getLevelInfo } from "../../utils/levelSystem";

describe("레벨 표시", () => {
  const header = readFileSync("src/components/AlchanHeader.js", "utf8");
  it("머리줄이 레벨 0 을 다른 숫자로 바꾸지 않는다", () => {
    expect(header).not.toMatch(/levelInfo\?\.level \|\|/);
    expect(header.match(/levelInfo\?\.level \?\? 0/g).length).toBe(5);
  });
  it("0 레벨이 실제로 있다(그래서 위 규칙이 필요하다)", () => {
    expect(getLevelInfo(0).level).toBe(0);
  });
});
