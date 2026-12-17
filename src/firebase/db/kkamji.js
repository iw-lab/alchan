// ⛏️ 깜지코인 장부 읽기(kkamji/{classCode}) — 쓰기는 kkamjiAction CF 전용이라 여기엔 읽기만 있다.
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";

/** 학급 장부(문서 1개 = 읽기 1). 없으면 «꺼짐». */
export async function fetchKkamji(classCode) {
  if (!classCode || classCode === "미지정") return null;
  const snap = await getDoc(doc(db, "kkamji", classCode));
  const d = snap.exists() ? snap.data() : {};
  return {
    enabled: d.enabled === true,
    price: Number.isInteger(d.price) && d.price > 0 ? d.price : 1000000,
    wallets: d.wallets || {},
    mined: d.mined || {},
    due: d.due || {},
    papersOut: Number.isInteger(d.papersOut) && d.papersOut > 0 ? d.papersOut : 0, // 인출해서 밖에 나간 종이(학급 전체)
    selfMined: d.selfMined || {},
    offers: Object.entries(d.offers || {}).map(([id, o]) => ({ id, ...o })).sort((a, b) => a.unitPrice - b.unitPrice || a.at - b.at),
  };
}
