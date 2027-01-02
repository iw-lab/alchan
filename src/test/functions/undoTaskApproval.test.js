/**
 * 승인 되돌리기(undoTaskApproval) — 서버 함수를 메모리 Firestore 위에서 실제로 돌린다.
 *   U1 성공: 학생 현금이 보상만큼 줄고, 승인 문서는 undone·undoneAt·undoneBy, 학생 원장에 «되돌림» 한 줄(−)
 *   U2 10분 지남(서버 시각 기준) · U3 이미 씀(잔액 모자람 — 아무것도 안 바뀜) · U4 다른 학급 · U5 학생·국무총리·대통령·위임 학생이 부름
 *   U6 두 번 누름 · U7 동시에 누름 · U8 쿠폰 · U9 선생님 자신의 것(autoApproved)
 *   + 학생이 다른 반으로 옮김 · 보상 금액 상한 · 할일 횟수는 거절처럼 그대로 · 트랜잭션 안에서 선생님 권한 다시 확인
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createFakeFirestore, installFakeUtils } from "../helpers/fakeFirestore";

const require = createRequire(import.meta.url);
const F = (f) => resolve(process.cwd(), "functions", f);
const C = "undoC1";
const MIN = 60_000;
const SPENT_CASH = "이미 쓴 돈이라 되돌릴 수 없어요. 필요하면 «돈 가져오기»를 써 주세요.";

let fake, idx;
beforeAll(() => {
  fake = createFakeFirestore({});
  installFakeUtils(require, fake, F("utils.js"));
  // 가짜 utils 의 logActivity 는 아무것도 안 쓴다 — 원장 한 줄을 확인하려고 실제와 같은 모양으로 쓰게 바꾼다.
  const utils = require.cache[require.resolve(F("utils.js"))].exports;
  utils.logActivity = async (tx, userId, type, description, metadata = {}, ledger = {}) => {
    const data = {
      userId, type, description, metadata,
      amount: Number(ledger.amount) || 0,
      couponAmount: Number(ledger.couponAmount) || 0,
    };
    const ref = fake.db.collection("activity_logs").doc();
    if (tx) tx.set(ref, data);
    else await ref.set(data);
  };
  // 실제 checkAuthAndGetUserData 는 isAdmin·isSuperAdmin 도 돌려준다(processTaskApproval 이 그걸 본다) — 같게 맞춘다.
  const baseAuth = utils.checkAuthAndGetUserData;
  utils.checkAuthAndGetUserData = async (request, ...rest) => {
    const out = await baseAuth(request, ...rest);
    return { ...out, isAdmin: utils.hasAdminPower(out.userData), isSuperAdmin: out.userData?.isSuperAdmin === true };
  };
  idx = require(F("index.js"));
});

const approvedAt = (msAgo) => fake.Ts.fromMillis(Date.now() - msAgo);
const approval = (extra = {}) => ({
  classCode: C, studentId: "s1", studentName: "하나", taskId: "t1", taskName: "교실 청소",
  isJobTask: false, jobId: null, cardType: "cash", rewardAmount: 30_000,
  status: "approved", requestedAt: approvedAt(20 * MIN), processedAt: approvedAt(2 * MIN), processedBy: "teacher",
  ...extra,
});
const reset = (extra = {}) => {
  fake.store.clear();
  fake.clock.serverOffsetMs = 0;
  Object.entries({
    "users/teacher": { classCode: C, isAdmin: true, isApproved: true, cash: 10_000_000, name: "선생님" },
    "users/s1": { classCode: C, isAdmin: false, cash: 50_000, coupons: 7, name: "하나", completedTasks: { t1: 1 } },
    "users/pm": { classCode: C, isAdmin: false, cash: 0, name: "총리", appointedJobIds: ["jobPM"] },
    "users/pres": { classCode: C, isAdmin: false, cash: 0, name: "대통령", appointedJobIds: ["jobPres"] },
    "users/dele": { classCode: C, isAdmin: false, cash: 0, name: "위임", delegatedPermissions: { taskApproval: true } },
    "users/otherTeacher": { classCode: "undoC2", isAdmin: true, isApproved: true, cash: 0, name: "옆반" },
    "users/unapproved": { classCode: C, isAdmin: true, isApproved: false, cash: 0, name: "미승인" },
    "jobs/jobPM": { classCode: C, title: "국무총리" },
    "jobs/jobPres": { classCode: C, title: "대통령" },
    "pendingApprovals/a1": approval(),
    ...extra,
  }).forEach(([k, v]) => fake.store.set(k, { ...v }));
};
beforeEach(() => reset());

const undo = (approvalId = "a1", uid = "teacher") => idx.undoTaskApproval.run({ auth: { uid }, data: { approvalId } });
const student = () => fake.get("users/s1");
const doc = (id = "a1") => fake.get(`pendingApprovals/${id}`);
const undoLogs = () => fake.logs().filter((l) => /되돌림/.test(l.description || ""));

/** 돈·문서·원장이 하나도 안 바뀌었는가 */
const expectUntouched = (cash = 50_000, coupons = 7) => {
  expect(student().cash).toBe(cash);
  expect(student().coupons).toBe(coupons);
  expect(doc().status).toBe("approved");
  expect(doc().undoneAt).toBeUndefined();
  expect(undoLogs()).toHaveLength(0);
};

describe("U1 성공", () => {
  it("보상만큼 빠지고, 승인 문서가 undone 이 되고, 학생 원장에 «'교실 청소' 할일 보상 되돌림» 한 줄(−30,000)", async () => {
    const r = await undo();
    expect(r).toMatchObject({ success: true, message: "'교실 청소' 승인을 되돌렸어요. 30,000알찬을 학생 통장에서 뺐어요." });
    expect(student().cash).toBe(20_000);
    expect(student().coupons).toBe(7);
    expect(doc()).toMatchObject({ status: "undone", undoneBy: "teacher" });
    expect(doc().undoneAt).toBeTruthy();
    const logs = undoLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      userId: "s1", type: "CASH_EXPENSE", description: "'교실 청소' 할일 보상 되돌림",
      amount: -30_000, couponAmount: 0,
    });
    expect(logs[0].metadata).toMatchObject({ approvalId: "a1", source: "taskApprovalUndo" });
  });

  it("잔액이 보상과 꼭 같아도 된다(0 이 된다 — 마이너스는 아님)", async () => {
    reset({ "users/s1": { classCode: C, cash: 30_000, coupons: 0, name: "하나" } });
    await undo();
    expect(student().cash).toBe(0);
  });

  it("국무총리가 승인한 것도 선생님이 되돌릴 수 있다", async () => {
    reset({ "pendingApprovals/a1": approval({ processedBy: "pm" }) });
    await undo();
    expect(student().cash).toBe(20_000);
  });

  it("할일 횟수는 거절처럼 그대로 둔다(거절도 되돌리지 않는다)", async () => {
    await undo();
    expect(student().completedTasks).toEqual({ t1: 1 });
  });

  it("승인 → 되돌리기를 실제 승인 함수로 이어서: 잔액이 승인 전으로 돌아온다", async () => {
    reset({ "pendingApprovals/p1": approval({ status: "pending", processedAt: null, processedBy: null }) });
    await idx.processTaskApproval.run({ auth: { uid: "teacher" }, data: { approvalId: "p1", action: "approve" } });
    expect(student().cash).toBe(80_000);
    await undo("p1");
    expect(student().cash).toBe(50_000);
    expect(doc("p1").status).toBe("undone");
  });
});

describe("U2 10분", () => {
  it("9분 전 승인은 된다", async () => {
    reset({ "pendingApprovals/a1": approval({ processedAt: approvedAt(9 * MIN) }) });
    await undo();
    expect(student().cash).toBe(20_000);
  });
  it("11분 전 승인은 안 된다 — 아무것도 안 바뀐다", async () => {
    reset({ "pendingApprovals/a1": approval({ processedAt: approvedAt(11 * MIN) }) });
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition", message: expect.stringMatching(/10분/) });
    expectUntouched();
  });
  it("함수 시계가 아니라 서버 시각으로 잰다(서버가 11분 앞서 있으면 2분 전 승인도 지난 것)", async () => {
    fake.clock.serverOffsetMs = 11 * MIN;
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
    expectUntouched();
  });
  it("승인 시각이 없거나 이상하면 되돌리지 않는다", async () => {
    for (const processedAt of [null, undefined, "2027-01-02", 12345]) {
      reset({ "pendingApprovals/a1": approval({ processedAt }) });
      await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
      expectUntouched();
    }
  });
});

describe("U3 이미 씀", () => {
  it("현금이 보상보다 적으면 원문의 글로 끝나고 아무것도 안 바뀐다", async () => {
    reset({ "users/s1": { classCode: C, cash: 29_999, coupons: 7, name: "하나" } });
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition", message: SPENT_CASH });
    expectUntouched(29_999);
  });
  it("현금이 마이너스·없음·숫자 아님이어도 빼지 않는다", async () => {
    for (const cash of [-5, undefined, "50000", NaN]) {
      reset({ "users/s1": { classCode: C, cash, coupons: 7, name: "하나" } });
      await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
      expect(student().cash).toEqual(cash);
      expect(doc().status).toBe("approved");
    }
  });
});

describe("U4 다른 학급", () => {
  it("옆 반 선생님은 못 한다", async () => {
    await expect(undo("a1", "otherTeacher")).rejects.toMatchObject({ code: "permission-denied" });
    expectUntouched();
  });
  it("승인 뒤 학생이 다른 반으로 옮겼으면 되돌리지 않는다", async () => {
    reset({ "users/s1": { classCode: "undoC2", cash: 50_000, coupons: 7, name: "하나" } });
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition", message: expect.stringMatching(/다른 학급/) });
    expectUntouched();
  });
  it("학생 문서가 없으면 되돌리지 않는다", async () => {
    fake.store.delete("users/s1");
    await expect(undo()).rejects.toMatchObject({ code: "not-found" });
    expect(doc().status).toBe("approved");
  });
});

describe("U5 선생님만", () => {
  it("학생·국무총리·대통령·위임 학생·미승인 교사는 못 한다", async () => {
    for (const uid of ["s1", "pm", "pres", "dele", "unapproved"]) {
      await expect(undo("a1", uid)).rejects.toMatchObject({ code: "permission-denied" });
    }
    expectUntouched();
  });
  it("로그인 안 하면 못 한다", async () => {
    await expect(idx.undoTaskApproval.run({ data: { approvalId: "a1" } })).rejects.toMatchObject({ code: "unauthenticated" });
    expectUntouched();
  });
  it("트랜잭션 안에서 선생님 권한을 다시 읽는다 — 그 사이 승인이 풀렸으면 안 된다", async () => {
    const real = fake.db.runTransaction;
    fake.db.runTransaction = (fn) => {
      fake.store.set("users/teacher", { ...fake.get("users/teacher"), isApproved: false });
      return real(fn);
    };
    try {
      await expect(undo()).rejects.toMatchObject({ code: "permission-denied" });
    } finally {
      fake.db.runTransaction = real;
    }
    expectUntouched();
  });
  it("approvalId 가 없거나 이상하면 거절", async () => {
    for (const approvalId of [undefined, "", 5, "a/b", "x".repeat(200)]) {
      await expect(idx.undoTaskApproval.run({ auth: { uid: "teacher" }, data: { approvalId } })).rejects.toMatchObject({ code: "invalid-argument" });
    }
    expectUntouched();
  });
});

describe("U6·U7 한 번만", () => {
  it("두 번 누르면 두 번째는 «이미 되돌렸어요» — 한 번만 빠진다", async () => {
    await undo();
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition", message: expect.stringMatching(/이미 되돌린/) });
    expect(student().cash).toBe(20_000);
    expect(undoLogs()).toHaveLength(1);
  });
  it("동시에 셋이 눌러도 하나만 된다", async () => {
    const rs = await Promise.allSettled([undo(), undo(), undo()]);
    expect(rs.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(student().cash).toBe(20_000);
    expect(undoLogs()).toHaveLength(1);
  });
  it("대기·거절 문서는 되돌릴 게 없다", async () => {
    for (const status of ["pending", "rejected"]) {
      reset({ "pendingApprovals/a1": approval({ status }) });
      await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
      expect(student().cash).toBe(50_000);
    }
  });
  it("없는 승인 문서", async () => {
    await expect(undo("nope")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("U8 쿠폰", () => {
  it("쿠폰 보상이면 쿠폰만 빠지고 원장도 쿠폰 줄(−)", async () => {
    reset({ "pendingApprovals/a1": approval({ cardType: "coupon", rewardAmount: 5 }) });
    expect((await undo()).message).toBe("'교실 청소' 승인을 되돌렸어요. 쿠폰 5개를 학생에게서 뺐어요.");
    expect(student().coupons).toBe(2);
    expect(student().cash).toBe(50_000);
    const [log] = undoLogs();
    expect(log).toMatchObject({ type: "COUPON_TAKE", amount: 0, couponAmount: -5, description: "'교실 청소' 할일 보상 되돌림" });
  });
  it("쿠폰이 모자라면 쿠폰 말로 끝나고 아무것도 안 바뀐다", async () => {
    reset({ "pendingApprovals/a1": approval({ cardType: "coupon", rewardAmount: 10 }) });
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition", message: expect.stringMatching(/이미 쓴 쿠폰/) });
    expect(student().coupons).toBe(7);
    expect(doc().status).toBe("approved");
    expect(undoLogs()).toHaveLength(0);
  });
});

describe("U9 선생님 자신의 것", () => {
  it("autoApproved 문서는 대상이 아니다", async () => {
    reset({ "pendingApprovals/a1": approval({ studentId: "teacher", autoApproved: true, processedBy: "teacher" }) });
    const before = fake.get("users/teacher").cash;
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
    expect(fake.get("users/teacher").cash).toBe(before);
    expect(doc().status).toBe("approved");
  });
  it("표시가 빠졌어도 내 것이면 안 된다", async () => {
    reset({ "pendingApprovals/a1": approval({ studentId: "teacher" }) });
    await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
    expect(doc().status).toBe("approved");
  });
});

describe("보상 금액 검증(processTaskApproval 과 같은 상한)", () => {
  it("현금 500,000 초과·쿠폰 20 초과·음수·숫자 아님·알 수 없는 카드는 거절", async () => {
    const bad = [
      { cardType: "cash", rewardAmount: 500_001 },
      { cardType: "coupon", rewardAmount: 21 },
      { cardType: "cash", rewardAmount: -1 },
      { cardType: "cash", rewardAmount: "30000" },
      { cardType: "cash", rewardAmount: Infinity },
      { cardType: "gold", rewardAmount: 1 },
    ];
    for (const b of bad) {
      reset({ "users/s1": { classCode: C, cash: 10_000_000, coupons: 100, name: "하나" }, "pendingApprovals/a1": approval(b) });
      await expect(undo()).rejects.toMatchObject({ code: "failed-precondition" });
      expect(student().cash).toBe(10_000_000);
      expect(student().coupons).toBe(100);
    }
  });
  it("상한 그대로(현금 500,000)는 된다", async () => {
    reset({ "users/s1": { classCode: C, cash: 600_000, coupons: 0, name: "하나" }, "pendingApprovals/a1": approval({ rewardAmount: 500_000 }) });
    await undo();
    expect(student().cash).toBe(100_000);
  });
});
