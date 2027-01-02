// 짧게 쓴 금액(80억 440만) — 가리키면 전체 금액이 뜨고, 누르면 그 자리에서 전체로 바뀐다.
//   카드·목록에만 쓴다. 통장 내역·확인 창·대출·세금은 늘 전체 금액(formatMoney·formatKoreanCurrency).
import React, { useState } from "react";
import { formatKoreanShort, formatMoney, getCurrencyUnit } from "../utils/numberFormatter";

export default function ShortMoney({ value, unit, className = "" }) {
  const [full, setFull] = useState(false);
  const u = unit ?? getCurrencyUnit();
  const n = Number(value) || 0;
  const whole = unit === undefined ? formatMoney(n) : `${Math.round(n).toLocaleString()}${u}`;
  const short = formatKoreanShort(n, u);
  if (Math.abs(n) < 1e4) return <span className={className}>{short}</span>;
  const flip = (e) => { e.stopPropagation(); e.preventDefault(); setFull((v) => !v); };
  return (
    <span
      role="button"
      tabIndex={0}
      title={whole}
      aria-label={whole}
      className={`cursor-pointer ${className}`}
      onClick={flip}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") flip(e); }}
    >
      {full ? whole : short}
    </span>
  );
}
