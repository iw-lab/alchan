// 글쓴이·가게 주인·판매자를 **지금 별명**으로 — 글을 쓸 때 굳은 이름(author·ownerName…)은 별명을 바꿔도 안 따라온다.
//   옛 문서는 고치지 않는다. 읽어서 보일 때만 학급 구성원 목록(AuthContext.allClassMembers)에서 찾는다.
//   🔴 못 찾으면 «친구». 굳은 글자를 대신 보이지 않는다 — 옛 글에는 실명이 들어 있을 수 있다.
export const UNKNOWN_FRIEND = "친구";

const isTeacherMember = (m) => m?.isAdmin === true || m?.isSuperAdmin === true || m?.isTeacher === true;

/**
 * @param {string} memberId 글·가게 문서의 authorId / ownerId / sellerId …
 * @param {Array} members AuthContext.allClassMembers
 * @param {string} [fallback] 못 찾았을 때(기본 «친구»)
 */
export const currentNickname = (memberId, members, fallback = UNKNOWN_FRIEND) => {
  if (!memberId || !Array.isArray(members)) return fallback;
  const m = members.find((x) => x && (x.id === memberId || x.uid === memberId));
  if (!m) return fallback;
  // name = «3번 빠른 사자»(번호+별명). 별명을 고르면 name·nickname 이 함께 바뀐다(MyProfile·NicknameSetupPopup).
  const shown = String(m.name || m.nickname || "").trim();
  if (shown) return shown;
  return isTeacherMember(m) ? "선생님" : fallback;
};
