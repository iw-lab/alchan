// ⛏️ 우리 반 깜지 장부(헤더 수량·사이드바 메뉴·깜지벌금 알림·깜지 화면이 같이 본다).
//   2026-12-31 선생님 «깜지 등록하면 다른 곳에서도 볼 수 있게» — 화면을 옮길 때 읽던 것을 실시간 듣기로 바꿨다.
//   몇 곳에서 불러도 듣는 줄은 하나다(utils/kkamji.js followKkamji).
import { useEffect, useSyncExternalStore } from "react";
import { followKkamji, sharedKkamji, subscribeKkamji } from "../utils/kkamji";

export default function useKkamji(classCode) {
  const shared = useSyncExternalStore(subscribeKkamji, sharedKkamji);
  useEffect(() => followKkamji(classCode), [classCode]);
  return shared.classCode === classCode ? shared.state : null;
}

/** 장부를 못 읽었는가(이 학급 것만 — 앞 학급의 실패가 새 학급 화면에 새지 않게). */
export function useKkamjiFailed(classCode) {
  const shared = useSyncExternalStore(subscribeKkamji, sharedKkamji);
  return shared.classCode === classCode && shared.failed;
}
