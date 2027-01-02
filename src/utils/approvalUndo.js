// src/utils/approvalUndo.js — 할일 승인 «되돌리기» 줄의 글과 보관(순수 함수 + sessionStorage).
//
// 서버 undoTaskApproval 이 진짜 판정(선생님만·10분·잔액)을 한다. 여기는 **보여 주기**만 한다.
// 승인한 기록은 sessionStorage 에 둔다 — 새로 고쳐도 10분 안이면 줄이 남고, Firestore 읽기는 0건이다
// (승인 목록을 다시 읽어 «내가 막 승인한 것»을 찾으면 그만큼 읽기가 는다). 탭을 닫으면 사라지는 게 맞다:
// 10분짜리 실수 되돌리기라, 다른 기기에서까지 이어 보일 까닭이 없다.
import { formatKoreanNumber, getCurrencyUnit } from "./numberFormatter";

/** 서버(functions/taskApprovalUndoService.js UNDO_WINDOW_MS)와 같은 10분. */
export const UNDO_WINDOW_MS = 10 * 60 * 1000;

const STORAGE_PREFIX = "approvalUndo:";
const MAX_GROUPS = 20;

/** 낱말 끝 글자에 받침이 있는가. 한글이 아니면 숫자 읽기로 본다(1·3·6·7·8·0 은 받침). 모르면 null. */
const hasFinalConsonant = (word) => {
  const last = String(word || "").trim().slice(-1);
  if (!last) return null;
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  if (/[0-9]/.test(last)) return "013678".includes(last);
  return null;
};

/** 을/를 — 받침을 모르면(영문 등) «을(를)». */
export const objectParticle = (word) => {
  const has = hasFinalConsonant(word);
  if (has === null) return "을(를)";
  return has ? "을" : "를";
};

/** 이/가 */
export const subjectParticle = (word) => {
  const has = hasFinalConsonant(word);
  if (has === null) return "이(가)";
  return has ? "이" : "가";
};

/** `«청소»를 승인했어요` — 되돌리기 줄의 앞 글. */
export const approvedLabel = (taskName) => {
  const name = String(taskName || "할일");
  return `«${name}»${objectParticle(name)} 승인했어요`;
};

/** `12건을 승인했어요` — 일괄 승인 줄의 앞 글. */
export const bulkApprovedLabel = (count) => `${count}건을 승인했어요`; // «건»은 받침이 있어 늘 «을»

/**
 * 되돌리기 확인 창의 글.
 *   현금: `보상 3만 알찬이 학생 통장에서 빠져요. 되돌릴까요?` (전체 금액 — 확인 창은 줄이지 않는다)
 *   쿠폰: `보상 쿠폰 5개가 학생에게서 빠져요. 되돌릴까요?`
 */
export const undoConfirmMessage = ({ cardType, rewardAmount }, unit = getCurrencyUnit()) => {
  const amount = Number(rewardAmount) || 0;
  if (cardType === "coupon") {
    return `보상 쿠폰 ${amount}개가 학생에게서 빠져요. 되돌릴까요?`;
  }
  const money = `${formatKoreanNumber(amount)} ${unit}`;
  return `보상 ${money}${subjectParticle(unit)} 학생 통장에서 빠져요. 되돌릴까요?`;
};

/** 승인 문서 → 보관할 최소 모양(이름·보상만 — 학생 이름은 저장하지 않는다). */
export const toUndoItem = (approval) => ({
  id: String(approval.id),
  taskName: String(approval.taskName || ""),
  cardType: approval.cardType === "coupon" ? "coupon" : "cash",
  rewardAmount: Number(approval.rewardAmount) || 0,
});

/** 10분이 지난 묶음과 빈 묶음을 뺀다. */
export const pruneUndoGroups = (groups, now = Date.now()) =>
  (Array.isArray(groups) ? groups : []).filter(
    (g) =>
      g &&
      typeof g.at === "number" &&
      now - g.at < UNDO_WINDOW_MS &&
      now - g.at >= -UNDO_WINDOW_MS &&
      Array.isArray(g.items) &&
      g.items.length > 0,
  );

/** 새 묶음을 앞에 붙인다(같은 승인 id 는 옛 묶음에서 뺀다). */
export const addUndoGroup = (groups, items, now = Date.now()) => {
  const fresh = (items || []).filter((it) => it && it.id);
  if (fresh.length === 0) return pruneUndoGroups(groups, now);
  const ids = new Set(fresh.map((it) => it.id));
  const rest = pruneUndoGroups(groups, now)
    .map((g) => ({ ...g, items: g.items.filter((it) => !ids.has(it.id)) }))
    .filter((g) => g.items.length > 0);
  return [{ key: `${now}-${fresh[0].id}`, at: now, items: fresh }, ...rest].slice(0, MAX_GROUPS);
};

/** 되돌렸거나(또는 서버가 «더는 안 된다»고 한) 승인 하나를 뺀다. */
export const removeUndoItem = (groups, approvalId) =>
  (groups || [])
    .map((g) => ({ ...g, items: g.items.filter((it) => it.id !== approvalId) }))
    .filter((g) => g.items.length > 0);

const storageKey = (uid) => `${STORAGE_PREFIX}${uid}`;

export const loadUndoGroups = (uid, now = Date.now()) => {
  if (!uid || typeof sessionStorage === "undefined") return [];
  try {
    return pruneUndoGroups(JSON.parse(sessionStorage.getItem(storageKey(uid)) || "[]"), now);
  } catch {
    return [];
  }
};

export const saveUndoGroups = (uid, groups) => {
  if (!uid || typeof sessionStorage === "undefined") return;
  try {
    if (!groups || groups.length === 0) sessionStorage.removeItem(storageKey(uid));
    else sessionStorage.setItem(storageKey(uid), JSON.stringify(groups));
  } catch {
    // 저장이 막힌 브라우저(사생활 모드 등)에서는 새로 고치면 줄이 사라질 뿐이다 — 되돌리기 자체는 된다.
  }
};
