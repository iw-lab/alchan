// src/components/TeacherQuickActions.js
// 🧑‍🏫 선생님 홈 바로가기(2026-12-21) — 선생님이 매일 하는 일을 «오늘의 할일» 맨 위에서 한 번에.
//   예전엔 학생과 같은 메뉴를 내려가 «알찬 관리자»를 펼쳐야 닿았다(2단계).
//   순서 = 실사용(최근 60일: 할일 승인 1,097 · 돈 508 · 쿠폰 45 · 직업 승인 39) + 2026-12-18 요청한 리포트.
//   읽기 0 — 링크만 둔다(건수 배지를 달면 선생님이 홈을 열 때마다 조회가 는다).
import React, { memo } from "react";
import { Link } from "react-router-dom";
import { CheckCircle, Briefcase, Banknote, Target, Users, BarChart3 } from "lucide-react";

export const TEACHER_QUICK_ACTIONS = [
  { to: "/admin/approvals", label: "할일 승인", icon: CheckCircle },
  { to: "/admin/money-transfer", label: "돈 보내기/가져오기", icon: Banknote },
  { to: "/admin/coupon-transfer", label: "쿠폰 보내기/가져오기", icon: Target },
  { to: "/admin/job-approvals", label: "직업 승인", icon: Briefcase },
  { to: "/admin/students", label: "학생 목록", icon: Users },
  { to: "/admin/economy-report", label: "학급 경제 리포트", icon: BarChart3, testId: "dashboard-economy-report" },
];

const TeacherQuickActions = memo(function TeacherQuickActions() {
  return (
    <nav aria-label="선생님 바로가기" data-testid="teacher-quick-actions" className="mb-4 grid grid-cols-3 gap-2 lg:grid-cols-6">
      {TEACHER_QUICK_ACTIONS.map(({ to, label, icon: Icon, testId }) => (
        <Link
          key={to}
          to={to}
          data-testid={testId}
          className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-white px-1 py-2 text-center text-sm font-bold leading-tight text-slate-900 transition-colors hover:border-indigo-300 hover:bg-indigo-50"
        >
          <Icon className="h-6 w-6 shrink-0 text-indigo-600" aria-hidden="true" />
          <span className="break-keep">{label}</span>
        </Link>
      ))}
    </nav>
  );
});

export default TeacherQuickActions;
