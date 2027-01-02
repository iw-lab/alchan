import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, Loader2 } from "lucide-react";
import { menuItemById, menuTone, plainMenuLabel } from "../config/menuItems";

// ============================================
// 페이지 컨테이너
// ============================================
export const PageContainer = ({ children, className = "" }) => (
  <div className={`min-h-full w-full ${className}`}>{children}</div>
);

// ============================================
// 화면 제목 줄 — 어느 화면에서나 한 벌(2027-01). 높이 폰 48px · PC 56px, 한 줄.
//   [뒤로] [기능 색 바탕의 선 아이콘] 제목 20px … 오른쪽 단추는 둘까지, 넘치면 «더 보기».
//   제목·아이콘·색은 `menuId` 만 주면 옆 메뉴(config/menuItems.js)에서 그대로 온다 — 이름이 갈라지지 않는다.
//   actions: [{ label, icon, onClick 또는 to(링크), variant, disabled, loading, title, testId, badge }]  ·  action: 모양이 다른 것(노드)
// ============================================
const MAX_HEAD_ACTIONS = 2;

const HeadButton = ({ a }) => {
  const Icon = a.icon;
  const look = `pg-head__btn ${a.variant === "primary" || a.pressed ? "pg-head__btn--on" : ""} ${Icon ? "pg-head__btn--icon" : ""}`;
  // 다른 화면으로 가는 것은 진짜 링크 — 새 탭으로 열기·주소 복사가 된다
  if (a.to) {
    return (
      <Link to={a.to} title={a.title || a.label} aria-label={a.label} data-testid={a.testId} className={look}>
        {Icon && <Icon className="w-4 h-4" aria-hidden="true" />}
        <span className="pg-head__btn-text">{a.label}</span>
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={a.onClick}
      disabled={a.disabled || a.loading}
      title={a.title || a.label}
      aria-label={a.label}
      aria-pressed={a.pressed}
      data-testid={a.testId}
      className={look}
    >
      {a.loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="w-4 h-4" aria-hidden="true" /> : null}
      <span className="pg-head__btn-text">{a.label}</span>
    </button>
  );
};

const MoreMenu = ({ items }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="pg-head__btn" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        더 보기
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-[190px] rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          {items.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                disabled={a.disabled || a.loading}
                data-testid={a.testId}
                onClick={() => { setOpen(false); a.onClick?.(); }}
                className={`flex w-full min-h-[44px] items-center gap-2 rounded-lg px-3 text-left text-sm disabled:opacity-50 ${a.danger ? "text-rose-700 hover:bg-rose-50" : "text-slate-800 hover:bg-slate-50"}`}
              >
                {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                {a.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const PageHeader = ({
  menuId,
  title,
  subtitle,
  icon,
  tone,
  badge,
  action,
  actions = [],
  onBack,
  backLabel = "뒤로",
  backButton,
  className = "",
}) => {
  const item = menuId ? menuItemById(menuId) : null;
  const Icon = icon || item?.icon;
  const list = actions.filter(Boolean);
  // 넘치면 한 자리는 «더 보기»가 쓴다
  const shown = list.length > MAX_HEAD_ACTIONS ? list.slice(0, MAX_HEAD_ACTIONS - 1) : list;
  const rest = list.slice(shown.length);
  return (
    <div data-testid="page-head" className={`pg-head tone-${tone || menuTone(menuId)} ${className}`}>
      {backButton || (onBack && (
        <button type="button" onClick={onBack} aria-label={backLabel} title={backLabel} className="pg-head__btn pg-head__btn--back">
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>
      ))}
      {Icon && <span className="pg-head__mark" aria-hidden="true"><Icon className="w-5 h-5" /></span>}
      <h1 className="pg-head__name">{title || plainMenuLabel(item?.label)}</h1>
      {badge}
      {subtitle && <p className="pg-head__note">{subtitle}</p>}
      {(action || list.length > 0) && (
        <div className="pg-head__side">
          {action}
          {shown.map((a) => <HeadButton key={a.label} a={a} />)}
          {rest.length > 0 && <MoreMenu items={rest} />}
        </div>
      )}
    </div>
  );
};


// ============================================
// 로딩 상태 - 인라인 스피너 (2026-07-19 수정)
//   과거 null 스텁이라, Dashboard 등이 appLoading 토글마다 이 컴포넌트를 렌더할 때
//   중앙정렬 컨테이너 안에 아무것도 없어 '빈 회색 박스만 깜빡'였다. 스피너+메시지로 교체.
//   (앱 최초 로드는 index.html 스플래시가 담당하므로 중복 아님 — 이건 React 마운트 이후용.)
// ============================================
export const LoadingState = ({ message = "데이터를 불러오는 중..." }) => (
  <div className="flex flex-col items-center justify-center gap-3 py-12 text-slate-600">
    <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
    <p className="text-sm font-medium">{message}</p>
  </div>
);


// ============================================
// 빈 상태
// ============================================
export const EmptyState = ({ icon: Icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-16 text-center">
    {Icon && (
      <div className="w-16 h-16 rounded-full bg-white shadow-lg flex items-center justify-center mb-4 border border-cyan-900/30">
        <Icon className="w-8 h-8 text-slate-400" />
      </div>
    )}
    {title && (
      <h3 className="text-lg font-bold text-slate-600 mb-2">{title}</h3>
    )}
    {description && (
      <p className="text-slate-400 font-medium mb-6 max-w-md">{description}</p>
    )}
    {action}
  </div>
);


// ============================================
// 액션 버튼 - 새로운 디자인
// ============================================
export const ActionButton = ({
  children,
  icon: Icon,
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  onClick,
  className = "",
  title,
  ...rest // aria-expanded·data-testid 같은 것
}) => {
  const variants = {
    primary:
      "btn-gradient text-white",
    secondary: "btn-glass",
    outline:
      "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 hover:ring-indigo-400",
    "outline-green":
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300 hover:bg-emerald-100 hover:ring-emerald-500",
    "outline-red":
      "bg-rose-50 text-rose-700 ring-1 ring-rose-300 hover:bg-rose-100 hover:ring-rose-500",
    danger:
      "bg-rose-500 text-white hover:bg-rose-600",
    success:
      "bg-emerald-600 text-white hover:bg-emerald-700",
    ghost: "text-slate-600 hover:bg-white/60 hover:text-indigo-700",
    indigo: "bg-indigo-100 text-indigo-700 hover:bg-indigo-200",
  };

  const sizes = {
    sm: "px-4 py-2 text-sm",
    md: "px-5 py-2.5 text-sm",
    lg: "px-6 py-3 text-base",
  };

  return (
    <button
      {...rest}
      onClick={onClick}
      disabled={disabled || loading}
      title={title}
      className={`inline-flex items-center justify-center gap-2 font-bold rounded-xl transition-all duration-200 active:scale-95 whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : Icon ? (
        <Icon className="w-4 h-4" />
      ) : null}
      {children}
    </button>
  );
};


