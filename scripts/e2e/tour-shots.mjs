// scripts/e2e/tour-shots.mjs — 주요 화면을 여러 폭에서 찍는다(고치기 전·뒤를 나란히 보는 용). 에뮬레이터의 지어낸 학생만 나온다.
//   E2E_BASE=… node scripts/e2e/tour-shots.mjs --out=/tmp/shots/after [--widths=360,1280] [--only=이름,이름] [--full]
//   run.mjs → seed-rich.mjs → seed-newcomer.mjs --nickname 다음에 돌린다.
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fillClassCode } from "./_login.mjs";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = process.env.E2E_BASE || "http://127.0.0.1:5199", OUT = arg("out", "/tmp/alchan-tour");
const WIDTHS = arg("widths", "360,600,768,1280").split(",").map(Number), ONLY = arg("only", "").split(",").filter(Boolean);
const HEIGHT = { 360: 740, 412: 915, 600: 900, 768: 1024, 1024: 768, 1280: 800, 1920: 1080 };
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
admin.initializeApp({ projectId: process.env.E2E_PROJECT || "inconomysu-class" });
const teachers = (await admin.firestore().collection("users").where("isAdmin", "==", true).get()).docs.map((d) => d.data())
  .filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "")).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
const T = teachers[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 직업 고르기는 주소가 없다 — 첫 화면에서 눌러 들어간다
const pickJob = async (p) => { await p.getByRole("button", { name: /직업 고르러 가기|신청한 직업 보기|직업 선택하기|직업 추가\/선택/ }).first().click(); await sleep(2500); };
const TOUR = [
  ["new-home", "new", "/dashboard/tasks"], ["new-jobs", "new", "/dashboard/tasks", pickJob], ["new-shop", "new", "/item-shop"], ["new-bank", "new", "/banking"],
  ["stu-home", "student", "/dashboard/tasks"], ["stu-shop", "student", "/item-shop"], ["stu-bank", "student", "/banking"], ["stu-board", "student", "/learning-board"], ["stu-assets", "student", "/my-assets"],
  ["tea-home", "teacher", "/dashboard/tasks"], ["tea-approvals", "teacher", "/admin/approvals"],
  ...["/coupon-goal", "/my-items", "/personal-shop", "/group-purchase", "/avatar-shop", "/stock-trading", "/auction", "/real-estate", "/organization-chart", "/national-assembly", "/court", "/police", "/national-tax", "/personal-board", "/learning-board/music-request", "/learning-sites", "/kkamji", "/my-profile"].map((r) => [`stu${r.replace(/\//g, "-")}`, "student", r]),
].filter(([n]) => !ONLY.length || ONLY.some((o) => n === o || (o.endsWith("*") && n.startsWith(o.slice(0, -1)))));
async function settle(p) {
  for (let i = 0; i < 120; i++) { if (!(await p.evaluate(() => !document.querySelector("main") || /로딩 중|불러오는 중/.test(document.body?.innerText || "")).catch(() => true))) break; await sleep(500); }
  await sleep(2500);
}
async function dismiss(p) { for (let i = 0; i < 8; i++) { const hit = await p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((e) => /^(오늘은 닫기|나중에|확인했어요( ✓)?|받기! 🎉|확인)$/.test(e.innerText.trim()) && e.getClientRects().length); if (b) b.click(); return !!b; }).catch(() => false); await sleep(hit ? 1500 : 500); if (!hit && i > 1) break; } await sleep(4500); }
const b = await chromium.launch({ headless: true });
const login = {
  async teacher(p) { await p.getByRole("button", { name: "선생님" }).first().click(); await p.getByPlaceholder("이메일을 입력하세요").fill(T.email); await p.getByPlaceholder("비밀번호를 입력하세요").fill("teach1234"); },
  student: (p) => byNumber(p, "2", "pass2222"), new: (p) => byNumber(p, process.env.NEWCOMER_NO || "27", `pass${(process.env.NEWCOMER_NO || "27").repeat(2)}`),
};
async function byNumber(p, no, pw) { await p.getByPlaceholder("예: alchan01").fill(no); await fillClassCode(p, T.classCode); await p.getByPlaceholder("비밀번호를 입력하세요").fill(pw); }
let bad = 0;
for (const who of [...new Set(TOUR.map((t) => t[1]))]) {
  const ctx = await b.newContext({ locale: "ko-KR", viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("alchan_welcome_never_show", "true"); } catch { /* */ } addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = ".firebase-emulator-warning{display:none!important}"; document.head.appendChild(s); }); });
  const p = await ctx.newPage(); p.setDefaultTimeout(90000);
  await p.goto(`${BASE}/login`); await login[who](p); await p.getByRole("button", { name: /^로그인/ }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login")); await settle(p); await dismiss(p);
  for (const [name, w0, path, act] of TOUR) {
    if (w0 !== who) continue;
    try {
      await p.setViewportSize({ width: WIDTHS[0], height: HEIGHT[WIDTHS[0]] || 800 });
      await p.goto(BASE + path); await settle(p); if (act) await act(p);
      for (const w of WIDTHS) { await p.setViewportSize({ width: w, height: HEIGHT[w] || 800 }); await sleep(900); mkdirSync(`${OUT}/${w}`, { recursive: true }); await p.screenshot({ path: `${OUT}/${w}/${name}.png`, fullPage: process.argv.includes("--full") }); }
    } catch (e) { bad++; console.log("❌", name, String(e).split("\n")[0]); }
  }
  await ctx.close();
}
await b.close(); console.log(`찍음 ${TOUR.length - bad}/${TOUR.length} → ${OUT}`); process.exit(bad ? 1 : 0);
