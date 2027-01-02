// scripts/e2e/rent-probe.mjs — 부동산을 화면으로 돌려 본다(에뮬레이터 전용, run.mjs 다음에): 선생님 추천값 저장 → 구매 → 월세 걷기 → 받기 → 알림.
import { fillClassCode } from "./_login.mjs";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const ROOT = new URL("../../", import.meta.url).pathname, BASE = "http://127.0.0.1:5199", OUT = process.env.E2E_OUT || "/tmp/alchan-e2e"; mkdirSync(OUT, { recursive: true });
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const admin = createRequire(ROOT + "functions/package.json")("firebase-admin"); admin.initializeApp({ projectId: "inconomysu-class" });
const db = admin.firestore(); let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const T = (await db.collection("users").where("isAdmin", "==", true).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "") && u.classCode !== "미지정").sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
const C = T.classCode, S = (await db.collection("users").where("classCode", "==", C).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => !u.isAdmin).sort((a, b) => a.studentNumber - b.studentNumber);
const old = admin.firestore.Timestamp.fromMillis(Date.now() - 7 * 864e5), props = db.collection(`classes/${C}/realEstateProperties`);
for (const d of (await props.get()).docs) await d.ref.delete();
for (let i = 1; i <= 12; i++) await props.doc(String(i)).set({ id: String(i), price: 105686816, rent: 528436, owner: "government", ownerName: "정부", tenant: null, tenantId: null, tenantName: null, forSale: false, salePrice: 0, lastRentPayment: null, classCode: C });
const live = (i, s) => props.doc(String(i)).update({ tenant: s.name, tenantId: s.uid, tenantName: s.name, lastRentPayment: old });
await live(3, S[0]); await live(4, S[2]); await db.doc(`classes/${C}/realEstateSettings/settingsDoc`).set({ totalProperties: 12, basePrice: 105686816, rentPercentage: 0.5, layoutColumns: 6 });
for (const [i, c] of [[0, 5e6], [1, 5e7], [2, 3e5]]) await db.doc(`users/${S[i].uid}`).update({ cash: c, hasSetNickname: true, rentInbox: admin.firestore.FieldValue.delete(), rentNotice: admin.firestore.FieldValue.delete(), pendingTaxSummary: admin.firestore.FieldValue.delete() });
const b = await chromium.launch(), errs = [];
const login = async (no, vp = { width: 1440, height: 900 }) => {
  const p = await (await b.newContext({ locale: "ko-KR", viewport: vp })).newPage(); p.setDefaultTimeout(180000); p.on("pageerror", (e) => errs.push(e.message));
  // 출석·앱 설치·경제 이벤트 창이 늦게 떠서 화면을 가린다(run.mjs closeLatePopups 와 같은 방식)
  for (const name of [/^오늘은 닫기$/, /^나중에$/, /^받기! 🎉$/, /^확인했어요( ✓)?$/]) await p.addLocatorHandler(p.getByRole("button", { name }).first(), (l) => l.evaluate((e) => e.click(), null, { timeout: 3000 }).catch(() => {}), { noWaitAfter: true });
  await p.goto(BASE + "/login");
  if (!no) { await p.getByRole("button", { name: "선생님" }).first().click(); await p.getByPlaceholder("이메일을 입력하세요").fill(T.email); await p.getByPlaceholder("비밀번호를 입력하세요").fill("teach1234"); }
  else { await p.getByPlaceholder("예: alchan01").fill(String(no)); await fillClassCode(p, C); await p.getByPlaceholder("비밀번호를 입력하세요").fill(`pass${String(no).repeat(4)}`); }
  await p.getByRole("button", { name: /^로그인/ }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login")); return p;
};
const go = async (p, path) => { await p.goto(BASE + path); await p.waitForTimeout(6000); await p.evaluate(() => document.querySelectorAll("[data-welcome-popup]").forEach((e) => e.remove())); };
const user = async (s) => (await db.doc(`users/${s.uid}`).get()).data(), prop = async (i) => (await props.doc(String(i)).get()).data();
const until = async (f, m) => { for (let i = 0; i < 90; i++) { if (await f()) return ok(true, m); await new Promise((r) => setTimeout(r, 1000)); } ok(false, m); };
const nums = S.map((s) => s.studentNumber);
try {
  const t = await login(null); await go(t, "/real-estate");
  await t.locator(".admin-btn.settings", { hasText: "관리자 설정" }).click(); await t.getByRole("button", { name: /추천값 넣기/ }).click(); await t.screenshot({ path: `${OUT}/re-admin.png` }); await t.getByRole("button", { name: /설정 저장/ }).click();
  await until(async () => (await prop(3)).price === 12000000 && (await prop(3)).rent === 1200000, "추천값 저장: 1,200만 · 월세 120만");
  const st = (await db.doc(`classes/${C}/realEstateSettings/settingsDoc`).get()).data(); ok(st.maxOwned === 2 && st.rentDay === 5 && st.tenantFirstUntil?.toMillis() > Date.now(), "2채 · 금요일 · 살던 학생 우선 일주일");
  await db.doc(`classes/${C}/realEstateSettings/settingsDoc`).update({ tenantFirstUntil: admin.firestore.FieldValue.delete() });
  const o = await login(nums[1]); await go(o, "/real-estate"); await o.screenshot({ path: `${OUT}/re-empty.png`, fullPage: true });
  const box = await o.evaluate(() => { const a = document.querySelector(".property-layout").getBoundingClientRect(), m = document.querySelector("[data-testid=my-real-estate]").getBoundingClientRect(); return m.top - a.bottom; }); ok(box >= 0 && box < 60, `«내 부동산»이 전체 부동산 바로 아래(${Math.round(box)}px)`);
  for (const i of [3, 4]) { await o.locator(".layout-cell").nth(i - 1).click(); if (i === 3) await o.screenshot({ path: `${OUT}/re-buy.png` }); await o.locator(".quick-action-modal").getByRole("button", { name: /^구매하기/ }).click(); await until(async () => (await prop(i)).owner === S[1].uid, `${i}번 집을 샀다`); await o.waitForTimeout(3000); }
  ok((await prop(3)).tenantId === S[0].uid && (await prop(4)).tenantId === S[2].uid, "세입자는 그대로 산다");
  await go(t, "/real-estate"); await t.locator(".admin-btn.collect").click(); await t.getByRole("button", { name: "월세 걷기", exact: true }).last().click();
  await until(async () => (await user(S[1])).rentInbox?.total === 1500000, "월세 걷기: 120만 + 30만(모자란 학생)이 쌓였다"); await t.waitForTimeout(1500); await t.screenshot({ path: `${OUT}/re-collected.png` });
  const a = await login(nums[0], { width: 390, height: 844 }); await a.getByTestId("rent-notice").waitFor(); const at = await a.getByTestId("rent-notice").innerText(); ok(/120만/.test(at) && /38[01]만/.test(at), `세입자 알림: ${at.replace(/\s+/g, " ")}`); await a.screenshot({ path: `${OUT}/re-notice.png` });
  await a.getByRole("button", { name: "확인", exact: true }).last().click(); await until(async () => !(await user(S[0])).rentNotice, "확인을 누르면 알림이 사라진다");
  await go(a, "/real-estate"); await a.screenshot({ path: `${OUT}/re-tenant-phone.png`, fullPage: true });
  const p3 = await login(nums[2]); await p3.getByTestId("rent-notice").waitFor(); ok(/90만.*밀렸어요/.test((await p3.getByTestId("rent-notice").innerText()).replace(/\s+/g, " ")), "모자란 학생: 밀린 90만을 알려 준다"); ok((await user(S[2])).cash >= 0, "마이너스로 내려가지 않는다");
  await go(o, "/dashboard/tasks"); await o.getByTestId("rent-inbox-banner").waitFor(); ok(/150만/.test(await o.getByTestId("rent-inbox-banner").innerText()), "집주인 첫 화면: 월세 150만이 기다린다"); await o.screenshot({ path: `${OUT}/re-banner.png` });
  await o.getByRole("link", { name: "받으러 가기" }).click(); const before = (await user(S[1])).cash; await o.getByRole("button", { name: "월세 받기" }).click(); await o.getByText("이 들어왔어요!").waitFor(); await o.waitForTimeout(1500); await o.screenshot({ path: `${OUT}/re-got.png`, fullPage: true });
  const after = await user(S[1]); ok(after.cash === before + 1500000 && !after.rentInbox, "월세 받기: 현금 +150만, 받을 월세는 비었다");
  await o.setViewportSize({ width: 390, height: 844 }); await o.waitForTimeout(800); await o.screenshot({ path: `${OUT}/re-got-phone.png`, fullPage: true });
  ok(errs.length === 0, `화면 오류 ${errs.length} ${errs[0] || ""}`);
} catch (e) { console.log("❌ 중단:", e.message.slice(0, 1500)); bad++; } finally { await b.close(); }
console.log(bad ? `RENT PROBE FAIL ${bad}` : "RENT PROBE PASS"); process.exit(bad ? 1 : 0);
