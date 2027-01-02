// 선생님 첫 화면의 승인 대기 — 처음에는 건수만 세고(읽기 1건), 목록은 누를 때만 읽는다(2027-01-02).
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ count: vi.fn(), list: vi.fn() }));
const call = vi.hoisted(() => vi.fn(async () => ({ data: { success: true } })));
vi.mock("../../firebase/db/taskApprovals", () => ({ countPendingTaskApprovals: db.count, fetchPendingTaskApprovals: db.list, PENDING_FETCH_LIMIT: 50 }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => call }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { uid: "t" }, userDoc: { classCode: "A" } }) }));
vi.mock("../../hooks/useApprovalUndo", () => ({ default: () => ({ undoGroups: [], undoBusyId: null, rememberApproved: () => {}, handleUndo: () => {} }) }));
import TeacherApprovals from "../../components/TeacherApprovals";

const rows = Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, taskName: `할일 ${i}`, cardType: "cash", rewardAmount: 1000, requestedAt: new Date() }));
const show = (classCode) => render(<MemoryRouter><TeacherApprovals classCode={classCode} /></MemoryRouter>);

describe("선생님 첫 화면 승인 대기 읽기", () => {
  beforeEach(() => { db.count.mockReset(); db.list.mockReset(); });
  it("처음에는 세기만 하고, «여기서 보기»를 눌러야 목록을 읽는다", async () => {
    db.count.mockResolvedValue(7); db.list.mockResolvedValue(rows);
    show("A");
    expect(await screen.findByText(/승인 기다리는 할일 7건/)).toBeTruthy();
    expect(db.list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("approvals-open"));
    expect(await screen.findAllByTestId("approval-line")).toHaveLength(5);
    expect(db.list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "할일 0 승인" }));
    expect(await screen.findByText(/승인 기다리는 할일 6건/)).toBeTruthy();
  });
  it("기다리는 것이 없으면 목록을 읽지 않는다", async () => {
    db.count.mockResolvedValue(0);
    show("B");
    expect(await screen.findByText(/기다리는 할일이 없어요/)).toBeTruthy();
    expect(db.list).not.toHaveBeenCalled();
  });
});
