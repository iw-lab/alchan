// 💳 학생 첫 화면 맨 위 잔액 카드 — 개인 통장처럼. 첫 직업의 색이 옅게 번지고, 할일을 낸 순간에만 0.6초 반짝인다(2027-01).
import React from "react";
import { useNavigate } from "react-router-dom";
import { Landmark, Send, Sprout, Ticket } from "lucide-react";
import ShortMoney from "./ShortMoney";
import { useMenuLocks } from "../contexts/MenuLocksContext";
import { jobLook } from "../utils/jobLook";

/** @param {{cash:number, coupons:number, jobTitle?:string, flashKey?:number}} props flashKey 가 바뀌면 한 번 반짝인다 */
export default function BalanceCard({ cash, coupons, jobTitle = "", flashKey = 0 }) {
  const navigate = useNavigate();
  const { lockedItemIds } = useMenuLocks();
  const { Icon, tone } = jobTitle ? jobLook(jobTitle) : { Icon: Sprout, tone: "green" };
  return (
    <section data-testid="wallet-box" aria-label="내 돈" className={`wallet-box tone-${tone}`}>
      {flashKey > 0 && <span key={flashKey} className="wallet-box__flash" aria-hidden="true" />}
      <span className="wallet-box__mark" aria-hidden="true"><Icon size={26} /></span>
      <div className="wallet-box__sum">
        <p className="wallet-box__who">{jobTitle || "아직 직업이 없어요"}</p>
        <p className="wallet-box__won"><ShortMoney value={cash} /></p>
        <p className="wallet-box__tick"><Ticket size={16} aria-hidden="true" />쿠폰 {Number(coupons || 0).toLocaleString()}장</p>
      </div>
      <div className="wallet-box__go">
        {!lockedItemIds.includes("myAssets") && <button type="button" onClick={() => navigate("/my-assets?transfer=true")}><Send size={18} aria-hidden="true" />송금</button>}
        {!lockedItemIds.includes("banking") && <button type="button" onClick={() => navigate("/banking")}><Landmark size={18} aria-hidden="true" />통장</button>}
      </div>
    </section>
  );
}
