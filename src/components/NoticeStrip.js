// 🔔 알림 줄 — 여러 알림 띠를 모든 폭에서 «알림 3개» 한 줄로 접는다. 누르면 그 화면에서만 펼쳐진다(2027-01).
//    학생이 못 하는 일이 생긴 알림(role=alert — 깜지벌금·재정 제한)이 들어 있으면 접힌 줄에도 «꼭 확인»을 붙인다.
//    띠마다 보일지 말지를 스스로 정하므로(저마다 읽는 값이 다르다), 몇 개인지는 그려진 것을 센다.
import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Bell, ChevronDown } from "lucide-react";

export default function NoticeStrip({ children }) {
  const { pathname } = useLocation();
  const [openPath, setOpenPath] = useState(null);
  const [found, setFound] = useState({ count: 0, must: false });
  const ref = useRef(null);
  const opened = openPath === pathname;

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const kids = Array.from(el.children);
      const next = { count: kids.length, must: kids.some((k) => k.getAttribute("role") === "alert") };
      setFound((p) => (p.count === next.count && p.must === next.must ? p : next));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { childList: true });
    return () => mo.disconnect();
  }, []);

  return (
    <>
      {found.count > 0 && (
        <button
          type="button"
          className={`app-banner-toggle${found.must ? " app-banner-toggle--must" : ""}`}
          data-testid="banner-unfold"
          aria-expanded={opened}
          onClick={() => setOpenPath(opened ? null : pathname)}
        >
          <Bell size={18} aria-hidden="true" />
          <span>알림 {found.count}개</span>
          {found.must && <span className="app-banner-must" data-testid="banner-must">꼭 확인</span>}
          <ChevronDown size={18} aria-hidden="true" className={`ml-auto transition-transform ${opened ? "rotate-180" : ""}`} />
        </button>
      )}
      <div ref={ref} className={`app-banner${opened ? "" : " app-banner--folded"}`} data-opened={opened ? "1" : undefined}>
        {children}
      </div>
    </>
  );
}

/** 알림 줄 한 칸 — 글 하나와 단추 하나 */
export function NoticeLine({ icon: Icon, text, label, onClick, onClose, closeLabel = "알림 닫기", testId, tone = "indigo" }) {
  return (
    <div role="status" data-testid={testId} className={`app-notice tone-${tone} flex items-center gap-2.5 px-3 py-2 sm:px-4`}>
      <span className="tone-icon shrink-0" aria-hidden="true"><Icon size={18} /></span>
      <p className="m-0 min-w-0 flex-1 break-keep text-sm leading-snug text-slate-800">{text}</p>
      <button type="button" onClick={onClick} className="shrink-0 min-h-[44px] whitespace-nowrap rounded-xl bg-slate-100 px-3 text-sm font-bold text-slate-900 hover:bg-slate-200">{label}</button>
      {onClose && <button type="button" onClick={onClose} aria-label={closeLabel} className="shrink-0 min-h-[44px] min-w-[44px] text-lg leading-none text-slate-600">×</button>}
    </div>
  );
}
