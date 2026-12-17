#!/usr/bin/env node
/**
 * 은행 실측 탐침 (에뮬레이터 전용 — 운영 데이터에 닿지 않는다)
 *
 * 왜: 에뮬레이터 e2e(run.mjs)는 파킹 «입금»과 입력 검증만 봤다. 이자·만기·적금 자동납입·대출 상환은
 *   한 번도 실제로 돌려 본 적이 없었다(2026-10-29 «파킹통장 하루마다 이자 들어가니?» 점검에서 확인).
 *   여기서는 날짜를 과거로 돌려 놓고 CF 를 실제로 불러, 돈이 «공식대로·반대계정까지» 움직였는지 대조한다.
 *
 * 사용(에뮬레이터를 README 대로 띄운 뒤):
 *   node scripts/e2e/bank-probe.mjs        → 전부 맞으면 `BANK PROBE PASS n/n`, 하나라도 어긋나면 종료코드 1
 */
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
// 탐침 계정 비밀번호는 실행마다 새로 만든다(소스에 박지 않는다 — gitleaks 하드 게이트)
const PROBE_PW = randomBytes(18).toString("base64url");
import { initializeApp as initClient } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from "firebase/auth";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
const PROJECT = "inconomysu-class";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();
const TS = admin.firestore.Timestamp;
const DAY = 24 * 60 * 60 * 1000;

const app = initClient({ apiKey: "fake", projectId: PROJECT });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const fns = getFunctions(app, "asia-northeast3");
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const tag = Date.now().toString(36);
const CC = `BANK${tag}`.toUpperCase();
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;
const callErr = async (name, data) => {
  try { await call(name, data); return null; } catch (e) { return e.message; }
};
const key = () => crypto.randomUUID();
const cash = async (uid) => (await db.doc(`users/${uid}`).get()).data().cash;
const parking = async (uid) => (await db.doc(`users/${uid}/financials/parkingAccount`).get()).data();
const compound = (p, r, d) => Math.round(p * Math.pow(1 + r / 100, d));

async function makeUser(role) {
  const email = `${role}-${tag}@bank.test`;
  const u = await admin.auth().createUser({ email, password: PROBE_PW });
  const isT = role === "teacher";
  await db.doc(`users/${u.uid}`).set({
    name: isT ? "탐침교사" : "탐침학생", classCode: CC, cash: isT ? 10_000_000 : 1_000_000,
    coupons: 0, isAdmin: isT, isTeacher: isT, ...(isT && { isApproved: true }),
  });
  return { uid: u.uid, email };
}

const T = await makeUser("teacher");
const S = await makeUser("student");
await db.doc(`bankingSettings/${CC}`).set({
  classCode: CC,
  deposits: [{ id: 1, name: "탐침예금", dailyRate: 1, termInDays: 7, minAmount: 0, maxAmount: 0 }],
  savings: [{ id: 2, name: "탐침적금", dailyRate: 1, termInDays: 5, minAmount: 0, maxAmount: 0 }],
  loans: [{ id: 3, name: "탐침대출", dailyRate: 1, termInDays: 7, minAmount: 0, maxAmount: 0 }],
});
await signInWithEmailAndPassword(auth, S.email, PROBE_PW);
const total = async () => (await cash(S.uid)) + (await cash(T.uid));

// ── 1. 파킹통장: 입금 → 3일 묵힘 → 이자 → 같은 날 재호출 ──
await call("parkingDeposit", { amount: 10000, idempotencyKey: key() });
check("파킹 입금", (await cash(S.uid)) === 990_000 && (await parking(S.uid)).balance === 10000);
await db.doc(`users/${S.uid}/financials/parkingAccount`).update({ lastInterestDate: TS.fromMillis(Date.now() - 3 * DAY) });
const a1 = await call("accrueParkingInterest");
const want = compound(10000, 0.1, 3) - 10000;
check("파킹 3일치 복리 이자", a1.accrued === want && (await parking(S.uid)).balance === 10000 + want, `받음 ${a1.accrued} · 공식 ${want}`);
const a2 = await call("accrueParkingInterest");
check("같은 날 두 번째는 0", a2.accrued === 0 && a2.alreadyToday === true);
await db.doc(`users/${S.uid}/financials/parkingAccount`).update({ lastInterestDate: TS.fromMillis(Date.now() - 1 * DAY) });
const a3 = await call("accrueParkingInterest");
check("다음 날 하루치", a3.accrued === compound(10000 + want, 0.1, 1) - (10000 + want), `받음 ${a3.accrued}`);
const pb = (await parking(S.uid)).balance;
await call("parkingWithdraw", { amount: pb, idempotencyKey: key() });
check("파킹 전액 출금", (await parking(S.uid)).balance === 0 && (await cash(S.uid)) === 990_000 + pb);

// ── 2. 예금: 가입 → 만기 전 수령 거절 → 만기로 돌림 → 수령 ──
let sum0 = await total();
await call("subscribeProduct", { productType: "deposits", productId: 1, amount: 100000, idempotencyKey: key() });
check("예금 가입: 학생→국고, 합계 보존", (await total()) === sum0);
const dep = (await db.collection(`users/${S.uid}/products`).where("type", "==", "deposit").get()).docs[0];
const early = await callErr("redeemDepositSavings", { productId: dep.id, mode: "maturity", idempotencyKey: key() });
check("만기 전 수령은 거절", !!early && early.includes("만기"), early || "통과됨(민팅 위험)");
await dep.ref.update({ startDate: TS.fromMillis(Date.now() - 8 * DAY), maturityDate: TS.fromMillis(Date.now() - DAY) });
const c0 = await cash(S.uid);
sum0 = await total();
await call("redeemDepositSavings", { productId: dep.id, mode: "maturity", idempotencyKey: key() });
const got = (await cash(S.uid)) - c0;
check("예금 만기 원리금 = 복리 7일", got === compound(100000, 1, 7), `받음 ${got} · 공식 ${compound(100000, 1, 7)}`);
check("예금 만기: 국고가 이자를 냄(합계 보존)", (await total()) === sum0);
check("예금 상품 문서 정리", !(await dep.ref.get()).exists);

// ── 3. 예금 중도해지 = 원금만 ──
await call("subscribeProduct", { productType: "deposits", productId: 1, amount: 50000, idempotencyKey: key() });
const dep2 = (await db.collection(`users/${S.uid}/products`).where("type", "==", "deposit").get()).docs[0];
const c1 = await cash(S.uid);
await call("redeemDepositSavings", { productId: dep2.id, mode: "cancel", idempotencyKey: key() });
check("중도해지 = 원금만", (await cash(S.uid)) - c1 === 50000);

// ── 4. 적금: 가입(1회차) → 2일 지남 → 자동납입 2회차 → 같은 날 재호출 0 ──
await call("subscribeProduct", { productType: "savings", productId: 2, amount: 1000, idempotencyKey: key() });
const sav = (await db.collection(`users/${S.uid}/products`).where("type", "==", "savings").get()).docs[0];
await sav.ref.update({ startDate: TS.fromMillis(Date.now() - 2 * DAY) });
const c2 = await cash(S.uid);
sum0 = await total();
await call("autoSavingsDeposit", { productId: sav.id });
const sd = (await sav.ref.get()).data();
check("적금 자동납입: 밀린 2회 납입", c2 - (await cash(S.uid)) === 2000 && sd.depositsCount === 3, `회차 ${sd.depositsCount}`);
check("적금 납입: 합계 보존", (await total()) === sum0);
await call("autoSavingsDeposit", { productId: sav.id });
check("적금 같은 날 재호출 = 이중납입 없음", (await sav.ref.get()).data().depositsCount === 3);
// 만기로 돌려 수령: 5회차 중 3회 납입 → 미납 2회는 차감
await sav.ref.update({ maturityDate: TS.fromMillis(Date.now() - DAY) });
const c3 = await cash(S.uid);
await call("redeemDepositSavings", { productId: sav.id, mode: "maturity", idempotencyKey: key() });
let full = 0; for (let i = 0; i < 5; i++) full += 1000 * Math.pow(1.01, 5 - i);
check("적금 만기 = 전체 원리금 − 미납", (await cash(S.uid)) - c3 === Math.round(full) - 2000, `받음 ${(await cash(S.uid)) - c3}`);

// ── 5. 대출: 가입 → 2일 지남 → 일시상환 = 원금×(1.01)^2 ──
sum0 = await total();
await call("subscribeProduct", { productType: "loans", productId: 3, amount: 50000, idempotencyKey: key() });
check("대출 실행: 국고→학생, 합계 보존", (await total()) === sum0);
const loan = (await db.collection(`users/${S.uid}/products`).where("type", "==", "loan").get()).docs[0];
await loan.ref.update({ startDate: TS.fromMillis(Date.now() - 2 * DAY) });
const c4 = await cash(S.uid);
await call("repayLoan", { productId: loan.id, mode: "lumpSum", idempotencyKey: key() });
check("대출 일시상환 = 2일 복리", c4 - (await cash(S.uid)) === compound(50000, 1, 2), `냄 ${c4 - (await cash(S.uid))} · 공식 ${compound(50000, 1, 2)}`);
check("대출 상환: 합계 보존", (await total()) === sum0);

// ── 6. 이중 클릭: 같은 멱등키 두 번 → 한 번만 ──
const k = key();
const c5 = await cash(S.uid);
await call("parkingDeposit", { amount: 3000, idempotencyKey: k });
await callErr("parkingDeposit", { amount: 3000, idempotencyKey: k });
check("같은 멱등키 재호출 = 한 번만 빠짐", c5 - (await cash(S.uid)) === 3000);

// ── 7. 거래내역: 은행 CF 가 activity_logs 에 남기는가 ──
const logs = (await db.collection("activity_logs").where("userId", "==", S.uid).get()).docs.map((d) => d.data());
console.log(`   활동로그 종류: ${[...new Set(logs.map((l) => l.type))].join(" · ")}`);
const interestLogged = logs.filter((l) => l.type === "파킹통장 이자").reduce((a, l) => a + l.amount, 0);
check("파킹 이자도 거래내역에 남는다(금액 일치)", interestLogged === a1.accrued + a3.accrued, `기록 ${interestLogged} · 실제 ${a1.accrued + a3.accrued}`);

// ── 8. 국고가 마이너스여도 되팔기가 된다 (2026-11-02 — 국고 −1.4억 학급에서 되팔기 전부 막힘) ──
await db.doc(`users/${T.uid}`).update({ cash: -5_000_000 });
const itemRef = await db.collection("storeItems").add({ classCode: CC, name: "탐침연필", price: 1000, available: true });
await db.doc(`users/${S.uid}/inventory/${itemRef.id}`).set({ itemId: itemRef.id, name: "탐침연필", quantity: 2, lastPurchaseUnitPrice: 1000 });
sum0 = await total();
const c6 = await cash(S.uid);
const sellErr = await callErr("sellItemToTreasury", { itemId: itemRef.id, quantity: 1, idempotencyKey: key() });
check("국고 마이너스여도 되팔기 성공", !sellErr, sellErr || "");
check("되팔기 = 낸 값의 70%, 국고에서 빠짐(합계 보존)", (await cash(S.uid)) - c6 === 700 && (await cash(T.uid)) === -5_000_700 && (await total()) === sum0);
check("되판 만큼 보유 수량 줄어듦", (await db.doc(`users/${S.uid}/inventory/${itemRef.id}`).get()).data().quantity === 1);

// ── 9. 국고(교사) 송금은 국고가 마이너스여도 학생에게 간다 (2026-11-03 — 뽑기 상금이 국고 −1.28억에서 막힐 자리) ──
await signInWithEmailAndPassword(auth, T.email, PROBE_PW);
sum0 = await total();
const t9 = await cash(T.uid), s9 = await cash(S.uid);
const tErr = await callErr("transferCash", { recipientId: S.uid, amount: 300_000, idempotencyKey: key() });
check("국고 마이너스여도 교사 → 학생 송금 성공", !tErr, tErr || "");
check("송금액만큼 국고에서 빠짐(합계 보존)", (await cash(S.uid)) - s9 === 300_000 && (await cash(T.uid)) === t9 - 300_000 && (await total()) === sum0);

// ── 10. 세금 환급은 국고가 마이너스여도 나간다 (2026-11-03 — BG6QUC 11-02 환급 21명 전원 0원) ──
await db.doc(`economicEventSettings/${CC}`).set({ classCode: CC, enabled: true });
await db.doc(`economicEventLogs/${CC}/entries/prev`).set({
  triggeredAt: TS.fromMillis(Date.now() - 7 * DAY),
  event: { id: "tax_refund", type: "TAX_REFUND" },
  result: { affectedCount: 1, refundedAmount: 123_456, perStudent: 123_456 },
});
sum0 = await total();
const t10 = await cash(T.uid), s10 = await cash(S.uid);
let refundErr = null, refundRes = null;
try { refundRes = await call("triggerEconomicEventManual", { forceEventId: "tax_refund" }); } catch (e) { refundErr = e.message; }
check("국고 마이너스에서 세금 환급 실행", !refundErr && t10 < 0, refundErr || `국고 ${t10}`);
check("직전 환급 1인당액 그대로 지급·국고에서 빠짐(합계 보존)",
  (await cash(S.uid)) - s10 === 123_456 && (await cash(T.uid)) === t10 - 123_456 && (await total()) === sum0,
  JSON.stringify(refundRes?.result ?? refundRes));

// ── 11. ⛏️ 깜지코인 — 채굴·국고 매입·벌금·선물·장터 (2026-12-17) ──
//    깜지 수(지갑+장터 = 채굴−사용)와 현금 합계(학생들+국고)를 걸음마다 대조한다.
const S2 = await makeUser("friend");
const as = (u) => signInWithEmailAndPassword(auth, u.email, PROBE_PW);
const kk = (action, data = {}) => call("kkamjiAction", { action, idempotencyKey: key(), ...data });
const kkErr = (action, data = {}) => callErr("kkamjiAction", { action, idempotencyKey: key(), ...data });
const book = async () => (await db.doc(`kkamji/${CC}`).get()).data() || {};
const coins = (b) => Object.values(b.wallets || {}).reduce((a, n) => a + n, 0) + Object.values(b.offers || {}).reduce((a, o) => a + o.sheets, 0);
const all3 = async () => (await cash(S.uid)) + (await cash(S2.uid)) + (await cash(T.uid));

await as(T);
check("깜지: 켜기 전에는 채굴 거절", !!(await kkErr("mine", { targetId: S.uid, sheets: 1 })));
await kk("settings", { enabled: true, price: 1_000_000 });
await kk("mine", { targetId: S.uid, sheets: 10 });
await kk("mine", { targetId: S2.uid, sheets: 2 });
let b = await book();
check("깜지: 두 학생 채굴이 서로를 지우지 않는다", b.wallets[S.uid] === 10 && b.wallets[S2.uid] === 2 && b.mined[S.uid] === 10, JSON.stringify(b.wallets));
check("깜지: 가진 것보다 많이 취소는 거절", !!(await kkErr("mine", { targetId: S2.uid, sheets: -3 })));
const cash0 = await all3();

await as(S);
check("깜지: 학생은 채굴·설정을 못 한다", !!(await kkErr("mine", { targetId: S.uid, sheets: 5 })) && !!(await kkErr("settings", { enabled: true, price: 100 })));
let before = await cash(S.uid);
const sellKey = key();
await call("kkamjiAction", { action: "sell", sheets: 2, idempotencyKey: sellKey });
const dup = await callErr("kkamjiAction", { action: "sell", sheets: 2, idempotencyKey: sellKey });
check("깜지: 국고 매입 2장 = 200만, 같은 요청 두 번째는 거절", !!dup && (await cash(S.uid)) - before === 2_000_000 && (await book()).wallets[S.uid] === 8);

await as(T);
await call("processFine", { defendantId: S.uid, amount: 1_500_000, reason: "탐침 벌금", context: "police", idempotencyKey: key() });
await as(S);
const fines = (await call("kkamjiAction", { action: "fines" })).fines;
before = await cash(S.uid);
await kk("payFine", { fineId: fines[0].id });
check("깜지: 벌금 150만 = 2장(거스름돈 50만 포함 200만 돌려받음)", fines.length === 1 && fines[0].amount === 1_500_000 && (await cash(S.uid)) - before === 2_000_000 && (await book()).wallets[S.uid] === 6);
check("깜지: 같은 벌금 두 번은 거절·목록에서 빠짐", !!(await kkErr("payFine", { fineId: fines[0].id })) && (await call("kkamjiAction", { action: "fines" })).fines.length === 0);

await kk("offer", { sheets: 2, unitPrice: 300_000 });
await kk("offer", { sheets: 1, unitPrice: 400_000 });
await kk("gift", { targetId: S2.uid, sheets: 1 });
b = await book();
check("깜지: 선물 뒤에도 장터·지갑이 그대로(빈 맵 덮어쓰기 없음)", Object.keys(b.offers).length === 2 && b.wallets[S.uid] === 2 && b.wallets[S2.uid] === 3 && coins(b) === 8, JSON.stringify(b.wallets));
check("깜지: 가진 것보다 많이 팔기·선물·올리기 거절", !!(await kkErr("sell", { sheets: 3 })) && !!(await kkErr("gift", { targetId: S2.uid, sheets: 3 })) && !!(await kkErr("offer", { sheets: 3, unitPrice: 1 })));
const [cheap, other] = Object.entries(b.offers).sort((x, y) => x[1].unitPrice - y[1].unitPrice);
check("깜지: 내 물건은 못 산다", !!(await kkErr("buy", { offerId: cheap[0], sheets: 2, unitPrice: 300_000 })));

await as(S2);
check("깜지: 화면과 값이 다르면 거절 · 남의 물건은 못 내린다", !!(await kkErr("buy", { offerId: cheap[0], sheets: 2, unitPrice: 1 })) && !!(await kkErr("cancelOffer", { offerId: cheap[0] })));
const [b1, s1, t1] = [await cash(S2.uid), await cash(S.uid), await cash(T.uid)];
const race = await Promise.all([1, 2].map(() => kkErr("buy", { offerId: cheap[0], sheets: 2, unitPrice: 300_000 })));
check("깜지: 동시에 두 번 사도 한 번만 · 판매자 60만 · 부가세 6만 국고", race.filter((e) => !e).length === 1
  && (await cash(S2.uid)) === b1 - 660_000 && (await cash(S.uid)) === s1 + 600_000 && (await cash(T.uid)) === t1 + 60_000, race.join(" | "));
check("깜지: 현금이 모자라면 거절", !!(await kkErr("buy", { offerId: other[0], sheets: 1, unitPrice: 400_000 })));

await as(S);
await kk("cancelOffer", { offerId: other[0] });
b = await book();
check("깜지: 내리면 지갑으로 돌아온다 · 깜지 수 보존(12 채굴 − 4 사용 = 8)", b.wallets[S.uid] === 3 && b.wallets[S2.uid] === 5 && Object.keys(b.offers || {}).length === 0 && coins(b) === 8);
check("깜지: 현금 합계 보존(학생 둘 + 국고)", (await all3()) === cash0, `${cash0} → ${await all3()}`);
await as(T);
check("깜지: 장수를 글자로 보내면 거절", !!(await kkErr("mine", { targetId: S.uid, sheets: "2" })) && (await book()).wallets[S.uid] === 3);
check("깜지: 선물·구매로 받은 깜지는 채굴 취소로 못 지운다(캔 2장 · 가진 5장)", !!(await kkErr("mine", { targetId: S2.uid, sheets: -3 })) && (await book()).wallets[S2.uid] === 5);
await kk("settings", { enabled: false, price: 1_000_000 });
await as(S);
check("깜지: 끄면 팔 수 없고 깜지는 남는다", !!(await kkErr("sell", { sheets: 1 })) && (await book()).wallets[S.uid] === 3);

const pass = results.filter(Boolean).length;
console.log(pass === results.length ? `BANK PROBE PASS ${pass}/${results.length}` : `BANK PROBE FAIL ${pass}/${results.length}`);
process.exit(pass === results.length ? 0 : 1);
