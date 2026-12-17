// ⛏️ 깜지코인 — 화면 쪽 읽기·표시. 실제 장부·돈 계산은 서버(functions/kkamjiService.js)가 한다.
import { functions, httpsCallable } from "../firebase";

export { fetchKkamji } from "../firebase/db/kkamji";

export const GOV = "government"; // 정부 지갑 열쇠(functions/kkamjiMath.js GOV 와 같다)
export const KKAMJI_CHANGED = "kkamji:changed"; // 선생님이 켜고 끔 → 사이드바 메뉴 갱신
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
