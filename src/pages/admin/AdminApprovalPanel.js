// src/pages/admin/AdminApprovalPanel.js
// 할일 승인 관리 패널 - 사이버펑크 테마
import { getCurrencyUnit, normalizeCurrencyText } from "../../utils/numberFormatter";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { db, functions } from "../../firebase";
import {
  collection as firestoreCollection,
  query,
  where,
  orderBy,
  onSnapshot,
  limit as firestoreLimit,
  getCountFromServer,
  getDocs,
} from "firebase/firestore";
import {
  taskApproverScope,
  TASK_APPROVER_TITLE,
  toJobIdArray,
} from "../../utils/jobPermissions";
import { httpsCallable } from "firebase/functions";
import { CheckCircle, XCircle, Clock, Filter, CheckSquare, Square } from "lucide-react";
import { logger } from "../../utils/logger";
import { toast } from "../../utils/toast";
import { processApprovals } from "../../utils/bulkTaskApproval";
import { confirmDialog } from "../../utils/confirmDialog";
import { Link } from "react-router-dom";
import ApprovalUndoBar from "./ApprovalUndoBar";
import useApprovalUndo from "../../hooks/useApprovalUndo";

const AdminApprovalPanel = () => {
  const { user, userDoc } = useAuth();
  const classCode = userDoc?.classCode;

  const [rawApprovals, setApprovals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("pending"); // pending, approved, rejected, all
  const [processingId, setProcessingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkProcessing, setBulkProcessing] = useState(false);
  // 직업 신청 승인은 별도 화면(/admin/job-approvals)이다 — 성격이 달라(보상 지급 ↔ 직업 부여)
  // 2026-11-14 탭에서 메뉴로 분리했다. 국무총리(학생)는 이 화면만 본다.
  const isTeacher = !!(userDoc?.isAdmin || userDoc?.isSuperAdmin);

  // 🏛️ 대통령은 **국무총리가 올린 할일만** 승인한다(서버 processTaskApproval 과 같은 규칙).
  //    onlyFromUids: null = 전부 보여 준다(선생님·국무총리·위임 학생), Set = 그 학생들 것만.
  //    ⚠️ 표시용 거르기다. 실제 권한은 서버가 승인 트랜잭션 안에서 다시 판정한다.
  const appointedKey = toJobIdArray(userDoc?.appointedJobIds).join(",");
  const hasDelegation = userDoc?.delegatedPermissions?.taskApproval === true;
  // 임명직 학생은 범위를 확인할 때까지 목록을 비워 둔다(undefined) — 확인 전에 전체를
  // 보여 주면 대통령 화면에 승인 못 할 할일이 잠깐 뜬다(2026-11-14 교차검증).
  const needsScope = !!classCode && !isTeacher && !hasDelegation && !!appointedKey;
  const [onlyFromUids, setOnlyFromUids] = useState(needsScope ? undefined : null);
  useEffect(() => {
    if (!needsScope) {
      setOnlyFromUids(null);
      return undefined;
    }
    setOnlyFromUids(undefined);
    let cancelled = false;
    (async () => {
      try {
        // 캐시(jobs_{classCode})를 쓰지 않는다 — 서버는 승인 때 jobs 를 새로 읽으므로
        // 묵은 캐시로 범위를 정하면 화면과 서버가 어긋난다. 임명직 학생만 타는 길이다.
        const jobsSnap = await getDocs(
          query(firestoreCollection(db, "jobs"), where("classCode", "==", classCode))
        );
        const jobs = jobsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const scope = taskApproverScope({ appointedJobIds: appointedKey.split(",") }, jobs);
        if (scope !== "approverOnly") {
          if (!cancelled) setOnlyFromUids(null);
          return;
        }
        const uids = new Set();
        const pmJobIds = jobs.filter((j) => j?.title === TASK_APPROVER_TITLE).map((j) => j.id);
        for (const jobId of pmJobIds) {
          const snap = await getDocs(
            query(
              firestoreCollection(db, "users"),
              where("classCode", "==", classCode),
              where("appointedJobIds", "array-contains", jobId)
            )
          );
          snap.docs.forEach((d) => uids.add(d.id));
        }
        if (!cancelled) setOnlyFromUids(uids);
      } catch (e) {
        logger.warn("[AdminApprovalPanel] 국무총리 조회 실패:", e?.code);
        // 못 읽으면 아무것도 안 보여 준다 — 승인 못 할 목록을 보여 주는 것보다 낫다.
        if (!cancelled) setOnlyFromUids(new Set());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classCode, needsScope, appointedKey]);
  const presidentView = onlyFromUids instanceof Set;
  const approvals = useMemo(() => {
    if (onlyFromUids === undefined) return [];
    return onlyFromUids
      ? rawApprovals.filter((a) => onlyFromUids.has(a.studentId))
      : rawApprovals;
  }, [rawApprovals, onlyFromUids]);

  const processTaskApproval = useMemo(
    () => httpsCallable(functions, "processTaskApproval"),
    []
  );
  // ↩️ 방금 승인한 것들(10분) — 선생님 첫 화면과 같은 훅
  const { undoGroups, undoBusyId, rememberApproved, handleUndo } = useApprovalUndo(userDoc, user?.uid);

  // 실시간 구독
  useEffect(() => {
    if (!classCode) return;

    const approvalsRef = firestoreCollection(db, "pendingApprovals");
    let q;

    // 🔻 [읽기 절감 2026-07-25] limit이 없어서 '승인됨'/'전체' 필터로 바꾸면
    //    **그 학급의 1년치 승인 이력 전부**를 읽었다(게다가 onSnapshot이라 구독 상태로 유지).
    //    할일 승인은 매일 쌓이는 데이터라 학년이 갈수록 이 화면 한 번 여는 비용이 계속 커진다.
    //    승인 패널은 '처리할 일 목록'이므로 최신 50건이면 충분하다.
    //    (필요한 복합 인덱스 classCode+requestedAt / classCode+status+requestedAt 는 이미 배포돼 있음)
    const APPROVALS_LIMIT = 50;
    if (filter === "all") {
      q = query(
        approvalsRef,
        where("classCode", "==", classCode),
        orderBy("requestedAt", "desc"),
        firestoreLimit(APPROVALS_LIMIT)
      );
    } else {
      q = query(
        approvalsRef,
        where("classCode", "==", classCode),
        where("status", "==", filter),
        orderBy("requestedAt", "desc"),
        firestoreLimit(APPROVALS_LIMIT)
      );
    }

    setLoading(true);
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        setApprovals(items);
        setLoading(false);
      },
      (error) => {
        logger.error("[AdminApprovalPanel] 구독 오류:", error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [classCode, filter]);

  const handleAction = useCallback(
    async (approvalId, action) => {
      if (processingId) return;
      setProcessingId(approvalId);

      try {
        const result = await processTaskApproval({ approvalId, action });
        if (result.data.success) {
          toast.success(normalizeCurrencyText(result.data.message));
          if (action === "approve") {
            const approved = rawApprovals.find((a) => a.id === approvalId);
            if (approved) rememberApproved([approved]);
          }
        }
      } catch (error) {
        logger.error("[AdminApprovalPanel] 처리 실패:", error);
        toast.error(`처리 실패: ${error.message}`);
      } finally {
        setProcessingId(null);
      }
    },
    [processingId, processTaskApproval, rawApprovals, rememberApproved]
  );

  // 선택 관련
  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === "pending"),
    [approvals]
  );
  // 화면에 로드된 목록 기준 — 일괄 선택/승인 대상 계산에 쓴다.
  const pendingCount = pendingApprovals.length;
  const allPendingSelected =
    pendingCount > 0 && pendingApprovals.every((a) => selectedIds.has(a.id));

  // 🔧 탭 배지는 **현재 필터와 무관하게** 정확해야 한다.
  //    기존엔 로드된 목록에서 셌기 때문에 '승인됨' 탭에선 배지가 아예 사라졌고,
  //    limit(50)을 넣은 뒤로는 '전체' 탭에서 오래된 대기 건이 잘려 과소 표시됐다(실측 2건→1건).
  //    서버 집계 1회(=1읽기)로 분리해 목록을 다 읽지 않고도 항상 정확한 숫자를 보여준다.
  const [pendingTotal, setPendingTotal] = useState(0);
  useEffect(() => {
    if (!classCode) {
      setPendingTotal(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const snap = await getCountFromServer(
          query(
            firestoreCollection(db, "pendingApprovals"),
            where("classCode", "==", classCode),
            where("status", "==", "pending")
          )
        );
        if (!cancelled) setPendingTotal(snap.data().count || 0);
      } catch (e) {
        // 집계 실패는 배지에만 영향 — 로드된 목록 기준으로 대체
        logger.warn("[AdminApprovalPanel] 대기 건수 집계 실패(무시):", e?.code);
        if (!cancelled) setPendingTotal(-1);
      }
    })();
    return () => {
      cancelled = true;
    };
    // approvals가 바뀌면(승인/거절 반영) 배지도 다시 집계한다
  }, [classCode, approvals]);

  // 대통령 화면은 학급 전체 집계가 아니라 «내가 승인할 수 있는 것»만 센다.
  const pendingBadgeCount =
    onlyFromUids === null && pendingTotal >= 0 ? pendingTotal : pendingCount;

  const toggleSelect = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (allPendingSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pendingApprovals.map((a) => a.id)));
    }
  }, [allPendingSelected, pendingApprovals]);

  // 필터 변경 시 선택 초기화
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter]);

  const handleBulkAction = useCallback(
    async (action) => {
      if (bulkProcessing || selectedIds.size === 0) return;
      const label = action === "approve" ? "승인" : "거절";
      if (!(await confirmDialog(`선택한 ${selectedIds.size}건을 일괄 ${label}하시겠습니까?`, { confirmText: `${label}하기` }))) return;

      setBulkProcessing(true);
      const { doneIds, failed: fail } = await processApprovals(selectedIds, action, processTaskApproval);
      const success = doneIds.length;
      const done = new Set(doneIds);
      const approvedDocs = action === "approve" ? rawApprovals.filter((a) => done.has(a.id)) : [];

      setSelectedIds(new Set());
      setBulkProcessing(false);
      rememberApproved(approvedDocs);
      toast.success(`일괄 ${label} 완료: 성공 ${success}건${fail > 0 ? `, 실패 ${fail}건` : ""}`);
    },
    [bulkProcessing, selectedIds, processTaskApproval, rawApprovals, rememberApproved]
  );

  const formatDate = (timestamp) => {
    if (!timestamp) return "-";
    const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return date.toLocaleString("ko-KR", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const filterButtons = [
    { key: "pending", label: "대기중", icon: Clock },
    { key: "approved", label: "승인됨", icon: CheckCircle },
    { key: "rejected", label: "거절됨", icon: XCircle },
    { key: "all", label: "전체", icon: Filter },
  ];

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-6">
      {/* 헤더 — 이 화면이 무엇을 하는 곳인지 한 줄로 */}
      <h1 className="text-lg font-bold mb-1 px-1 text-slate-800">할일 승인</h1>
      <p className="mb-4 px-1 text-sm text-slate-500">
        학생이 «할일 완료»를 누르면 여기 쌓입니다. 실제로 했는지 확인하고 승인하면 보상이 지급됩니다.
        {isTeacher
          ? " 국무총리를 맡은 학생도 이 화면에서 대신 승인할 수 있어요. 국무총리가 올린 할일은 대통령이 승인합니다."
          : presidentView
            ? " 대통령은 국무총리가 올린 할일만 승인합니다. 나머지는 국무총리와 선생님이 승인해요."
            : " 내가 올린 할일은 내가 승인할 수 없어요 — 다른 승인자나 선생님이 승인합니다."}
      </p>
      {isTeacher && (
        <Link
          to="/admin/job-approvals"
          className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800 no-underline hover:bg-indigo-100"
        >
          <span>
            <b>직업 신청</b>은 «직업 승인» 메뉴로 옮겼어요.
          </span>
          <span className="shrink-0 font-bold">직업 승인으로 →</span>
        </Link>
      )}

      <>
      {/* 필터 버튼 */}
      <div className="grid grid-cols-4 gap-1.5 mb-5 sm:flex sm:gap-2">
        {filterButtons.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className="flex min-h-[40px] items-center justify-center gap-1.5 px-1 sm:px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap"
            style={{
              backgroundColor:
                filter === key
                  ? "rgba(99, 102, 241, 0.15)"
                  : "#ffffff",
              border: `1px solid ${filter === key ? "rgba(99, 102, 241, 0.4)" : "#e2e8f0"}`,
              color: filter === key ? "#4f46e5" : "#64748b",
              boxShadow: filter === key ? "none" : "0 1px 2px rgba(15, 23, 42, 0.04)",
              cursor: "pointer",
            }}
          >
            <Icon size={14} className="hidden shrink-0 sm:block" />
            {label}
            {key === "pending" && pendingBadgeCount > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-full text-xs font-bold sm:ml-1"
                style={{
                  backgroundColor: "rgba(245, 158, 11, 0.18)",
                  color: "#b45309",
                }}
              >
                {pendingBadgeCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 일괄 액션 바 */}
      {filter === "pending" && pendingCount > 0 && (
        <div
          className="flex items-center gap-3 mb-4 p-3 rounded-xl flex-wrap"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
          }}
        >
          <button
            onClick={toggleSelectAll}
            className="flex items-center gap-1.5 text-sm font-medium cursor-pointer"
            style={{ color: allPendingSelected ? "#4f46e5" : "#64748b" }}
          >
            {allPendingSelected ? <CheckSquare size={18} /> : <Square size={18} />}
            전체 선택 ({selectedIds.size}/{pendingCount})
          </button>
          <div className="flex-1" />
          <button
            onClick={() => handleBulkAction("approve")}
            disabled={bulkProcessing || selectedIds.size === 0}
            className="flex min-h-[40px] items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer"
            style={{
              backgroundColor:
                selectedIds.size > 0
                  ? "rgba(34, 197, 94, 0.12)"
                  : "rgba(34, 197, 94, 0.04)",
              border: `1px solid ${selectedIds.size > 0 ? "rgba(34, 197, 94, 0.45)" : "rgba(34, 197, 94, 0.15)"}`,
              color: selectedIds.size > 0 ? "#15803d" : "#64748b",
              opacity: bulkProcessing ? 0.5 : 1,
            }}
          >
            <CheckCircle size={16} />
            일괄 승인{selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
          </button>
          <button
            onClick={() => handleBulkAction("reject")}
            disabled={bulkProcessing || selectedIds.size === 0}
            className="flex min-h-[40px] items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer"
            style={{
              backgroundColor:
                selectedIds.size > 0
                  ? "rgba(239, 68, 68, 0.12)"
                  : "rgba(239, 68, 68, 0.04)",
              border: `1px solid ${selectedIds.size > 0 ? "rgba(239, 68, 68, 0.45)" : "rgba(239, 68, 68, 0.15)"}`,
              color: selectedIds.size > 0 ? "#b91c1c" : "#64748b",
              opacity: bulkProcessing ? 0.5 : 1,
            }}
          >
            <XCircle size={16} />
            일괄 거절{selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
          </button>
        </div>
      )}

      {/* 일괄 처리 진행 표시 */}
      {bulkProcessing && (
        <div
          className="mb-4 p-3 rounded-xl text-center text-sm"
          style={{
            backgroundColor: "rgba(99, 102, 241, 0.08)",
            border: "1px solid rgba(99, 102, 241, 0.25)",
            color: "#4f46e5",
          }}
        >
          일괄 처리 중... 잠시만 기다려주세요.
        </div>
      )}

      {/* 카드 리스트 */}
      {loading ? (
        <div className="text-center py-12 text-slate-500">
          로딩 중...
        </div>
      ) : approvals.length === 0 ? (
        <div
          className="text-center py-12 rounded-xl text-slate-500"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
          }}
        >
          {filter === "pending"
            ? "대기 중인 승인 요청이 없습니다."
            : "해당하는 요청이 없습니다."}
        </div>
      ) : (
        <div className="space-y-3">
          {approvals.map((approval) => (
            <div
              key={approval.id}
              className="rounded-xl overflow-hidden"
              style={{
                backgroundColor: "#ffffff",
                border: `1px solid ${
                  approval.status === "pending"
                    ? "rgba(245, 158, 11, 0.35)"
                    : approval.status === "approved"
                      ? "rgba(34, 197, 94, 0.25)"
                      : approval.status === "undone"
                        ? "rgba(100, 116, 139, 0.3)"
                        : "rgba(239, 68, 68, 0.25)"
                }`,
                boxShadow: "0 1px 3px rgba(15, 23, 42, 0.05)",
              }}
            >
              <div className="p-3 sm:p-4 flex flex-wrap items-center gap-3 sm:flex-nowrap">
                {/* 체크박스 (대기중만) */}
                {approval.status === "pending" && (
                  <button
                    onClick={() => toggleSelect(approval.id)}
                    className="flex-shrink-0 cursor-pointer p-2 -m-2"
                    aria-label={`${approval.studentName} 선택`}
                    aria-pressed={selectedIds.has(approval.id)}
                    style={{
                      color: selectedIds.has(approval.id)
                        ? "#4f46e5"
                        : "#94a3b8",
                    }}
                  >
                    {selectedIds.has(approval.id) ? (
                      <CheckSquare size={20} />
                    ) : (
                      <Square size={20} />
                    )}
                  </button>
                )}
                {/* 정보 영역 */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="font-bold text-sm text-slate-800">
                      {approval.studentName}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded text-xs font-medium"
                      style={{
                        backgroundColor:
                          approval.status === "pending"
                            ? "rgba(245, 158, 11, 0.15)"
                            : approval.status === "approved"
                              ? "rgba(34, 197, 94, 0.15)"
                              : approval.status === "undone"
                                ? "rgba(100, 116, 139, 0.15)"
                                : "rgba(239, 68, 68, 0.15)",
                        color:
                          approval.status === "pending"
                            ? "#b45309"
                            : approval.status === "approved"
                              ? "#15803d"
                              : approval.status === "undone"
                                ? "#475569"
                                : "#b91c1c",
                      }}
                    >
                      {approval.status === "pending"
                        ? "대기중"
                        : approval.status === "approved"
                          ? "승인됨"
                          : approval.status === "undone"
                            ? "되돌림"
                            : "거절됨"}
                    </span>
                  </div>
                  <p className="text-sm mb-1 break-keep text-slate-600">
                    {approval.isJobTask && approval.jobTitle
                      ? `[${approval.jobTitle}] `
                      : ""}
                    {approval.taskName}
                  </p>
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span>
                      {approval.cardType === "cash"
                        ? `💰 ${(approval.rewardAmount || 0).toLocaleString()}${getCurrencyUnit()}`
                        : `🎫 쿠폰 ${approval.rewardAmount || 0}개`}
                    </span>
                    <span>{formatDate(approval.requestedAt)}</span>
                  </div>
                </div>

                {/* 액션 버튼 */}
                {approval.status === "pending" && (
                  <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-shrink-0">
                    <button
                      onClick={() => handleAction(approval.id, "approve")}
                      disabled={processingId === approval.id}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer"
                      style={{
                        backgroundColor: "rgba(34, 197, 94, 0.12)",
                        border: "1px solid rgba(34, 197, 94, 0.45)",
                        color: "#15803d",
                        opacity: processingId === approval.id ? 0.5 : 1,
                      }}
                    >
                      <CheckCircle size={16} />
                      승인
                    </button>
                    <button
                      onClick={() => handleAction(approval.id, "reject")}
                      disabled={processingId === approval.id}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer"
                      style={{
                        backgroundColor: "rgba(239, 68, 68, 0.12)",
                        border: "1px solid rgba(239, 68, 68, 0.45)",
                        color: "#b91c1c",
                        opacity: processingId === approval.id ? 0.5 : 1,
                      }}
                    >
                      <XCircle size={16} />
                      거절
                    </button>
                  </div>
                )}

                {/* 처리 완료 정보 */}
                {approval.status !== "pending" && approval.processedAt && (
                  <div className="text-xs flex-shrink-0 text-slate-500">
                    처리: {formatDate(approval.processedAt)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ApprovalUndoBar groups={undoGroups} busyId={undoBusyId} onUndo={handleUndo} />
      </>
    </div>
  );
};

export default AdminApprovalPanel;
