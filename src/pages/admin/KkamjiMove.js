// 📤 깜지 보내기/가져오기 — 정부 깜지 ↔ 학생(여러 명 한 번에). 선생님·임명된 대통령·알찬은행장. 서버 kkamjiService send·take.
import React, { useState } from "react";
import { numberedStudentName } from "../../utils/studentOrder";
import { GOV } from "../../utils/kkamji";

const primary = "min-h-[44px] flex-1 rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-50";
const plain = "min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50";

export default function KkamjiMove({ state, pupils, busy, run }) {
  const [picked, setPicked] = useState([]);
  const [text, setText] = useState("1");
  const n = /^\d+$/.test(text) ? Number(text) : 0;
  const gov = state.wallets[GOV] || 0;
  const ids = pupils.filter((s) => picked.includes(s.id)).map((s) => s.id);
  const need = n * ids.length;
  const canTake = ids.reduce((t, id) => t + Math.min(n, state.wallets[id] || 0), 0);
  const ok = !busy && n >= 1 && n <= 100 && ids.length > 0;
  const all = ids.length === pupils.length && pupils.length > 0;
  const toggle = (id) => setPicked((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  return (
    <div className="mt-3" data-testid="kkamji-move">
      <p className="break-keep text-sm text-slate-600">
        «보내기»는 정부 깜지를 학생에게 주고, «가져오기»는 학생 깜지를 정부로 옮겨요(가진 만큼만). 지금 <b>정부 깜지 {gov}장</b>
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={plain} disabled={busy} onClick={() => setPicked(all ? [] : pupils.map((s) => s.id))}>{all ? "모두 풀기" : "모두 고르기"}</button>
        <label className="flex items-center gap-2 text-sm text-slate-600">한 명에
          <input className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-800" style={{ width: 72 }} inputMode="numeric" aria-label="한 명에 몇 장" value={text} onChange={(e) => setText(e.target.value.trim())} />장
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={!ok || need > gov}
          onClick={() => run("send", { targetIds: ids, sheets: n }, (r) => `${r.count}명에게 깜지 ${r.total}장을 보냈어요.`, `${ids.length}명에게 깜지 ${n}장씩, 모두 ${need}장을 보낼까요?`)}>보내기</button>
        <button type="button" className={primary} disabled={!ok || canTake < 1}
          onClick={() => run("take", { targetIds: ids, sheets: n }, (r) => `${r.count}명에게서 깜지 ${r.total}장을 가져왔어요.`, `${ids.length}명에게서 깜지를 ${n}장씩(가진 만큼만), 모두 ${canTake}장 가져올까요?`)}>가져오기</button>
      </div>
      {ids.length > 0 && n >= 1 && need > gov && <p className="mt-2 text-sm font-bold text-amber-700">보내려면 정부 깜지가 {need - gov}장 더 있어야 해요. «깜지 등록»의 정부 줄에서 넣을 수 있어요.</p>}
      {/* 한 학생 한 칸, 넓은 화면에서 3칸씩(2026-12-18 사용자 «보내기 가져오기도 3줄로») */}
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {pupils.map((s) => (
          <label key={s.id} className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm text-slate-900 ${picked.includes(s.id) ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-white"}`} data-testid={`kkamji-pick-${s.id}`}>
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} />
            <b className="min-w-0 flex-1 truncate">{numberedStudentName(s)}</b>
            <span className="shrink-0 text-sm text-slate-500">{state.wallets[s.id] || 0}장</span>
          </label>
        ))}
      </div>
    </div>
  );
}
