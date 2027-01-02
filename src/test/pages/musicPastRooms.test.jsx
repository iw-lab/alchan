// 음악 신청방 — 14일 넘고 새 신청 없는 방은 «지난 방» 접힌 묶음(1-12). 지우지 않고 누르면 들어간다.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { splitRooms, isStaleRoom, withLastRequests } from "../../pages/music/roomAge";

const NOW = new Date("2027-01-02T09:00:00+09:00").getTime();
const DAY = 86400000;
const at = (ms) => ({ seconds: Math.floor(ms / 1000) });
const ROOMS = [
  { id: "r1", name: "이번 주 점심 음악", classCode: "C1", pricePerSong: 0, createdAt: at(NOW - 2 * DAY) },
  { id: "r2", name: "지난 학기 발표회", classCode: "C1", pricePerSong: 300, createdAt: at(NOW - 40 * DAY) },
  { id: "r3", name: "방금 신청 온 옛 방", classCode: "C1", pricePerSong: 0, createdAt: at(NOW - 40 * DAY), lastRequestAt: at(NOW - DAY) },
];

describe("roomAge", () => {
  it("14일 경계 · 시각 모르면 지금 방 · 새 신청 시각이 있으면 그것으로", () => {
    expect(isStaleRoom({ createdAt: at(NOW - 15 * DAY) }, NOW)).toBe(true);
    expect(isStaleRoom({ createdAt: at(NOW - 13 * DAY) }, NOW)).toBe(false);
    expect(isStaleRoom({}, NOW)).toBe(false);
    expect(isStaleRoom({ createdAt: new Date(NOW - 20 * DAY) }, NOW)).toBe(true);
    const { current, past } = splitRooms(ROOMS, NOW);
    expect(current.map((r) => r.id)).toEqual(["r1", "r3"]);
    expect(past.map((r) => r.id)).toEqual(["r2"]);
  });
});

describe("withLastRequests — 오래된 방만 마지막 신청을 묻는다", () => {
  it("새 신청이 온 옛 방은 지금 방 · 신청 없는 옛 방만 지난 방 · 새 방은 묻지 않는다", async () => {
    const rooms = [ROOMS[0], ROOMS[1], { ...ROOMS[1], id: "r4" }];
    const ask = vi.fn(async () => ({ r2: 0, r4: NOW - DAY }));
    const { current, past } = splitRooms(await withLastRequests(rooms, ask, NOW), NOW);
    expect(ask).toHaveBeenCalledWith(["r2", "r4"]);
    expect(current.map((r) => r.id)).toEqual(["r1", "r4"]);
    expect(past.map((r) => r.id)).toEqual(["r2"]);
  });
  it("못 읽은 방은 접지 않는다 · 오래된 방이 없으면 읽기 0", async () => {
    expect(splitRooms(await withLastRequests([ROOMS[1]], async () => ({}), NOW), NOW).past).toEqual([]);
    const ask = vi.fn();
    await withLastRequests([ROOMS[0]], ask, NOW);
    expect(ask).not.toHaveBeenCalled();
  });
});

vi.mock("../../firebase/db/lastActivity", () => ({ fetchLastSongRequests: vi.fn() }));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: () => ({}), addDoc: vi.fn(), query: () => ({}), where: () => ({}), getDocs: vi.fn(), doc: () => ({}), getDoc: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock("qrcode.react", () => ({ QRCodeSVG: () => null }));
vi.mock("../../hooks/usePolling", () => ({ usePolling: (fn, opts) => ({ data: opts?.deps?.length === 2 ? ROOMS : null, refetch: () => {} }) }));
vi.mock("../../utils/logger", () => ({ logger: { error: vi.fn(), log: vi.fn() } }));
vi.mock("../../utils/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../../utils/confirmDialog", () => ({ confirmDialog: vi.fn() }));
let auth;
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../utils/numberFormatter", () => ({ getCurrencyUnit: () => "별" }));

import MusicRequest from "../../pages/music/MusicRequest";

describe("MusicRequest — 지난 방", () => {
  beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(NOW));
  afterEach(() => vi.restoreAllMocks());

  it("지난 방은 접힌 묶음 안에, 지금 방은 바로 · 지난 방도 링크는 그대로 · 값 단위는 학급 돈", () => {
    auth = { userDoc: { id: "t", classCode: "C1" }, isAdmin: () => true, loading: false };
    render(<MemoryRouter><MusicRequest user={{ uid: "t" }} /></MemoryRouter>);
    const past = screen.getByTestId("past-rooms");
    expect(past.tagName).toBe("DETAILS");
    expect(past.open).toBe(false);
    expect(within(past).getByText("지난 방 (1)")).toBeTruthy();
    const old = within(past).getByText("지난 학기 발표회").closest("a");
    expect(old.getAttribute("href")).toBe("/music-room/r2");
    expect(within(past).getByText("300별/곡")).toBeTruthy();
    expect(within(past).queryByText("이번 주 점심 음악")).toBeNull();
    expect(screen.getByText("이번 주 점심 음악").closest("details")).toBeNull();
    expect(screen.getByText("방금 신청 온 옛 방").closest("details")).toBeNull();
  });

  it("학생도 지난 방에서 신청 주소로 들어간다", () => {
    auth = { userDoc: { id: "s", classCode: "C1" }, isAdmin: () => false, loading: false };
    render(<MemoryRouter><MusicRequest user={{ uid: "s" }} /></MemoryRouter>);
    const old = within(screen.getByTestId("past-rooms")).getByText("지난 학기 발표회").closest("a");
    expect(old.getAttribute("href")).toBe("/student-request/r2");
  });
});
