// «마지막 움직임» 조회 — 음악 신청방의 마지막 신청, 학습 게시판의 마지막 글(2027-01).
//   부모 문서에는 마지막 시각이 적히지 않아(학생은 부모 문서를 못 쓴다) 하위 컬렉션 맨 위 한 건만 읽는다.
//   읽기를 아끼려고 부르는 쪽이 «알아야만 하는 것»(오래된 방·최근 글을 모르는 게시판)만 묻는다.
import { db } from "../firebaseConfig";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";

const newestMs = async (path, field) => {
  const snap = await getDocs(query(collection(db, ...path), orderBy(field, "desc"), limit(1)));
  const t = snap.docs[0]?.data()?.[field];
  if (!t) return 0;
  const ms = typeof t.toDate === "function" ? t.toDate().getTime() : new Date(t).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

// 하나가 실패해도 나머지는 쓴다. 실패한 것은 결과에서 빠진다(모름).
const collect = async (ids, read) => {
  const rows = await Promise.allSettled(ids.map(read));
  return Object.fromEntries(rows.flatMap((r, i) => (r.status === "fulfilled" ? [[ids[i], r.value]] : [])));
};

/** @returns {Promise<Record<string, number>>} 방 id → 마지막 신청 시각(ms). 목록에 신청이 없으면 0. */
export const fetchLastSongRequests = (roomIds) =>
  collect(roomIds, (id) => newestMs(["musicRooms", id, "playlist"], "requestedAt"));

/** @returns {Promise<Record<string, number>>} 게시판 id → 마지막 글 시각(ms). 글이 없으면 0. */
export const fetchLastBoardPosts = (classCode, boardIds) =>
  collect(boardIds, (id) => newestMs(["classes", classCode, "learningBoards", id, "posts"], "timestamp"));
