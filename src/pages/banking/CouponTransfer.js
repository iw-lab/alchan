// 쿠폰 보내기/가져오기 — 교사·위임 학생·임명된 대통령 모두 서버(adminCouponAction) 한 길로 처리한다(권한·0개 바닥·멱등·기록).

import React, { useState, useEffect, useMemo, useRef } from "react";
import { functions, httpsCallable } from "../../firebase";
import { useAuth } from "../../contexts/AuthContext";
import pageCss from "./CouponTransfer.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import { logger } from '../../utils/logger';
import { sortByStudentNumber, plainStudentName } from '../../utils/studentOrder';
import { takeSignature } from '../../utils/takeSignature';
import { toAmount, loadTransferDefault, saveTransferDefault } from '../../utils/transferDefaults';
import { toast } from '../../utils/toast';
import SendGrid from '../../components/SendGrid';
import useAppointedJobTitle from '../../hooks/useAppointedJobTitle';

function CouponTransfer() {
  usePageCss(pageCss);
  // AuthContext에서 필요한 모든 데이터를 가져옵니다.
  const {
    userDoc,
    allClassMembers, // 전체 학급 구성원
    loading: authLoading,
    setAllClassMembers,
  } = useAuth();

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busyIds, setBusyIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const inFlightRef = useRef(new Set()); // 학생별 잠금 — 두 번 눌러도 한 번, 다른 학생 버튼은 안 씹힘

  // 대량 작업 관련 상태 변수
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [couponAmount, setCouponAmount] = useState(""); // 기본 개수 — 고치면 이 기기에 남는다(transferDefaults)
  const [own, setOwn] = useState({}); // 그 학생에게만 다르게 보낼 값(비면 기본 개수)
  const [done, setDone] = useState({}); // 칸마다 «✓ 보냈어요»
  const [amountType, setAmountType] = useState("fixed");
  const [action, setAction] = useState("send");
  const [takeAction, setTakeAction] = useState("delete");
  const [selectAll, setSelectAll] = useState(false);
  
  const isAdmin = !!(userDoc?.isAdmin || userDoc?.isSuperAdmin);
  // 위임받은 학생 또는 교사가 임명한 대통령(2026-11-17) — 서버 transferPower.js 가 다시 판정한다
  const isAppointedPresident = useAppointedJobTitle(userDoc, "대통령");
  const isDelegated = !isAdmin && (userDoc?.delegatedPermissions?.couponTransfer === true || isAppointedPresident);
  const idemKeysRef = useRef(new Map()); // 요청 내용마다 요청 번호 — 실패 뒤 같은 요청을 다시 눌러도 이미 된 학생은 한 번만. 다 되면 지운다
  const classAdmin = isDelegated
    ? allClassMembers?.find(m => m.isAdmin || m.isSuperAdmin)
    : null;
  const adminName = isDelegated ? classAdmin?.name : userDoc?.name;

  // 학번 순(utils/studentOrder)
  const users = useMemo(() => sortByStudentNumber(allClassMembers || []), [allClassMembers]);

  // 정해 둔 기본 개수 불러오기(처음엔 1개) — 개수와 퍼센트는 따로 기억한다
  const myUid = userDoc?.uid || userDoc?.id;
  useEffect(() => {
    setCouponAmount(loadTransferDefault(`coupon_${amountType}`, myUid, amountType === "fixed" ? "1" : ""));
    setOwn({});
  }, [amountType, myUid]);
  const isValidValue = (n) => n >= 1 && n <= (amountType === "percentage" ? 100 : 1000000);
  const changeDefault = (value) => {
    setCouponAmount(value);
    if (isValidValue(toAmount(value))) saveTransferDefault(`coupon_${amountType}`, myUid, value);
  };
  // 칸에 적은 값이 있으면 그것만 본다 — 잘못 적은 값을 기본 개수로 바꿔 보내지 않는다
  const valueOf = (id) => toAmount(!selectedUsers.includes(id) && own[id] ? own[id] : couponAmount);
  useEffect(() => { setDone({}); }, [action]);

  // --- 대량 작업 관련 함수들 ---
  const handleUserSelection = (userId) => {
    setSelectedUsers((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  };

  const handleSelectAll = () => {
    setSelectAll(!selectAll);
    if (!selectAll) {
      setSelectedUsers(users.map((user) => user.id));
    } else {
      setSelectedUsers([]);
    }
  };

  const calculateAmount = (userCoupons, inputValue) => {
    if (amountType === "percentage") {
      return Math.floor((userCoupons * Number(inputValue)) / 100);
    }
    return Number(inputValue);
  };

  const getPreviewAmounts = () => {
    if (!toAmount(couponAmount) || selectedUsers.length === 0) return {};
    const preview = {};
    selectedUsers.forEach((userId) => {
      const user = users.find((u) => u.id === userId);
      if (user) {
        const calculatedAmount = calculateAmount(
          Number(user.coupons || 0),
          couponAmount
        );
        preview[userId] = calculatedAmount;
      }
    });
    return preview;
  };

  const handleBulkSubmit = (e) => {
    e.preventDefault();
    if (!selectedUsers.length || !isValidValue(toAmount(couponAmount))) {
      setError("학생을 고르고 기본 개수(퍼센트는 1~100)를 정해 주세요.");
      return;
    }
    runTransfer(selectedUsers, toAmount(couponAmount), null);
  };

  // single = 칸의 버튼으로 바로 보낼 때 그 학생, 여러 명이면 null
  // 잠금은 확인창보다 먼저 — 빠르게 두 번 눌러 확인창이 두 개 떠 두 번 처리되지 않게. 취소·실패해도 반드시 푼다.
  const runTransfer = async (targetIds, value, single) => {
    if (targetIds.some((id) => inFlightRef.current.has(id))) {
      if (!single) toast.error("아직 처리 중인 학생이 있어요. 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    targetIds.forEach((id) => inFlightRef.current.add(id));
    setBusyIds(new Set(inFlightRef.current));
    if (!single) setBulkBusy(true);
    try {
      await processTransfer(targetIds, value, single);
    } finally {
      targetIds.forEach((id) => inFlightRef.current.delete(id));
      setBusyIds(new Set(inFlightRef.current));
      if (!single) setBulkBusy(false);
    }
  };

  const processTransfer = async (targetIds, value, single) => {
    if (single) setDone((v) => ({ ...v, [single.id]: "" }));
    setMessage("");
    setError("");
    const takeMode = action === "take" ? (takeAction === "transfer" ? "toMe" : "remove") : undefined;
    const sig = [takeSignature(action, amountType, value, targetIds), takeMode].join("|"); // 입력이 바뀌면 새 요청 번호(8way codex·gemini)
    if (!idemKeysRef.current.has(sig)) idemKeysRef.current.set(sig, crypto.randomUUID());
    try {
      const r = await httpsCallable(functions, "adminCouponAction")({
        targetUserIds: [...targetIds].sort(), action, takeMode, amountType, amount: value, idempotencyKey: idemKeysRef.current.get(sig),
      });
      const d = r.data || {};
      const failed = d.failures?.length || 0;
      setAllClassMembers((prev) => prev.map((u) => { const hit = (d.updatedUsers || []).find((x) => x.id === u.id); return hit ? { ...u, coupons: hit.newCoupons } : u; }));
      const extra = [d.alreadyCount ? `이미 처리됨 ${d.alreadyCount}명` : "", d.noBalanceCount ? `쿠폰이 없어 건너뜀 ${d.noBalanceCount}명` : "", d.clampedCount ? `가진 만큼만 ${d.clampedCount}명` : "", failed ? `실패 ${failed}명(${d.failures.map((f) => f.reason).filter((v, i, a) => a.indexOf(v) === i).join(", ")})` : ""].filter(Boolean).join(" · ");
      if (!failed || !single) idemKeysRef.current.delete(sig); // 답을 받은 요청은 끝. 답이 없으면(catch) 남겨 다시 눌러도 두 번 안 간다
      if (single) {
        if (failed) { toast.error(`${plainStudentName(single)} — 처리하지 못했어요: ${d.failures[0].reason}`); return; }
        setOwn((v) => ({ ...v, [single.id]: "" }));
        const verb = action === "send" ? "보냈어요" : takeMode === "toMe" ? "가져왔어요" : "없앴어요";
        setDone((v) => ({ ...v, [single.id]: d.count ? `✓ ${(d.totalProcessed || 0).toLocaleString()}개 ${verb}` : d.alreadyCount ? "이미 처리된 요청이에요" : "쿠폰이 없어 건너뛰었어요" }));
        return;
      }
      // 실패한 학생만 골라 둔다 — 다시 누르면 그 학생들만 가고, 이미 받은 학생은 또 받지 않는다
      const failedIds = (d.failures || []).map((f) => f.id);
      setSelectedUsers((prev) => prev.filter((id) => !targetIds.includes(id) || failedIds.includes(id)));
      setSelectAll(false);
      if (!d.count && !d.alreadyCount && failed) { setError(`쿠폰을 처리하지 못했어요 — ${extra}`); setTimeout(() => setError(""), 6000); return; }
      setMessage(`${d.count || 0}명 쿠폰 처리 완료 (총 ${(d.totalProcessed || 0).toLocaleString()}개)${extra ? ` — ${extra}` : ""}`);
      setTimeout(() => setMessage(""), 5000);
    } catch (err) {
      logger.error("쿠폰 처리 중 오류:", err);
      if (single) { toast.error(`${plainStudentName(single)} — 처리하지 못했어요: ${err.message} (다시 눌러도 두 번 처리되지 않아요)`); return; }
      setError(`오류 발생: ${err.message} — 고른 학생 그대로 다시 누르면 두 번 처리되지 않아요.`);
      setTimeout(() => setError(""), 5000);
    }
  };

  // 관리자 또는 위임된 학생이 아닌 경우 접근 제한
  const hasDelegatedCouponPermission = userDoc?.delegatedPermissions?.couponTransfer === true || isAppointedPresident;
  if (!isAdmin && !hasDelegatedCouponPermission) {
    return (
      <div className="coupon-transfer-container">
        <div className="alert alert-error">
          권한이 없습니다. 관리자, 위임받은 학생, 임명된 대통령만 사용할 수 있습니다.
        </div>
      </div>
    );
  }

  if (authLoading && users.length === 0) {
    return (
      <div className="coupon-transfer-container">
        <div className="loading">데이터를 불러오는 중입니다...</div>
      </div>
    );
  }
  
  const previewAmounts = getPreviewAmounts();
  
  return (
    <div className="coupon-transfer-container">
      <div className="header">
        <h3>쿠폰 대량 관리</h3>
        <div className="admin-info">
          <span className="admin-label">{isDelegated ? `${userDoc?.name} (위임: ${adminName})` : (userDoc?.name || "사용자")}</span>
        </div>
      </div>
      
      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      <form onSubmit={handleBulkSubmit} className="transfer-form">
        <div className="action-selector">
          <button 
            type="button" 
            className={`action-btn ${action === "send" ? "active send" : ""}`} 
            onClick={() => setAction("send")}
          >
            📤 보내기
          </button>
          <button 
            type="button" 
            className={`action-btn ${action === "take" ? "active take" : ""}`} 
            onClick={() => setAction("take")}
          >
            📥 가져오기
          </button>
        </div>
        
        {action === 'take' && (
          <div className="amount-type-selector" style={{ margin: "10px 0" }}>
            <label className={`type-option ${takeAction === 'delete' ? 'active' : ''}`}>
              <input 
                type="radio" 
                value="delete" 
                checked={takeAction === 'delete'} 
                onChange={(e) => setTakeAction(e.target.value)} 
              /> 
              삭제하기
            </label>
            <label className={`type-option ${takeAction === 'transfer' ? 'active' : ''}`}>
              <input 
                type="radio" 
                value="transfer" 
                checked={takeAction === 'transfer'} 
                onChange={(e) => setTakeAction(e.target.value)} 
              /> 
              {isDelegated ? `국고(${adminName || "선생님"})로 가져오기` : "나에게 가져오기"}
            </label>
          </div>
        )}
        
        <div className="amount-section">
          <strong style={{ display: "block", marginBottom: "8px", fontSize: "14px", color: "#1e293b" }}>기본 {amountType === "fixed" ? "개수" : "퍼센트"} <small style={{ fontWeight: 500, color: "#64748b" }}>— 정해 두면 다음에도 그대로예요</small></strong>
          <div className="amount-type-selector">
            <label className={`type-option ${amountType === 'fixed' ? 'active' : ''}`}>
              <input 
                type="radio" 
                value="fixed" 
                checked={amountType === 'fixed'} 
                onChange={(e) => setAmountType(e.target.value)} 
              /> 
              고정 개수
            </label>
            <label className={`type-option ${amountType === 'percentage' ? 'active' : ''}`}>
              <input 
                type="radio" 
                value="percentage" 
                checked={amountType === 'percentage'} 
                onChange={(e) => setAmountType(e.target.value)} 
              /> 
              퍼센트 (%)
            </label>
          </div>
          <div className="amount-input-group">
            <input type="number" min="1" max={amountType === "percentage" ? "100" : undefined} className="amount-input"
              aria-label="기본 개수" placeholder={amountType === "fixed" ? "기본 개수" : "기본 퍼센트"}
              value={couponAmount} onChange={(e) => changeDefault(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
            <span className="amount-unit">{amountType === 'fixed' ? '개' : '%'}</span>
          </div>
        </div>
        
        <div className="send-section">
          <div className="section-header" style={{ flexWrap: "wrap", gap: "8px" }}>
            <p style={{ margin: 0, fontSize: "14px", color: "#475569", wordBreak: "keep-all" }}>
              학생 칸의 «{action === "send" ? "보내기" : "가져오기"}»를 누르면 바로 처리돼요. 칸을 비워 두면 기본 {amountType === "fixed" ? "개수" : "퍼센트"}예요.
            </p>
            <label className="select-all-label" style={{ minHeight: "44px" }}>
              <input type="checkbox" className="h-5 w-5" checked={selectAll} onChange={handleSelectAll} />
              전체 선택
            </label>
          </div>
          {selectedUsers.length > 0 && (
            <button type="submit" className={`submit-btn ${action}`} style={{ marginBottom: "12px" }} disabled={bulkBusy || !isValidValue(toAmount(couponAmount))}>
              {bulkBusy ? "처리 중..." : `고른 ${selectedUsers.length}명에게${action === "send" ? "" : "서"} ${toAmount(couponAmount) ? `${toAmount(couponAmount).toLocaleString()}${amountType === "fixed" ? "개" : "%"}씩 ` : ""}${action === "send" ? "보내기" : "가져오기"}`}
            </button>
          )}
          <SendGrid
            users={users} selected={selectedUsers} onToggle={handleUserSelection}
            own={own} onOwn={(id, v) => setOwn((prev) => ({ ...prev, [id]: v }))}
            valueOf={valueOf} isValid={isValidValue} busyIds={busyIds} done={done}
            onSend={(user) => runTransfer([user.id], valueOf(user.id), user)}
            action={action} unit={amountType === "fixed" ? "개" : "%"}
            defaultText={toAmount(couponAmount) ? toAmount(couponAmount).toLocaleString() : amountType === "fixed" ? "개수" : "%"}
            balanceText={(u) => `쿠폰 ${u.coupons?.toLocaleString() || 0}개`}
            previewText={(u) => (previewAmounts[u.id] === undefined ? "" : `${action === "send" ? "+" : "−"}${previewAmounts[u.id].toLocaleString()}개`)}
          />
        </div>
      </form>

    </div>
  );
}

export default CouponTransfer;