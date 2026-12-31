// 📡 문서 1개를 «보고 있는 동안만» 실시간으로 듣는다(2026-12-31 선생님 «등록하면 다른 곳에서도 볼 수 있게»).
//   읽기 = 처음 1 + 바뀔 때마다 1. 폴링이 아니라 안 바뀌면 0이다.
//   화면이 가려진 지 1분이 지나면 끊고, 다시 보면 새로 듣는다. «무조작»으로는 끊지 않는다 —
//   교실 TV 에 띄워 두고 다른 기기에서 등록하는 것이 바로 이 기능의 쓰임이다.
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebaseConfig";

const HIDDEN_GRACE_MS = 60 * 1000;
const RETRY_MS = [5000, 30000, 120000, 600000]; // 거부된 리스너는 SDK 가 되살리지 않는다 — 끝까지 다시 잇되 점점 뜸하게(마지막 = 10분마다)

/**
 * @param {string} col 컬렉션
 * @param {string} id  문서 ID
 * @param {(data: object|null) => void} onData 문서가 없으면 null
 * @param {(err: Error) => void} [onError]
 * @returns {(() => void) & { wake: () => void }} 그만 듣기 · wake() = 끊겨 있으면 지금 다시 잇기
 */
export function watchDoc(col, id, onData, onError) {
  let unsub = null;
  let hideTimer = null;
  let retryTimer = null;
  let tries = 0;
  let closed = false;

  const stop = () => {
    clearTimeout(retryTimer);
    unsub?.();
    unsub = null;
  };
  const start = () => {
    if (closed || unsub || document.visibilityState !== "visible") return;
    clearTimeout(retryTimer);
    unsub = onSnapshot(
      doc(db, col, id),
      { includeMetadataChanges: true }, // 끊긴 채 열었다가 이어지면 «정말 문서가 없다»는 확인이 이 신호로만 온다
      (snap) => {
        if (closed) return;
        // 인터넷이 끊긴 채 열면 «빈 캐시»가 먼저 온다 — 그걸 «문서 없음»으로 보여 주지 않는다
        if (!snap.exists() && snap.metadata?.fromCache) return;
        tries = 0;
        onData(snap.exists() ? snap.data() : null);
      },
      (err) => {
        unsub = null;
        if (closed) return;
        onError?.(err);
        retryTimer = setTimeout(start, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
      },
    );
  };
  const wake = () => {
    if (!unsub) tries = 0;
    start();
  };
  const onVisibility = () => {
    clearTimeout(hideTimer);
    if (document.visibilityState === "visible") {
      wake();
    } else {
      hideTimer = setTimeout(stop, HIDDEN_GRACE_MS);
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  start();
  const close = () => {
    closed = true;
    clearTimeout(hideTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    stop();
  };
  close.wake = wake;
  return close;
}
