// scripts/e2e/seed-newcomer.mjs — 직업이 없고 현금 10만뿐인 «오늘 처음 온 학생»을 에뮬레이터 학급에 더한다(운영에는 안 닿는다).
//   첫 화면·직업 고르기·상점 안내는 이 학생으로 본다. 실행: node scripts/e2e/seed-newcomer.mjs   (run.mjs 로 학급이 있어야 한다)
//   다시 돌리면 이 학생만 처음 상태로 되돌린다. --nickname 을 주면 별명까지 정한 상태로 만든다.
import { createRequire } from "node:module";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
for (const k of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) if (!/^127\.0\.0\.1|^localhost/.test(process.env[k])) throw new Error("에뮬레이터가 아닌 곳에는 심지 않는다");
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
admin.initializeApp({ projectId: process.env.E2E_PROJECT || "inconomysu-class" });
const db = admin.firestore(), auth = admin.auth();

const teachers = (await db.collection("users").where("isAdmin", "==", true).get()).docs.map((d) => ({ id: d.id, ...d.data() }))
  .filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "") && u.classCode && u.classCode !== "미지정")
  .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
if (!teachers.length) throw new Error("e2e 선생님 학급이 없다 — scripts/e2e/run.mjs 를 먼저 돌린다");
const { id: teacherId, classCode } = teachers[0];
const NO = Number(process.env.NEWCOMER_NO) || 27;
const email = `${NO}@${classCode.toLowerCase()}.alchan`, password = `pass${String(NO).repeat(2)}`;
const named = process.argv.includes("--nickname");

const old = await auth.getUserByEmail(email).catch(() => null);
if (old) {
  await auth.deleteUser(old.uid);
  await db.recursiveDelete(db.doc(`users/${old.uid}`));
  for (const d of (await db.collection("jobApplications").where("studentId", "==", old.uid).get()).docs) await d.ref.delete();
}
const { uid } = await auth.createUser({ email, password });
const now = admin.firestore.Timestamp.now();
await db.doc(`users/${uid}`).set({
  email, classCode, studentNumber: NO, isAdmin: false, isSuperAdmin: false, isTeacher: false,
  coupons: 0, myContribution: 0, cash: 100000, createdBy: teacherId, parentalConsentConfirmed: true,
  createdAt: now, consentDate: now, completedTasks: {}, completedJobTasks: {}, selectedJobIds: [],
  name: named ? `${NO}번 새싹 토끼` : `${NO}번`, nickname: named ? "새싹 토끼" : "", hasSetNickname: named,
});
console.log(JSON.stringify({ classCode, number: NO, uid }));
process.exit(0);
