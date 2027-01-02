// 할일 일괄 승인·거절 — 승인 화면과 선생님 첫 화면의 «모두 승인»이 함께 쓰는 하나뿐인 길.
//   한 건씩 차례로 서버(processTaskApproval)에 보낸다. 하나가 실패해도 나머지는 이어 간다.
import { logger } from "./logger";

/** @returns {Promise<{doneIds: string[], failed: number}>} */
export async function processApprovals(ids, action, processTaskApproval) {
  const doneIds = [];
  let failed = 0;
  for (const id of ids) {
    try {
      const result = await processTaskApproval({ approvalId: id, action });
      if (result.data.success) doneIds.push(id);
      else failed++;
    } catch (error) {
      logger.error(`[할일 승인] 일괄 ${action} 실패 (${id}):`, error);
      failed++;
    }
  }
  return { doneIds, failed };
}

/** 가장 오래 기다린 시간 — «방금 / 12분 / 3시간 / 2일» */
export function waitedText(timestamp, now = Date.now()) {
  const ms = timestamp?.toMillis ? timestamp.toMillis() : timestamp ? new Date(timestamp).getTime() : NaN;
  if (!Number.isFinite(ms)) return "";
  const min = Math.max(0, Math.floor((now - ms) / 60000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분`;
  if (min < 1440) return `${Math.floor(min / 60)}시간`;
  return `${Math.floor(min / 1440)}일`;
}
