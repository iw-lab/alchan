/**
 * 1-2 대출이 버는 돈처럼 보이던 것 — 예금·적금·대출 세 갈래로 나눈 글과 색을 실제로 그려서 본다.
 *  · 예금: «10만을 맡기면 N일 뒤 +이자» · 초록 · 오름 아이콘 · «가입»
 *  · 적금: «날마다 1만씩 N일 넣으면 이자 +이자» · 초록 · «가입»
 *  · 대출: «10만을 빌리면 N일 뒤 (전체 금액)을 갚아요» + «이자 …» · 주황 · 오름 아이콘 없음 · «빌리기»
 *  · 신용등급 연동이 켜져 있으면 실제 금리가 등급으로 바뀌므로 «기본 금리로»를 앞에 붙인다.
 *  · 대출 쪽 어디에도(목록·누른 뒤 창·상환 창·완료 글) 초록·오름 화살표·«가입»이 남지 않는다.
 *  · 가입 창·상환 창의 글자는 옅은 색(…-300/400/500, amber-600)을 쓰지 않는다(흰 바탕 대비 4.5:1 미만).
 * 시험 자료는 지어낸 상품 이름만 쓴다.
 */
import React from "react";
import { readFileSync } from "node:fs";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { vi, describe, it, expect, afterEach } from "vitest";

vi.mock("../../firebase", () => ({
  db: {},
  doc: vi.fn(),
  serverTimestamp: vi.fn(),
  increment: vi.fn(),
  runTransaction: vi.fn(),
  onSnapshot: vi.fn(),
  collection: vi.fn(),
  getDocs: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  functions: {},
  httpsCallable: vi.fn(),
}));
vi.mock("../../firebase/db/finance", () => ({
  fetchCreditRecord: async () => null,
  fetchFinanceSwitches: async () => ({}),
}));
vi.mock("../../utils/firestoreHelpers", () => ({ logActivity: vi.fn(), ACTIVITY_TYPES: {} }));
vi.mock("../../utils/netAssets", () => ({
  isNetAssetsNegative: async () => false,
  NEGATIVE_ASSETS_MESSAGE: "",
  invalidateAssetCaches: vi.fn(),
}));

import {
  AvailableProductItem,
  ProductSection,
  SubscriptionModal,
  LoanRepaymentModal,
} from "../../pages/banking/ParkingAccount";

afterEach(cleanup);

const product = { id: "p1", name: "새싹 상품", dailyRate: 0.1, termInDays: 7, minAmount: 1000, maxAmount: 500000 };
// 100000 × 1.001^7 = 100,702.1 → 이자 702 · 갚을 돈 100,702
const GREEN = /(emerald|green)-\d{2,3}/;
const FAINT_TEXT = /\btext-(?:[a-z]+-(?:300|400|500)|amber-600)\b/;

const classesOf = (root) =>
  [root, ...root.querySelectorAll("*")]
    .map((el) => el.getAttribute("class") || "")
    .join(" ");

describe("상품 한 줄 — 종류마다 다른 글", () => {
  it("예금: 맡기면 +이자 · 초록 · 오름 아이콘 · 가입", () => {
    const { container } = render(<AvailableProductItem product={product} kind="deposits" onSubscribe={() => {}} />);
    expect(container.textContent).toContain("10만을 맡기면 7일 뒤 +702알찬");
    expect(screen.getByRole("button").textContent).toBe("가입");
    expect(classesOf(container)).toMatch(GREEN);
    expect(container.querySelector(".lucide-trending-up")).not.toBeNull();
  });

  it("적금: 날마다 1만씩 넣으면 이자 +○○ (calculateSavingsInterest 기준)", () => {
    // Σ_{i=0..6} 10000 × 1.001^(7−i) − 70000 = 281.0… → 281
    const { container } = render(<AvailableProductItem product={product} kind="savings" onSubscribe={() => {}} />);
    expect(container.textContent).toContain("날마다 1만씩 7일 넣으면 이자 +281알찬");
    expect(screen.getByRole("button").textContent).toBe("가입");
    expect(classesOf(container)).toMatch(GREEN);
  });

  it("대출: 빌리면 전체 금액을 갚는다 · 이자 줄 · 주황 · 오름 아이콘 없음 · 빌리기", () => {
    const { container } = render(<AvailableProductItem product={product} kind="loans" onSubscribe={() => {}} />);
    expect(container.textContent).toContain("10만을 빌리면 7일 뒤 10만 702알찬을 갚아요");
    expect(container.textContent).toContain("이자 702알찬");
    expect(container.textContent).not.toContain("기본 금리로");
    expect(container.textContent).not.toContain("가입");
    expect(container.textContent).not.toMatch(/\+\s?\d/);
    expect(screen.getByRole("button").textContent).toBe("빌리기");
    expect(classesOf(container)).not.toMatch(GREEN);
    expect(classesOf(container)).toMatch(/amber-(700|800|900)/);
    expect(container.querySelector(".lucide-trending-up")).toBeNull();
  });

  it("대출: 신용등급으로 금리가 바뀌면 금액 앞에 «기본 금리로»", () => {
    const { container } = render(
      <AvailableProductItem product={product} kind="loans" creditAdjusted onSubscribe={() => {}} />,
    );
    expect(container.textContent).toContain("기본 금리로 10만을 빌리면 7일 뒤 10만 702알찬을 갚아요");
  });

  it("누르면 onSubscribe 가 불린다", () => {
    const onSubscribe = vi.fn();
    render(<AvailableProductItem product={product} kind="loans" onSubscribe={onSubscribe} />);
    fireEvent.click(screen.getByRole("button", { name: "빌리기" }));
    expect(onSubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("상품 묶음 제목", () => {
  const section = (kind, extra = {}) =>
    render(
      <ProductSection
        title="대출"
        kind={kind}
        icon={null}
        subscribedProducts={[]}
        availableProducts={[product]}
        onSubscribe={() => {}}
        onCancel={() => {}}
        onMaturity={() => {}}
        {...extra}
      />,
    );

  it("대출: 빌릴 수 있는 상품 · 갚아야 할 돈 · 비면 좋은 상태", () => {
    const { container } = section("loans");
    expect(screen.getByText("빌릴 수 있는 상품")).toBeTruthy();
    expect(screen.getByText("갚아야 할 돈")).toBeTruthy();
    expect(screen.getByText("갚을 돈이 없어요. 좋은 상태예요.")).toBeTruthy();
    expect(container.textContent).not.toContain("가입");
    expect(classesOf(container)).not.toMatch(GREEN);
  });

  it("대출 목록이 비어도 «가입» 글자가 없다", () => {
    const { container } = section("loans", { availableProducts: [] });
    expect(container.textContent).not.toContain("가입");
  });

  it("예금은 지금처럼 가입 가능한 상품 · 가입한 상품", () => {
    section("deposits");
    expect(screen.getByText("가입 가능한 상품")).toBeTruthy();
    expect(screen.getByText("가입한 상품")).toBeTruthy();
  });

  it("빌린 대출이 있으면 갚아야 할 돈 아래에 초록 없이 보인다", () => {
    const loan = {
      id: "l1",
      name: "새싹 상품",
      type: "loan",
      balance: 100000,
      originalBalance: 100000,
      rate: 0.1,
      termInDays: 7,
      totalInterestPaid: 50,
      startDate: new Date(),
      maturityDate: new Date(Date.now() - 86400000),
    };
    const { container } = section("loans", { subscribedProducts: [loan], onLoanRepay: () => {} });
    expect(container.textContent).not.toContain("가입");
    expect(classesOf(container)).not.toMatch(GREEN);
  });
});

describe("누른 뒤 뜨는 창", () => {
  const openModal = (productType, loanCredit = null) => {
    const view = render(
      <SubscriptionModal
        isOpen
        onClose={() => {}}
        product={product}
        productType={productType}
        onConfirm={() => {}}
        isProcessing={false}
        loanCredit={loanCredit}
      />,
    );
    fireEvent.change(view.container.querySelector("input[type=number]"), { target: { value: "100000" } });
    return view;
  };

  it("대출 창: «가입»·초록 없음 · 갚을 전체 금액 · 단추는 빌리기", () => {
    const { container } = openModal("loans", { grade: 2, cash: 50000 });
    expect(container.textContent).not.toContain("가입");
    expect(container.textContent).toContain("100,");
    expect(classesOf(container)).not.toMatch(GREEN);
    expect(screen.getByRole("button", { name: "빌리기" })).toBeTruthy();
  });

  it("대출 창 글자 대비 — 옅은 글자색이 없다", () => {
    const { container } = openModal("loans", { grade: 4, cash: 50000 });
    expect(classesOf(container)).not.toMatch(FAINT_TEXT);
  });

  it("예금·적금 창 글자 대비 — 옅은 글자색이 없다", () => {
    for (const t of ["deposits", "savings"]) {
      const { container, unmount } = openModal(t);
      expect(classesOf(container), t).not.toMatch(FAINT_TEXT);
      unmount();
    }
  });

  it("분할 상환 창: 초록·옅은 글자 없음", () => {
    const loan = { id: "l1", name: "새싹 상품", type: "loan", balance: 100000, rate: 0.1, termInDays: 7, startDate: new Date(Date.now() - 3 * 86400000) };
    const { container } = render(
      <LoanRepaymentModal
        isOpen
        onClose={() => {}}
        product={loan}
        repayMode="installment"
        onConfirmLumpSum={() => {}}
        onConfirmInstallment={() => {}}
        isProcessing={false}
      />,
    );
    fireEvent.change(container.querySelector("input[type=number]"), { target: { value: "999999" } });
    expect(container.textContent).toContain("전액 상환됩니다");
    expect(classesOf(container)).not.toMatch(GREEN);
    expect(classesOf(container)).not.toMatch(FAINT_TEXT);
  });
});

describe("대출 완료·오류 글", () => {
  const src = readFileSync("src/pages/banking/ParkingAccount.js", "utf8");
  const calls = [];
  for (let i = src.indexOf("displayMessage("); i !== -1; i = src.indexOf("displayMessage(", i + 1)) {
    let depth = 0, j = i + "displayMessage".length;
    for (; j < src.length; j++) {
      if (src[j] === "(") depth++;
      else if (src[j] === ")" && --depth === 0) break;
    }
    calls.push(src.slice(i, j + 1));
  }

  it("displayMessage 호출을 읽었다", () => { expect(calls.length).toBeGreaterThan(10); });

  it("대출 완료 글은 초록(success)으로 뜨지 않는다", () => {
    const greenLoan = calls.filter((c) => /대출/.test(c) && /"success"/.test(c));
    expect(greenLoan).toEqual([]);
  });

  it("대출 입력 오류 글에 «가입»이 없다 — 종류에 맞는 말을 쓴다", () => {
    expect(src).toMatch(/isLoanType \? "대출" : "가입"/);
  });
});
