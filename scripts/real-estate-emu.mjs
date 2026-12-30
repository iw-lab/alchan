// scripts/real-estate-emu.mjs — 부동산 구매·월세 걷기·받기를 «실제 서버 함수 + Firestore 에뮬레이터»로 돌려 본다.
//   왜: 2026-05-22~12-30 매물에 없는 name 을 기록하려다 매 건 실패했는데 작업은 «완료»로 찍혔다(단위 시험으론 안 보였다).
//   실행: JAVA_HOME=/opt/homebrew/opt/openjdk@21 firebase emulators:exec --only firestore --project inconomysu-class "node scripts/real-estate-emu.mjs"
import { createRequire } from "node:module";
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("에뮬레이터에서만 돌린다"); process.exit(2); }
process.env.SCHEDULER_AUTH_TOKEN = "emu"; process.env.GCLOUD_PROJECT = "inconomysu-class";
const F = createRequire(new URL("../functions/package.json", import.meta.url).pathname);
const idx = F("./index.js"), rs = F("./rentService.js"), { db, admin } = F("./utils.js");
for (let i = 0; ; i++) { try { await db.doc("warm/up").set({ i }); break; } catch (e) { if (i > 8) throw e; } } // 바쁜 맥에서 첫 응답이 1분을 넘는다
let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const DAY = 864e5, FRI = Date.parse("2027-01-08T08:30:00+09:00"), C = "EMU1";
const ago = (d, from = FRI) => admin.firestore.Timestamp.fromMillis(from - d * DAY);
const u = async (id) => (await db.doc(`users/${id}`).get()).data(), P = async (id) => (await db.doc(`classes/${C}/realEstateProperties/${id}`).get()).data();
const user = (id, x = {}) => db.doc(`users/${id}`).set({ name: id, classCode: C, isAdmin: false, cash: 1000000, ...x });
const prop = (id, x = {}) => db.doc(`classes/${C}/realEstateProperties/${id}`).set({ id, price: 100000, rent: 10000, owner: "government", ownerName: "정부", tenant: null, tenantId: null, tenantName: null, forSale: false, classCode: C, ...x }); // 진짜 매물처럼 name 이 없다
const rent = (t, d, x = {}) => ({ tenantId: t, tenantName: t, tenant: t, lastRentPayment: ago(d), ...x });
const set = (x) => db.doc(`classes/${C}/realEstateSettings/settingsDoc`).set({ basePrice: 100000, rentPercentage: 10, maxOwned: 2, rentDay: 5, ...x });
const total = async () => (await db.collection("users").get()).docs.reduce((s, d) => s + (d.data().cash || 0) + (d.data().rentInbox?.total || 0), 0);
const call = async (f, uid, data = {}) => { try { return await idx[f].run({ auth: { uid, token: {} }, data }); } catch (e) { return { error: e.message }; } };
const buy = (uid, id) => call("purchaseRealEstate", uid, { propertyId: id, idempotencyKey: `${uid}-${id}-${Math.random()}` });

await set(); await user("tea", { isAdmin: true, isApproved: true, isTeacher: true });
for (const n of ["a", "b", "c", "own", "buy"]) await user(n); await user("poor", { cash: 3000 });
await prop("1", rent("a", 7)); await prop("2", rent("b", 7, { owner: "own", ownerName: "own" })); await prop("3", rent("c", 200)); await prop("4", rent("poor", 7)); await prop("5"); await prop("6"); await prop("7");
const before = await total();
await rs.runRentDay([C], FRI - DAY);
ok((await u("a")).rentNotice?.kind === "soon" && (await u("a")).cash === 1000000, "전날: 예고만 가고 돈은 그대로");
ok(!(await u("c")).rentNotice, "오래 멈춘 계약에는 예고도 안 간다");
await rs.runRentDay([C], FRI);
ok((await u("a")).cash === 990000 && (await u("tea")).cash === 1013000, "정부 집: 세입 학생 → 국고");
ok((await u("a")).rentNotice.kind === "paid" && (await u("a")).rentNotice.cashAfter === 990000, "세입자에게 «냈어요» 알림");
ok((await u("b")).cash === 990000 && (await u("own")).cash === 1000000 && (await u("own")).rentInbox.total === 10000, "학생 집: 집주인 «받을 월세»에 쌓인다(현금은 아직)");
ok((await u("poor")).cash === 0 && (await P("4")).rentArrears.amount === 7000, "모자란 학생: 0 까지만 걷고 7,000 이 밀린다");
ok((await u("c")).cash === 1000000, "오래(70일 넘게) 멈춘 월세는 예고 없이 다시 걷지 않는다");
await rs.runRentDay([C], FRI + 3600e3); ok((await u("a")).cash === 990000, "같은 날 다시 돌려도 두 번 걷지 않는다");
await rs.runRentDay([C], FRI + 4 * DAY + 3600e3); ok((await u("a")).cash === 990000, "월세날이 아닌 화요일에는 걷지 않는다");
const g1 = await call("claimRent", "own"), g2 = await call("claimRent", "own");
ok(g1.amount === 10000 && g1.items[0].propertyId === "2" && (await u("own")).cash === 1010000 && g2.amount === 0, "«월세 받기»: 한 번만 들어온다");
await Promise.all([rs.runRentDay([C], FRI + 7 * DAY)]); const both = await Promise.all([call("claimRent", "own"), call("claimRent", "own")]);
ok((await u("own")).cash === 1020000 && both.reduce((s, x) => s + (x.amount || 0), 0) === 10000, "동시에 두 번 눌러도 한 번만");
ok(await total() === before, "여기까지 돈의 합이 그대로다");
// 구매 — Date.now() 기준
await db.doc(`classes/${C}/realEstateSettings/settingsDoc`).update({ tenantFirstUntil: admin.firestore.Timestamp.fromMillis(Date.now() + DAY) });
ok(/먼저 살 수 있는/.test((await buy("buy", "1")).error || ""), "우선 기간에는 다른 학생이 못 산다");
ok((await buy("a", "1")).occupancy === "moveIn" && (await P("1")).owner === "a", "살던 학생은 우선 기간에도 산다");
await set();
const r = await buy("buy", "4"); ok(r.occupancy === "keepTenant" && (await P("4")).tenantId === "poor" && (await P("4")).owner === "buy" && (await P("4")).ownerId === "buy", `세입자 있는 집을 사면 세입자가 그대로 산다 ${r.error || ""}`);
ok((await buy("buy", "5")).occupancy === "moveIn" && (await P("5")).tenantId === "buy", "집 없는 학생이 빈집을 사면 들어가 산다");
ok(/2채까지/.test((await buy("buy", "6")).error || ""), "세 번째 집은 못 산다");
await user("mover"); const teaBefore = (await u("tea")).cash; const mv = await call("tenancyAction", "mover", { propertyId: "6", action: "moveIn", idempotencyKey: "m1" });
ok(!mv.error && (await u("tea")).cash === teaBefore + 10000 && (await u("mover")).cash === 990000, `정부 집 첫 월세가 국고로 간다(전에는 사라졌다) ${mv.error || ""}`);
// 선생님 단추 — 오래 멈춘 계약도 다시 시작
const n = await call("collectRentNow", "tea"); ok(n.count >= 1 && (await u("c")).cash === 990000, `«월세 걷기»: 멈춘 계약도 걷는다 ${JSON.stringify(n)}`);
const again = await call("collectRentNow", "tea"); ok(again.count === 0 && (await u("c")).cash === 990000, "바로 다시 눌러도 두 번 걷지 않는다");
ok(!!(await call("collectRentNow", "a")).error, "학생은 월세를 걷을 수 없다");
// 국고 계정이 없으면 입주를 막는다(첫 월세가 사라지지 않게)
await db.doc("users/lone").set({ name: "lone", classCode: "EMU2", isAdmin: false, cash: 50000 }); await db.doc("classes/EMU2/realEstateProperties/1").set({ id: "1", price: 100000, rent: 10000, owner: "government", tenantId: null });
const lone = await call("tenancyAction", "lone", { propertyId: "1", action: "moveIn", idempotencyKey: "l1" }); ok(!!lone.error && (await u("lone")).cash === 50000, "국고 계정이 없는 학급에서는 입주도 차감도 안 된다");
// 고장은 실패로 보인다
await prop("8", rent("a", 7, { rent: "글자" })); let threw = false; try { await rs.runRentDay([C], FRI); } catch { threw = true; } ok(threw, "고장 난 매물이 있으면 작업이 실패로 끝난다");
console.log(bad ? `REAL ESTATE EMU FAIL ${bad}` : "REAL ESTATE EMU PASS"); process.exit(bad ? 1 : 0);
