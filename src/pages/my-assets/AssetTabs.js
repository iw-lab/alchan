// 나의 자산 세 묶음 탭(3-5) — `내 돈`·`목표`·`투자와 빚`.
//   ⚠️ 패널은 지우지 않고 `hidden` 으로만 가린다. 탭을 바꿀 때 카드가 다시 마운트되면
//      InsuranceCard·CreditGradeCard 처럼 마운트 때 읽는 카드가 Firestore 를 또 읽는다(읽기 증가 금지).
//   키보드: ←/→ 로 옆 탭, Home/End 로 처음·끝(WAI-ARIA tabs, 고르면 바로 바뀜).
import React, { useRef } from "react";
import { Wallet, Target, TrendingUp } from "lucide-react";

export const ASSET_TABS = [
  { id: "money", label: "내 돈", icon: Wallet },
  { id: "goals", label: "목표", icon: Target },
  { id: "invest", label: "투자와 빚", icon: TrendingUp },
];

export const DEFAULT_ASSET_TAB = "money";

const tabId = (id) => `asset-tab-${id}`;
const panelId = (id) => `asset-panel-${id}`;

export function AssetTabList({ active, onChange }) {
  const refs = useRef({});
  const move = (index) => {
    const next = ASSET_TABS[(index + ASSET_TABS.length) % ASSET_TABS.length];
    onChange(next.id);
    refs.current[next.id]?.focus();
  };
  const onKeyDown = (e, index) => {
    if (e.key === "ArrowRight") { e.preventDefault(); move(index + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); move(index - 1); }
    else if (e.key === "Home") { e.preventDefault(); move(0); }
    else if (e.key === "End") { e.preventDefault(); move(ASSET_TABS.length - 1); }
  };
  return (
    <div role="tablist" aria-label="나의 자산 묶음" className="tone-tint tone-green mb-4 grid grid-cols-3 gap-1 rounded-2xl p-1">
      {ASSET_TABS.map((t, i) => {
        const on = t.id === active;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            ref={(el) => { refs.current[t.id] = el; }}
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={on}
            aria-controls={panelId(t.id)}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[15px] font-bold transition-colors ${
              on ? "bg-white text-slate-900 shadow-sm" : "text-slate-700 hover:bg-white/60"
            }`}
          >
            <Icon size={18} aria-hidden="true" style={on ? { color: "var(--tone)" } : undefined} />
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export function AssetTabPanel({ id, active, children }) {
  return (
    <div role="tabpanel" id={panelId(id)} aria-labelledby={tabId(id)} hidden={id !== active} data-testid={panelId(id)}>
      {children}
    </div>
  );
}
