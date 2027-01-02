// scripts/e2e/sellback-probe.mjs — 학생 화면에서 «국고에 팔기»를 눌러 안내한 돈 = 들어온 돈인지 본다(에뮬레이터 전용, run.mjs 다음에).
import { fillClassCode } from "./_login.mjs";
import { createRequire } from "node:module";
const ROOT = new URL("../../", import.meta.url).pathname, BASE = "http://127.0.0.1:5199", OUT = process.env.E2E_OUT || "/tmp/alchan-e2e";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const admin = createRequire(ROOT + "functions/package.json")("firebase-admin"); admin.initializeApp({ projectId: "inconomysu-class" });
const db = admin.firestore(); let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const T = (await db.collection("users").where("isAdmin", "==", true).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => /^teacher\d+@e2e\.test$/.test(u.email || "") && u.classCode !== "미지정").sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
const C = T.classCode, S = (await db.collection("users").where("classCode", "==", C).get()).docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => !u.isAdmin).sort((a, b) => a.studentNumber - b.studentNumber)[0];
await db.doc(`users/${S.uid}`).update({ hasSetNickname: true, pendingTaxSummary: admin.firestore.FieldValue.delete() });
const item = async (id, s, inv) => { await db.doc(`storeItems/${id}`).set({ name: id, icon: "🍪", category: "간식", type: "general", classCode: C, available: true, stock: 5, initialStock: 10, ...s }); await db.doc(`users/${S.uid}/inventory/${id}`).set({ itemId: id, name: id, icon: "🍪", quantity: 3, ...inv }); };
await item("장사과자", { price: 10000, fairPrice: 10000, basePrice: 1000 }, { lastPurchaseUnitPrice: 1000 }); await item("품절과자", { price: 20000, fairPrice: 10000 }, { lastPurchaseUnitPrice: 1000 });
await db.doc(`catalogMeta/${C}`).set({ version: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
const cash = async () => (await db.doc(`users/${S.uid}`).get()).data().cash, b = await chromium.launch(), errs = [];
try {
  const p = await (await b.newContext({ locale: "ko-KR", viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(90000); p.on("pageerror", (e) => errs.push(e.message));
  for (const name of [/^오늘은 닫기$/, /^나중에$/, /^받기! 🎉$/, /^확인했어요( ✓)?$/]) await p.addLocatorHandler(p.getByRole("button", { name }).first(), (l) => l.evaluate((e) => e.click(), null, { timeout: 3000 }).catch(() => {}), { noWaitAfter: true });
  await p.goto(BASE + "/login"); await p.getByPlaceholder("예: alchan01").fill(String(S.studentNumber)); await fillClassCode(p, C); await p.getByPlaceholder("비밀번호를 입력하세요").fill(`pass${String(S.studentNumber).repeat(4)}`);
  await p.getByRole("button", { name: /^로그인/ }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  await p.goto(BASE + "/my-items"); await p.waitForTimeout(6000); await p.evaluate(() => document.querySelectorAll("[data-welcome-popup]").forEach((e) => e.remove()));
  for (const id of ["장사과자", "품절과자"]) {
    await p.locator(".sell-treasury-button").nth(["장사과자", "품절과자"].indexOf(id)).click();
    const box = p.locator(".sell-total-preview"); await box.waitFor(); await p.locator("#sellToTreasuryQuantity").fill("2");
    const said = Number((await box.innerText()).replace(/\D/g, "")), head = await p.getByRole("heading", { name: /국고에 되팔기/ }).innerText(), before = await cash();
    await p.screenshot({ path: `${OUT}/sell-${id}.png` }); await p.locator(".myitems-modal-footer").getByRole("button", { name: "국고에 팔기" }).click(); await box.waitFor({ state: "detached" }); await p.waitForTimeout(1500);
    const got = (await cash()) - before; ok(said === got && got === 14000, `${head}: 안내 ${said} = 들어온 돈 ${got}`);
  }
  ok(!errs.length, `화면 오류 ${errs.length} ${errs[0] || ""}`);
} catch (e) { console.log("❌ 중단:", e.message.slice(0, 800)); bad++; } finally { await b.close(); }
console.log(bad ? `SELLBACK PROBE FAIL ${bad}` : "SELLBACK PROBE PASS"); process.exit(bad ? 1 : 0);
