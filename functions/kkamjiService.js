/* eslint-disable max-len */
// ===================================================================================
// ⛏️ 깜지코인 (2026-12-17) — 깜지를 쓰면 «채굴». 선생님(또는 임명된 대통령·알찬은행장)이 깜지를 확인하면 그 장수만큼 코인이 생긴다.
//   - 학급마다 따로(kkamji/{classCode}) · 선생님이 켠 학급에서만 돈다(기본 꺼짐).
//   - 국고가 1장을 정한 값(기본 100만)에 언제나 사 준다 · 낸 벌금을 깜지로 돌려받을 수 있다(환급) · 학생끼리 선물·장터 거래.
//   - 장부·현금은 여기서만 쓴다(rules 는 같은 학급 읽기만). 현금은 increment, 학생↔국고는 같은 트랜잭션.
//   - 원장 = activity_logs 하나(최상위 amount). 다른 원장엔 안 쓴다(두 줄 방지).
// ===================================================================================
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const {
  checkAuthAndGetUserData, checkIdempotent, markIdempotent, hasAdminPower, findApprovedAdminSnap,
  sanitizeInput, db, admin, logger,
} = require("./utils");
const M = require("./kkamjiMath");
const { buildJobMap, hasJobTitle, toJobIdArray } = require("./jobUtils");

const MANAGER_TITLES = ["대통령", "알찬은행장"]; // 임명 전용 직업 — 스스로 고른 것은 hasJobTitle 이 안 센다(화면 사본 src/utils/jobPermissions.js)

const FINE_TYPE = "벌금 납부"; // processFine · applyTaxSettlement 가 남기는 기록 종류
const FINE_DAYS = 30;
const SHARED_ACTIONS = ["mine", "assign", "send", "take", "withdraw", "deposit"]; // 임명된 대통령·알찬은행장도 하는 일
const MAX_TARGETS = 60; // 한 번에 보내기·가져오기 할 수 있는 학생 수
const MANAGER_ACTIONS = ["settings", ...SHARED_ACTIONS]; // 선생님 · settings 빼고는 임명된 대통령·알찬은행장도
const STUDENT_ACTIONS = ["submit", "sell", "payFine", "buy"];
const BOTH_ACTIONS = ["gift", "offer", "cancelOffer"]; // 선생님이 하면 정부 깜지로 한다

const bad = (msg) => new HttpsError("invalid-argument", msg);
const stop = (msg) => new HttpsError("failed-precondition", msg);
const isId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const won = (n) => `${n.toLocaleString()}원`;
// 정수가 정확한 범위의 현금만 — 문자열·NaN 에 increment 하면 잔액이 덮인다
const cashOk = (u) => typeof u.cash === "number" && Number.isFinite(u.cash) && Math.abs(u.cash) < 9e15;
const fineAmountOf = (log) => {
  const v = Math.abs(Number(log.amount) || Number(log.metadata?.amount) || 0);
  return Number.isInteger(v) && v <= 1e10 ? v : 0;
};

exports.kkamjiAction = onCall({ region: "asia-northeast3" }, async (request) => {
  const { uid, classCode, userData } = await checkAuthAndGetUserData(request);
  const data = request.data || {};
  const { action, idempotencyKey } = data;
  if (!isId(classCode) || classCode === "미지정") throw stop("학급 코드가 없습니다.");
  const isTeacher = hasAdminPower(userData);
  const actor = isTeacher ? M.GOV : uid; // 이 사람이 쓰는 지갑
  const stateRef = db.collection("kkamji").doc(classCode);
  const FV = admin.firestore.FieldValue;

  // 내 벌금 목록(읽기만) — 아직 깜지로 내지 않은 최근 30일치
  if (action === "fines") {
    const snap = await db.collection("activity_logs")
      .where("userId", "==", uid).where("type", "==", FINE_TYPE).limit(200).get();
    const since = Date.now() - FINE_DAYS * 86400e3;
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .filter((l) => l.classCode === classCode && fineAmountOf(l) > 0 && (l.timestamp?.toMillis?.() || 0) >= since)
      .map((l) => ({ id: l.id, amount: fineAmountOf(l), reason: String(l.description || "벌금"), at: l.timestamp.toMillis() }))
      .sort((a, b) => b.at - a.at).slice(0, 60);
    const paid = rows.length ? await db.getAll(...rows.map((r) => stateRef.collection("paidFines").doc(r.id))) : [];
    return { fines: rows.filter((_, i) => !paid[i].exists).slice(0, 20) };
  }

  if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9-]{16,64}$/.test(idempotencyKey)) {
    throw bad("요청 번호가 올바르지 않습니다. 화면을 새로고침해 주세요.");
  }
  // 깜지 확인(mine)·낼 깜지 정하기(assign)는 선생님이 임명한 대통령·알찬은행장도 한다. 자기 것도 된다(2026-12-17 사용자). 값·켜고 끄기는 선생님만.
  //   누가 했는지는 기록(activity_logs metadata.by·«대통령 ○○ 확인»·«알찬은행장 ○○ 확인»)에 남는다.
  const asManager = SHARED_ACTIONS.includes(action) && !isTeacher;
  const notManager = () => new HttpsError("permission-denied", "선생님이나 선생님이 임명한 대통령·알찬은행장만 할 수 있습니다.");
  if (action === "settings" && !isTeacher) throw new HttpsError("permission-denied", "선생님만 할 수 있습니다.");
  if (asManager && !toJobIdArray(userData.appointedJobIds).length) throw notManager();
  if (STUDENT_ACTIONS.includes(action) && isTeacher) throw stop("학생만 할 수 있습니다.");
  if (![...MANAGER_ACTIONS, ...STUDENT_ACTIONS, ...BOTH_ACTIONS].includes(action)) throw bad("알 수 없는 동작입니다.");

  const { sheets, targetId, targetIds, offerId, fineId, unitPrice, enabled, price } = data;
  if (action === "settings" && (typeof enabled !== "boolean" || !M.isPrice(price))) throw bad(`깜지 값은 1원 ~ ${won(M.MAX_PRICE)} 사이 정수여야 합니다.`);
  if (["mine", "assign"].includes(action) && !(Number.isInteger(sheets) && M.isSheets(Math.abs(sheets)))) throw bad(`장수는 1 ~ ${M.MAX_SHEETS} 사이여야 합니다.`);
  if (["submit", "sell", "gift", "offer", "send", "take", "withdraw", "deposit"].includes(action) && !M.isSheets(sheets)) throw bad(`장수는 1 ~ ${M.MAX_SHEETS} 사이여야 합니다.`);
  if (["mine", "assign", "gift", "withdraw", "deposit"].includes(action) && !isId(targetId)) throw bad("학생을 골라 주세요.");
  if (["send", "take"].includes(action) && !(Array.isArray(targetIds) && targetIds.length >= 1 && targetIds.length <= MAX_TARGETS && targetIds.every(isId) && new Set(targetIds).size === targetIds.length)) {
    throw bad(`학생을 1 ~ ${MAX_TARGETS}명 골라 주세요.`);
  }
  if (action === "gift" && targetId === uid) throw bad("자기 자신에게는 줄 수 없습니다.");
  if (action === "offer" && !M.isOfferPrice(unitPrice)) throw bad("한 장 값을 올바르게 적어 주세요.");
  if (["buy", "cancelOffer"].includes(action) && !isId(offerId)) throw bad("장터 물건을 찾을 수 없습니다.");
  if (action === "payFine" && !isId(fineId)) throw bad("벌금을 골라 주세요.");

  const needTreasury = ["sell", "payFine", "buy"].includes(action);
  let treasuryRef = null;
  if (needTreasury) {
    const snap = await findApprovedAdminSnap(classCode);
    if (snap.empty) throw stop("국고(승인된 선생님) 계정을 찾을 수 없습니다.");
    treasuryRef = snap.docs[0].ref;
  }

  const log = (tx, userId, userName, type, description, amount, metadata = {}) => tx.set(db.collection("activity_logs").doc(), {
    classCode, userId, userName: userName || "학생", type, description: sanitizeInput(description), amount, couponAmount: 0,
    metadata: { ...metadata, kkamji: true, by: uid }, timestamp: FV.serverTimestamp(), createdAt: FV.serverTimestamp(),
    expireAt: admin.firestore.Timestamp.fromMillis(Date.now() + 90 * 86400e3),
  });
  const addCash = (tx, ref, amount) => tx.update(ref, { cash: FV.increment(amount), updatedAt: FV.serverTimestamp() });

  try {
    return await db.runTransaction(async (tx) => {
      // ── 읽기 ──
      const keyRef = await checkIdempotent(tx, `kk_${uid}_${idempotencyKey}`);
      const s = M.readState((await tx.get(stateRef)).data());
      const readUser = async (id, label) => {
        const ref = db.collection("users").doc(id);
        const snap = await tx.get(ref);
        if (!snap.exists || snap.data().classCode !== classCode) throw stop(`같은 학급의 ${label}만 할 수 있습니다.`);
        return { ref, ...snap.data() };
      };
      const me = await readUser(uid, "사용자");
      // 권한은 커밋 시점 문서로 다시 본다(확인과 실행 사이에 승인이 취소될 수 있다)
      if (hasAdminPower(me) !== isTeacher) throw new HttpsError("permission-denied", "권한이 바뀌었습니다. 새로고침해 주세요.");
      // 임명 여부도 커밋 시점 문서로 본다 — 해임된 직후의 요청은 거절된다
      let title = "";
      if (asManager) {
        const jobs = await tx.get(db.collection("jobs").where("classCode", "==", classCode).where("title", "in", MANAGER_TITLES));
        const jobMap = buildJobMap(jobs);
        title = MANAGER_TITLES.find((t) => hasJobTitle(me, jobMap, t));
        if (!title) throw notManager();
      }
      const readTreasury = async () => {
        const t = await readUser(treasuryRef.id, "국고");
        if (!hasAdminPower(t)) throw stop("국고(승인된 선생님) 계정을 찾을 수 없습니다.");
        return t;
      };
      if (action !== "settings" && action !== "cancelOffer" && !s.enabled) throw stop("우리 반은 아직 깜지코인을 켜지 않았습니다.");

      const patch = { classCode, updatedAt: FV.serverTimestamp() }; // 장부에 merge 할 조각
      const wallets = {};
      const mined = {};
      const offers = {};
      const due = {};
      const selfMined = {};
      const move = (id, n) => { // 지갑 증감 — 0장 아래로는 못 간다
        const next = (wallets[id] ?? M.walletOf(s, id)) + n;
        if (next < 0) throw stop(`깜지가 모자랍니다. (가진 깜지 ${M.walletOf(s, id)}장)`);
        wallets[id] = next;
      };
      const out = {};
      const writes = []; // 읽기가 다 끝난 뒤 한꺼번에

      if (action === "settings") {
        patch.enabled = enabled;
        patch.price = price;
      } else if (action === "mine") {
        const isGov = targetId === M.GOV;
        const t = isGov ? { name: "정부" } : await readUser(targetId, "학생");
        if (!isGov && (hasAdminPower(t) || t.isAdmin === true)) throw stop("선생님 깜지는 «정부»에 넣어 주세요.");
        // 취소는 그 학생이 직접 캔 만큼만 — 선물·구매로 받은 깜지까지 지우면 «채굴 − 사용 = 남은 깜지»가 어긋난다
        const dug = Number(s.mined[targetId]) || 0;
        if (dug + sheets < 0) throw stop(`취소는 직접 캔 깜지까지만 됩니다. (캔 깜지 ${dug}장)`);
        move(targetId, sheets);
        mined[targetId] = dug + sheets;
        if (asManager && targetId === uid) selfMined[uid] = Math.max(0, (Number(s.selfMined[uid]) || 0) + sheets);
        writes.push(() => log(tx, isGov ? uid : targetId, isGov ? me.name : t.name, "깜지 채굴", (isGov ? "[정부] " : "") + (sheets > 0 ? `깜지 ${sheets}장 확인 → 깜지코인 ${sheets}개 채굴` : `깜지 확인 취소 ${-sheets}장`) + (asManager ? ` (${title} ${me.name || "학생"} 확인)` : ""), 0, { sheets, byManager: asManager }));
      } else if (action === "assign") {
        const t = await readUser(targetId, "학생");
        if (hasAdminPower(t) || t.isAdmin === true) throw stop("선생님 계정에는 넣지 않습니다.");
        const next = M.dueOf(s, targetId) + sheets;
        if (next < 0) throw stop(`줄일 수 있는 건 남은 ${M.dueOf(s, targetId)}장까지입니다.`);
        if (next > M.MAX_DUE) throw stop(`낼 깜지는 ${M.MAX_DUE}장까지만 쌓을 수 있습니다.`);
        due[targetId] = next;
        writes.push(() => log(tx, targetId, t.name, "깜지 제출", `낼 깜지 ${sheets > 0 ? `${sheets}장 추가` : `${-sheets}장 줄임`} (남은 ${next}장)${asManager ? ` (${title} ${me.name || "학생"})` : ""}`, 0, { sheets: 0, due: next, byManager: asManager }));
      } else if (action === "send" || action === "take") {
        // 보내기 = 정부 깜지 → 학생 · 가져오기 = 학생 깜지 → 정부(가진 만큼만, 0장 아래로는 안 간다). 새로 생기거나 사라지는 깜지는 없다.
        const people = await Promise.all(targetIds.map((id) => readUser(id, "학생")));
        if (people.some((t) => hasAdminPower(t) || t.isAdmin === true)) throw stop("선생님 계정은 고를 수 없습니다.");
        const who = asManager ? ` (${title} ${me.name || "학생"})` : "";
        out.count = 0;
        out.total = 0;
        targetIds.forEach((id, i) => {
          const n = action === "send" ? sheets : Math.min(sheets, M.walletOf(s, id));
          if (n < 1) return;
          move(id, action === "send" ? n : -n);
          out.count += 1;
          out.total += n;
          writes.push(() => log(tx, id, people[i].name, action === "send" ? "깜지 보내기" : "깜지 가져오기",
            action === "send" ? `정부에서 깜지 ${n}장을 받음${who}` : `깜지 ${n}장을 정부가 가져감${who}`, 0, { sheets: action === "send" ? n : -n, byManager: asManager }));
        });
        if (!out.total) throw stop("고른 학생이 가진 깜지가 없습니다.");
        if (action === "send" && out.total > M.walletOf(s, M.GOV)) throw stop(`정부 깜지가 모자랍니다. (필요 ${out.total}장 · 정부 깜지 ${M.walletOf(s, M.GOV)}장)`);
        move(M.GOV, action === "send" ? -out.total : out.total);
      } else if (action === "withdraw" || action === "deposit") {
        // 인출 = 걷어 둔 종이를 돌려주고 앱 깜지를 줄인다 · 다시 넣기 = 그 종이를 받고 앱 깜지를 늘린다. 같은 깜지가 종이와 앱에 동시에 있지 않게 한다.
        const isGov = targetId === M.GOV;
        const t = isGov ? { name: "정부" } : await readUser(targetId, "학생");
        if (!isGov && (hasAdminPower(t) || t.isAdmin === true)) throw stop("선생님 깜지는 «정부»에서 해 주세요.");
        const n = action === "withdraw" ? -sheets : sheets;
        if (s.papersOut - n < 0) throw stop(`다시 넣기는 인출해 간 ${s.papersOut}장까지만 됩니다. 새로 쓴 깜지는 «깜지 등록»에서 넣어 주세요.`);
        move(targetId, n);
        patch.papersOut = s.papersOut - n;
        writes.push(() => log(tx, isGov ? uid : targetId, isGov ? me.name : t.name, n < 0 ? "깜지 인출" : "깜지 다시 넣기", (isGov ? "[정부] " : "") + (n < 0 ? `깜지 ${sheets}장을 종이로 찾음` : `종이 깜지 ${sheets}장을 다시 넣음`) + (asManager ? ` (${title} ${me.name || "학생"})` : ""), 0, { sheets: n, byManager: asManager }));
      } else if (action === "submit") {
        const left = M.dueOf(s, uid) - sheets;
        if (left < 0) throw stop(`낼 깜지는 ${M.dueOf(s, uid)}장입니다.`);
        move(uid, -sheets); // 낸 깜지는 사라진다(돈은 안 움직인다)
        due[uid] = left;
        writes.push(() => log(tx, uid, me.name, "깜지 제출", `깜지 ${sheets}장을 제출함 (남은 ${left}장)`, 0, { sheets: -sheets, due: left }));
      } else if (action === "sell" || action === "payFine") {
        const plan = { sheets, type: "깜지 판매", what: `깜지 ${sheets}장을 국고에 팜` };
        if (action === "payFine") {
          const fineRef = db.collection("activity_logs").doc(fineId);
          const paidRef = stateRef.collection("paidFines").doc(fineId);
          const [fineSnap, paidSnap] = await tx.getAll(fineRef, paidRef);
          const fine = fineSnap.exists ? fineSnap.data() : null;
          const amount = fine ? fineAmountOf(fine) : 0;
          if (!fine || fine.userId !== uid || fine.classCode !== classCode || fine.type !== FINE_TYPE || !amount) throw stop("내 벌금 기록을 찾을 수 없습니다.");
          if ((fine.timestamp?.toMillis?.() || 0) < Date.now() - FINE_DAYS * 86400e3) throw stop(`${FINE_DAYS}일이 지난 벌금은 돌려받을 수 없습니다.`);
          if (paidSnap.exists) throw stop("이미 돌려받은 벌금입니다.");
          const f = M.finePlan(amount, s.price);
          plan.sheets = f.sheets;
          plan.type = "벌금 깜지 환급";
          plan.what = `깜지 ${f.sheets}장을 내고 낸 벌금 ${won(amount)}을 돌려받음${f.change ? ` (거스름돈 ${won(f.change)})` : ""}`;
          writes.push(() => tx.set(paidRef, { userId: uid, amount, sheets: f.sheets, at: FV.serverTimestamp() }));
        }
        const treasury = await readTreasury();
        if (!cashOk(me) || !cashOk(treasury)) throw stop("잔액 데이터에 오류가 있습니다. 선생님께 알려 주세요.");
        const n = plan.sheets;
        const amount = n * s.price;
        move(uid, -n);
        move(M.GOV, n); // 국고가 산 깜지는 정부 것이 된다(장터에서 다시 팔 수 있다)
        Object.assign(out, { cashDelta: amount, sheets: n });
        writes.push(() => {
          addCash(tx, me.ref, amount);
          addCash(tx, treasury.ref, -amount);
          log(tx, uid, me.name, plan.type, plan.what, amount, { sheets: n, price: s.price, ...(fineId ? { fineId } : {}) });
        });
      } else if (action === "gift") {
        const t = await readUser(targetId, "학생");
        if (hasAdminPower(t) || t.isAdmin === true) throw stop("선생님께는 보낼 수 없습니다.");
        move(actor, -sheets);
        move(targetId, sheets);
        const giver = isTeacher ? "정부" : `${me.name || "친구"}님`;
        writes.push(() => {
          log(tx, uid, me.name, "깜지 선물", `${t.name || "친구"}님에게 깜지 ${sheets}장을 줌`, 0, { sheets: -sheets });
          log(tx, targetId, t.name, "깜지 선물", `${giver}에게 깜지 ${sheets}장을 받음`, 0, { sheets });
        });
      } else if (action === "offer") {
        if (M.openOffersOf(s, actor) >= M.MAX_OPEN_OFFERS) throw stop(`장터에는 한 번에 ${M.MAX_OPEN_OFFERS}개까지만 올릴 수 있습니다.`);
        if (M.saleAmounts(unitPrice, sheets).total > 1e10) throw stop("한 번에 파는 값이 너무 큽니다(100억까지).");
        move(actor, -sheets); // 올려 둔 깜지는 지갑에서 빠져 있다(두 번 팔기 방지)
        offers[db.collection("kkamji").doc().id] = { sellerId: actor, sellerName: isTeacher ? "정부" : me.name || "학생", sheets, unitPrice, at: Date.now() };
      } else { // buy · cancelOffer
        const o = Object.prototype.hasOwnProperty.call(s.offers, offerId) ? s.offers[offerId] : null;
        if (!o) throw stop("이미 팔렸거나 내려간 물건입니다.");
        if (action === "cancelOffer") {
          if (o.sellerId !== uid && !isTeacher) throw new HttpsError("permission-denied", "내가 올린 물건만 내릴 수 있습니다.");
          move(o.sellerId, o.sheets);
        } else {
          if (o.sellerId === uid) throw stop("내가 올린 물건은 살 수 없습니다.");
          // 화면에서 본 값과 다르면 멈춘다
          if (data.sheets !== o.sheets || data.unitPrice !== o.unitPrice) throw stop("물건 내용이 바뀌었습니다. 새로고침해 주세요.");
          const treasury = await readTreasury();
          const fromGov = o.sellerId === M.GOV; // 정부가 팔면 값도 국고로
          const seller = fromGov ? treasury : await readUser(o.sellerId, "판매자");
          if (![me, seller, treasury].every(cashOk)) throw stop("잔액 데이터에 오류가 있습니다. 선생님께 알려 주세요.");
          const a = M.saleAmounts(o.unitPrice, o.sheets);
          if (me.cash < a.total) throw stop("현금이 부족합니다.");
          move(uid, o.sheets);
          out.cashDelta = -a.total;
          writes.push(() => {
            addCash(tx, me.ref, -a.total);
            if (fromGov) addCash(tx, treasury.ref, a.total); // 값 + 부가세 모두 국고
            else {
              addCash(tx, seller.ref, a.seller);
              addCash(tx, treasury.ref, a.tax);
            }
            tx.set(db.collection("nationalTreasuries").doc(classCode), { vatRevenue: FV.increment(a.tax), lastUpdated: FV.serverTimestamp() }, { merge: true });
            log(tx, uid, me.name, "깜지 구매", `${fromGov ? "정부" : `${o.sellerName}님`}의 깜지 ${o.sheets}장을 삼 (부가세 ${won(a.tax)} 포함)`, -a.total, { sheets: o.sheets });
            log(tx, seller.ref.id, seller.name, "깜지 판매", `${me.name || "친구"}님에게 깜지 ${o.sheets}장을 팜`, a.seller, { sheets: -o.sheets });
          });
        }
        offers[offerId] = FV.delete();
      }

      // ── 쓰기 ── 바뀐 칸만 merge 한다.
      // 🔴 빈 맵({})은 싣지 않는다 — merge 여도 빈 맵은 그 칸을 통째로 덮어 남의 지갑·장터가 사라진다.
      writes.forEach((w) => w());
      for (const [field, map] of Object.entries({ wallets, mined, offers, due, selfMined })) {
        if (Object.keys(map).length) patch[field] = map;
      }
      tx.set(stateRef, patch, { merge: true });
      markIdempotent(tx, keyRef);
      return { success: true, ...out };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    logger.error(`[kkamjiAction] ${action} ${uid}`, error);
    throw new HttpsError("internal", "처리하지 못했습니다. 잠시 뒤 다시 해 주세요.");
  }
});
