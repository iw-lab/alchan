// scripts/sellback-emu.mjs — 국고 되팔기를 «실제 서버 함수 + 에뮬레이터»로: 화면이 안내한 값 = 들어온 돈.
//   실행: JAVA_HOME=/opt/homebrew/opt/openjdk@21 firebase emulators:exec --only firestore --project inconomysu-class "node scripts/sellback-emu.mjs"
import { createRequire } from "node:module";
import { quoteFor } from "../src/utils/buyback.js";
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("에뮬레이터에서만 돌린다"); process.exit(2); }
process.env.GCLOUD_PROJECT = "inconomysu-class";
const F = createRequire(new URL("../functions/package.json", import.meta.url).pathname);
const idx = F("./index.js"), { db } = F("./utils.js");
for (let i = 0; ; i++) { try { await db.doc("warm/up").set({ i }); break; } catch (e) { if (i > 8) throw e; } }
let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const C = "EMU2", run = async (f, data) => { try { return await idx[f].run({ auth: { uid: "kid", token: {} }, data }); } catch (e) { return { error: e.message }; } };
const cash = async (id) => (await db.doc(`users/${id}`).get()).data().cash;
await db.doc("users/tea").set({ name: "tea", classCode: C, isAdmin: true, isApproved: true, isTeacher: true, cash: 1e9 });
await db.doc("users/kid").set({ name: "kid", classCode: C, isAdmin: false, cash: 0 });
const cases = [["trade", { price: 5000, fairPrice: 5000, basePrice: 100 }, { lastPurchaseUnitPrice: 1000 }, 3500], ["pumped", { price: 9000, fairPrice: 5000 }, { lastPurchaseUnitPrice: 1000 }, 3500], ["gift", { price: 28429949, basePrice: 1650000 }, {}, 1155000], ["paid", { price: 5000, basePrice: 100 }, { lastPurchaseUnitPrice: 2000 }, 1400], ["plain", { price: 1000 }, {}, 700], ["fell", { price: 1000 }, { lastPurchaseUnitPrice: 3000 }, 700]];
for (const [id, s, inv] of cases) { await db.doc(`storeItems/${id}`).set({ name: id, category: "x", classCode: C, available: true, ...s }); await db.doc(`users/kid/inventory/${id}`).set({ itemId: id, name: id, quantity: 3, ...inv }); }
for (const [id, , , want] of cases) {
  const { storeItems, userItems } = (await run("getItemContextData", { fresh: true })).data; // 학생 화면이 받는 그 자료
  const shown = quoteFor(storeItems.find((x) => x.id === id), userItems).unitPrice, before = await cash("kid"), gov = await cash("tea");
  await run("sellItemToTreasury", { itemId: id, quantity: 2, expectedUnitPrice: shown, idempotencyKey: `${id}-${Date.now()}` });
  const got = (await cash("kid")) - before;
  ok(shown === want && got === want * 2 && gov - (await cash("tea")) === got, `${id}: 안내 ${shown} ×2 = 들어온 돈 ${got}`);
}
const b = await cash("kid"), r = await run("sellItemToTreasury", { itemId: "plain", quantity: 1, expectedUnitPrice: 900, idempotencyKey: "stale" });
ok(/값이 바뀌었어요.*700원/.test(r.error || "") && (await cash("kid")) === b && (await db.doc("users/kid/inventory/plain").get()).data().quantity === 1, "묵은 안내값이면 팔지 않고 새 값을 알린다(물건·돈 그대로)");
ok((await run("sellItemToTreasury", { itemId: "plain", quantity: 1, idempotencyKey: "old" })).totalGain === 700, "옛 화면(안내값을 안 보냄)도 그대로 팔린다");
// 제값 없는 물건: 선물 3개를 쥔 채 품절시켜 값을 올리고 오른 값에 1개 더 사도, 되팔 값은 올리기 전 값 기준
await db.doc("users/kid").update({ cash: 1e6 }); await db.doc("storeItems/legacy").set({ name: "legacy", category: "x", classCode: C, available: true, price: 1000, stock: 1, initialStock: 5, priceIncreasePercentage: 100 });
await db.doc("users/kid/inventory/legacy").set({ itemId: "legacy", name: "legacy", quantity: 3 });
for (const k of ["p1", "p2"]) { const x = await run("purchaseStoreItem", { itemId: "legacy", quantity: 1, idempotencyKey: k }); if (x.error) ok(false, x.error); }
ok((await db.doc("storeItems/legacy").get()).data().price === 2000 && (await run("sellItemToTreasury", { itemId: "legacy", quantity: 1, idempotencyKey: "lg" })).unitPrice === 700, "제값 없는 물건: 품절로 두 배 올려도 되팔 값은 그대로 700");
console.log(bad ? `FAIL ${bad}` : "SELLBACK EMU PASS"); process.exit(bad ? 1 : 0);
