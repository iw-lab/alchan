// 📥 깜지벌금 알림 — 낼 깜지가 남은 학생에게 모든 화면 위에 빨갛게(2026-12-18 사용자 «학생에게 깜지벌금으로 눈에 띄게»).
//   다 낼 때까지 닫히지 않는다. 깜지코인 화면에서는 그 화면의 «깜지 제출»칸이 같은 일을 해서 숨긴다.
//   읽기 0 — 헤더가 이미 읽은 장부(useKkamji)를 같이 본다.
import React from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import useKkamji from "../hooks/useKkamji";

export default function KkamjiDueBanner() {
  const { user, userDoc } = useAuth() || {};
  const { pathname } = useLocation();
  const kkamji = useKkamji(userDoc?.classCode);
  const isTeacher = !!(userDoc?.isAdmin || userDoc?.isSuperAdmin);
  const due = (!isTeacher && kkamji?.enabled && kkamji.due?.[user?.uid]) || 0;
  if (due < 1 || pathname === "/kkamji") return null;
  const have = kkamji.wallets?.[user.uid] || 0;
  return (
    <div role="alert" data-testid="kkamji-due-banner" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-2 border-red-300 bg-red-50 px-3 py-2.5 text-red-900">
      <span className="text-2xl leading-none" aria-hidden="true">📥</span>
      <div className="min-w-0 flex-1 break-keep text-sm leading-relaxed" style={{ minWidth: 180 }}>
        <b className="text-base">깜지벌금 {due}장을 내야 해요.</b>{" "}
        {have >= due ? `가진 깜지 ${have}장으로 지금 낼 수 있어요.` : `가진 깜지가 ${have}장이라 ${due - have}장이 모자라요 — 깜지를 써서 등록하거나 장터에서 구해요.`}
      </div>
      <Link to="/kkamji" className="flex min-h-[44px] items-center whitespace-nowrap rounded-lg bg-red-600 px-4 text-sm font-bold text-white">깜지 내러 가기</Link>
    </div>
  );
}
