// 돈·쿠폰 보내기의 학생 칸 — 한 줄에 4명, 칸마다 «보내기» 버튼(2026-12-24 사용자 «버튼 누르면 바로 보내지게 한 줄에 4명씩»).
// 칸이 비어 있으면 위에서 정한 기본 값이 가고, 적으면 그 학생만 그 값으로 간다. 네모를 고르면 «고른 N명에게»로 한 번에.
import React from "react";
import StudentNo from "./ui/StudentNo";
import RealName from "./ui/RealName";
import { plainStudentName } from "../utils/studentOrder";

// 최대 4칸. 한 칸이 132px 보다 좁아지는 화면(폰)에서만 칸 수가 줄어든다.
// 틈은 px 로 못박는다 — rem 이면 큰 화면(글자 확대)에서 틈이 넓어져 3칸으로 떨어진다(1920 실측). 1px 은 반올림 여유.
export const SEND_GRID_COLUMNS = "repeat(auto-fill, minmax(max(132px, calc((100% - 25px) / 4)), 1fr))";

export default function SendGrid({
  users, selected, onToggle, own, onOwn, valueOf, isValid, busyIds, done, onSend,
  action, unit, defaultText, balanceText, subText = () => "", previewText = () => "",
}) {
  const take = action === "take";
  const verb = take ? "가져오기" : "보내기";
  return (
    <div className="send-grid grid" style={{ gap: 8, gridTemplateColumns: SEND_GRID_COLUMNS }} data-testid="send-grid">
      {users.map((user) => {
        const picked = selected.includes(user.id);
        const busy = busyIds.has(user.id);
        const name = plainStudentName(user);
        const ok = isValid(valueOf(user.id));
        const preview = picked ? previewText(user) : "";
        const sub = subText(user);
        return (
          // 이름 자리가 80px(다섯 글자)보다 좁으면 번호 아랫줄로 내려간다 — 폰에서 «고슴도/치» 로 꺾였다
          <div key={user.id} data-testid={`send-cell-${user.id}`}
            className={`send-cell flex min-w-0 flex-col gap-1.5 rounded-xl border p-2 ${picked ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-white"}`}>
            <label className="send-pick flex flex-wrap min-h-[44px] min-w-0 cursor-pointer items-center gap-2">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={picked} onChange={() => onToggle(user.id)} />
              <StudentNo member={user} size="xl" />
              <b className="min-w-0 flex-[1_1_80px] break-keep text-[15px] [overflow-wrap:anywhere] leading-tight text-slate-900"><RealName member={user} className="block" />{name}</b>
            </label>
            {sub && <span className="truncate text-xs text-slate-500">{sub}</span>}
            <span className="text-xs font-semibold tabular-nums text-slate-600 [overflow-wrap:anywhere]">{balanceText(user)}</span>
            {preview && <span className={`text-xs font-bold ${take ? "text-red-700" : "text-emerald-700"}`}>{preview}</span>}
            <div className="mt-auto flex flex-wrap gap-1.5">
              <input type="text" inputMode="numeric" autoComplete="off" aria-label={`${name} ${verb} 값(${unit})`}
                className="min-h-[44px] min-w-0 px-2 text-base" style={{ flex: "1 1 84px", width: 84 }}
                placeholder={defaultText} value={picked ? "" : own[user.id] || ""} disabled={picked || busy}
                onChange={(e) => onOwn(user.id, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault(); // 폼 제출(고른 학생 전체)로 새지 않게 — 이 학생 것만
                  if (ok && !busy && !e.repeat) onSend(user);
                }} />
              <button type="button" disabled={!ok || busy} onClick={() => onSend(user)} aria-label={`${name} ${verb}`}
                className={`min-h-[44px] whitespace-nowrap rounded-lg px-2 text-sm font-bold text-white disabled:opacity-50 ${take ? "bg-red-600" : "bg-indigo-600"}`}
                style={{ flex: "1 1 76px" }}>{busy ? "처리 중…" : verb}</button>
            </div>
            <span role="status" className="text-sm font-extrabold empty:hidden" style={{ color: "#047857" }}>{done[user.id] || ""}</span>
          </div>
        );
      })}
    </div>
  );
}
