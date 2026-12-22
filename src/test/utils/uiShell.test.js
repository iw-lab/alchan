// 2026-12-22 화면 정리에서 되돌아가기 쉬운 것만 지킨다.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
const css = readFileSync("src/index.css", "utf8");
describe("화면 뼈대", () => {
  it("⭐ 전자칠판(큰 화면+손가락)은 기준 글자가 커지고, 글자 크기 설정이 그 위에 곱해진다", () => {
    expect(css).toMatch(/@media \(min-width: 1600px\) and \(any-pointer: coarse\) \{\s*:root \{ --root-font: 20px; \}/);
    const theme = readFileSync("src/contexts/ThemeContext.js", "utf8");
    expect(theme).toContain("calc(var(--root-font, 16px) * ${scale})");
    expect(theme).not.toMatch(/style\.fontSize = `\$\{/); // px 로 박으면 위 규칙이 조용히 죽는다(실제로 그랬다)
  });
  it("⭐ 반투명 흐림(backdrop-filter)을 다시 넣지 않는다 — 전자칠판에서 스크롤이 끊긴다", () => {
    const hits = execSync("git ls-files -co --exclude-standard src", { encoding: "utf8" }).split("\n")
      .filter((f) => /\.(js|css)$/.test(f) && !/MusicRoom|src\/test\//.test(f))
      .filter((f) => { try { return /backdrop-filter\s*:|backdropFilter\s*:|backdrop-blur/i.test(readFileSync(f, "utf8")); } catch { return false; } });
    expect(hits).toEqual([]);
  });
  it("⭐ 토스트는 머리줄 아래에 뜨고, 거래 소식은 오류로 띄우지 않는다 — 송금 버튼을 계속 덮었다", () => {
    expect(readFileSync("src/components/ToastHost.js", "utf8")).toMatch(/fixed inset-x-0 top-\[4\.5rem\]/);
    expect(readFileSync("src/components/AlchanSidebar.js", "utf8")).toMatch(/toast\.info\(\s*`💰 확인하지 않은 거래 내역/);
  });
});
