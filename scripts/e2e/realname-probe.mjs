// scripts/e2e/realname-probe.mjs — 담임 전용 실명 명단을 «시행일이 지난 상황»으로 돌려 본다(에뮬레이터 전용, run.mjs 다음에).
// 시행일은 화면(policyVersion.js 응답)과 규칙 양쪽을 과거로 바꿔 흉내 낸다. 끝나면 규칙을 원래대로 되돌린다.
import { fillClassCode } from "./_login.mjs";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
const ROOT = new URL("../../", import.meta.url).pathname, BASE = "http://127.0.0.1:5199", OUT = process.env.E2E_OUT || "/tmp/alchan-e2e"; mkdirSync(OUT, { recursive: true });
const FS = (process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080"); process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const admin = createRequire(ROOT + "functions/package.json")("firebase-admin"); admin.initializeApp({ projectId: "inconomysu-class" });
const db = admin.firestore(), RULES = readFileSync(ROOT + "firestore.rules", "utf8");
const putRules = async (content) => { const r = await fetch(`http://${FS}/emulator/v1/projects/inconomysu-class:securityRules`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content }] } }) }); if (!r.ok) throw new Error("규칙 업로드 " + r.status); };
let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const T = (await db.collection("users").where("isAdmin", "==", true).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "") && u.classCode !== "미지정").sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
const S = (await db.collection("users").where("classCode", "==", T.classCode).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => !u.isAdmin).sort((a, b) => a.studentNumber - b.studentNumber);
const NAMES = ["가온누리", "나래솔", "다솜빛", "라온제나"], b = await chromium.launch();
const login = async (teacher, past = true, vp = { width: 1440, height: 900 }) => {
  const p = await (await b.newContext({ locale: "ko-KR", viewport: vp })).newPage(); p.setDefaultTimeout(180000);
  if (past) await p.route(/policyVersion\.js/, async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replaceAll("2027-02-01T00:00:00+09:00", "2026-01-01T00:00:00+09:00") }); });
  await p.goto(BASE + "/login");
  if (teacher) { await p.getByRole("button", { name: "선생님" }).first().click(); await p.getByPlaceholder("이메일을 입력하세요").fill(T.email); await p.getByPlaceholder("비밀번호를 입력하세요").fill("teach1234"); }
  else { await p.getByPlaceholder("예: alchan01").fill("2"); await fillClassCode(p, T.classCode); await p.getByPlaceholder("비밀번호를 입력하세요").fill("pass2222"); }
  await p.getByRole("button", { name: /^로그인/ }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login")); await p.waitForTimeout(3500); return p;
};
const go = async (p, path) => { await p.goto(BASE + path); await p.waitForTimeout(4500); await p.evaluate(() => document.querySelectorAll("[data-welcome-popup]").forEach((e) => e.remove())); };
const reads = (p, uid) => p.evaluate(async (id) => { const m = await import("/src/firebase.js"); try { return (await m.getDoc(m.doc(m.db, "teacherRosters", id))).exists(); } catch (e) { return e.code; } }, uid);
try {
  await putRules(RULES);
  let p = await login(true, false); await go(p, "/admin/students");
  await p.getByTestId("page-head").getByRole("button", { name: "더 보기" }).click(); await p.getByRole("menuitem", { name: "실명 명단" }).click();
  ok(await p.getByText("2027년 2월 1일부터 쓸 수 있어요").isVisible(), "시행일 전에는 안내만 나온다"); await p.context().close();
  await putRules(RULES.replace("timestamp.value(1801407600000)", "timestamp.value(0)"));
  p = await login(true); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await go(p, "/admin/students"); await p.getByTestId("page-head").getByRole("button", { name: "더 보기" }).click(); await p.getByRole("menuitem", { name: "실명 명단" }).click();
  await p.locator("#roster-paste").fill(NAMES.map((n, i) => `${i + 1}\t${n}`).join("\n")); await p.getByRole("button", { name: "번호에 맞춰 채우기" }).click();
  const save = p.getByRole("button", { name: "저장", exact: true });
  ok(await save.isDisabled(), "동의 확인 전에는 저장이 안 눌린다");
  await p.getByText("이름 수집에 동의한 학부모 동의서").click(); await p.screenshot({ path: `${OUT}/roster.png` }); await save.click(); await p.getByText("선생님에게만 보여요").first().waitFor(); await p.waitForTimeout(800);
  const doc = (await db.doc(`teacherRosters/${T.uid}`).get()).data(); ok(S.every((s, i) => doc?.names?.[s.uid] === NAMES[i]), "네 명 이름이 선생님 명단에 저장됐다");
  ok((await p.locator("tbody [data-real-name]").allInnerTexts()).join() === NAMES.join(), "학생 목록에 실명이 번호 순으로 보인다"); await p.screenshot({ path: `${OUT}/students.png` });
  for (const path of ["/admin/money-transfer", "/admin/coupon-transfer", "/admin/permissions"]) { await go(p, path); await p.waitForFunction((n) => document.querySelector("main")?.innerText.includes(n), NAMES[3], { timeout: 30000 }).catch(() => {}); const t = await p.locator("main").innerText(); ok(NAMES.every((n) => t.includes(n)), `${path} 에 실명이 보인다`); if (path.includes("money")) await p.screenshot({ path: `${OUT}/money.png` }); }
  const st = await login(false);
  ok(await reads(st, T.uid) === "permission-denied", "학생이 명단을 직접 읽으면 거부된다");
  for (const path of ["/dashboard/tasks", "/my-items", "/organization-chart", "/personal-board", "/police"]) { await go(st, path); const h = await st.content(); ok(!NAMES.some((n) => h.includes(n)), `학생 ${path} 에 실명이 없다`); }
  const leaked = []; for (const c of await db.listCollections()) { if (c.id === "teacherRosters") continue; for (const d of (await c.get()).docs) if (NAMES.some((n) => JSON.stringify(d.data()).includes(n))) leaked.push(d.ref.path); } ok(leaked.length === 0, `다른 문서로 새지 않았다 [${leaked}]`);
  await db.doc("teacherRosters/oldteacher").set({ classCode: "OTHER", names: { [S[3].uid]: NAMES[3], keep: "남는이" }, consentConfirmed: true });
  await go(p, "/admin/students"); await p.locator("tbody tr").nth(3).locator("button").last().click(); await p.waitForTimeout(500); await p.getByRole("button", { name: /^(확인|삭제|네|예)/ }).last().click(); await p.getByText("1명의 학생이 삭제되었습니다").waitFor();
  const left = (await db.doc(`teacherRosters/${T.uid}`).get()).data().names; ok(!left[S[3].uid] && Object.keys(left).length === 3, "학생을 지우면 명단의 이름도 지워진다");
  const old = (await db.doc("teacherRosters/oldteacher").get()).data().names; ok(!old[S[3].uid] && old.keep === "남는이", "반을 옮긴 학생도 이전 담임 명단에서 지워진다"); await db.doc("teacherRosters/oldteacher").delete();
  ok(!(await p.locator("main").innerText()).includes(NAMES[3]), "지운 학생 이름이 화면에서도 사라졌다");
  await p.getByTestId("page-head").getByRole("button", { name: "더 보기" }).click(); await p.getByRole("menuitem", { name: "실명 명단" }).click(); await p.getByText("이 기기에서는 실명 숨기기").click(); await p.waitForTimeout(500);
  ok(await p.locator("#roster-paste").count() === 0 && !(await p.content()).includes(NAMES[0]), "숨기면 명단 창에도 실명이 안 뜬다"); await p.screenshot({ path: `${OUT}/hidden.png` });
  ok(errs.length === 0, `화면 오류 ${errs.length} ${errs[0] || ""}`);
} finally { await putRules(RULES); await b.close(); }
console.log(bad ? `REALNAME PROBE FAIL ${bad}` : "REALNAME PROBE PASS"); process.exit(bad ? 1 : 0);
