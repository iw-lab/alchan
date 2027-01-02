// 직업이 없는 학생의 첫 화면 — «직업 신청 → 승인 → 월요일 주급» 세 걸음(2027-01).
//   주급은 직업이 하나라도 있어야 들어온다(functions/salaryUtils.js). 금액은 적지 않는다 — 학급마다 인상률·세율이 다르다.
import React from "react";
import { Check, Sprout } from "lucide-react";

const STEPS = ["직업 신청", "승인 기다리기", "월요일에 주급 받기"];

/** @param {{pendingTitles?: string[], onPick: () => void}} props pendingTitles = 이미 신청해 기다리는 직업 이름 */
export default function JobStartGuide({ pendingTitles = [], onPick }) {
  const waiting = pendingTitles.length > 0;
  const now = waiting ? 1 : 0;
  return (
    <div data-testid="job-start-guide" className="tone-tint tone-green rounded-2xl p-4">
      <div className="flex items-start gap-3">
        <span className="tone-chip" aria-hidden="true"><Sprout className="h-5 w-5" /></span>
        <div className="min-w-0">
          <h4 className="m-0 break-keep text-lg font-bold text-slate-900">
            {waiting ? `«${pendingTitles.join(", ")}» 승인을 기다리고 있어요` : "첫 직업을 신청해 보세요"}
          </h4>
          <p className="m-0 mt-0.5 break-keep text-sm text-slate-700">선생님이 승인하면 월요일마다 주급이 들어와요.</p>
        </div>
      </div>
      <ol className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0 sm:flex-row sm:gap-2">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === now ? "step" : undefined}
            className={`flex min-h-[32px] flex-1 items-center gap-2 rounded-xl px-2.5 py-1 text-sm ${i === now ? "bg-[var(--tone)] font-bold text-white" : "bg-white text-slate-700"}`}
          >
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i === now ? "bg-white text-slate-900" : "bg-slate-100 text-slate-700"}`}>
              {i < now ? <Check size={14} aria-label="끝냄" /> : i + 1}
            </span>
            <span className="break-keep">{label}</span>
          </li>
        ))}
      </ol>
      <button type="button" data-testid="job-start-go" onClick={onPick} className="mt-3 min-h-[44px] w-full rounded-xl bg-indigo-600 px-4 text-base font-bold text-white hover:bg-indigo-700 sm:w-auto">
        {waiting ? "신청한 직업 보기" : "직업 고르러 가기"}
      </button>
    </div>
  );
}
