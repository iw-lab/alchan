// 학생 번호를 크게, 잘 보이는 색 동그라미로 + 이름(2026-12-18 사용자 «모든 탭 번호 크게 잘 보이는 색깔로»).
import React from "react";
import RealName from "./ui/RealName";
import { studentNumberOf, plainStudentName } from "../utils/studentOrder";

export default function PupilTag({ member, gov = false }) {
  if (gov) return <b className="min-w-0 truncate text-base text-slate-900">🏛️ 정부</b>;
  const n = studentNumberOf(member);
  return (
    <span className="flex min-w-0 items-center gap-2">
      {n !== null && (
        <span className="inline-flex h-8 min-w-[2rem] shrink-0 items-center justify-center rounded-full bg-indigo-700 px-1.5 text-lg font-extrabold tabular-nums leading-none text-white" data-testid="pupil-number" aria-label={`${n}번`}>{n}</span>
      )}
      <b className="min-w-0 truncate text-base text-slate-900"><RealName member={member} className="mr-1" />{plainStudentName(member)}</b>
    </span>
  );
}
