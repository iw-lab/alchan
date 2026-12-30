/** 처리방침 변경 고지 — 시행 7일 전부터 모든 사람에게, 기간이 지나면·닫으면 안 보인다. 처리방침 날짜와 어긋나지 않는다. */
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
let auth = {};
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
import { NEXT_POLICY } from "../../utils/policyVersion";
import PolicyChangeNotice, { NOTICE } from "../../components/PolicyChangeNotice";
const DEC10 = Date.parse("2026-12-31T09:00:00+09:00");
const show = (now = DEC10) => render(<MemoryRouter><PolicyChangeNotice now={now} /></MemoryRouter>);

describe("처리방침 변경 고지 띠", () => {
  beforeEach(() => { const m = new Map(); vi.stubGlobal("localStorage", { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("⭐ 선생님·학생 모두에게 보인다(학생도 처리방침 당사자)", () => {
    auth = { user: { uid: "t1" }, userDoc: { classCode: "C1", isAdmin: true } };
    expect(show().queryByTestId("policy-change-notice")).toBeTruthy();
    cleanup();
    auth = { user: { uid: "s1" }, userDoc: { classCode: "C1", isAdmin: false } };
    expect(show().queryByTestId("policy-change-notice")).toBeTruthy();
  });

  it("로그인 안 했으면 안 보인다", () => {
    auth = {};
    expect(show().queryByTestId("policy-change-notice")).toBeNull();
  });

  it("⭐ 2/8 까지 보이고 2/9 0시(KST)부터 저절로 사라진다", () => {
    auth = { user: { uid: "s2" }, userDoc: { classCode: "C1" } };
    expect(show(Date.parse("2027-02-08T23:59:00+09:00")).queryByTestId("policy-change-notice")).toBeTruthy();
    cleanup();
    expect(show(Date.parse("2027-02-09T00:00:00+09:00")).queryByTestId("policy-change-notice")).toBeNull();
  });

  it("닫으면 다시 안 뜬다", () => {
    auth = { user: { uid: "t3" }, userDoc: { classCode: "C1", isTeacher: true } };
    const a = show(); fireEvent.click(a.getByText("알겠어요")); expect(a.queryByTestId("policy-change-notice")).toBeNull(); a.unmount();
    expect(show().queryByTestId("policy-change-notice")).toBeNull();
  });

  it("⭐ 고지 시행일이 처리방침 시행일과 같고, 고지 기간이 시행 7일 전을 덮는다", () => {
    const policy = readFileSync(resolve(process.cwd(), "src/pages/legal/PrivacyPolicy.js"), "utf8");
    expect(policy).toContain("시행일: ${NEXT_POLICY.label}");
    expect(NOTICE.version).toBe(NEXT_POLICY.version);
    expect(NOTICE.untilMs).toBeGreaterThan(NEXT_POLICY.ms + 7 * 86400e3);
    // 수집 항목 추가는 처리방침 12조대로 30일 전에 알린다
    expect(NEXT_POLICY.ms - Date.parse("2026-12-31T00:00:00+09:00")).toBeGreaterThan(30 * 86400e3);
  });

  it("⭐ 레이아웃 알림 자리에 붙어 있다", () => {
    const layout = readFileSync(resolve(process.cwd(), "src/components/AlchanLayout.js"), "utf8");
    expect(layout).toMatch(/import PolicyChangeNotice from "\.\/PolicyChangeNotice"/);
    expect(layout).toContain("<PolicyChangeNotice />");
  });
});
