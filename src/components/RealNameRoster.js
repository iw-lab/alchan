// 실명 명단 — 선생님만 보는 이름을 번호 순으로 적는다. 엑셀의 «번호·이름» 두 칸을 그대로 붙여 넣을 수 있다.
import React, { useEffect, useState } from "react";
import { Modal, Button, Alert } from "./ui/index";
import StudentNo from "./ui/StudentNo";
import { plainStudentName, sortByStudentNumber, studentNumberOf } from "../utils/studentOrder";
import { deleteAllRealNames, loadRealNames, parseRosterText, saveRealNames, setRealNamesHidden, useRealNames } from "../services/realNames";
import { isNextPolicyOn, NEXT_POLICY } from "../utils/policyVersion";
import { logger } from "../utils/logger";
import { toast } from "../utils/toast";

export default function RealNameRoster({ students, uid, classCode, onClose, now = Date.now() }) {
  const roster = useRealNames();
  const [at] = useState(() => now); // 창을 연 시각
  const open = isNextPolicyOn(at);
  const [changes, setChanges] = useState({}); // 고친 칸만 { 학생 uid: 이름 }
  const [paste, setPaste] = useState("");
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const list = sortByStudentNumber(students);
  const names = { ...roster.names, ...changes };
  const ready = roster.status === "ready" && list.length > 0;
  // 열 때마다 새로 읽는다 — 다른 기기에서 고쳤거나, 아까 못 읽었거나, 켜 둔 채 시행일이 지난 경우
  useEffect(() => { if (open) loadRealNames(uid, true, at, true); }, [open, uid, at]);
  const hasAny = list.some((s) => (names[s.id] || "").trim());

  const fill = () => {
    const byNo = parseRosterText(paste);
    const next = { ...changes };
    let n = 0;
    for (const s of list) { const v = byNo[studentNumberOf(s)]; if (v) { next[s.id] = v; n++; } }
    if (!n) { toast.error("번호가 맞는 학생이 없어요. «1 홍길동»처럼 한 줄에 한 명씩 넣어 주세요."); return; }
    setChanges(next); setPaste("");
    toast.info(`${n}명을 채웠어요. 확인하고 저장을 눌러 주세요.`);
  };
  const run = async (work, done) => {
    setSaving(true);
    try {
      await work();
      toast.success(done);
      onClose();
    } catch (e) {
      logger.error("[RealNameRoster] 저장 실패:", e);
      toast.error("저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    } finally { setSaving(false); }
  };
  const save = () => run(() => saveRealNames(uid, classCode, changes), "저장했어요. 선생님에게만 보여요.");
  const wipe = () => run(() => deleteAllRealNames(uid), "실명을 모두 지웠어요.");

  return (
    <Modal isOpen onClose={onClose} title="실명 명단 (선생님만)" size="lg"
      footer={open ? (<>
        <Button variant="secondary" onClick={onClose}>취소</Button>
        <Button onClick={save} loading={saving} disabled={!ready || saving || roster.hidden || (hasAny && !consent)}>저장</Button>
      </>) : <Button onClick={onClose}>확인</Button>}>
      {!open ? (
        <Alert variant="info" title={`${NEXT_POLICY.label}부터 쓸 수 있어요`}>
          실명을 모은다는 새 개인정보처리방침이 그날 시작돼요. 새 학부모 동의서를 받은 뒤 넣어 주세요.
        </Alert>
      ) : !ready ? (
        <div className="text-slate-600">
          {roster.status === "error" ? "명단을 불러오지 못했어요. 창을 닫았다가 다시 열어 주세요." : list.length === 0 && roster.status === "ready" ? "아직 학생이 없어요. 학생을 먼저 추가해 주세요." : "명단을 불러오는 중이에요."}
          {roster.status === "ready" && Object.keys(roster.names).length > 0 && (
            <Button size="sm" variant="danger" className="mt-3" onClick={wipe} loading={saving}>남아 있는 실명 모두 지우기</Button>
          )}
        </div>
      ) : (
        <fieldset disabled={saving} className="space-y-4 border-0 p-0 m-0 min-w-0">
          <Alert variant="info">
            이 이름은 <b>선생님 계정에서만</b> 보여요. 학생 화면에는 번호와 별명만 나오고, 학습앱이나 AI 에도 보내지 않아요.
          </Alert>
          <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-800">
            <input type="checkbox" className="h-5 w-5" checked={roster.hidden} onChange={(e) => setRealNamesHidden(e.target.checked)} />
            이 기기에서는 실명 숨기기 (전자칠판에 띄울 때)
          </label>
          {roster.hidden ? <p className="text-slate-600">실명을 숨겨 두었어요. 위의 표시를 풀면 명단을 고칠 수 있어요.</p> : (<>
          <div>
            <label htmlFor="roster-paste" className="block text-sm font-semibold text-slate-700 mb-1">엑셀에서 «번호·이름»을 복사해 붙여 넣기</label>
            <textarea id="roster-paste" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"1  홍길동\n2  김알찬"}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-900" />
            <Button size="sm" variant="secondary" onClick={fill} disabled={!paste.trim()}>번호에 맞춰 채우기</Button>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 list-none p-0 m-0">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                <StudentNo member={s} />
                <input type="text" autoComplete="off" maxLength={20} aria-label={`${studentNumberOf(s) ?? ""}번 실명`}
                  value={names[s.id] || ""} placeholder={plainStudentName(s)}
                  onChange={(e) => setChanges({ ...changes, [s.id]: e.target.value })}
                  className="min-w-0 flex-1 min-h-[44px] px-3 border border-slate-300 rounded-xl text-slate-900" />
              </li>
            ))}
          </ul>
          <label className="flex min-h-[44px] items-start gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-xl p-3">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>이름을 적은 학생은 모두 <b>이름 수집에 동의한 학부모 동의서</b>를 받았어요. 동의하지 않은 학생은 비워 두었어요.</span>
          </label>
          {Object.keys(roster.names).length > 0 && (
            <Button size="sm" variant="danger" onClick={wipe} loading={saving}>실명 모두 지우기</Button>
          )}
          </>)}
        </fieldset>
      )}
    </Modal>
  );
}
