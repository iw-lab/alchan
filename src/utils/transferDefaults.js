// 돈·쿠폰 보내기 화면의 «기본 값» — 선생님이 한 번 정하면 이 기기에 남는다(계정별).
// 서버에는 두지 않는다: 화면 편의 값일 뿐이고, 실제 금액은 누를 때마다 서버가 다시 검증한다.
export const TRANSFER_DEFAULT_PREFIX = "alchan_transfer_default_";

const keyOf = (kind, uid) => `${TRANSFER_DEFAULT_PREFIX}${kind}_${uid}`;

/** 1 이상의 정수만 값으로 인정한다. 쉼표는 허용. 아니면 0 */
export const toAmount = (v) => {
  const s = String(v ?? "").replace(/,/g, "").trim();
  return /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : 0;
};

export const loadTransferDefault = (kind, uid, fallback = "") => {
  if (!uid) return fallback;
  try {
    const n = toAmount(localStorage.getItem(keyOf(kind, uid)));
    return n > 0 ? String(n) : fallback;
  } catch {
    return fallback;
  }
};

export const saveTransferDefault = (kind, uid, value) => {
  const n = toAmount(value);
  if (!uid || n < 1) return false;
  try {
    localStorage.setItem(keyOf(kind, uid), String(n));
    return true;
  } catch {
    return false;
  }
};
