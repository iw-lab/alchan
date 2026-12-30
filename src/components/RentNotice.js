// 월세 알림 — 세입자에게 «내일 내요 / 냈어요» 팝업, 집주인에게 첫 화면 «받을 월세» 띠.
//   값은 본인 문서(rentNotice·rentInbox)에 실려 온다 = 추가 읽기 0. 서버: functions/rentService.js
import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { db, doc, runTransaction, deleteField } from "../firebase";
import { Modal, Button } from "./ui/index";
import { logger } from "../utils/logger";
import { inboxTotal, kstDate, money } from "../utils/rent";

export function RentInboxBanner({ userDoc }) {
  const total = inboxTotal(userDoc);
  if (!total) return null;
  return (
    <div data-testid="rent-inbox-banner" className="mb-2 flex items-center gap-2 rounded-2xl border-2 border-emerald-600 bg-white px-4 py-2">
      <span aria-hidden="true">🏠</span>
      <p className="flex-1 m-0 text-sm text-slate-900"><b>월세 {money(total)}</b>이 기다리고 있어요.</p>
      <Link to="/real-estate" className="shrink-0 inline-flex items-center min-h-[40px] rounded-lg bg-emerald-700 px-3 text-[13px] font-bold text-white whitespace-nowrap">받으러 가기</Link>
    </div>
  );
}

export default function RentNotice({ userDoc, userId, now = Date.now() }) {
  const navigate = useNavigate();
  const [closedAt, setClosedAt] = useState(null);
  const n = userDoc?.rentNotice;
  // «내일 내요»는 보낸 그날만 맞는 말이다
  if (!n?.at || n.at === closedAt || (n.kind === "soon" && kstDate(now) !== kstDate(n.at))) return null;
  const close = (go) => {
    setClosedAt(n.at);
    // 그 사이 새 알림이 왔으면 지우지 않는다
    const ref = doc(db, "users", userId);
    runTransaction(db, async (tx) => {
      const cur = (await tx.get(ref)).data()?.rentNotice;
      if (cur?.at === n.at) tx.update(ref, { rentNotice: deleteField() });
    }).catch((e) => logger.error("[RentNotice] 닫기 실패:", e));
    if (go) navigate("/real-estate");
  };
  const to = n.ownerName === "정부" ? "정부" : "집주인";
  return (
    <Modal isOpen onClose={() => close(false)} size="sm" title={n.kind === "soon" ? "🏠 내일 월세를 내요" : "🏠 월세를 냈어요"}
      footer={<><Button variant="secondary" onClick={() => close(true)}>내 부동산 보기</Button><Button onClick={() => close(false)}>확인</Button></>}>
      <div data-testid="rent-notice" className="space-y-2 text-[16px] text-slate-900">
        {n.kind === "soon" ? (<>
          <p className="m-0">내일 아침 <b>{n.propertyId}번 집</b> 월세 <b className="text-red-700">{money(n.rent + (n.arrears || 0))}</b>을 {to}에게 내요.</p>
          {n.arrears > 0 && <p className="m-0">밀린 월세 {money(n.arrears)}이 들어 있어요.</p>}
        </>) : (<>
          <p className="m-0"><b>{n.propertyId}번 집</b> 월세 <b className="text-red-700">{money(n.paid)}</b>을 {to}에게 냈어요.</p>
          {n.arrears > 0 && <p className="m-0 font-bold text-red-700">돈이 모자라 {money(n.arrears)}이 밀렸어요. 다음 월세날에 함께 내요.</p>}
          <p className="m-0">남은 현금: <b>{money(n.cashAfter)}</b></p>
        </>)}
      </div>
    </Modal>
  );
}
