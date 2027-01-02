// src/components/MobileNav.js
// 하단 탭 — 폰·세로 태블릿(1024px 미만)

import React, { useCallback, memo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Home, Wallet, Landmark, Store, Menu, CheckCircle, Banknote, ListTodo, Users } from "lucide-react";
import { useMenuLocks } from "../contexts/MenuLocksContext";

// 탭 구성은 실사용 순서다(2026-11 최근 30일: 파킹통장·아이템·송금이 상위, 게시판 글은 30일 5건).
// 「커뮤니티」 탭(학습 게시판으로 감)을 은행으로 바꾸고, 나머지 화면은 «전체» 로 모두 닿게 한다(2027-01: 홈 → 할일, 메뉴 → 전체).
const tabs = [
  { id: "home", icon: ListTodo, label: "할일", path: "/dashboard/tasks" },
  { id: "assets", icon: Wallet, label: "자산", path: "/my-assets", menuId: "myAssets" },
  { id: "bank", icon: Landmark, label: "은행", path: "/banking", menuId: "banking" },
  { id: "shop", icon: Store, label: "상점", path: "/item-shop", menuId: "itemStore" },
];

// 🧑‍🏫 선생님 탭(2026-12-21) — 선생님은 자산·은행·상점을 거의 안 연다. 최근 60일 선생님이 한 일은
//    할일 승인 1,097건 · 돈 보내기/가져오기 508건이 압도적이라 그 둘을 한 번에 닿게 한다.
//    학생 목록은 비밀번호·계정 일로 수시로 연다. 나머지 관리 화면은 «메뉴» 맨 위에 있다.
const teacherTabs = [
  { id: "home", icon: Home, label: "홈", path: "/dashboard/tasks" },
  { id: "approvals", icon: CheckCircle, label: "할일 승인", path: "/admin/approvals" },
  { id: "money", icon: Banknote, label: "돈 보내기", path: "/admin/money-transfer" },
  { id: "students", icon: Users, label: "학생 목록", path: "/admin/students" },
];

const MobileNav = memo(function MobileNav({ onOpenMenu, isTeacher = false, isAdmin = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { lockedItemIds } = useMenuLocks();

  const isTabActive = useCallback(
    (tab) =>
      location.pathname === tab.path ||
      location.pathname.startsWith(tab.path + "/"),
    [location.pathname],
  );

  // 선생님이 잠근 메뉴는 탭에서도 뺀다(눌러도 홈으로 튕기기만 한다).
  const shown = isAdmin ? teacherTabs : tabs.filter(
    (t) => isTeacher || !t.menuId || !lockedItemIds.includes(t.menuId),
  );

  const tabClass =
    "flex-1 flex flex-col items-center justify-center gap-0.5 h-14 min-w-0";

  return (
    <nav
      aria-label="주요 메뉴"
      className="app-bottom-nav lg:hidden fixed bottom-0 left-0 right-0 border-t pb-safe z-40 bg-white border-slate-200"
    >
      <div className="flex items-stretch max-w-2xl mx-auto">
        {shown.map((tab) => {
          const active = isTabActive(tab);
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => navigate(tab.path)}
              aria-current={active ? "page" : undefined}
              className={tabClass}
              style={{ color: active ? "#4338ca" : "#475569" }}
            >
              <Icon size={22} strokeWidth={active ? 2.6 : 2} />
              <span className={`text-xs ${active ? "font-bold" : "font-medium"}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
        <button onClick={onOpenMenu} className={tabClass} style={{ color: "#475569" }}>
          <Menu size={22} strokeWidth={2} />
          <span className="text-xs font-medium">{isAdmin ? "메뉴" : "전체"}</span>
        </button>
      </div>
    </nav>
  );
});

export default MobileNav;
