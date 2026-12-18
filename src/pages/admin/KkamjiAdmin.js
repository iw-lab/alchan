// ⛏️ 깜지코인 관리. 선생님 = 켜고 끄기·1장 값·깜지 확인 / 임명된 대통령·알찬은행장 = 깜지 등록·낼 깜지(자기 것도). 장부는 학급마다 따로다.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { getCurrencyUnit } from "../../utils/numberFormatter";
import { confirmDialog } from "../../utils/confirmDialog";
import { toast } from "../../utils/toast";
import { sortByStudentNumber, numberedStudentName } from "../../utils/studentOrder";
import { KKAMJI_MANAGER_TITLES } from "../../utils/jobPermissions";
import { GOV, fetchKkamji, kkamjiAction } from "../../utils/kkamji";
import useAppointedJobTitle from "../../hooks/useAppointedJobTitle";
import KkamjiMove from "./KkamjiMove";

const won = (n) => `${Number(n || 0).toLocaleString()}${getCurrencyUnit()}`;
const toInt = (v) => (/^\d+$/.test(String(v).replace(/,/g, "")) ? Number(String(v).replace(/,/g, "")) : 0);
const card = "rounded-2xl border border-slate-200 bg-white p-4";
const field = "min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-800";
const primary = "min-h-[44px] rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-50";
const plain = "min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50";

export default function KkamjiAdmin() {
  const { userDoc, allClassMembers } = useAuth();
  const isTeacher = !!(userDoc?.isAdmin || userDoc?.isSuperAdmin);
  const isManager = useAppointedJobTitle(userDoc, KKAMJI_MANAGER_TITLES);
  const classCode = userDoc?.classCode;
  const [state, setState] = useState(null);
  const [price, setPrice] = useState("");
  const [sheets, setSheets] = useState({}); // 학생별 입력 장수(비면 1)
  const [tab, setTab] = useState("mine"); // mine = 깜지 등록 · fine = 깜지벌금 · move = 보내기/가져오기 · cash = 깜지 인출(종이로 돌려주기)
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await fetchKkamji(classCode);
      setState(s);
      if (s) setPrice(String(s.price));
    } catch (e) {
      toast.error(e?.message || "깜지코인을 불러오지 못했어요.");
    }
  }, [classCode]);
  useEffect(() => { load(); }, [load]);

  const students = useMemo(
    () => [{ id: GOV, name: "정부" }, ...sortByStudentNumber((allClassMembers || []).filter((m) => !m.isAdmin && !m.isSuperAdmin && !m.isTeacher))],
    [allClassMembers],
  );

  const run = async (action, data, done, ask) => {
    if (busy) return;
    setBusy(true);
    try {
      if (ask && !(await confirmDialog(ask))) return;
      const res = await kkamjiAction(action, data);
      toast.success(typeof done === "function" ? done(res) : done);
      if (data.targetId) setSheets((v) => ({ ...v, [data.targetId]: "" }));
    } catch (e) {
      toast.error(e?.message || "처리하지 못했어요.");
    } finally {
      await load(); // 실패해도 다시 읽는다 — 답만 끊기고 서버는 처리했을 수 있다
      setBusy(false);
    }
  };

  if (!isTeacher && !isManager) return <div className="p-4 text-sm text-slate-600">권한이 없습니다. 선생님과 선생님이 임명한 대통령·알찬은행장만 볼 수 있어요.</div>;
  if (!state) return <div className="p-4 text-sm text-slate-500">깜지코인을 불러오는 중…</div>;
  const p = toInt(price);
  const papersOut = state.papersOut || 0;
  const pupils = students.filter((x) => x.id !== GOV);
  const owing = pupils.filter((x) => (state.due[x.id] || 0) > 0);

  return (
    <div className="grid gap-4 p-2" data-testid="kkamji-admin">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-extrabold text-slate-900">⛏️ 깜지 등록·관리 <span className={state.enabled ? "text-emerald-700" : "text-slate-500"}>· {state.enabled ? "켜짐" : "꺼짐"}</span></h1>
          <Link to="/kkamji" className="inline-flex min-h-[44px] items-center rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white">← 깜지코인으로</Link>
        </div>
        <p className="mt-1 break-keep text-sm text-slate-600">
          종이 깜지를 걷고 «등록»을 눌러 주세요. 걷은 종이는 정부(선생님)가 보관해요. 1장마다 그 학생에게 깜지코인 1개가 생겨요(돈은 아직 안 나가요). 학생은 «알찬 금융 → 깜지코인»에서 국고에 팔거나, 돈으로 낸 벌금을 깜지로 돌려받거나, 친구와 주고받아요.
          {isTeacher ? " 선생님이 임명한 대통령·알찬은행장도 «특별 권한 → 깜지 등록»에서 함께 등록하고 깜지벌금을 주고 보내기·가져오기·인출을 할 수 있어요(자기 것도 돼요). 우리 반에만 적용돼요." : ` 1장 값은 ${won(state.price)}이고, 값과 켜고 끄기는 선생님이 정해요.`}
        </p>
        {isTeacher && <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm text-slate-600">국고가 사 주는 1장 값
            <input className={`${field} block`} style={{ width: 160 }} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          {state.enabled && (
            <button type="button" className={plain} disabled={busy || p < 1 || p === state.price}
              onClick={() => run("settings", { enabled: true, price: p }, "깜지 값을 바꿨어요.", `깜지 1장 값을 ${won(p)}으로 바꿀까요?\n학생이 이미 가진 깜지도 이 값으로 팔려요.`)}>값 바꾸기</button>
          )}
          <button type="button" className={state.enabled ? plain : primary} disabled={busy || p < 1}
            onClick={() => (state.enabled
              ? run("settings", { enabled: false, price: state.price }, "깜지코인을 껐어요.", "깜지코인을 끌까요?\n학생이 가진 깜지는 그대로 남고, 다시 켤 때까지 쓸 수 없어요.")
              : run("settings", { enabled: true, price: p }, "깜지코인을 켰어요!", `우리 반에 깜지코인을 켤까요?\n깜지 1장을 국고가 ${won(p)}에 사 줘요.`))}>
            {state.enabled ? "끄기" : "우리 반에 켜기"}
          </button>
        </div>}
      </section>

      {state.enabled && (
        <section className={card}>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="tablist" aria-label="깜지 관리">
            {[["mine", "⛏️ 깜지 등록"], ["fine", `📥 깜지벌금${owing.length ? ` ${owing.length}명` : ""}`], ["move", "📤 보내기·가져오기"], ["cash", "🏧 깜지 인출"]].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`kkamji-tab-${id}`}
                className={`${tab === id ? primary : plain} whitespace-nowrap`} style={{ paddingLeft: 6, paddingRight: 6 }} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          {tab === "move" ? <KkamjiMove state={state} pupils={pupils} busy={busy} run={run} /> : <>
          <p className="mt-3 break-keep text-sm text-slate-600" data-testid="kkamji-tab-note">
            {tab === "mine"
              ? `종이 깜지를 걷은 장수를 적고 «등록»을 눌러 주세요.${papersOut ? " «인출» 표시가 있는 종이는 «깜지 인출»에서 «다시 넣기»로 받아요." : ""}`
              : tab === "cash" ? `«인출»을 먼저 누르고 종이 깜지를 돌려주세요. 앱 깜지가 그만큼 줄어요. 돌려줄 때 종이에 «인출» 표시를 해 두고, 그 종이를 다시 가져오면 «깜지 등록» 말고 여기서 «다시 넣기»를 눌러요(누가 가져와도 돼요). 지금 밖에 나간 종이 깜지 ${papersOut}장`
              : `장수를 적고 «벌금 주기»를 누르면 그 학생의 «깜지 제출»란에 떠요. 학생이 앱 깜지로 내면 저절로 줄어요. ${owing.length ? `지금 ${owing.length}명이 모두 ${owing.reduce((t, x) => t + state.due[x.id], 0)}장을 내야 해요.` : "지금은 낼 학생이 없어요."}`}
          </p>
          {students.length === 1 && <p className="mt-3 text-sm text-slate-500">학생이 없어요.</p>}
          {tab === "mine" ? students.map((st) => {
            const n = toInt(sheets[st.id] || "1");
            const have = state.wallets[st.id] || 0;
            const ok = n >= 1 && n <= 100;
            return (
              <div key={st.id} className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2" data-testid={`kkamji-row-${st.id}`}>
                <div className="min-w-0 flex-1 text-sm text-slate-700" style={{ minWidth: 120 }}>
                  <b className="text-base text-slate-900">{st.id === GOV ? "🏛️ 정부" : numberedStudentName(st)}</b>
                  <div className="text-slate-500">가진 깜지 {have}장 · 캔 깜지 {state.mined[st.id] || 0}장</div>
                  {isTeacher && state.selfMined[st.id] > 0 && <div className="font-bold text-amber-700">이 중 {state.selfMined[st.id]}장은 본인이 직접 등록</div>}
                  {(state.due[st.id] || 0) > 0 && <div className="font-bold text-indigo-700">낼 깜지 {state.due[st.id]}장</div>}
                </div>
                <input className={field} style={{ width: 64 }} inputMode="numeric" placeholder="1" aria-label={`${st.name} 깜지 장수`} value={sheets[st.id] || ""} onChange={(e) => setSheets({ ...sheets, [st.id]: e.target.value })} />
                <button type="button" className={primary} disabled={busy || !ok} onClick={() => run("mine", { targetId: st.id, sheets: n }, `${st.name} — 깜지 ${n}장 등록!`)}>⛏️ 등록</button>
                <button type="button" className={plain} disabled={busy || !ok || n > have || n > (state.mined[st.id] || 0)} onClick={() => run("mine", { targetId: st.id, sheets: -n }, "확인을 취소했어요.", `${st.name}의 깜지 ${n}장을 취소할까요?`)}>취소</button>
              </div>
            );
          }) : (
            // 깜지벌금·깜지 인출 = 한 학생 한 칸, 넓은 화면에서 3칸씩(2026-12-18 사용자 «한눈에 보이도록»)
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {(tab === "fine" ? pupils : students).map((st) => {
                const n = toInt(sheets[st.id] || "1");
                const have = state.wallets[st.id] || 0;
                const owe = state.due[st.id] || 0;
                const ok = n >= 1 && n <= 100;
                const hot = tab === "fine" && owe > 0;
                return (
                  <div key={st.id} className={`rounded-xl border p-2 ${hot ? "border-red-300 bg-red-50" : "border-slate-200 bg-white"}`} data-testid={`kkamji-row-${st.id}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <b className="min-w-0 truncate text-sm text-slate-900">{st.id === GOV ? "🏛️ 정부" : numberedStudentName(st)}</b>
                      <span className={`shrink-0 text-xs font-bold tabular-nums ${hot ? "text-red-700" : "text-slate-500"}`}>{tab === "fine" ? `낼 ${owe} · 가진 ${have}` : `가진 ${have}장`}</span>
                    </div>
                    <div className="mt-1.5 flex gap-1.5">
                      <input className={`${field} min-w-0`} style={{ width: 52, paddingLeft: 8, paddingRight: 8 }} inputMode="numeric" placeholder="1" aria-label={`${st.name} 깜지 장수`} value={sheets[st.id] || ""} onChange={(e) => setSheets({ ...sheets, [st.id]: e.target.value })} />
                      {tab === "fine" ? <>
                        <button type="button" className={`${primary} flex-1 whitespace-nowrap`} style={{ paddingLeft: 6, paddingRight: 6 }} disabled={busy || !ok} onClick={() => run("assign", { targetId: st.id, sheets: n }, `${st.name} — 깜지벌금 ${n}장을 줬어요.`, `${st.name}에게 깜지벌금 ${n}장을 줄까요?`)}>벌금 주기</button>
                        <button type="button" className={`${plain} flex-1 whitespace-nowrap`} style={{ paddingLeft: 6, paddingRight: 6 }} aria-label={`${st.name} 깜지벌금 줄이기`} disabled={busy || !ok || n > owe} onClick={() => run("assign", { targetId: st.id, sheets: -n }, "깜지벌금을 줄였어요.", `${st.name}의 깜지벌금을 ${n}장 줄일까요?`)}>줄이기</button>
                      </> : <>
                        <button type="button" className={`${primary} flex-1 whitespace-nowrap`} style={{ paddingLeft: 6, paddingRight: 6 }} disabled={busy || !ok || n > have} onClick={() => run("withdraw", { targetId: st.id, sheets: n }, `${st.name} — 종이 깜지 ${n}장을 돌려주세요.`, `${st.name}의 깜지 ${n}장을 인출할까요?\n앱 깜지가 ${n}장 줄어요. 처리된 뒤에 종이를 돌려주세요.`)}>🏧 인출</button>
                        <button type="button" className={`${plain} flex-1 whitespace-nowrap`} style={{ paddingLeft: 6, paddingRight: 6 }} disabled={busy || !ok || n > papersOut} onClick={() => run("deposit", { targetId: st.id, sheets: n }, `${st.name} — 깜지 ${n}장을 다시 넣었어요.`, `${st.name}의 종이 깜지 ${n}장을 받았나요?\n앱 깜지가 ${n}장 늘어요.`)}>다시 넣기</button>
                      </>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </>}
        </section>
      )}
    </div>
  );
}
