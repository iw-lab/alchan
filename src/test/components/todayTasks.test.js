// 학생 첫 화면 «오늘 할일» — 두 묶음과 «끝낸 할일» 접기
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import TodayTasks, { splitTasks, isTaskDone } from "../../components/TodayTasks";
import { waitedText, processApprovals } from "../../utils/bulkTaskApproval";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const jobs = [{ id: "j1", title: "칠판 도우미", tasks: [{ id: "a", name: "칠판 지우기", clicks: 0, maxClicks: 1 }, { id: "b", name: "분필 정리", clicks: 2, maxClicks: 2 }] }];
const common = [{ id: "c", name: "책 읽기", clicks: 3, maxClicks: 3 }, { id: "d", name: "인사하기", clicks: 0, maxClicks: 5 }];

describe("오늘 할일", () => {
  it("끝낸 것은 «끝낸 할일 2개»로 접히고 누르면 나온다", () => {
    render(<TodayTasks jobs={jobs} commonTasks={common} onPickJob={() => {}} onRequestApproval={() => {}} />);
    expect(screen.getByText("내 직업")).toBeTruthy();
    expect(screen.getByText("모두 함께")).toBeTruthy();
    expect(screen.queryByText("분필 정리")).toBeNull();
    fireEvent.click(screen.getByTestId("done-tasks"));
    expect(screen.getByTestId("done-tasks").textContent).toContain("끝낸 할일 2개");
    expect(screen.getByText("분필 정리")).toBeTruthy();
    expect(screen.getByText("책 읽기")).toBeTruthy();
  });
  it("상한이 없는 할일은 끝난 것으로 치지 않는다", () => {
    expect(isTaskDone({ clicks: 9, maxClicks: 0 })).toBe(false);
    expect(splitTasks(jobs, common).done.map((d) => d.task.id)).toEqual(["b", "c"]);
  });
  it("⭐ 마지막 한 번을 내는 순간 카드가 내려가 보상 창이 사라지지 않는다", async () => {
    let finish;
    const ask = vi.fn(() => new Promise((r) => { finish = r; }));
    const view = (clicks) => <TodayTasks jobs={[{ ...jobs[0], tasks: [{ ...jobs[0].tasks[0], clicks }] }]} commonTasks={[]} onPickJob={() => {}} onRequestApproval={ask} />;
    const { rerender } = render(view(0));
    fireEvent.click(screen.getByText("칠판 지우기").closest("button"));
    fireEvent.click(within(screen.getByRole("dialog", { name: "무엇을 받을까요?" })).getByRole("button", { name: "현금 받기" }));
    expect(ask).toHaveBeenCalledTimes(1);
    rerender(view(1)); // 부모가 횟수를 먼저 올린다
    expect(screen.getByRole("dialog", { name: "무엇을 받을까요?" })).toBeTruthy();
    await act(async () => { finish(3000); });
    expect(screen.queryByTestId("done-tasks")).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(screen.getByTestId("done-tasks").textContent).toContain("끝낸 할일 1개");
  });
});

describe("승인 기다리는 할일", () => {
  it("가장 오래 기다린 시간", () => {
    const now = Date.UTC(2027, 0, 2, 9);
    const at = (min) => ({ toMillis: () => now - min * 60000 });
    expect([0, 12, 185, 2900].map((m) => waitedText(at(m), now))).toEqual(["방금", "12분", "3시간", "2일"]);
    expect(waitedText(null, now)).toBe("");
  });
  it("하나가 실패해도 나머지를 이어 승인한다", async () => {
    const call = vi.fn(async ({ approvalId }) => { if (approvalId === "x") throw new Error("막힘"); return { data: { success: approvalId !== "y" } }; });
    expect(await processApprovals(["1", "x", "y", "2"], "approve", call)).toEqual({ doneIds: ["1", "2"], failed: 2 });
  });
});
