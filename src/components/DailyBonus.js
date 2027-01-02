// 🎁 «오늘의 보너스» 한 줄 — 누르면 경제 퀴즈와 오늘의 제안이 펼쳐진다(2027-01). 저절로 뜨지 않는다.
//   접혀 있는 동안은 퀴즈 카드를 그리지 않는다 — 카드가 뜰 때 읽는 학급 설정 한 건도 그때만 읽는다.
import React, { useState } from "react";
import { ChevronDown, Gift } from "lucide-react";
import TodayTip from "./TodayTip";
import EconQuizCard from "./EconQuizCard";
import { dayKeyKST } from "../utils/econQuiz";

export default function DailyBonus({ userId, userDoc, onReward }) {
  const [open, setOpen] = useState(false);
  const solved = userDoc?.econQuiz?.day === dayKeyKST();
  return (
    <section data-testid="daily-bonus" className="mb-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="tone-tint tone-violet flex min-h-[48px] w-full items-center gap-2.5 rounded-2xl px-3 text-left">
        <span className="tone-icon" aria-hidden="true"><Gift size={18} /></span>
        <span className="text-base font-bold text-slate-900">오늘의 보너스</span>
        <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{solved ? "오늘 퀴즈를 풀었어요" : "경제 퀴즈 한 문제"}</span>
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-2">
          <EconQuizCard userId={userId} rawStats={userDoc?.econQuiz} classCode={userDoc?.classCode} onReward={onReward} />
          <TodayTip userId={userId} userDoc={userDoc} />
        </div>
      )}
    </section>
  );
}
