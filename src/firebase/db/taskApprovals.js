// 할일 승인 대기 조회 — 선생님 첫 화면의 «승인 기다리는 할일».
//   ⚠️ 승인 화면(AdminApprovalPanel)과 **같은 쿼리**를 쓴다. pendingApprovals 인덱스는 requestedAt 내림차순만 있고
//      배포 흐름은 인덱스를 올리지 않는다 — 오름차순으로 물으면 운영에서만 실패한다. 오래된 순서는 받은 뒤에 정한다.
import { db } from "../firebaseConfig";
import { collection, getCountFromServer, getDocs, limit, orderBy, query, where } from "firebase/firestore";

export const PENDING_FETCH_LIMIT = 50;

/** 기다리는 할일이 몇 건인지만 — 1,000건까지 읽기 1건. 첫 화면은 이것만 쓴다(2027-01-02 선생님: 첫 화면 읽기가 너무 많다). */
export async function countPendingTaskApprovals(classCode) {
  if (!classCode) return 0;
  const snap = await getCountFromServer(query(
    collection(db, "pendingApprovals"),
    where("classCode", "==", classCode),
    where("status", "==", "pending"),
  ));
  return snap.data().count || 0;
}

/** @returns {Promise<Array<object>>} 오래 기다린 것부터. 50건을 꽉 채우면 더 있을 수 있다. */
export async function fetchPendingTaskApprovals(classCode) {
  if (!classCode) return [];
  const snap = await getDocs(query(
    collection(db, "pendingApprovals"),
    where("classCode", "==", classCode),
    where("status", "==", "pending"),
    orderBy("requestedAt", "desc"),
    limit(PENDING_FETCH_LIMIT),
  ));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse();
}
