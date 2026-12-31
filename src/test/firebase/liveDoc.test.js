// 📡 실시간 듣기 — 2026-12-31 선생님 «깜지 등록하면 다른 곳에서도 볼 수 있게».
//    전에는 화면을 옮길 때만(그것도 1분에 한 번) 읽어서, 다른 기기에서 등록한 깜지가 안 보였다.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const lines = [];
const getDoc = vi.fn();
vi.mock("firebase/firestore", () => ({
  doc: (_db, col, id) => `${col}/${id}`,
  getDoc: (...a) => getDoc(...a),
  onSnapshot: (path, opts, next, error) => {
    const l = { path, opts, next, error, open: true };
    lines.push(l);
    return () => { l.open = false; };
  },
}));
vi.mock("../../firebase/firebaseConfig", () => ({ db: {} }));
vi.mock("../../firebase", () => ({ functions: {}, httpsCallable: () => async () => ({ data: {} }) }));
const { watchDoc } = await import("../../firebase/db/liveDoc");
const K = await import("../../utils/kkamji");

const snap = (data, fromCache = false) => ({ exists: () => !!data, data: () => data, metadata: { fromCache } });
const open = () => lines.filter((l) => l.open);
let vis = "visible";
const show = (v) => { vis = v; document.dispatchEvent(new Event("visibilitychange")); };

beforeEach(() => {
  lines.length = 0;
  vis = "visible";
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => vis);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("watchDoc", () => {
  it("바뀔 때마다 알려 주고, 끊으면 더 안 듣는다", () => {
    const got = vi.fn();
    const stop = watchDoc("kkamji", "A1", got);
    expect(lines[0].path).toBe("kkamji/A1");
    lines[0].next(snap({ a: 1 }));
    lines[0].next(snap({ a: 2 }));
    expect(got.mock.calls.map((c) => c[0])).toEqual([{ a: 1 }, { a: 2 }]);
    stop();
    show("hidden"); show("visible");
    expect(open()).toHaveLength(0);
  });
  it("가려진 지 1분이면 끊고 다시 보면 잇는다 · 잠깐 가린 것은 끊지 않는다", () => {
    const stop = watchDoc("kkamji", "A1", () => {});
    show("hidden"); vi.advanceTimersByTime(30000); show("visible"); vi.advanceTimersByTime(120000);
    expect(lines).toHaveLength(1);
    show("hidden"); vi.advanceTimersByTime(61000);
    expect(open()).toHaveLength(0);
    show("visible");
    expect(open()).toHaveLength(1);
    stop();
  });
  it("인터넷 없이 온 빈 캐시는 «문서 없음»이 아니다", () => {
    const got = vi.fn();
    const stop = watchDoc("kkamji", "A1", got);
    lines[0].next(snap(null, true));
    expect(got).not.toHaveBeenCalled();
    lines[0].next(snap(null));
    expect(got).toHaveBeenCalledWith(null);
    stop();
  });
  it("끊긴 채 열었다가 이어졌을 때의 «없음» 확인을 받는다", () => {
    const stop = watchDoc("kkamji", "A1", () => {});
    expect(lines[0].opts).toEqual({ includeMetadataChanges: true });
    stop();
  });
  it("거부되면 점점 뜸하게 끝까지 다시 잇고, 가려졌거나 그만 들으면 잇지 않는다", () => {
    const err = vi.fn();
    const stop = watchDoc("kkamji", "A1", () => {}, err);
    for (const ms of [5000, 30000, 120000, 600000, 600000]) {
      const n = lines.length;
      lines.at(-1).error(new Error("denied"));
      vi.advanceTimersByTime(ms - 1); expect(lines).toHaveLength(n);
      vi.advanceTimersByTime(1); expect(lines).toHaveLength(n + 1);
    }
    expect(err).toHaveBeenCalledTimes(5);
    lines.at(-1).error(new Error("denied"));
    show("hidden"); vi.advanceTimersByTime(700000);
    expect(lines).toHaveLength(6);
    show("visible"); expect(lines).toHaveLength(7);
    lines.at(-1).error(new Error("denied"));
    stop(); vi.advanceTimersByTime(700000);
    expect(lines).toHaveLength(7);
  });
});

describe("깜지 장부 — 여러 화면이 한 줄로 듣는다", () => {
  it("헤더·사이드바·깜지 화면이 같이 불러도 1줄, 다 떠나면 끊는다", () => {
    const offs = [K.followKkamji("C1"), K.followKkamji("C1"), K.followKkamji("C1")];
    expect(open()).toHaveLength(1);
    const seen = vi.fn();
    const unsub = K.subscribeKkamji(seen);
    lines[0].next(snap({ enabled: true, wallets: { u1: 3 } })); // 다른 기기에서 등록
    expect(seen).toHaveBeenCalledTimes(1);
    expect(K.sharedKkamji()).toMatchObject({ classCode: "C1", state: { enabled: true, wallets: { u1: 3 } } });
    offs[0](); offs[1]();
    expect(open()).toHaveLength(1);
    offs[2]();
    expect(open()).toHaveLength(0);
    unsub();
  });
  it("늦게 온 한 번 읽기가 새 값을 덮지 않는다", async () => {
    const off = K.followKkamji("C2");
    let answer;
    getDoc.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const p = K.fetchKkamji("C2");
    lines.at(-1).next(snap({ enabled: true, wallets: { u1: 5 } }));
    answer(snap({ enabled: true, wallets: { u1: 4 } }));
    await p;
    expect(K.sharedKkamji().state.wallets.u1).toBe(5);
    off();
  });
  it("실시간 줄이 끊긴 뒤 «다시 불러오기»가 되면 줄도 다시 잇는다", async () => {
    const off = K.followKkamji("C5");
    lines.at(-1).error(new Error("denied"));
    expect(K.sharedKkamji()).toMatchObject({ classCode: "C5", failed: true });
    const n = lines.length;
    getDoc.mockResolvedValueOnce(snap({ enabled: true }));
    await K.fetchKkamji("C5");
    expect(K.sharedKkamji().failed).toBe(false);
    expect(lines).toHaveLength(n + 1);
    off();
  });
  it("떠난 학급의 늦은 답은 버린다", async () => {
    const off = K.followKkamji("C6");
    lines.at(-1).next(snap({ enabled: true, wallets: { u: 1 } }));
    getDoc.mockResolvedValueOnce(snap({ enabled: true, wallets: { u: 9 } }));
    await K.fetchKkamji("OLD");
    expect(K.sharedKkamji()).toMatchObject({ classCode: "C6", state: { wallets: { u: 1 } } });
    off();
  });
  it("학급이 바뀌면 옛 학급 줄을 끊는다", () => {
    const off1 = K.followKkamji("C3");
    const off2 = K.followKkamji("C4");
    expect(open().map((l) => l.path)).toEqual(["kkamji/C4"]);
    off1();
    expect(open()).toHaveLength(1);
    off2();
    expect(open()).toHaveLength(0);
  });
});

describe("화면 배선", () => {
  it("깜지 화면 둘과 쿠폰 목표가 실시간 값을 쓴다", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f) => readFileSync(f, "utf8");
    for (const f of ["src/pages/kkamji/KkamjiPage.js", "src/pages/admin/KkamjiAdmin.js"]) expect(read(f)).toMatch(/const state = useKkamji\(classCode\)/);
    expect(read("src/pages/coupon/CouponGoalPage.js")).toMatch(/return watchDoc\(\s*"goals"/);
  });
});
