/**
 * 할일 승인 «되돌리기» 줄 — 글(원문 그대로)·10분 보관(sessionStorage)·줄 모양.
 * 진짜 판정은 서버(functions/taskApprovalUndoService.js) — src/test/functions/undoTaskApproval.test.js.
 */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  UNDO_WINDOW_MS,
  approvedLabel,
  bulkApprovedLabel,
  undoConfirmMessage,
  addUndoGroup,
  pruneUndoGroups,
  removeUndoItem,
  loadUndoGroups,
  saveUndoGroups,
  toUndoItem,
} from "../../utils/approvalUndo";
import ApprovalUndoBar from "../../pages/admin/ApprovalUndoBar";

const item = (id, taskName = "교실 청소", extra = {}) => ({ id, taskName, cardType: "cash", rewardAmount: 30000, ...extra });

describe("글", () => {
  it("원문: «할일 이름»을 승인했어요 — 받침 따라 을/를", () => {
    expect(approvedLabel("교실 청소")).toBe("«교실 청소»를 승인했어요");
    expect(approvedLabel("책 읽기 30분")).toBe("«책 읽기 30분»을 승인했어요");
    expect(approvedLabel("우유 급식")).toBe("«우유 급식»을 승인했어요");
  });
  it("원문: 12건을 승인했어요", () => {
    expect(bulkApprovedLabel(12)).toBe("12건을 승인했어요");
  });
  it("원문: 보상 3만 알찬이 학생 통장에서 빠져요. 되돌릴까요? (확인 창은 줄이지 않는다)", () => {
    expect(undoConfirmMessage({ cardType: "cash", rewardAmount: 30000 }, "알찬")).toBe("보상 3만 알찬이 학생 통장에서 빠져요. 되돌릴까요?");
    expect(undoConfirmMessage({ cardType: "cash", rewardAmount: 5000 }, "알찬")).toBe("보상 5000 알찬이 학생 통장에서 빠져요. 되돌릴까요?");
    expect(undoConfirmMessage({ cardType: "cash", rewardAmount: 500000 }, "원")).toBe("보상 50만 원이 학생 통장에서 빠져요. 되돌릴까요?");
  });
  it("쿠폰이면 쿠폰 말로", () => {
    expect(undoConfirmMessage({ cardType: "coupon", rewardAmount: 5 })).toBe("보상 쿠폰 5개가 학생에게서 빠져요. 되돌릴까요?");
  });
  it("보관 모양에 학생 이름은 없다", () => {
    expect(toUndoItem({ id: "a1", taskName: "청소", cardType: "cash", rewardAmount: 1000, studentName: "하나", studentId: "s1" })).toEqual({ id: "a1", taskName: "청소", cardType: "cash", rewardAmount: 1000 });
  });
});

describe("10분 보관", () => {
  beforeEach(() => sessionStorage.clear());
  it("10분이 지나면 걷는다", () => {
    const t0 = 1_000_000;
    const g = addUndoGroup([], [item("a1")], t0);
    expect(pruneUndoGroups(g, t0 + UNDO_WINDOW_MS - 1)).toHaveLength(1);
    expect(pruneUndoGroups(g, t0 + UNDO_WINDOW_MS)).toHaveLength(0);
  });
  it("새 묶음이 앞, 같은 승인은 한 번만, 되돌린 건 빠진다", () => {
    const t0 = 1_000_000;
    let g = addUndoGroup([], [item("a1"), item("a2")], t0);
    g = addUndoGroup(g, [item("a2")], t0 + 1000);
    expect(g.map((x) => x.items.map((i) => i.id))).toEqual([["a2"], ["a1"]]);
    g = removeUndoItem(g, "a2");
    expect(g.map((x) => x.items.map((i) => i.id))).toEqual([["a1"]]);
    expect(removeUndoItem(g, "a1")).toEqual([]);
  });
  it("새로 고쳐도 10분 안이면 남는다(sessionStorage) · 다른 선생님 것은 안 보인다 · 비면 지운다", () => {
    const g = addUndoGroup([], [item("a1")]);
    saveUndoGroups("t1", g);
    expect(loadUndoGroups("t1")).toEqual(g);
    expect(loadUndoGroups("t2")).toEqual([]);
    expect(loadUndoGroups("t1", Date.now() + UNDO_WINDOW_MS + 1)).toEqual([]);
    saveUndoGroups("t1", []);
    expect(sessionStorage.getItem("approvalUndo:t1")).toBeNull();
  });
  it("깨진 저장값에 던지지 않는다", () => {
    sessionStorage.setItem("approvalUndo:t1", "{not json");
    expect(loadUndoGroups("t1")).toEqual([]);
    sessionStorage.setItem("approvalUndo:t1", JSON.stringify([{ at: "x", items: [] }, null]));
    expect(loadUndoGroups("t1")).toEqual([]);
  });
});

describe("줄 모양", () => {
  it("한 건: «교실 청소»를 승인했어요 · 되돌리기 — 누르면 그 승인으로 부른다", () => {
    const onUndo = vi.fn();
    render(<ApprovalUndoBar groups={addUndoGroup([], [item("a1")])} busyId={null} onUndo={onUndo} />);
    expect(screen.getByText("«교실 청소»를 승인했어요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(onUndo).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }));
  });
  it("일괄: 12건을 승인했어요 · 하나씩 보기 → 펼치면 건마다 되돌리기", () => {
    const onUndo = vi.fn();
    const items = Array.from({ length: 12 }, (_, i) => item(`b${i}`, `할일${i}`));
    render(<ApprovalUndoBar groups={addUndoGroup([], items)} busyId={null} onUndo={onUndo} />);
    expect(screen.getByText("12건을 승인했어요")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "되돌리기" })).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "하나씩 보기" }));
    const buttons = screen.getAllByRole("button", { name: "되돌리기" });
    expect(buttons).toHaveLength(12);
    fireEvent.click(buttons[3]);
    expect(onUndo).toHaveBeenCalledWith(expect.objectContaining({ id: "b3" }));
  });
  it("되돌리는 중에는 다른 단추도 잠근다", () => {
    render(<ApprovalUndoBar groups={addUndoGroup([], [item("a1")])} busyId="a1" onUndo={vi.fn()} />);
    expect(screen.getByRole("button", { name: /되돌리는 중/ }).disabled).toBe(true);
  });
  it("줄이 없으면 아무것도 그리지 않는다", () => {
    const { container } = render(<ApprovalUndoBar groups={[]} busyId={null} onUndo={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("배선(승인 화면)", () => {
  const panel = readFileSync(resolve(process.cwd(), "src/pages/admin/AdminApprovalPanel.js"), "utf8");
  const home = readFileSync(resolve(process.cwd(), "src/components/TeacherApprovals.js"), "utf8");
  const hook = readFileSync(resolve(process.cwd(), "src/hooks/useApprovalUndo.js"), "utf8");
  it("되돌리기는 승인된 선생님에게만 — 국무총리·대통령·위임 학생·미승인 교사에게는 줄이 없다", () => {
    expect(hook).toMatch(/const canUndo =\s*userDoc\?\.isSuperAdmin === true \|\| \(userDoc\?\.isAdmin === true && userDoc\?\.isApproved === true\);/);
    // 권한이 없으면 기억하지도, 꺼내 오지도 않는다 → 묶음이 비어 줄이 그려지지 않는다
    expect(hook).toMatch(/useState\(\(\) => \(canUndo \? loadUndoGroups\(myUid\) : \[\]\)\)/);
    expect(hook).toMatch(/if \(!canUndo \|\| approvalDocs\.length === 0\) return;/);
    for (const screenSrc of [panel, home]) {
      expect(screenSrc).toMatch(/useApprovalUndo\(userDoc, user\?\.uid\)/);
      expect(screenSrc).toMatch(/<ApprovalUndoBar groups=\{undoGroups\}/);
    }
  });
  it("누르면 확인 창을 먼저 묻고, undoTaskApproval 을 approvalId 로 부른다", () => {
    expect(hook).toMatch(/await confirmDialog\(undoConfirmMessage\(item\)/);
    expect(hook).toMatch(/httpsCallable\(functions, "undoTaskApproval"\)/);
    expect(hook).toMatch(/undoTaskApproval\(\{ approvalId: item\.id \}\)/);
  });
  it("보관은 sessionStorage 만 — 새 Firestore 읽기를 만들지 않는다", () => {
    const reads = (src) => (src.match(/\b(getDocs|getDoc|onSnapshot|getCountFromServer)\(/g) || []).length;
    const util = readFileSync(resolve(process.cwd(), "src/utils/approvalUndo.js"), "utf8");
    const bar = readFileSync(resolve(process.cwd(), "src/pages/admin/ApprovalUndoBar.js"), "utf8");
    expect(reads(util) + reads(bar) + reads(hook)).toBe(0);
    // 승인 화면의 읽기 자리는 종전 그대로 넷(목록 구독 · 대기 건수 · 직업 · 국무총리)
    expect(reads(panel)).toBe(4);
  });
});
