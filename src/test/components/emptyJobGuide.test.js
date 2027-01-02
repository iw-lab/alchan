// 직업 없는 학생의 첫 화면 안내
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import JobStartGuide from "../../components/JobStartGuide";

afterEach(cleanup);

describe("첫 직업 안내", () => {
  it("신청 전 — 1단계가 켜지고 «직업 고르러 가기»가 직업 고르기를 연다", () => {
    const onPick = vi.fn();
    render(<JobStartGuide onPick={onPick} />);
    expect(screen.getByText("첫 직업을 신청해 보세요")).toBeTruthy();
    expect(screen.getByText("선생님이 승인하면 월요일마다 주급이 들어와요.")).toBeTruthy();
    expect(document.querySelector('[aria-current="step"]').textContent).toContain("직업 신청");
    fireEvent.click(screen.getByRole("button", { name: "직업 고르러 가기" }));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
  it("신청 중 — 2단계가 켜지고 단추는 «신청한 직업 보기»", () => {
    render(<JobStartGuide pendingTitles={["급식 도우미"]} onPick={() => {}} />);
    expect(screen.getByText("«급식 도우미» 승인을 기다리고 있어요")).toBeTruthy();
    expect(document.querySelector('[aria-current="step"]').textContent).toContain("승인 기다리기");
    expect(screen.getByRole("button", { name: "신청한 직업 보기" })).toBeTruthy();
  });
  it("주급 금액은 적지 않는다(학급마다 달라 틀린 숫자가 된다)", () => {
    const { container } = render(<JobStartGuide onPick={() => {}} />);
    expect(container.textContent.replace(/[123]/g, "")).not.toMatch(/\d/);
  });
  it("학생에게만 보이고, 선생님은 지금 글 그대로", () => {
    const home = readFileSync("src/pages/dashboard/Dashboard.js", "utf8");
    expect(home).toMatch(/needsJobGuide = [^;]*!isAdmin\?\.\(\)/);
    expect(home).toContain('title="표시할 직업이 없습니다"');
  });
});
