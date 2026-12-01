// src/pages/admin/JobApprovalsPage.js
// 직업 승인 — 학생이 신청한 직업을 선생님이 허가/거절하는 화면.
// 2026-12-01 교사가 임명한 대통령도 들어온다(권한 직업까지 · 교사가 스위치로 끄고 켠다 · 실제 권한은 서버 jobApprovalPower.js).
// 전에는 «할일 승인» 안의 탭이었다. 성격이 달라(할일 = 보상 지급, 직업 = 주급이 바뀜)
// 2026-11-14 메뉴를 나눴다. 목록·처리 로직은 JobApplicationsPanel 그대로다.
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import JobApplicationsPanel from "./JobApplicationsPanel";
import { useAuth } from "../../contexts/AuthContext";
import useAppointedJobTitle from "../../hooks/useAppointedJobTitle";
import { subscribePresidentJobScope, setPresidentJobScope } from "../../firebase/db/jobApplications";
import { toast } from "../../utils/toast";

const SCOPE_LABEL = { off: "끔", general: "일반 직업만", all: "권한 직업까지" };

const STEPS = [
  ["1", "학생이 신청", "«오늘의 할일 → 직업 추가/선택»에서 하고 싶은 직업을 고릅니다."],
  ["2", "청문회(교실에서)", "대통령·국무총리·판사 같은 자리는 앞에 나와 포부를 말하고 질문을 받습니다."],
  ["3", "선생님·대통령이 허가", "아래 목록에서 허가하면 그 순간 직업이 붙고 다음 주급부터 반영됩니다."],
];

const JobApprovalsPage = () => {
  const { userDoc } = useAuth();
  const isTeacher = !!(userDoc?.isAdmin || userDoc?.isSuperAdmin);
  const isPresident = useAppointedJobTitle(userDoc, "대통령");
  const classCode = userDoc?.classCode;
  // "off"·"general"·"all" · null=모른다(읽는 중·실패). 교사·대통령만 구독한다.
  const [scope, setScope] = useState(null);
  const [saving, setSaving] = useState(false);
  const canSee = isTeacher || isPresident;
  useEffect(() => {
    if (!canSee || !classCode) return undefined;
    return subscribePresidentJobScope(classCode, setScope);
  }, [canSee, classCode]);
  const choose = async (next) => {
    if (saving || scope === null || next === scope) return;
    setSaving(true);
    try {
      await setPresidentJobScope(classCode, next);
      toast.success(`대통령 직업 승인: ${SCOPE_LABEL[next]}`);
    } catch (e) {
      toast.error(`바꾸지 못했어요: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };
  if (!isTeacher && !isPresident) {
    return (
      <div className="max-w-4xl mx-auto p-4 md:p-6">
        <p className="text-sm text-slate-500" data-testid="job-approvals-denied">
          직업 승인은 선생님과 대통령만 할 수 있어요.
        </p>
      </div>
    );
  }
  return (
  <div className="max-w-4xl mx-auto p-4 md:p-6">
    <h1 className="text-lg font-bold mb-1 px-1 text-slate-800">직업 승인</h1>
    <p className="mb-4 px-1 text-sm text-slate-500">
      대통령부터 아르바이트까지 <b>모든 직업</b>은 학생이 신청하고 선생님이 허가합니다.
      그만두는 것은 학생이 언제든 스스로 할 수 있어요.
    </p>

    <ol className="mb-5 grid gap-2 md:grid-cols-3 list-none p-0">
      {STEPS.map(([n, title, desc]) => (
        <li key={n} className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
              {n}
            </span>
            <b className="text-sm text-slate-800">{title}</b>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{desc}</p>
        </li>
      ))}
    </ol>

    {isTeacher && (
      <div
        className="mb-5 rounded-xl border border-slate-200 bg-white p-3"
        data-testid="president-approval-switch"
      >
        <b className="text-sm text-slate-800">대통령도 직업 승인</b>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
          선생님이 임명한 대통령이 직업 신청을 허가·거절하게 할지 고릅니다. «권한 직업까지»는 국무총리·판사·경찰청장·국세청
          직원처럼 권한이 붙는 자리도 대통령이 줍니다. «대통령» 자리, 대통령 본인의 신청, 다른 대통령의 신청은 언제나 선생님만
          처리해요.
        </p>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="대통령 직업 승인 범위">
          {["off", "general", "all"].map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={scope === k}
              data-scope={k}
              disabled={saving || scope === null}
              onClick={() => choose(k)}
              className="rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-40"
              style={{
                backgroundColor: scope === k ? "rgba(99, 102, 241, 0.15)" : "#f8fafc",
                border: `1px solid ${scope === k ? "rgba(99, 102, 241, 0.45)" : "#e2e8f0"}`,
                color: scope === k ? "#4f46e5" : "#64748b",
                cursor: "pointer",
              }}
            >
              {SCOPE_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
    )}

    {!isTeacher && scope === "off" ? (
      <p
        className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500"
        data-testid="president-approval-off"
      >
        선생님이 대통령 직업 승인을 꺼 두었어요. 지금은 선생님만 허가할 수 있습니다.
      </p>
    ) : (
      <JobApplicationsPanel />
    )}

    {isTeacher && (
    <p className="mt-6 px-1 text-xs text-slate-400">
      직업 목록·할일·설명을 바꾸려면{" "}
      <Link to="/admin/job-settings" className="font-semibold text-indigo-600">
        관리자 설정 → 직업/할일
      </Link>
      , 전체 흐름은{" "}
      <Link to="/admin/guide" className="font-semibold text-indigo-600">
        시작 가이드
      </Link>
      를 보세요.
    </p>
    )}
    {!isTeacher && (
      <p className="mt-6 px-1 text-xs text-slate-400">
        {scope === "all"
          ? "«권한» 표시가 붙은 직업은 허가하는 순간 그 권한이 생겨요 — 청문회를 마친 뒤에 허가하세요. "
          : "«권한» 표시가 붙은 직업은 선생님이 처리합니다. "}
        대통령 자리, 내 신청, 다른 대통령의 신청도 선생님이 처리해요.
      </p>
    )}
  </div>
  );
};

export default JobApprovalsPage;
