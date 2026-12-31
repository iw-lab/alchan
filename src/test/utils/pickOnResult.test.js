// 뽑기ON → 알찬 결과 받기. 2026-11-26 선생님 신고: «당첨자 1명은 상금이 들어가는데
// 5명으로 하면 안 들어간다» — 받는 쪽이 winners[0] 만 읽어 나머지 4명을 버렸다.
import { describe, it, expect, vi, afterEach } from "vitest";
import { listenForPickOnResult, openPickOnForPrize, parsePrize, prizeSplit } from "../../utils/pickOn";

const ORIGIN = "https://iwpick.pages.dev";
const entries = ["가윤", "나래", "다솜", "라희", "마루", "바다", "사랑"].map((name, i) => ({
  name,
  weight: 1,
  userId: `u${i}`,
}));
const nameToUserId = null; // 더 쓰지 않는다(이름으로 찾지 않는다)

function send(data, origin = ORIGIN) {
  const source = { postMessage: vi.fn() };
  window.dispatchEvent(new MessageEvent("message", { data, origin, source }));
  return source;
}

let stop = null;
afterEach(() => stop?.());

function listen() {
  const onResult = vi.fn();
  stop = listenForPickOnResult({ rid: "r1", entries, nameToUserId, onResult });
  return onResult;
}

describe("뽑기ON 결과 — 당첨자 여럿", () => {
  it("5명이 오면 5명 모두 넘긴다(자리 번호의 학생 id 그대로)", () => {
    const onResult = listen();
    const idx = [4, 0, 6, 2, 3];
    const src = send({ type: "iwpick:result", rid: "r1", winners: idx.map((i) => entries[i].name), indexes: idx });
    expect(onResult).toHaveBeenCalledTimes(1);
    const r = onResult.mock.calls[0][0];
    expect(r.mismatch).toBe(false);
    expect(r.winners.map((w) => w.userId)).toEqual(["u4", "u0", "u6", "u2", "u3"]);
    expect(r.winners.map((w) => w.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(src.postMessage).toHaveBeenCalledWith({ type: "iwpick:ack", rid: "r1" }, ORIGIN);
  });

  it("1명이면 예전처럼 1명", () => {
    const onResult = listen();
    send({ type: "iwpick:result", rid: "r1", winners: ["다솜"], indexes: [2] });
    expect(onResult.mock.calls[0][0].winners).toEqual([{ userId: "u2", name: "다솜", rank: 1 }]);
  });

  it("한 명이라도 자리와 이름이 어긋나면 그 판 전체를 지급하지 않는다", () => {
    const onResult = listen();
    const src = send({ type: "iwpick:result", rid: "r1", winners: ["가윤", "나래", "다솜"], indexes: [0, 2, 2] });
    const r = onResult.mock.calls[0][0];
    expect(r.mismatch).toBe(true);
    expect(r.winners.every((w) => !w.userId)).toBe(true);
    expect(src.postMessage).toHaveBeenCalledWith({ type: "iwpick:ack", rid: "r1", refused: true }, ORIGIN);
  });

  // 교차검증(codex·gemini·meta) 지적 — 자리 번호가 없거나 이름이 비면 대조를 건너뛰고 지급됐다.
  it.each([
    ["이름이 비었다", { winners: [""], indexes: [0] }],
    ["자리 번호가 없다", { winners: ["가윤"], indexes: [] }],
    ["자리 번호가 -1(명단에 없음)", { winners: ["가윤"], indexes: [-1] }],
    ["자리 번호가 null(Number(null)=0)", { winners: ["가윤"], indexes: [null] }],
    ["자리 번호가 범위 밖", { winners: ["가윤"], indexes: [99] }],
    ["둘째만 자리 번호가 없다", { winners: ["가윤", "나래"], indexes: [0] }],
    ["21명(뽑기ON 상한 20 초과)", { winners: Array(21).fill("가윤"), indexes: Array(21).fill(0) }],
  ])("%s → 그 판 전체를 지급하지 않는다", (_, msg) => {
    const onResult = listen();
    const src = send({ type: "iwpick:result", rid: "r1", ...msg });
    const r = onResult.mock.calls[0]?.[0];
    expect(r?.mismatch).toBe(true);
    expect(r.winners.every((w) => !w.userId)).toBe(true);
    expect(src.postMessage).toHaveBeenCalledWith({ type: "iwpick:ack", rid: "r1", refused: true }, ORIGIN);
  });

  it("같은 학생이 두 번 오면 한 번만, 같은 판은 한 번만, 다른 사이트·다른 추첨은 버린다", () => {
    const onResult = listen();
    send({ type: "iwpick:result", rid: "r1", winners: ["가윤", "가윤"], indexes: [0, 0] });
    send({ type: "iwpick:result", rid: "r1", winners: ["나래"], indexes: [1] });
    send({ type: "iwpick:result", rid: "r1-2", winners: ["나래"], indexes: [1] }, "https://evil.example");
    send({ type: "iwpick:result", rid: "zz", winners: ["나래"], indexes: [1] });
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0][0].winners.map((w) => w.userId)).toEqual(["u0"]);
    send({ type: "iwpick:result", rid: "r1-2", winners: ["나래", "마루"], indexes: [1, 4] });
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(onResult.mock.calls[1][0]).toMatchObject({ round: "r1-2" });
  });
});

// 2026-12-31 선생님 «상금을 50000이라고 하고 들어갔는데 바꾸고 싶을 수 있잖아 — 뽑기온 안에서 수정 가능하게»
describe("뽑기ON 안에서 고친 상금", () => {
  const msg = { type: "iwpick:result", rid: "r1", winners: ["가윤"], indexes: [0] };
  it("고친 상금을 그 판의 상금으로 넘긴다(0 = 이번 판은 안 줌)", () => {
    const onResult = listen();
    send({ ...msg, prize: 30000 });
    send({ ...msg, rid: "r1-2", prize: 0 });
    expect(onResult.mock.calls.map((c) => c[0].prize)).toEqual([30000, 0]);
  });
  it("상금이 안 오면(옛 뽑기ON) null — 처음 정한 상금을 쓴다", () => {
    const onResult = listen();
    send(msg);
    expect(onResult.mock.calls[0][0]).toMatchObject({ mismatch: false, prize: null });
  });
  it.each([["음수", -1], ["소수", 1.5], ["글자", "30000"], ["null", null], ["100억 초과", 10000000001], ["NaN", NaN]])("%s 상금 → 그 판은 지급하지 않는다", (_, prize) => {
    const onResult = listen();
    const src = send({ ...msg, prize });
    const r = onResult.mock.calls[0][0];
    expect(r).toMatchObject({ mismatch: true, badPrize: true });
    expect(r.winners.every((w) => !w.userId)).toBe(true);
    expect(src.postMessage).toHaveBeenCalledWith({ type: "iwpick:ack", rid: "r1", refused: true }, ORIGIN);
  });
  it("링크에 처음 상금·세율·단위를 싣는다", () => {
    const open = vi.spyOn(window, "open").mockReturnValue({});
    const { url } = openPickOnForPrize(entries, { prize: 50000, taxRate: 33, unit: "알찬" });
    open.mockRestore();
    const b64 = url.split("#d=")[1].replace(/-/g, "+").replace(/_/g, "/");
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
    expect(d).toMatchObject({ p: 50000, x: 33, u: "알찬" });
  });
  it("세금은 버림 · 상금이 있으면 최소 1", () => {
    expect(prizeSplit(50000, 33)).toEqual({ tax: 16500, net: 33500 });
    expect(prizeSplit(10, 100).net).toBe(1);
    expect(prizeSplit(0, 33)).toEqual({ tax: 0, net: 0 });
  });
  it("«5만»은 5원이 아니라 50,000 · 모르는 글자는 되묻는다", () => {
    const ok = { "50,000": 50000, "5만": 50000, "5만원": 50000, "1억 2000만": 120000000, "50000알찬": 50000, "3만 5000": 35000, 0: 0, "100억": 1e10 };
    for (const [t, n] of Object.entries(ok)) expect(parsePrize(t, "알찬")).toBe(n);
    for (const t of ["", "1.5", "1e9", "-3", "오만", "5천", "101억", "만", "5개", "원"]) expect(parsePrize(t, "알찬")).toBeNull();
  });
  it("화면은 판마다 온 상금으로 지급하고, 0 이면 주지 않는다", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/coupon/CouponGoalPage.js", "utf8");
    expect(src).toMatch(/const roundPrize = sent \?\? prize;/);
    expect(src).toMatch(/if \(roundPrize === 0\)[\s\S]{0,260}return;/);
    expect(src).toMatch(/payOne\(w, round, roundPrize\)/);
    expect(src).toMatch(/payOne = async \(w, round, prize\) => \{\s*const \{ tax, net \} = prizeSplit\(prize, taxRate\)/);
  });
});

describe("쿠폰 목표 화면 — 당첨자 전원에게 지급", () => {
  it("화면이 winners 를 하나씩 돌며 학생마다 다른 멱등키로 지급한다", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/coupon/CouponGoalPage.js", "utf8");
    expect(src).toMatch(/onResult:\s*async/);
    expect(src).toMatch(/for \(const w of winners\)/);
    expect(src).toMatch(/pickon_\$\{userId\}_\$\{round \|\| r\.rid\}_\$\{w\.userId\}/);
  });
});
