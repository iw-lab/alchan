// 들어온 뒤 저절로 뜨는 창의 대기줄 — 한 번에 하나, 한 번 접속에 최대 둘(2027-01).
//   예전엔 별명·환영·경제 이벤트·주간 세금·월세·출석 창이 저마다 떠서 서로 겹쳤다.
//   차례: 별명 → 세금·월세(돈이 나간 일) → 출석 보상 → 앱 설치. 둘을 넘으면 알림 줄로 간다.
//   창을 «언제 띄우나»만 정한다. 지급·확인 처리(서버 호출)는 각 창이 그대로 한다.
import { useCallback, useEffect, useMemo, useState } from "react";

export const POPUP_ORDER = ["nickname", "tax", "rent", "daily", "install"];
export const MAX_AUTO_POPUPS = 2;
const SETTLE_MS = 500; // 들어오자마자 번쩍 뜨지 않게

/**
 * 지금 띄울 창 하나를 고른다(순수 함수).
 * @param {{wanted: Record<string, any>, current?: string|null, seen?: string[]}} state
 *   wanted = 띄울 까닭이 있는 창 · current = 이미 떠 있는 창 · seen = 이번 접속에 저절로 떴던 창
 * @returns {string|null}
 */
export function pickPopup({ wanted, current = null, seen = [] }) {
  if (current && wanted[current]) return current; // 떠 있는 창을 밀어내지 않는다
  if (wanted.nickname) return "nickname"; // 별명은 정해야 쓸 수 있다 — 개수 제한을 받지 않는다
  if (seen.length >= MAX_AUTO_POPUPS) return null;
  return POPUP_ORDER.find((id) => wanted[id] && !seen.includes(id)) || null;
}

/** 저절로 뜨지 않고 알림 줄에서 기다리는 창들 */
export function waitingPopups({ wanted, current = null, seen = [] }) {
  if (current) return [];
  const auto = pickPopup({ wanted, current, seen });
  if (auto) return [];
  return POPUP_ORDER.filter((id) => id !== "nickname" && wanted[id]);
}

const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const storeKey = (uid) => `alchan_popup_seen:${uid}`;
function readSeen(uid) {
  try {
    const v = JSON.parse(sessionStorage.getItem(storeKey(uid)) || "null");
    return v?.day === kstDay() && Array.isArray(v.ids) ? v.ids : [];
  } catch { return []; }
}
function writeSeen(uid, ids) {
  try { sessionStorage.setItem(storeKey(uid), JSON.stringify({ day: kstDay(), ids })); } catch { /* 저장이 막혀도 이번 화면에서는 지켜진다 */ }
}

/**
 * @param {string|undefined} uid
 * @param {Record<string, any>} wanted 창 id → 띄울 까닭. 값이 문자열·숫자면 «그 알림 한 건»의 이름표로 쓴다(닫은 뒤 새 알림이 오면 다시 뜰 수 있게).
 */
export function usePopupQueue(uid, wanted) {
  const [state, setState] = useState({ uid: null, seen: [], current: null, done: {} });
  const key = JSON.stringify(wanted);

  useEffect(() => {
    if (!uid) return undefined;
    const t = setTimeout(() => setState({ uid, seen: readSeen(uid), current: null, done: {} }), SETTLE_MS);
    return () => clearTimeout(t);
  }, [uid]);

  const ready = !!uid && state.uid === uid;
  const live = useMemo(() => {
    const out = {};
    for (const [id, why] of Object.entries(JSON.parse(key))) if (why && state.done[id] !== why) out[id] = why;
    return out;
  }, [key, state.done]);

  const { seen, current } = state;
  const next = ready ? pickPopup({ wanted: live, current, seen }) : null;
  useEffect(() => {
    if (!ready || next === current) return;
    const ids = next && !seen.includes(next) ? [...seen, next] : seen;
    if (ids !== seen) writeSeen(uid, ids);
    setState((s) => ({ ...s, current: next, seen: ids }));
  }, [ready, next, current, seen, uid]);

  /** 창을 닫는다. finished = 볼일이 끝남(알림 줄에도 안 남긴다) */
  const close = useCallback((id, finished = true) => {
    const why = JSON.parse(key)[id];
    setState((s) => ({ ...s, current: s.current === id ? null : s.current, done: finished ? { ...s.done, [id]: why } : s.done }));
  }, [key]);
  /** 알림 줄에서 눌러 연다 — 저절로 뜬 것이 아니므로 개수에 안 센다 */
  const open = useCallback((id) => setState((s) => ({ ...s, current: id })), []);

  return {
    active: ready && current && live[current] ? current : null,
    waiting: ready ? waitingPopups({ wanted: live, current, seen }) : [],
    open,
    close,
  };
}
