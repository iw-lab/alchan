/**
 * 할일 승인 되돌리기(2027-01-02 «승인 되돌리기» 묶음 4).
 *
 * 선생님이 잘못 누른 승인을 **10분 안에** 되돌린다. 돈의 길: 학생 → (사라짐). 승인이 국고가 아니라
 * 새로 만든 돈(processTaskApproval 의 increment)이라, 되돌리기도 국고로 보내지 않고 그만큼을 뺀다.
 *
 * 규칙(원문 그대로):
 *   · 그 학급의 **선생님만**(hasAdminPower). 국무총리·대통령·위임받은 학생은 안 된다 — 남의 통장에서
 *     돈을 빼는 일이라 «돈 가져오기» 와 같은 무게다. 권한은 트랜잭션 안에서 다시 읽는다.
 *   · 한 트랜잭션: 승인 문서(같은 학급·approved·서버 시각으로 10분 안·autoApproved 아님) →
 *     학생 문서(같은 학급·잔액 ≥ 보상) → 보상만큼 increment(−) · 승인 문서 undone · 학생 원장 한 줄.
 *   · 잔액이 모자라면 **아무것도 안 바꾸고** 끝낸다. 학생 잔액을 마이너스로 만들지 않는다
 *     (돈 가져오기의 0원 바닥과 같은 까닭 — cashFloor.js).
 *   · 두 번·동시에 눌러도 한 번만: status 를 트랜잭션 안에서 읽고 바꾸므로, 나중 것은 undone 을 본다.
 *   · 할일 횟수(completedTasks)는 거절과 똑같이 건드리지 않는다(거절도 횟수를 되돌리지 않는다).
 *
 * 10분은 **서버가 읽은 시각**(snapshot.readTime)으로 잰다 — 함수 인스턴스 시계가 어긋나도 창이
 * 늘거나 줄지 않게(eventRunLock.js 와 같은 규약).
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const {
  db,
  admin,
  logger,
  checkAuthAndGetUserData,
  hasAdminPower,
  logActivity,
  LOG_TYPES,
} = require("./utils");

const UNDO_WINDOW_MS = 10 * 60 * 1000;
// processTaskApproval 의 상한과 같다(서버 추첨표 최대: 현금 500,000 · 쿠폰 20).
const MAX_REWARD = { cash: 500000, coupon: 20 };
const BALANCE_FIELD = { cash: "cash", coupon: "coupons" };
const SPENT_MESSAGE = {
  cash: "이미 쓴 돈이라 되돌릴 수 없어요. 필요하면 «돈 가져오기»를 써 주세요.",
  coupon: "이미 쓴 쿠폰이라 되돌릴 수 없어요. 필요하면 «쿠폰 가져오기»를 써 주세요.",
};
// 함수 시계와 서버 시계가 조금 어긋나도(readTime 이 processedAt 보다 살짝 앞) 막 한 승인을 못 되돌리지 않게.
const CLOCK_SLACK_MS = 60 * 1000;

const refuse = (code, message) => new HttpsError(code, message);

const toMillisOrNull = (v) =>
  v && typeof v.toMillis === "function" ? v.toMillis() : null;

const serverNowMs = (snap) => toMillisOrNull(snap.readTime) ?? Date.now();

const validApprovalId = (id) =>
  typeof id === "string" && id.length > 0 && id.length <= 128 && !id.includes("/");

/**
 * 승인 문서와 (방금 다시 읽은) 선생님을 보고 되돌릴 수 있는 승인인지 판정한다(순수 함수).
 * @return {{cardType: string, reward: number}} 되돌릴 보상. 안 되면 HttpsError 를 던진다.
 */
function judgeApproval({ approval, teacher, uid, classCode, nowMs }) {
  if (!teacher || !hasAdminPower(teacher) || teacher.classCode !== classCode) {
    throw refuse("permission-denied", "승인 되돌리기는 그 학급 선생님만 할 수 있어요.");
  }
  if (approval.classCode !== classCode) {
    throw refuse("permission-denied", "다른 학급의 승인은 되돌릴 수 없어요.");
  }
  if (approval.status === "undone") {
    throw refuse("failed-precondition", "이미 되돌린 승인이에요.");
  }
  if (approval.status !== "approved") {
    throw refuse("failed-precondition", "승인된 할일만 되돌릴 수 있어요.");
  }
  if (approval.autoApproved === true || approval.studentId === uid) {
    throw refuse("failed-precondition", "선생님이 직접 한 할일은 되돌리지 않아요.");
  }
  const processedMs = toMillisOrNull(approval.processedAt);
  const elapsed = processedMs === null ? null : nowMs - processedMs;
  if (elapsed === null || elapsed < -CLOCK_SLACK_MS || elapsed > UNDO_WINDOW_MS) {
    throw refuse("failed-precondition", "승인한 지 10분이 지나 되돌릴 수 없어요. 필요하면 «돈 가져오기»를 써 주세요.");
  }
  const cardType = approval.cardType;
  const reward = approval.rewardAmount;
  if (
    !Object.prototype.hasOwnProperty.call(MAX_REWARD, cardType) ||
    typeof reward !== "number" ||
    !Number.isFinite(reward) ||
    reward < 0 ||
    reward > MAX_REWARD[cardType]
  ) {
    throw refuse("failed-precondition", "보상 금액이 올바르지 않아 되돌릴 수 없어요.");
  }
  return { cardType, reward };
}

/**
 * 학생 문서를 보고 보상만큼 뺄 수 있는지 판정한다(순수 함수). 잔액이 모자라면 원문의 글로 끝낸다.
 * @return {string} 뺄 잔액 필드 이름(cash·coupons)
 */
function judgeBalance({ approval, student, cardType, reward }) {
  if (!student) {
    throw refuse("not-found", "학생 정보를 찾을 수 없어요.");
  }
  if (student.classCode !== approval.classCode) {
    throw refuse("failed-precondition", "학생이 다른 학급으로 옮겨 되돌릴 수 없어요.");
  }
  const field = BALANCE_FIELD[cardType];
  const raw = student[field];
  // 쿠폰 필드가 아직 없는 학생(한 번도 못 받음)은 0 개다. 현금은 늘 있어야 한다 — 없거나 이상하면 빼지 않는다.
  const balance = raw === undefined && cardType === "coupon" ? 0 : raw;
  if (typeof balance !== "number" || !Number.isFinite(balance) || balance < reward) {
    throw refuse("failed-precondition", SPENT_MESSAGE[cardType]);
  }
  return field;
}

const undoTaskApproval = onCall({ region: "asia-northeast3" }, async (request) => {
  const { uid, classCode, userData } = await checkAuthAndGetUserData(request);
  // 진입 검사(읽기 0건 더) — 학생·국무총리·대통령·위임 학생은 여기서 돌려보낸다. 트랜잭션 안에서 다시 본다.
  if (!hasAdminPower(userData)) {
    throw refuse("permission-denied", "승인 되돌리기는 그 학급 선생님만 할 수 있어요.");
  }
  if (typeof classCode !== "string" || !classCode) {
    throw refuse("failed-precondition", "학급 코드가 없습니다.");
  }
  const approvalId = request.data?.approvalId;
  if (!validApprovalId(approvalId)) {
    throw refuse("invalid-argument", "승인 요청 ID가 필요합니다.");
  }

  const approvalRef = db.collection("pendingApprovals").doc(approvalId);
  const teacherRef = db.collection("users").doc(uid);
  const inc = admin.firestore.FieldValue.increment;
  const serverTimestamp = admin.firestore.FieldValue.serverTimestamp;

  let done = null;
  try {
    await db.runTransaction(async (tx) => {
      const [approvalSnap, teacherSnap] = await Promise.all([tx.get(approvalRef), tx.get(teacherRef)]);
      if (!approvalSnap.exists) throw refuse("not-found", "승인 요청을 찾을 수 없어요.");
      const approval = approvalSnap.data();
      // 학생 문서는 학급·상태를 본 뒤에 읽는다 — 남의 학급 승인으로 남의 학생 문서를 읽지 않게.
      const teacher = teacherSnap.exists ? teacherSnap.data() : null;
      const { cardType, reward } = judgeApproval({
        approval, teacher, uid, classCode, nowMs: serverNowMs(approvalSnap),
      });

      const studentRef = db.collection("users").doc(String(approval.studentId));
      const studentSnap = await tx.get(studentRef);
      const field = judgeBalance({
        approval, student: studentSnap.exists ? studentSnap.data() : null, cardType, reward,
      });

      tx.update(studentRef, { [field]: inc(-reward) });
      tx.update(approvalRef, { status: "undone", undoneAt: serverTimestamp(), undoneBy: uid });
      // 학생 쪽 원장 — 승인 때 «'할일' 할일 보상»(+) 을 activity_logs 에만 남기므로 되돌림도 같은 곳에 (−) 한 줄.
      //   부호 규칙: 받으면 +, 나가면 −(logActivity ledger · salaryReversal 과 같다).
      await logActivity(
        tx,
        approval.studentId,
        cardType === "cash" ? LOG_TYPES.CASH_EXPENSE : LOG_TYPES.COUPON_TAKE,
        `'${approval.taskName}' 할일 보상 되돌림`,
        { approvalId, source: "taskApprovalUndo", undoneBy: uid },
        cardType === "cash" ? { amount: -reward } : { couponAmount: -reward },
      );
      done = { cardType, reward, taskName: approval.taskName, studentName: approval.studentName };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    logger.error(`[undoTaskApproval] Teacher: ${uid}, Approval: ${approvalId}, Error:`, error);
    throw refuse("aborted", "되돌리는 중 문제가 생겼어요. 잠시 뒤 다시 해 주세요.");
  }

  const message = done.cardType === "cash" ?
    `'${done.taskName}' 승인을 되돌렸어요. ${done.reward.toLocaleString()}알찬을 학생 통장에서 뺐어요.` :
    `'${done.taskName}' 승인을 되돌렸어요. 쿠폰 ${done.reward}개를 학생에게서 뺐어요.`;
  try {
    await logActivity(null, uid, LOG_TYPES.TASK_APPROVAL_UNDONE, message, { approvalId, action: "undo" });
  } catch (logError) {
    logger.warn("[undoTaskApproval] 로그 기록 실패:", logError);
  }
  return { success: true, message, cardType: done.cardType, rewardAmount: done.reward };
});

module.exports = { undoTaskApproval, judgeApproval, judgeBalance, UNDO_WINDOW_MS };
