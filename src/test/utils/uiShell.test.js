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
  it("⭐ 알림은 모든 폭에서 한 줄로 접히고, «꼭 할 일»(깜지벌금·재정 제한)은 접힌 줄에 «꼭 확인»으로 드러난다", () => {
    expect(css).toMatch(/\n  ?main > \.app-banner\.app-banner--folded \{ display: none; \}|\nmain > \.app-banner\.app-banner--folded \{ display: none; \}/);
    expect(readFileSync("src/components/NoticeStrip.js", "utf8")).toMatch(/getAttribute\("role"\) === "alert"[\s\S]*꼭 확인/);
    for (const f of ["KkamjiDueBanner", "FinancialRestrictionBanner"]) expect(readFileSync(`src/components/${f}.js`, "utf8")).toContain('role="alert"');
    for (const f of ["EconomicEventBanner", "VoteReminderBanner", "AutoPriceNotice", "WelcomePopup"]) expect(readFileSync(`src/components/${f}.js`, "utf8")).not.toContain('role="alert"');
  });
  it("⭐ 홈·자산에는 진한 주인공 띠와 색 이름표가 있다 — 다 걷어냈더니 «너무 밋밋하다»였다", () => {
    const assets = readFileSync("src/pages/my-assets/MyAssets.js", "utf8"), home = readFileSync("src/pages/dashboard/Dashboard.js", "utf8");
    expect(css).toMatch(/\.hero-band \{[^}]*linear-gradient/);
    expect(assets).toContain("hero-band");
    expect(home).toContain("hero-band");
    for (const t of ["tone-green", "tone-sky", "tone-pink"]) expect(assets).toContain(`tone-tint ${t}`);
    expect(css).not.toMatch(/\.(tone|hero)-[a-z]*(card|panel)/); // 이 이름이면 [class*="card"] 규칙이 색을 흰색으로 덮는다
  });
});
