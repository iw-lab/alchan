// ⛏️ 깜지코인 — 화면 쪽 읽기·표시. 실제 장부·돈 계산은 서버(functions/kkamjiService.js)가 한다.
import { functions, httpsCallable } from "../firebase";
import { fetchKkamji as readKkamji } from "../firebase/db/kkamji";

// 마지막으로 읽은 장부 하나를 헤더·사이드바가 같이 본다 — 깜지 화면이 다시 읽으면 그 값이 헤더에도 뜬다(읽기를 더하지 않는다).
let shared = { classCode: null, state: null, at: 0 };
let started = 0;
const listeners = new Set();
export const subscribeKkamji = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const sharedKkamji = () => shared;

export async function fetchKkamji(classCode) {
  const turn = ++started;
  const state = await readKkamji(classCode);
  if (turn === started) { // 늦게 온 옛 응답이 새 값을 덮지 않게
    shared = { classCode, state, at: Date.now() };
    listeners.forEach((fn) => fn());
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
