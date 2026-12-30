// 📢 개인정보 처리방침 변경 고지 — 처리방침 «변경 시 시행 7일 전부터 서비스 공지사항으로 고지»를 지키는 자리.
//    2026-12-30 사용자 «실명은 나만 보면 돼 · 처리방침에 넣어»: 담임 전용 실명 수집, 시행 2027-02-01(30일 넘게 앞서 고지).
//    로그인한 모든 사람(선생님·학생 — 학생도 처리방침 당사자)에게 · 시행 1주 뒤(2/8)까지만 · 닫으면 이 기기·계정에선 다시 안 뜬다.
//    읽기 0(서버 호출 없음). 다음 개정 때는 NOTICE 를 바꾸고 KEY 판(v)을 올린다.
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, X } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { NEXT_POLICY } from "../utils/policyVersion";

export const NOTICE = {
  version: NEXT_POLICY.version,
  untilMs: NEXT_POLICY.ms + 8 * 86400e3, // 시행 1주 뒤(KST 2/8 끝)가 지나면 저절로 안 보인다
};
const KEY = (uid) => `alchan_policy_notice_${NOTICE.version}:${uid}`;

export default function PolicyChangeNotice({ now = Date.now() }) {
  const { user, userDoc } = useAuth() || {};
  const uid = user?.uid || userDoc?.id;
  const [closed, setClosed] = useState(() => { try { return !!uid && localStorage.getItem(KEY(uid)) === "1"; } catch { return false; } });
  if (!uid || closed || now >= NOTICE.untilMs) return null;
  const close = () => { try { localStorage.setItem(KEY(uid), "1"); } catch { /* 저장 못 해도 이번엔 닫는다 */ } setClosed(true); };
  return (
    <div role="status" data-testid="policy-change-notice" className="flex gap-2 items-start rounded-xl border border-slate-200 bg-slate-50 text-slate-900 pl-3 py-2.5 sm:gap-3 sm:pl-3.5">
      <ShieldCheck size={20} className="shrink-0 mt-0.5 text-slate-600" />
      <div className="flex-1 min-w-0 text-sm leading-relaxed md:flex md:items-center md:gap-4">
        <div className="min-w-0 md:flex-1">
          <b>개인정보 처리방침이 2월 1일부터 바뀌어요.</b>{" "}
          보호자가 동의하면 학생 이름을 모을 수 있어요. 이름은 담임선생님만 보고, 친구에게는 번호와 별명만 보여요.
        </div>
        <div className="mt-2 flex gap-2 md:mt-0 md:shrink-0">
          <Link to="/privacy?v=next" onClick={close} className="min-h-[40px] px-3.5 rounded-lg bg-slate-800 text-white font-bold whitespace-nowrap flex items-center">자세히 보기</Link>
          <button type="button" onClick={close} className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold whitespace-nowrap">알겠어요</button>
        </div>
      </div>
      <button type="button" aria-label="안내 닫기" onClick={close} className="min-w-[40px] min-h-[40px] -mt-1.5 flex items-center justify-center text-slate-500 shrink-0"><X size={18} /></button>
    </div>
  );
}
