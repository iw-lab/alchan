// src/components/TaskItem.js
// 할일 한 칸 — 첫 줄 이름과 횟수, 둘째 줄 받는 것(2027-01).
//   예전엔 한 줄에 이름·횟수·승인 표·연필·휴지통이 다 들어가, 선생님 PC 에서 이름 칸이 0px 까지 눌려 안 보였다.
import { getCurrencyUnit } from "../utils/numberFormatter";
import React, { useState, useEffect, memo } from "react";
import { createPortal } from "react-dom";
import { Gift, Pencil, Trash2 } from "lucide-react";
import { TASK_REWARD_HINT, TASK_CONFIRM_HINT } from "../utils/taskRewardRange";

import { logger } from "../utils/logger";

const CARDS = [
  { type: "cash", icon: "💰", label: "현금" },
  { type: "coupon", icon: "🎫", label: "쿠폰" },
];
const rewardText = (type, n) => (type === "cash" ? `${n.toLocaleString()}${getCurrencyUnit()}` : `${n}개`);

/** 보상 뽑기 창 — 금액은 서버가 굴린다. 응답 전까지 카드 뒷면은 «...» */
function RewardPicker({ reward, picked, onPick, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !picked) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-3" style={{ animation: "fadeIn 0.3s ease" }} onClick={() => !picked && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="무엇을 받을까요?"
        className="w-full max-w-[420px] rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl md:max-w-[600px] md:p-10"
        style={{ animation: "slideUp 0.3s ease" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="m-0 mb-2 text-center text-xl font-bold text-slate-900 md:text-2xl">🎁 무엇을 받을까요?</h3>
        <p className="m-0 mb-5 break-keep text-center text-sm text-slate-600 md:mb-8 md:text-base">카드 한 장을 고르면 선생님께 확인을 부탁해요.</p>
        <div className="flex flex-wrap justify-center gap-4 md:gap-5">
          {CARDS.map(({ type, icon, label }, i) => {
            const chosen = picked === type;
            return (
              <button
                key={type}
                type="button"
                autoFocus={i === 0}
                disabled={!!picked}
                onClick={() => onPick(type)}
                aria-label={`${label} 받기`}
                className="h-[200px] w-[132px] cursor-pointer rounded-2xl border-none bg-transparent p-0 disabled:cursor-default md:h-[280px] md:w-[200px]"
                style={{ perspective: "1000px", transition: "transform 0.2s ease", ...(chosen ? { transform: "scale(1.05)" } : {}) }}
              >
                <span className="relative block h-full w-full" style={{ transition: "transform 0.8s", transformStyle: "preserve-3d", transform: chosen ? "rotateY(180deg)" : "rotateY(0deg)" }}>
                  <span className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl" style={{ background: "#4f46e5", boxShadow: "0 8px 24px rgba(99, 102, 241, 0.25)", backfaceVisibility: "hidden" }}>
                    <span className="mb-3 text-5xl md:mb-5 md:text-7xl" aria-hidden="true">{icon}</span>
                    <span className="text-lg font-bold text-white md:text-2xl">{label}</span>
                  </span>
                  <span
                    className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-white"
                    style={{ border: "2px solid #6366f1", transform: "rotateY(180deg)", backfaceVisibility: "hidden", opacity: chosen ? 1 : 0, transition: "opacity 0.3s ease 0.4s" }}
                  >
                    <span className="mb-2 text-2xl font-bold text-indigo-600 md:text-3xl">{typeof reward === "number" ? rewardText(type, reward) : "..."}</span>
                    <span className="text-sm text-slate-600 md:text-base">{icon} {label} 뽑았어요!</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const TaskItem = memo(function TaskItem({
  task,
  onRequestApproval,
  isJobTask,
  isAdmin,
  onEditTask,
  onDeleteTask,
  taskId,
  jobId = null, // 직업 할일일 경우
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [reward, setReward] = useState(null);
  const [managing, setManaging] = useState(false);

  if (!task) return null;

  const max = Number(task.maxClicks) || 0;
  const clicks = Number(task.clicks) || 0;
  const isDone = max > 0 && clicks >= max;

  const openPicker = () => {
    if (isDone) return;
    // ⚠️ 보상 금액은 서버(submitTaskApproval)가 굴린다 — 화면은 금액을 정하지도 보내지도 않는다.
    setReward(null);
    setPicked(null);
    setOpen(true);
  };

  const handlePick = async (cardType) => {
    if (picked) return;
    setPicked(cardType);
    try {
      const n = await onRequestApproval?.(taskId || task.id, jobId, isJobTask, cardType);
      if (typeof n === "number") setReward(n);
    } catch (err) {
      logger.error("[TaskItem] 보상 요청 실패:", err);
    }
    // 카드 뒷면의 금액을 잠시 보여 주고 닫는다. 끝난 말은 부모가 알림으로 띄운다.
    setTimeout(() => { setOpen(false); setPicked(null); }, 800);
  };

  return (
    <>
      <div className={`task-row${isDone ? " task-row--done" : ""}`} data-testid="task-row">
        <button type="button" className="task-row__main" onClick={openPicker} disabled={isDone}>
          <span className="task-row__top">
            <span className="task-row__label" data-testid="task-row-label">{task.name}</span>
            {max > 0 && <span className="task-row__turns" aria-label={`${max}번 가운데 ${clicks}번 했어요`}>{clicks}/{max}</span>}
          </span>
          {isAdmin ? (
            <span className="task-row__gain">{TASK_REWARD_HINT} · {TASK_CONFIRM_HINT}</span>
          ) : (
            <span className="task-row__gain task-row__gain--tag"><Gift size={14} aria-hidden="true" />보상 뽑기</span>
          )}
        </button>
        {/* ⚠️ 인자를 **여기서** 붙인다. 부모가 `() => onEditTask(task.id, job.id)` 같은 클로저를 만들면
            렌더마다 새로 생겨 이 컴포넌트의 memo 가 통째로 무력화된다 — 부모는 안정된 핸들러만 넘긴다. */}
        {isAdmin && (
          <div className="task-row__side">
            {managing && (
              <>
                <button type="button" className="task-row__tool" aria-label={`${task.name} 할일 수정`} onClick={() => onEditTask(task, jobId)}><Pencil size={18} aria-hidden="true" /></button>
                <button type="button" className="task-row__tool task-row__tool--danger" aria-label={`${task.name} 할일 삭제`} onClick={() => onDeleteTask(taskId, jobId)}><Trash2 size={18} aria-hidden="true" /></button>
              </>
            )}
            <button type="button" className="task-row__tool task-row__tool--text" aria-expanded={managing} aria-label={`${task.name} 관리`} onClick={() => setManaging((v) => !v)}>{managing ? "닫기" : "관리"}</button>
          </div>
        )}
      </div>
      {open && <RewardPicker reward={reward} picked={picked} onPick={handlePick} onClose={() => setOpen(false)} />}
    </>
  );
});

export default TaskItem;
