/* eslint-disable max-len */
// ===================================================================================
// 🗑️ 계정 완전 삭제 (2026-12-30) — 로그인 계정 + users 문서 + 그 아래 기록 전부.
//   왜: 처리방침은 «탈퇴·학년말에 모든 연관 데이터 즉시 파기»인데 화면은 users 문서만 지웠다.
//       개별 삭제는 하위 기록과 로그인 계정이, 일괄 삭제·본인 탈퇴는 그 일부가 남았다(학운위 서류 대조에서 발견).
//   순서: 하위 기록 → 로그인 계정 → users 문서(맨 끝). 문서가 «어느 학급 학생인지»의 유일한 근거라 먼저 지우면
//         중간에 실패했을 때 다시 못 지운다. recursiveDelete(문서) 는 부모를 먼저 지울 수 있어 안 쓴다(교차검증 3계열).
//   ⚠️ 되돌릴 수 없다. 학급 공용 기록(activity_logs 등)은 여기서 안 지운다 — TTL 90일이 지운다.
// ===================================================================================
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { checkAuthAndGetUserData, db, admin, logger } = require("./utils");
const { MAX_TARGETS, blockReason, canDeleteSelf, isFreshLogin } = require("./accountDeletionRules");

async function wipeRecords(userRef) {
  for (const col of await userRef.listCollections()) await db.recursiveDelete(col);
}

// 담임의 실명 명단에서 이 학생 이름을 뺀다. 선생님 본인이면 명단을 통째로 지운다.
async function wipeRealName(uid) {
  const field = new admin.firestore.FieldPath("names", uid);
  await db.collection("teacherRosters").doc(uid).delete();
  // 학급으로 찾지 않는다 — 반을 옮긴 학생은 «이전 담임» 명단에 이름이 남아 있다(교차검증 2계열)
  const rosters = await db.collection("teacherRosters").where(field, "!=", null).get();
  for (const r of rosters.docs) {
    try {
      await r.ref.update(field, admin.firestore.FieldValue.delete());
    } catch (e) {
      if (e.code !== 5) throw e; // NOT_FOUND — 그 사이 선생님이 명단을 통째로 지웠다
    }
  }
}

/**
 * 계정 하나를 완전히 지운다. 어디서 멈춰도 다시 부르면 이어서 지워진다.
 * @param {string} uid 대상
 */
async function wipeAccount(uid) {
  const userRef = db.collection("users").doc(uid);
  await wipeRealName(uid);
  await wipeRecords(userRef);
  try {
    await admin.auth().deleteUser(uid);
  } catch (e) {
    if (e.code !== "auth/user-not-found") throw e; // 지난번에 여기까지 하고 멈춘 경우
  }
  await wipeRecords(userRef); // 지우는 사이 접속 중이던 화면이 새로 쓴 것
  await userRef.delete();
  await wipeRealName(uid); // 탈퇴하는 사이 다른 탭이 저장한 명단 — users 문서가 없으니 이제 규칙이 새 저장을 막는다
}

// 학급 인원 수는 빼지 않고 다시 센다 — 두 번 눌러도, 중간에 멈췄어도 맞는다. 표시용이라 실패해도 삭제 결과는 그대로다.
async function recountClass(classCode) {
  if (!classCode || classCode === "미지정") return;
  try {
    const n = (await db.collection("users").where("classCode", "==", classCode).where("isAdmin", "==", false).count().get()).data().count;
    const ref = db.collection("classes").doc(classCode);
    if ((await ref.get()).exists) await ref.update({ studentCount: n });
  } catch (e) {
    logger.error(`[deleteAccounts] ${classCode} 인원 수 갱신 실패:`, e);
  }
}

// 선생님이 학생을: { targetUids: [...] } · 선생님 본인 탈퇴: { self: true }
exports.deleteAccounts = onCall({ region: "asia-northeast3", timeoutSeconds: 300 }, async (request) => {
  const { uid, classCode, isAdmin, isSuperAdmin, userData } = await checkAuthAndGetUserData(request);
  const { targetUids, self } = request.data || {};

  if (self === true) {
    if (!canDeleteSelf(userData)) throw new HttpsError("permission-denied", "학생 계정은 선생님이 지워 줄 수 있어요.");
    if (!isFreshLogin(request.auth.token?.auth_time, Date.now())) {
      throw new HttpsError("failed-precondition", "비밀번호를 다시 확인해 주세요.");
    }
    await wipeAccount(uid);
    await recountClass(classCode);
    logger.info(`[deleteAccounts] 본인 탈퇴 ${uid}`);
    return { success: true, deleted: [uid], failed: [] };
  }

  if (!isAdmin && !isSuperAdmin) throw new HttpsError("permission-denied", "선생님만 학생을 삭제할 수 있습니다.");
  const ids = Array.isArray(targetUids) ? [...new Set(targetUids)] : [];
  if (ids.length === 0 || ids.length > MAX_TARGETS || !ids.every((v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v))) {
    throw new HttpsError("invalid-argument", `삭제할 학생을 1~${MAX_TARGETS}명 골라 주세요.`);
  }

  const deleted = [];
  const failed = [];
  for (const id of ids) {
    try {
      const snap = await db.collection("users").doc(id).get();
      const reason = blockReason({ uid, classCode }, id, snap.exists ? snap.data() : null);
      if (reason) {
        failed.push({ uid: id, reason });
        continue;
      }
      await wipeAccount(id);
      deleted.push(id);
    } catch (e) {
      logger.error(`[deleteAccounts] ${id} 삭제 실패:`, e);
      failed.push({ uid: id, reason: "서버 오류로 지우지 못했습니다. 다시 시도해 주세요." });
    }
  }

  if (deleted.length > 0) await recountClass(classCode);
  logger.info(`[deleteAccounts] ${uid} 가 ${deleted.length}명 삭제, ${failed.length}명 실패`);
  return { success: failed.length === 0, deleted, failed };
});

exports.wipeAccount = wipeAccount;
