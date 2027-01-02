import React from "react";
import TaskItem from "./TaskItem";

// 제목은 Dashboard 가 그리고 여기서는 할일 목록만 그린다
export default function CommonTaskList({
  tasks,
  isAdmin,
  onEditTask,
  onDeleteTask,
  onRequestApproval,
}) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return (
      <p className="m-0 p-4 text-center text-sm text-slate-600">
        {isAdmin ? "아직 공통 할일이 없어요. «공통 할일 추가»로 만들어 주세요." : "지금 할 수 있는 공통 할일이 없어요."}
      </p>
    );
  }

  return (
    <div className="task-grid">
      {/* JobList 와 같은 규약: 핸들러는 그대로 넘기고 인자는 TaskItem 이 붙인다.
          공통 할일은 jobId 가 없으므로 TaskItem 이 (task, null) 로 부른다. */}
      {tasks.map((task) => (
        <TaskItem
          key={task.id}
          task={task}
          taskId={task.id}
          onRequestApproval={onRequestApproval}
          onEditTask={onEditTask}
          onDeleteTask={onDeleteTask}
          isAdmin={isAdmin}
          isJobTask={false}
        />
      ))}
    </div>
  );
}
