// ⛏️ 깜지코인 — 깜지코인 화면(내 깜지 · 국고에 팔기 · 낸 벌금 돌려받기 · 선물 · 장터).
import React, { useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { getCurrencyUnit } from "../../utils/numberFormatter";
import { confirmDialog } from "../../utils/confirmDialog";
import { toast } from "../../utils/toast";
import { sortByStudentNumber, numberedStudentName } from "../../utils/studentOrder";
import { currentNickname } from "../../utils/displayName";
import { Gift, Inbox, Landmark, HandCoins, ShoppingCart } from "lucide-react";
import { logger } from "../../utils/logger";
import { GOV, kkamjiAction, offerTotal, fineSheets } from "../../utils/kkamji";

const won = (n) => `${Number(n || 0).toLocaleString()}${getCurrencyUnit()}`;
const toInt = (v) => (/^\d+$/.test(String(v).replace(/,/g, "")) ? Number(String(v).replace(/,/g, "")) : 0);
const card = "rounded-2xl border border-slate-200 bg-white p-4";
const field = "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-800";
const primary = "min-h-[44px] rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-50";
const plain = "min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50";

export default function KkamjiMarket({ state, reload }) {
  const { user, userDoc, allClassMembers, refreshUserDocument } = useAuth();
  const uid = user?.uid;
  const isTeacher = !!(userDoc?.isAdmin || userDoc?.isSuperAdmin);
  const mine = state.wallets[isTeacher ? GOV : uid] || 0; // 선생님 화면에서는 정부 깜지
  const [busy, setBusy] = useState(false);
  const due = state.due[uid] || 0; // 낼 깜지
  const [submit, setSubmit] = useState(null); // null = 손대지 않음 → 낼 수 있는 만큼 채워 둔다
  const [sell, setSell] = useState("1");
  const [gift, setGift] = useState({ to: "", sheets: "1" });
  const [offer, setOffer] = useState({ sheets: "1", unitPrice: String(state.price) });
  const [fines, setFines] = useState(null);

  const friends = useMemo(
    () => sortByStudentNumber((allClassMembers || []).filter((m) => m.id !== uid && !m.isAdmin && !m.isSuperAdmin && !m.isTeacher)),
    [allClassMembers, uid],
  );

  const run = async (ask, action, data, done) => {
    if (busy) return;
    setBusy(true);
    try {
      if (!(await confirmDialog(ask))) return;
      await kkamjiAction(action, data);
      toast.success(done);
      if (action === "payFine") setFines((f) => (f || []).filter((x) => x.id !== data.fineId));
    } catch (e) {
      toast.error(e?.message || "처리하지 못했어요.");
    } finally {
      // 실패해도 다시 읽는다 — 답만 끊기고 서버는 처리했을 수 있고, 장터 물건이 이미 팔렸을 수도 있다
      try {
        await Promise.all([reload(), refreshUserDocument?.()]);
      } catch (e) {
        logger.warn("[깜지] 새로 읽기 실패", e);
      }
      setBusy(false);
    }
  };

  const loadFines = async () => {
    if (busy) return;
    setBusy(true);
    try {
      setFines((await kkamjiAction("fines")).fines);
    } catch (e) {
      toast.error(e?.message || "벌금을 불러오지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const sellN = toInt(sell);
  const submitText = submit ?? String(Math.min(due, mine, 100) || 1);
  const submitN = toInt(submitText);
  const giftN = toInt(gift.sheets);
  const offerN = toInt(offer.sheets);
  const offerPrice = toInt(offer.unitPrice);
  const sellerOf = (o) => (o.sellerId === GOV ? "정부" : `${currentNickname(o.sellerId, allClassMembers)}님`);
  const friend = friends.find((f) => f.id === gift.to);

  const giftCard = (
    <section className={card}>
      <h3 className="mb-3 text-base font-bold text-slate-800"><Gift size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />{isTeacher ? "학생" : "친구"}에게 주기</h3>
      <div className="flex flex-wrap gap-2">
        <select className={`${field} flex-1`} aria-label="받을 친구" value={gift.to} onChange={(e) => setGift({ ...gift, to: e.target.value })}>
          <option value="">친구 고르기</option>
          {friends.map((f) => <option key={f.id} value={f.id}>{numberedStudentName(f)}</option>)}
        </select>
        <input className={field} style={{ width: 72 }} inputMode="numeric" aria-label="줄 장수" value={gift.sheets} onChange={(e) => setGift({ ...gift, sheets: e.target.value })} />
        <button type="button" className={plain} disabled={busy || !friend || giftN < 1 || giftN > mine}
          onClick={() => run(`${friend.name}님에게 깜지 ${giftN}장을 줄까요?`, "gift", { targetId: friend.id, sheets: giftN }, "깜지를 보냈어요!")}>
          주기
        </button>
      </div>
    </section>
  );

  return (
    <div className="grid gap-4" data-testid="kkamji-market">
      {isTeacher && (
        <>
          <section className={`${card} bg-white`}>
            <div className="text-sm font-bold text-slate-600">🏛️ 정부 깜지</div>
            <div className="mt-1 text-3xl font-extrabold text-slate-900" data-testid="kkamji-gov">{mine}장</div>
            <p className="mt-1 break-keep text-sm text-slate-600">
              학생이 국고에 팔거나 벌금으로 낸 깜지가 여기 모여요. 선생님이 <b>정부 깜지</b>를 장터에 올려 팔면 그 돈은 국고로 들어와요.
            </p>
          </section>
          {giftCard}
        </>
      )}
      {!isTeacher && (
        <>
          <section className={`${card} bg-white`}>
            <div className="text-sm font-bold text-slate-600">⛏️ 내 깜지코인</div>
            <div className="mt-1 text-3xl font-extrabold text-slate-900" data-testid="kkamji-mine">{mine}장</div>
            <p className="mt-1 text-sm text-slate-600">
              종이 깜지를 선생님·대통령·알찬은행장에게 내면 1장마다 깜지코인 1개가 생겨요(아직 돈은 아니에요). 종이는 정부가 보관해요. 종이로 다시 찾고 싶으면 선생님·대통령·알찬은행장에게 <b>깜지 인출</b>을 부탁해요(찾은 만큼 앱 깜지가 줄어요).
              그다음 <b>제출하기 · 친구에게 팔기 · 국고에 팔기(1장 {won(state.price)}) · 낸 벌금 돌려받기</b> 중에서 골라요.
              지금까지 캔 깜지 {state.mined[uid] || 0}장
            </p>
          </section>

          <section className={due > 0 ? "rounded-2xl border-2 border-red-300 bg-red-50 p-4" : card} data-testid="kkamji-submit">
            <h3 className={`font-bold ${due > 0 ? "text-lg text-red-900" : "text-base text-slate-800"}`}><Inbox size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />{due > 0 ? "깜지벌금" : "깜지 제출"} <span className={due > 0 ? "text-red-700" : "text-indigo-700"}>· {due > 0 ? `${due}장 내야 해요` : "낼 깜지 없음"}</span></h3>
            {due > 0 && (
              <>
                <p className="mt-1 break-keep text-sm text-slate-600">
                  내 깜지로 내요.{mine < due ? ` ${due - mine}장이 모자라요 — 직접 써서 등록하거나 아래 깜지 장터에서 구해 보세요.` : ""}
                </p>
                <div className="mt-3 flex gap-2">
                  <input className={field} inputMode="numeric" aria-label="제출할 장수" value={submitText} onChange={(e) => setSubmit(e.target.value)} />
                  <button type="button" className={`${primary} shrink-0`} disabled={busy || submitN < 1 || submitN > 100 || submitN > mine || submitN > due}
                    onClick={() => { setSubmit(null); run(`깜지 ${submitN}장을 제출할까요?\n제출한 깜지는 다시 돌려받을 수 없어요.`, "submit", { sheets: submitN }, "깜지를 제출했어요!"); }}>
                    제출하기
                  </button>
                </div>
              </>
            )}
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className={card}>
              <h3 className="mb-3 text-base font-bold text-slate-800"><Landmark size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />국고에 팔기</h3>
              <div className="flex gap-2">
                <input className={field} inputMode="numeric" aria-label="팔 장수" value={sell} onChange={(e) => setSell(e.target.value)} />
                <button type="button" className={`${primary} shrink-0`} disabled={busy || sellN < 1 || sellN > mine}
                  onClick={() => run(`깜지 ${sellN}장을 국고에 ${won(sellN * state.price)}에 팔까요?`, "sell", { sheets: sellN }, "깜지를 팔았어요!")}>
                  팔기
                </button>
              </div>
            </section>

            {giftCard}
          </div>

          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-800"><HandCoins size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />낸 벌금 돌려받기 <span className="text-sm font-semibold text-slate-500">(깜지로 환급)</span></h3>
              <button type="button" className={plain} disabled={busy} onClick={loadFines}>돌려받을 벌금 보기</button>
            </div>
            <p className="mt-1 break-keep text-sm text-slate-600"><b>돈으로 이미 낸 벌금</b>을 깜지로 바꿔 돈을 돌려받아요. 깜지 1장 = {won(state.price)}이라, 깜지를 내면 그만큼 돈이 다시 들어와요. 최근 30일 벌금만 돼요.</p>
            <p className="mt-1 break-keep text-xs text-slate-500">※ 위의 «깜지벌금»은 선생님이 깜지로 내라고 한 벌이에요. 여기는 그것과 다른, 돈으로 낸 벌금을 되찾는 곳이에요.</p>
            {fines && fines.length === 0 && <p className="mt-3 text-sm text-slate-500">돌려받을 벌금이 없어요.</p>}
            {fines && fines.map((f) => {
              const p = fineSheets(f.amount, state.price);
              return (
                <div key={f.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3" data-testid="kkamji-fine">
                  <div className="min-w-0 flex-1 text-sm text-slate-700">
                    낸 벌금 <b>{won(f.amount)}</b> · {new Date(f.at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}
                    <div className="break-keep text-slate-500">{f.reason}</div>
                  </div>
                  <button type="button" className={primary} disabled={busy || p.sheets > mine}
                    onClick={() => run(`깜지 ${p.sheets}장을 내고 ${won(p.sheets * state.price)}을 돌려받을까요?\n(벌금 ${won(f.amount)}${p.change ? ` + 거스름돈 ${won(p.change)}` : ""})`, "payFine", { fineId: f.id }, `${won(p.sheets * state.price)}을 돌려받았어요!`)}>
                    깜지 {p.sheets}장 내고 {won(p.sheets * state.price)} 받기
                  </button>
                </div>
              );
            })}
          </section>
        </>
      )}

      <section className={card}>
        <h3 className="text-base font-bold text-slate-800"><ShoppingCart size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />깜지 장터</h3>
        <p className="mt-1 break-keep text-sm text-slate-600">친구가 올린 깜지가 팔리면 그 돈은 <b>깜지를 판 친구</b>에게 들어가요. 사는 사람이 부가세 10%를 더 내고, 부가세만 국고로 가요.</p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-sm text-slate-600">장수
              <input className={field} style={{ width: 80, display: "block" }} inputMode="numeric" value={offer.sheets} onChange={(e) => setOffer({ ...offer, sheets: e.target.value })} />
            </label>
            <label className="flex-1 text-sm text-slate-600" style={{ minWidth: 150 }}>한 장 값
              <input className={field} inputMode="numeric" value={offer.unitPrice} onChange={(e) => setOffer({ ...offer, unitPrice: e.target.value })} />
            </label>
            <button type="button" className={primary} disabled={busy || offerN < 1 || offerN > mine || offerPrice < 1}
              onClick={() => run(
                `깜지 ${offerN}장을 한 장에 ${won(offerPrice)}씩 장터에 올릴까요?${offerPrice < state.price ? `\n⚠️ 국고에 팔면 한 장에 ${won(state.price)}을 받아요.` : ""}`,
                "offer", { sheets: offerN, unitPrice: offerPrice }, "장터에 올렸어요!")}>
              올리기
            </button>
          </div>
        {state.offers.length === 0 && <p className="mt-3 text-sm text-slate-500">장터에 나온 깜지가 없어요.</p>}
        {state.offers.map((o) => (
          <div key={o.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3" data-testid="kkamji-offer">
            <div className="min-w-0 flex-1 text-sm text-slate-700">
              <b>{o.sellerId === GOV ? "🏛️ 정부" : currentNickname(o.sellerId, allClassMembers)}</b> · 깜지 {o.sheets}장 · 한 장 {won(o.unitPrice)}
              <div className="text-slate-500">부가세 10% 더해서 모두 {won(offerTotal(o))}</div>
            </div>
            {o.sellerId === uid || isTeacher ? (
              <button type="button" className={plain} disabled={busy} onClick={() => run(`${sellerOf(o)}의 깜지 ${o.sheets}장을 장터에서 내릴까요?`, "cancelOffer", { offerId: o.id }, "장터에서 내렸어요.")}>내리기</button>
            ) : (
              <button type="button" className={primary} disabled={busy || (userDoc?.cash || 0) < offerTotal(o)}
                onClick={() => run(`${sellerOf(o)}의 깜지 ${o.sheets}장을 ${won(offerTotal(o))}에 살까요?`, "buy", { offerId: o.id, sheets: o.sheets, unitPrice: o.unitPrice }, "깜지를 샀어요!")}>사기</button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
