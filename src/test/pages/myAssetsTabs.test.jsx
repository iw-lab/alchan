/**
 * 3-5 나의 자산 — 카드 아홉 장을 세 탭(`내 돈`·`목표`·`투자와 빚`)에 나눠 담는다.
 *  · 처음은 `내 돈` · `?transfer=true` 로 오면 지금처럼 송금 창
 *  · 탭은 role=tablist/tab, ←/→·Home/End 로 옮긴다
 *  · 탭을 바꿔도 Firestore 읽기가 늘지 않는다(카드를 다시 마운트하지 않는다)
 *  · 어려운 말 아래 한 줄 풀이(총 순자산·파킹통장; 신용등급은 카드 안)
 * 시험 자료는 지어낸 별명만.
 */
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";

const reads = { getDocs: 0, getDoc: 0 };
const mounts = { insurance: 0, credit: 0, savingsGoal: 0, badge: 0 };

vi.mock("../../firebase", () => ({
  db: {},
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => { reads.getDoc++; return { exists: () => false, data: () => ({}) }; }),
  getDocs: vi.fn(async () => { reads.getDocs++; return { docs: [], empty: true, forEach: () => {} }; }),
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  functions: {},
  httpsCallable: vi.fn(() => async () => ({ data: { success: true } })),
}));
vi.mock("firebase/firestore", () => ({ limit: vi.fn(() => ({})), orderBy: vi.fn(() => ({})) }));
vi.mock("../../utils/classCoupon", () => ({ fetchClassCouponValue: async () => 1000 }));
vi.mock("../../firebase/db/finance", () => ({
  fetchCreditRecord: async () => null,
  fetchFinanceSwitches: async () => ({ creditLink: true }),
}));
vi.mock("../../utils/firestoreHelpers", () => ({
  safeTimestampToDate: (v) => new Date(v || Date.now()),
  getCachedFirestoreData: () => null,
  setCachedFirestoreData: () => {},
}));
// 실제 AuthContext 처럼 렌더마다 같은 객체를 돌려준다(새 객체면 [user] 효과가 매번 다시 읽는다).
const auth = {
  user: { uid: "u1" },
  userDoc: { id: "u1", name: "1번 빠른 사자", classCode: "T1", cash: 123456, coupons: 3 },
  users: [],
  classmates: [],
  loading: false,
  optimisticUpdate: () => {},
  refreshUserDocument: () => {},
};
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../components/DailyReward", () => ({ DailyRewardBanner: () => null }));
vi.mock("../../components/AlchanLayout", () => ({ AlchanLoading: () => <div>불러오는 중</div> }));
vi.mock("../../components/LoginWarning", () => ({ default: () => null }));
vi.mock("../../components/WeeklyBookModal", () => ({ default: () => <div data-testid="weekly-book" /> }));
vi.mock("../../components/modals/TransferModal", () => ({ default: () => <div data-testid="transfer-modal">송금 창</div> }));
vi.mock("../../components/InsuranceCard", () => ({
  default: function InsuranceMock() { React.useEffect(() => { mounts.insurance++; }, []); return <div data-testid="card-insurance" />; },
}));
vi.mock("../../components/CreditGradeCard", () => ({
  default: function CreditMock() { React.useEffect(() => { mounts.credit++; }, []); return <div data-testid="card-credit" />; },
}));
vi.mock("../../components/SavingsGoalCard", () => ({
  default: function SavingsGoalMock() { React.useEffect(() => { mounts.savingsGoal++; }, []); return <div data-testid="card-savings-goal" />; },
}));
vi.mock("../../components/BadgeShelf", () => ({
  default: function BadgeMock() { React.useEffect(() => { mounts.badge++; }, []); return <div data-testid="card-badge" />; },
}));

import MyAssets from "../../pages/my-assets/MyAssets";

const renderAt = (url = "/my-assets") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <MyAssets />
    </MemoryRouter>,
  );

beforeEach(() => {
  reads.getDocs = 0; reads.getDoc = 0;
  Object.keys(mounts).forEach((k) => { mounts[k] = 0; });
  localStorage.clear();
});
afterEach(cleanup);

const panel = (id) => screen.getByTestId(`asset-panel-${id}`);

describe("나의 자산 세 탭", () => {
  it("탭 세 개가 글자 그대로, 처음은 «내 돈»", async () => {
    renderAt();
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["내 돈", "목표", "투자와 빚"]);
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(panel("money").hidden).toBe(false);
    expect(panel("goals").hidden).toBe(true);
    expect(panel("invest").hidden).toBe(true);
  });

  it("카드가 맞는 탭에 담긴다", async () => {
    renderAt();
    await screen.findAllByRole("tab");
    const money = within(panel("money"));
    expect(money.getByText("보유 현금")).toBeTruthy();
    expect(money.getByText("총 순자산")).toBeTruthy();
    expect(money.getByText("파킹통장")).toBeTruthy();
    expect(money.getByText("보유 쿠폰")).toBeTruthy();
    expect(money.getByText(/이번 주 가계부/)).toBeTruthy();
    expect(money.getByText(/최근 입출금 내역/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "목표" }));
    const goals = within(panel("goals"));
    expect(goals.getByTestId("card-savings-goal")).toBeTruthy();
    expect(goals.getByTestId("card-badge")).toBeTruthy();
    expect(goals.getByRole("link", { name: /쿠폰 목표/ }).getAttribute("href")).toBe("/coupon-goal");

    fireEvent.click(screen.getByRole("tab", { name: "투자와 빚" }));
    const invest = within(panel("invest"));
    expect(invest.getByTestId("card-credit")).toBeTruthy();
    expect(invest.getByTestId("card-insurance")).toBeTruthy();
    for (const label of ["주식", "부동산", "예금·적금", "대출"]) expect(invest.getByText(label)).toBeTruthy();
  });

  it("어려운 말 아래 한 줄 풀이", async () => {
    renderAt();
    await screen.findAllByRole("tab");
    const money = within(panel("money"));
    expect(money.getByText("가진 것을 모두 더하고 빌린 돈을 뺀 값")).toBeTruthy();
    expect(money.getByText("언제든 꺼낼 수 있는 통장")).toBeTruthy();
  });

  it("누르면 탭이 바뀌고 키보드(→·←·End·Home)로도 옮긴다", async () => {
    renderAt();
    const tabs = await screen.findAllByRole("tab");
    fireEvent.click(tabs[1]);
    expect(panel("goals").hidden).toBe(false);
    expect(panel("money").hidden).toBe(true);
    fireEvent.keyDown(tabs[1], { key: "ArrowRight" });
    expect(panel("invest").hidden).toBe(false);
    expect(document.activeElement).toBe(tabs[2]);
    fireEvent.keyDown(tabs[2], { key: "ArrowRight" });
    expect(panel("money").hidden).toBe(false);
    fireEvent.keyDown(tabs[0], { key: "End" });
    expect(panel("invest").hidden).toBe(false);
    fireEvent.keyDown(tabs[2], { key: "Home" });
    expect(panel("money").hidden).toBe(false);
    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(panel("invest").hidden).toBe(false);
    expect(tabs.filter((t) => t.tabIndex === 0)).toHaveLength(1);
  });

  it("탭을 바꿔도 Firestore 를 더 읽지 않고 카드를 다시 띄우지 않는다", async () => {
    renderAt();
    const tabs = await screen.findAllByRole("tab");
    await waitFor(() => expect(reads.getDocs).toBeGreaterThan(0));
    const before = { ...reads };
    const mountedBefore = { ...mounts };
    for (let i = 0; i < 3; i++) for (const t of tabs) fireEvent.click(t);
    await new Promise((r) => setTimeout(r, 20));
    expect(reads).toEqual(before);
    expect(mounts).toEqual(mountedBefore);
    expect(Object.values(mounts).every((n) => n === 1)).toBe(true);
  });

  it("?transfer=true 로 오면 송금 창이 열린다(탭은 «내 돈»)", async () => {
    renderAt("/my-assets?transfer=true");
    expect(await screen.findByTestId("transfer-modal")).toBeTruthy();
    expect(screen.getAllByRole("tab")[0].getAttribute("aria-selected")).toBe("true");
  });

  it("그냥 오면 송금 창은 닫혀 있다", async () => {
    renderAt();
    await screen.findAllByRole("tab");
    expect(screen.queryByTestId("transfer-modal")).toBeNull();
  });

  it("제목 줄은 메뉴와 같은 «나의 자산»", async () => {
    renderAt();
    await screen.findAllByRole("tab");
    const head = screen.getByTestId("page-head");
    expect(within(head).getByRole("heading").textContent).toBe("나의 자산");
    expect(within(head).getByRole("button", { name: "새로고침" })).toBeTruthy();
  });
});
