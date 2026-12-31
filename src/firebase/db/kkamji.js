// ⛏️ 깜지코인 장부 읽기(kkamji/{classCode}) — 쓰기는 kkamjiAction CF 전용이라 여기엔 읽기만 있다.
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { watchDoc } from "./liveDoc";

const hasClass = (classCode) => !!classCode && classCode !== "미지정";

const toState = (d) => ({
  enabled: d.enabled === true,
  price: Number.isInteger(d.price) && d.price > 0 ? d.price : 1000000,
  wallets: d.wallets || {},
  mined: d.mined || {},
  due: d.due || {},
  papersOut: Number.isInteger(d.papersOut) && d.papersOut > 0 ? d.papersOut : 0, // 인출해서 밖에 나간 종이(학급 전체)
  selfMined: d.selfMined || {},
  offers: Object.entries(d.offers || {}).map(([id, o]) => ({ id, ...o })).sort((a, b) => a.unitPrice - b.unitPrice || a.at - b.at),
});

/** 학급 장부(문서 1개 = 읽기 1). 없으면 «꺼짐». */
export async function fetchKkamji(classCode) {
  if (!hasClass(classCode)) return null;
  const snap = await getDoc(doc(db, "kkamji", classCode));
  return toState(snap.exists() ? snap.data() : {});
}

/** 장부를 실시간으로 듣는다 — 누가 어디서 등록하든 바로 온다. */
export function watchKkamji(classCode, onState, onError) {
  if (!hasClass(classCode)) {
    onState(null);
    return () => {};
  }
  return watchDoc("kkamji", classCode, (d) => onState(toState(d || {})), onError);
}
