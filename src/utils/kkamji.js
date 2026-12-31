// ⛏️ 깜지코인 — 화면 쪽 읽기·표시. 실제 장부·돈 계산은 서버(functions/kkamjiService.js)가 한다.
import { functions, httpsCallable } from "../firebase";
import { fetchKkamji as readKkamji, watchKkamji } from "../firebase/db/kkamji";

// 장부 하나를 헤더·사이드바·깜지 화면이 같이 본다. 듣는 줄도 하나뿐이다(보는 곳이 다 사라지면 끊는다).
let shared = { classCode: null, state: null, failed: false };
let started = 0;
const listeners = new Set();
let line = { classCode: null, users: 0, stop: null };
const publish = (next) => { shared = next; listeners.forEach((fn) => fn()); };
export const subscribeKkamji = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const sharedKkamji = () => shared;

/** 실시간으로 듣기 시작한다. 돌려준 함수를 부르면 그만 듣는다. */
export function followKkamji(classCode) {
  if (!classCode) return undefined;
  if (line.classCode !== classCode) {
    line.stop?.();
    const mine = { classCode, users: 0, stop: null };
    line = mine;
    mine.stop = watchKkamji(
      classCode,
      (state) => {
        if (line !== mine) return;
        started += 1; // 먼저 떠난 한 번 읽기의 늦은 답이 이 값을 덮지 않게
        publish({ classCode, state, failed: false });
      },
      () => {
        if (line === mine) publish({ classCode, state: shared.classCode === classCode ? shared.state : null, failed: true });
      },
    );
  }
  const mine = line;
  mine.users += 1;
  return () => {
    mine.users -= 1;
    if (mine.users > 0) return;
    mine.stop?.();
    if (line === mine) line = { classCode: null, users: 0, stop: null };
  };
}

/** 지금 한 번 읽는다(내가 막 처리한 결과를 확인할 때·다시 불러오기). */
export async function fetchKkamji(classCode) {
  const turn = ++started;
  const state = await readKkamji(classCode);
  // 늦게 온 옛 응답·이미 떠난 학급의 응답이 새 값을 덮지 않게
  if (turn === started && (!line.classCode || line.classCode === classCode)) {
    publish({ classCode, state, failed: false });
    line.stop?.wake?.(); // 읽기는 되는데 실시간 줄이 끊겨 있으면 다시 잇는다
  }
  return state;
}

export const GOV = "government"; // 정부 지갑 열쇠(functions/kkamjiMath.js GOV 와 같다)
export const KKAMJI_VAT_RATE = 0.1; // functions/kkamjiMath.js VAT_RATE 와 같다
const call = httpsCallable(functions, "kkamjiAction");

export const kkamjiAction = async (action, data = {}) =>
  (await call({ action, idempotencyKey: crypto.randomUUID(), ...data })).data;

export const offerTotal = (o) => (o.unitPrice + Math.round(o.unitPrice * KKAMJI_VAT_RATE)) * o.sheets;

/** 벌금을 내는 데 필요한 깜지 장수와 거스름돈(서버 finePlan 과 같은 식 — 확인 창 표시용). */
export const fineSheets = (amount, price) => {
  const sheets = Math.ceil(amount / price);
  return { sheets, change: sheets * price - amount };
};
