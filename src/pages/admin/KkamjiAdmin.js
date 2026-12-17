// ⛏️ 깜지코인 — 선생님 화면. 켜고 끄기·1장 값 정하기·깜지 확인(채굴). 장부는 학급마다 따로다.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { getCurrencyUnit } from "../../utils/numberFormatter";
import { confirmDialog } from "../../utils/confirmDialog";
import { toast } from "../../utils/toast";
import { sortByStudentNumber, numberedStudentName } from "../../utils/studentOrder";
import { fetchKkamji, kkamjiAction } from "../../utils/kkamji";

const won = (n) => `${Number(n || 0).toLocaleString()}${getCurrencyUnit()}`;
const toInt = (v) => (/^\d+$/.test(String(v).replace(/,/g, "")) ? Number(String(v).replace(/,/g, "")) : 0);
const card = "rounded-2xl border border-slate-200 bg-white p-4";
const field = "min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-800";
const primary = "min-h-[44px] rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-50";
const plain = "min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50";

export default function KkamjiAdmin() {
  const { userDoc, allClassMembers } = useAuth();
  const classCode = userDoc?.classCode;
  const [state, setState] = useState(null);
  const [price, setPrice] = useState("");
  const [sheets, setSheets] = useState({}); // 학생별 입력 장수(비면 1)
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
    () => sortByStudentNumber((allClassMembers || []).filter((m) => !m.isAdmin && !m.isSuperAdmin && !m.isTeacher)),
    [allClassMembers],
  );

  const run = async (action, data, done, ask) => {
    if (busy) return;
    setBusy(true);
    try {
      if (ask && !(await confirmDialog(ask))) return;
      await kkamjiAction(action, data);
      toast.success(done);
      if (action === "mine") setSheets((v) => ({ ...v, [data.targetId]: "" }));
    } catch (e) {
      toast.error(e?.message || "처리하지 못했어요.");
    } finally {
      await load(); // 실패해도 다시 읽는다 — 답만 끊기고 서버는 처리했을 수 있다
      setBusy(false);
    }
  };

  if (!state) return <div className="p-4 text-sm text-slate-500">깜지코인을 불러오는 중…</div>;
  const p = toInt(price);

  return (
    <div className="grid gap-4 p-2" data-testid="kkamji-admin">
      <section className={card}>
        <h1 className="text-lg font-extrabold text-slate-900">⛏️ 깜지코인 <span className={state.enabled ? "text-emerald-700" : "text-slate-500"}>· {state.enabled ? "켜짐" : "꺼짐"}</span></h1>
        <p className="mt-1 break-keep text-sm text-slate-600">
          학생이 깜지를 가져오면 확인하고 «채굴»을 눌러 주세요. 깜지 1장이 깜지코인 1개가 돼요. 학생은 개인 상점의 «깜지코인» 칸에서 국고에 팔거나, 벌금을 내거나, 친구와 주고받아요. 우리 반에만 적용돼요.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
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
        </div>
      </section>

      {state.enabled && (
        <section className={card}>
          <h2 className="text-base font-bold text-slate-800">깜지 확인</h2>
          {students.length === 0 && <p className="mt-3 text-sm text-slate-500">학생이 없어요.</p>}
          {students.map((st) => {
            const n = toInt(sheets[st.id] || "1");
            const have = state.wallets[st.id] || 0;
            const ok = n >= 1 && n <= 100;
            return (
              <div key={st.id} className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2" data-testid={`kkamji-row-${st.id}`}>
                <div className="min-w-0 flex-1 text-sm text-slate-700" style={{ minWidth: 120 }}>
                  <b className="text-base text-slate-900">{numberedStudentName(st)}</b>
                  <div className="text-slate-500">가진 깜지 {have}장 · 캔 깜지 {state.mined[st.id] || 0}장</div>
                </div>
                <input className={field} style={{ width: 64 }} inputMode="numeric" placeholder="1" aria-label={`${st.name} 깜지 장수`} value={sheets[st.id] || ""} onChange={(e) => setSheets({ ...sheets, [st.id]: e.target.value })} />
                <button type="button" className={primary} disabled={busy || !ok} onClick={() => run("mine", { targetId: st.id, sheets: n }, `${st.name} — 깜지 ${n}장 채굴!`)}>⛏️ 채굴</button>
                <button type="button" className={plain} disabled={busy || !ok || n > have || n > (state.mined[st.id] || 0)} onClick={() => run("mine", { targetId: st.id, sheets: -n }, "확인을 취소했어요.", `${st.name}의 깜지 ${n}장을 취소할까요?`)}>취소</button>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
