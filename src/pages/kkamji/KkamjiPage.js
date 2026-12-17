// ⛏️ 알찬 금융 → 깜지코인(들어가는 길은 여기 하나).
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import useAppointedJobTitle from "../../hooks/useAppointedJobTitle";
import { toast } from "../../utils/toast";
import { fetchKkamji } from "../../utils/kkamji";
import { KKAMJI_MANAGER_TITLES } from "../../utils/jobPermissions";
import KkamjiMarket from "./KkamjiMarket";

export default function KkamjiPage() {
  const { userDoc } = useAuth();
  const isManager = useAppointedJobTitle(userDoc, KKAMJI_MANAGER_TITLES);
  const canManage = isManager || userDoc?.isAdmin || userDoc?.isSuperAdmin;
  const classCode = userDoc?.classCode;
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setState(await fetchKkamji(classCode));
    } catch (e) {
      setFailed(true);
      toast.error(e?.message || "깜지코인을 불러오지 못했어요.");
    }
  }, [classCode]);
  useEffect(() => { load(); }, [load]);

  if (!state && failed) return (
    <button type="button" className="m-4 min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700" onClick={load}>다시 불러오기</button>
  );
  if (!state) return <div className="p-4 text-sm text-slate-500">깜지코인을 불러오는 중…</div>;
  return (
    <div className="grid gap-4 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-extrabold text-slate-900">⛏️ 깜지코인</h1>
        {canManage && <Link to="/admin/kkamji" className="inline-flex min-h-[44px] items-center rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white">깜지 등록·관리</Link>}
      </div>
      {state.enabled
        ? <KkamjiMarket state={state} reload={load} />
        : <p className="text-sm text-slate-600">선생님이 아직 깜지코인을 켜지 않았어요.</p>}
    </div>
  );
}
