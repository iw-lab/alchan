// src/components/TeacherQuickActions.js
// 🧑‍🏫 선생님 홈 바로가기(2026-12-21) — 선생님이 매일 하는 일을 «오늘의 할일» 맨 위에서 한 번에.
//   예전엔 학생과 같은 메뉴를 내려가 «알찬 관리자»를 펼쳐야 닿았다(2단계).
//   순서 = 실사용(최근 60일: 할일 승인 1,097 · 돈 508 · 쿠폰 45 · 직업 승인 39) + 2026-12-18 요청한 리포트.
//   읽기 0 — 링크만 둔다(건수 배지를 달면 선생님이 홈을 열 때마다 조회가 는다).
import React, { memo } from "react";
import { Link } from "react-router-dom";
import { CheckCircle, Briefcase, Banknote, Target, Users, BarChart3 } from "lucide-react";

export const TEACHER_QUICK_ACTIONS = [
  { to: "/admin/approvals", label: "할일 승인", icon: CheckCircle, tone: "indigo" },
  { to: "/admin/money-transfer", label: "돈 보내기/가져오기", icon: Banknote, tone: "green" },
  { to: "/admin/coupon-transfer", label: "쿠폰 보내기/가져오기", icon: Target, tone: "pink" },
  { to: "/admin/job-approvals", label: "직업 승인", icon: Briefcase, tone: "sky" },
  { to: "/admin/students", label: "학생 목록", icon: Users, tone: "amber" },
  { to: "/admin/economy-report", label: "학급 경제 리포트", icon: BarChart3, tone: "violet", testId: "dashboard-economy-report" },
];

const TeacherQuickActions = memo(function TeacherQuickActions() {
  return (
    <nav aria-label="선생님 바로가기" data-testid="teacher-quick-actions" className="mb-4 grid grid-cols-3 gap-2 lg:grid-cols-6">
      {TEACHER_QUICK_ACTIONS.map(({ to, label, icon: Icon, tone, testId }) => (
        <Link
          key={to}
          to={to}
          data-testid={testId}
          className={`tone-tint tone-${tone} flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-2xl px-1 py-2.5 text-center text-sm font-bold leading-tight text-slate-900 transition hover:brightness-95`}
        >
          <span className="tone-chip" aria-hidden="true"><Icon className="h-5 w-5" /></span>
          <span className="break-keep">{label}</span>
        </Link>
      ))}
    </nav>
  );
});

export default TeacherQuickActions;
