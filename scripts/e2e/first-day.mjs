// scripts/e2e/first-day.mjs — «오늘 처음 온 학생»이 처음부터 끝까지: 로그인 → 별명 → 직업 신청 → (승인) → 할일 내기
//   → (승인하고 되돌리기) → 상점 → 은행 대출 보기 → 게시판 글쓰기. 화면을 실제로 누르고, 결과는 에뮬레이터 문서로 확인한다.
//   실행: NEWCOMER_NO=28 node scripts/e2e/seed-newcomer.mjs && NEWCOMER_NO=28 node scripts/e2e/first-day.mjs [--width=360] [--out=폴더]
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { loginStudentPage, loginTeacherPage } from "./_login.mjs";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
if (!/^127\.0\.0\.1|^localhost/.test(process.env.FIRESTORE_EMULATOR_HOST)) throw new Error("에뮬레이터에서만 돌린다");
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = process.env.E2E_BASE || "http://127.0.0.1:5199", NO = process.env.NEWCOMER_NO || "27", W = Number(arg("width", "360")), OUT = arg("out", "/tmp/alchan-first-day");
mkdirSync(OUT, { recursive: true });
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");
admin.initializeApp({ projectId: process.env.E2E_PROJECT || "inconomysu-class" });
const db = admin.firestore();
const users = (await db.collection("users").get()).docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
const T = users.filter((u) => u.isAdmin && /^teacher\d+@e2e\.test$/.test(u.email || "")).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
const me = users.find((u) => u.classCode === T.classCode && String(u.studentNumber) === NO);
const doc = async () => (await me.ref.get()).data();
let bad = 0, n = 0;
const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const until = async (f, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 700)); } return null; };
const mine = async (col, key = "studentId") => (await db.collection(col).where(key, "==", me.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const b = await chromium.launch(); const errs = [];
const open = async (who, width, height) => { const c = await b.newContext({ locale: "ko-KR", viewport: { width, height } }); await c.route(/recaptcha|content-firebaseappcheck|firebaseappcheck\.googleapis/, (r) => r.abort()); /* run.mjs 와 같다 — App Check 만 운영 서버로 나간다 */ await c.addInitScript(() => { addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = ".firebase-emulator-warning{display:none!important}"; document.head.appendChild(s); }); }); const p = await c.newPage(); p.setDefaultTimeout(60000);
  p.on("pageerror", (e) => errs.push(`${who} ${e.message}`)); p.on("console", (m) => { if (m.type() === "error" && !/appcheck|app-check|recaptcha|ERR_NETWORK|Could not reach Cloud Firestore|fonts\.g|favicon/i.test(`${m.text()} ${m.location().url}`)) errs.push(`${who} ${m.text().slice(0, 200)}`); }); return p; };
const settle = async (p) => { await p.waitForFunction(() => document.querySelector("main") && !/로딩 중|불러오는 중/.test(document.body.innerText), null, { timeout: 120000 }); await p.waitForTimeout(3000); };
const shot = (p, name) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` });
const s = await open("학생", W, W < 768 ? 740 : 800), t = await open("선생님", 1280, 800);
const inView = (loc, p) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 0; }).catch(() => false);
const closeDaily = async () => { const x = s.getByRole("button", { name: /^(받기! 🎉|확인했어요( ✓)?|나중에)$/ }).first(); for (let i = 0; i < 4; i++) { if (await x.isVisible().catch(() => false)) { await x.click(); await s.waitForTimeout(2500); } else await s.waitForTimeout(700); } };

await loginStudentPage(s, BASE, { number: NO, classCode: T.classCode, password: `pass${NO}${NO}` });
await settle(s); await shot(s, "로그인");
await s.getByRole("button", { name: "이걸로 할래요" }).first().waitFor(); await s.waitForTimeout(1200); await s.getByRole("button", { name: new RegExp(`${NO}번 `) }).first().click(); await shot(s, "별명");
ok((await s.getByRole("dialog").count()) <= 1, "저절로 뜬 창은 한 번에 하나");
await s.getByRole("button", { name: "이걸로 할래요" }).first().click();
ok(await until(async () => (await doc()).hasSetNickname), "별명을 정했다"); await s.waitForTimeout(3000); await closeDaily();
await s.getByTestId("job-start-guide").waitFor(); await shot(s, "첫화면");
ok(await inView(s.getByTestId("job-start-go"), s), "«직업 고르러 가기»가 스크롤 없이 보인다");
let taps = 0; const tap = async (l) => { await l.click(); taps++; };
await tap(s.getByTestId("job-start-go")); await s.getByTestId("job-picker").waitFor(); ok(taps <= 2, `첫 화면 → 직업 고르기 ${taps}번`);
await s.waitForTimeout(800); await shot(s, "직업고르기");
const jobs = (await db.collection("jobs").where("classCode", "==", T.classCode).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const job = jobs.find((j) => !j.appointedOnly && j.active !== false && (j.tasks || []).some((x) => x.requiresApproval));
await tap(s.getByRole("checkbox").filter({ has: s.getByText(job.title, { exact: true }) }).first());
await tap(s.getByTestId("job-submit"));
const ap = await until(async () => (await mine("jobApplications")).find((a) => a.status === "pending") || (await mine("jobApplications", "userId")).find((a) => a.status === "pending"));
ok(!!ap && taps <= 4, `직업 신청까지 ${taps}번 눌렀다`);
await settle(s); await s.getByText("신청한 직업 보기").waitFor(); await shot(s, "승인기다림"); ok(true, "«승인을 기다리고 있어요»로 바뀌었다");

await loginTeacherPage(t, BASE, { email: T.email, password: "teach1234" }); await settle(t);
await t.goto(`${BASE}/admin/job-approvals`); await settle(t); await shot(t, "선생님-직업승인");
await t.locator("div").filter({ hasText: job.title }).filter({ has: t.getByRole("button", { name: /허가|승인/ }) }).last().getByRole("button", { name: /허가|승인/ }).first().click();
const cb = t.getByTestId("confirm-host").getByRole("button").filter({ hasNotText: /취소/ }).last(); if (await cb.isVisible().catch(() => false)) await cb.click();
ok(await until(async () => ((await doc()).selectedJobIds || []).includes(job.id)), "선생님이 직업을 승인했다");

await s.goto(`${BASE}/dashboard/tasks`); await settle(s); await closeDaily();
const row = s.getByTestId("task-row").first(); ok(await inView(row, s), "첫 할일이 첫 화면 안에 보인다"); await shot(s, "할일");
await row.getByRole("button").first().click(); await s.getByRole("dialog", { name: "무엇을 받을까요?" }).waitFor(); await s.waitForTimeout(700); await shot(s, "무엇을받을까요");
await s.getByRole("dialog", { name: "무엇을 받을까요?" }).getByRole("button", { name: "현금 받기" }).click();
const said = s.getByText("확인을 부탁했어요. 선생님이 확인하면 보상이 들어와요.").first().waitFor({ timeout: 60000 }).then(() => true, () => false); // 끝난 말은 곧 사라진다 — 누른 때부터 지켜본다
const pend = await until(async () => (await mine("pendingApprovals")).find((a) => a.status === "pending")); ok(!!pend, "할일을 냈다(승인 대기)");
ok(await said, "끝난 말이 새 글이다");

const c0 = (await doc()).cash;
await t.goto(`${BASE}/dashboard/tasks`); await settle(t); await t.getByTestId("approvals-open").waitFor(); ok((await t.getByTestId("approval-line").count()) === 0, "선생님 첫 화면은 건수만 센다(목록은 누를 때 읽는다)"); await t.getByTestId("approvals-open").click(); await t.getByTestId("approval-line").first().waitFor();
ok(await inView(t.getByTestId("approval-line").first(), t), "선생님 첫 화면에 승인 대기 첫 건이 보인다"); await shot(t, "선생님-첫화면");
await t.goto(`${BASE}/admin/approvals`); await settle(t);
const card = t.locator("div").filter({ hasText: pend.taskName }).filter({ has: t.getByRole("button", { name: /^승인$/ }) }).last(); await card.getByRole("button", { name: /^승인$/ }).click();
ok(await until(async () => (await doc()).cash === c0 + pend.rewardAmount), `승인 → 현금 +${pend.rewardAmount}`);
await t.getByTestId(`undo-approval-${pend.id}`).waitFor(); await t.waitForTimeout(600); await shot(t, "선생님-되돌리기줄");
await t.getByTestId(`undo-approval-${pend.id}`).click(); await t.waitForTimeout(600); await shot(t, "선생님-되돌릴까요");
await t.getByTestId("confirm-host").getByRole("button", { name: "되돌리기" }).click();
ok(await until(async () => (await doc()).cash === c0), "되돌리기 → 현금이 처음으로");
ok((await db.doc(`pendingApprovals/${pend.id}`).get()).data().status === "undone", "승인 문서가 undone");

await s.goto(`${BASE}/item-shop`); await settle(s); await shot(s, "상점");
ok(!/잔액 부족/.test(await s.locator("main").innerText()), "상점에 «잔액 부족»이 없다");
await s.goto(`${BASE}/banking`); await settle(s);
const loan = s.getByRole("button", { name: /^대출/ }).first(); if (await loan.isVisible().catch(() => false)) { await loan.click(); await s.waitForTimeout(1500); }
await s.getByText("빌릴 수 있는 상품").first().scrollIntoViewIfNeeded(); await shot(s, "대출");
ok((await s.getByRole("button", { name: "빌리기" }).count()) > 0, "대출 단추는 «빌리기»");
await s.goto(`${BASE}/learning-board`); await settle(s);
const board = (await db.collection(`classes/${T.classCode}/learningBoards`).get()).docs.map((d) => ({ id: d.id, ...d.data() })).find((x) => !x.isHidden);
await s.goto(`${BASE}/learning-board?board=${board.id}`); await settle(s);
await s.getByRole("button", { name: "글쓰기" }).first().click(); await s.waitForTimeout(800);
await s.getByPlaceholder(/제목/).first().fill("오늘"); await s.locator("textarea").first().fill("처음 쓰는 글이에요. 반가워요!"); await shot(s, "글쓰기");
await s.getByRole("button", { name: "게시하기" }).click();
await s.getByText("처음 쓰는 글이에요").first().waitFor(); await s.waitForTimeout(800); await shot(s, "게시판"); ok(true, "게시판에 글을 썼다");
ok(errs.length === 0, `콘솔 오류 ${errs.length}${errs.length ? ` · ${errs.slice(0, 4).join(" | ")}` : ""}`);
await b.close(); console.log(bad ? `FIRST-DAY FAIL ${bad}` : "FIRST-DAY PASS"); process.exit(bad ? 1 : 0);
