// ✅ 선생님 첫 화면 맨 위 — 승인 기다리는 할일(2027-01). 처음엔 건수만 센다(읽기 1건).
//   «여기서 보기»를 누르면 그때 목록을 읽어(최대 50건) 오래 기다린 것부터 다섯 건을 보여 준다. 나머지는 «자세히».
//   «모두 승인»은 승인 화면의 일괄 승인과 같은 길(utils/bulkTaskApproval)이다. 새 승인 길을 만들지 않는다.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { CheckCircle, Clock } from "lucide-react";
import { functions } from "../firebase";
import { countPendingTaskApprovals, fetchPendingTaskApprovals, PENDING_FETCH_LIMIT } from "../firebase/db/taskApprovals";
import { processApprovals, waitedText } from "../utils/bulkTaskApproval";
import { formatKoreanCurrency } from "../utils/numberFormatter";
import { confirmDialog } from "../utils/confirmDialog";
import { toast } from "../utils/toast";
import { logger } from "../utils/logger";
import { useAuth } from "../contexts/AuthContext";
import useApprovalUndo from "../hooks/useApprovalUndo";
import ApprovalUndoBar from "../pages/admin/ApprovalUndoBar";

const FIRST = 5;
// 첫 화면을 오갈 때마다 다시 읽지 않게 1분은 방금 읽은 것을 쓴다(학급별).
const KEEP_MS = 60 * 1000;
const kept = new Map();

// 되돌리기 줄은 목록이 비어 «기다리는 할일이 없어요»로 바뀐 뒤에도 남아야 해서 바깥에서 붙인다.
export default function TeacherApprovals(props) {
  const { user, userDoc } = useAuth();
  const { undoGroups, undoBusyId, rememberApproved, handleUndo } = useApprovalUndo(userDoc, user?.uid);
  return (
    <>
      <PendingList {...props} onApproved={rememberApproved} />
      <ApprovalUndoBar groups={undoGroups} busyId={undoBusyId} onUndo={handleUndo} />
    </>
  );
}

function PendingList({ classCode, refreshKey = 0, onApproved }) {
  const [count, setCount] = useState(null); // null = 아직 모름
  const [rows, setRows] = useState(null); // null = 목록을 아직 안 읽음(건수만 안다)
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(null); // 승인 중인 id 또는 "all"
  const processTaskApproval = useMemo(() => httpsCallable(functions, "processTaskApproval"), []);

  useEffect(() => {
    if (!classCode) return undefined;
    const hit = kept.get(classCode);
    if (hit && hit.key === refreshKey && Date.now() - hit.at < KEEP_MS) { setCount(hit.count); setRows(null); return undefined; }
    let alive = true;
    countPendingTaskApprovals(classCode)
      .then((n) => { kept.set(classCode, { at: Date.now(), key: refreshKey, count: n }); if (alive) { setCount(n); setRows(null); setFailed(false); } })
      .catch((e) => { logger.warn("[선생님 첫 화면] 승인 대기를 못 읽음:", e?.code || e?.message); if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [classCode, refreshKey]);

  const openList = async () => {
    if (opening) return;
    setOpening(true);
    try {
      const list = await fetchPendingTaskApprovals(classCode);
      setRows(list);
      if (list.length < PENDING_FETCH_LIMIT) setCount(list.length);
    } catch (e) {
      logger.warn("[선생님 첫 화면] 승인 대기 목록을 못 읽음:", e?.code || e?.message);
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };

  const approve = useCallback(async (targets, mark) => {
    setBusy(mark);
    const { doneIds, failed: bad } = await processApprovals(targets.map((r) => r.id), "approve", processTaskApproval);
    kept.delete(classCode);
    const done = new Set(doneIds);
    onApproved(targets.filter((r) => done.has(r.id)));
    setRows((prev) => (prev || []).filter((r) => !done.has(r.id)));
    setCount((n) => Math.max(0, (n || 0) - doneIds.length));
    setBusy(null);
    if (bad > 0) toast.error(`${doneIds.length}건을 승인했고, ${bad}건은 하지 못했어요. «자세히»에서 확인해 주세요.`);
    else toast.success(`${doneIds.length}건을 승인했어요.`);
  }, [classCode, processTaskApproval, onApproved]);

  const approveAll = async () => {
    if (busy) return;
    if (!(await confirmDialog(`기다리는 할일 ${rows.length}건을 모두 승인할까요?`, { confirmText: "모두 승인" }))) return;
    approve(rows, "all");
  };

  if (failed) {
    return (
      <p role="status" data-testid="teacher-approvals" className="tone-tint tone-amber m-0 mb-4 rounded-2xl px-4 py-3 text-sm text-slate-800">
        승인 기다리는 할일을 불러오지 못했어요. <Link to="/admin/approvals" className="font-bold text-indigo-700 underline">할일 승인에서 보기</Link>
      </p>
    );
  }
  if (count === null) {
    return <p role="status" data-testid="teacher-approvals" className="tone-tint tone-indigo m-0 mb-4 rounded-2xl px-4 py-3 text-sm text-slate-700">승인 기다리는 할일을 보고 있어요…</p>;
  }
  if (count === 0) {
    return (
      <p data-testid="teacher-approvals" className="tone-tint tone-green m-0 mb-4 flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-slate-800">
        <CheckCircle size={18} aria-hidden="true" className="text-emerald-700" />기다리는 할일이 없어요
      </p>
    );
  }
  const listed = !!rows && rows.length > 0;
  return (
    <section data-testid="teacher-approvals" aria-label="승인 기다리는 할일" className="tone-tint tone-indigo mb-4 rounded-2xl p-3 sm:p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="tone-chip" aria-hidden="true"><CheckCircle className="h-5 w-5" /></span>
        <h3 className="m-0 min-w-0 break-keep text-base font-bold text-slate-900">승인 기다리는 할일 {count}건</h3>
        {listed && <span className="flex items-center gap-1 text-sm text-slate-700"><Clock size={14} aria-hidden="true" />가장 오래 {waitedText(rows[0].requestedAt)}</span>}
        <div className="ml-auto flex gap-2">
          {!listed && (
            <button type="button" onClick={openList} disabled={opening} data-testid="approvals-open" className="min-h-[44px] whitespace-nowrap rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-60">{opening ? "불러오는 중…" : "여기서 보기"}</button>
          )}
          {listed && <button type="button" onClick={approveAll} disabled={!!busy} data-testid="approve-all" className="min-h-[44px] whitespace-nowrap rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-60">{busy === "all" ? "승인하는 중…" : "모두 승인"}</button>}
          <Link to="/admin/approvals" className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-xl border border-indigo-300 bg-white px-4 text-sm font-bold text-indigo-800">자세히</Link>
        </div>
      </div>
      {listed && <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0">
        {rows.slice(0, FIRST).map((r) => (
          <li key={r.id} data-testid="approval-line" className="flex min-w-0 items-center gap-3 rounded-xl bg-white px-3 py-1.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-slate-900" title={r.taskName}>{r.taskName}</span>
              <span className="block truncate text-sm text-slate-700">{r.studentName || "친구"} · {r.cardType === "coupon" ? `쿠폰 ${r.rewardAmount}장` : formatKoreanCurrency(r.rewardAmount)} · {waitedText(r.requestedAt)}</span>
            </span>
            <button type="button" onClick={() => !busy && approve([r], r.id)} disabled={!!busy} aria-label={`${r.taskName} 승인`} className="min-h-[44px] shrink-0 rounded-xl border border-indigo-300 bg-indigo-50 px-4 text-sm font-bold text-indigo-800 disabled:opacity-60">{busy === r.id ? "…" : "승인"}</button>
          </li>
        ))}
      </ul>}
    </section>
  );
}
