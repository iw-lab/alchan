/**
 * 🧑‍🏫 선생님 화면 = 관리 기능이 먼저(2026-12-21 사용자 요청 «선생님 계정과 학생 계정이 똑같아서 불편»).
 *
 * 예전엔 선생님도 학생과 같은 하단 탭(홈·자산·은행·상점)을 받았고, 관리 화면은 사이드바 맨 아래
 * «알찬 관리자» 묶음을 펼쳐야 닿았다. 최근 60일 선생님이 한 일은 할일 승인 1,097건 ·
 * 돈 보내기/가져오기 508건이라, 이 둘이 한 번에 닿아야 한다.
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("../../contexts/MenuLocksContext", () => ({
  useMenuLocks: () => ({ lockedItemIds: ["banking"] }),
}));

import MobileNav from "../../components/MobileNav";
import TeacherQuickActions, { TEACHER_QUICK_ACTIONS } from "../../components/TeacherQuickActions";

const tabLabels = () =>
  [...screen.getByRole("navigation", { name: "주요 메뉴" }).querySelectorAll("button")].map((b) => b.textContent);

describe("하단 탭 — 선생님과 학생이 다르다", () => {
  it("⭐ 선생님 = 홈 · 할일 승인 · 돈 보내기 · 학생 목록 · 메뉴", () => {
    render(<MemoryRouter><MobileNav isTeacher isAdmin onOpenMenu={() => {}} /></MemoryRouter>);
    expect(tabLabels()).toEqual(["홈", "할일 승인", "돈 보내기", "학생 목록", "메뉴"]);
  });

  it("학생 = 할일 · 자산 · 상점 · 전체(잠근 은행은 빠진다)", () => {
    render(<MemoryRouter><MobileNav onOpenMenu={() => {}} /></MemoryRouter>);
    expect(tabLabels()).toEqual(["할일", "자산", "상점", "전체"]);
  });
});

describe("선생님 홈 바로가기", () => {
  it("⭐ 할일 승인·돈이 맨 앞, 리포트 단추(e2e 이름) 유지", () => {
    render(<MemoryRouter><TeacherQuickActions /></MemoryRouter>);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href")).slice(0, 2)).toEqual(["/admin/approvals", "/admin/money-transfer"]);
    expect(links.find((a) => a.dataset.testid === "dashboard-economy-report")?.getAttribute("href")).toBe("/admin/economy-report");
    expect(TEACHER_QUICK_ACTIONS.length).toBe(6);
  });

  it("홈은 선생님일 때만 바로가기를 그린다", () => {
    const code = readFileSync(resolve(process.cwd(), "src/pages/dashboard/Dashboard.js"), "utf8");
    expect(code).toMatch(/\{isAdmin\?\.\(\) && <TeacherQuickActions \/>\}/);
  });
});

describe("사이드바 — 선생님 메뉴가 맨 위", () => {
  it("⭐ 관리 항목 순서 = 할일 승인 → 직업 승인 → 돈 → 쿠폰 → 학생 목록, 모르는 항목은 맨 뒤", async () => {
    const { orderTeacherItems } = await import("../../utils/teacherMenuOrder");
    const ids = orderTeacherItems(
      ["teacherGuide", "newThing", "moneyTransfer", "studentManagement", "taskApprovals", "couponTransfer", "jobApprovals"].map((id) => ({ id })),
    ).map((x) => x.id);
    expect(ids).toEqual(["taskApprovals", "jobApprovals", "moneyTransfer", "couponTransfer", "studentManagement", "teacherGuide", "newThing"]);
  });

  it("⭐ 선생님이면 «선생님 메뉴»를 학생 메뉴보다 먼저 그린다", () => {
    const code = readFileSync(resolve(process.cwd(), "src/components/AlchanSidebar.js"), "utf8");
    const nav = code.slice(code.indexOf('<nav className="flex-1 py-3 px-4 space-y-1">'));
    const teacher = nav.indexOf("renderTeacherSection()");
    const studentMain = nav.indexOf('renderMenuSection("main"');
    expect(teacher).toBeGreaterThan(-1);
    expect(teacher).toBeLessThan(studentMain);
  });
});
