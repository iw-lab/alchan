// ⛏️ 우리 반이 깜지코인을 켰는가 — 메뉴 표시용. 사이드바가 설 때 장부 문서 1개만 읽는다(계속 듣지 않는다).
import { useEffect, useState } from "react";
import { fetchKkamji, KKAMJI_CHANGED } from "../utils/kkamji";

export default function useKkamjiEnabled(classCode) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const s = await fetchKkamji(classCode);
        if (!cancelled) setOn(!!s?.enabled);
      } catch { /* 표시용 — 못 읽으면 숨긴 채 둔다 */ }
    };
    setOn(false);
    load();
    // 선생님이 켜고 끄면 그 자리에서 메뉴가 바뀐다(다른 기기는 다음에 열 때)
    window.addEventListener(KKAMJI_CHANGED, load);
    return () => { cancelled = true; window.removeEventListener(KKAMJI_CHANGED, load); };
  }, [classCode]);
  return on;
}
