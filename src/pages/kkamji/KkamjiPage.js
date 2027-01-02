// ⛏️ 알찬 금융 → 깜지코인(들어가는 길은 여기 하나).
import React, { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardPen } from "lucide-react";
import { PageHeader } from "../../components/PageWrapper";
import { useAuth } from "../../contexts/AuthContext";
import useAppointedJobTitle from "../../hooks/useAppointedJobTitle";
import { toast } from "../../utils/toast";
import useKkamji, { useKkamjiFailed } from "../../hooks/useKkamji";
import { fetchKkamji } from "../../utils/kkamji";
import { KKAMJI_MANAGER_TITLES } from "../../utils/jobPermissions";
import KkamjiMarket from "./KkamjiMarket";

export default function KkamjiPage() {
  const { userDoc } = useAuth();
  const navigate = useNavigate();
  const isManager = useAppointedJobTitle(userDoc, KKAMJI_MANAGER_TITLES);
  const canManage = isManager || userDoc?.isAdmin || userDoc?.isSuperAdmin;
  const classCode = userDoc?.classCode;
  const state = useKkamji(classCode); // 실시간 — 다른 기기에서 등록해도 바로 바뀐다
  const failed = useKkamjiFailed(classCode);
  const load = useCallback(async () => {
    try {
      await fetchKkamji(classCode);
    } catch (e) {
      toast.error(e?.message || "깜지코인을 불러오지 못했어요.");
    }
  }, [classCode]);

  if (!state && failed) return (
    <button type="button" className="m-4 min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700" onClick={load}>다시 불러오기</button>
  );
  if (!state) return <div className="p-4 text-sm text-slate-500">깜지코인을 불러오는 중…</div>;
  return (
    <div className="grid gap-4 p-2">
      {/* 제목 줄(2-2) — 제목·아이콘·색은 옆 메뉴(kkamjiMarket). */}
      <PageHeader
        menuId="kkamjiMarket"
        actions={[canManage && { label: "깜지 등록·관리", icon: ClipboardPen, variant: "primary", onClick: () => navigate("/admin/kkamji"), testId: "kkamji-manage" }]}
      />
      {state.enabled
        ? <KkamjiMarket state={state} reload={load} />
        : <p className="text-sm text-slate-600">선생님이 아직 깜지코인을 켜지 않았어요.</p>}
    </div>
  );
}
