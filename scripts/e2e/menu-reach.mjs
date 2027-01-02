// scripts/e2e/menu-reach.mjs — 메뉴를 접고 옮긴 뒤에도 모든 화면에 «전체»에서 닿는지, 역할마다 실제로 눌러 본다(2027-01).
//   역할: 학생 · 위임받은 학생 · 국무총리 · 대통령 · 메뉴가 잠긴 학급의 학생 · 선생님. 바꾼 권한은 끝나면 되돌린다.
//   실행: E2E_BASE=http://127.0.0.1:5199 node scripts/e2e/menu-reach.mjs   (run.mjs → seed-newcomer.mjs --nickname 다음)
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { loginStudentPage, loginTeacherPage } from "./_login.mjs";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
if (!/^127\.0\.0\.1|^localhost/.test(process.env.FIRESTORE_EMULATOR_HOST)) throw new Error("에뮬레이터에서만 돌린다");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:5199", NO = process.env.NEWCOMER_NO || "27";
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");
admin.initializeApp({ projectId: process.env.E2E_PROJECT || "inconomysu-class" });
const db = admin.firestore();
const users = (await db.collection("users").get()).docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
const T = users.filter((u) => u.isAdmin && /^teacher\d+@e2e\.test$/.test(u.email || "")).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
const me = users.find((u) => u.classCode === T.classCode && String(u.studentNumber) === NO);
if (!me) throw new Error("새 학생이 없다 — seed-newcomer.mjs --nickname 먼저");
// 메뉴 정의에서 바로 읽는다(아이콘 묶음 때문에 모듈로는 못 부른다)
const src = readFileSync(new URL("../../src/config/menuItems.js", import.meta.url), "utf8");
const items = src.slice(src.indexOf("ALCHAN_MENU_ITEMS = ["), src.indexOf("export const CATEGORY_LABELS")).split(/\n {2}\{\n/).map((b) => ({
  id: /\bid: "([^"]+)"/.exec(b)?.[1], path: /\bpath: "([^"]+)"/.exec(b)?.[1], admin: /adminOnly: true/.test(b), sup: /superAdminOnly: true/.test(b), dele: /delegatedOnly: "([^"]+)"/.exec(b)?.[1], kkamji: /kkamjiOnly: true/.test(b),
})).filter((i) => i.path);
const kkamjiOn = (await db.doc(`kkamji/${T.classCode}`).get()).data()?.enabled === true;
const student = items.filter((i) => !i.admin && !i.sup && !i.dele && (!i.kkamji || kkamjiOn)).map((i) => i.path).concat("/learning-sites");
const jobOf = async (title) => {
  const hit = (await db.collection("jobs").where("classCode", "==", T.classCode).get()).docs.find((d) => d.data().title === title);
  if (hit) return hit.id;
  const ref = await db.collection("jobs").add({ classCode: T.classCode, title, active: true, appointedOnly: true, tasks: [], __reach: true }); return ref.id;
};
const pm = await jobOf("국무총리"), pres = await jobOf("대통령");
const clean = { appointedJobIds: [], delegatedPermissions: {} };
const lockRef = db.doc(`settings/menuLocks_${T.classCode}`), lockOld = (await lockRef.get()).data();
const ROLES = [
  ["학생", clean, student],
  ["위임받은 학생", { ...clean, delegatedPermissions: { taskApproval: true, moneyTransfer: true, couponTransfer: true } }, [...student, "/admin/approvals", "/admin/money-transfer", "/admin/coupon-transfer"]],
  ["국무총리", { ...clean, appointedJobIds: [pm] }, [...student, "/admin/approvals"]],
  ["대통령", { ...clean, appointedJobIds: [pres] }, [...student, "/admin/money-transfer", "/admin/coupon-transfer", "/admin/job-approvals"]],
  ["잠긴 학급", clean, student.filter((p) => !["/banking", "/auction"].includes(p)), ["banking", "auction"]],
];
const b = await chromium.launch(); let bad = 0;
const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const settle = async (p) => { await p.waitForFunction(() => document.querySelector("aside") && !/로딩 중|불러오는 중/.test(document.body.innerText), null, { timeout: 120000 }); await p.waitForTimeout(3500); };
// 저절로 뜨는 창(출석 보상 등)은 늦게도 뜬다 — 뜨면 닫고 이어 간다
const closers = async (p) => { for (const name of ["받기! 🎉", "확인했어요", "확인했어요 ✓", "나중에", "확인"]) await p.addLocatorHandler(p.getByRole("button", { name, exact: true }).first(), (l) => l.evaluate((e) => e.click()), { noWaitAfter: true }); };
/** 묶음을 하나씩 펴며 보이는 단추를 모은다 → 그 단추를 눌러 어느 주소로 가는지 본다 */
async function reach(p, width) {
  const openMenu = async () => { if (width < 1024) { await p.getByRole("button", { name: /^(전체|메뉴)$/ }).last().click(); await p.waitForTimeout(600); } };
  const expand = async () => p.evaluate(async () => { for (const id of ["teacher-more", "teacher-browse"]) { const e = document.querySelector(`aside [data-testid="${id}"][aria-expanded="false"]`); if (e) { e.click(); await new Promise((r) => setTimeout(r, 400)); } } });
  const groups = async () => p.evaluate(() => [...document.querySelectorAll("aside nav button[aria-expanded]:not([data-testid])")].map((x) => x.innerText.trim().split("\n")[0]));
  const visible = () => p.evaluate(() => [...document.querySelectorAll("aside nav button:not([aria-expanded])")].filter((x) => !x.closest("[inert]") && x.getClientRects().length).map((x) => x.innerText.trim().replace(/\s+\d+\+?$/, "")).map((n, i, all) => `${n}#${all.slice(0, i).filter((m) => m === n).length}`));
  const paths = new Set();
  await openMenu(); await expand();
  const names = [null, ...(await groups())];
  const done = new Set();
  for (const g of names) {
    for (;;) {
      await settle(p); if (!(await p.locator("aside").evaluate((e) => !e.inert))) await openMenu(); await expand();
      if (g) { const btn = p.locator("aside nav button[aria-expanded]").filter({ hasText: g }).first(); if ((await btn.getAttribute("aria-expanded")) === "false") { await btn.evaluate((e) => e.click()); await p.waitForTimeout(500); } }
      const next = (await visible()).find((n) => !done.has(n)); if (!next) break; done.add(next);
      await p.evaluate((key) => { const [n, k] = key.split("#"); [...document.querySelectorAll("aside nav button:not([aria-expanded])")].filter((x) => !x.closest("[inert]") && x.getClientRects().length && x.innerText.trim().replace(/\s+\d+\+?$/, "") === n)[k].click(); }, next);
      await p.waitForTimeout(700); paths.add(new URL(p.url()).pathname);
    }
  }
  return paths;
}
const login = async (who, width) => {
  const ctx = await b.newContext({ locale: "ko-KR", viewport: { width, height: width < 1024 ? 740 : 800 } }); const p = await ctx.newPage(); p.setDefaultTimeout(90000); await closers(p);
  await ctx.addInitScript(() => { addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = ".firebase-emulator-warning{display:none!important}"; document.head.appendChild(s); }); });
  if (who === "t") await loginTeacherPage(p, BASE, { email: T.email, password: "teach1234" }); else await loginStudentPage(p, BASE, { number: NO, classCode: T.classCode, password: `pass${NO}${NO}` });
  await settle(p); return [ctx, p];
};
try {
  for (const [name, set, want, locks] of ROLES) {
    await me.ref.update(set);
    await lockRef.set({ lockedItemIds: locks || [] }, { merge: true });
    const [ctx, p] = await login("s", 360); const got = await reach(p, 360);
    const miss = want.filter((x) => !got.has(x)); ok(miss.length === 0, `${name}: ${want.length}곳 중 ${want.length - miss.length}곳에 닿음${miss.length ? ` · 못 닿음 ${miss}` : ""}`);
    if (locks) ok(!got.has("/banking") && !got.has("/auction"), "잠근 은행·경매장은 메뉴에 없다");
    await ctx.close();
  }
  await lockRef.set({ lockedItemIds: [] }, { merge: true });
  const [ctx, p] = await login("t", 1280); const got = await reach(p, 1280);
  const want = [...new Set([...student, ...items.filter((i) => i.admin && !i.sup).map((i) => i.path)])], miss = want.filter((x) => !got.has(x));
  ok(miss.length === 0, `선생님: ${want.length}곳 중 ${want.length - miss.length}곳에 닿음${miss.length ? ` · 못 닿음 ${miss}` : ""}`);
  await ctx.close();
} finally {
  await me.ref.update({ appointedJobIds: me.appointedJobIds || [], delegatedPermissions: me.delegatedPermissions || {} });
  if (lockOld) await lockRef.set(lockOld); else await lockRef.delete();
  for (const d of (await db.collection("jobs").where("__reach", "==", true).get()).docs) await d.ref.delete();
}
await b.close(); console.log(bad ? `MENU-REACH FAIL ${bad}` : "MENU-REACH PASS"); process.exit(bad ? 1 : 0);
