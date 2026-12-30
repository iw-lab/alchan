// scripts/real-estate-emu.mjs — 부동산 구매·월세 징수를 «실제 서버 함수 + Firestore 에뮬레이터»로 돌려 본다.
//   왜: 2026-05-22~12-30 매물에 없는 name 을 기록하려다 매 건 실패했는데 작업은 «완료»로 찍혔다(단위 시험으론 안 보였다).
//   실행: JAVA_HOME=/opt/homebrew/opt/openjdk@21 firebase emulators:exec --only firestore --project inconomysu-class "node scripts/real-estate-emu.mjs"
import { createRequire } from "node:module";
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("에뮬레이터에서만 돌린다"); process.exit(2); }
process.env.SCHEDULER_AUTH_TOKEN = "emu"; process.env.GCLOUD_PROJECT = "inconomysu-class";
const F = createRequire(new URL("../functions/package.json", import.meta.url).pathname);
const idx = F("./index.js"), { db, admin } = F("./utils.js");
let bad = 0; const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); if (!c) bad++; };
const ago = (d) => admin.firestore.Timestamp.fromMillis(Date.now() - d * 864e5);
const C = "EMU1", cash = async (u) => (await db.doc(`users/${u}`).get()).data().cash;
const user = (id, x = {}) => db.doc(`users/${id}`).set({ name: id, classCode: C, isAdmin: false, cash: 1000000, ...x });
// 진짜 매물과 똑같이 name 칸이 없다
const prop = (id, x = {}) => db.doc(`classes/${C}/realEstateProperties/${id}`).set({ id, price: 100000, rent: 5000, owner: "government", ownerName: "정부", tenant: null, tenantId: null, tenantName: null, forSale: false, classCode: C, ...x });
const rent = (t, d, x = {}) => ({ tenantId: t, tenantName: t, tenant: t, lastRentPayment: ago(d), ...x });
for (let i = 0; ; i++) { try { await db.doc("warm/up").set({ i }); break; } catch (e) { if (i > 8) throw e; } } // 바쁜 맥에서 첫 응답이 1분을 넘는다
await user("tea", { isAdmin: true, isApproved: true, isTeacher: true }); for (const u of ["a", "b", "c", "own", "buy"]) await user(u);
await prop("1", rent("a", 7)); await prop("2", rent("b", 7, { owner: "own", ownerName: "own" })); await prop("3", rent("c", 200)); await prop("4");
const run = async () => { let body, code = 200; await idx.weeklyRent({ method: "GET", headers: { "x-scheduler-auth": "emu" }, query: {}, get: () => "" , on() {} }, { status(c) { code = c; return this; }, json(b) { body = b; this._r?.(); return this; }, send(b) { body = b; }, setHeader() {}, getHeader() {}, on() {}, end() {} }); return { code, body }; };
const r = await run();
ok(r.code === 200, `월세 작업 응답 ${r.code} ${JSON.stringify(r.body).slice(0, 120)}`);
ok(await cash("a") === 995000 && await cash("tea") === 1005000, "정부 집: 세입 학생에게서 걷어 국고로 갔다");
ok(await cash("b") === 995000 && await cash("own") === 1005000, "학생 집: 집주인이 월세를 받았다");
ok(await cash("c") === 1000000, "오래(70일 넘게) 멈춘 월세는 예고 없이 다시 걷지 않는다");
await run(); ok(await cash("a") === 995000, "같은 주에 두 번 걷지 않는다");
try { await idx.purchaseRealEstate.run({ auth: { uid: "buy", token: {} }, data: { propertyId: "4", idempotencyKey: "k1" } }); } catch (e) { console.log("  구매 오류:", e.message.slice(0, 150)); }
ok(await cash("buy") === 900000 && (await db.doc(`classes/${C}/realEstateProperties/4`).get()).data().owner === "buy", "name 없는 매물을 살 수 있다");
// 한 건이라도 실패하면 «완료»로 찍히지 않는다
await db.doc("systemState/lastWeeklyRent").delete(); await prop("5", rent("a", 7, { rent: "글자" }));
const f = await run(); const st = (await db.doc("systemState/lastWeeklyRent").get()).data();
ok(f.code === 500 && st.status === "failed", `고장 난 매물이 있으면 실패로 보인다 (${f.code}, ${st.status})`);
console.log(bad ? `REAL ESTATE EMU FAIL ${bad}` : "REAL ESTATE EMU PASS"); process.exit(bad ? 1 : 0);
