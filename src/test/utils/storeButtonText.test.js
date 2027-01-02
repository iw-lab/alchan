import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  storeButtonState,
  noneAffordable,
  PICK_JOB_PATH,
  STORE_TEXT,
} from "../../utils/storeButtonText";

// 새 학생에게 모든 단추가 «잔액 부족»으로 보이던 문제(spec 1-4).
// 학생이 «왜 못 사는지»와 «무엇을 하면 되는지»를 단추 한 줄로 알게 한다.
const student = { isTeacher: false, hasJob: true, pendingJob: null, lastNetSalary: 0, loanBalance: 0 };

describe("storeButtonState — 상점 단추 글", () => {
  it("품절이 가장 먼저", () => {
    const s = storeButtonState({ ...student, price: 100, cash: 1000, soldOut: true });
    expect(s).toMatchObject({ text: "품절", enabled: false, action: "none", kind: "soldOut" });
  });

  it("살 수 있으면 구매하기", () => {
    const s = storeButtonState({ ...student, price: 100, cash: 100 });
    expect(s).toMatchObject({ text: "구매하기", enabled: true, action: "buy", kind: "buy" });
  });

  it("직업이 없고 신청 중도 아니면 «직업부터 시작해요» — 누르면 직업 고르기로", () => {
    const s = storeButtonState({ ...student, hasJob: false, pendingJob: false, price: 5000, cash: 0 });
    expect(s).toMatchObject({ text: "직업부터 시작해요", enabled: true, action: "pickJob", kind: "pickJob" });
    expect(PICK_JOB_PATH).toBe("/dashboard/tasks?pickJob=1");
  });

  it("직업 신청 중이면 직업 안내 대신 모으는 중", () => {
    const s = storeButtonState({ ...student, hasJob: false, pendingJob: true, price: 5000, cash: 0 });
    expect(s).toMatchObject({ text: "모으는 중", enabled: false, action: "none", kind: "saving" });
  });

  it("⭐ 신청 여부를 못 읽었으면 «신청 안 함»으로 단정하지 않는다", () => {
    const s = storeButtonState({ ...student, hasJob: false, pendingJob: null, price: 5000, cash: 0, lastNetSalary: 9000 });
    expect(s.kind).toBe("saving");
    expect(s.text).toBe("모으는 중");
  });

  it("지난 주급과 더하면 살 수 있으면 «주급 받으면 살 수 있어요»(누를 수 없음)", () => {
    const s = storeButtonState({ ...student, price: 5000, cash: 2000, lastNetSalary: 3000 });
    expect(s).toMatchObject({ text: "주급 받으면 살 수 있어요", enabled: false, action: "none", kind: "afterPayday" });
    expect(s.shortfall).toBe(3000);
  });

  it("주급을 더해도 모자라면 모으는 중", () => {
    const s = storeButtonState({ ...student, price: 50000, cash: 2000, lastNetSalary: 3000 });
    expect(s).toMatchObject({ text: "모으는 중", enabled: false, kind: "saving" });
    expect(s.shortfall).toBe(48000);
  });

  it("대출금 때문에만 못 사면 «빌린 돈으로는 살 수 없어요»", () => {
    const s = storeButtonState({ ...student, price: 5000, cash: 6000, loanBalance: 3000 });
    expect(s).toMatchObject({ text: "빌린 돈으로는 살 수 없어요", enabled: false, kind: "loan" });
    expect(s.shortfall).toBe(2000);
  });

  it("⭐ 대출이 있으면 «주급 받으면»은 빌린 돈을 뺀 돈 + 주급으로 견준다", () => {
    // 현금 4000 중 3000이 빌린 돈 → 쓸 수 있는 돈 1000. 1000 + 주급 3000 < 5000
    const no = storeButtonState({ ...student, price: 5000, cash: 4000, loanBalance: 3000, lastNetSalary: 3000 });
    expect(no.kind).toBe("saving");
    const yes = storeButtonState({ ...student, price: 5000, cash: 4000, loanBalance: 3000, lastNetSalary: 4000 });
    expect(yes.kind).toBe("afterPayday");
  });

  it("선생님은 직업·주급 안내 없이 모으는 중(살 수 있으면 지금처럼 구매)", () => {
    const t = { ...student, isTeacher: true, hasJob: false, pendingJob: false, lastNetSalary: 99999 };
    expect(storeButtonState({ ...t, price: 100, cash: 0 }).kind).toBe("saving");
    expect(storeButtonState({ ...t, price: 100, cash: 100 }).action).toBe("buy");
  });

  it("현금을 아직 모르면 누를 수 없는 구매하기", () => {
    const s = storeButtonState({ ...student, price: 100, cash: undefined });
    expect(s).toMatchObject({ text: "구매하기", enabled: false, kind: "unknown" });
  });

  it("어떤 경우에도 «잔액 부족»을 돌려주지 않는다", () => {
    const cases = [
      { price: 1, cash: 0 }, { price: 1, cash: 0, hasJob: false, pendingJob: false },
      { price: 9, cash: 5, lastNetSalary: 9 }, { price: 9, cash: 9, loanBalance: 5 },
    ];
    for (const c of cases) expect(storeButtonState({ ...student, ...c }).text).not.toMatch(/잔액/);
  });
});

describe("noneAffordable — 맨 위 한 줄", () => {
  it("살 수 있는 것이 하나도 없을 때만 참", () => {
    expect(noneAffordable([{ kind: "saving" }, { kind: "soldOut" }])).toBe(true);
    expect(noneAffordable([{ kind: "saving" }, { kind: "buy" }])).toBe(false);
    expect(noneAffordable([])).toBe(false);
    expect(noneAffordable([{ kind: "unknown" }])).toBe(false); // 현금을 모르면 단정하지 않는다
  });
  it("안내 글은 원문 그대로", () => {
    expect(STORE_TEXT.paydayHint).toBe("주급은 월요일에 들어와요. 갖고 싶은 물건을 미리 골라 보세요.");
  });
});

describe("상점 화면 소스에 «잔액 부족»이 없다", () => {
  const files = [
    "src/pages/market/ItemStore.js",
    "src/pages/market/AvatarShop.js",
    "src/pages/market/PersonalShop.js",
    "src/pages/market/GroupPurchase.js",
    "src/pages/market/Auction.js",
  ];
  it.each(files)("%s", (f) => {
    const src = readFileSync(resolve(process.cwd(), f), "utf8");
    expect(src).not.toMatch(/잔액\s*부족|잔액이\s*부족|대출금 제외/);
  });
  it("두 화면이 같은 판단 함수를 쓴다", () => {
    for (const f of files.slice(0, 2)) {
      expect(readFileSync(resolve(process.cwd(), f), "utf8"), f).toMatch(/storeButtonState\(/);
    }
  });
});
