// 저절로 뜨는 창 대기줄 — 겹치지 않고, 차례대로, 한 번 접속에 둘까지
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { pickPopup, waitingPopups, usePopupQueue } from "../../hooks/usePopupQueue";

describe("pickPopup", () => {
  const all = { nickname: true, tax: "w1", rent: 5, daily: true, install: true };
  it("차례 = 별명 → 세금 → 월세 → 출석 → 설치", () => {
    expect(pickPopup({ wanted: all })).toBe("nickname");
    expect(pickPopup({ wanted: { ...all, nickname: false } })).toBe("tax");
    expect(pickPopup({ wanted: { rent: 5, daily: true } })).toBe("rent");
    expect(pickPopup({ wanted: { daily: true, install: true } })).toBe("daily");
  });
  it("떠 있는 창은 더 급한 창이 와도 밀어내지 않는다(겹치지도 않는다)", () => {
    expect(pickPopup({ wanted: all, current: "daily" })).toBe("daily");
  });
  it("둘을 띄웠으면 나머지는 알림 줄로 간다", () => {
    const st = { wanted: { rent: 5, daily: true }, seen: ["nickname", "tax"] };
    expect(pickPopup(st)).toBeNull();
    expect(waitingPopups(st)).toEqual(["rent", "daily"]);
  });
  it("별명은 정할 때까지 개수와 상관없이 뜬다", () => {
    expect(pickPopup({ wanted: { nickname: true }, seen: ["tax", "rent"] })).toBe("nickname");
  });
  it("창이 떠 있거나 곧 뜰 창이 있으면 알림 줄에 미리 적지 않는다", () => {
    expect(waitingPopups({ wanted: all, current: "tax" })).toEqual([]);
    expect(waitingPopups({ wanted: { daily: true } })).toEqual([]);
  });
});

describe("usePopupQueue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const m = new Map();
    vi.stubGlobal("sessionStorage", { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const start = (wanted, uid = "u1") => {
    const r = renderHook((p) => usePopupQueue(p.uid, p.wanted), { initialProps: { uid, wanted } });
    act(() => { vi.advanceTimersByTime(600); });
    return r;
  };

  it("하나씩 뜨고, 둘 뒤에는 알림 줄에서 눌러야 열린다", () => {
    const { result } = start({ tax: "w1", rent: 5, daily: true });
    expect(result.current.active).toBe("tax");
    act(() => result.current.close("tax"));
    expect(result.current.active).toBe("rent");
    act(() => result.current.close("rent"));
    expect(result.current.active).toBeNull();
    expect(result.current.waiting).toEqual(["daily"]);
    act(() => result.current.open("daily"));
    expect(result.current.active).toBe("daily");
  });
  it("안 받고 닫은 출석 창은 다시 안 뜨고 알림 줄에 남는다", () => {
    const { result } = start({ daily: true });
    act(() => result.current.close("daily", false));
    expect(result.current.active).toBeNull();
    expect(result.current.waiting).toEqual(["daily"]);
  });
  it("새로 고쳐도 같은 접속에서 본 창은 저절로 다시 안 뜬다", () => {
    const a = start({ daily: true });
    a.unmount();
    const b = start({ daily: true });
    expect(b.result.current.active).toBeNull();
    expect(b.result.current.waiting).toEqual(["daily"]);
  });
  it("다른 학생이 로그인하면 새로 센다", () => {
    const { result, rerender } = start({ daily: true });
    act(() => result.current.close("daily"));
    rerender({ uid: "u2", wanted: { daily: true } });
    act(() => { vi.advanceTimersByTime(600); });
    expect(result.current.active).toBe("daily");
  });
});
