// 음악 신청방을 «지금 방»과 «지난 방»으로 가른다(1-12). 지우지 않고 접어 둘 뿐이다.
//
// 🔎 «새 신청이 있었나»는 방 문서만으로 알 수 없다 — 신청곡은 하위 컬렉션(playlist)에만 쌓이고, 방 문서에는
//   신청 시각이 적히지 않는다(StudentRequest·requestMusicPayment 모두 playlist 에만 쓴다). 방마다 재생목록을
//   읽으면 방 수만큼 읽기가 늘어나므로, 이미 읽은 방 문서의 **만든 시각**만으로 가른다.
//   방 문서에 마지막 신청 시각(lastRequestAt)이 생기면 그것을 먼저 본다.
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
