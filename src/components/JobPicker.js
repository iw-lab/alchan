// 💼 직업 고르기 — 찾기·거르기·하는 일 한 줄(2027-01). Dashboard 의 SelectMultipleJobsView 를 옮겨 새로 그린 것.
//   고르고 저장하는 규칙은 그대로다: 체크는 곧 «신청»이고 부여는 승인에서만, 임명직을 풀면 한 번 더 묻는다.
import React, { useCallback, useMemo, useState } from "react";
import { Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { ActionButton } from "./PageWrapper";
import { isAppointedOnlyJob } from "../utils/jobPermissions";
import { hasJobText, jobDuty, jobLook, similarJobTitles } from "../utils/jobLook";
import { toast } from "../utils/toast";

const FILTERS = [
  { id: "all", label: "모두" },
  { id: "described", label: "설명 있는 것" },
  { id: "mine", label: "내가 맡은 것" },
  { id: "pending", label: "신청 중" },
];
const list = (v) => (Array.isArray(v) ? v : []);

/** 선생님이 직업 이름·안내를 고치는 칸 */
function JobEditForm({ job, onSave, onCancel }) {
  const [title, setTitle] = useState(job.title);
  const [appointedOnly, setAppointedOnly] = useState(isAppointedOnlyJob(job));
  // 안내는 한 칸으로 고친다 — 기본값의 «뽑는 법»은 description 뒤에 이어 붙여 보여 준다.
  const [desc, setDesc] = useState([job.description, job.howToSelect].filter(Boolean).join(" "));
  const save = () => {
    if (!title.trim()) { toast.error("직업 이름을 입력해주세요."); return; }
    onSave(job.id, title.trim(), appointedOnly, desc.trim());
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-indigo-400 bg-white p-3">
      <input type="text" value={title} aria-label="직업 이름" autoFocus onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") onCancel(); }} className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-base text-slate-900" />
      <textarea value={desc} aria-label="하는 일 안내" rows={3} maxLength={300} placeholder="하는 일·뽑는 법 안내 (학생 직업 선택 화면에 보여요)" onChange={(e) => setDesc(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800" />
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={appointedOnly} onChange={(e) => setAppointedOnly(e.target.checked)} className="h-5 w-5 accent-amber-600" />
        권한직 (청문회로 뽑는 자리 — 직업 승인 화면에 강조돼요)
      </label>
      <div className="flex justify-end gap-2">
        <ActionButton variant="secondary" size="sm" onClick={onCancel}>취소</ActionButton>
        <ActionButton variant="primary" size="sm" onClick={save}>저장</ActionButton>
      </div>
    </div>
  );
}

export default function JobPicker({
  availableJobs,
  currentSelectedJobIds = [],
  onConfirmSelection,
  onCancel,
  isAdmin,
  onAddJob,
  onDeleteJob,
  onEditJob,
  maxJobs = 5,
  pendingJobIds = [],
  appointedJobIds = [],
}) {
  // 🧑‍🏫 이미 **임명된** 직업(대통령·판사 등)도 학생이 스스로 그만둘 수 있다(2026-11-14 사용자 결정).
  //    체크를 풀고 저장하면 «그만둘까요?»를 한 번 더 묻고, 그렇다고 한 직업 id 만
  //    `resignAppointedJobIds` 로 서버에 **이름을 대어** 보낸다(서버는 추론하지 않는다).
  const appointedSet = useMemo(() => new Set(list(appointedJobIds)), [appointedJobIds]);
  const pendingSet = useMemo(() => new Set(list(pendingJobIds)), [pendingJobIds]);
  const heldSet = useMemo(() => new Set([...list(currentSelectedJobIds), ...list(appointedJobIds)]), [currentSelectedJobIds, appointedJobIds]);
  // 승인 대기 중인 직업·임명된 직업도 **체크된 상태로 시작**한다. 빠뜨리면 상한 표시가 실제보다 넉넉해 보이고,
  // 학생이 다시 체크하면 상한 계산에 대기분이 이중으로 잡힌다.
  const [picked, setPicked] = useState(() => [...new Set([...list(currentSelectedJobIds), ...list(appointedJobIds), ...list(pendingJobIds)])]);
  const [word, setWord] = useState("");
  const [filter, setFilter] = useState("all");
  const [managing, setManaging] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [confirmResign, setConfirmResign] = useState(false);

  const activeJobs = useMemo(() => list(availableJobs).filter((job) => job.active !== false), [availableJobs]);
  // 🔧 개수 상한에는 실제로 있는 직업만 센다. 삭제된 유령 id 가 남으면 화면엔 안 뜨는데 카운트만 잠식해
  //    "5개 한도인데 4개만 선택" 버그가 났다. 비파괴적으로 카운트에서만 뺀다(목록을 아직 못 읽었으면 전부 센다).
  const existing = useMemo(() => new Set(list(availableJobs).map((j) => j.id)), [availableJobs]);
  const countValid = useCallback((ids) => (existing.size === 0 ? ids.length : ids.filter((id) => existing.has(id)).length), [existing]);
  const pickedCount = countValid(picked);

  const toggle = useCallback((id) => {
    setConfirmResign(false);
    setPicked((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (!isAdmin && countValid(prev) >= maxJobs) return prev;
      return [...prev, id];
    });
  }, [isAdmin, maxJobs, countValid]);

  const resignIds = useMemo(() => (isAdmin ? [] : [...appointedSet].filter((id) => !picked.includes(id))), [isAdmin, appointedSet, picked]);
  const newCount = picked.filter((id) => !heldSet.has(id) && !pendingSet.has(id)).length;
  const droppedCount = [...heldSet, ...pendingSet].filter((id) => existing.has(id) && !picked.includes(id)).length;
  const titleOf = (id) => list(availableJobs).find((j) => j.id === id)?.title || "직업";

  const submit = () => {
    if (resignIds.length > 0 && !confirmResign) { setConfirmResign(true); return; }
    onConfirmSelection(picked, resignIds);
  };
  const submitLabel = isAdmin ? "선택 완료" : newCount > 0 ? `${newCount}개 신청하기` : droppedCount > 0 ? "바꾼 대로 저장하기" : "맡고 싶은 직업을 골라 보세요";

  const q = word.replace(/\s+/g, "").toLowerCase();
  const shown = activeJobs.filter((job) => {
    if (q && !String(job.title).replace(/\s+/g, "").toLowerCase().includes(q)) return false;
    if (filter === "described") return hasJobText(job);
    if (filter === "mine") return heldSet.has(job.id);
    if (filter === "pending") return pendingSet.has(job.id);
    return true;
  });
  const similar = isAdmin ? similarJobTitles(activeJobs) : [];

  const addJob = () => {
    const title = newTitle.trim();
    if (!title) { toast.error("직업 이름을 입력해주세요."); return; }
    onAddJob?.(title);
    setNewTitle("");
    setAdding(false);
  };

  return (
    <div data-testid="job-picker" className="float-bar-room">
      {!isAdmin && (
        <div className="tone-tint tone-indigo mb-3 flex items-center gap-3 rounded-2xl px-4 py-3">
          <p className="m-0 min-w-0 flex-1 break-keep text-sm text-slate-800">직업이 하나라도 있으면 월요일마다 주급이 들어와요. 여러 개를 맡으면 더 받아요.</p>
          <span data-testid="job-picked" className="shrink-0 rounded-full bg-indigo-600 px-3 py-1 text-base font-bold text-white" aria-label={`${maxJobs}개까지 가운데 ${pickedCount}개 골랐어요`}>{pickedCount} / {maxJobs}</span>
        </div>
      )}
      {similar.length > 0 && (
        <p data-testid="similar-jobs" className="tone-tint tone-amber m-0 mb-3 break-keep rounded-2xl px-4 py-3 text-sm text-slate-800">이름이 비슷한 직업이 있어요: {similar.map((g) => g.join(", ")).join(" / ")}</p>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-full sm:basis-64">
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input type="search" value={word} onChange={(e) => setWord(e.target.value)} placeholder="직업 이름으로 찾기" aria-label="직업 이름으로 찾기" className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 text-base text-slate-900" />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="직업 거르기">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={`min-h-[44px] rounded-xl border px-3 text-sm font-bold ${filter === f.id ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}>{f.label}</button>
          ))}
          {isAdmin && (
            <button type="button" aria-pressed={managing} onClick={() => { setManaging((v) => !v); setEditingId(null); }} className={`min-h-[44px] rounded-xl border px-3 text-sm font-bold ${managing ? "border-slate-700 bg-slate-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}>관리</button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((job) => {
          if (editingId === job.id) return <JobEditForm key={job.id} job={job} onCancel={() => setEditingId(null)} onSave={(...a) => { onEditJob?.(...a); setEditingId(null); }} />;
          const on = picked.includes(job.id);
          const held = !isAdmin && heldSet.has(job.id);
          const full = !isAdmin && !on && pickedCount >= maxJobs;
          const { Icon, tone } = jobLook(job.title);
          return (
            <div key={job.id} className={`job-pick tone-${tone}${on ? " job-pick--on" : ""}`}>
              <button type="button" role="checkbox" aria-checked={on} disabled={full} onClick={() => toggle(job.id)} className="job-pick__main">
                <span className="tone-chip" aria-hidden="true"><Icon size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="job-pick__top">
                    <span className="job-pick__label">{job.title}</span>
                    {held && on && <span className="job-pick__tag bg-emerald-100 text-emerald-800">맡는 중</span>}
                    {held && !on && <span className="job-pick__tag bg-rose-100 text-rose-800">그만두기</span>}
                    {pendingSet.has(job.id) && <span className="job-pick__tag bg-sky-100 text-sky-800">신청 중</span>}
                  </span>
                  <span className="job-pick__duty">{jobDuty(job)}</span>
                </span>
                <span className="job-pick__box" aria-hidden="true">{on && <Check size={18} />}</span>
              </button>
              {isAdmin && managing && (
                <span className="flex shrink-0 items-center">
                  <button type="button" className="task-row__tool" aria-label={`${job.title} 직업 수정`} onClick={() => setEditingId(job.id)}><Pencil size={18} /></button>
                  {onDeleteJob && <button type="button" className="task-row__tool task-row__tool--danger" aria-label={`${job.title} 직업 삭제`} onClick={() => onDeleteJob(job.id)}><Trash2 size={18} /></button>}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {shown.length === 0 && (
        <p className="tone-tint tone-indigo m-0 break-keep rounded-2xl px-4 py-6 text-center text-sm text-slate-800">
          {activeJobs.length === 0 ? "아직 고를 직업이 없어요. 선생님이 직업을 만들면 여기에 나와요." : "찾는 직업이 없어요. 다른 이름으로 찾거나 «모두»를 눌러 보세요."}
        </p>
      )}

      {isAdmin && (adding ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input type="text" value={newTitle} autoFocus aria-label="새 직업 이름" placeholder="새 직업 이름 입력" onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addJob()} className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-base text-slate-900" />
          <ActionButton variant="primary" size="sm" onClick={addJob}>추가</ActionButton>
          <ActionButton variant="secondary" size="sm" onClick={() => { setAdding(false); setNewTitle(""); }}>취소</ActionButton>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="job-block__add mt-3"><Plus size={18} aria-hidden="true" />직업 추가</button>
      ))}

      {!isAdmin && (
        <p className="m-0 mt-4 break-keep text-sm text-slate-700">새로 고른 직업은 <b>선생님이 확인한 뒤</b> 붙어요. 체크를 풀면 어떤 직업이든 바로 그만둘 수 있어요. 다시 하고 싶으면 새로 신청해서 승인을 받아야 해요.</p>
      )}

      <div className="float-bar">
        {confirmResign && resignIds.length > 0 ? (
          <div role="alertdialog" aria-label="직업 그만두기 확인" className="w-full text-sm text-rose-900">
            <p className="m-0 font-bold">{resignIds.map(titleOf).join(" · ")} — 정말 그만둘까요?</p>
            <p className="m-0 mt-1 text-rose-800">그만두면 그 직업의 권한과 주급이 바로 사라져요. 다시 맡으려면 신청하고 선생님 승인을 받아야 해요.</p>
            <div className="mt-2 flex justify-end gap-2">
              <ActionButton variant="secondary" size="sm" onClick={() => setConfirmResign(false)}>돌아가기</ActionButton>
              <ActionButton variant="danger" size="sm" onClick={submit}>그만두기</ActionButton>
            </div>
          </div>
        ) : (
          <>
            <button type="button" onClick={onCancel} className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700"><X size={18} aria-hidden="true" className="mr-1 inline" />취소</button>
            <button type="button" data-testid="job-submit" onClick={submit} disabled={!isAdmin && newCount === 0 && droppedCount === 0} className={`min-h-[44px] min-w-0 flex-1 rounded-xl px-4 text-base font-bold ${isAdmin || newCount > 0 || droppedCount > 0 ? "bg-indigo-600 text-white" : "bg-indigo-100 text-indigo-900"}`}>{submitLabel}</button>
          </>
        )}
      </div>
    </div>
  );
}
