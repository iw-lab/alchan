// scripts/e2e/delete-probe.mjs — 학생 삭제·선생님 본인 탈퇴가 «로그인 계정 + users 문서 + 하위 기록»을 전부 지우는지(에뮬레이터 전용).
// 먼저 run.mjs 로 교사 1·학생 4 를 만든다. 실행: node scripts/e2e/delete-probe.mjs [--base http://127.0.0.1:5199]
import { fillClassCode } from "./_login.mjs";
import { createRequire } from "node:module";
const ROOT = new URL("../../", import.meta.url).pathname;
const i = process.argv.indexOf("--base"), BASE = i < 0 ? "http://127.0.0.1:5199" : process.argv[i + 1];
if (!/127\.0\.0\.1|localhost/.test(BASE)) throw new Error("에뮬레이터 앱에서만 돈다");
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080"; process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const admin = createRequire(ROOT + "functions/package.json")("firebase-admin");
admin.initializeApp({ projectId: "inconomysu-class" });
const db = admin.firestore(), users = db.collection("users");
let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const T = (await users.where("isAdmin", "==", true).get()).docs.map((d) => ({ uid: d.id, ...d.data() }))
  .filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "") && u.classCode && u.classCode !== "미지정").sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
const S = (await users.where("classCode", "==", T.classCode).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => !u.isAdmin).sort((a, b) => a.studentNumber - b.studentNumber);
if (S.length !== 4) throw new Error(`학생 4명이 필요하다(지금 ${S.length}) — run.mjs 를 다시 돌린다`);
for (const s of S) for (const c of ["transactions", "inventory", "아무이름"]) await users.doc(s.uid).collection(c).doc("probe").set({ a: 1 });
const outsider = await admin.auth().createUser({ email: `out${Date.now()}@zzz.alchan`, password: "pass9999" });
await users.doc(outsider.uid).set({ name: "남의 반", classCode: "ZZZ999", isAdmin: false });
const gone = async (s, who) => {
  const a = await admin.auth().getUser(s.uid).then(() => true, () => false);
  const d = (await users.doc(s.uid).get()).exists, subs = (await users.doc(s.uid).listCollections()).map((c) => c.id);
  ok(!a && !d && subs.length === 0, `${who}: 로그인계정 ${a ? "남음" : "없음"} · 문서 ${d ? "남음" : "없음"} · 하위기록 [${subs}]`);
};
const alive = async (uid) => (await admin.auth().getUser(uid).then(() => true, () => false)) && (await users.doc(uid).get()).exists;
const b = await chromium.launch();
const login = async (teacher, id, pw) => {
  const p = await (await b.newContext({ locale: "ko-KR", viewport: { width: 1440, height: 900 } })).newPage(); p.setDefaultTimeout(60000);
  await p.goto(BASE + "/login");
  if (teacher) { await p.getByRole("button", { name: "선생님" }).first().click(); await p.getByPlaceholder("이메일을 입력하세요").fill(id); }
  else { await p.getByPlaceholder("예: alchan01").fill(id); await fillClassCode(p, T.classCode); }
  await p.getByPlaceholder("비밀번호를 입력하세요").fill(pw); await p.getByRole("button", { name: /^로그인/ }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login")); await p.waitForTimeout(4000); return p;
};
const call = (p, data) => p.evaluate(async (d) => { const m = await import("/src/firebase.js"); const { httpsCallable } = await import("/node_modules/.vite/deps/firebase_functions.js"); try { return (await httpsCallable(m.functions, "deleteAccounts")(d)).data; } catch (e) { return { error: e.code }; } }, data);
const st = await login(false, "2", "pass2222");
ok((await call(st, { targetUids: [S[2].uid] })).error === "functions/permission-denied" && await alive(S[2].uid), "학생은 친구를 못 지운다");
const p = await login(true, T.email, "teach1234");
const r = await call(p, { targetUids: [outsider.uid, T.uid] });
ok(r.failed?.length === 2 && await alive(outsider.uid) && await alive(T.uid), "선생님은 남의 반 학생·자기 자신을 못 지운다");
await db.collection("classes").doc(T.classCode).set({ studentCount: 99 }, { merge: true }); // 틀린 수에서 시작해도 다시 세어 맞춘다
const before = (await db.collection("classes").doc(T.classCode).get()).data()?.studentCount;
await p.goto(BASE + "/admin/students"); await p.waitForTimeout(4000);
await p.evaluate(() => document.querySelectorAll("[data-welcome-popup]").forEach((e) => e.remove()));
const row = (n) => p.locator("tbody tr").filter({ hasText: S[n].name.replace(/^\d+번\s*/, "") });
const confirm = async () => { await p.waitForTimeout(500); await p.getByRole("button", { name: /^(확인|삭제|네|예)/ }).last().click(); };
await row(0).locator("button").last().click(); await confirm(); await p.getByText("1명의 학생이 삭제되었습니다").waitFor(); await gone(S[0], "화면 개별 삭제");
for (const n of [2, 3]) await row(n).locator("input[type=checkbox]").check();
await p.getByRole("button", { name: /삭제/ }).first().click(); await confirm(); await p.getByText("2명의 학생이 삭제되었습니다").waitFor();
await gone(S[2], "화면 일괄 삭제 ①"); await gone(S[3], "화면 일괄 삭제 ②");
const after = (await db.collection("classes").doc(T.classCode).get()).data()?.studentCount;
ok(after === 1, `학급 인원 수 ${before} → ${after}`);
ok(await alive(S[1].uid), "안 고른 학생은 그대로다");
ok((await call(st, { self: true })).error === "functions/permission-denied" && await alive(S[1].uid), "학생은 스스로 못 지운다(하루 한도 되돌리기 차단)");
await users.doc(T.uid).collection("inventory").doc("probe").set({ a: 1 });
await p.goto(BASE + "/my-profile"); await p.waitForTimeout(4000); await p.evaluate(() => document.querySelectorAll("[data-welcome-popup]").forEach((e) => e.remove()));
await p.getByRole("button", { name: /계정 삭제/ }).first().click(); await p.getByPlaceholder("계정삭제").fill("계정삭제"); await p.getByPlaceholder("비밀번호 확인").fill("teach1234");
await p.getByRole("button", { name: "삭제", exact: true }).click(); await p.waitForURL(/login/).catch(() => {}); await p.waitForTimeout(2000); await gone(T, "선생님 본인 탈퇴");
await admin.auth().deleteUser(outsider.uid); await users.doc(outsider.uid).delete(); await b.close();
console.log(bad ? `DELETE PROBE FAIL ${bad}` : "DELETE PROBE PASS"); process.exit(bad ? 1 : 0);
