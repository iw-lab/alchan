// scripts/e2e/run.mjs — 에뮬레이터 위에서 «교사 가입 → 앱 관리자 승인 → 학생 생성 → 화면 순회 + 기능별 실조작»
// 실행 순서는 scripts/e2e/README.md. 개발 모드(vite dev)는 에뮬레이터에 붙으므로 운영 데이터에 닿지 않는다.
//
//   E2E_BASE=http://127.0.0.1:5199 node scripts/e2e/run.mjs [--visit] [--only=board,wall,...] [--shots]
//
// 판정: 화면마다 console.error · pageerror · 4xx/5xx 응답 · «권한» 오류 문구를 모으고,
//       시나리오마다 Firestore 를 직접 읽어 «화면이 한 일»이 실제로 저장됐는지 대조한다.
//       하나라도 어긋나면 종료코드 1, 전부 맞으면 «E2E PASS» 와 함께 0.
import { fillClassCode } from "./_login.mjs";
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:5199";
const SHOTS = process.argv.includes("--shots");
const VISIT = process.argv.includes("--visit");
// 기계가 붐비면(다른 작업 여럿) 15초 제한에 앱과 상관없이 첫 단계가 죽고 뒤가 줄줄이 실패한다 — 기다림만 늘린다.
const SLOW = Number(process.env.E2E_SLOW) || 1;
const OUT = process.env.E2E_OUT || "/tmp/alchan-e2e";
mkdirSync(OUT, { recursive: true });

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
const rcPath = new URL("../../.firebaserc", import.meta.url);
const PROJECT = existsSync(rcPath) ? JSON.parse(readFileSync(rcPath, "utf8")).projects.default : "inconomysu-class";
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
const fdb = admin.firestore();

const SUPER = { email: "super@e2e.test", password: "super1234" };
const RUN = Date.now() % 100000;
const TEACHER = { name: "김교사", email: `teacher${RUN}@e2e.test`, password: "teach1234" };

// ── 수집기 ───────────────────────────────────────────────────────────
const findings = [];
const IGNORE = [
  /recaptcha|appcheck|app-check|AppCheck/i, // 개발 모드 App Check 디버그 토큰 교환(운영 백엔드) — 에뮬레이터는 강제 안 함
  /fonts\.(googleapis|gstatic)/i,
  /Download the React DevTools/i,
  /favicon/i,
  /youtube|ytimg|googlevideo/i,
  /firebasestorage|storage\.googleapis/i, // Storage 는 에뮬레이터 밖(운영) — 판정 제외
];
let currentStep = "boot";
// 퍼징처럼 «거부가 정답»인 구간 — 그동안의 4xx 응답(과 그 콘솔 줄)은 결함이 아니다. 5xx·페이지 오류는 그대로 잡는다.
let expectRejections = false;
const safePath = (page) => { try { return new URL(page.url()).pathname; } catch { return "?"; } };
function attach(page, who) {
  const push = (type, text, extra = {}) => {
    if (IGNORE.some((re) => re.test(text) || re.test(extra.url || ""))) return;
    if (expectRejections && ((type === "http" && /^4\d\d /.test(text)) || (type === "console.error" && /status of 4\d\d/.test(text)))) return;
    findings.push({ who, step: currentStep, path: safePath(page), type, text: String(text).slice(0, 500), ...extra });
  };
  page.on("console", (m) => { if (m.type() === "error") push("console.error", m.text(), { url: m.location()?.url || "" }); });
  page.on("pageerror", (e) => push("pageerror", e.message, { stack: (e.stack || "").split("\n").slice(0, 3).join(" | ") }));
  page.on("response", (r) => {
    const u = r.url();
    if (r.status() >= 400 && /127\.0\.0\.1|localhost/.test(u)) push("http", `${r.status()} ${r.request().method()} ${u.replace(/\?.*/, "")}`, { url: u });
  });
  page.on("dialog", (d) => { push("native-dialog", d.message()); d.dismiss().catch(() => {}); });
  // 진행 중인 CF 호출 — 화면을 떠나기 전에 응답을 기다린다(사람도 결과를 보고 넘어간다).
  // 안 기다리면 page.goto 가 fetch 를 끊고, SDK 는 그걸 «internal» 로 보고한다(하네스가 만든 가짜 오류).
  page._inflightCalls = new Set();
  const isCall = (r) => /:5001\//.test(r.url()) && r.method() === "POST";
  page.on("request", (r) => { if (isCall(r)) page._inflightCalls.add(r); });
  page.on("requestfinished", (r) => page._inflightCalls.delete(r));
  page.on("requestfailed", (r) => page._inflightCalls.delete(r));
}
const fail = (msg) => { throw new Error(msg); };
const expect = (cond, msg) => { if (!cond) fail(msg); };

const browser = await chromium.launch({ headless: true, args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
const SESSIONS = [];
async function newSession(who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  await ctx.route(/recaptcha|content-firebaseappcheck|firebaseappcheck\.googleapis/, (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000 * SLOW);
  attach(page, who);
  await closeLatePopups(page);
  const sess = { ctx, page, who };
  SESSIONS.push(sess);
  return sess;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 첫 로그인 팝업(환영·별명·출석·앱 설치·경제 이벤트). 바쁜 기계에서는 한참 뒤(글을 쓰는 중)에 떠서 단추를 가린다.
// 팝업끼리 겹치면 아래 것은 «보이지만 못 누르는» 상태라, 마우스 대신 DOM 클릭으로 닫는다.
const POPUP_BTNS = [/^오늘은 닫기$/, /^나중에$/, /^확인했어요( ✓)?$/, /^받기! 🎉$/]; // 출석은 «받기»로 실제 지급(claimDailyReward)까지 지나간다
const domClick = (loc) => loc.evaluate((e) => e.click(), null, { timeout: 3000 }).catch(() => {});
async function pickNickname(page, btn) {
  await domClick(page.locator("div.grid.grid-cols-1.gap-2 > button").first());
  await sleep(300);
  await domClick(btn);
  await btn.waitFor({ state: "hidden", timeout: 10000 * SLOW }).catch(() => {});
}
async function closeLatePopups(page) {
  const nick = page.getByRole("button", { name: "이걸로 할래요" });
  await page.addLocatorHandler(nick, (b) => pickNickname(page, b), { noWaitAfter: true });
  for (const name of POPUP_BTNS) await page.addLocatorHandler(page.getByRole("button", { name }).first(), domClick, { noWaitAfter: true });
}
// Firestore WebChannel 이 늘 열려 있어 networkidle 은 오지 않는다 — DOM 준비 + 로딩 문구가 사라질 때까지만 본다.
async function settle(page, ms = 700) {
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  for (let i = 0; i < 20 * SLOW; i++) {
    const busy = await page.evaluate(() => /로딩 중|불러오는 중|Loading\.\.\./.test(document.body?.innerText || "")).catch(() => false);
    if (!busy) break;
    await sleep(250);
  }
  await sleep(ms);
}
async function waitFor(fn, { timeout = 10000 * SLOW, every = 300, msg = "조건 시간 초과" } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await fn();
    if (v) return v;
    await sleep(every);
  }
  fail(`${msg} (${timeout}ms)`);
}
async function confirmModal(page) {
  const host = page.getByTestId("confirm-host");
  await host.waitFor({ timeout: 6000 * SLOW });
  await sleep(700); // ARM_DELAY — 열리자마자 누르는 클릭은 무시된다
  await host.getByRole("button").filter({ hasNotText: /취소/ }).last().click();
}
async function dismissPopups(page) {
  for (let i = 0; i < 6; i++) {
    const nick = page.getByRole("button", { name: "이걸로 할래요" });
    if (await nick.isVisible().catch(() => false)) { await pickNickname(page, nick); continue; }
    let hit = false;
    for (const name of POPUP_BTNS) {
      const btn = page.getByRole("button", { name }).first();
      if (await btn.isVisible().catch(() => false)) { await domClick(btn); hit = true; }
    }
    if (hit || i === 0) { await sleep(900); continue; } // 출석 팝업은 0.5초 늦게 뜬다
    break;
  }
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: `${OUT}/${name}.png` }).catch(() => {}); }
async function drainCalls(page, timeout = 15000 * SLOW) {
  const t0 = Date.now();
  while (page._inflightCalls?.size && Date.now() - t0 < timeout) await sleep(100);
}
async function go(s, path) { await drainCalls(s.page); await s.page.goto(`${BASE}${path}`); await settle(s.page); await dismissPopups(s.page); }

async function loginEmail(s, email, password) {
  const page = s.page;
  await page.goto(`${BASE}/login`);
  await page.getByRole("button", { name: "선생님" }).first().click();
  await page.getByPlaceholder("이메일을 입력하세요").fill(email);
  await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
  await page.getByRole("button", { name: /^로그인/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 * SLOW });
  await settle(page);
  await dismissPopups(page);
}
async function loginStudent(s, id, classCode, password) {
  const page = s.page;
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder("예: alchan01").fill(id);
  await fillClassCode(page, classCode || "");
  await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
  await page.getByRole("button", { name: /^로그인/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 * SLOW });
  await settle(page);
  await dismissPopups(page);
}

export const ROUTES_COMMON = [
  "/dashboard/tasks", "/my-assets", "/my-profile", "/coupon-goal", "/learning-sites",
  "/item-shop", "/my-items", "/item-market", "/personal-shop", "/group-purchase", "/avatar-shop",
  "/banking", "/stock-trading", "/auction", "/real-estate", "/kkamji",
  "/national-tax", "/national-assembly", "/court", "/police", "/organization-chart",
  "/learning-board", "/personal-board", "/learning-board/music-request",
];
export const ROUTES_ADMIN = [
  "/plaza", "/admin/app-settings", "/admin/job-settings", "/admin/class-members", "/admin/coupon-transfer",
  "/admin/money-transfer", "/admin/approvals", "/admin/permissions", "/admin/activity-log",
  "/admin/items", "/admin/learning-apps", "/admin/economic-events", "/admin/students",
];
export const ROUTES_SUPER = ["/super-admin", "/super-admin/avatar-seed"];
const EXPECTED_REDIRECT = { "/admin/items": "/item-shop" };

async function visitAll(s, routes) {
  const rows = [];
  for (const r of routes) {
    currentStep = `visit ${r}`;
    const t0 = Date.now();
    await go(s, r);
    const info = await s.page.evaluate(() => ({ path: location.pathname, text: document.body.innerText.slice(0, 20000), h: document.scrollingElement.scrollHeight, buttons: document.querySelectorAll("button").length }));
    rows.push({ r, ms: Date.now() - t0, landed: info.path, h: info.h, buttons: info.buttons });
    const perm = info.text.match(/.{0,60}(권한이 없|Missing or insufficient permissions|permission-denied).{0,60}/i);
    if (perm) findings.push({ who: s.who, step: currentStep, path: info.path, type: "ui-permission-text", text: perm[0] });
    const err = info.text.match(/.{0,60}(문제가 발생했습니다|Something went wrong|오류가 발생했습니다).{0,80}/);
    if (err) findings.push({ who: s.who, step: currentStep, path: info.path, type: "ui-error-text", text: err[0] });
    if (info.path !== r && EXPECTED_REDIRECT[r] !== info.path) findings.push({ who: s.who, step: currentStep, path: info.path, type: "redirect", text: `${r} → ${info.path}` });
    await shot(s.page, `${s.who}-${r.replace(/\//g, "_")}`);
  }
  return rows;
}

const only = (process.argv.find((a) => a.startsWith("--only="))?.slice(7) || "").split(",").filter(Boolean);
const want = (k) => !only.length || only.includes(k);
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], notes: [] };
const note = (k, v) => report.notes.push({ k, v });
const step = async (name, fn) => {
  currentStep = name;
  const t0 = Date.now();
  try { const v = await fn(); report.steps.push({ name, ok: true, ms: Date.now() - t0 }); return v; }
  catch (e) {
    for (const ss of SESSIONS) await ss.page.screenshot({ path: `${OUT}/FAIL-${name.replace(/[^\w가-힣]+/g, "_")}-${ss.who}.png` }).catch(() => {});
    report.steps.push({ name, ok: false, ms: Date.now() - t0, error: String(e.message || e).slice(0, 600) });
    findings.push({ who: "runner", step: name, type: "step-failed", text: String(e.message || e).slice(0, 500) });
    return null;
  }
};
const userDoc = async (uid) => (await fdb.doc(`users/${uid}`).get()).data() || {};

// 위조 쓰기(rules 거부 확인)는 앱 SDK 가 아니라 **학생 ID 토큰 + Firestore REST** 로 보낸다.
//   앱 페이지에서 SDK 로 거부될 쓰기를 연달아 보내면 에뮬레이터 응답에 버전이 빠져 SDK 가
//   «INTERNAL ASSERTION FAILED (ID: c050)» 로 멈추고 그 페이지가 10분 넘게 굳었다(2026-10-14 전체 실행).
//   rules 판정은 경로와 무관하게 같다 — 시험이 앱 상태를 흔들지 않게 분리한다.
const FS_DB = "projects/inconomysu-class/databases/(default)";
const restVal = (v) => (typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "boolean" ? { booleanValue: v } : v === null ? { nullValue: null } : { stringValue: String(v) });
async function forge(sess, docPath, data, inc = {}) {
  const tk = await sess.page.evaluate(async () => (await import("/src/firebase.js")).auth.currentUser.getIdToken());
  const fields = {};
  const mask = [];
  for (const [k, v] of Object.entries(data)) {
    const parts = k.split(".");
    mask.push(parts.map((p) => (/^[A-Za-z_][A-Za-z_0-9]*$/.test(p) ? p : "`" + p + "`")).join("."));
    let cur = fields;
    for (const p of parts.slice(0, -1)) { cur[p] ??= { mapValue: { fields: {} } }; cur = cur[p].mapValue.fields; }
    cur[parts.at(-1)] = restVal(v);
  }
  const write = { update: { name: `${FS_DB}/documents/${docPath}`, fields }, updateMask: { fieldPaths: mask }, currentDocument: { exists: true } };
  const incs = Object.entries(inc);
  if (incs.length) write.updateTransforms = incs.map(([k, n]) => ({ fieldPath: k, increment: restVal(n) }));
  const r = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/${FS_DB}/documents:commit`, {
    method: "POST", headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" }, body: JSON.stringify({ writes: [write] }),
  });
  if (r.ok) return "ALLOWED";
  const j = await r.json().catch(() => ({}));
  return j.error?.status === "PERMISSION_DENIED" ? "permission-denied" : `http-${r.status}:${j.error?.status || ""}`;
}

// ══ 준비: 교사 가입 → 승인 → 학생 4명 ═════════════════════════════════
const st = { classCode: null, students: [] };
const T = await newSession("teacher");
const SA = await newSession("super");

await step("teacher-register(UI)", async () => {
  const p = T.page;
  await p.goto(`${BASE}/login`);
  await p.getByRole("button", { name: "선생님" }).first().click();
  await p.getByRole("button", { name: /선생님 계정 만들기/ }).click();
  await p.getByPlaceholder("예: 김알찬").fill(TEACHER.name);
  await p.getByPlaceholder("예: teacher@school.com").fill(TEACHER.email);
  await p.getByPlaceholder("6자 이상").fill(TEACHER.password);
  await p.getByPlaceholder("재입력").fill(TEACHER.password);
  await p.locator('form button[type="submit"]').click();
  await p.getByText(/가입 완료/).waitFor({ timeout: 15000 * SLOW });
});
await step("super-approve(UI)", async () => {
  await loginEmail(SA, SUPER.email, SUPER.password);
  const p = SA.page;
  await go(SA, "/super-admin");
  await p.getByRole("button", { name: /^승인 대기/ }).first().click();
  await settle(p);
  const card = p.locator("div").filter({ hasText: TEACHER.email }).filter({ has: p.getByRole("button", { name: /^승인$/ }) }).last();
  await card.waitFor({ timeout: 10000 * SLOW });
  await card.getByRole("button", { name: /^승인$/ }).click();
  await confirmModal(p);
  const d = await waitFor(async () => {
    const s = await fdb.collection("users").where("email", "==", TEACHER.email).get();
    const x = s.docs[0]?.data();
    return x?.isApproved && x.classCode && x.classCode !== "미지정" ? { ...x, uid: s.docs[0].id } : null;
  }, { timeout: 15000 * SLOW, msg: "승인 후 학급코드 발급" });
  st.classCode = d.classCode; st.teacherUid = d.uid;
  // 승인 화면은 user 문서 → classes 문서 → 기본값(직업·상점…) 순서로 쓴다 — 마지막 것까지 기다린다
  await waitFor(async () => (await fdb.doc(`bankingSettings/${st.classCode}`).get()).exists, { timeout: 20000 * SLOW, msg: "학급 기본값 시딩" });
  const cls = await fdb.doc(`classes/${st.classCode}`).get();
  const jobs = await fdb.collection("jobs").where("classCode", "==", st.classCode).get();
  const items = await fdb.collection("storeItems").where("classCode", "==", st.classCode).get();
  note("seeded", { class: cls.exists, jobs: jobs.size, storeItems: items.size });
  expect(cls.exists, "classes 문서가 시딩되지 않았다");
});
await step("teacher-login", () => loginEmail(T, TEACHER.email, TEACHER.password));
await step("teacher-add-student(UI)", async () => {
  const p = T.page;
  await go(T, "/admin/students");
  await p.getByRole("button", { name: /학생 추가/ }).first().click();
  await p.getByPlaceholder("1").first().fill("1");
  await p.getByPlaceholder("자동 생성됨").fill("pass1111");
  await p.getByText(/개인정보 수집·이용 동의를/).click();
  await p.getByRole("button", { name: /^추가$/ }).last().click();
  await waitFor(async () => (await fdb.collection("users").where("classCode", "==", st.classCode).where("isAdmin", "==", false).get()).size > 0, { msg: "UI 학생 생성" });
});
await step("teacher-bulk-students(CF)", async () => {
  const res = await T.page.evaluate(async ({ code }) => {
    const m = await import("/src/firebase.js");
    const { httpsCallable } = await import("/node_modules/.vite/deps/firebase_functions.js");
    const students = [2, 3, 4].map((n) => ({ name: `학생${n}`, email: `${n}@${code.toLowerCase()}.alchan`, password: `pass${n}${n}${n}${n}`, number: n }));
    return (await httpsCallable(m.functions, "createStudentAccounts")({ students })).data;
  }, { code: st.classCode });
  expect(res?.success?.length === 3, "일괄 생성 실패 " + JSON.stringify(res).slice(0, 200));
});
await step("collect-students", async () => {
  const s = await fdb.collection("users").where("classCode", "==", st.classCode).get();
  st.students = s.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => !u.isAdmin).sort((a, b) => a.studentNumber - b.studentNumber);
  st.students.forEach((x) => { x.id = String(x.studentNumber); x.pw = x.studentNumber === 1 ? "pass1111" : `pass${String(x.studentNumber).repeat(4)}`; });
  expect(st.students.length === 4, "학생 4명이 아니다: " + st.students.length);
});
// roster(명시 때만 — 학생 이름을 바꾼다): 이름 가나다순 ≠ 학번 순이 되게 해 두고 «학번 순·맨 앞 큰 번호»를 잰다
if (only.includes("roster")) {
  await step("roster: 이름을 학번과 어긋나게", async () => {
    const NAMES = { 1: "하늘", 2: "가람", 3: "다온", 4: "나래" }; // 가나다순이면 2·4·3·1
    for (const x of st.students) await fdb.doc(`users/${x.uid}`).update({ name: NAMES[x.studentNumber], nickname: NAMES[x.studentNumber] });
  });
}
const S = [];
for (let i = 0; i < 4; i++) {
  const s = await newSession(`student${i + 1}`);
  // 학급코드 없는 로그인(studentLogin CF)은 WEB_API_KEY 로 **운영** identitytoolkit 에 비밀번호를 묻는다 —
  // 에뮬레이터 계정은 거기 없으므로 여기선 학급코드 경로만 잰다(그 CF 는 키가 없으면 fail-closed 로 400 이 정상).
  await step(`student${i + 1}-login`, () => loginStudent(s, st.students[i].id, st.classCode, st.students[i].pw));
  S.push(s);
}

// ══ 시나리오: 학생 목록 = 학번 순 · 맨 앞 큰 번호 ══════════════════════
if (only.includes("roster")) {
  const readNos = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((e) => ({ t: e.textContent, px: parseFloat(getComputedStyle(e).fontSize) })));
  const ascending = (nos) => {
    const nums = nos.filter((n) => n.t !== "–").map((n) => Number(n.t));
    const dashAt = nos.findIndex((n) => n.t === "–");
    return nums.join() === [...nums].sort((a, b) => a - b).join() && (dashAt === -1 || nos.slice(dashAt).every((n) => n.t === "–"));
  };
  for (const [path, sel] of [["/admin/money-transfer", ".money-transfer-container .send-cell .student-no"], ["/admin/coupon-transfer", ".coupon-transfer-container .send-cell .student-no"]]) {
    await step(`roster: 교사 ${path}`, async () => {
      await go(T, path);
      await T.page.locator(sel).first().waitFor({ timeout: 15000 * SLOW });
      const nos = await readNos(T.page, sel);
      note(`roster${path}`, nos.map((n) => n.t).join(","));
      expect(nos.filter((n) => n.t !== "–").length >= 4, `${path} 학생 번호 ${nos.length}개`);
      expect(ascending(nos), `${path} 학번 순 아님: ${nos.map((n) => n.t)}`);
      expect(nos.every((n) => n.px >= 30), `${path} 번호가 작다: ${nos.map((n) => n.px)}`);
      await T.page.locator(sel.replace(/ \.send-cell \.student-no$/, " .send-grid")).screenshot({ path: `${OUT}/roster-list${path.replace(/\//g, "-")}.png` }).catch(() => {});
      await shot(T.page, `roster${path.replace(/\//g, "-")}`);
    });
  }
  await step("roster: 학생 송금 받는 사람 칸", async () => {
    await go(S[0], "/my-assets");
    await S[0].page.getByRole("button", { name: /송금하기/ }).first().click();
    const sel = '[role="radiogroup"][aria-label="받는 사람"] [role="radio"] .student-no';
    await S[0].page.locator(sel).first().waitFor({ timeout: 15000 * SLOW });
    const nos = await readNos(S[0].page, sel);
    note("roster/my-assets", nos.map((n) => n.t).join(","));
    expect(!nos.some((n) => n.t === "1"), "받는 사람에 내(1번)가 있다");
    expect(nos.filter((n) => n.t !== "–").length >= 3 && ascending(nos), `송금 칸 학번 순 아님: ${nos.map((n) => n.t)}`);
    expect(nos.every((n) => n.px >= 30), `송금 칸 번호가 작다: ${nos.map((n) => n.px)}`);
    // 이름이 «노래…»처럼 잘리지 않는다(칸 안에 다 보인다)
    const clipped = await S[0].page.locator('[role="radiogroup"][aria-label="받는 사람"] [role="radio"] span:last-child').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    expect(clipped === 0, `잘린 이름 ${clipped}개`);
    await S[0].page.locator('[role="radiogroup"][aria-label="받는 사람"]').screenshot({ path: `${OUT}/roster-picker.png` }).catch(() => {});
    await shot(S[0].page, "roster-my-assets-transfer");
  });
}

// ══ 화면 순회(선택) ═════════════════════════════════════════════════
if (VISIT) {
  report.superVisits = await step("super-visit", () => visitAll(SA, ROUTES_SUPER));
  report.teacherVisits = await step("teacher-visit", () => visitAll(T, [...ROUTES_COMMON, ...ROUTES_ADMIN]));
  report.studentVisits = await step("student-visit", () => visitAll(S[0], ROUTES_COMMON));
}

// ══ 시나리오: 학습 게시판 ═══════════════════════════════════════════
if (want("board")) {
  const BOARD = "E2E토론";
  let boardId, postId;
  await step("board: 교사 게시판 추가", async () => {
    await go(T, "/learning-board");
    await T.page.getByRole("button", { name: "관리자 열기" }).click();
    await T.page.getByPlaceholder("새 게시판 이름").fill(BOARD);
    await T.page.getByPlaceholder("새 게시판 이름").locator("xpath=ancestor::form[1]").getByRole("button", { name: "추가" }).click();
    const b = await waitFor(async () => (await fdb.collection(`classes/${st.classCode}/learningBoards`).where("name", "==", BOARD).get()).docs[0], { msg: "게시판 생성" });
    boardId = b.id;
  });
  await step("board: 학생1 글쓰기", async () => {
    await go(S[0], `/learning-board?board=${boardId}`);
    await S[0].page.getByRole("button", { name: "글쓰기" }).click();
    await S[0].page.getByPlaceholder("제목을 입력하세요").fill("E2E 첫 글");
    await S[0].page.getByPlaceholder("내용을 입력하세요").fill("에뮬레이터에서 쓴 글입니다.");
    await S[0].page.getByRole("button", { name: "게시하기" }).click();
    const p = await waitFor(async () => (await fdb.collection(`classes/${st.classCode}/learningBoards/${boardId}/posts`).get()).docs[0], { msg: "글 저장" });
    postId = p.id;
    expect(p.data().authorId === st.students[0].uid, "authorId 불일치");
  });
  let c0 = 0;
  await step("board: 작성자 쿠폰 기준값", async () => { c0 = (await userDoc(st.students[0].uid)).coupons; });
  for (const i of [1, 2, 3]) {
    await step(`board: 학생${i + 1} 좋아요`, async () => {
      await go(S[i], `/learning-board?board=${boardId}&post=${postId}`);
      await S[i].page.locator(".lb-like-btn").click();
      await waitFor(async () => ((await fdb.doc(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}`).get()).data().likes || 0) >= i, { msg: "좋아요 저장" });
    });
  }
  await step("board: 좋아요 3개 → 글 쿠폰·작성자 쿠폰 일치", async () => {
    await sleep(1500);
    const post = (await fdb.doc(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}`).get()).data();
    const c1 = (await userDoc(st.students[0].uid)).coupons;
    note("board-like-coupons", { postCoupons: post.coupons, authorBefore: c0, authorAfter: c1 });
    expect(post.likes === 3, `likes=${post.likes}`);
    expect((post.coupons || 0) === c1 - c0, `글에 표시된 쿠폰(${post.coupons})과 작성자가 실제 받은 쿠폰(${c1 - c0})이 다르다`);
  });
  await step("board: 학생2 댓글 → 댓글 쿠폰(CF)", async () => {
    const before = (await userDoc(st.students[1].uid)).coupons;
    await go(S[1], `/learning-board?board=${boardId}&post=${postId}`);
    await S[1].page.getByPlaceholder("댓글을 입력하세요...").fill("좋은 글이에요");
    await S[1].page.getByRole("button", { name: "등록" }).click();
    await waitFor(async () => (await fdb.collection(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}/comments`).get()).size === 1, { msg: "댓글 저장" });
    await waitFor(async () => (await userDoc(st.students[1].uid)).coupons === before + 1, { msg: "댓글 쿠폰 +1" });
    const post = (await fdb.doc(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}`).get()).data();
    expect(post.commentCount === 1, `commentCount=${post.commentCount}`);
  });
  await step("board: 교사 관리자 쿠폰 3개", async () => {
    const before = (await userDoc(st.students[0].uid)).coupons;
    await go(T, `/learning-board?board=${boardId}&post=${postId}`);
    await T.page.getByRole("button", { name: "+3" }).first().click();
    await waitFor(async () => (await userDoc(st.students[0].uid)).coupons === before + 3, { msg: "관리자 쿠폰 +3" });
    const post = (await fdb.doc(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}`).get()).data();
    expect(post.adminCouponGiven === true, "adminCouponGiven 미표시");
  });
  await step("board: 반 친구가 남의 글 likes·제목 직접 쓰기 → 거부(rules)", async () => {
    const p = `classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}`;
    const r = {};
    for (const [k, v] of [["likes", { likes: 300 }], ["title", { title: "해킹" }], ["adminCouponGiven", { adminCouponGiven: false }]]) r[k] = await forge(S[1], p, v);
    note("board-forge", r);
    expect(Object.values(r).every((v) => v === "permission-denied"), "직접 쓰기가 허용됐다 " + JSON.stringify(r));
  });
  await step("board: 학생1 댓글 달린 자기 글 삭제", async () => {
    await go(S[0], `/learning-board?board=${boardId}&post=${postId}`);
    await S[0].page.getByRole("button", { name: "삭제" }).first().click();
    await confirmModal(S[0].page);
    await waitFor(async () => !(await fdb.doc(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}`).get()).exists, { msg: "글 삭제" });
    const left = await fdb.collection(`classes/${st.classCode}/learningBoards/${boardId}/posts/${postId}/comments`).get();
    expect(left.size === 0, `고아 댓글 ${left.size}개`);
  });
}

// ══ 시나리오: 담벼락 ═══════════════════════════════════════════════
if (want("wall")) {
  const wallOf = (i) => `classes/${st.classCode}/personalBoards/${st.students[i].uid}`;
  await step("wall: 학생1 내 판에 글", async () => {
    await go(S[0], "/personal-board");
    await S[0].page.getByPlaceholder(/오늘의 이야기/).fill("담벼락 첫 글");
    await S[0].page.getByRole("button", { name: "담벼락에 올리기" }).click();
    await waitFor(async () => (await fdb.collection(`${wallOf(0)}/posts`).get()).size === 1, { msg: "담벼락 글 저장" });
    const b = (await fdb.doc(wallOf(0)).get()).data();
    expect(b?.lastPostAt, "lastPostAt(교사 새 글 표시)이 안 찍혔다");
  });
  await step("wall: 교사 명단에 «새 글» 표시 → 학급공개로", async () => {
    await go(T, "/personal-board");
    const name = (await fdb.doc(wallOf(0)).get()).data().ownerName.replace(/^\d+번 /, ""); // 명단은 번호를 따로 크게 쓴다(StudentNo)
    const card = T.page.locator("div").filter({ hasText: name }).filter({ has: T.page.getByRole("button", { name: "학급공개로" }) }).last();
    await card.waitFor({ timeout: 8000 * SLOW });
    const txt = await card.innerText();
    note("wall-teacher-card", txt.replace(/\s+/g, " ").slice(0, 80));
    await card.getByRole("button", { name: "학급공개로" }).click();
    await waitFor(async () => (await fdb.doc(wallOf(0)).get()).data().visibility === "class", { msg: "학급공개 전환" });
  });
  await step("wall: 학생2 학급 담벼락에서 학생1 판에 댓글", async () => {
    await go(S[1], "/personal-board");
    await S[1].page.getByRole("button", { name: "학급 담벼락" }).click();
    await settle(S[1].page);
    const name = (await fdb.doc(wallOf(0)).get()).data().ownerName.replace(/^\d+번 /, ""); // 명단은 번호를 따로 크게 쓴다(StudentNo)
    await S[1].page.getByRole("button", { name: new RegExp(name) }).first().click();
    await settle(S[1].page);
    await S[1].page.getByPlaceholder("댓글 달기").first().fill("멋진 글!");
    await S[1].page.getByPlaceholder("댓글 달기").first().locator("xpath=following::button[1]").click();
    const posts = await fdb.collection(`${wallOf(0)}/posts`).get();
    await waitFor(async () => (await fdb.collection(`${wallOf(0)}/posts/${posts.docs[0].id}/comments`).get()).size === 1, { msg: "담벼락 댓글 저장" });
  });
  await step("wall: 학생3 비공개 판(학생4) 읽기 → 거부(rules)", async () => {
    // 학생4는 판이 없을 수 있다 → 학생3 이 학생1 의 «비공개 전환 전» 상황을 재현할 수 없으니 학생2 판(비공개)을 본다
    await go(S[1], "/personal-board"); // 학생2 판 생성
    await waitFor(async () => (await fdb.doc(wallOf(1)).get()).exists, { msg: "학생2 판 생성" });
    const r = await S[2].page.evaluate(async ({ code, owner }) => {
      const m = await import("/src/firebase.js");
      try { await m.getDocs(m.collection(m.db, "classes", code, "personalBoards", owner, "posts")); return "ALLOWED"; } catch (e) { return e.code; }
    }, { code: st.classCode, owner: st.students[1].uid });
    expect(r === "permission-denied", "비공개 판 글 목록이 읽혔다: " + r);
  });
}

// ══ 시나리오: 돈 — 송금·파킹·상점 ══════════════════════════════════
if (want("money")) {
  await step("money: 학생1 → 학생2 송금 5,000", async () => {
    const a0 = (await userDoc(st.students[0].uid)).cash, b0 = (await userDoc(st.students[1].uid)).cash;
    await go(S[0], "/my-assets");
    await S[0].page.getByRole("button", { name: /송금하기/ }).first().click();
    // 받는 사람 = 학번 칸(StudentPicker) — 학번 순으로 놓였는지도 본다
    const order = await S[0].page.locator('[role="radiogroup"][aria-label="받는 사람"] [role="radio"]').evaluateAll((els) => els.map((e) => e.firstElementChild.textContent));
    expect(order.join(",") === [...order].sort((x, y) => Number(x) - Number(y)).join(","), `받는 사람 칸 학번 순 아님: ${order}`);
    await S[0].page.locator(`[data-student-id="${st.students[1].uid}"]`).click();
    await S[0].page.getByPlaceholder("송금할 금액을 입력하세요").fill("5000");
    await S[0].page.getByPlaceholder("송금할 금액을 입력하세요").locator("xpath=ancestor::form[1] | ancestor::div[.//button][1]").last().getByRole("button", { name: /^송금$/ }).click();
    await waitFor(async () => (await userDoc(st.students[1].uid)).cash !== b0, { msg: "받는 쪽 잔액 변화" });
    const a1 = (await userDoc(st.students[0].uid)).cash, b1 = (await userDoc(st.students[1].uid)).cash;
    note("transfer", { sent: a0 - a1, received: b1 - b0 });
    expect(b1 - b0 === 5000, `받은 돈 ${b1 - b0}`);
    expect(a0 - a1 >= 5000, `보낸 돈 ${a0 - a1}`);
    // 거래내역 화면에 같은 송금이 두 줄로 나오지 않는지(원장 이중화)
    await go(S[0], "/my-assets");
    const lines = await S[0].page.evaluate(() => (document.body.innerText.match(/송금/g) || []).length);
    note("transfer-lines-myassets", lines);
  });
  await step("money: 학생1 파킹통장 1,000 입금", async () => {
    const c0 = (await userDoc(st.students[0].uid)).cash;
    await go(S[0], "/banking");
    await S[0].page.getByPlaceholder("금액 입력").first().fill("1000");
    await S[0].page.getByRole("button", { name: /^입금$/ }).first().click();
    await waitFor(async () => (await userDoc(st.students[0].uid)).cash === c0 - 1000, { msg: "파킹 입금 → 현금 −1000" });
  });
  await step("money: 학생1 상점 아이템 1개 구매", async () => {
    const c0 = (await userDoc(st.students[0].uid)).cash;
    await go(S[0], "/item-shop");
    const btn = S[0].page.locator(".buy-item-button:not([disabled])").first();
    await btn.waitFor({ timeout: 8000 * SLOW });
    await btn.click();
    await settle(S[0].page);
    const inv = await waitFor(async () => { const q = await fdb.collection(`users/${st.students[0].uid}/inventory`).get(); return q.size > 0 ? q : null; }, { msg: "인벤토리 반영" });
    const c1 = (await userDoc(st.students[0].uid)).cash;
    note("shop", { spent: c0 - c1, invDocs: inv.size, item: inv.docs[0].data().name });
    expect(c0 - c1 > 0, "현금이 안 줄었다");
  });
}

// ══ 시나리오: 음악 신청 ═════════════════════════════════════════════
if (want("music")) {
  let roomId;
  await step("music: 교사 유료 방 만들기(500)", async () => {
    await go(T, "/learning-board/music-request");
    await T.page.getByPlaceholder("방 이름을 입력하세요").fill("E2E음악방");
    await T.page.getByPlaceholder("1곡당 가격 (0=무료)").fill("500");
    await T.page.getByRole("button", { name: "방 만들기" }).click();
    const r = await waitFor(async () => (await fdb.collection("musicRooms").where("classCode", "==", st.classCode).get()).docs[0], { msg: "음악방 생성" });
    roomId = r.id;
    expect(r.data().pricePerSong === 500, `가격 ${r.data().pricePerSong}(${typeof r.data().pricePerSong})`);
  });
  await step("music: 학생2 유료 신청 → 학생 −500·교사 +500", async () => {
    const s0 = (await userDoc(st.students[1].uid)).cash, t0 = (await userDoc(st.teacherUid)).cash;
    await go(S[1], `/student-request/${roomId}`);
    await S[1].page.getByRole("button", { name: /URL로 입력/ }).first().click();
    await S[1].page.getByPlaceholder("https://youtu.be/xxxxx 여기에 붙여넣기").fill("https://youtu.be/dQw4w9WgXcQ");
    await S[1].page.getByText("영상 확인됨").waitFor({ timeout: 15000 * SLOW });
    const nameBox = S[1].page.getByPlaceholder("신청자 이름을 입력하세요");
    if (await nameBox.isVisible().catch(() => false)) await nameBox.fill("학생2");
    await S[1].page.locator("button.request-btn").click();
    await waitFor(async () => (await fdb.collection(`musicRooms/${roomId}/playlist`).get()).size === 1, { msg: "재생목록 등록" });
    const s1 = (await userDoc(st.students[1].uid)).cash, t1 = (await userDoc(st.teacherUid)).cash;
    note("music-pay", { student: s1 - s0, teacher: t1 - t0 });
    expect(s0 - s1 === 500 && t1 - t0 === 500, `학생 ${s1 - s0} · 교사 ${t1 - t0}`);
  });
}

// ══ 시나리오: 할일 → 승인 → 보상·학생 거래내역 ═════════════════════════
if (want("tasks")) {
  let jobId;
  await step("tasks: (교사 배정 대신) 학생3 에게 직업 1개 배정", async () => {
    const jobs = await fdb.collection("jobs").where("classCode", "==", st.classCode).get();
    const j = jobs.docs.find((d) => (d.data().tasks || []).some((t) => t.requiresApproval));
    jobId = j.id;
    await fdb.doc(`users/${st.students[2].uid}`).update({ selectedJobIds: [jobId] });
    note("job", j.data().title);
  });
  await step("tasks: 학생3 할일 → 현금 카드 → 승인 대기", async () => {
    await go(S[2], "/dashboard/tasks");
    await S[2].page.reload(); await settle(S[2].page); await dismissPopups(S[2].page);
    const jt = (await fdb.doc(`jobs/${jobId}`).get()).data().tasks.find((t) => t.requiresApproval);
    await S[2].page.getByTestId("task-row").filter({ hasText: jt.name }).getByRole("button").first().click();
    await S[2].page.getByRole("dialog", { name: "무엇을 받을까요?" }).getByRole("button", { name: "현금 받기" }).click();
    await waitFor(async () => (await fdb.collection("pendingApprovals").where("studentId", "==", st.students[2].uid).get()).size === 1, { msg: "승인 대기 생성" });
  });
  await step("tasks: 교사 승인 → 학생 현금 증가 + 학생 거래내역 한 줄", async () => {
    const c0 = (await userDoc(st.students[2].uid)).cash;
    const ap = (await fdb.collection("pendingApprovals").where("studentId", "==", st.students[2].uid).get()).docs[0];
    await go(T, "/admin/approvals");
    await T.page.getByRole("button", { name: /^승인$/ }).first().click();
    await waitFor(async () => (await fdb.doc(`pendingApprovals/${ap.id}`).get()).data().status === "approved", { msg: "승인 처리" });
    const c1 = (await userDoc(st.students[2].uid)).cash;
    const logs = await fdb.collection("activity_logs").where("userId", "==", st.students[2].uid).get();
    const reward = logs.docs.map((d) => d.data()).find((l) => l.metadata?.source === "taskApproval");
    note("task-reward", { cashDelta: c1 - c0, ledger: reward && { amount: reward.amount, desc: reward.description } });
    expect(c1 - c0 === ap.data().rewardAmount, `현금 증가 ${c1 - c0} ≠ 보상 ${ap.data().rewardAmount}`);
    expect(reward && reward.amount === ap.data().rewardAmount, "학생 쪽 거래내역 줄이 없거나 금액이 다르다");
  });
}

// ══ 시나리오: 국회 법안 ═════════════════════════════════════════════
if (want("assembly")) {
  let lawId;
  const lawsCol = () => `classes/${st.classCode}/nationalAssemblyLaws`;
  // 새 반엔 국회 설정 문서가 없다(교사가 국회를 한 번 열어야 생긴다) — 학생이 먼저 열면 전엔 학생의 기본값
  //   쓰기가 rules 에 막히고(설정 쓰기는 교사만), 그 실패로 설정이 null 로 남아 **무한 로딩**이었다.
  await step("assembly: 설정 문서 없는 반 — 학생이 먼저 열어도 화면이 뜬다", async () => {
    // --visit 순회에서 교사가 먼저 국회를 열면 문서가 생긴다 — 교사가 한 번도 안 연 반으로 되돌린다
    for (const id of ["admin", "government"]) await fdb.doc(`classes/${st.classCode}/nationalAssemblySettings/${id}`).delete();
    await go(S[1], "/national-assembly");
    await S[1].page.getByRole("heading", { name: "국회", exact: true }).waitFor({ timeout: 10000 * SLOW });
  });
  // 3명 반으로 둔다 — 과반(절반 초과) = 2표. (학생1·3 찬성, 학생2 반대 흐름)
  await fdb.doc(`classes/${st.classCode}/nationalAssemblySettings/admin`).set({ totalStudents: 3 });
  await step("assembly: 교사 법안 제안(벌금 3,000)", async () => {
    await go(T, "/national-assembly");
    await T.page.getByRole("button", { name: "새 법안 제안하기" }).click();
    await T.page.getByPlaceholder("법안의 제목을 입력하세요").fill("복도에서 뛰지 않기");
    await T.page.getByPlaceholder("법안의 취지를 간략히 설명하세요").fill("안전");
    await T.page.getByPlaceholder("법안에 대한 자세한 설명을 작성하세요").fill("복도에서 뛰면 벌금");
    await T.page.getByPlaceholder(/위반 시 벌금/).fill("3000");
    await T.page.getByRole("button", { name: /^제안하기$/ }).click();
    const d = await waitFor(async () => (await fdb.collection(lawsCol()).get()).docs[0], { msg: "법안 저장" });
    lawId = d.id;
  });
  await step("assembly: 학생1 찬성 투표", async () => {
    await go(S[0], "/national-assembly");
    await S[0].page.locator(".vote-button.approve").first().click();
    await waitFor(async () => { const x = (await fdb.doc(`${lawsCol()}/${lawId}`).get()).data(); return x.approvals === 1 && x.voters?.[st.students[0].uid] === "approvals"; }, { msg: "찬성 1·voters 기록" });
  });
  await step("assembly: 반 친구가 벌금액·남의 표 직접 쓰기 → 거부(rules)", async () => {
    const p = `${lawsCol()}/${lawId}`;
    const r = {};
    for (const [k, v] of [["fine", { fine: "999999" }], ["otherVoter", { [`voters.${st.students[2].uid}`]: "disapprovals" }], ["proposer", { proposerId: "x" }], ["inflate", { approvals: 999 }]]) r[k] = await forge(S[1], p, v);
    note("assembly-forge", r);
    expect(Object.values(r).every((v) => v === "permission-denied"), "직접 쓰기가 허용됐다 " + JSON.stringify(r));
  });
  await step("assembly: 학생2 반대 투표(정상 경로는 그대로)", async () => {
    await go(S[1], "/national-assembly");
    await S[1].page.locator(".vote-button.disapprove, .vote-button.reject").first().click();
    await waitFor(async () => (await fdb.doc(`${lawsCol()}/${lawId}`).get()).data().disapprovals === 1, { msg: "반대 1" });
  });
  const lawNow = async () => (await fdb.doc(`${lawsCol()}/${lawId}`).get()).data();
  await step("assembly: 표수 없이 상태만 바꾸기·중복 표 → 거부(rules)", async () => {
    const p = `${lawsCol()}/${lawId}`;
    const r = {
      skipToGov: await forge(S[0], p, { status: "pending_government_approval" }),
      skipToApproved: await forge(S[0], p, { status: "approved" }),
      doubleVote: await forge(S[0], p, {}, { approvals: 1 }),
      plantFinal: await forge(S[0], p, { finalStatus: "final_approved" }), // 경찰서는 이 값으로 «가결된 법»을 고른다
    };
    note("assembly-forge2", r);
    expect(Object.values(r).every((v) => v === "permission-denied"), "표수 근거 없는 쓰기가 허용됐다 " + JSON.stringify(r));
  });
  await step("assembly: 학생3 찬성 → 정부 이송(3명 반 과반 2표)", async () => {
    await go(S[2], "/national-assembly");
    await S[2].page.locator(".vote-button.approve").first().click();
    await waitFor(async () => (await lawNow()).status === "pending_government_approval", { msg: "정부 이송" });
  });
  await step("assembly: 대통령(학생4) 거부권 행사(UI)", async () => {
    const jobs = await fdb.collection("jobs").where("classCode", "==", st.classCode).get();
    let pres = jobs.docs.find((d) => d.data().title === "대통령");
    if (!pres) pres = await fdb.collection("jobs").add({ title: "대통령", classCode: st.classCode, salary: 0, tasks: [] });
    await fdb.doc(`users/${st.students[3].uid}`).update({ appointedJobIds: [pres.id] });
    // 대통령 아닌 학생이 대통령 직업 id 를 대며 승인 → rules 거부
    const fake = await forge(S[1], `${lawsCol()}/${lawId}`, { status: "approved", presidentJobId: pres.id });
    note("assembly-fake-president", fake);
    expect(fake === "permission-denied", "대통령 아닌 학생의 승인이 허용됐다 " + fake);
    await go(S[3], "/organization-chart");
    await S[3].page.getByText("대통령 권한").first().waitFor({ timeout: 15000 * SLOW });
    await S[3].page.locator(".law-approval-section .veto-button").first().click();
    const dlg = S[3].page.getByRole("dialog", { name: "입력" });
    await dlg.locator("textarea").fill("벌금이 너무 큽니다");
    await dlg.getByRole("button", { name: "거부권 행사" }).click();
    await waitFor(async () => { const x = await lawNow(); return x.status === "vetoed" && x.approvals === 0 && Object.keys(x.voters || {}).length === 0; }, { msg: "vetoed + 초기화" });
  });
  await step("assembly: 대통령실 재의결 목록에 보임 + 남은 시간 정상", async () => {
    await go(S[3], "/organization-chart");
    const sec = S[3].page.locator(".vetoed-laws-section");
    await sec.getByText("복도에서 뛰지 않기").waitFor({ timeout: 15000 * SLOW });
    const txt = await sec.innerText();
    expect(!/NaN/.test(txt) && /남음/.test(txt), "남은 시간 표시 이상: " + txt.slice(0, 200));
  });
  await step("assembly: 교사 대통령실 설정 → 재의결 정족수 2", async () => {
    await go(T, "/organization-chart");
    await T.page.getByTestId("page-head").getByRole("button", { name: "설정" }).click();
    await T.page.locator(".modal-container input[type=number]").fill("2");
    await T.page.getByRole("button", { name: "저장" }).click();
    await waitFor(async () => (await fdb.doc(`classes/${st.classCode}/nationalAssemblySettings/government`).get()).data()?.vetoOverrideRequired === 2, { msg: "국회 판정 문서에 저장" });
  });
  await step("assembly: 1차 찬성자(학생1·3)가 재의결 찬성 → veto_overridden", async () => {
    for (const i of [0, 2]) {
      await go(S[i], "/national-assembly");
      await S[i].page.getByRole("button", { name: "재의결 법안" }).click();
      const btn = S[i].page.getByRole("button", { name: "재의결 찬성" }).first();
      expect(await btn.isEnabled(), `학생${i + 1} 재의결 찬성 버튼이 막혀 있다`);
      await btn.click();
      await waitFor(async () => !!(await lawNow()).voters?.[st.students[i].uid], { msg: `학생${i + 1} 재의결 표` });
    }
    await waitFor(async () => (await lawNow()).status === "veto_overridden", { msg: "재의결 가결" });
  });
  // 교사 «수정»은 고친 칸만 써야 한다 — 전엔 화면 사본을 통째로 써서 날짜가 문자열로, 표·상태가 화면을 연
  //   시점 값으로 되돌아갔다(가결된 법이 심의중으로 돌아갈 수 있었다).
  await step("assembly: 교사가 가결된 법 제목 수정 → 표·상태·날짜 형식 보존", async () => {
    const before = await lawNow();
    await go(T, "/national-assembly");
    await T.page.getByRole("button", { name: "우리반 법" }).click();
    await T.page.getByRole("button", { name: "수정", exact: true }).first().click();
    const title = T.page.locator(".modal-container .form-input").first();
    await title.fill("복도에서 걷기");
    await T.page.getByRole("button", { name: "저장하기" }).click();
    await waitFor(async () => (await lawNow()).title === "복도에서 걷기", { msg: "제목 수정 반영" });
    const raw = (await fdb.doc(`${lawsCol()}/${lawId}`).get()).data();
    expect(raw.status === before.status && raw.finalStatus === "final_approved", `상태가 바뀜 ${raw.status}/${raw.finalStatus}`);
    expect(raw.approvals === before.approvals && JSON.stringify(raw.voters) === JSON.stringify(before.voters), "표가 바뀜");
    for (const k of ["timestamp", "vetoDate", "finalApprovalDate"]) {
      expect(raw[k] && typeof raw[k].toDate === "function", `${k} 가 Timestamp 가 아님(${typeof raw[k]})`);
    }
    expect(!("id" in raw), "문서에 id 필드가 새로 생김");
  });
  // 재의결 기한(거부 시각 + 7일)이 지나면 폐기 — 화면은 즉시 폐기로, rules 는 표 거부, 0시 스케줄러가 상태 확정
  await step("assembly: 재의결 기한 지난 법 → 폐기(화면·rules·스케줄러)", async () => {
    const { expireVetoedLaws } = require("./vetoExpiry.js");
    const eightDaysAgo = admin.firestore.Timestamp.fromMillis(Date.now() - 8 * 24 * 60 * 60 * 1000);
    const ref = await fdb.collection(lawsCol()).add({
      title: "급식 남기면 벌금", purpose: "잔반", description: "남기면 벌금", fine: "1000",
      proposerId: st.students[0].uid, proposerName: "학생1", classCode: st.classCode,
      approvals: 0, disapprovals: 0, voters: {}, status: "vetoed", vetoReason: "과하다",
      vetoDate: eightDaysAgo, timestamp: eightDaysAgo,
    });
    await go(S[0], "/national-assembly");
    await S[0].page.getByRole("button", { name: "재의결 법안" }).click();
    const card = S[0].page.locator(".law-card.discarded", { hasText: "급식 남기면 벌금" });
    await card.waitFor({ timeout: 10000 * SLOW });
    expect(await card.getByText("폐기 (재의결 기한 만료)").isVisible(), "폐기 표시 없음");
    expect((await card.getByRole("button", { name: "재의결 찬성" }).count()) === 0, "폐기된 법에 재의결 찬성 버튼이 있다");
    const forged = await forge(S[0], `${lawsCol()}/${ref.id}`, { [`voters.${st.students[0].uid}`]: "approvals" }, { approvals: 1 });
    expect(forged === "permission-denied", "기한 지난 재의결 표가 허용됐다: " + forged);
    const res = await expireVetoedLaws(fdb); // hourlySchedulerV2 가 0시에 부르는 함수 그대로
    note("veto-expire", res);
    const after = (await ref.get()).data();
    expect(after.status === "veto_expired" && !!after.vetoExpiredAt, "폐기 상태 확정 안 됨: " + after.status);
    await go(S[3], "/organization-chart");
    const sec = S[3].page.locator(".vetoed-laws-section");
    await sec.waitFor({ timeout: 10000 * SLOW });
    expect(!(await sec.innerText()).includes("급식 남기면 벌금"), "대통령실 «재의결 진행 중»에 폐기된 법이 보인다");
  });
}

// ══ 시나리오: 쿠폰 응모·판매 ═══════════════════════════════════════
if (want("coupon")) {
  const A = st.students[0];
  let teacherUid;
  await step("coupon: 준비(쿠폰 20)", async () => {
    await fdb.doc(`users/${A.uid}`).update({ coupons: 20 });
    teacherUid = (await fdb.collection("users").where("classCode", "==", st.classCode).where("isAdmin", "==", true).get()).docs[0]?.id;
    expect(!!teacherUid, "교사 문서 없음");
  });
  await step("coupon: 응모 3장(UI) → 쿠폰 −3 · 목표 +3 · 교사 현금 +3×쿠폰가", async () => {
    const goalRef = fdb.doc(`goals/${st.classCode}_goal`);
    const g0 = (await goalRef.get()).data()?.progress || 0;
    const t0 = (await userDoc(teacherUid)).cash || 0;
    await go(S[0], "/coupon-goal");
    await S[0].page.getByRole("button", { name: "쿠폰 응모" }).click();
    await S[0].page.getByPlaceholder("응모할 쿠폰 수량을 입력하세요").fill("3");
    await S[0].page.getByRole("button", { name: "응모하기" }).click();
    await waitFor(async () => (await userDoc(A.uid)).coupons === 17, { msg: "쿠폰 17" });
    await waitFor(async () => ((await goalRef.get()).data()?.progress || 0) === g0 + 3, { msg: "목표 +3" });
    const dt = ((await userDoc(teacherUid)).cash || 0) - t0;
    note("coupon-donate-teacher-cash", dt);
    expect(dt > 0 && dt % 3 === 0, "교사 현금 증가가 3의 배수가 아님 " + dt);
  });
  await step("coupon: 판매 2장(UI) → 쿠폰 −2 · 현금 +", async () => {
    const c0 = (await userDoc(A.uid)).cash || 0;
    await go(S[0], "/coupon-goal");
    await S[0].page.getByRole("button", { name: "쿠폰 판매" }).click();
    await S[0].page.locator("input[type=number]").last().fill("2");
    await S[0].page.getByRole("button", { name: "판매하기" }).click();
    await waitFor(async () => (await userDoc(A.uid)).coupons === 15, { msg: "쿠폰 15" });
    const dc = ((await userDoc(A.uid)).cash || 0) - c0;
    note("coupon-sell-cash", dc);
    expect(dc > 0, "판매 대금 미입금");
  });
  // 2026-12-31 선생님 «상금을 50000이라고 하고 들어갔는데 뽑기온 안에서 수정 가능하게» + «등록하면 다른 곳에서 볼 수 있게»
  await step("coupon: 응모가 다른 기기 화면에 바로 · 뽑기ON 안에서 상금 5만 → 3만 → 1만 → 0, 고친 금액이 학생 현금에(UI)", async () => {
    const pickon = process.env.E2E_PICKON; // 배포 전 뽑기ON 을 재려면 그 주소(없으면 배포본)
    if (pickon) await T.ctx.route("https://iwpick.pages.dev/**", async (r) => {
      const u = new URL(r.request().url());
      await r.fulfill({ response: await r.fetch({ url: pickon.replace(/\/$/, "") + u.pathname + u.search }) });
    });
    await go(T, "/coupon-goal");
    const seen = () => T.page.evaluate(() => document.body.innerText);
    await go(S[0], "/coupon-goal");
    const goal = async () => (await fdb.doc(`goals/${st.classCode}_goal`).get()).data()?.progress || 0;
    const g0 = await goal(), url = T.page.url();
    await S[0].page.getByRole("button", { name: "쿠폰 응모" }).click();
    await S[0].page.getByPlaceholder("응모할 쿠폰 수량을 입력하세요").fill("4");
    await S[0].page.getByRole("button", { name: "응모하기" }).click();
    await waitFor(async () => (await goal()) === g0 + 4, { msg: "목표 +4" });
    await waitFor(async () => new RegExp(`(^|\\D)${g0 + 4}(\\D|$)`).test(await seen()), { msg: "선생님 화면에 새 응모 수" });
    expect(T.page.url() === url, "화면이 옮겨졌다");

    const people = st.students.map((x) => x.uid);
    const wallet = async () => Object.fromEntries(await Promise.all([teacherUid, ...people].map(async (u) => [u, (await userDoc(u)).cash || 0])));
    const ask = async (text) => {
      const host = T.page.getByTestId("prompt-host");
      await host.waitFor({ timeout: 10000 * SLOW }); await sleep(700);
      await host.locator("input,textarea").first().fill(text);
      await host.getByRole("button", { name: "다음" }).click();
    };
    await T.page.getByRole("button", { name: /랜덤뽑기/ }).click();
    await ask("5만"); await ask("33");
    const popup = T.ctx.waitForEvent("page");
    await confirmModal(T.page);
    const pop = await popup;
    await waitFor(async () => (await pop.inputValue("#prize")) === "50,000", { msg: "뽑기ON 에 처음 상금 5만", timeout: 20000 * SLOW });
    await pop.click('.mode[data-mode="survival"]');
    for (const [box, btn, prize, net] of [["#prize", "#btn-start", "30000", 20100], ["#next-prize", "#btn-again", "10000", 6700], ["#next-prize", "#btn-again", "0", 0]]) {
      const w0 = await wallet();
      await pop.fill(box, prize); await pop.click(btn);
      await pop.locator("#result").waitFor({ state: "visible", timeout: 120000 * SLOW });
      if (net) await waitFor(async () => (await wallet())[teacherUid] === w0[teacherUid] - net, { msg: `상금 ${prize} → 국고 −${net}`, timeout: 20000 * SLOW });
      else await sleep(4000);
      const w1 = await wallet(), diff = people.map((u) => w1[u] - w0[u]).filter(Boolean);
      expect(w1[teacherUid] === w0[teacherUid] - net && (net ? diff.length === 1 && diff[0] === net : diff.length === 0), `상금 ${prize}: 학생 증가 ${JSON.stringify(diff)} · 국고 ${w1[teacherUid] - w0[teacherUid]}`);
    }
    await pop.screenshot({ path: `${OUT}/pickon-prize.png` }); await pop.close();
  });
}

// ══ 시나리오: 경매 (등록 → 입찰 → 상향 입찰 환불 → 정산) ═══════════════
//   돈 보존: 판매자 +(낙찰가−세금), 교사 +세금, 낙찰자 −낙찰가, 밀려난 입찰자 ±0
if (want("auction")) {
  const [A, B, C] = st.students;
  const auctionsCol = () => fdb.collection(`classes/${st.classCode}/auctions`);
  let auctionId, teacherUid, itemId;
  const cash = async (uid) => (await userDoc(uid)).cash || 0;
  await step("auction: 준비(현금 지급 · 판매자 아이템 구매)", async () => {
    for (const u of [A, B, C]) await fdb.doc(`users/${u.uid}`).update({ cash: 100000 });
    teacherUid = (await fdb.collection("users").where("classCode", "==", st.classCode).where("isAdmin", "==", true).get()).docs[0]?.id;
    // 실제 상점 화면으로 산다 — 자기 구매는 화면이 아이템 목록을 직접 갱신한다(CF 직접 호출은 그 갱신을 건너뛴다)
    //   앞 시나리오가 이미 아이템을 넣어 뒀을 수 있다 — «있음»이 아니라 «수량이 늘었음»을 기다린다
    //   (안 그러면 구매가 다음 단계의 측정 구간 안에서 끝나 돈 보존 계산이 어긋난다).
    const invTotal = async () => (await fdb.collection(`users/${A.uid}/inventory`).get()).docs.reduce((n, d) => n + (d.data().quantity || 0), 0);
    const q0 = await invTotal();
    await go(S[0], "/item-shop");
    await S[0].page.locator(".buy-item-button:not([disabled])").first().click();
    await waitFor(async () => (await invTotal()) > q0, { msg: "인벤토리 수량 증가" });
    await settle(S[0].page);
    const inv = await fdb.collection(`users/${A.uid}/inventory`).get();
    itemId = inv.docs.find((d) => (d.data().quantity || 0) > 0)?.data().itemId || inv.docs[0].id;
  });
  const base = {};
  await step("auction: 판매자 경매 등록(UI, 시작가 100)", async () => {
    for (const u of [A, B, C]) base[u.uid] = await cash(u.uid);
    base.teacher = await cash(teacherUid);
    await go(S[0], "/auction");
    await S[0].page.getByRole("button", { name: "경매 등록", exact: true }).first().click();
    const sel = S[0].page.locator("#auctionAssetSelect");
    const val = await sel.locator("option").nth(1).getAttribute("value");
    // 아이템 선택과 시작가 입력을 **한 작업 안에서** 보낸다 — 선택 효과가 돌기 전에 입력이 도착하는 최악의
    //   타이밍을 결정적으로 만든다(전엔 묵은 상태를 펼친 입력이 선택을 지워 간헐적으로 등록이 막혔다).
    await S[0].page.evaluate((v) => {
      const setVal = (el, x) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, x);
      const s = document.querySelector("#auctionAssetSelect");
      setVal(s, v);
      s.dispatchEvent(new Event("change", { bubbles: true }));
      const p = document.querySelector("#startPrice");
      setVal(p, "100");
      p.dispatchEvent(new Event("input", { bubbles: true }));
      const t = document.querySelector("#description");
      setVal(t, "직접 쓴 설명");
      t.dispatchEvent(new Event("input", { bubbles: true }));
    }, val);
    await S[0].page.locator("button.register-button").click();
    const d = await waitFor(async () => (await auctionsCol().where("seller", "==", A.uid).get()).docs[0], { msg: "경매 문서" });
    expect(d.data().description === "직접 쓴 설명", `직접 쓴 설명이 덮였다: «${d.data().description}»`);
    auctionId = d.id;
  });
  await step("auction: 학생2 150 입찰 → 학생3 200 상향 → 학생2 환불", async () => {
    for (const [i, amt] of [[1, 150], [2, 200]]) {
      await go(S[i], "/auction");
      await S[i].page.locator(".bid-input").first().fill(String(amt));
      await S[i].page.locator(".bid-button").first().click();
      await waitFor(async () => (await auctionsCol().doc(auctionId).get()).data().currentBid === amt, { msg: `현재가 ${amt}` });
    }
    await waitFor(async () => (await cash(B.uid)) === base[B.uid], { msg: "밀려난 입찰자 환불" });
    expect((await cash(C.uid)) === base[C.uid] - 200, "최고 입찰자 에스크로 −200 아님");
  });
  await step("auction: 기한 경과 → 두 화면이 동시에 정산(멱등) → 돈 보존", async () => {
    await auctionsCol().doc(auctionId).update({ endTime: new Date(Date.now() - 1000) });
    // 종료된 경매를 여러 학생이 동시에 열면 모두 정산을 부른다 — 409 없이 한 번만 정산돼야 한다
    await Promise.all([go(S[1], "/auction"), go(S[2], "/auction")]);
    await waitFor(async () => (await auctionsCol().doc(auctionId).get()).data().status !== "ongoing", { timeout: 20000 * SLOW, msg: "정산" });
    const dA = (await cash(A.uid)) - base[A.uid], dB = (await cash(B.uid)) - base[B.uid], dC = (await cash(C.uid)) - base[C.uid], dT = (await cash(teacherUid)) - base.teacher;
    note("auction-deltas", { dA, dB, dC, dT });
    expect(dC === -200 && dB === 0 && dA > 0 && dA + dT === 200, `돈 보존 실패 ${JSON.stringify({ dA, dB, dC, dT })}`);
    const inv = await fdb.collection(`users/${C.uid}/inventory`).get();
    expect(inv.docs.some((d) => (d.data().itemId || d.id) === itemId && (d.data().quantity || 0) >= 1), "낙찰자에게 아이템 미지급");
  });
}

// ══ 시나리오: 개인상점 (상점 개설 → 상품 등록 → 다른 학생 구매) ═══════════
//   돈 보존: 구매자 −(가격+부가세), 판매자 +가격, 교사(학급 금고) +부가세 · 국고 문서엔 vatRevenue 통계만
if (want("shop")) {
  const [A, B] = st.students;
  const cash = async (uid) => (await userDoc(uid)).cash || 0;
  let productId;
  await step("shop: 학생1 상점 개설·상품 등록(UI, 500 × 재고 3)", async () => {
    for (const u of [A, B]) await fdb.doc(`users/${u.uid}`).update({ cash: 100000 });
    await go(S[0], "/personal-shop");
    await S[0].page.getByRole("button", { name: /내 상점/ }).click();
    await S[0].page.getByRole("button", { name: /상점 만들기/ }).click();
    await S[0].page.getByPlaceholder("예: 민수네 간식가게").fill("일번 가게");
    await S[0].page.getByRole("button", { name: "만들기", exact: true }).click();
    await waitFor(async () => (await fdb.collection("personalShops").where("ownerId", "==", A.uid).get()).size === 1, { msg: "상점 문서" });
    await S[0].page.getByRole("button", { name: /등록하기/ }).first().click();
    await S[0].page.getByPlaceholder("예: 수제 쿠키").fill("연필");
    const nums = S[0].page.locator(".modal-content input[type=number], [role=dialog] input[type=number], form input[type=number]");
    await nums.nth(0).fill("500");
    await nums.nth(1).fill("3");
    await S[0].page.getByRole("button", { name: "등록하기", exact: true }).last().click();
    const p = await waitFor(async () => (await fdb.collection("shopProducts").where("ownerId", "==", A.uid).get()).docs[0], { msg: "상품 문서" });
    productId = p.id;
    expect(p.data().classCode === st.classCode && p.data().price === 500, "상품 학급·가격 이상 " + JSON.stringify(p.data()));
  });
  await step("shop: 학생2 구매(UI) → 돈 보존", async () => {
    const teacherUid = (await fdb.collection("users").where("classCode", "==", st.classCode).where("isAdmin", "==", true).get()).docs[0].id;
    const a0 = await cash(A.uid), b0 = await cash(B.uid), t0 = await cash(teacherUid);
    const tRef = fdb.doc(`nationalTreasuries/${st.classCode}`);
    const v0 = (await tRef.get()).data()?.vatRevenue || 0;
    await go(S[1], "/personal-shop");
    await S[1].page.locator(".shop-card", { hasText: "일번 가게" }).first().click();
    await S[1].page.getByRole("button", { name: /구매하기/ }).first().click();
    await S[1].page.getByRole("button", { name: "구매하기", exact: true }).last().click();
    await waitFor(async () => (await cash(A.uid)) !== a0, { msg: "판매자 입금" });
    const dA = (await cash(A.uid)) - a0, dB = (await cash(B.uid)) - b0, dT = (await cash(teacherUid)) - t0;
    const dV = ((await tRef.get()).data()?.vatRevenue || 0) - v0;
    note("shop-deltas", { dA, dB, dT, dV });
    expect(dA === 500 && dB === -(500 + dT) && dT > 0 && dV === dT, "돈 보존 실패 " + JSON.stringify({ dA, dB, dT, dV }));
    expect((await fdb.doc(`shopProducts/${productId}`).get()).data().stock === 2, "재고 3→2 아님");
  });
}

// ══ 시나리오: ← 뒤로 — 모든 화면에 돌아가는 버튼이 보이고, 누르면 정말 바로 전 화면으로 간다(2026-12-17 사용자) ══
if (want("back")) {
  const HOME = "/dashboard/tasks";
  const at = (p) => p.evaluate(() => location.pathname);
  // 앱 안에서 이동한 것과 같은 기록 한 칸을 쌓는다(page.goto 는 새로 여는 것이라 «전 화면»이 없다)
  const spa = (p, to) => p.evaluate((u) => { const i = (window.history.state?.idx || 0) + 1; window.history.pushState({ usr: null, key: `k${i}`, idx: i }, "", u); window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state })); }, to);
  const shotBack = (p, w, r) => p.screenshot({ path: `${OUT}/back-${w}${r.replace(/\W/g, "_")}.png` }).catch(() => {});
  const EXTRA = ["/student-request/none", "/privacy", "/consent-form"];
  const EXTRA_ADMIN = ["/admin/job-approvals", "/admin/guide", "/admin/kkamji", "/admin/tax-settlement", "/admin/economy-report"]; // 순회 목록(ROUTES_ADMIN)에 없는 화면
  const checkAll = async (s, routes, home) => {
    const p = s.page, old = p.viewportSize(), bad = []; let n = 0;
    for (const vp of [{ width: 360, height: 740 }, { width: 1440, height: 900 }]) {
      await p.setViewportSize(vp); await go(s, home);
      for (const r of routes.filter((x) => x.split("?")[0] !== home)) {
        await spa(p, r); await settle(p, 250); await dismissPopups(p);
        const now = await at(p);
        const look = () => p.evaluate(() => [...document.querySelectorAll('[data-testid="header-back"]')].filter((b) => { const q = b.getBoundingClientRect(); if (!q.width || q.left < 0 || q.right > innerWidth) return false; return b.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); }).length);
        let seen = await look();
        if (seen !== 1) { await shotBack(p, vp.width, r); for (const x of await p.getByRole("button", { name: "알림 닫기" }).all()) await x.click().catch(() => {}); await sleep(1500); await dismissPopups(p); seen = await look(); } // 늦게 뜬 안내 창은 닫고 한 번 더
        n += 1;
        if (now === home) { bad.push(`${vp.width} ${r} → 홈으로 튕김`); continue; }
        if (seen !== 1) { bad.push(`${vp.width} ${r} 버튼 ${seen}개`); await go(s, home); continue; }
        await p.locator('[data-testid="header-back"]:visible').click();
        const ok = await waitFor(async () => (await at(p)) === home, { timeout: 5000 * SLOW, msg: "back" }).then(() => true, () => false);
        if (!ok) { bad.push(`${vp.width} ${r} 눌러도 ${await at(p)}`); await go(s, home); }
      }
    }
    await p.setViewportSize(old);
    note("back-check", { checked: n, bad });
    expect(bad.length === 0, `돌아가기 결함 ${bad.length}/${n}: ${bad.join(" · ")}`);
  };
  await step("back: 학생 전 화면(폰·PC)", () => checkAll(S[0], [...ROUTES_COMMON, ...EXTRA], HOME));
  await step("back: 선생님 전 화면(폰·PC)", () => checkAll(T, [...ROUTES_COMMON, ...ROUTES_ADMIN, ...EXTRA, ...EXTRA_ADMIN], HOME));
  await step("back: 없는 음악방 → 음악 신청방으로 보낸 뒤 «뒤로» = 홈(덫 없음)", async () => {
    const p = T.page; await go(T, HOME); await spa(p, "/music-room/none");
    await waitFor(async () => (await at(p)) === "/learning-board/music-request", { msg: "없는 방" }); await settle(p);
    for (const x of await p.getByRole("button", { name: "알림 닫기" }).all()) await x.click().catch(() => {});
    await p.locator('[data-testid="header-back"]:visible').click();
    await waitFor(async () => (await at(p)) === HOME, { msg: "홈으로" }); await sleep(1500);
    expect((await at(p)) === HOME, "뒤로 눌렀는데 다시 튕겼다");
  });
  await step("back: 주소로 바로 연 화면 → 홈 · 홈에는 버튼 없음", async () => {
    const { page } = S[0];
    await go(S[0], "/kkamji"); await page.locator('[data-testid="header-back"]:visible').click();
    await waitFor(async () => (await at(page)) === HOME, { msg: "홈으로" });
    expect((await page.locator('[data-testid="header-back"]').count()) === 0, "홈에 뒤로 버튼이 있다");
  });
  // 오늘의 할일 → 학급 경제 리포트 단추(선생님만 · 2026-12-18 «자주 쓰게 되니까»)
  await step("back: 오늘의 할일 «학급 경제 리포트» 단추 = 선생님만 · 누르면 리포트 · 뒤로 = 할일", async () => {
    await go(T, HOME);
    const btn = T.page.locator('[data-testid="dashboard-economy-report"]:visible');
    await btn.waitFor({ timeout: 10000 * SLOW });
    await btn.click();
    await waitFor(async () => (await at(T.page)) === "/admin/economy-report", { msg: "리포트로" });
    await T.page.locator('[data-testid="header-back"]:visible').click();
    await waitFor(async () => (await at(T.page)) === HOME, { msg: "할일로" });
    await go(S[0], HOME);
    expect((await S[0].page.locator('[data-testid="dashboard-economy-report"]').count()) === 0, "학생 화면에 리포트 단추가 있다");
  });
}

// ══ 시나리오: ⛏️ 깜지코인 (선생님이 켜기 → 채굴 → 국고 매입·벌금·선물·장터) ═══════════
if (want("kkamji")) {
  const [A, B] = st.students;
  const cash = async (uid) => (await userDoc(uid)).cash || 0;
  const book = async () => (await fdb.doc(`kkamji/${st.classCode}`).get()).data() || {};
  const shot = (s, n) => s.page.screenshot({ path: `${OUT}/kkamji-${n}.png`, fullPage: true }).catch(() => {});
  const openMarket = async (s) => { await go(s, "/my-items"); await go(s, "/kkamji"); await s.page.getByTestId("kkamji-market").waitFor(); };
  await step("kkamji: 안 켠 학급에는 메뉴·헤더 수량이 없다", async () => {
    await go(S[0], "/personal-shop"); await settle(S[0].page);
    expect((await S[0].page.locator("a,button", { hasText: "깜지코인" }).count()) === 0, "꺼진 학급에 깜지코인 메뉴가 보인다");
    expect((await S[0].page.getByTestId("header-kkamji").count()) === 0, "꺼진 학급 헤더에 깜지가 보인다");
  });
  await step("kkamji: 선생님 켜기 → 학생1 깜지 4장 채굴(UI)", async () => {
    await go(T, "/admin/kkamji");
    await T.page.getByRole("button", { name: "우리 반에 켜기" }).click(); await confirmModal(T.page);
    const row = T.page.getByTestId(`kkamji-row-${A.uid}`);
    await row.waitFor({ timeout: 10000 * SLOW });
    await row.getByRole("textbox").fill("4");
    await row.getByRole("button", { name: /등록/ }).click();
    await waitFor(async () => (await book()).wallets?.[A.uid] === 4, { msg: "채굴 4장" });
    await row.getByText(/가진 4 · 캔 4/).waitFor({ timeout: 8000 * SLOW });
    // 등록 탭도 3칸 카드 + 번호는 크게·진한 색 동그라미(2026-12-18 «모든 탭 번호 크게 잘 보이는 색깔로»)
    const badge = await row.getByTestId("pupil-number").evaluate((e) => { const c = getComputedStyle(e); return { fs: parseFloat(c.fontSize), bg: c.backgroundColor }; });
    expect(badge.fs >= 18 && badge.bg !== "rgba(0, 0, 0, 0)", `번호 배지가 작거나 색이 없다 ${JSON.stringify(badge)}`);
    expect((await row.evaluate((e) => getComputedStyle(e.parentElement).display)) === "grid", "등록 탭이 칸(grid) 배치가 아니다");
    for (const t of ["fine", "move", "cash"]) {
      await T.page.getByTestId(`kkamji-tab-${t}`).click();
      await T.page.getByTestId("pupil-number").first().waitFor({ timeout: 8000 * SLOW });
    }
    await T.page.getByTestId("kkamji-tab-mine").click();
    await shot(T, "teacher");
  });
  await step("kkamji: 선생님이 등록하면 학생 화면이 그대로 있어도 바로 보인다(실시간)", async () => {
    await openMarket(S[0]); await go(S[1], "/my-items");
    const p = S[0].page, row = T.page.getByTestId(`kkamji-row-${A.uid}`);
    await p.getByTestId("kkamji-mine").getByText("4장").waitFor({ timeout: 10000 * SLOW });
    const url = p.url();
    for (const [n, name, want] of [["1", /등록/, "5장"], ["1", "취소", "4장"]]) {
      await waitFor(async () => row.getByRole("button", { name }).isEnabled(), { msg: "버튼 풀림" });
      await row.getByRole("textbox").fill(n); await row.getByRole("button", { name }).click();
      if (name === "취소") await confirmModal(T.page);
      await p.getByTestId("kkamji-mine").getByText(want).waitFor({ timeout: 8000 * SLOW });
      await waitFor(async () => (await p.locator('[data-testid="header-kkamji"]:visible').innerText()).includes(want), { msg: `헤더 ${want}` });
    }
    expect(p.url() === url, "화면이 옮겨졌다");
    // 다른 학생이 다른 화면에 있어도 깜지벌금 알림이 바로 뜬다
    await fdb.doc(`kkamji/${st.classCode}`).set({ due: { [B.uid]: 1 } }, { merge: true });
    // 2027-01: 알림은 한 줄로 접힌다 — 접힌 채로 «꼭 확인»이 바로 붙고, 펼치면 깜지벌금 글이 보여야 한다
    await S[1].page.getByTestId("banner-must").waitFor({ timeout: 8000 * SLOW });
    await S[1].page.getByTestId("banner-unfold").click();
    await S[1].page.getByTestId("kkamji-due-banner").waitFor({ timeout: 8000 * SLOW });
    await fdb.doc(`kkamji/${st.classCode}`).set({ due: { [B.uid]: 0 } }, { merge: true });
    await S[1].page.getByTestId("kkamji-due-banner").waitFor({ state: "detached", timeout: 8000 * SLOW });
  });
  await step("kkamji: 국고에 1장 팔기 · 낸 벌금 깜지로 돌려받기(UI)", async () => {
    await fdb.collection("activity_logs").add({ userId: A.uid, classCode: st.classCode, type: "벌금 납부", description: "복도에서 뛰기", amount: 0, metadata: { amount: 700000 }, timestamp: new Date() });
    const a0 = await cash(A.uid), t0 = await cash(st.teacherUid);
    await openMarket(S[0]);
    const p = S[0].page;
    await p.getByRole("button", { name: "팔기", exact: true }).click(); await confirmModal(p);
    await waitFor(async () => (await cash(A.uid)) === a0 + 1000000, { msg: "국고 매입 100만" });
    const fineBtn = p.getByRole("button", { name: "돌려받을 벌금 보기" });
    await waitFor(async () => fineBtn.isEnabled(), { msg: "버튼 풀림" });
    await fineBtn.click();
    await p.getByRole("button", { name: /^깜지 1장 내고 .+ 받기$/ }).click(); await confirmModal(p);
    await waitFor(async () => (await cash(A.uid)) === a0 + 2000000, { msg: "벌금 깜지 납부" });
    expect((await cash(st.teacherUid)) === t0 - 2000000, "국고에서 같은 금액이 빠지지 않았다");
    expect((await book()).wallets[A.uid] === 2, "깜지 4 → 2 아님");
    await waitFor(async () => (await p.getByTestId("kkamji-fine").count()) === 0, { msg: "낸 벌금이 목록에서 사라짐" });
  });
  await step("kkamji: 선물 1장 · 장터 1장 → 학생2 구매(UI)", async () => {
    const p = S[0].page;
    await waitFor(async () => p.getByRole("button", { name: "올리기" }).isEnabled(), { msg: "버튼 풀림" });
    await p.getByLabel("받을 친구").selectOption(B.uid);
    await p.getByRole("button", { name: "주기", exact: true }).click(); await confirmModal(p);
    await waitFor(async () => (await book()).wallets?.[B.uid] === 1, { msg: "선물 1장" });
    await waitFor(async () => p.getByRole("button", { name: "올리기" }).isEnabled(), { msg: "버튼 풀림" });
    await p.getByLabel("한 장 값").fill("1200000");
    await p.getByRole("button", { name: "올리기" }).click(); await confirmModal(p);
    await waitFor(async () => Object.keys((await book()).offers || {}).length === 1, { msg: "장터 올림" });
    await p.getByTestId("kkamji-offer").waitFor(); await shot(S[0], "student");
    await fdb.doc(`users/${B.uid}`).update({ cash: 2000000 });
    const a0 = await cash(A.uid);
    await openMarket(S[1]);
    await waitFor(async () => S[1].page.getByRole("button", { name: "사기" }).isEnabled(), { msg: "사기 버튼" });
    await S[1].page.getByRole("button", { name: "사기" }).click(); await confirmModal(S[1].page);
    await waitFor(async () => (await book()).wallets?.[B.uid] === 2, { msg: "구매 완료" });
    expect((await cash(B.uid)) === 680000 && (await cash(A.uid)) === a0 + 1200000, "장터 금액 이상");
  });
  await step("kkamji: 깜지벌금 2장 → 학생이 가진 깜지로 제출(UI)", async () => {
    await go(T, "/kkamji"); await T.page.getByTestId("kkamji-gov").getByText("2장").waitFor({ timeout: 10000 * SLOW }); await shot(T, "gov"); await T.page.getByTestId("kkamji-manage").click();
    const row = T.page.getByTestId(`kkamji-row-${B.uid}`);
    await row.waitFor({ timeout: 10000 * SLOW });
    expect((await row.getByRole("button", { name: "벌금 주기" }).count()) === 0, "등록 탭에 벌금 단추가 섞여 있다");
    await T.page.getByTestId("kkamji-tab-fine").click();
    expect((await T.page.getByTestId("kkamji-row-government").count()) === 0 && (await row.getByRole("button", { name: /등록/ }).count()) === 0, "깜지벌금 탭에 정부 줄·등록 단추가 있다");
    await row.getByRole("textbox").fill("2"); await row.getByRole("button", { name: "벌금 주기" }).click(); await confirmModal(T.page);
    await row.getByText("낼 2 ·").waitFor({ timeout: 8000 * SLOW }); await T.page.getByText(/1명이 모두 2장/).waitFor({ timeout: 8000 * SLOW }); await shot(T, "teacher-due");
    const n0 = (await book()).wallets[B.uid], c0 = await cash(B.uid), { page } = S[1];
    // 다른 화면에서도 빨간 알림 · 헤더 빨간 숫자
    await go(S[1], "/my-items");
    await waitFor(async () => (await page.getByTestId("kkamji-due-banner").count()) === 1, { msg: "깜지벌금 알림" });
    expect((await page.getByTestId("kkamji-due-banner").innerText()).includes("깜지벌금 2장"), "알림 문구");
    expect((await page.locator('[data-testid="header-kkamji-due"]:visible').innerText()).trim() === "2", "헤더 빨간 숫자");
    await shot(S[1], "student-due-banner");
    await page.getByTestId("banner-must").waitFor(); if ((await page.getByTestId("banner-unfold").getAttribute("aria-expanded")) !== "true") await page.getByTestId("banner-unfold").click(); // 접힌 알림 줄을 펼친다
    await page.getByRole("link", { name: "깜지 내러 가기" }).click();
    await page.getByText("2장 내야 해요").waitFor({ timeout: 10000 * SLOW }); await shot(S[1], "student-due");
    expect((await page.getByTestId("kkamji-due-banner").count()) === 0, "깜지코인 화면에 알림이 겹쳐 뜬다");
    await page.getByRole("button", { name: "제출하기" }).click(); await confirmModal(page);
    await page.getByText("낼 깜지 없음").waitFor({ timeout: 10000 * SLOW });
    await go(S[1], "/my-items"); await settle(page);
    expect((await page.getByTestId("kkamji-due-banner").count()) === 0 && (await page.getByTestId("header-kkamji-due").count()) === 0, "다 냈는데 알림이 남아 있다");
    await waitFor(async () => (await page.locator('[data-testid="header-kkamji"]:visible').innerText()).includes(`${n0 - 2}장`), { msg: "헤더 깜지 수량" });
    await go(S[1], "/personal-shop"); await settle(page);
    expect((await page.locator(".market-tabs", { hasText: "깜지코인" }).count()) === 0, "개인 상점에 깜지코인 탭이 남아 있다");
    const b = await book();
    expect(b.due[B.uid] === 0 && b.wallets[B.uid] === n0 - 2 && (await cash(B.uid)) === c0, "제출 뒤 장부 이상");
  });
  await step("kkamji: 금융 메뉴 · 알찬은행장이 깜지 확인(UI · 대통령과 같은 권한) · 일반 학생은 막힘", async () => {
    const { page } = S[1], old = (await userDoc(B.uid)).appointedJobIds || [];
    const job = await fdb.collection("jobs").add({ title: "알찬은행장", classCode: st.classCode, salary: 0, tasks: [] });
    try {
      await go(S[0], "/admin/kkamji"); await S[0].page.getByText(/권한이 없습니다/).waitFor({ timeout: 10000 * SLOW });
      await fdb.doc(`users/${B.uid}`).update({ appointedJobIds: [job.id] });
      await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes("jobs_")) localStorage.removeItem(k); });
      await go(S[1], "/kkamji"); await page.reload(); await page.getByTestId("kkamji-market").waitFor({ timeout: 20000 * SLOW });
      await page.getByText("깜지 등록", { exact: true }).first().waitFor({ state: "attached", timeout: 15000 * SLOW });
      expect(/알찬 금융[\s\S]*깜지코인/.test(await page.evaluate(() => document.body.textContent)), "금융에 깜지코인 메뉴가 없다");
      await page.getByTestId("kkamji-manage").click();
      const n0 = (await book()).wallets?.[A.uid] || 0, row = page.getByTestId(`kkamji-row-${A.uid}`);
      await row.waitFor({ timeout: 15000 * SLOW });
      expect((await page.getByRole("button", { name: /끄기|값 바꾸기/ }).count()) === 0, "대통령에게 값·끄기 단추가 보인다");
      expect((await page.getByTestId(`kkamji-row-${B.uid}`).getByRole("button", { name: /등록/ }).count()) === 1 && (await page.getByTestId("kkamji-row-government").count()) === 1, "대통령 화면에 자기 줄·정부 줄이 없다");
      await shot(S[1], "president");
      await row.getByRole("button", { name: /등록/ }).click();
      await waitFor(async () => ((await book()).wallets?.[A.uid] || 0) === n0 + 1, { msg: "대통령 확인 1장" });
      // 보내기/가져오기 — 1번에게서 1장 가져와 2번(나)·1번 중 1번에게 되돌려 보낸다
      const g0 = (await book()).wallets.government || 0;
      await page.getByTestId("kkamji-tab-move").click();
      await page.getByTestId(`kkamji-pick-${A.uid}`).getByRole("checkbox").check();
      await page.getByRole("button", { name: "가져오기", exact: true }).click(); await confirmModal(page);
      await waitFor(async () => { const b = await book(); return b.wallets[A.uid] === n0 && b.wallets.government === g0 + 1; }, { msg: "깜지 1장 가져오기" });
      await page.getByText(`정부 깜지 ${g0 + 1}장`).waitFor({ timeout: 8000 * SLOW }); await shot(S[1], "move");
      const vp = page.viewportSize(); await page.setViewportSize({ width: 360, height: 740 }); await settle(page); await shot(S[1], "move-phone");
      expect((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, "보내기/가져오기 화면이 폰에서 옆으로 넘친다");
      await page.setViewportSize(vp);
      await page.getByRole("link", { name: "깜지코인으로" }).click(); await page.getByTestId("kkamji-market").waitFor({ timeout: 10000 * SLOW });
      await page.getByTestId("kkamji-manage").click(); await page.getByTestId("kkamji-tab-move").click();
      await page.getByTestId(`kkamji-pick-${A.uid}`).getByRole("checkbox").check();
      await page.getByRole("button", { name: "보내기", exact: true }).click(); await confirmModal(page);
      await waitFor(async () => { const b = await book(); return b.wallets[A.uid] === n0 + 1 && b.wallets.government === g0; }, { msg: "깜지 1장 보내기" });
      // 깜지 인출 → 다시 넣기
      await page.getByTestId("kkamji-tab-cash").click();
      const cashRow = page.getByTestId(`kkamji-row-${A.uid}`);
      await cashRow.getByRole("button", { name: /인출/ }).click(); await confirmModal(page);
      await waitFor(async () => { const b = await book(); return b.wallets[A.uid] === n0 && b.papersOut === 1; }, { msg: "깜지 1장 인출" });
      await page.getByText("지금 밖에 나간 종이 깜지 1장").waitFor({ timeout: 8000 * SLOW }); await shot(S[1], "cash");
      await page.setViewportSize({ width: 360, height: 740 }); await settle(page); await page.getByTestId("kkamji-tab-cash").scrollIntoViewIfNeeded(); await shot(S[1], "cash-phone");
      expect((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, "깜지 인출 화면이 폰에서 옆으로 넘친다");
      await page.setViewportSize(vp);
      await cashRow.getByRole("button", { name: "다시 넣기" }).click(); await confirmModal(page);
      await waitFor(async () => { const b = await book(); return b.wallets[A.uid] === n0 + 1 && b.papersOut === 0; }, { msg: "깜지 1장 다시 넣기" });
    } finally {
      await fdb.doc(`users/${B.uid}`).update({ appointedJobIds: old }); await job.delete();
    }
  });
}

// ══ 시나리오: 돈 CF 악성 입력 퍼징 ═════════════════════════════════
//   불변식 ① 거부된 호출은 아무것도 바꾸지 않는다(학급 전원 숫자 필드·국고·인벤토리 스냅샷 동일)
//          ② 양의 정수가 아닌 금액·수량으로 성공하면 결함
if (want("fuzz")) {
  const A = st.students[0], B = st.students[1];
  const callAs = (i, name, data) => S[i].page.evaluate(async ({ name, data }) => {
    const m = await import("/src/firebase.js");
    try { const r = await m.httpsCallable(m.functions, name)(data); return { ok: true, data: r.data }; }
    catch (e) { return { ok: false, code: e.code, msg: String(e.message).slice(0, 120) }; }
  }, { name, data });
  const nums = (x) => Object.fromEntries(Object.entries(x || {}).filter(([, v]) => typeof v === "number").sort());
  const snap = async () => {
    const o = {};
    for (const d of (await fdb.collection("users").where("classCode", "==", st.classCode).get()).docs) o[d.id] = nums(d.data());
    const t = await fdb.doc(`nationalTreasuries/${st.classCode}`).get();
    o.treasury = t.exists ? nums(t.data()) : null;
    for (const u of [A.uid, B.uid]) {
      o["inv:" + u] = (await fdb.collection(`users/${u}/inventory`).get()).docs.map((d) => `${d.id}:${d.data().quantity}`).sort().join(",");
    }
    return JSON.stringify(o);
  };
  const ctx = {};
  await step("fuzz: 준비(현금·쿠폰 지급, 아이템 구매)", async () => {
    for (const u of [A, B]) await fdb.doc(`users/${u.uid}`).update({ cash: 100000, coupons: 50 });
    const item = (await fdb.collection("storeItems").where("classCode", "==", st.classCode).get()).docs.find((d) => (d.data().price || 0) > 0 && d.data().price * 3 <= 100000 && (d.data().stock ?? 99) > 2); // 3개를 살 수 있는 값이어야 한다(시드 값이 오르면 «정상 구매 실패»로 빨갛던 2026-11-17)
    expect(!!item, "상점 아이템 없음");
    ctx.itemId = item.id;
    const r1 = await callAs(0, "purchaseStoreItem", { itemId: item.id, quantity: 3, idempotencyKey: "fz-buy-" + Date.now() });
    expect(r1.ok, "정상 구매 실패 " + JSON.stringify(r1));
    note("fuzz-ctx", ctx);
  });
  const BAD = [-1000, -1, 0, 0.5, 1e-7, "100", "abc", 1e21, 9007199254740993, null, true, [100], { n: 1 }];
  const isValid = (v) => Number.isInteger(v) && v > 0 && v < 1e12;
  const MATRIX = [
    [0, "transferCash", () => ({ recipientId: B.uid, message: "fz" }), ["amount"]],
    [0, "giftCoupon", () => ({ recipientId: B.uid, message: "fz" }), ["amount"]],
    [0, "sellCoupon", () => ({}), ["amount"]],
    [0, "donateCoupon", () => ({ message: "fz" }), ["amount"]],
    [0, "parkingDeposit", () => ({}), ["amount"]],
    [0, "parkingWithdraw", () => ({}), ["amount"]],
    [0, "processFine", () => ({ defendantId: B.uid, reason: "fz", context: "police" }), ["amount"]],
    [0, "purchaseStoreItem", () => ({ itemId: ctx.itemId }), ["quantity"]],
    [0, "sellItemToTreasury", () => ({ itemId: ctx.itemId }), ["quantity"]],
    [0, "useUserItem", () => ({ itemId: ctx.itemId }), ["quantityToUse"]],
    [0, "giftItem", () => ({ recipientUid: B.uid, itemId: ctx.itemId }), ["quantity"]],
    [0, "createAuction", () => ({ assetId: ctx.itemId, startPrice: 100, durationHours: 1, sourceCollection: "inventory", name: "fz", description: "fz" }), ["startPrice", "durationHours"]],
    [0, "buyStock", () => ({ stockId: "nope" }), ["quantity"]],
    [0, "subscribeProduct", () => ({ productType: "deposit", productId: "nope" }), ["amount"]],
    [0, "repayLoan", () => ({ productId: "nope", mode: "partial" }), ["amount"]],
    [0, "makeRealEstateOffer", () => ({ propertyId: "nope" }), ["offerPrice"]],
    [0, "setRealEstateForSale", () => ({ propertyId: "nope" }), ["salePrice"]],
  ];
  const bad = [];
  const counts = { calls: 0, ok: 0, denied: 0 };
  expectRejections = true;
  await step("fuzz: 돈 CF × 악성 값 행렬", async () => {
    let before = await snap();
    for (const [who, name, base, fields] of MATRIX) {
      for (const field of fields) {
        for (const v of BAD) {
          const payload = { ...base(), [field]: v, idempotencyKey: `fz-${name}-${field}-${counts.calls}-${Date.now()}` };
          const r = await callAs(who, name, payload);
          counts.calls++;
          const after = await snap();
          if (r.ok) {
            counts.ok++;
            if (!isValid(v)) bad.push({ name, field, v, kind: "invalid-accepted", res: JSON.stringify(r.data).slice(0, 160) });
          } else {
            counts.denied++;
            if (after !== before) bad.push({ name, field, v, kind: "denied-but-changed", code: r.code });
            if (r.code === "internal") bad.push({ name, field, v, kind: "internal-error", msg: r.msg });
          }
          before = after;
        }
      }
    }
    note("fuzz-counts", counts);
    note("fuzz-bad", bad);
    expect(bad.length === 0, `퍼징 결함 ${bad.length}건 — notes.fuzz-bad`);
  });
  // 권한 스윕 — 학생이 교사·관리자 전용 CF 를 그럴듯한 값으로 직접 부른다. 전부 거부·무변화여야 한다.
  await step("fuzz: 학생 → 교사·관리자 전용 CF 권한 스윕", async () => {
    const shopSnap = async () => (await fdb.collection("storeItems").where("classCode", "==", st.classCode).get()).docs.map((d) => `${d.id}:${d.data().price}:${d.data().stock}`).sort().join(",");
    const k = () => `az-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const PRIV = [
      ["adminCashAction", { targetUserIds: [A.uid, B.uid], action: "give", amountType: "fixed", amount: 100000, idempotencyKey: k() }],
      ["adminCashAction", { targetUserIds: [B.uid], action: "take", takeMode: "toTreasury", amountType: "fixed", amount: 100000, allowNegative: true, idempotencyKey: k() }],
      ["processTaskApproval", { approvalId: "x", action: "approve" }],
      ["manualResetClassTasks", { classCode: st.classCode }],
      ["processCourtSettlement", { complaintId: "x", senderId: B.uid, recipientId: A.uid, amount: 5000 }],
      ["processTrialSettlement", { roomId: "x", amount: 5000, reason: "r" }],
      ["processSettlement", { reportId: "x", amount: 5000, senderId: B.uid, recipientId: A.uid, reason: "r" }],
      ["updateStoreItem", { itemId: ctx.itemId, updatesToApply: { price: 1, stock: 9999 } }],
      ["addStoreItem", { name: "해킹", price: 1, stock: 999, classCode: st.classCode, icon: "x", description: "x" }],
      ["deleteStoreItem", { itemId: ctx.itemId }],
      ["adjustStorePrices", { classCode: st.classCode, percent: -99 }],
      ["reverseSalaryOnce", { idempotencyKey: k() }],
      ["deleteAuthUser", { targetUid: B.uid }],
      ["listAllAuthUsers", {}],
      ["createStudentAccounts", { students: [{ name: "가짜", number: 99 }] }],
      ["processJobApplication", { applicationId: "x", action: "approve" }],
      ["migrateAppointedJobs", { classCode: st.classCode }],
      ["publishPlazaApp", { appId: "x", action: "publish" }],
      ["triggerEconomicEventManual", { forceEventId: "x" }],
      ["toggleVacationMode", { enabled: true }],
      ["seedAvatarShop", {}],
      ["updateAvatarShopPrice", { itemId: "x", price: 1 }],
      ["completeGroupPurchase", { groupPurchaseId: "x" }],
      ["deleteGroupPurchase", { groupPurchaseId: "x" }],
      ["clawbackAppReward", { uid: B.uid, amount: 1000 }],
      ["updateStocksSnapshot", {}],
      ["addStockDoc", { name: "해킹주", price: 1 }],
      ["createRealStocks", {}],
      ["updateRealStocks", {}],
      ["addSingleRealStock", { symbol: "005930" }],
      ["resetCouponGoal", {}],
    ];
    const before = (await snap()) + (await shopSnap());
    const leaks = [];
    for (const [name, data] of PRIV) {
      const r = await callAs(0, name, data);
      if (r.ok) leaks.push(`${name}: 성공 ${JSON.stringify(r.data).slice(0, 120)}`);
      else if (r.code === "internal") leaks.push(`${name}: internal ${r.msg}`);
    }
    const after = (await snap()) + (await shopSnap());
    note("authz-leaks", leaks);
    expect(leaks.length === 0 && after === before, `권한 스윕 결함 ${leaks.length}건${after !== before ? " + 상태 변화" : ""} — notes.authz-leaks`);
  });
  expectRejections = false;
}

// ══ 시나리오: 세금정산(휴대폰 세로) — 판독(외부 AI)은 가짜 응답으로 바꾸고, 사진은 같은 양식 표를 그려 쓴다 ══
//   2026-11-17 사용자 «모바일 세로로 했을 때 오른쪽이 잘려서 세금 정산이 안 되». 화면 밖으로 넘치는 것·정산 단추·금액 칸을 잰다.
if (want("tax")) {
  await step("tax: 휴대폰 세로에서 사진 → 판독 → 정산", async () => {
    const ctx = await browser.newContext({ viewport: { width: Number(process.env.TAX_VW || 390), height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "ko-KR" });
    await ctx.route(/recaptcha|content-firebaseappcheck|firebaseappcheck\.googleapis/, (r) => r.abort());
    let sentImage = "";
    await ctx.route(/\/readTaxSheet$/, async (r) => { // 외부 AI 대신 — 보낸 사진만 남겨 둔다
      try { sentImage = JSON.parse(r.request().postData() || "{}")?.data?.image || ""; } catch {}
      const cell = (day, col, items) => ({ day, col, text: items.map((i) => i.won || i.count).join("+"), sure: true, items });
      const rows = [
        { no: 1, cells: [cell("월", "상금", [{ won: 500 }])] },
        { no: 2, cells: [cell("화", "벌금", [{ won: 1000 }]), { ...cell("수", "벌금", [{ won: 500, times: 2 }]), sure: false }] }, // 노란 칸(애매) — 카드에서 고친다
        { no: 3, cells: [cell("목", "쿠폰", [{ count: 2 }])] },
        { no: 4, cells: [] },
      ];
      await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ result: { rows, sheetHash: `e2e${RUN}`, model: "stub", applied: null } }) });
    });
    const page = await ctx.newPage(); attach(page, "teacher-phone");
    const P = { ctx, page, who: "teacher-phone" }; SESSIONS.push(P);
    await loginEmail(P, TEACHER.email, TEACHER.password);
    await go(P, "/admin/tax-settlement");
    // 같은 양식 표(번호·이름·금액 15칸)를 세로 사진으로
    const png = await page.evaluate(() => {
      const W = 1600; const H = 900; const L = 140; const cols = [L, L + 48, L + 125]; for (let i = 1; i <= 15; i++) cols.push(L + 125 + i * 83);
      const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
      g.fillStyle = "#d8d8d8"; g.fillRect(0, 0, W, H); g.fillStyle = "#3c3c3c";
      for (const x of cols) g.fillRect(x, 50, 3, H - 80);
      for (let y = 50; y < H - 30; y += 38) g.fillRect(cols[0], y, cols[cols.length - 1] - cols[0], 3);
      g.font = "26px sans-serif"; for (let r = 0; r < 21; r++) { g.fillText(String(r + 1), cols[0] + 10, 80 + r * 38); g.fillText("김민재", cols[1] + 4, 80 + r * 38); }
      const s = document.createElement("canvas"); s.width = H; s.height = W; const t = s.getContext("2d"); t.translate(H, 0); t.rotate(Math.PI / 2); t.drawImage(c, 0, 0);
      return s.toDataURL("image/png").split(",")[1];
    });
    // 2026-11-18 «정산표 양식(이름 뺀) 한글 파일 + 예시» — 링크가 있고, 받은 파일이 진짜 한글 파일(HWP=OLE 머리·HWPX=zip)인지
    const form = await page.evaluate(async () => {
      const hwp = document.querySelector("[data-tax-form-hwp]"); if (!hwp) return null;
      const head = async (u) => { const r = await fetch(u); const b = new Uint8Array(await r.arrayBuffer()); return { ok: r.ok, len: b.length, sig: [...b.slice(0, 4)].map((x) => x.toString(16).padStart(2, "0")).join("") }; };
      const img = document.querySelector("[data-tax-form] img");
      return { hwp: await head(hwp.getAttribute("href")), hwpx: await head("/forms/tax-sheet.hwpx"), img: img ? (await fetch(img.getAttribute("src"))).ok : false, name: hwp.getAttribute("download") };
    });
    note("tax-form", form);
    if (SHOTS) { await page.locator("[data-tax-form] summary").click(); await page.locator("[data-tax-form] img").scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.locator("[data-tax-form]").screenshot({ path: `${OUT}/tax-form.png` }); await page.locator("[data-tax-form] summary").click(); }
    expect(form && form.hwp.ok && form.hwp.sig === "d0cf11e0" && form.hwpx.ok && form.hwpx.sig.startsWith("504b") && form.img && form.name === "세금정산표.hwp", `세금정산 양식 받기가 깨졌다 ${JSON.stringify(form)}`);
    // 2026-11-18 «사진 바로 찍기»: 카메라 칸(capture=environment)과 앨범 칸이 따로 — 카메라 칸이 정말 카메라를 여는지 속성으로 본다
    expect(await page.locator("[data-tax-camera]").getAttribute("capture") === "environment", "세금정산 «사진 찍기»가 카메라를 바로 열지 않는다(capture 없음)");
    expect(await page.getByRole("button", { name: /^사진 찍기$/ }).count() === 1 && await page.getByRole("button", { name: /^앨범에서 고르기$/ }).count() === 1, "세금정산 «사진 찍기»·«앨범에서 고르기» 버튼이 둘 다 있어야 한다");
    await page.locator("[data-tax-camera]").setInputFiles({ name: "sheet.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.getByRole("button", { name: /^사진 읽기$/ }).waitFor({ timeout: 15000 * SLOW });
    // 2026-11-18 «이름을 잘못 가리거나 반대쪽을 가려»: 자동으로 가렸어도 선생님이 눈으로 확인(체크)하기 전엔 못 보낸다
    await page.locator("[data-tax-confirm] input").waitFor({ timeout: 15000 * SLOW });
    expect(!(await page.getByRole("button", { name: /^사진 읽기$/ }).isEnabled()), "이름 가림을 확인(체크)하기 전인데 «사진 읽기»가 켜져 있다");
    // «지우고 직접 칠하기» → 검은 띠가 지워지고(가리기 전 모습), 칠하기 전엔 체크도 못 한다
    const blackBefore = await page.evaluate(() => { const c = document.querySelector("canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] === 0) n++; return n; });
    await page.locator("[data-tax-clear-auto]").click();
    const blackAfter = await page.evaluate(() => { const c = document.querySelector("canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] === 0) n++; return n; });
    note("tax-clear-auto", { blackBefore, blackAfter });
    expect(blackBefore > 1000 && blackAfter < blackBefore / 10, `«지우고 직접 칠하기»가 검은 띠를 안 지웠다 ${blackBefore}→${blackAfter}`);
    expect(await page.locator("[data-tax-confirm] input").isDisabled(), "칠하기 전인데 «확인했어요» 체크가 켜진다");
    // 다시 같은 사진을 골라 자동 가림으로 진행
    await page.locator("[data-tax-camera]").setInputFiles({ name: "sheet.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await waitFor(async () => (await page.locator("[data-tax-clear-auto]").count()) === 1, { msg: "다시 고른 사진 자동 가림" });
    if (SHOTS) { await page.locator("[data-tax-confirm]").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}/tax-confirm.png` }); }
    await page.locator("[data-tax-confirm] input").check();
    await waitFor(async () => page.getByRole("button", { name: /^사진 읽기$/ }).isEnabled(), { msg: "이름 칸 자동 가리기 + 확인 체크" });
    await page.getByRole("button", { name: /^사진 읽기$/ }).click();
    await page.getByRole("button", { name: /정산하기/ }).waitFor({ timeout: 15000 * SLOW });
    await settle(page);
    const lay = await page.evaluate(() => {
      // 앱은 안쪽 칸이 스크롤한다(document 폭은 늘 화면 폭) — 표 자체의 옆 스크롤 상자(.overflow-x-auto)만 빼고, 옆으로 넘치는 칸이 하나라도 있으면 잘린다
      const vw0 = window.innerWidth; const spill = [];
      for (const e of document.querySelectorAll("body *")) {
        const cs = getComputedStyle(e); if (cs.display === "none" || cs.position === "fixed") continue;
        if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(cs.overflowX) && e.clientWidth > 0) { const wide = [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > vw0 + 1).slice(-3).map((x) => `${x.tagName}.${String(x.className).slice(0, 50)}=${Math.round(x.getBoundingClientRect().right)}`); const chain = []; for (let x = e; x && x !== document.body && chain.length < 5; x = x.parentElement) chain.push(`${x.tagName}.${String(x.className).replace(/\s+/g, ' ').slice(0, 30)}[${getComputedStyle(x).overflowX}]`); spill.push(`${e.tagName} ${e.scrollWidth}/${e.clientWidth} ← ${wide.join(' ; ')} ⟨${chain.join(' < ')}⟩ «${e.innerText.slice(0, 40).replace(/\s+/g, ' ')}»`); }
        const r = e.getBoundingClientRect(); if (r.width && r.right > vw0 + 1) spill.push(`${e.tagName}.${String(e.className).slice(0, 40)} 오른쪽 ${Math.round(r.right)}`);
      }
      const vw = window.innerWidth; const btn = [...document.querySelectorAll("button")].find((b) => /정산하기/.test(b.textContent));
      const r = (e) => (e ? e.getBoundingClientRect() : null); const bb = r(btn);
      const coupon = [...document.querySelectorAll('[aria-label="3번 쿠폰"]')].find((e) => e.offsetParent); if (coupon) coupon.scrollIntoView({ block: "center", inline: "nearest" });
      const cb = r(coupon);
      return { spill: [...new Set(spill)].slice(0, 6), vw, docW: document.documentElement.scrollWidth, bodyW: document.body.scrollWidth, btn: bb && { l: Math.round(bb.left), r: Math.round(bb.right) }, coupon: cb && { l: Math.round(cb.left), r: Math.round(cb.right) } };
    });
    note("tax-phone-layout", lay);
    await shot(page, "tax-phone");
    if (SHOTS) { await page.locator('[data-tax-card="2"]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}/tax-phone-cards.png` }); }
    expect(lay.spill.length === 0, `화면 밖으로 넘치는 칸 — 오른쪽이 잘린다: ${lay.spill.join(" | ")}`);
    expect(lay.docW <= lay.vw + 1 && lay.bodyW <= lay.vw + 1, `쪽이 화면보다 넓다(가로 ${lay.docW}/${lay.vw}) — 오른쪽이 잘린다`);
    expect(lay.btn && lay.btn.l >= 0 && lay.btn.r <= lay.vw + 1, `«정산하기» 단추가 화면 밖 ${JSON.stringify(lay.btn)}`);
    expect(lay.coupon && lay.coupon.l >= 0 && lay.coupon.r <= lay.vw + 1, `3번 쿠폰 칸이 화면 밖 ${JSON.stringify(lay.coupon)}`);
    // 보낸 사진: 이름 칸이 칠해진 사진만 나갔는가(가짜 응답이 받은 것을 잰다 — 비어 있지 않아야 한다)
    expect(sentImage.length > 1000, "판독으로 보낸 사진이 비었다");
    // 노란 칸: 카드에 안내가 보이고, 2번 벌금 합계를 사진대로(3,000) 고치면 그 값이 들어간다
    const hint = await page.evaluate(() => { const c = document.querySelector('[data-tax-card="2"]'); return c ? { hint: /노란 칸은 글씨가 애매해요/.test(c.innerText), yellow: !!c.querySelector(".bg-amber-200") } : null; });
    note("tax-unsure", hint);
    expect(hint && hint.hint && hint.yellow, `노란 칸 안내 없음 ${JSON.stringify(hint)}`);
    const fine2 = page.locator('[data-tax-card="2"] input[aria-label="2번 벌금"]');
    await fine2.fill("3000");
    const b2 = (await userDoc(st.students[1].uid)).cash, c3 = (await userDoc(st.students[2].uid)).coupons || 0;
    await page.getByRole("button", { name: /정산하기/ }).click();
    await confirmModal(page);
    await waitFor(async () => (await userDoc(st.students[1].uid)).cash !== b2, { timeout: 20000 * SLOW, msg: "2번 벌금 반영" });
    const a2 = (await userDoc(st.students[1].uid)).cash, a3 = (await userDoc(st.students[2].uid)).coupons || 0;
    note("tax-applied", { fine2: b2 - a2, coupon3: a3 - c3 });
    expect(b2 - a2 === 3000, `2번 벌금 ${b2 - a2}(기대 고친 값 3000)`);
  });
}

// ══ 시나리오: 대통령 = 돈·쿠폰 보내기/가져오기(2026-11-17 사용자 «대통령은 보내기 가져오기 관리자 기능을 열어줘») ══
//   임명된 대통령만 된다(스스로 고른 대통령·일반 학생은 서버가 거절). 가져온 돈·쿠폰은 국고(교사)로. 자기 자신·교사 쿠폰은 못 건드린다.
if (want("president")) {
  const call = (i, name, data) => S[i].page.evaluate(async ({ name, data }) => {
    const m = await import("/src/firebase.js");
    try { const r = await m.httpsCallable(m.functions, name)(data); return { ok: true, data: r.data }; }
    catch (e) { return { ok: false, code: e.code, msg: String(e.message).slice(0, 160) }; }
  }, { name, data });
  const key = () => `e2e-${RUN}-${Math.random().toString(36).slice(2, 10)}`;
  await step("president: 임명·자가선택 준비", async () => {
    const pres = (await fdb.collection("jobs").where("classCode", "==", st.classCode).where("title", "==", "대통령").get()).docs[0];
    expect(!!pres, "학급에 대통령 직업 없음");
    st.presJobId = pres.id;
    await fdb.doc(`users/${st.students[1].uid}`).update({ appointedJobIds: [pres.id] }); // 2번 = 교사 임명
    await fdb.doc(`users/${st.students[2].uid}`).update({ selectedJobIds: [pres.id], appointedJobIds: [] });  // 3번 = 스스로 고름(인정 안 됨)
    // 4번 = 일반 학생. «국회» 시나리오가 4번을 대통령으로 임명해 둔 채 끝난다 — 안 비우면 전수 실행에서만 «거절 안 됨»(2026-11-25)
    await fdb.doc(`users/${st.students[3].uid}`).update({ selectedJobIds: [], appointedJobIds: [], delegatedPermissions: {} });
    await fdb.doc(`users/${st.students[0].uid}`).update({ coupons: 5 });
  });
  await step("president: 메뉴·화면이 열린다(임명 대통령) / 안 열린다(자가선택)", async () => {
    await go(S[1], "/admin/coupon-transfer"); await settle(S[1].page, 1500);
    const pTxt = await S[1].page.evaluate(() => document.body.innerText);
    expect(!/권한이 없습니다/.test(pTxt), "대통령인데 쿠폰 화면이 막혔다");
    expect(/쿠폰 보내기\/가져오기/.test(pTxt) && /돈 보내기\/가져오기/.test(pTxt), "대통령 사이드바에 보내기/가져오기 메뉴 없음");
    await go(S[1], "/admin/money-transfer"); await settle(S[1].page, 1500);
    expect(!/권한이 없습니다/.test(await S[1].page.evaluate(() => document.body.innerText)), "대통령인데 돈 화면이 막혔다");
    await go(S[2], "/admin/money-transfer"); await settle(S[2].page, 1500);
    expect(/권한이 없습니다/.test(await S[2].page.evaluate(() => document.body.innerText)), "스스로 고른 대통령에게 돈 화면이 열렸다");
  });
  await step("president: 돈 보내기·가져오기(국고로)", async () => {
    const s1 = st.students[0].uid, t = st.teacherUid;
    const a0 = (await userDoc(s1)).cash, t0 = (await userDoc(t)).cash;
    const r1 = await call(1, "adminCashAction", { targetUserIds: [s1], action: "send", amountType: "fixed", amount: 1000, idempotencyKey: key() });
    expect(r1.ok && r1.data.count === 1, `보내기 실패 ${JSON.stringify(r1).slice(0, 200)}`);
    const r2 = await call(1, "adminCashAction", { targetUserIds: [s1], action: "take", takeMode: "toMe", amountType: "fixed", amount: 400, idempotencyKey: key() });
    expect(r2.ok && r2.data.count === 1, `가져오기 실패 ${JSON.stringify(r2).slice(0, 200)}`);
    const a1 = (await userDoc(s1)).cash, t1 = (await userDoc(t)).cash;
    note("president-cash", { student1: a1 - a0, treasury: t1 - t0 });
    expect(a1 - a0 === 600 && t1 - t0 === 400, `잔액 변화 학생 ${a1 - a0}(기대 600) 국고 ${t1 - t0}(기대 400)`);
    // 2026-12-01 사용자 «대통령이 자기 자신에게 스스로 돈을 보낼 수 있게 해줘» — 보내기만 열고, 자기 돈 가져오기·없애기는 그대로 막는다
    const me = st.students[1].uid, m0 = (await userDoc(me)).cash, tS0 = (await userDoc(t)).cash;
    const self = await call(1, "adminCashAction", { targetUserIds: [me], action: "send", amountType: "fixed", amount: 999, idempotencyKey: key() });
    const m1 = (await userDoc(me)).cash;
    expect(self.ok && self.data.count === 1 && m1 - m0 === 999, `대통령이 자기에게 못 보냈다 ${m1 - m0} ${JSON.stringify(self).slice(0, 160)}`);
    for (const takeMode of ["toMe", "remove"]) {
      const selfTake = await call(1, "adminCashAction", { targetUserIds: [me], action: "take", takeMode, amountType: "fixed", amount: 100, idempotencyKey: key() });
      expect(selfTake.ok && selfTake.data.count === 0, `대통령이 자기 돈을 ${takeMode} 했다 ${JSON.stringify(selfTake).slice(0, 160)}`);
    }
    const m2 = (await userDoc(me)).cash, tS1 = (await userDoc(t)).cash;
    expect(m2 === m1 && tS1 === tS0, `자기 대상 뒤 잔액이 어긋났다 대통령 ${m2 - m1} 국고 ${tS1 - tS0}`);
  });
  await step("president: 돈 화면(UI)에서 자기 자신을 골라 700 보내기", async () => {
    const me = st.students[1].uid, m0 = (await userDoc(me)).cash;
    const p = S[1].page;
    await go(S[1], "/admin/money-transfer"); await settle(p, 1200);
    await p.locator(".send-cell").nth(1).locator(".send-pick").click(); // 번호 순 둘째 줄 = 2번 = 대통령 본인
    await p.locator('input[type="number"]').first().fill("700");
    await p.locator("#taxRate").fill("0"); // 화면 기본 세금 10% — 남기면 630 이 들어온다(첫 실측에서 이 시험이 그걸 빼먹었다)
    await p.locator('button[type="submit"]').click();
    await waitFor(async () => (await userDoc(me)).cash === m0 + 700, { timeout: 15000 * SLOW, msg: "UI 자기에게 보내기 반영" });
    let msg = "";
    await waitFor(async () => !!(msg = await p.evaluate(() => document.body.innerText.match(/\d+명에게[^\n]*보내기 완료[^\n]*/)?.[0] || "")), { timeout: 15000 * SLOW, msg: "보내기 완료 문구" });
    note("president-self-send-ui", msg);
    expect(/^1명에게/.test(msg), `완료 문구가 1명이 아니다 «${msg}»`);
  });
  await step("president: 쿠폰 보내기·가져오기(국고로)·0개 바닥·교사 쿠폰 금지", async () => {
    const s1 = st.students[0].uid, t = st.teacherUid;
    const c0 = (await userDoc(s1)).coupons || 0, tc0 = (await userDoc(t)).coupons || 0;
    const r1 = await call(1, "adminCouponAction", { targetUserIds: [s1], action: "send", amountType: "fixed", amount: 3, idempotencyKey: key() });
    expect(r1.ok && r1.data.count === 1, `쿠폰 보내기 실패 ${JSON.stringify(r1).slice(0, 200)}`);
    const k2 = key();
    const r2 = await call(1, "adminCouponAction", { targetUserIds: [s1], action: "take", takeMode: "toMe", amountType: "fixed", amount: 2, idempotencyKey: k2 });
    const again = await call(1, "adminCouponAction", { targetUserIds: [s1], action: "take", takeMode: "toMe", amountType: "fixed", amount: 2, idempotencyKey: k2 }); // 같은 요청 두 번
    expect(r2.ok && r2.data.count === 1 && again.ok && again.data.count === 0 && again.data.alreadyCount === 1, `쿠폰 가져오기/멱등 ${JSON.stringify([r2, again]).slice(0, 240)}`);
    const c1 = (await userDoc(s1)).coupons || 0, tc1 = (await userDoc(t)).coupons || 0;
    note("president-coupon", { student1: c1 - c0, treasury: tc1 - tc0 });
    expect(c1 - c0 === 1 && tc1 - tc0 === 2, `쿠폰 변화 학생 ${c1 - c0}(기대 1) 국고 ${tc1 - tc0}(기대 2)`);
    const floor = await call(1, "adminCouponAction", { targetUserIds: [s1], action: "take", takeMode: "remove", amountType: "fixed", amount: 999, idempotencyKey: key() });
    expect(floor.ok && ((await userDoc(s1)).coupons || 0) === 0, `0개 바닥 ${JSON.stringify(floor).slice(0, 160)} 남은 ${(await userDoc(s1)).coupons}`);
    // 잔액이 숫자가 아닌 학생(옛 데이터 "10")은 건드리지 않는다 — increment 가 −n 으로 덮어 국고에 없던 쿠폰이 생겼다(8way codex)
    await fdb.doc(`users/${st.students[3].uid}`).update({ coupons: "10" });
    const bad = await call(1, "adminCouponAction", { targetUserIds: [st.students[3].uid], action: "take", takeMode: "toMe", amountType: "fixed", amount: 5, idempotencyKey: key() });
    expect(bad.ok && bad.data.count === 0 && bad.data.failures.length === 1 && (await userDoc(st.students[3].uid)).coupons === "10" && ((await userDoc(t)).coupons || 0) === tc1, `숫자 아닌 쿠폰 잔액 처리 ${JSON.stringify(bad).slice(0, 200)}`);
    await fdb.doc(`users/${st.students[3].uid}`).update({ coupons: 0 });
    const teacherTake = await call(1, "adminCouponAction", { targetUserIds: [t], action: "take", takeMode: "remove", amountType: "fixed", amount: 1, idempotencyKey: key() });
    expect(teacherTake.ok && teacherTake.data.count === 0 && teacherTake.data.failures.length === 1 && ((await userDoc(t)).coupons || 0) === tc1, `대통령이 교사 쿠폰을 건드렸다 ${JSON.stringify(teacherTake).slice(0, 200)}`);
  });
  await step("president: 쿠폰 화면(UI)으로 1번에게 2개 보내기 — 서버(adminCouponAction) 경유", async () => {
    const s1 = st.students[0].uid; const c0 = (await userDoc(s1)).coupons || 0;
    const p = S[1].page;
    await go(S[1], "/admin/coupon-transfer"); await settle(p, 1200);
    await p.locator(".send-cell").first().locator(".send-pick").click(); // 번호 순 첫 칸 = 1번(화면엔 실명 대신 별명)
    await p.locator('input[type="number"]').first().fill("2");
    await p.locator('button[type="submit"]').click();
    await waitFor(async () => ((await userDoc(s1)).coupons || 0) === c0 + 2, { timeout: 15000 * SLOW, msg: "UI 쿠폰 보내기 반영" });
    // 서버 반영을 먼저 보고 왔으니 화면 문구는 그보다 늦을 수 있다(부하 실측: 반영 직후 빈 문구)
    let msg = "";
    await waitFor(async () => !!(msg = await p.evaluate(() => document.body.innerText.match(/\d+명 쿠폰 처리 완료[^\n]*/)?.[0] || "")), { timeout: 15000 * SLOW, msg: "쿠폰 처리 완료 문구" });
    note("president-coupon-ui", msg);
    expect(/1명 쿠폰 처리 완료/.test(msg), `완료 문구 없음 «${msg}»`);
  });
  // 2026-12-24 사용자 «기본 값을 정할 수 있게 하고 버튼 누르면 바로 보내지게 · 한 줄에 4명씩»
  await step("quicksend: 교사 돈·쿠폰 — 기본 값이 남고, 칸의 버튼 한 번에 바로 가고, 한 줄에 4칸", async () => {
    const s1 = st.students[0].uid, p = T.page;
    for (const [path, field, base, own, label] of [["/admin/money-transfer", "cash", 500, 30, "기본 금액"], ["/admin/coupon-transfer", "coupons", 3, 2, "기본 개수"]]) {
      await go(T, path); await settle(p, 1200);
      if (field === "cash") await p.locator("#taxRate").fill("0");
      await p.getByLabel(label, { exact: true }).fill(String(base));
      await go(T, "/dashboard/tasks"); await settle(p, 600);
      await go(T, path); await settle(p, 1200); // 다시 들어와도 기본 값이 남아야 한다
      expect((await p.getByLabel(label, { exact: true }).inputValue()) === String(base), `${path} 기본 값이 안 남았다`);
      if (field === "cash") await p.locator("#taxRate").fill("0");
      const cell = p.getByTestId(`send-cell-${s1}`), btn = cell.locator("button");
      const v0 = (await userDoc(s1))[field] || 0;
      await btn.dblclick(); // 연타해도 한 번만
      await waitFor(async () => ((await userDoc(s1))[field] || 0) === v0 + base, { timeout: 15000 * SLOW, msg: `${path} 한 번에 보내기` });
      await cell.getByText(/✓ .*보냈어요/).waitFor({ timeout: 15000 * SLOW });
      await settle(p, 1500);
      expect(((await userDoc(s1))[field] || 0) === v0 + base, `${path} 연타에 두 번 갔다`);
      await cell.locator('input[type="text"]').fill(String(own)); await btn.click();
      await waitFor(async () => ((await userDoc(s1))[field] || 0) === v0 + base + own, { timeout: 15000 * SLOW, msg: `${path} 이 학생만 다른 값` });
      const vp = p.viewportSize(), cols = {};
      for (const [w, h] of [[820, 1180], [1920, 1080], [vp.width, vp.height]]) { // 1920 에서만 3칸으로 떨어진 적이 있다(글자 확대 → rem 틈)
        await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400);
        cols[w] = await p.getByTestId("send-grid").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length);
      }
      note(`quicksend${path}`, cols); expect(Object.values(cols).every((c) => c === 4), `${path} 한 줄 4칸이 아니다 ${JSON.stringify(cols)}`);
      await shot(p, `quicksend${path.replace(/\//g, "-")}`);
    }
  });
  expectRejections = true;
  // 2026-12-01 사용자 «대통령 직업 승인 가능하도록 수정해줘» → «권한 직업까지 승인하게 해줘 · 끄고 켤 수 있도록».
  //   임명된 대통령이 남의 직업 신청을 허가·거절한다. 꺼진 학급·자기 신청·대통령끼리·해임 뒤·스스로 고른 대통령·일반 학생은 서버가 막는다(functions/jobApprovalPower.js).
  await step("president: 직업 신청 허가 — 권한 직업까지·끄기/켜기·자기 것 불가·해임되면 불가", async () => {
    const jobsCol = fdb.collection("jobs");
    const general = await jobsCol.add({ title: `e2e 사서 ${RUN}`, classCode: st.classCode, salary: 0, tasks: [] });
    const general2 = await jobsCol.add({ title: `e2e 정원사 ${RUN}`, classCode: st.classCode, salary: 0, tasks: [] });
    const [s1, pres, s3, s4] = [0, 1, 2, 3].map((i) => st.students[i].uid);
    const before1 = await userDoc(s1);
    const mk = async (studentId, jobId, jobTitle, appointedOnly) => (await fdb.collection("jobApplications").add({
      studentId, studentName: "e2e", classCode: st.classCode, jobId, jobTitle, appointedOnly, status: "pending",
      requestedAt: new Date(), processedAt: null, processedBy: null,
    })).id;
    const appGeneral = await mk(s1, general.id, "e2e 사서", false);
    const appGeneral2 = await mk(s1, general2.id, "e2e 정원사", false);
    // 권한 직업 = 판사(지정 전용). 신청서에는 «일반»이라 적어 둔다 — 서버는 신청서가 아니라 직업 문서를 본다
    let judge = (await jobsCol.where("classCode", "==", st.classCode).where("title", "==", "판사").get()).docs[0]?.ref;
    const madeJudge = !judge;
    if (!judge) judge = await jobsCol.add({ title: "판사", classCode: st.classCode, salary: 0, tasks: [] });
    const settingPath = `classSettings/${st.classCode}/settings/jobApproval`;
    const appPower = await mk(s1, judge.id, "판사", false);
    const appOwn = await mk(pres, general.id, "e2e 사서", false);
    const status = async (id) => (await fdb.doc(`jobApplications/${id}`).get()).data().status;
    const jobsOf = async (uid) => { const u = await userDoc(uid); return [...(u.selectedJobIds || []), ...(u.appointedJobIds || [])]; };

    // 스스로 고른 대통령(3번)·일반 학생(4번) → 거절
    for (const i of [2, 3]) {
      const r = await call(i, "processJobApplication", { applicationId: appGeneral, action: "approve" });
      expect(!r.ok && r.code === "functions/permission-denied", `${i + 1}번 학생의 직업 허가가 거절 안 됨 ${JSON.stringify(r).slice(0, 160)}`);
    }
    // 대통령: 자기 신청 못 함
    const own = await call(1, "processJobApplication", { applicationId: appOwn, action: "approve" });
    expect(!own.ok && /본인/.test(own.msg || ""), `대통령이 자기 신청을 허가했다 ${JSON.stringify(own).slice(0, 160)}`);
    expect((await status(appOwn)) === "pending" && (await status(appGeneral)) === "pending", "막혔는데 신청 상태가 바뀜");
    expect(!(await jobsOf(s1)).includes(st.presJobId) && !(await jobsOf(pres)).includes(general.id), "막혔는데 직업이 붙음");

    // 대통령끼리 서로 허가 못 함 — 4번을 잠깐 둘째 대통령으로 임명하고 2번(대통령)의 신청을 처리시킨다
    await fdb.doc(`users/${s4}`).update({ appointedJobIds: [st.presJobId] });
    const collude = await call(3, "processJobApplication", { applicationId: appOwn, action: "approve" });
    expect(!collude.ok && /선생님만/.test(collude.msg || ""), `대통령끼리 서로 허가했다 ${JSON.stringify(collude).slice(0, 160)}`);
    await fdb.doc(`users/${s4}`).update({ appointedJobIds: [] });
    expect((await status(appOwn)) === "pending" && !(await jobsOf(pres)).includes(general.id), "담합이 막혔는데 직업이 붙음");

    // 🔌 선생님이 범위를 고른다(화면): 끔 / 일반 직업만 / 권한 직업까지
    //   2026-12-01 사용자 «대통령이 권한 직업까지 승인하게 해줘. 그리고 기능을 끄고 켤 수 있도록»
    const scopeOf = async () => (await fdb.doc(settingPath).get()).data()?.presidentScope;
    const tryBoth = (id) => Promise.all(["approve", "reject"].map((action) => call(1, "processJobApplication", { applicationId: id, action })));
    // 설정 문서가 없는 학급 = 일반 직업만(권한 직업은 선생님이 직접 켜야 열린다)
    for (const r of await tryBoth(appPower)) expect(!r.ok && /선생님만/.test(r.msg || ""), `설정이 없는데 대통령이 권한 직업을 처리했다 ${JSON.stringify(r).slice(0, 160)}`);
    await go(T, "/admin/job-approvals"); await settle(T.page, 2000);
    const sw = (k) => T.page.locator(`[data-testid="president-approval-switch"] button[data-scope="${k}"]`);
    const picked = async () => T.page.locator('[data-testid="president-approval-switch"] button[aria-checked="true"]').getAttribute("data-scope");
    expect((await picked()) === "general", "설정 문서가 없을 때 고른 범위가 «일반 직업만»이 아니다: " + (await picked()));
    await sw("off").click(); await settle(T.page, 1500);
    expect((await scopeOf()) === "off" && (await picked()) === "off", "«끔»을 눌렀는데 저장이 안 됨");
    for (const id of [appGeneral, appPower]) for (const r of await tryBoth(id)) {
      expect(!r.ok && /꺼 두었/.test(r.msg || ""), `꺼졌는데 대통령이 처리했다 ${JSON.stringify(r).slice(0, 160)}`);
    }
    await go(S[1], "/admin/job-approvals"); await settle(S[1].page, 2000);
    expect((await S[1].page.locator('[data-testid="president-approval-off"]').count()) === 1, "꺼졌는데 대통령 화면에 안내가 없다");
    // 학생(대통령 포함)이 설정 문서를 직접 고치면 rules 가 막는다
    for (const i of [1, 3]) {
      const f = await forge(S[i], settingPath, { presidentScope: "all" });
      expect(f === "permission-denied", `${i + 1}번 학생이 승인 설정을 직접 바꿨다: ${f}`);
    }
    expect((await status(appGeneral)) === "pending" && (await status(appPower)) === "pending", "꺼진 동안 신청 상태가 바뀜");
    // 선생님이 «권한 직업까지»로 바꾼다(화면)
    await sw("all").click(); await settle(T.page, 1500);
    expect((await scopeOf()) === "all" && (await picked()) === "all", "«권한 직업까지»를 눌렀는데 저장이 안 됨");

    // ⭐ «대통령» 자리 신청은 범위가 all 이어도 대통령이 허가·거절 못 한다(승인권자는 선생님만 정한다)
    const appPres = await mk(s1, st.presJobId, "대통령", false);
    for (const r of await tryBoth(appPres)) expect(!r.ok && /대통령 자리/.test(r.msg || ""), `대통령이 대통령 자리를 처리했다 ${JSON.stringify(r).slice(0, 160)}`);
    expect((await status(appPres)) === "pending" && !(await jobsOf(s1)).includes(st.presJobId), "막혔는데 대통령 자리 신청이 바뀜");
    await fdb.doc(`jobApplications/${appPres}`).delete();

    // ⭐ 대통령: 권한 직업(판사) 허가 → appointedJobIds 에 붙는다
    const power = await call(1, "processJobApplication", { applicationId: appPower, action: "approve" });
    expect(power.ok && power.data.success, `대통령이 권한 직업을 허가 못 했다 ${JSON.stringify(power).slice(0, 200)}`);
    const u1 = await userDoc(s1);
    expect((await status(appPower)) === "approved" && (u1.appointedJobIds || []).includes(judge.id) && !(u1.selectedJobIds || []).includes(judge.id), "권한 직업이 appointedJobIds 로 안 붙음");
    note("president-power-job-approve", power.data.message);

    // ⭐ 대통령: 남의 일반 직업 허가 → 직업이 붙는다
    const ok = await call(1, "processJobApplication", { applicationId: appGeneral, action: "approve" });
    expect(ok.ok && ok.data.success, `대통령이 일반 직업을 허가 못 했다 ${JSON.stringify(ok).slice(0, 200)}`);
    expect((await status(appGeneral)) === "approved" && (await userDoc(s1)).selectedJobIds.includes(general.id), "허가했는데 직업이 안 붙음");
    note("president-job-approve", ok.data.message);

    // 해임되면 못 한다
    await fdb.doc(`users/${pres}`).update({ appointedJobIds: [] });
    const fired = await call(1, "processJobApplication", { applicationId: appGeneral2, action: "approve" });
    expect(!fired.ok && fired.code === "functions/permission-denied", `해임된 대통령이 허가했다 ${JSON.stringify(fired).slice(0, 160)}`);
    await fdb.doc(`users/${pres}`).update({ appointedJobIds: [st.presJobId] });
    // ⭐ 거절도 된다(일반 직업)
    const rej = await call(1, "processJobApplication", { applicationId: appGeneral2, action: "reject" });
    expect(rej.ok && (await status(appGeneral2)) === "rejected", `대통령이 일반 직업을 거절 못 했다 ${JSON.stringify(rej).slice(0, 160)}`);

    // ⭐ 화면: 대통령 사이드바에 «직업 승인»이 있고, 권력직 신청 줄은 «선생님만»
    await go(S[1], "/admin/job-approvals"); await settle(S[1].page, 2000);
    const txt = await S[1].page.evaluate(() => document.body.innerText);
    expect(/직업 승인/.test(txt) && !/선생님과 대통령만/.test(txt), "대통령에게 직업 승인 화면이 안 열림");
    await go(S[3], "/admin/job-approvals"); await settle(S[3].page, 1500);
    expect(/선생님과 대통령만/.test(await S[3].page.evaluate(() => document.body.innerText)), "일반 학생에게 직업 승인 화면이 열렸다");

    // 뒷정리 — 다음 시나리오에 직업·신청이 남지 않게
    await fdb.doc(`users/${s1}`).update({ selectedJobIds: before1.selectedJobIds || [], appointedJobIds: before1.appointedJobIds || [] });
    for (const id of [appGeneral, appGeneral2, appPower, appOwn]) await fdb.doc(`jobApplications/${id}`).delete();
    await general.delete(); await general2.delete();
    await fdb.doc(settingPath).delete();
    if (madeJudge) await judge.delete();
  });
  await step("president: 스스로 고른 대통령·일반 학생은 서버가 거절", async () => {
    const before = JSON.stringify([(await userDoc(st.students[0].uid)).cash, (await userDoc(st.students[0].uid)).coupons || 0]);
    for (const i of [2, 3]) for (const fn of ["adminCashAction", "adminCouponAction"]) {
      const r = await call(i, fn, { targetUserIds: [st.students[0].uid], action: "send", amountType: "fixed", amount: 1, idempotencyKey: key() });
      expect(!r.ok && r.code === "functions/permission-denied", `${i + 1}번 학생 ${fn} 거절 안 됨 ${JSON.stringify(r).slice(0, 160)}`);
    }
    const after = JSON.stringify([(await userDoc(st.students[0].uid)).cash, (await userDoc(st.students[0].uid)).coupons || 0]);
    expect(before === after, `거절됐는데 잔액이 바뀜 ${before} → ${after}`);
  });
  expectRejections = false;
}

// ══ 시나리오: 국세청장 = 세금정산(2026-11-17 사용자 «이 세금정산 기능을 국세청장에게도 줘») ══
//   교사가 임명한 «국세청 직원»만 된다(스스로 고른 국세청 직원·일반 학생은 서버가 거절). 본인 줄은 건너뛴다. 벌금은 국고로.
if (want("taxchief")) {
  const call = (i, name, data) => S[i].page.evaluate(async ({ name, data }) => {
    const m = await import("/src/firebase.js");
    try { const r = await m.httpsCallable(m.functions, name)(data); return { ok: true, data: r.data }; }
    catch (e) { return { ok: false, code: e.code, msg: String(e.message).slice(0, 160) }; }
  }, { name, data });
  const key = () => `e2e-${RUN}-${Math.random().toString(36).slice(2, 12)}`;
  await step("taxchief: 임명·자가선택 준비", async () => {
    let job = (await fdb.collection("jobs").where("classCode", "==", st.classCode).where("title", "==", "국세청장").get()).docs[0];
    if (!job) { const ref = fdb.collection("jobs").doc(); await ref.set({ classCode: st.classCode, title: "국세청장", salary: 0, active: true }); job = await ref.get(); }
    await fdb.doc(`users/${st.students[1].uid}`).update({ appointedJobIds: [job.id] }); // 2번 = 교사 임명
    await fdb.doc(`users/${st.students[2].uid}`).update({ selectedJobIds: [job.id] });  // 3번 = 스스로 고름(인정 안 됨)
    // 직업을 방금 새로 만들었다 — 화면이 들고 있던 옛 직업 목록을 버린다
    for (const i of [1, 2]) await S[i].page.evaluate(async (cc) => { (await import("/src/services/globalCacheService.js")).default.invalidate(`jobs_${cc}`); }, st.classCode);
  });
  await step("taxchief: 메뉴·화면·국세청 바로가기가 열린다(임명) / 안 열린다(자가선택)", async () => {
    await go(S[1], "/admin/tax-settlement"); await settle(S[1].page, 1500);
    const t = await S[1].page.evaluate(() => ({ denied: !!document.querySelector("[data-tax-denied]"), note: !!document.querySelector("[data-tax-chief-note]"), menu: [...document.querySelectorAll("a,button")].some((e) => e.textContent.trim() === "세금정산"), read: /사진 (올리기|찍기|고르기)|정산표/.test(document.body.innerText) }));
    note("taxchief-page", t);
    expect(!t.denied && t.note && t.read, `임명 국세청장인데 세금정산 화면이 막혔다 ${JSON.stringify(t)}`);
    expect(t.menu, "임명 국세청장 사이드바에 세금정산 메뉴 없음");
    await go(S[1], "/national-tax"); await settle(S[1].page, 1500);
    const link = await S[1].page.locator("[data-tax-settle-link]").count();
    note("taxchief-nts-link", link);
    await go(S[2], "/admin/tax-settlement"); await settle(S[2].page, 1500);
    expect(await S[2].page.locator("[data-tax-denied]").count() === 1, "스스로 고른 국세청 직원에게 세금정산 화면이 열렸다");
  });
  await step("taxchief: 정산 — 벌금은 국고로·상금은 국고에서·본인 줄은 건너뜀", async () => {
    const s1 = st.students[0].uid, me = st.students[1].uid, s4 = st.students[3].uid, t = st.teacherUid;
    const [a0, m0, d0, t0] = await Promise.all([s1, me, s4, t].map(async (u) => (await userDoc(u)).cash));
    const c40 = (await userDoc(s4)).coupons || 0;
    // 국세청장은 이 학급에서 읽은 사진에만 묶인다 — 사진 없이(해시 없음·읽지 않은 해시)는 거절
    const hash = (RUN + "0".repeat(32)).replace(/[^0-9a-f]/g, "0").slice(0, 32);
    expectRejections = true;
    const noPhoto = await call(1, "applyTaxSettlement", { items: [{ userId: s1, fine: 0, prize: 100, coupon: 0 }], idempotencyKey: key() });
    const unread = await call(1, "applyTaxSettlement", { items: [{ userId: s1, fine: 0, prize: 100, coupon: 0 }], idempotencyKey: key(), sheetHash: hash });
    expectRejections = false;
    expect(!noPhoto.ok && noPhoto.code === "functions/failed-precondition" && !unread.ok && unread.code === "functions/failed-precondition", `사진 없는 국세청장 정산이 통과 ${JSON.stringify([noPhoto, unread]).slice(0, 240)}`);
    await fdb.doc(`taxSheetReads/${st.classCode}_${hash}`).set({ classCode: st.classCode, sheetHash: hash, readBy: me, byChief: true });
    const items = [{ userId: s1, fine: 700, prize: 0, coupon: 0 }, { userId: me, fine: 0, prize: 5000, coupon: 0 }, { userId: s4, fine: 0, prize: 300, coupon: 2 }];
    const k1 = key();
    const r = await call(1, "applyTaxSettlement", { items, idempotencyKey: k1, label: "e2e 국세청장", sheetHash: hash });
    const retry = await call(1, "applyTaxSettlement", { items, idempotencyKey: k1, label: "e2e 국세청장", sheetHash: hash }); // 같은 번호 다시 = 건너뜀
    const again = await call(1, "applyTaxSettlement", { items, idempotencyKey: key(), label: "e2e 국세청장", sheetHash: hash }); // 번호만 바꿔 같은 사진 = 거절
    note("taxchief-repeat", { retry: retry.data, again: again.data });
    expect(retry.ok && retry.data.count === 0 && again.ok && again.data.count === 0 && again.data.failures.length === 2 && /이미 정산/.test(again.data.failures[0].reason), `같은 사진 거듭 정산 ${JSON.stringify([retry, again]).slice(0, 300)}`);
    const [a1, m1, d1, t1] = await Promise.all([s1, me, s4, t].map(async (u) => (await userDoc(u)).cash));
    const c41 = (await userDoc(s4)).coupons || 0;
    note("taxchief-apply", { r: r.data || r, s1: a1 - a0, me: m1 - m0, s4: d1 - d0, coupon4: c41 - c40, treasury: t1 - t0 });
    expect(r.ok && r.data.count === 2 && r.data.skipped.some((x) => x.userId === me), `정산 결과 ${JSON.stringify(r).slice(0, 240)}`);
    expect(a1 - a0 === -700 && m1 === m0 && d1 - d0 === 300 && c41 - c40 === 2 && t1 - t0 === 400, `잔액 변화 1번 ${a1 - a0} 본인 ${m1 - m0} 4번 ${d1 - d0}/${c41 - c40} 국고 ${t1 - t0}`);
    const log = (await fdb.collection("activity_logs").where("userId", "==", s1).where("type", "==", "벌금 납부").get()).docs.map((d) => d.data()).find((x) => x.metadata?.label === "e2e 국세청장");
    expect(log && log.metadata.byChief === true && log.metadata.issuedBy === me, `거래내역에 국세청장 표시 없음 ${JSON.stringify(log?.metadata)}`);
    // 사진 읽기도 권한은 통과(빈 사진이라 입력 오류로 끝난다 — 외부 AI 를 부르지 않는다)
    expectRejections = true;
    const rd = await call(1, "readTaxSheet", { image: "x" });
    expectRejections = false;
    expect(!rd.ok && rd.code === "functions/invalid-argument", `국세청장 사진 읽기 권한 ${JSON.stringify(rd)}`);
  });
  await step("taxchief: 다른 국세청장 줄은 못 넣는다 · 국세청장 판독은 하루 10번", async () => {
    const job = (await fdb.collection("jobs").where("classCode", "==", st.classCode).where("title", "==", "국세청 직원").get()).docs[0];
    const other = st.students[3].uid; const before = (await userDoc(other)).cash;
    await fdb.doc(`users/${other}`).update({ appointedJobIds: [job.id] });
    const hash = ("f" + RUN + "0".repeat(32)).replace(/[^0-9a-f]/g, "1").slice(0, 32);
    await fdb.doc(`taxSheetReads/${st.classCode}_${hash}`).set({ classCode: st.classCode, sheetHash: hash });
    const r = await call(1, "applyTaxSettlement", { items: [{ userId: other, fine: 0, prize: 900, coupon: 0 }], idempotencyKey: key(), sheetHash: hash });
    await fdb.doc(`users/${other}`).update({ appointedJobIds: [] });
    expect(r.ok && r.data.count === 0 && r.data.failures.length === 1 && (await userDoc(other)).cash === before, `국세청장끼리 넣어 주기 ${JSON.stringify(r).slice(0, 200)}`);
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    await fdb.doc(`taxSheetUsage/${st.classCode}_${day}`).set({ classCode: st.classCode, count: 3, chiefCount: 10 });
    expectRejections = true;
    const rd = await call(1, "readTaxSheet", { image: "a".repeat(2000) });
    expectRejections = false;
    expect(!rd.ok && rd.code === "functions/resource-exhausted", `국세청장 판독 한도 ${JSON.stringify(rd).slice(0, 160)}`);
    await fdb.doc(`taxSheetUsage/${st.classCode}_${day}`).delete();
  });
  expectRejections = true;
  await step("taxchief: 스스로 고른 국세청 직원·일반 학생은 서버가 거절", async () => {
    const before = (await userDoc(st.students[0].uid)).cash;
    for (const i of [2, 3]) {
      const r = await call(i, "applyTaxSettlement", { items: [{ userId: st.students[0].uid, fine: 0, prize: 1000, coupon: 0 }], idempotencyKey: key() });
      expect(!r.ok && r.code === "functions/permission-denied", `${i + 1}번 학생 정산 거절 안 됨 ${JSON.stringify(r).slice(0, 160)}`);
      const rd = await call(i, "readTaxSheet", { image: "x" });
      expect(!rd.ok && rd.code === "functions/permission-denied", `${i + 1}번 학생 사진 읽기 거절 안 됨 ${JSON.stringify(rd).slice(0, 160)}`);
    }
    expect((await userDoc(st.students[0].uid)).cash === before, "거절됐는데 잔액이 바뀜");
  });
  await step("taxchief: 주간 세금 징수 — 임명된 국세청장만", async () => {
    const no = await call(2, "collectWeeklyTaxesByOfficer", {});
    expect(!no.ok && no.code === "functions/permission-denied", `스스로 고른 국세청장이 세금을 걷었다 ${JSON.stringify(no)}`);
    const yes = await call(1, "collectWeeklyTaxesByOfficer", {});
    expect(yes.ok, `임명된 국세청장 징수 실패 ${JSON.stringify(yes)}`);
  });
  expectRejections = false;
}

report.state = { classCode: st.classCode, students: st.students.map((s) => `${s.id}:${s.uid}`) };
report.findings = findings;
report.finishedAt = new Date().toISOString();
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
await browser.close();

console.log(report.steps.map((s) => `${s.ok ? "✅" : "❌"} ${s.name} ${s.ms}ms${s.error ? " — " + s.error.split("\n")[0] : ""}`).join("\n"));
const groups = new Map();
for (const f of findings) { const k = `${f.who} ${f.type} | ${f.text.slice(0, 160)}`; groups.set(k, (groups.get(k) || []).concat(f.path)); }
for (const [k, v] of groups) console.log(`  ${v.length}× ${k} @ ${[...new Set(v)].slice(0, 4).join(",")}`);
console.log(JSON.stringify(report.notes));
console.log(findings.length ? `E2E FAIL findings=${findings.length} (상세 ${OUT}/report.json)` : `E2E PASS console_errors=0 base=${BASE}`);
process.exit(findings.length ? 1 : 0);
