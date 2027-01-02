// 📋 학생 첫 화면의 «오늘 할일» 한 카드 — «내 직업»과 «모두 함께» 두 묶음, 다 끝낸 것은 아래로 접는다(2027-01).
import React, { memo, useCallback, useMemo, useState } from "react";
import { ChevronDown, ListTodo, Plus } from "lucide-react";
import JobList from "./JobList";
import CommonTaskList from "./CommonTaskList";
import TaskItem from "./TaskItem";
import { TASK_CONFIRM_HINT, TASK_REWARD_HINT } from "../utils/taskRewardRange";

// TaskItem 의 판정과 같다: 상한이 없는 할일은 끝나지 않는다.
export const isTaskDone = (task) => Number(task?.maxClicks) > 0 && (Number(task?.clicks) || 0) >= Number(task.maxClicks);
const keyOf = (taskId, jobId) => `${jobId || "all"}_${taskId}`;
const NONE = new Set();

/** 남은 것과 끝낸 것으로 나눈다. 직업 묶음은 남기되, 그 안의 끝낸 할일만 아래로 내린다. */
export function splitTasks(jobs, commonTasks, held = NONE) {
  const done = [];
  const leftJobs = jobs.map((job) => {
    const tasks = (job.tasks || []).filter((t) => {
      if (!isTaskDone(t) || held.has(keyOf(t.id, job.id))) return true;
      done.push({ task: t, jobId: job.id });
      return false;
    });
    return { ...job, tasks, allDone: tasks.length === 0 && (job.tasks || []).length > 0 };
  });
  const leftCommon = commonTasks.filter((t) => {
    if (!isTaskDone(t) || held.has(keyOf(t.id, null))) return true;
    done.push({ task: t, jobId: null });
    return false;
  });
  return { leftJobs, leftCommon, done };
}

const TodayTasks = memo(function TodayTasks({ jobs, commonTasks, jobGuide = null, onPickJob, onRequestApproval }) {
  const [showDone, setShowDone] = useState(false);
  // 마지막 한 번을 내면 횟수가 바로 차서 카드가 아래로 내려간다. 그러면 카드가 띄운 보상 창까지 사라지므로,
  // 창이 금액을 보여 주고 닫힐 때(TaskItem 0.8초)까지 그 할일은 제자리에 둔다.
  const [held, setHeld] = useState(NONE);
  const request = useCallback(async (taskId, jobId, ...rest) => {
    const key = keyOf(taskId, jobId);
    setHeld((prev) => new Set(prev).add(key));
    try {
      return await onRequestApproval(taskId, jobId, ...rest);
    } finally {
      setTimeout(() => setHeld((prev) => { const next = new Set(prev); next.delete(key); return next; }), 1000);
    }
  }, [onRequestApproval]);
  const { leftJobs, leftCommon, done } = useMemo(() => splitTasks(jobs, commonTasks, held), [jobs, commonTasks, held]);
  return (
    <section data-testid="today-tasks" aria-label="오늘 할일" className="glass-card mb-3 rounded-2xl p-3 sm:p-4">
      <div className="mb-1 flex items-center gap-2">
        <span className="tone-indigo"><span className="tone-chip" aria-hidden="true"><ListTodo className="h-5 w-5" /></span></span>
        <h2 className="m-0 min-w-0 flex-1 text-lg font-bold text-slate-900">오늘 할일</h2>
        {!jobGuide && (
          <button type="button" onClick={onPickJob} className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 text-sm font-bold text-indigo-800"><Plus size={16} aria-hidden="true" />직업 추가/선택</button>
        )}
      </div>
      {/* 받는 것은 맨 위에 한 번만 — 카드마다 적으면 시끄럽고 폰에서 카드가 길어진다 */}
      <p data-testid="task-reward-hint" className="m-0 mb-2 break-keep text-sm text-slate-700">{TASK_REWARD_HINT} <span className="whitespace-nowrap">· {TASK_CONFIRM_HINT}</span></p>

      <h3 className="m-0 mb-1.5 text-sm font-bold text-indigo-800">내 직업</h3>
      {jobGuide || (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {leftJobs.map((job) => <JobList key={job.id} job={job} isAdmin={false} onRequestApproval={request} />)}
        </div>
      )}

      <h3 className="m-0 mb-1.5 mt-4 text-sm font-bold text-emerald-800">모두 함께</h3>
      {leftCommon.length === 0 && commonTasks.length > 0
        ? <p className="m-0 py-2 text-sm text-slate-700">모두 함께 하는 할일을 다 끝냈어요.</p>
        : <CommonTaskList tasks={leftCommon} isAdmin={false} onRequestApproval={request} />}

      {done.length > 0 && (
        <div className="mt-3">
          <button type="button" aria-expanded={showDone} data-testid="done-tasks" onClick={() => setShowDone((v) => !v)} className="flex min-h-[44px] w-full items-center justify-between rounded-xl bg-slate-100 px-3 text-sm font-bold text-slate-800">
            끝낸 할일 {done.length}개<ChevronDown size={18} aria-hidden="true" className={showDone ? "rotate-180" : ""} />
          </button>
          {showDone && (
            <div className="task-grid mt-2">
              {done.map(({ task, jobId }) => <TaskItem key={keyOf(task.id, jobId)} task={task} taskId={task.id} jobId={jobId} isJobTask={!!jobId} isAdmin={false} onRequestApproval={request} />)}
            </div>
          )}
        </div>
      )}
    </section>
  );
});

export default TodayTasks;
