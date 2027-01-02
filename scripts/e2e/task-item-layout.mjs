// scripts/e2e/task-item-layout.mjs — 할일 카드가 실제 화면에서 읽히나(taskItemLayout).
//   선생님 1280 에서 이름 칸이 0px 까지 눌려 안 보이던 것을 고친 자리다. 글자 시험으로는 못 잡아 폭을 잰다.
//   실행: node scripts/e2e/task-item-layout.mjs   (run.mjs 로 학급이 있어야 한다 · 시험용 공통 할일을 넣었다 지운다)
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { loginStudentPage, loginTeacherPage } from "./_login.mjs";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
if (!/^127\.0\.0\.1|^localhost/.test(process.env.FIRESTORE_EMULATOR_HOST)) throw new Error("에뮬레이터에서만 돌린다");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:5199";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
admin.initializeApp({ projectId: process.env.E2E_PROJECT || "inconomysu-class" });
const db = admin.firestore();
const T = (await db.collection("users").where("isAdmin", "==", true).get()).docs.map((d) => d.data())
  .filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "")).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
if (!T) throw new Error("e2e 학급이 없다 — run.mjs 를 먼저");
const now = admin.firestore.Timestamp.now();
const NAMES = ["아침 독서 20분 하고 독서록 쓰기", "칠판 지우기", "쉬는 시간에 우리 반 책상 줄 맞추고 의자 넣기까지 끝내기"];
const refs = NAMES.map((_, i) => db.doc(`commonTasks/layout_probe_${i}`));
await Promise.all(refs.map((r, i) => r.set({ name: NAMES[i], classCode: T.classCode, reward: 0, maxClicks: 5, createdAt: now, updatedAt: now })));

const fails = [];
const check = (ok, msg) => { console.log(ok ? "✅" : "❌", msg); if (!ok) fails.push(msg); };
const b = await chromium.launch({ headless: true });
const measure = async (login, sizes) => {
  const ctx = await b.newContext({ locale: "ko-KR", viewport: { width: 1280, height: 800 } });
  await ctx.route(/recaptcha|content-firebaseappcheck|firebaseappcheck\.googleapis/, (r) => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  await login(p);
  await p.getByTestId("task-row").first().waitFor();
  for (const s of sizes) {
    await p.setViewportSize({ width: s.w, height: s.h }); await p.waitForTimeout(600);
    const rows = await p.evaluate(() => [...document.querySelectorAll('[data-testid="task-row"]')].map((r) => { const l = r.querySelector('[data-testid="task-row-label"]'); return { name: l.textContent, w: Math.round(l.getBoundingClientRect().width), h: Math.round(r.getBoundingClientRect().height), cut: l.scrollHeight > l.clientHeight + 1 }; }));
    s.run(rows);
  }
  await ctx.close();
};
try {
  await measure((p) => loginTeacherPage(p, BASE, { email: T.email, password: "teach1234" }), [1280, 1024, 768, 360].map((w) => ({ w, h: 800, run: (rows) => {
    const min = Math.min(...rows.map((r) => r.w));
    check(rows.length > 0 && min >= 120, `선생님 ${w}: 할일 ${rows.length}개, 가장 좁은 이름 칸 ${min}px (120px 이상)`);
    check(NAMES.every((n) => rows.some((r) => r.name === n)), `선생님 ${w}: 이름이 그대로 나온다`);
    if (w === 1280) check(!rows.some((r) => r.cut), "선생님 1280: 두 줄 안에 다 보인다");
  } })));
  await measure((p) => loginStudentPage(p, BASE, { number: 2, classCode: T.classCode, password: "pass2222" }), [{ w: 360, h: 740, run: (rows) => {
    const one = rows.filter((r) => r.name === NAMES[1]);
    check(one.length > 0 && one.every((r) => r.h <= 84), `학생 360: 한 줄 이름 카드 높이 ${one.map((r) => r.h)}px (84px 이하)`);
  } }]);
} finally { await Promise.all(refs.map((r) => r.delete())); await b.close(); }
console.log(fails.length ? `TASK ITEM LAYOUT FAIL ${fails.length}` : "TASK ITEM LAYOUT PASS");
process.exit(fails.length ? 1 : 0);
