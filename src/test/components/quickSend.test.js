/**
 * 돈·쿠폰 보내기 — 기본 값을 정해 두고 학생 칸의 버튼 한 번에 바로 간다(2026-12-24 사용자).
 * 지키는 것: 기본 값이 남는다 · 한 번 누르면 그 학생만 한 번 · 연타해도 한 번 · 잘못 적은 값은 기본 값으로 바꿔 보내지 않는다
 *          · 실패 뒤 다시 누르면 같은 요청 번호(두 번 지급 방지) · 돈 가져오기(빚 허용)는 여전히 확인창을 거친다.
 */
import React from "react";
import { act, render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// 시험 준비 파일의 localStorage 는 아무것도 안 담는 가짜라, 진짜로 담는 것으로 바꿔 «남는지»를 잰다
const box = new Map();
vi.stubGlobal("localStorage", { getItem: (k) => (box.has(k) ? box.get(k) : null), setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k), clear: () => box.clear(), key: (i) => [...box.keys()][i], get length() { return box.size; } });
const calls = [];
let reply;
vi.mock("../../firebase", () => ({ functions: {}, httpsCallable: (_f, name) => (data) => { calls.push([name, data]); return reply(name, data); } }));
const members = [
  { id: "a", name: "가", studentNumber: 1, cash: 5000, coupons: 5 },
  { id: "b", name: "나", studentNumber: 2, cash: 100, coupons: 1 },
];
const refreshAllUsers = vi.fn(async () => members);
const userDoc = { uid: "t", id: "t", name: "교사", isAdmin: true, classCode: "T1" };
vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => {
    const [m, setM] = React.useState(members);
    return { userDoc, allClassMembers: m, setAllClassMembers: setM, loading: false, setUserDoc: () => {}, refreshAllUsers };
  },
}));
vi.mock("../../contexts/CurrencyContext", () => ({ useCurrency: () => ({ currencyUnit: "원" }) }));
vi.mock("../../hooks/useAppointedJobTitle", () => ({ default: () => false }));
const confirmDialog = vi.fn(async () => false);
vi.mock("../../utils/confirmDialog", () => ({ confirmDialog: (...a) => confirmDialog(...a) }));
const toastError = vi.fn();
vi.mock("../../utils/toast", () => ({ toast: { error: (m) => toastError(m), success: vi.fn() } }));

import MoneyTransfer from "../../pages/banking/MoneyTransfer";
import CouponTransfer from "../../pages/banking/CouponTransfer";
import { SEND_GRID_COLUMNS } from "../../components/SendGrid";

const ok = async (_n, d) => ({ data: { count: 1, totalProcessed: d.amount, updatedUsers: [], failures: [] } });
const cell = (id) => within(screen.getByTestId(`send-cell-${id}`));
const press = (id) => fireEvent.click(cell(id).getByRole("button"));

beforeEach(() => { calls.length = 0; reply = ok; localStorage.clear(); vi.clearAllMocks(); refreshAllUsers.mockClear(); });
afterEach(cleanup);

describe.each([
  ["돈", MoneyTransfer, "기본 금액", "adminCashAction", /✓ 630/, /✓ 27/],
  ["쿠폰", CouponTransfer, "기본 개수", "adminCouponAction", /✓ 700/, /✓ 30/],
])("%s 보내기", (_t, Page, label, fn, got700, got30) => {
  // got700: 돈은 세금 10% 를 뺀 «실제로 받은 돈»이 적힌다
  const setDefault = (v) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

  it("⭐ 기본 값이 다음에 들어와도 남는다", () => {
    render(<Page />); setDefault("700"); cleanup();
    render(<Page />);
    expect(screen.getByLabelText(label).value).toBe("700");
  });

  it("⭐ 칸의 버튼 한 번에 그 학생만, 연타해도 한 번 — 확인창·전체 새로 읽기 없이", async () => {
    render(<Page />); setDefault("700");
    const before = refreshAllUsers.mock.calls.length;
    const btn = cell("a").getByRole("button");
    act(() => { btn.click(); btn.click(); }); // 화면이 «처리 중»으로 바뀌기 전의 두 번째 누름
    await cell("a").findByText(got700);
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(fn);
    expect(calls[0][1]).toMatchObject({ targetUserIds: ["a"], action: "send", amountType: "fixed", amount: 700 });
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(refreshAllUsers.mock.calls.length).toBe(before);
  });

  it("칸에 적으면 그 학생만 그 값, 엔터도 그 학생만", async () => {
    render(<Page />); setDefault("700");
    fireEvent.change(cell("b").getByRole("textbox"), { target: { value: "30" } });
    fireEvent.keyDown(cell("b").getByRole("textbox"), { key: "Enter" });
    await cell("b").findByText(got30);
    expect(calls.map((c) => [c[1].targetUserIds, c[1].amount])).toEqual([[["b"], 30]]);
  });

  it("⭐ 잘못 적은 값은 기본 값으로 바꿔 보내지 않는다", () => {
    render(<Page />); setDefault("700");
    for (const v of ["0", "-5", "1.5", "십"]) {
      fireEvent.change(cell("a").getByRole("textbox"), { target: { value: v } });
      expect(cell("a").getByRole("button").disabled, v).toBe(true);
    }
  });

  it("⭐ 실패 뒤 다시 누르면 같은 요청 번호, 성공 뒤에는 새 번호", async () => {
    render(<Page />); setDefault("700");
    reply = async () => { throw new Error("끊김"); };
    press("a"); await waitFor(() => expect(toastError).toHaveBeenCalled());
    reply = ok;
    press("a"); await cell("a").findByText(got700);
    press("a"); await waitFor(() => expect(calls).toHaveLength(3));
    const k = calls.map((c) => c[1].idempotencyKey);
    expect(k[0]).toBe(k[1]); expect(k[2]).not.toBe(k[1]);
    await cell("a").findByText(got700);
  });

  it("여러 명을 골라 한 번에도 된다", async () => {
    render(<Page />); setDefault("700");
    fireEvent.click(screen.getByLabelText("전체 선택"));
    fireEvent.click(screen.getByRole("button", { name: /고른 2명에게 700.*씩 보내기/ }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0][1].targetUserIds).toEqual(["a", "b"]);
    await waitFor(() => expect(screen.queryByRole("button", { name: /고른/ })).toBeNull());
    expect(screen.getByLabelText(label).value).toBe("700");
  });
});

it("⭐ 돈 가져오기(마이너스 허용)는 칸의 버튼도 확인창을 거친다", async () => {
  render(<MoneyTransfer />);
  fireEvent.change(screen.getByLabelText("기본 금액"), { target: { value: "700" } });
  fireEvent.click(screen.getByRole("button", { name: /📥/ }));
  press("a");
  await waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(1));
  expect(confirmDialog.mock.calls[0][0]).toContain("700원");
  expect(calls).toHaveLength(0);
});

it("⭐ 마이너스 회수를 빠르게 두 번 눌러도 확인창은 하나, 취소하면 다시 누를 수 있다", async () => {
  render(<MoneyTransfer />);
  fireEvent.change(screen.getByLabelText("기본 금액"), { target: { value: "700" } });
  fireEvent.click(screen.getByRole("button", { name: /📥/ }));
  const btn = cell("a").getByRole("button");
  act(() => { btn.click(); btn.click(); });
  await waitFor(() => expect(btn.disabled).toBe(false));
  expect(confirmDialog).toHaveBeenCalledTimes(1);
  press("a"); await waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(2));
});

it.each([["돈", MoneyTransfer, "기본 금액"], ["쿠폰", CouponTransfer, "기본 개수"]])("⭐ %s — 여럿 중 일부만 실패하면 실패한 학생만 골라 둔다", async (_t, Page, label) => {
  render(<Page />);
  fireEvent.change(screen.getByLabelText(label), { target: { value: "700" } });
  fireEvent.click(screen.getByLabelText("전체 선택"));
  reply = async () => ({ data: { count: 1, totalProcessed: 700, updatedUsers: [], failures: [{ id: "b", reason: "x" }] } });
  fireEvent.click(screen.getByRole("button", { name: /고른 2명/ }));
  fireEvent.click(await screen.findByRole("button", { name: /고른 1명/ }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1][1].targetUserIds).toEqual(["b"]);
  expect(calls[1][1].idempotencyKey).not.toBe(calls[0][1].idempotencyKey);
  await screen.findByRole("button", { name: /고른 1명/ });
});

it("한 줄은 많아야 4칸", () => { expect(SEND_GRID_COLUMNS).toContain("/ 4)"); });
