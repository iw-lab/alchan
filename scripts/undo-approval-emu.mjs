// scripts/undo-approval-emu.mjs — 할일 승인 되돌리기를 «실제 서버 함수 + Firestore 에뮬레이터»로: 실제 잔액까지 본다.
//   아홉 가지(원문): 성공 · 10분 지남 · 이미 씀 · 다른 학급 · 학생이 부름 · 두 번 누름 · 동시에 누름 · 쿠폰 · 선생님 자신의 것
//   + 국무총리·대통령·위임 학생 · 학생이 다른 반으로 옮김 · 할일 횟수 그대로 · 학생 원장 한 줄(부호)
//   실행(에뮬레이터가 떠 있을 때): FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/undo-approval-emu.mjs
//   학급코드·문서 id 는 실행마다 새로 만들고, 끝나면 **이 스크립트가 만든 문서만** 지운다.
import { createRequire } from "node:module";
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("에뮬레이터에서만 돌린다"); process.exit(2); }
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "inconomysu-class";
process.env.FUNCTIONS_EMULATOR = "true"; // App Check 경고를 끈다(검사 자체는 그대로)
const F = createRequire(new URL("../functions/package.json", import.meta.url).pathname);
const idx = F("./index.js");
const { db, admin } = F("./utils.js");

const RUN = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const C = `UNDO_${RUN}`, C2 = `UNDO2_${RUN}`;
const id = (name) => `${RUN}_${name}`;
const U = {
  teacher: id("teacher"), kid: id("kid"), kid2: id("kid2"), pm: id("pm"), pres: id("pres"),
  dele: id("dele"), other: id("otherTeacher"),
};
const TASK = id("task"), PM_JOB = id("jobPM"), PRES_JOB = id("jobPres");
const created = new Set(); // 지울 문서 경로
const track = (path) => { created.add(path); return db.doc(path); };

let bad = 0;
const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const call = async (fn, uid, data) => {
  try { return await idx[fn].run({ auth: { uid, token: {} }, data, rawRequest: { headers: {} } }); } catch (e) { return { error: e.message, code: e.code }; }
};
const user = async (uid) => (await db.doc(`users/${uid}`).get()).data();
const approvalDoc = async (aid) => (await db.doc(`pendingApprovals/${aid}`).get()).data();
const undoLogs = async (uid) => (await db.collection("activity_logs").where("userId", "==", uid).get()).docs
  .map((d) => d.data()).filter((l) => /되돌림$/.test(l.description || ""));
const MIN = 60_000;
const SPENT_CASH = "이미 쓴 돈이라 되돌릴 수 없어요. 필요하면 «돈 가져오기»를 써 주세요.";

/** 승인된 문서를 바로 심는다(processedAt 을 과거로 둘 때 — 서버 시각 기준 N분 전). */
const seedApproved = async (name, extra = {}) => {
  const aid = id(name);
  await track(`pendingApprovals/${aid}`).set({
    classCode: C, studentId: U.kid, studentName: "별빛", taskId: TASK, taskName: "교실 청소",
    isJobTask: false, jobId: null, cardType: "cash", rewardAmount: 30000, status: "approved",
    requestedAt: admin.firestore.FieldValue.serverTimestamp(),
    processedAt: admin.firestore.FieldValue.serverTimestamp(), processedBy: U.teacher, ...extra,
  });
  return aid;
};
/** 학생이 실제로 올리고(submitTaskApproval) 선생님이 실제로 승인(processTaskApproval)한 문서. */
const submitAndApprove = async (kid, cardType = "cash") => {
  const key = `${RUN}-${Math.random().toString(36).slice(2)}`;
  created.add(`idempotencyKeys/${key}`);
  const r = await call("submitTaskApproval", kid, { taskId: TASK, cardType, idempotencyKey: key });
  if (r.error) throw new Error(`submit: ${r.error}`);
  const snap = await db.collection("pendingApprovals").where("studentId", "==", kid).where("status", "==", "pending").get();
  const aid = snap.docs[0].id;
  created.add(`pendingApprovals/${aid}`);
  const a = await call("processTaskApproval", U.teacher, { approvalId: aid, action: "approve" });
  if (a.error) throw new Error(`approve: ${a.error}`);
  return { aid, reward: r.rewardAmount };
};

try {
  for (let i = 0; ; i++) { try { await track(`emuWarm/${RUN}`).set({ i }); break; } catch (e) { if (i > 8) throw e; } }
  await track(`users/${U.teacher}`).set({ name: "선생님", classCode: C, isAdmin: true, isApproved: true, isTeacher: true, cash: 1e8 });
  await track(`users/${U.kid}`).set({ name: "별빛", classCode: C, isAdmin: false, cash: 100000, coupons: 10 });
  await track(`users/${U.kid2}`).set({ name: "달빛", classCode: C, isAdmin: false, cash: 100000, coupons: 0 });
  await track(`users/${U.pm}`).set({ name: "총리", classCode: C, isAdmin: false, cash: 0, appointedJobIds: [PM_JOB] });
  await track(`users/${U.pres}`).set({ name: "대표", classCode: C, isAdmin: false, cash: 0, appointedJobIds: [PRES_JOB] });
  await track(`users/${U.dele}`).set({ name: "도우미", classCode: C, isAdmin: false, cash: 0, delegatedPermissions: { taskApproval: true } });
  await track(`users/${U.other}`).set({ name: "옆반", classCode: C2, isAdmin: true, isApproved: true, cash: 0 });
  await track(`jobs/${PM_JOB}`).set({ classCode: C, title: "국무총리", tasks: [] });
  await track(`jobs/${PRES_JOB}`).set({ classCode: C, title: "대통령", tasks: [] });
  await track(`commonTasks/${TASK}`).set({ classCode: C, name: "교실 청소", maxClicks: 50 });

  // ① 성공 — 실제 올리기 → 실제 승인 → 되돌리기. 잔액이 승인 전으로, 원장 (−) 한 줄, 횟수 그대로.
  {
    const before = (await user(U.kid)).cash;
    const { aid, reward } = await submitAndApprove(U.kid);
    const afterApprove = await user(U.kid);
    const clicks = afterApprove.completedTasks?.[TASK];
    const r = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    const after = await user(U.kid);
    const a = await approvalDoc(aid);
    const logs = await undoLogs(U.kid);
    ok(!r.error && afterApprove.cash === before + reward && after.cash === before,
      `① 성공: ${before} → 승인 ${afterApprove.cash} → 되돌림 ${after.cash} (보상 ${reward})`);
    ok(a.status === "undone" && a.undoneBy === U.teacher && a.undoneAt && typeof a.undoneAt.toMillis === "function", "① 승인 문서 undone·undoneAt(서버 시각)·undoneBy");
    ok(logs.length === 1 && logs[0].amount === -reward && logs[0].couponAmount === 0 && logs[0].type === "현금 출금" &&
      logs[0].description === "'교실 청소' 할일 보상 되돌림" && logs[0].classCode === C, `① 학생 원장 한 줄: ${logs[0]?.type} ${logs[0]?.amount} «${logs[0]?.description}»`);
    ok(after.completedTasks?.[TASK] === clicks, `① 할일 횟수는 거절처럼 그대로(${clicks})`);
  }

  // ② 10분 지남 — 서버 시각 기준 11분 전 승인. 아무것도 안 바뀜.
  {
    const aid = await seedApproved("old", { processedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 11 * MIN) });
    const before = (await user(U.kid)).cash;
    const r = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    ok(/10분/.test(r.error || "") && (await user(U.kid)).cash === before && (await approvalDoc(aid)).status === "approved", `② 10분 지남: «${r.error}» 잔액 그대로`);
    const fresh = await seedApproved("nine", { processedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 9 * MIN) });
    const r2 = await call("undoTaskApproval", U.teacher, { approvalId: fresh });
    ok(!r2.error && (await user(U.kid)).cash === before - 30000, "② 9분 전 승인은 된다");
  }

  // ③ 이미 씀 — 잔액 < 보상이면 원문 글, 돈·문서·원장 그대로.
  {
    await db.doc(`users/${U.kid}`).update({ cash: 29999 });
    const aid = await seedApproved("spent");
    const logsBefore = (await undoLogs(U.kid)).length;
    const r = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    ok(r.error === SPENT_CASH && (await user(U.kid)).cash === 29999 && (await approvalDoc(aid)).status === "approved" &&
      (await undoLogs(U.kid)).length === logsBefore, `③ 이미 씀: «${r.error}» 잔액 29999 그대로`);
    await db.doc(`users/${U.kid}`).update({ cash: 30000 });
    const r2 = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    ok(!r2.error && (await user(U.kid)).cash === 0, "③ 잔액이 보상과 같으면 0 까지(마이너스는 아님)");
  }

  // ④ 다른 학급 — 옆 반 선생님 · 승인 뒤 학생이 다른 반으로 옮김.
  {
    await db.doc(`users/${U.kid}`).update({ cash: 100000 });
    const aid = await seedApproved("other");
    const r = await call("undoTaskApproval", U.other, { approvalId: aid });
    ok(r.code === "permission-denied" && (await user(U.kid)).cash === 100000 && (await approvalDoc(aid)).status === "approved", `④ 옆 반 선생님: «${r.error}»`);
    await db.doc(`users/${U.kid}`).update({ classCode: C2 });
    const r2 = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    ok(/다른 학급/.test(r2.error || "") && (await user(U.kid)).cash === 100000 && (await approvalDoc(aid)).status === "approved", `④ 학생이 반을 옮김: «${r2.error}»`);
    await db.doc(`users/${U.kid}`).update({ classCode: C });
  }

  // ⑤ 학생·국무총리·대통령·위임 학생이 부름.
  {
    const aid = await seedApproved("who");
    for (const [who, uid] of [["학생 본인", U.kid], ["다른 학생", U.kid2], ["국무총리", U.pm], ["대통령", U.pres], ["위임 학생", U.dele]]) {
      const r = await call("undoTaskApproval", uid, { approvalId: aid });
      ok(r.code === "permission-denied", `⑤ ${who}: «${r.error}»`);
    }
    ok((await user(U.kid)).cash === 100000 && (await approvalDoc(aid)).status === "approved", "⑤ 돈·문서 그대로");
  }

  // ⑥ 두 번 누름.
  {
    const aid = await seedApproved("twice");
    const r1 = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    const r2 = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    ok(!r1.error && /이미 되돌린/.test(r2.error || "") && (await user(U.kid)).cash === 70000, `⑥ 두 번: 한 번만 빠짐(100000 → ${(await user(U.kid)).cash}), 둘째 «${r2.error}»`);
  }

  // ⑦ 동시에 누름 — 실제 Firestore 트랜잭션 다섯 개를 한꺼번에.
  {
    await db.doc(`users/${U.kid2}`).update({ cash: 100000 });
    const { aid, reward } = await submitAndApprove(U.kid2);
    const rs = await Promise.all(Array.from({ length: 5 }, () => call("undoTaskApproval", U.teacher, { approvalId: aid })));
    const wins = rs.filter((r) => !r.error).length;
    const logs = await undoLogs(U.kid2);
    ok(wins === 1 && (await user(U.kid2)).cash === 100000 && logs.length === 1,
      `⑦ 동시 5번: 성공 ${wins}번, 잔액 ${(await user(U.kid2)).cash}(보상 ${reward} 한 번만 빠짐), 원장 ${logs.length}줄`);
  }

  // ⑧ 쿠폰 — 실제 올리기·승인 → 되돌리기, 쿠폰만 빠짐. 모자라면 쿠폰 말.
  {
    const before = await user(U.kid);
    const { aid, reward } = await submitAndApprove(U.kid, "coupon");
    const r = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    const after = await user(U.kid);
    const log = (await undoLogs(U.kid)).find((l) => l.metadata?.approvalId === aid);
    ok(!r.error && after.coupons === before.coupons && after.cash === before.cash && log?.couponAmount === -reward && log?.amount === 0 && log?.type === "쿠폰 회수",
      `⑧ 쿠폰: ${before.coupons} → +${reward} → ${after.coupons}, 현금 그대로, 원장 ${log?.type} ${log?.couponAmount}`);
    const aid2 = await seedApproved("coupon-spent", { cardType: "coupon", rewardAmount: 20 });
    await db.doc(`users/${U.kid}`).update({ coupons: 19 });
    const r2 = await call("undoTaskApproval", U.teacher, { approvalId: aid2 });
    ok(/이미 쓴 쿠폰/.test(r2.error || "") && (await user(U.kid)).coupons === 19 && (await approvalDoc(aid2)).status === "approved", `⑧ 쿠폰 모자람: «${r2.error}»`);
  }

  // ⑨ 선생님 자신의 것 — 선생님이 올린 할일은 즉시 autoApproved. 대상이 아니다.
  {
    const before = (await user(U.teacher)).cash;
    created.add(`idempotencyKeys/${RUN}-self`);
    const r = await call("submitTaskApproval", U.teacher, { taskId: TASK, cardType: "cash", idempotencyKey: `${RUN}-self` });
    const snap = await db.collection("pendingApprovals").where("studentId", "==", U.teacher).get();
    const aid = snap.docs[0].id;
    created.add(`pendingApprovals/${aid}`);
    const mid = (await user(U.teacher)).cash;
    const u = await call("undoTaskApproval", U.teacher, { approvalId: aid });
    ok(!r.error && snap.docs[0].data().autoApproved === true && u.code === "failed-precondition" && (await user(U.teacher)).cash === mid && mid === before + r.rewardAmount &&
      (await approvalDoc(aid)).status === "approved", `⑨ 선생님 자신의 것: «${u.error}» 국고 그대로`);
  }
} catch (e) {
  console.error("❌ 실행 오류:", e);
  bad++;
} finally {
  // 이 스크립트가 만든 문서만 지운다: 심은 문서 + 내 사용자들의 activity_logs · 내 학급 승인 문서.
  const uids = Object.values(U);
  for (let i = 0; i < uids.length; i += 10) {
    const s = await db.collection("activity_logs").where("userId", "in", uids.slice(i, i + 10)).get();
    s.docs.forEach((d) => created.add(d.ref.path));
  }
  for (const code of [C, C2]) {
    const s = await db.collection("pendingApprovals").where("classCode", "==", code).get();
    s.docs.forEach((d) => created.add(d.ref.path));
  }
  const paths = [...created].filter((p) => p.includes(RUN) || p.startsWith("activity_logs/") || p.startsWith("pendingApprovals/"));
  for (const p of paths) await db.doc(p).delete();
  console.log(`🧹 만든 문서 ${paths.length}개 지움 (학급 ${C})`);
}
console.log(bad ? `UNDO APPROVAL EMU FAIL ${bad}` : "UNDO APPROVAL EMU PASS");
process.exit(bad ? 1 : 0);
