import { describe, it, expect, beforeEach } from "vitest";
import {
  timeAgo,
  isPostTooShort,
  writerName,
  boardWriterLabel,
  isQuietBoard,
  boardsToAsk,
  rememberLastPost,
  readLastPostMap,
  latestPostMs,
  previewText,
} from "../../pages/learning/boardCard";

const NOW = Date.UTC(2027, 0, 2, 0, 0, 0);
const DAY = 86400000;
const MEMBERS = [
  { id: "s1", name: "3번 빠른 사자" },
  { id: "t1", name: "담임", isAdmin: true },
];

describe("timeAgo — 지난 시간", () => {
  it("방금·분·시간·일·달·년", () => {
    expect(timeAgo(NOW - 20 * 1000, NOW)).toBe("방금");
    expect(timeAgo(NOW - 5 * 60000, NOW)).toBe("5분 전");
    expect(timeAgo(NOW - 3 * 3600000, NOW)).toBe("3시간 전");
    expect(timeAgo(new Date(NOW - 3 * DAY).toISOString(), NOW)).toBe("3일 전");
    expect(timeAgo(NOW - 65 * DAY, NOW)).toBe("2달 전");
    expect(timeAgo(NOW - 400 * DAY, NOW)).toBe("1년 전");
    expect(timeAgo("", NOW)).toBe("");
    expect(timeAgo("엉터리", NOW)).toBe("");
  });
});

describe("isPostTooShort — 제목 2자·내용 10자부터", () => {
  it("경계", () => {
    expect(isPostTooShort("책", "열 글자 이상 되는 내용")).toBe(true);
    expect(isPostTooShort("책책", "123456789")).toBe(true);
    expect(isPostTooShort("책책", "1234567890")).toBe(false);
    expect(isPostTooShort("  책책  ", "   1234567890   ")).toBe(false);
    expect(isPostTooShort("😀😀", "😀😀😀😀😀😀😀😀😀😀")).toBe(false); // 이모지 한 개 = 한 자
  });
});

describe("writerName — 지금 별명", () => {
  it("학생 = 지금 이름 · 선생님 = «선생님» · id 없음/못 찾음 = «친구»", () => {
    expect(writerName("s1", MEMBERS)).toBe("3번 빠른 사자");
    expect(writerName("t1", MEMBERS)).toBe("선생님");
    expect(writerName(undefined, MEMBERS)).toBe("친구");
    expect(writerName("gone", MEMBERS)).toBe("친구");
    expect(writerName("me", [], { viewerId: "me", viewerIsTeacher: true })).toBe("선생님");
  });
  it("익명 게시판: 학생 «익명», 선생님은 괄호 안 지금 별명", () => {
    expect(boardWriterLabel("s1", MEMBERS, { anonymous: true, viewerIsTeacher: false })).toEqual({ shown: "익명", reveal: null });
    expect(boardWriterLabel("s1", MEMBERS, { anonymous: true, viewerIsTeacher: true })).toEqual({ shown: "익명", reveal: "3번 빠른 사자" });
    expect(boardWriterLabel(undefined, MEMBERS, { anonymous: true, viewerIsTeacher: true }).reveal).toBe("친구");
  });
});

describe("조용한 게시판", () => {
  it("최근 글을 이미 아는 게시판과 숨긴 게시판은 묻지 않는다", () => {
    const boards = [{ id: "a" }, { id: "b" }, { id: "c", isHidden: true }, { id: "d" }];
    expect(boardsToAsk(boards, { b: NOW - DAY, d: NOW - 61 * DAY }, NOW)).toEqual(["a", "d"]);
    expect(boardsToAsk(null, {}, NOW)).toEqual([]);
  });
  beforeEach(() => localStorage.clear?.());
  const board = { id: "b", createdAt: { seconds: (NOW - 200 * DAY) / 1000 } };
  it("모르면 false · 마지막 글 60일 넘으면 true · 글 없으면 만든 지 60일로", () => {
    expect(isQuietBoard(board, {}, NOW)).toBe(false);
    expect(isQuietBoard(board, { b: NOW - 61 * DAY }, NOW)).toBe(true);
    expect(isQuietBoard(board, { b: NOW - 59 * DAY }, NOW)).toBe(false);
    expect(isQuietBoard(board, { b: 0 }, NOW)).toBe(true);
    expect(isQuietBoard({ id: "b", createdAt: { seconds: (NOW - DAY) / 1000 } }, { b: 0 }, NOW)).toBe(false);
  });
  it("같은 값이면 같은 객체(다시 그리지 않음)", () => {
    const m1 = rememberLastPost("C", {}, "b", 5);
    expect(rememberLastPost("C", m1, "b", 5)).toBe(m1);
    expect(rememberLastPost("C", m1, "b", 6)).not.toBe(m1);
    expect(readLastPostMap(null)).toEqual({});
  });
  it("latestPostMs · previewText", () => {
    expect(latestPostMs([{ timestamp: new Date(3).toISOString() }, { timestamp: new Date(9).toISOString() }])).toBe(9);
    expect(latestPostMs([])).toBe(0);
    expect(previewText("가\n\n나   다")).toBe("가 나 다");
  });
});
