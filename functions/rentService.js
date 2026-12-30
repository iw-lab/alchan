/**
 * 🏠 월세 — 걷기(예약·선생님 단추)와 받기(집주인 단추).
 *
 * 돈의 길: 세입자 현금 → (정부 집) 국고 현금 / (학생 집) 집주인의 «받을 월세» users.rentInbox → 집주인이 누르면 현금.
 *   걷기와 쌓기는 한 트랜잭션, 받기와 비우기도 한 트랜잭션이라 돈이 생기거나 사라지지 않는다.
 * 알림: users.rentNotice(학생 화면 팝업). 읽기를 늘리지 않으려고 이미 실시간으로 받는 본인 문서에 싣는다.
 *   ⚠️ rentInbox 는 규칙이 본인 쓰기를 막는다(현금으로 바뀌는 값). rentNotice 는 닫을 때 본인이 지우므로 막지 않는다 — 서버는 이 값을 믿지 않는다.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { db, admin, logger, checkAuthAndGetUserData, findApprovedAdminSnap } = require("./utils");
const { computeWeekKey } = require("./salaryUtils");
const { propertyLabel, isRentDormant, rentDayOf, paidRecently, splitRent, arrearsOf } = require("./realEstateRules");

const inc = (n) => admin.firestore.FieldValue.increment(n);
const sts = () => admin.firestore.FieldValue.serverTimestamp();
const kstDay = (ms) => new Date(ms + 9 * 3600 * 1000).getUTCDay();
const propsOf = (classCode) => db.collection("classes").doc(classCode).collection("realEstateProperties");
const isRented = (p) => !!p.tenantId && !!p.rent && p.owner !== p.tenantId; // 자기 집에 살면 월세가 없다

/** 집주인 «받을 월세»에 더한다(트랜잭션 안에서). */
function addToInbox(tx, ownerRef, propertyId, amount) {
  tx.update(ownerRef, { "rentInbox.total": inc(amount), [`rentInbox.items.${propertyId}`]: inc(amount), "updatedAt": sts() });
}

/** 매물 하나. 결과: null(대상 아님) 또는 { paid, arrears } */
function collectOne(ref, adminUid, nowMs, manual) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const p = snap.data(); // ⚠️ 아래는 전부 이 fresh 값만 쓴다(계약이 바뀌었으면 새 계약 기준)
    if (!isRented(p)) return null;
    const last = p.lastRentPayment?.toMillis?.();
    if (paidRecently(last, nowMs)) return null;
    if (!manual && isRentDormant(last, nowMs)) {
      logger.warn(`[월세] #${ref.id} 오래 멈춘 계약 — 선생님이 «월세 걷기»를 누르면 다시 시작`);
      return null;
    }
    const isGov = !p.owner || p.owner === "government";
    const ownerId = isGov ? adminUid : p.owner;
    // 받을 사람이 없으면 걷지 않는다(돈이 사라지지 않게)
    if (!ownerId || ownerId === p.tenantId) return null;
    const tenantRef = db.collection("users").doc(p.tenantId);
    const ownerRef = db.collection("users").doc(ownerId);
    const [tenantDoc, ownerDoc] = [await tx.get(tenantRef), await tx.get(ownerRef)];
    if (!tenantDoc.exists || !ownerDoc.exists) {
      logger.warn(`[월세] #${ref.id} 세입자나 집주인 문서 없음 — 건너뜀`);
      return null;
    }
    const cash = Number(tenantDoc.data().cash) || 0;
    const r = splitRent({ rent: p.rent, arrears: arrearsOf(p), cash });
    const label = propertyLabel(p, ref.id);
    const ownerName = isGov ? "정부" : p.ownerName || "집주인";
    const tenantName = p.tenantName || "세입자";

    tx.update(tenantRef, {
      ...(r.paid > 0 ? { cash: inc(-r.paid) } : {}),
      rentNotice: { kind: "paid", propertyId: ref.id, rent: p.rent, paid: r.paid, arrears: r.arrears, ownerName, cashAfter: cash - r.paid, at: nowMs },
      updatedAt: sts(),
    });
    tx.update(ref, {
      lastRentWeekKey: computeWeekKey(new Date(nowMs)),
      lastRentCollectedAt: sts(),
      lastRentPayment: admin.firestore.Timestamp.fromMillis(nowMs),
      rentArrears: r.arrears > 0 ? { tenantId: p.tenantId, amount: r.arrears } : admin.firestore.FieldValue.delete(),
      updatedAt: sts(),
    });
    if (r.paid > 0) {
      tx.set(tenantRef.collection("transactions").doc(), {
        type: "rentPayment", amount: -r.paid,
        description: `[월세 납부] ${label} 월세 ${r.paid.toLocaleString()}원 (집주인: ${ownerName})${r.arrears > 0 ? ` · 밀린 월세 ${r.arrears.toLocaleString()}원` : ""}`,
        propertyId: ref.id, propertyName: label, ownerName, rentAmount: r.paid, timestamp: sts(),
      });
      if (isGov) {
        tx.update(ownerRef, { cash: inc(r.paid), updatedAt: sts() });
        tx.set(ownerRef.collection("transactions").doc(), {
          type: "rentIncome", amount: r.paid,
          description: `[월세 수령] ${label} 월세 ${r.paid.toLocaleString()}원 (세입자: ${tenantName})`,
          propertyId: ref.id, propertyName: label, tenantName, rentAmount: r.paid, timestamp: sts(),
        });
      } else {
        addToInbox(tx, ownerRef, ref.id, r.paid);
      }
    }
    return { paid: r.paid, arrears: r.arrears };
  });
}

/** 한 학급의 월세를 걷는다. 매물 하나가 실패해도 나머지는 걷고, 실패 목록을 돌려준다. */
async function collectClassRent(classCode, nowMs, { manual = false } = {}) {
  const [props, adminSnap] = await Promise.all([propsOf(classCode).get(), findApprovedAdminSnap(classCode)]);
  const adminUid = adminSnap.empty ? null : adminSnap.docs[0].id;
  const out = { count: 0, total: 0, short: 0, rented: 0, failures: [] };
  for (const d of props.docs) {
    if (!isRented(d.data())) continue;
    out.rented++;
    try {
      const r = await collectOne(d.ref, adminUid, nowMs, manual);
      if (!r) continue;
      out.count++;
      out.total += r.paid;
      if (r.arrears > 0) out.short++;
    } catch (e) {
      logger.error(`[월세] ${classCode} #${d.id} 실패:`, e);
      out.failures.push(`${classCode} #${d.id}`);
    }
  }
  return out;
}

/** 월세 전날 세입자에게 미리 알린다. */
async function noticeClassRent(classCode, nowMs) {
  const props = await propsOf(classCode).get();
  const rented = props.docs.filter((d) => isRented(d.data()) && !isRentDormant(d.data().lastRentPayment?.toMillis?.(), nowMs + 24 * 3600 * 1000) &&
    !paidRecently(d.data().lastRentPayment?.toMillis?.(), nowMs + 24 * 3600 * 1000));
  for (const d of rented) {
    const p = d.data();
    const ref = db.collection("users").doc(p.tenantId);
    const rentNotice = { kind: "soon", propertyId: d.id, rent: p.rent, arrears: arrearsOf(p), ownerName: !p.owner || p.owner === "government" ? "정부" : p.ownerName || "집주인", at: nowMs };
    // 문서가 없으면(지워진 학생) 새로 만들지 않는다
    await ref.update({ rentNotice }).catch((e) => logger.warn(`[월세] 예고 실패 #${d.id}: ${e.message}`));
  }
  return rented.length;
}

/** 오늘이 월세날인 학급은 걷고, 내일인 학급은 예고한다. force = 요일을 가리지 않고 걷는다. */
async function runRentDay(classCodes, nowMs, { force = false } = {}) {
  const today = kstDay(nowMs);
  const failures = [];
  let total = 0;
  let count = 0;
  for (const classCode of classCodes) {
    try {
      const s = await db.collection("classes").doc(classCode).collection("realEstateSettings").doc("settingsDoc").get();
      const rentDay = rentDayOf(s.exists ? s.data() : null);
      if (force || rentDay === today) {
        const r = await collectClassRent(classCode, nowMs);
        failures.push(...r.failures);
        total += r.total;
        count += r.count;
      } else if (rentDay === (today + 1) % 7) {
        await noticeClassRent(classCode, nowMs);
      }
    } catch (e) {
      logger.error(`[월세] ${classCode} 처리 실패:`, e);
      failures.push(classCode);
    }
  }
  logger.info(`[월세] 완료: ${count}건 ${total.toLocaleString()}원, 실패 ${failures.length}건`);
  // 삼키면 몇 달 멈춰도 «완료»로 보인다(2026-05-22~12-30). 걷은 매물은 lastRentPayment 가 막아 다시 돌려도 두 번 걷지 않는다.
  if (failures.length > 0) throw new Error(`월세 ${failures.length}건 실패: ${failures.slice(0, 10).join(", ")}`);
  return { count, total };
}

// 선생님이 «월세 걷기»를 눌렀을 때
const collectRentNow = onCall({ region: "asia-northeast3", timeoutSeconds: 120 }, async (request) => {
  const { classCode, isAdmin, isSuperAdmin } = await checkAuthAndGetUserData(request);
  if (!isAdmin && !isSuperAdmin) throw new HttpsError("permission-denied", "선생님만 월세를 걷을 수 있어요.");
  if (!classCode || typeof classCode !== "string" || classCode.includes("/")) throw new HttpsError("failed-precondition", "학급 정보가 없어요.");
  const r = await collectClassRent(classCode, Date.now(), { manual: true });
  await db.collection("classes").doc(classCode).collection("realEstateSettings").doc("settingsDoc")
    .set({ lastRentCollection: sts() }, { merge: true });
  return { count: r.count, total: r.total, short: r.short, skipped: r.rented - r.count - r.failures.length, failed: r.failures.length };
});

// 집주인이 «월세 받기»를 눌렀을 때. 두 번 눌러도 비어 있으면 0 이다.
const claimRent = onCall({ region: "asia-northeast3" }, async (request) => {
  const { uid } = await checkAuthAndGetUserData(request);
  const ref = db.collection("users").doc(uid);
  return db.runTransaction(async (tx) => {
    const u = (await tx.get(ref)).data() || {};
    const total = Math.floor(Number(u.rentInbox?.total) || 0);
    if (total <= 0) return { amount: 0, items: [], cashAfter: Number(u.cash) || 0 };
    const items = Object.entries(u.rentInbox.items || {}).map(([propertyId, amount]) => ({ propertyId, amount }));
    tx.update(ref, { cash: inc(total), rentInbox: admin.firestore.FieldValue.delete(), updatedAt: sts() });
    tx.set(ref.collection("transactions").doc(), {
      type: "rentIncome", amount: total,
      description: `[월세 받기] ${items.map((i) => `#${i.propertyId}`).join(", ")} 월세 ${total.toLocaleString()}원`,
      rentAmount: total, timestamp: sts(),
    });
    return { amount: total, items, cashAfter: (Number(u.cash) || 0) + total };
  });
});

module.exports = { addToInbox, collectClassRent, noticeClassRent, runRentDay, collectRentNow, claimRent };
