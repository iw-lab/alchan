// ⛏️ 우리 반 깜지 장부(헤더 수량·사이드바 메뉴용). 계속 듣지 않고, 들어올 때 한 번 읽는다.
//   켠 학급에서만 화면을 옮길 때 다시 읽는다(1분에 한 번까지 · 문서 1개) — 선생님이 등록해 준 깜지가 헤더에 보이게.
import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { fetchKkamji, sharedKkamji, subscribeKkamji } from "../utils/kkamji";

const FRESH_MS = 60 * 1000;
let asked = { classCode: null, at: 0 }; // 헤더와 사이드바가 동시에 불러도 한 번만 읽는다

export default function useKkamji(classCode) {
  const { pathname } = useLocation();
  const shared = useSyncExternalStore(subscribeKkamji, sharedKkamji);
  const state = shared.classCode === classCode ? shared.state : null;
  useEffect(() => {
    if (!classCode) return;
    const now = Date.now();
    const s = sharedKkamji();
    if (asked.classCode === classCode) {
      if (now - Math.max(asked.at, s.at) < FRESH_MS) return;
      if (s.classCode === classCode && !s.state?.enabled) return; // 안 쓰는 학급은 처음 한 번만
    }
    asked = { classCode, at: now };
    fetchKkamji(classCode).catch(() => { /* 표시용 — 못 읽으면 숨기고, 1분 뒤 화면을 옮길 때 다시 읽는다 */ });
  }, [classCode, pathname]);
  return state;
}
