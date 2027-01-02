// 학습 게시판 글 카드·게시판 목록에서 쓰는 순수 함수들(화면과 따로 시험한다).
import { currentNickname, UNKNOWN_FRIEND } from "../../utils/displayName";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 글 카드 첫 줄의 지난 시간 — «방금», «5분 전», «3시간 전», «3일 전», «2달 전», «1년 전». */
export const timeAgo = (isoOrMs, now = Date.now()) => {
  if (isoOrMs === null || isoOrMs === undefined || isoOrMs === "") return "";
  const t = typeof isoOrMs === "number" ? isoOrMs : new Date(isoOrMs).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, now - t);
  if (diff < MINUTE) return "방금";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}시간 전`;
  const days = Math.floor(diff / DAY);
  if (days < 30) return `${days}일 전`;
  if (days < 365) return `${Math.floor(days / 30)}달 전`;
  return `${Math.floor(days / 365)}년 전`;
};

// 새 글의 가장 짧은 길이. 옛 글은 그대로 보인다(목록은 길이를 따지지 않는다).
export const POST_MIN_TITLE = 2;
export const POST_MIN_CONTENT = 10;
export const SHORT_POST_MESSAGE = "조금만 더 써 주세요(10자부터)";

const glyphs = (s) => Array.from(String(s || "").trim()).length;
export const isPostTooShort = (title, content) =>
  glyphs(title) < POST_MIN_TITLE || glyphs(content) < POST_MIN_CONTENT;

const isTeacherMember = (m) => m?.isAdmin === true || m?.isSuperAdmin === true || m?.isTeacher === true || m?.role === "admin";

/**
 * 글·댓글 쓴 사람을 **지금 별명**으로. 글에 굳은 author 글자는 쓰지 않는다(옛 글엔 실명이 있을 수 있다).
 *  - 글쓴이 id 가 없는 옛 문서 → «친구»
 *  - 선생님 → «선생님»(지금처럼)
 *  - 못 찾으면 «친구»
 */
export const writerName = (authorId, members, { viewerId = null, viewerIsTeacher = false } = {}) => {
  if (!authorId) return UNKNOWN_FRIEND;
  if (viewerIsTeacher && authorId === viewerId) return "선생님";
  const list = Array.isArray(members) ? members : [];
  const m = list.find((x) => x && (x.id === authorId || x.uid === authorId));
  if (isTeacherMember(m)) return "선생님";
  return currentNickname(authorId, list);
};

/**
 * 익명 게시판: 학생에게는 «익명», 선생님에게는 «익명 (지금 별명)» 에 쓸 괄호 안 글.
 * 반환 { shown, reveal } — reveal 은 선생님에게만 붙는 괄호 안 글(없으면 null).
 */
export const boardWriterLabel = (authorId, members, { anonymous, viewerId, viewerIsTeacher }) => {
  const name = writerName(authorId, members, { viewerId, viewerIsTeacher });
  if (!anonymous) return { shown: name, reveal: null };
  return { shown: "익명", reveal: viewerIsTeacher ? name : null };
};

/** 본문 미리보기 — 줄바꿈·연속 공백을 한 칸으로(두 줄 자르기는 CSS 가 한다). */
export const previewText = (content, max = 160) => {
  const flat = String(content || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

// ── 조용한 게시판(마지막 글 60일 넘음) ───────────────────────────────
//  게시판 문서에는 마지막 글 시각이 없고, 학생은 게시판 문서를 쓸 수 없다(rules: 교사만 update).
//  그래서 마지막 글 시각을 이 기기에 기억해 두고, 최근 글이 있는 줄 모르는 게시판만 한 건씩 읽는다(boardsToAsk).
export const QUIET_DAYS = 60;
export const QUIET_LABEL = "요즘 조용해요";

const lastPostKey = (classCode) => `alchan_lb_lastpost_${classCode}`;

export const readLastPostMap = (classCode) => {
  if (!classCode) return {};
  try {
    const raw = localStorage.getItem(lastPostKey(classCode));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

/** 게시판 하나의 마지막 글 시각(ms, 글이 없으면 0)을 기억한다. 바뀐 게 없으면 같은 객체를 돌려준다. */
export const rememberLastPost = (classCode, map, boardId, lastMs) => {
  if (!classCode || !boardId) return map;
  const value = Number.isFinite(lastMs) && lastMs > 0 ? lastMs : 0;
  if (map && Object.prototype.hasOwnProperty.call(map, boardId) && map[boardId] === value) return map;
  const next = { ...(map || {}), [boardId]: value };
  try {
    localStorage.setItem(lastPostKey(classCode), JSON.stringify(next));
  } catch {
    /* 용량 초과 등 — 화면 표시만 못 할 뿐 */
  }
  return next;
};

/** 글 목록(이미 읽은 것)의 가장 늦은 글 시각(ms). 글이 없으면 0. */
export const latestPostMs = (posts) =>
  (Array.isArray(posts) ? posts : []).reduce((max, p) => {
    const t = new Date(p?.timestamp || 0).getTime();
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);

const createdMs = (board) => {
  const c = board?.createdAt;
  if (!c) return 0;
  if (typeof c.toMillis === "function") return c.toMillis();
  if (typeof c.seconds === "number") return c.seconds * 1000;
  const t = new Date(c).getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * 마지막 글이 60일 넘었는가. 모르면(아직 못 읽음) false — 저절로 숨기지도, 잘못 흐리게 하지도 않는다.
 * 글이 하나도 없는 게시판은 만든 지 60일이 넘었을 때만(만든 시각이 없는 옛 게시판은 오래된 것으로 본다).
 */
export const isQuietBoard = (board, lastPostMap, now = Date.now()) => {
  if (!board || !lastPostMap || !Object.prototype.hasOwnProperty.call(lastPostMap, board.id)) return false;
  const limitMs = QUIET_DAYS * DAY;
  const last = Number(lastPostMap[board.id]) || 0;
  if (last > 0) return now - last > limitMs;
  const made = createdMs(board);
  return made === 0 || now - made > limitMs;
};

/** 마지막 글을 물어봐야 하는 게시판 — 숨긴 것과, 60일 안의 글을 이미 아는 것은 뺀다. */
export const boardsToAsk = (boards, lastPostMap, now = Date.now()) =>
  (Array.isArray(boards) ? boards : [])
    .filter((b) => !b.isHidden && now - (Number(lastPostMap?.[b.id]) || 0) > QUIET_DAYS * DAY)
    .map((b) => b.id);

export const quietBoardsNotice = (count) => `60일 동안 글이 없는 게시판 ${count}개 · 숨기기 정하기`;

export const NEW_BOARD_GUIDE =
  "이곳의 글은 반 친구들도 읽을 수 있어요. 선생님만 봐야 하는 이야기는 담벼락의 «선생님과 나만»을 쓰게 해 주세요.";
