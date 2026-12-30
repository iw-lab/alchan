// 🔒 학생 실명 — 담임선생님 본인만 본다(2026-12-30 사용자 «실명은 나만 보면 돼»).
//   저장: teacherRosters/{선생님 uid} 한 문서. 규칙이 본인 말고는(학생·다른 선생님·앱 관리자 화면도) 막는다.
//   users 문서에는 절대 넣지 않는다 — 같은 반 학생이 읽고, 외부 학습앱·AI 로 나가는 길이 거기 있다.
//   기기에 저장하지 않는다(메모리만). 로그아웃·계정이 바뀌면 비운다.
//   ⚠️ 여기서 얻은 이름을 활동 기록·알림·다른 문서에 쓰지 말 것 — 화면에 그리기만 한다.
import { useSyncExternalStore } from "react";
import { db, collection, doc, getDoc, getDocs, query, where, deleteDoc, runTransaction, serverTimestamp } from "../firebase";
import { logger } from "../utils/logger";
import { isNextPolicyOn } from "../utils/policyVersion";
import { numberedStudentName } from "../utils/studentOrder";

const HIDE_KEY = "alchan_hide_real_names";
const readHidden = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };
const EMPTY = Object.freeze({});
// status: idle(안 읽음) · loading · ready · error
let state = { uid: null, names: EMPTY, status: "idle", hidden: readHidden() };
const subs = new Set();
// 칠판에 띄운 탭도 다른 탭에서 «숨기기»를 누르면 바로 따라간다
if (typeof window !== "undefined") window.addEventListener("storage", (e) => { if (e.key === HIDE_KEY || e.key === null) set({ hidden: readHidden() }); });
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

export const useRealNames = () => useSyncExternalStore(subscribe, () => state, () => state);
export const cleanRealName = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 20);
// 글자가 아닌 값은 버린다(화면이 .trim() 에서 죽지 않게)
const cleanNames = (raw) => Object.fromEntries(Object.entries(raw || {}).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, cleanRealName(v)]).filter(([, v]) => v));
const rosterRef = (uid) => doc(db, "teacherRosters", uid);
const idOf = (m) => (typeof m === "string" ? m : m?.id || m?.uid);

/** 보여 줄 실명. 없거나 숨김이면 "" */
export const realNameOf = (member, s = state) => (s.hidden ? "" : s.names[idOf(member)] || "");

/** 드롭다운용 «3번 빠른 다람쥐 (홍길동)» — 화면 전용 */
export const teacherStudentName = (member, s = state) => {
  const real = realNameOf(member, s);
  return numberedStudentName(member) + (real ? ` (${real})` : "");
};

export function setRealNamesHidden(hidden) {
  try { localStorage.setItem(HIDE_KEY, hidden ? "1" : "0"); } catch { /* 이번 화면에서만 적용된다 */ }
  set({ hidden });
}

export function clearRealNames() {
  if (state.uid || state.status !== "idle") set({ uid: null, names: EMPTY, status: "idle" });
}

/** 지운 학생의 이름을 이 화면에서도 바로 뺀다(서버 명단은 deleteAccounts 가 지운다). */
export function forgetRealNames(ids) {
  const gone = new Set(ids);
  if (Object.keys(state.names).some((id) => gone.has(id))) set({ names: Object.fromEntries(Object.entries(state.names).filter(([id]) => !gone.has(id))) });
}

/** 선생님이면 본인 명단을 읽는다(세션당 1번, 명단 창을 열 때는 force 로 새로). 학생이면 비운다. */
export async function loadRealNames(uid, isTeacher, now = Date.now(), force = false) {
  if (!uid || !isTeacher || !isNextPolicyOn(now)) { clearRealNames(); return; }
  if (state.uid === uid && !force) return;
  if (state.uid !== uid || state.status !== "ready") set({ uid, names: EMPTY, status: "loading" });
  try {
    const snap = await getDoc(rosterRef(uid));
    if (state.uid === uid) set({ names: snap.exists() ? cleanNames(snap.data().names) : EMPTY, status: "ready" });
  } catch (e) {
    logger.error("[realNames] 명단을 읽지 못함:", e);
    if (state.uid === uid) set({ names: EMPTY, status: "error" });
  }
}

/**
 * 고친 칸만 서버의 최신 명단에 얹는다 — 통째로 덮으면 다른 탭이 넣은 이름이 사라지고, 지운 학생 이름이 되살아난다.
 * @param {Record<string,string>} changes 고친 칸만 { 학생 uid: 이름("" = 지움) }
 * 지금 학급에 없는 학생(삭제·반 이동)의 이름은 빠진다. 기준은 화면 목록이 아니라 누른 순간의 서버 목록이다:
 * 오래 열어 둔 탭의 목록으로 거르면 새 학생 이름이 지워지고 지운 학생 이름이 되살아난다(교차검증 3계열).
 */
export async function saveRealNames(uid, classCode, changes) {
  const inClass = new Set((await getDocs(query(collection(db, "users"), where("classCode", "==", classCode)))).docs.map((d) => d.id));
  if (inClass.size === 0) throw new Error("학생 목록을 읽지 못해 저장하지 않음");
  const names = await runTransaction(db, async (tx) => {
    const snap = await tx.get(rosterRef(uid));
    const merged = cleanNames({ ...(snap.exists() ? snap.data().names : {}), ...changes });
    for (const id of Object.keys(merged)) if (!inClass.has(id)) delete merged[id];
    if (Object.keys(merged).length === 0) tx.delete(rosterRef(uid));
    else tx.set(rosterRef(uid), { classCode, names: merged, consentConfirmed: true, updatedAt: serverTimestamp() });
    return merged;
  });
  if (state.uid === uid) set({ names, status: "ready" }); // 저장 중 계정이 바뀌었으면 다음 사람 화면에 넣지 않는다
}

export async function deleteAllRealNames(uid) {
  await deleteDoc(rosterRef(uid));
  if (state.uid === uid) set({ names: EMPTY, status: "ready" });
}

/** 엑셀에서 붙여 넣은 «번호 이름» 줄 → { 번호: 이름 } */
export function parseRosterText(text) {
  const out = {};
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(/^\s*(\d{1,3})\s*(?:번|[.,)\t])?\s*(\D.*)$/);
    if (m && cleanRealName(m[2])) out[Number(m[1])] = cleanRealName(m[2]);
  }
  return out;
}
