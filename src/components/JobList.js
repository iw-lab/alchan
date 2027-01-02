import React, { memo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import TaskItem from "./TaskItem";

// 직업 하나와 그 직업의 할일. 직업 수정·삭제는 «관리»를 눌러야 보인다(잘못 누르면 위험한 단추).
const JobList = memo(function JobList({
  job,
  isAdmin,
  onEditJob,
  onDeleteJob,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onRequestApproval,
}) {
  const [managing, setManaging] = useState(false);
  if (!job) return null;

  return (
    <section className="job-block" aria-label={`${job.title} 할일`}>
      <div className="job-block__top">
        <h4 className="job-block__label">{job.title}</h4>
        {isAdmin && (
          <div className="flex items-center">
            {managing && (
              <>
                {/* 🐛 job **객체**를 넘긴다 — Dashboard 의 handleEditJob 은 title·지정전용 여부를
                       읽으므로 id 만 넘기면 수정 폼이 비어서 열린다. */}
                <button type="button" className="job-block__tool" onClick={() => onEditJob(job)} aria-label={`${job.title} 직업 수정`}><Pencil size={18} aria-hidden="true" /></button>
                <button type="button" className="job-block__tool" onClick={() => onDeleteJob(job.id)} aria-label={`${job.title} 직업 삭제`}><Trash2 size={18} aria-hidden="true" /></button>
              </>
            )}
            <button type="button" className="job-block__tool" aria-expanded={managing} aria-label={`${job.title} 직업 관리`} onClick={() => setManaging((v) => !v)}>{managing ? "닫기" : "관리"}</button>
          </div>
        )}
      </div>

      <div className="job-block__tasks">
        {job.tasks && job.tasks.length > 0 ? (
          // 핸들러는 **그대로** 넘긴다. 인자(task, jobId)는 TaskItem 이 자기 props 로 붙인다.
          // 여기서 클로저를 만들면 렌더마다 새 함수가 되어 TaskItem 의 memo 가 무의미해진다.
          job.tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              taskId={task.id}
              jobId={job.id}
              onRequestApproval={onRequestApproval}
              onEditTask={onEditTask}
              onDeleteTask={onDeleteTask}
              isAdmin={isAdmin}
              isJobTask={true}
            />
          ))
        ) : (
          <p className="m-0 py-3 text-center text-sm text-slate-600">{job.allDone ? "이 직업의 할일을 다 끝냈어요." : "아직 할일이 없어요."}</p>
        )}
        {isAdmin && (
          // 인자는 여기서 붙인다(부모는 안정된 handleAddTaskClick 을 그대로 넘긴다).
          <button type="button" onClick={() => onAddTask(job.id, true)} className="job-block__add"><Plus size={18} aria-hidden="true" />이 직업에 할일 추가</button>
        )}
      </div>
    </section>
  );
});

export default JobList;
