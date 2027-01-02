// src/pages/admin/ApprovalUndoBar.js — 승인 뒤 10분 동안 남는 «되돌리기» 줄.
//   한 건:   «청소»를 승인했어요 · 되돌리기
//   여러 건: 12건을 승인했어요 · 하나씩 보기  → 펼치면 건마다 «…»를 승인했어요 · 되돌리기
// ⚠️ 클래스 이름은 Tailwind 만 쓴다 — index.css 의 [class*="card|status|title|name|amount…"] !important 규칙을 피한다.
import React, { useState } from "react";
import { RotateCcw, ChevronDown, ChevronUp } from "lucide-react";
import { approvedLabel, bulkApprovedLabel } from "../../utils/approvalUndo";

const UndoLine = ({ item, busyId, onUndo }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-indigo-900">
    <span className="min-w-0 break-keep">{approvedLabel(item.taskName)}</span>
    <span aria-hidden="true" className="text-indigo-300">·</span>
    <button
      type="button"
      onClick={() => onUndo(item)}
      disabled={!!busyId}
      data-testid={`undo-approval-${item.id}`}
      className="inline-flex items-center gap-1 rounded-lg px-2 min-h-[44px] text-sm text-indigo-700 underline underline-offset-2 hover:bg-indigo-100 disabled:opacity-50"
    >
      <RotateCcw size={14} aria-hidden="true" />
      {busyId === item.id ? "되돌리는 중…" : "되돌리기"}
    </button>
  </div>
);

const BulkGroup = ({ group, busyId, onUndo }) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-indigo-900">
        <span>{bulkApprovedLabel(group.items.length)}</span>
        <span aria-hidden="true" className="text-indigo-300">·</span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-lg px-2 min-h-[44px] text-sm text-indigo-700 underline underline-offset-2 hover:bg-indigo-100"
        >
          {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          하나씩 보기
        </button>
      </div>
      {open && (
        <div className="mt-1 space-y-1 border-l-2 border-indigo-200 pl-3">
          {group.items.map((item) => (
            <UndoLine key={item.id} item={item} busyId={busyId} onUndo={onUndo} />
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * @param {{groups: Array<{key: string, items: Array}>, busyId: string|null, onUndo: (item) => void}} props
 */
const ApprovalUndoBar = ({ groups, busyId, onUndo }) => {
  if (!groups || groups.length === 0) return null;
  return (
    <div
      aria-live="polite"
      data-testid="approval-undo-bar"
      className="float-bar max-h-[40vh] flex-col overflow-y-auto"
    >
      {groups.map((group) =>
        group.items.length === 1 ? (
          <UndoLine key={group.key} item={group.items[0]} busyId={busyId} onUndo={onUndo} />
        ) : (
          <BulkGroup key={group.key} group={group} busyId={busyId} onUndo={onUndo} />
        ),
      )}
    </div>
  );
};

export default ApprovalUndoBar;
