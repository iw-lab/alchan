// 음악 신청방을 «지금 방»과 «지난 방»으로 가른다(1-12). 지우지 않고 접어 둘 뿐이다.
//
// 🔎 «새 신청이 있었나»는 방 문서만으로 알 수 없다 — 신청곡은 하위 컬렉션(playlist)에만 쌓인다.
//   그래서 만든 지 14일 넘은 방만 마지막 신청 한 건을 읽어 lastRequestAt 으로 붙인다(withLastRequests).
//   ⚠️ 다 튼 노래는 playlist 에서 지워진다 → «기다리는 신청이 하나도 없는 옛 방»은 지난 방에 들어간다.
export const STALE_ROOM_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

export const toMillis = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  if (v instanceof Date) return v.getTime();
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

/** 방의 마지막 움직임 — 마지막 신청 시각이 있으면 그것, 없으면 만든 시각. 모르면 0. */
export const roomActivityMs = (room) => Math.max(toMillis(room?.lastRequestAt), toMillis(room?.createdAt));

/** 만든 지 14일이 넘고 새 신청이 없는 방. 시각을 모르는 방은 지금 방으로 둔다(잘못 접지 않게). */
export const isStaleRoom = (room, now = Date.now()) => {
  const last = roomActivityMs(room);
  return last > 0 && now - last > STALE_ROOM_DAYS * DAY;
};

export const splitRooms = (rooms, now = Date.now()) => {
  const current = [];
  const past = [];
  for (const r of Array.isArray(rooms) ? rooms : []) (isStaleRoom(r, now) ? past : current).push(r);
  return { current, past };
};

/** 만든 지 오래된 방에만 마지막 신청 시각을 붙인다. 못 읽은 방은 지금 방으로 둔다(잘못 접지 않게). */
export const withLastRequests = async (rooms, fetchLast, now = Date.now()) => {
  const old = rooms.filter((r) => isStaleRoom(r, now)).map((r) => r.id);
  if (old.length === 0) return rooms;
  const last = await fetchLast(old);
  return rooms.map((r) => (old.includes(r.id) ? { ...r, lastRequestAt: r.id in last ? last[r.id] : now } : r));
};
