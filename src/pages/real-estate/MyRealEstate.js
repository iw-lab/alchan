// 🔑 내 부동산 — 전체 부동산 바로 아래. 받을 월세를 직접 눌러 받고, 내가 사는 집의 다음 월세를 본다.
import React, { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { Button } from "../../components/ui/index";
import { logger } from "../../utils/logger";
import { toast } from "../../utils/toast";
import { currentNickname } from "../../utils/displayName";
import { KeyRound } from "lucide-react";
import { arrearsOf, inboxTotal, isPaused, money, nextRentMs, rentDateText, rentDayOf } from "../../utils/rent";

const names = (items) => items.map((i) => `${i.propertyId}번 집`).join(", ");
const Row = ({ children, onClick }) => (
  <li><button type="button" onClick={onClick} className="w-full min-h-[48px] text-left rounded-xl border border-slate-200 bg-white px-3 py-2 text-[15px] text-slate-900 hover:border-indigo-400">{children}</button></li>
);

export default function MyRealEstate({ user, members = [], properties, settings, onOpen, onClaimed, now = Date.now() }) {
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(null); // 방금 받은 월세
  const mine = properties.filter((p) => p.owner === user.id);
  const home = properties.find((p) => p.tenantId === user.id);
  const inbox = inboxTotal(user);
  const [taken, setTaken] = useState(false); // 받았는데 화면의 옛 금액이 아직 안 바뀐 동안
  useEffect(() => setTaken(false), [inbox]);
  const waiting = taken ? 0 : inbox;
  const day = rentDayOf(settings);
  const renting = home && home.owner !== user.id ? home : null;
  const rentals = mine.filter((p) => p.tenantId && p.tenantId !== user.id);
  const paidMs = (p) => p.lastRentPayment?.getTime?.();
  const next = rentals.filter((p) => !isPaused(paidMs(p), now)).map((p) => nextRentMs(day, now, paidMs(p)));
  const full = Number(settings.maxOwned) > 0 && mine.length >= Number(settings.maxOwned);

  const claim = async () => {
    setBusy(true);
    try {
      const { data } = await httpsCallable(functions, "claimRent")({});
      setTaken(true);
      if (data.amount > 0) setGot(data); else toast.info("받을 월세가 없어요. 이미 받았을 수 있어요.");
      onClaimed?.();
    } catch (e) {
      logger.error("[MyRealEstate] 월세 받기 실패:", e);
      toast.error("월세를 받지 못했어요. 돈은 그대로 쌓여 있으니 잠시 뒤 다시 눌러 주세요.");
    } finally { setBusy(false); }
  };

  return (
    <section data-testid="my-real-estate" className="mb-6 rounded-2xl border-2 border-indigo-200 bg-indigo-50 p-4 space-y-4">
      <h2 className="m-0 text-lg font-extrabold text-slate-900"><KeyRound size={20} aria-hidden="true" className="inline-block align-[-3px] mr-1" />내 부동산</h2>

      {got && (
        <div role="status" className="rounded-xl bg-emerald-700 p-4 text-white">
          <p className="m-0 text-xl font-extrabold">🎉 {money(got.amount)}이 들어왔어요!</p>
          <p className="m-0 mt-1 text-[15px]">{names(got.items)}에서 받은 월세예요. 지금 현금은 {money(got.cashAfter)}이에요.</p>
        </div>
      )}
      {waiting > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-emerald-600 bg-white p-4">
          <div>
            <p className="m-0 text-sm font-bold text-slate-700">받을 월세</p>
            <p className="m-0 text-2xl font-extrabold text-emerald-800">{money(waiting)}</p>
          </div>
          <Button variant="success" size="lg" onClick={claim} loading={busy}>월세 받기</Button>
        </div>
      )}

      {mine.length > 0 && (
        <div>
          <p className="m-0 mb-2 text-sm font-bold text-slate-700">
            내가 가진 집 {mine.length}채
            {next.length > 0 && ` · 다음 월세 ${rentDateText(Math.min(...next))}`}
          </p>
          <ul className="m-0 p-0 list-none grid gap-2 sm:grid-cols-2">
            {mine.map((p) => (
              <Row key={p.id} onClick={() => onOpen(p)}>
                <b>{p.id}번 집</b>{" "}
                {p.tenantId === user.id ? "내가 살아요 (월세 없음)" : p.tenantId ? <>{currentNickname(p.tenantId, members)} · 매주 <b>{money(p.rent)}</b></> : "빈집이에요. 들어올 친구를 찾아보세요"}
              </Row>
            ))}
          </ul>
        </div>
      )}

      {renting && (
        <div>
          <p className="m-0 mb-2 text-sm font-bold text-slate-700">내가 빌려 사는 집</p>
          <ul className="m-0 p-0 list-none">
            <Row onClick={() => onOpen(renting)}>
              <b>{renting.id}번 집</b> · {isPaused(paidMs(renting), now) ? <>월세는 지금 쉬는 중이에요(매주 {money(renting.rent)}).</> : <>{rentDateText(nextRentMs(day, now, paidMs(renting)))}에 월세 <b>{money(renting.rent)}</b>을 {renting.owner === "government" ? "정부" : "집주인"}에게 내요.</>}
              {arrearsOf(renting) > 0 && <span className="block font-bold text-red-700">밀린 월세 {money(arrearsOf(renting))}도 함께 내요.</span>}
              {!full && renting.rent > 0 && (renting.owner === "government" || renting.forSale) && (
                <span className="block mt-1 text-indigo-800">
                  월세 {Math.ceil((renting.salePrice || renting.price) / renting.rent)}번이면 이 집 값이에요. {user.cash >= (renting.salePrice || renting.price) ? "지금 살 수 있어요. 눌러 보세요." : `${money((renting.salePrice || renting.price) - (user.cash || 0))}을 더 모으면 살 수 있어요.`}
                </span>
              )}
            </Row>
          </ul>
        </div>
      )}

      {mine.length === 0 && (
        <p className="m-0 text-[15px] text-slate-800">
          아직 가진 집이 없어요. 위에서 <b>친구가 살고 있는 초록색 정부 집</b>을 사면, 월세날마다 그 친구가 낸 월세를 받아요.
        </p>
      )}
    </section>
  );
}
