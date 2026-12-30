// src/components/AlchanSidebar.js
// 알찬 UI 사이드바 컴포넌트 - 새로운 슬레이트 기반 디자인

import { getCurrencyUnit } from "../utils/numberFormatter";
import { orderTeacherItems } from "../utils/teacherMenuOrder";
import React, { useState, useEffect, useCallback, useMemo, memo } from "react";
import AvatarHeaderWidget from "./AvatarHeaderWidget";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useMenuLocks } from "../contexts/MenuLocksContext";
import { isCompactViewport } from "../utils/viewport";
import { getIsIdle } from "../utils/idleManager";
import { startBackgroundPoll } from "../utils/backgroundPoll";
import { db as firebaseDb } from "../firebase";
import {
  collection as fbCollection,
  query as fbQuery,
  where as fbWhere,
  getDocs,
  getCountFromServer,
  orderBy as fbOrderBy,
  limit as fbLimit,
  Timestamp as fbTimestamp,
} from "firebase/firestore";
import {
  X,
  ChevronDown,
  Wallet,
  Target,
  Package,
  TrendingUp,
  Landmark,
  FileText,
  ShoppingBag,
  Building2,
  Music,
  Settings,
  Users,
  Banknote,
  Scale,
  Shield,
  LogOut,
  Boxes,
  Store,
  Hammer,
  BarChart3,
  BookOpen,
  LayoutDashboard,
  CheckCircle,
  Zap,
  Sparkles,
  Globe,
  MessageSquare,
  Activity,
  Compass,
  Briefcase,
  ReceiptText,
} from "lucide-react";
import { getEffectiveJobIds,
  taskApproverScope,
  toJobIdArray,
} from "../utils/jobPermissions";
import {
  getLearningAppItems,
  loadLearningAppItems,
  LEARNING_APPS_CHANGED,
} from "../services/learningAppRegistry";
import {
  LEARNING_SITES_CATEGORY_ID,
  DEFAULT_APP_OWNER,
} from "../config/learningApps";
import globalCacheService from "../services/globalCacheService";
import useAppointedJobTitle from "../hooks/useAppointedJobTitle";
import { KKAMJI_MANAGER_TITLES, TAX_CHIEF_TITLES } from "../utils/jobPermissions";
import useKkamji from "../hooks/useKkamji";
import { fetchUnreadBoardCount, WALL_SEEN_EVENT } from "../pages/personal-board/wallUnread";
import { toast } from "../utils/toast";
import { launchLearningApp } from "../services/appLaunch";

// ============================================
// 앱 아이콘 컴포넌트 (export하여 다른 곳에서도 사용)
// ============================================
const AppIcon = ({ className, style }) => (
  <svg
    className={className}
    style={style}
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <defs>
      <linearGradient
        id="iconGradient"
        x1="0"
        y1="0"
        x2="100"
        y2="100"
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stopColor="#7C3AED" />
        <stop offset="100%" stopColor="#4F46E5" />
      </linearGradient>
      <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="3" result="coloredBlur" />
        <feMerge>
          <feMergeNode in="coloredBlur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
    <rect
      x="5"
      y="5"
      width="90"
      height="90"
      rx="22"
      fill="url(#iconGradient)"
    />
    <path
      d="M28 52 L42 66 L72 36"
      stroke="white"
      strokeWidth="10"
      strokeLinecap="round"
      strokeLinejoin="round"
      filter="url(#glow)"
    />
    <path
      d="M75 25 L77 30 L82 30 L78 34 L79 39 L75 36 L71 39 L72 34 L68 30 L73 30 Z"
      fill="#FFD700"
      stroke="#B45309"
      strokeWidth="1"
    />
  </svg>
);

// 메뉴 구조 정의
export const ALCHAN_MENU_ITEMS = [
  // Main - 메인
  {
    id: "todayTasks",
    label: "알찬 오늘의 할일",
    icon: LayoutDashboard,
    path: "/dashboard/tasks",
    category: "main",
  },
  {
    id: "myAssets",
    label: "알찬 나의 자산",
    icon: Wallet,
    path: "/my-assets",
    category: "main",
  },
  {
    id: "couponGoal",
    label: "알찬 쿠폰 목표",
    icon: Target,
    path: "/coupon-goal",
    category: "main",
  },

  // 게임 카테고리(오목·타자연습·체스)는 2026-08-03 제거 — 경제 교육 본질에 집중.

  // Items Category - 아이템
  {
    id: "itemsCategory",
    label: "알찬 아이템",
    icon: Package,
    isCategory: true,
    category: "economy",
  },
  {
    id: "myItems",
    label: "내 아이템",
    icon: Boxes,
    path: "/my-items",
    parentId: "itemsCategory",
  },
  {
    id: "itemStore",
    label: "아이템 상점",
    icon: Store,
    path: "/item-shop",
    parentId: "itemsCategory",
  },
  {
    id: "personalShop",
    label: "개인 상점",
    icon: ShoppingBag,
    path: "/personal-shop",
    parentId: "itemsCategory",
  },
  {
    id: "groupPurchase",
    label: "함께구매",
    icon: Users,
    path: "/group-purchase",
    parentId: "itemsCategory",
  },
  {
    id: "avatarShop",
    label: "아바타 상점",
    icon: Sparkles,
    path: "/avatar-shop",
    parentId: "itemsCategory",
  },

  // Finance Category - 금융
  {
    id: "financeCategory",
    label: "알찬 금융",
    icon: TrendingUp,
    isCategory: true,
    category: "economy",
  },
  {
    id: "banking",
    label: "은행",
    icon: Banknote,
    path: "/banking",
    parentId: "financeCategory",
  },
  {
    id: "stockTrading",
    label: "주식 거래소",
    icon: BarChart3,
    path: "/stock-trading",
    parentId: "financeCategory",
  },
  {
    id: "auction",
    label: "경매장",
    icon: Hammer,
    path: "/auction",
    parentId: "financeCategory",
  },
  {
    id: "realEstate",
    label: "부동산",
    icon: Building2,
    path: "/real-estate",
    parentId: "financeCategory",
  },
  // ⛏️ 깜지코인 — 선생님이 켠 학급에서만 보인다(개인 상점의 «깜지코인» 탭과 같은 화면)
  {
    id: "kkamjiMarket",
    label: "깜지코인",
    icon: Hammer,
    path: "/kkamji",
    parentId: "financeCategory",
    kkamjiOnly: true,
  },

  // Public Category - 공공기관
  {
    id: "publicCategory",
    label: "알찬 공공기관",
    icon: Landmark,
    isCategory: true,
    category: "society",
  },
  {
    id: "organizationChart",
    label: "대통령실",
    icon: Building2,
    path: "/organization-chart",
    parentId: "publicCategory",
  },
  {
    id: "nationalAssembly",
    label: "국회",
    icon: Users,
    path: "/national-assembly",
    parentId: "publicCategory",
  },
  {
    id: "court",
    label: "법원",
    icon: Scale,
    path: "/court",
    parentId: "publicCategory",
  },
  {
    id: "policeStation",
    label: "경찰서",
    icon: Shield,
    path: "/police",
    parentId: "publicCategory",
  },
  {
    id: "nationalTax",
    label: "국세청",
    icon: Banknote,
    path: "/national-tax",
    parentId: "publicCategory",
  },

  // Board Category - 게시판
  {
    id: "boardCategory",
    label: "알찬 게시판",
    icon: FileText,
    isCategory: true,
    category: "community",
  },
  // 담벼락·음악 신청을 맨 위에, 선생님이 만든 학습 게시판들은 그 아래(생성순)로 렌더.
  {
    id: "personalBoard",
    label: "담벼락",
    icon: MessageSquare,
    path: "/personal-board",
    parentId: "boardCategory",
  },
  {
    id: "musicRequest",
    label: "음악 신청",
    icon: Music,
    path: "/learning-board/music-request",
    parentId: "boardCategory",
  },
  {
    id: "learningBoard",
    label: "학습 게시판",
    icon: BookOpen,
    path: "/learning-board",
    parentId: "boardCategory",
  },

  // Learning Sites Category — 학습 사이트(외부 링크)
  // 🧩 2026-08-17: 개별 앱 10개가 여기 하드코딩돼 있었다(추가·수정 = 코드 배포).
  //    이제 Firestore `platformApps/_registry` 문서 하나에서 온다 —
  //    목록은 src/services/learningAppRegistry.js, 폴백/검증은 src/config/learningApps.js.
  //    카테고리 항목만 여기 남는다(구조는 코드, 내용은 데이터).
  {
    id: "learningSitesCategory",
    label: "학습 사이트",
    icon: Globe,
    isCategory: true,
    category: "community",
  },

  // 위임 기능 카테고리 (위임된 학생 또는 대통령 직업 학생에게 표시)
  {
    id: "delegationCategory",
    label: "특별 권한",
    icon: Shield,
    isCategory: true,
    category: "delegation",
    delegatedOnly: "any",
  },
  {
    id: "delegatedTaskApproval",
    label: "할일 승인",
    icon: CheckCircle,
    path: "/admin/approvals",
    parentId: "delegationCategory",
    delegatedOnly: "taskApproval",
  },
  {
    id: "delegatedMoneyTransfer",
    label: "돈 보내기/가져오기",
    icon: Banknote,
    path: "/admin/money-transfer",
    parentId: "delegationCategory",
    delegatedOnly: "moneyTransfer",
  },
  {
    id: "delegatedCouponTransfer",
    label: "쿠폰 보내기/가져오기",
    icon: Target,
    path: "/admin/coupon-transfer",
    parentId: "delegationCategory",
    delegatedOnly: "couponTransfer",
  },
  // 💼 교사가 임명한 대통령도 일반 직업 신청을 허가·거절(2026-12-01 · 서버 jobApprovalPower.js 가 다시 판정)
  {
    id: "delegatedJobApprovals",
    label: "직업 승인",
    icon: Briefcase,
    path: "/admin/job-approvals",
    parentId: "delegationCategory",
    delegatedOnly: "jobApproval",
  },
  // 🧾 교사가 임명한 국세청장도 세금정산(2026-11-17 · 서버 taxSettlementService requireSettler 가 다시 판정)
  {
    id: "delegatedTaxSettlement",
    label: "세금정산",
    icon: ReceiptText,
    path: "/admin/tax-settlement",
    parentId: "delegationCategory",
    delegatedOnly: "taxSettlement",
  },
  // ⛏️ 교사가 임명한 대통령·알찬은행장도 깜지를 확인(2026-12-17 · 서버 kkamjiService 가 다시 판정)
  {
    id: "delegatedKkamji",
    label: "깜지 등록",
    icon: Hammer,
    path: "/admin/kkamji",
    parentId: "delegationCategory",
    delegatedOnly: "kkamji",
    kkamjiOnly: true,
  },

  // Admin Category - 관리자
  {
    id: "adminCategory",
    label: "알찬 관리자",
    icon: Settings,
    isCategory: true,
    category: "admin",
    adminOnly: true,
  },
  // 🏛️ 알찬광장 — 선생님들끼리 쓰는 공간이라 '알찬 관리자' 묶음 맨 위에 둔다.
  //    학생에게는 adminOnly 로 보이지 않고, 데이터도 rules 가 잠근다(두 겹).
  {
    id: "alchanPlaza",
    label: "알찬광장",
    icon: MessageSquare,
    path: "/plaza",
    parentId: "adminCategory",
    adminOnly: true,
  },
  // 🧭 처음 쓰는 선생님용 — 무엇을 어떤 순서로 하는지 한 화면에.
  {
    id: "teacherGuide",
    label: "시작 가이드",
    icon: Compass,
    path: "/admin/guide",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "taskApprovals",
    label: "할일 승인",
    icon: CheckCircle,
    path: "/admin/approvals",
    parentId: "adminCategory",
    adminOnly: true,
  },
  // 직업 신청 승인은 할일 승인 안의 탭이었다 — 성격이 달라(보상 지급 ↔ 직업 부여) 메뉴를 나눴다.
  {
    id: "jobApprovals",
    label: "직업 승인",
    icon: Briefcase,
    path: "/admin/job-approvals",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "permissionManager",
    label: "권한 위임",
    icon: Shield,
    path: "/admin/permissions",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "adminSettings",
    label: "관리자 설정",
    icon: Settings,
    path: "/admin/app-settings",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "studentManagement",
    label: "학생 목록",
    icon: Users,
    path: "/admin/students",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "moneyTransfer",
    label: "돈 보내기/가져오기",
    icon: Banknote,
    path: "/admin/money-transfer",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "couponTransfer",
    label: "쿠폰 보내기/가져오기",
    icon: Target,
    path: "/admin/coupon-transfer",
    parentId: "adminCategory",
    adminOnly: true,
  },
  // 🧾 세금정산(2026-11-17) — 주간 정산표 사진을 읽어 학생별 벌금·상금·쿠폰을 한 번에.
  {
    id: "taxSettlement",
    label: "세금정산",
    icon: ReceiptText,
    path: "/admin/tax-settlement",
    parentId: "adminCategory",
    adminOnly: true,
  },
  // ⛏️ 깜지코인(2026-12-17) — 깜지 확인(채굴)·1장 값·학급별 켜고 끄기.
  {
    id: "kkamji",
    label: "깜지코인",
    icon: Hammer,
    path: "/admin/kkamji",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "activityLog",
    label: "데이터베이스",
    icon: FileText,
    path: "/admin/activity-log",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "learningApps",
    label: "학습앱 현황",
    icon: Activity,
    path: "/admin/learning-apps",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "economicEvents",
    label: "경제 이벤트",
    icon: Zap,
    path: "/admin/economic-events",
    parentId: "adminCategory",
    adminOnly: true,
  },
  {
    id: "economyReport",
    label: "학급 경제 리포트",
    icon: BarChart3,
    path: "/admin/economy-report",
    parentId: "adminCategory",
    adminOnly: true,
  },

  // 🔥 SuperAdmin Category - 앱 관리자 전용 (isSuperAdmin만 접근 가능)
  {
    id: "superAdminCategory",
    label: "앱 관리자",
    icon: Shield,
    isCategory: true,
    category: "superadmin",
    superAdminOnly: true,
  },
  {
    id: "superAdminDashboard",
    label: "앱 관리 대시보드",
    icon: Shield,
    path: "/super-admin",
    parentId: "superAdminCategory",
    superAdminOnly: true,
  },
];

// 카테고리 라벨
const CATEGORY_LABELS = {
  main: "메인",
  economy: "경제",
  society: "사회",
  community: "커뮤니티",
  delegation: "위임 기능",
  admin: "관리",
  superadmin: "앱 관리",
};

// 메뉴 색 — 본문 카드와 같은 이름표(index.css .tone-*). 글자를 못 읽어도 색·그림으로 찾는다.
const MENU_TONES = {
  green: ["financeCategory", "moneyTransfer", "delegatedMoneyTransfer", "banking", "myAssets"],
  pink: ["couponTransfer", "delegatedCouponTransfer", "boardCategory", "couponGoal", "alchanPlaza"],
  amber: ["itemsCategory", "kkamji", "delegatedKkamji", "studentManagement", "economicEvents"],
  sky: ["publicCategory", "jobApprovals", "delegatedJobApprovals", "learningApps", "taxSettlement", "delegatedTaxSettlement"],
  violet: ["learningSitesCategory", "economyReport", "permissionManager", "teacherGuide"],
  slate: ["adminSettings", "adminCategory", "activityLog", "superAdminCategory", "superAdminDashboard"],
};
const TONE_OF = Object.fromEntries(Object.entries(MENU_TONES).flatMap(([t, ids]) => ids.map((id) => [id, t])));
const toneClass = (id) => `tone-${TONE_OF[id] || "indigo"}`;

// ============================================
// 메뉴 섹션 컴포넌트
// ============================================
const MenuSection = memo(({ title, children }) => (
  <div className="mb-2">
    <h3 className="px-4 py-1 text-xs font-bold uppercase tracking-wider mb-1" style={{ color: '#4338ca' }}>
      {title}
    </h3>
    <ul className="space-y-0.5">{children}</ul>
  </div>
));

// ============================================
// 메뉴 아이템 컴포넌트
// ============================================
const MenuItem = memo(({ id, icon: Icon, label, active, hasSubmenu, onClick, badgeCount = 0 }) => (
  <li>
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl transition-colors duration-200 group`}
      style={active ? {
        background: 'var(--accent)',
        color: '#fff',
        fontWeight: 700,
        border: '1px solid transparent',
      } : {
        color: 'var(--text-secondary)',
        border: '1px solid transparent',
      }}
    >
      <div className="flex items-center gap-3">
        <span className={`tone-icon ${toneClass(id)}`} aria-hidden="true"><Icon className="w-[17px] h-[17px]" /></span>
        <span className="text-sm">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        {badgeCount > 0 && (
          <span
            className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 text-[11.5px] font-bold rounded-full"
            style={{ background: '#ef4444', color: '#fff', lineHeight: 1 }}
            aria-label={`${badgeCount}건의 새로운 알림`}
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
        {hasSubmenu && <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
      </div>
    </button>
  </li>
));

// ============================================
// 서브메뉴 아이템 컴포넌트
// ============================================
const SubMenuItem = memo(({ icon: Icon, label, active, onClick, badgeCount = 0 }) => (
  <div className="w-full flex items-center">
  <button
    onClick={onClick}
    className="flex-1 min-w-0 flex items-center gap-3 px-4 py-2 text-sm font-medium rounded-lg transition-colors"
    style={active ? {
      color: 'var(--accent)',
      background: 'var(--accent-light)',
    } : {
      color: 'var(--text-secondary)',
    }}
  >
    <Icon className="w-3.5 h-3.5 shrink-0" />
    <span className="flex-1 text-left truncate">{label}</span>
    {badgeCount > 0 && (
      <span
        className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 text-[11.5px] font-bold rounded-full"
        style={{ background: '#ef4444', color: '#fff', lineHeight: 1 }}
        aria-label={`${badgeCount}건의 새로운 알림`}
      >
        {badgeCount > 99 ? '99+' : badgeCount}
      </span>
    )}
  </button>
  </div>
));

// ============================================
// 카테고리 컴포넌트
// ============================================
const CategoryItem = ({
  category,
  children,
  isExpanded,
  onToggle,
  onOpen,
  hasActiveChild,
  flat = false,
}) => {
  const Icon = category.icon;

  return (
    <div className="mb-1">
      <button
        onClick={() => { if (!flat) onToggle(); onOpen?.(); }}      // onOpen: 헤더를 누르면 본문 화면(예: 학습 사이트 갤러리)을 연다. flat 이면 펼침 없이 이동만
        className="w-full flex items-center gap-3 px-3 py-1.5 rounded-xl text-sm font-medium transition-colors duration-200 group"
        style={hasActiveChild ? {
          background: 'var(--accent-bg)',
          color: 'var(--accent)',
          border: '1px solid transparent',
        } : {
          color: 'var(--text-secondary)',
          border: '1px solid transparent',
        }}
      >
        <span className={`tone-icon ${toneClass(category.id)}`} aria-hidden="true"><Icon className="w-[17px] h-[17px]" /></span>
        <span className="flex-1 text-left">{category.label}</span>
        {!flat && (
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-300 opacity-50 flex-shrink-0 ${
              isExpanded ? "rotate-180" : ""
            }`}
          />
        )}
      </button>
      {flat ? null : (<>
      {/* ⚠️ [2026-07-25] 펼침 높이 상한을 max-h-96(384px)로 두면 하위 항목이 8개를 넘는 순간
          9번째부터 overflow-hidden에 잘려 화면에서 사라진다(DOM엔 있어서 더 찾기 어려웠음).
          학습 사이트가 9개가 되며 "수학성 수호자"가 안 보이던 원인. 항목이 늘어도 잘리지 않도록
          충분히 큰 상한으로 바꾼다(트랜지션 유지를 위해 max-h-none 대신 큰 고정값). */}
      <div
        className={`overflow-hidden transition-all duration-300 ${
          isExpanded ? "max-h-[3000px] opacity-100" : "max-h-0 opacity-0"
        }`}
      >
        <div className="pl-4 mt-2 space-y-1 ml-4" style={{ borderLeft: '2px solid var(--border-primary)' }}>
          {children}
        </div>
      </div>
      </>)}
    </div>
  );
};

// ============================================
// 메인 사이드바 컴포넌트
// ============================================
export default function AlchanSidebar({
  isOpen,
  onClose,
  isCollapsed = false,
  onExpand,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { userDoc, logout } = useAuth();


  const [expandedCategories, setExpandedCategories] = useState({});
  const [isMobile, setIsMobile] = useState(isCompactViewport);
  const [learningBoards, setLearningBoards] = useState([]);

  useEffect(() => {
    let timeoutId;
    const handleResize = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => setIsMobile(isCompactViewport()), 150);
    };
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      clearTimeout(timeoutId);
    };
  }, []);

  const toggleCategory = useCallback((categoryId) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  }, []);

  const isActive = useCallback(
    (path) => {
      if (!path) return false;
      return (
        location.pathname === path || location.pathname.startsWith(`${path}/`)
      );
    },
    [location.pathname],
  );

  const hasActiveChild = useCallback(
    (categoryId) => {
      return ALCHAN_MENU_ITEMS.some(
        (item) => item.parentId === categoryId && isActive(item.path),
      );
    },
    [isActive],
  );

  const handleItemClick = useCallback(
    (item) => {
      // 외부 학습 사이트: 새 탭으로 이동(내부 라우팅과 분리, opener 격리).
      // 🚪 이관된 앱은 **토큰과 함께** 연다 — `launchLearningApp` 이 그 분기를 안다.
      //    ⚠️ `await` 하지 않는다. 기다리면 이 핸들러가 사용자 제스처 태스크를 벗어나고,
      //       그 뒤의 `window.open` 은 Chrome 이 차단한다(2026-08-22 실측 — 6초 지연에서
      //       실제로 막혔다). 다리 함수는 **첫 줄에서 동기로** 탭을 연다.
      if (item.externalUrl) {
        void launchLearningApp(item);
        if (isMobile) onClose?.();
        return;
      }
      if (item.path) {
        navigate(item.path);
        if (isMobile) onClose?.();
      }
    },
    [navigate, isMobile, onClose],
  );

  const handleLogout = useCallback(async () => {
    try {
      if (logout) {
        await logout();
        navigate("/login");
      }
    } catch {
      navigate("/login");
    }
  }, [logout, navigate]);

  const isAdmin = userDoc?.isAdmin || userDoc?.isSuperAdmin;
  const isSuperAdmin = userDoc?.isSuperAdmin;

  // 대통령 직업 체크 (학생만) — 대통령은 교사 지정 직업(appointedJobIds)에서만 인정.
  // 화면 표시용이며 실제 권한은 서버(functions)가 재검증한다.
  const [isPresident, setIsPresident] = useState(false);
  // 🏛️ 직업으로 할일을 승인하는 학생(국무총리 · 국무총리 직업이 없는 학급은 대통령)
  const [isTaskApprover, setIsTaskApprover] = useState(false);
  // ⚡ userDoc은 매 onSnapshot마다 새 객체(cash/xp 등 아무 필드 churn)이므로 deps에 통째로 넣으면
  //   아래 jobs getDocs가 매 상호작용마다 재실행(읽기폭주). 직업 id(appointedJobIds+selectedJobIds)가
  //   실제로 바뀔 때만 재계산되도록 join 문자열 키로 memo 안정화 → 동일 id면 같은 배열 참조 유지.
  const rawEffectiveJobIds = getEffectiveJobIds(userDoc);
  const effectiveJobIdsKey = rawEffectiveJobIds.join(",");
  const effectiveJobIds = useMemo(
    () => rawEffectiveJobIds,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveJobIdsKey],
  );
  // 승인자 판정은 임명 목록만 본다. userDoc 통째로 deps 에 넣으면 읽기 폭주(위 주석)라 키로 고정.
  const appointedKey = toJobIdArray(userDoc?.appointedJobIds).join(",");
  useEffect(() => {
    const appointedOnlyDoc = {
      appointedJobIds: appointedKey ? appointedKey.split(",") : [],
    };
    if (isAdmin || effectiveJobIds.length === 0 || !userDoc?.classCode)
    {
      setIsPresident(false);
      setIsTaskApprover(false);
      return;
    }
    const classCode = userDoc.classCode;
    const cacheKey = `jobs_${classCode}`;
    const isPresidentIn = (jobs) =>
      jobs.some(
        (j) => effectiveJobIds.includes(j.id) && j.title === "대통령",
      );

    // Dashboard 가 같은 학급의 jobs 를 `jobs_{classCode}` 로 캐싱한다(globalCacheService).
    // 종전엔 사이드바가 그걸 모르고 따로 조회해, 직업이 배정된 학생은 세션당 학급 jobs 를
    // **두 번** 읽었다. 캐시가 있으면 그대로 재사용한다.
    //
    // ⚠️ **읽기만 한다. 쓰지 않는다.** Dashboard 는 이 캐시에 담긴 걸 그대로 `setJobs` 로
    //    화면에 올리는데(loadCachedData), 그때 필요한 건 raw 문서가 아니라
    //    `tasks[].reward/clicks/maxClicks` 기본값과 `active` 가 채워진 **정규화된 모양**이다.
    //    여기서 raw 문서를 캐시에 넣으면 Dashboard 가 그걸 집어 들어 할일의 maxClicks 가
    //    undefined 가 된다 — 읽기 1건 아끼려다 클릭 제한이 깨지는 교환은 하지 않는다.
    //    (정규화를 여기 복제하는 것도 답이 아니다. 같은 규약이 두 곳에 생기면 반드시 갈라진다.)
    const cached = globalCacheService.get(cacheKey);
    if (cached) {
      setIsPresident(isPresidentIn(cached));
      setIsTaskApprover(!!taskApproverScope(appointedOnlyDoc, cached));
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const q = fbQuery(
          fbCollection(firebaseDb, "jobs"),
          fbWhere("classCode", "==", classCode),
        );
        const snap = await getDocs(q);
        if (cancelled) return;
        const jobDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setIsPresident(isPresidentIn(jobDocs));
        setIsTaskApprover(!!taskApproverScope(appointedOnlyDoc, jobDocs));
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, effectiveJobIds, appointedKey, userDoc?.classCode]);

  // 정부 이송 법안 개수 (대통령 학생에게 사이드바 배지 + 세션 1회 알림)
  const [pendingGovLawCount, setPendingGovLawCount] = useState(0);
  useEffect(() => {
    if (!isPresident || !userDoc?.classCode) {
      setPendingGovLawCount(0);
      return;
    }
    const classCode = userDoc.classCode;
    let cancelled = false;

    const fetchCount = async () => {
      try {
        const q = fbQuery(
          fbCollection(firebaseDb, "classes", classCode, "nationalAssemblyLaws"),
          fbWhere("status", "==", "pending_government_approval"),
        );
        const snap = await getCountFromServer(q);
        if (cancelled) return;
        const count = snap.data().count || 0;
        setPendingGovLawCount(count);

        // 세션 1회 알림: 대기 법안이 있고 이번 세션에서 아직 안 알렸을 때
        if (count > 0 && typeof window !== "undefined") {
          const key = `govLawAlertShown:${classCode}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, "1");
            toast.error(
              `🏛️ 정부로 이송된 법안이 ${count}건 있습니다.\n` +
              `대통령실 > 법안 관리에서 승인 또는 거부권을 행사할 수 있습니다.`
            );
          }
        }
      } catch {
        /* ignore */
      }
    };

    fetchCount();
    // 탭이 보일 때만 15분 간격으로 폴링 (비용 절감)
    let intervalId = null;
    const start = () => {
      if (intervalId) return;
      intervalId = setInterval(() => {
        if (!getIsIdle()) fetchCount();
      }, 15 * 60 * 1000);
    };
    const stop = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchCount();
        start();
      } else {
        stop();
      }
    };
    if (typeof document === "undefined" || document.visibilityState === "visible") {
      start();
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    return () => {
      cancelled = true;
      stop();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, [isPresident, userDoc?.classCode]);

  // 교사용 담벼락 «새 글» 배지 — 학생이 올렸는데 교사가 아직 안 연 담벼락 수.
  //   반 전체 판 문서를 한 번 읽는다(학생 수만큼). 탭이 보일 때만 15분 간격 + 교사가 판을 열면 즉시 갱신.
  const [unreadWallCount, setUnreadWallCount] = useState(0);
  useEffect(() => {
    if (!isAdmin || !userDoc?.classCode) {
      setUnreadWallCount(0);
      return;
    }
    const classCode = userDoc.classCode;
    let cancelled = false;
    let seq = 0; // 겹친 요청 중 늦게 끝난 옛 집계가 최신 값을 덮지 않게 — 마지막 요청만 반영
    const fetchWall = async () => {
      const mine = ++seq;
      try {
        const n = await fetchUnreadBoardCount(firebaseDb, classCode);
        if (!cancelled && mine === seq) setUnreadWallCount(n);
      } catch {
        /* ignore */
      }
    };
    fetchWall();
    // 💰 탭으로 돌아올 때마다 반 전체 판을 다시 읽던 것 → 5분에 한 번까지만(2026-12-22)
    const stop = startBackgroundPoll(fetchWall, 15 * 60 * 1000, { resumeGapMs: 5 * 60 * 1000 });
    const onSeen = (e) => {
      if (e?.detail?.wasUnread) setUnreadWallCount((c) => Math.max(0, c - 1));
    };
    window.addEventListener(WALL_SEEN_EVENT, onSeen);
    return () => {
      cancelled = true;
      stop();
      window.removeEventListener(WALL_SEEN_EVENT, onSeen);
    };
  }, [isAdmin, userDoc?.classCode]);

  // 학생용 거래 알림 (세금/월세/월급/송금 등 — '내 자산'에서 확인 전까지 배지 + 세션 1회 요약)
  const [unreadTxCount, setUnreadTxCount] = useState(0);
  useEffect(() => {
    // 관리자는 제외. 학생만.
    if (isAdmin || !userDoc?.id || !userDoc?.classCode) {
      setUnreadTxCount(0);
      return;
    }
    const userId = userDoc.id;
    const classCode = userDoc.classCode;
    // 돈 이동을 나타내는 타입만 (조회·필터·페이지뷰 등 비재무성 로그 제외)
    const MONEY_TYPES = new Set([
      "월세 납부",
      "월세 수입",
      "세금 납부 (보유세)",
      "세금 납부 (주식)",
      "세금 납부 (경제이벤트)",
      "재산 손실 (경제이벤트)",
      "보험금 지급",
      "벌금 납부",
      "송금",
      "송금 수신",
      "현금 입금",
      "현금 출금",
      "구매",
      "판매",
      "salaryPayment",
      // ⚠️ 회수를 여기 안 넣으면 **돈이 빠져나갔는데 알림이 안 뜬다.**
      //    지급만 있고 회수가 없으면 학생 입장에선 "받은 건 알려주고 뺏긴 건 안 알려주는"
      //    꼴이 된다. (아래 TYPE_LABELS 의 "주급 회수" 라벨도 이 필터를 타야 쓰인다 —
      //    필터에 없으면 라벨은 죽은 코드다.)
      "salaryReversal",
      "legal_settlement",
    ]);
    let cancelled = false;

    const fetchUnread = async () => {
      try {
        const lastKey = `lastAssetViewAt:${userId}`;
        const lastViewedMs = parseInt(
          (typeof window !== "undefined" && localStorage.getItem(lastKey)) || "0",
          10,
        );
        // 최초 접속자는 지금 기준으로 초기화 (과거 모든 로그가 '새 것'처럼 뜨는 걸 방지)
        if (!lastViewedMs) {
          if (typeof window !== "undefined") {
            localStorage.setItem(lastKey, String(Date.now()));
          }
          setUnreadTxCount(0);
          return;
        }

        const sinceTs = fbTimestamp.fromMillis(lastViewedMs);
        const q = fbQuery(
          fbCollection(firebaseDb, "activity_logs"),
          fbWhere("classCode", "==", classCode),
          fbWhere("userId", "==", userId),
          fbWhere("timestamp", ">", sinceTs),
          fbOrderBy("timestamp", "desc"),
          fbLimit(30),
        );
        const snap = await getDocs(q);
        if (cancelled) return;
        const logs = snap.docs
          .map((d) => d.data())
          .filter((data) => MONEY_TYPES.has(data.type));
        setUnreadTxCount(logs.length);

        // 세션 1회 항목별 요약 알림
        if (logs.length > 0 && typeof window !== "undefined") {
          const alertKey = `txAlertShown:${userId}`;
          if (!sessionStorage.getItem(alertKey)) {
            sessionStorage.setItem(alertKey, "1");
            const lines = logs.slice(0, 8).map((data) => {
              // 금액이 0 이면 숨긴다 — 금액이 metadata 에만 있던 옛 기록이 «0알찬»으로 보였다
              const amt = typeof data.amount === "number" && data.amount !== 0 ? data.amount : null;
              const sign = amt == null ? "" : amt > 0 ? "+" : "";
              const amtText = amt == null ? "" : ` ${sign}${amt.toLocaleString()}${getCurrencyUnit()}`;
              // ⚠️ 라벨이 없는 type 은 영문 코드가 학생 화면에 그대로 나온다
              //    (`salaryReversal` 같은 게 그냥 보였다). 새 type 을 추가할 땐
              //    여기에도 한글 이름을 같이 넣을 것.
              const TYPE_LABELS = {
                salaryPayment: "주급",
                salaryReversal: "주급 회수",
              };
              const typeLabel = TYPE_LABELS[data.type] || data.type;
              return `• [${typeLabel}]${amtText} — ${data.description || ""}`;
            });
            const more = logs.length > 8 ? `\n\n외 ${logs.length - 8}건` : "";
            // 돈 소식이지 오류가 아니다 — error 는 저절로 안 닫혀 머리줄의 송금 버튼을 계속 덮었다(2026-12-22).
            toast.info(
              `💰 확인하지 않은 거래 내역 ${logs.length}건이 있어요.\n\n` +
                lines.join("\n") +
                more +
                `\n\n'알찬 나의 자산'에서 전체 내역을 확인할 수 있어요.`
            );
          }
        }
      } catch {
        /* ignore — 인덱스 미생성 등 */
      }
    };

    fetchUnread();
    // 15분 폴링 + 'assets:viewed' 이벤트로 즉시 반영. 탭 복귀 재조회는 5분에 한 번까지만 —
    // 💰 전에는 다른 앱에 갔다 올 때마다 최대 30건을 다시 읽었다(2026-12-22).
    const stop = startBackgroundPoll(fetchUnread, 15 * 60 * 1000, { resumeGapMs: 5 * 60 * 1000 });
    const handleAssetsViewed = () => {
      setUnreadTxCount(0);
    };
    if (typeof window !== "undefined") {
      window.addEventListener("assets:viewed", handleAssetsViewed);
    }

    return () => {
      cancelled = true;
      stop();
      if (typeof window !== "undefined") {
        window.removeEventListener("assets:viewed", handleAssetsViewed);
      }
    };
  }, [isAdmin, userDoc?.id, userDoc?.classCode]);

  // 학습 게시판 목록 로드 (사이드바에 동적 표시)
  // 🔧 게시판 이름 변경/추가/숨김 시 사이드바가 stale 상태로 남던 버그 수정:
  //    LearningBoard에서 게시판 변경 후 'learningBoards:changed' 이벤트를 쏘면 즉시 재조회.
  useEffect(() => {
    const classCode = userDoc?.classCode;
    if (!classCode) return void setLearningBoards([]);
    let cancelled = false;
    const load = async () => {
      try {
        const snap = await getDocs(fbCollection(firebaseDb, "classes", classCode, "learningBoards"));
        if (cancelled) return;
        setLearningBoards(
          snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .filter(b => !b.isHidden)
            // 생성순(오래된→최신) — 새 게시판이 아래로. createdAt 없는 구 게시판은 앞.
            .sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))
        );
      } catch { /* ignore */ }
    };
    load();
    const handler = () => load();
    window.addEventListener("learningBoards:changed", handler);
    return () => {
      cancelled = true;
      window.removeEventListener("learningBoards:changed", handler);
    };
  }, [userDoc?.classCode]);

  // 🧩 학습앱 레지스트리 — 첫 페인트는 캐시/기본값(동기)으로 깜빡임 없이, 이후 1회 갱신.
  //    세션당 최대 1읽기(서비스 내부에서 sessionStorage 로 중복 제거).
  const [learningAppItems, setLearningAppItems] = useState(() => getLearningAppItems());
  useEffect(() => {
    let cancelled = false;
    loadLearningAppItems().then((items) => { if (!cancelled) setLearningAppItems(items); });
    const handler = () => setLearningAppItems(getLearningAppItems());
    window.addEventListener(LEARNING_APPS_CHANGED, handler);
    return () => {
      cancelled = true;
      window.removeEventListener(LEARNING_APPS_CHANGED, handler);
    };
  }, []);

  // 정적 메뉴(구조) + 레지스트리 앱(내용). 하위 항목 조회는 이 합본을 쓴다.
  const allMenuItems = useMemo(
    () => [...ALCHAN_MENU_ITEMS, ...learningAppItems],
    [learningAppItems],
  );

  // 🔒 메뉴 잠금은 MenuLocksProvider(레이아웃 최상위)가 한 번 읽어 공유한다.
  //    전에는 사이드바가 혼자 읽었고, 그래서 잠금이 **표시에만** 적용됐다 —
  //    주소를 아는 학생은 잠긴 화면에 그대로 들어갈 수 있었다.
  //    이제 ProtectedRoute 가 같은 값으로 접근도 막는다(읽기 횟수는 그대로 1회).
  const { lockedItemIds } = useMenuLocks();

  const hasDelegatedTaskApproval =
    userDoc?.delegatedPermissions?.taskApproval === true || isTaskApprover;
  // 🏛️ 교사가 임명한 대통령은 돈·쿠폰 보내기/가져오기를 직업으로 가진다(2026-11-17 · 서버 transferPower.js 가 다시 판정)
  const isAppointedPresident = useAppointedJobTitle(userDoc, "대통령");
  const hasDelegatedMoneyTransfer =
    userDoc?.delegatedPermissions?.moneyTransfer === true || isAppointedPresident;
  const hasDelegatedCouponTransfer =
    userDoc?.delegatedPermissions?.couponTransfer === true || isAppointedPresident;
  const kkamjiOn = !!useKkamji(userDoc?.classCode)?.enabled;
  const isKkamjiManager = useAppointedJobTitle(userDoc, KKAMJI_MANAGER_TITLES);
  const isAppointedTaxChief = useAppointedJobTitle(userDoc, TAX_CHIEF_TITLES);
  const hasAnyDelegation =
    hasDelegatedTaskApproval || hasDelegatedMoneyTransfer || hasDelegatedCouponTransfer || isAppointedTaxChief ||
    (kkamjiOn && isKkamjiManager);

  let userRole = "학생";
  if (userDoc?.isSuperAdmin) userRole = "앱 관리자";
  else if (userDoc?.isAdmin) userRole = "교사";

  const userName = userDoc?.name || userDoc?.nickname || "사용자";

  // 사이드바에서 활성 학습 게시판 ID 감지
  const activeLearningBoardId = useMemo(() => {
    if (location.pathname !== '/learning-board') return null;
    return new URLSearchParams(location.search).get('board');
  }, [location.pathname, location.search]);

  // 아이템 표시 여부 체크
  const shouldShowItem = useCallback(
    (item) => {
      if (item.adminOnly && !isAdmin) return false;
      if (item.superAdminOnly && !isSuperAdmin) return false;
      if (item.kkamjiOnly && !kkamjiOn) return false;
      // 🔒 교사가 잠근 메뉴는 학생에게만 숨김(교사 본인은 계속 보임)
      if (!isAdmin && lockedItemIds.includes(item.id)) return false;
      // delegatedOnly 항목: 관리자가 아닌 학생 중 위임된 학생 또는 국무총리에게 표시
      // 국무총리는 직업 자체로 할일 승인 권한을 가짐 (별도 위임 불필요 · 2026-11-14)
      if (item.delegatedOnly) {
        if (isAdmin) return false; // 관리자는 관리자 카테고리에서 이미 보임
        if (item.delegatedOnly === "any") return hasAnyDelegation || isTaskApprover;
        if (item.delegatedOnly === "taskApproval") return hasDelegatedTaskApproval;
        if (item.delegatedOnly === "moneyTransfer") return hasDelegatedMoneyTransfer;
        if (item.delegatedOnly === "couponTransfer") return hasDelegatedCouponTransfer;
        if (item.delegatedOnly === "taxSettlement") return isAppointedTaxChief;
        if (item.delegatedOnly === "jobApproval") return isAppointedPresident;
        if (item.delegatedOnly === "kkamji") return isKkamjiManager;
        return false;
      }
      return true;
    },
    [isAdmin, isSuperAdmin, isTaskApprover, hasAnyDelegation, hasDelegatedTaskApproval, hasDelegatedMoneyTransfer, hasDelegatedCouponTransfer, isAppointedTaxChief, isAppointedPresident, isKkamjiManager, kkamjiOn, lockedItemIds],
  );

  // 카테고리별 메뉴 렌더링
  // 🧑‍🏫 선생님 메뉴 — 접지 않는 맨 위 묶음. 홈 + 관리 화면을 실사용 순서로.
  const renderTeacherSection = () => {
    const home = ALCHAN_MENU_ITEMS.find((i) => i.id === "todayTasks");
    const kids = orderTeacherItems(
      allMenuItems.filter((c) => c.parentId === "adminCategory" && shouldShowItem(c)),
    );
    return (
      <MenuSection key="teacher" title="선생님 메뉴">
        {[home, ...kids].map((item) => (
          <MenuItem
            key={item.id}
            id={item.id}
            icon={item.icon}
            label={item.id === "todayTasks" ? "오늘의 할일" : item.label}
            active={isActive(item.path)}
            onClick={() => handleItemClick(item)}
          />
        ))}
      </MenuSection>
    );
  };

  const renderMenuSection = (categoryKey, skipIds = []) => {
    const items = ALCHAN_MENU_ITEMS.filter((item) => {
      if (item.category !== categoryKey) return false;
      if (skipIds.includes(item.id)) return false;
      return shouldShowItem(item);
    });

    if (items.length === 0) return null;

    return (
      <MenuSection key={categoryKey} title={CATEGORY_LABELS[categoryKey]}>
        {items.map((item) => {
          if (item.isCategory) {
            let childItems = allMenuItems.filter((child) => {
              if (child.parentId !== item.id) return false;
              return shouldShowItem(child);
            });

            if (childItems.length === 0) return null;

            return (
              <CategoryItem
                key={item.id}
                category={item}
                flat={item.id === LEARNING_SITES_CATEGORY_ID}
                isExpanded={
                  expandedCategories[item.id] || hasActiveChild(item.id)
                }
                onToggle={() => toggleCategory(item.id)}
                onOpen={
                  item.id === LEARNING_SITES_CATEGORY_ID
                    ? () => { navigate("/learning-sites"); if (isMobile) onClose?.(); }
                    : undefined
                }
                hasActiveChild={hasActiveChild(item.id) || (item.id === LEARNING_SITES_CATEGORY_ID && location.pathname === "/learning-sites")}
              >
                {item.id === LEARNING_SITES_CATEGORY_ID ? null : childItems.map((child) => {
                  // 서브그룹 헤더인 경우
                  if (child.isSubGroup) {
                    return (
                      <div key={child.id} className="mt-3 mb-1 first:mt-0">
                        <span className="text-xs font-bold text-slate-500 uppercase tracking-wider px-2">
                          {child.label}
                        </span>
                      </div>
                    );
                  }
                  // 학습 게시판: 동적 보드 목록으로 대체
                  if (child.id === 'learningBoard' && learningBoards.length > 0) {
                    return (
                      <React.Fragment key={child.id}>
                        {learningBoards.map(board => (
                          <SubMenuItem
                            key={`lb-${board.id}`}
                            icon={child.icon}
                            label={board.name}
                            active={activeLearningBoardId === board.id}
                            onClick={() => { navigate(`/learning-board?board=${board.id}`); if (isMobile) onClose?.(); }}
                          />
                        ))}
                      </React.Fragment>
                    );
                  }
                  // 일반 메뉴 아이템
                  return (
                    <SubMenuItem
                      key={child.id}
                      icon={child.icon}
                      label={child.label}
                      active={isActive(child.path)}
                      onClick={() => handleItemClick(child)}
                      badgeCount={
                        child.id === "organizationChart" && isPresident
                          ? pendingGovLawCount
                          : child.id === "personalBoard" && isAdmin
                            ? unreadWallCount
                            : 0
                      }
                    />
                  );
                })}
              </CategoryItem>
            );
          } else if (!item.parentId) {
            return (
              <MenuItem
                key={item.id}
                id={item.id}
                icon={item.icon}
                label={item.label}
                active={isActive(item.path)}
                onClick={() => handleItemClick(item)}
                badgeCount={item.id === "myAssets" ? unreadTxCount : 0}
              />
            );
          }
          return null;
        })}
      </MenuSection>
    );
  };

  // PC 접힌 상태
  if (isCollapsed && !isMobile) {
    return (
      <aside className="hidden lg:flex flex-col w-20 h-screen sticky top-0 left-0 z-50 transition-all duration-300" style={{ background: '#fff', borderRight: '1px solid var(--border-primary)' }}>
        {/* 로고 */}
        <div className="h-16 min-h-16 flex items-center justify-center" style={{ borderBottom: '1px solid var(--border-primary)' }}>
          <div className="p-1.5 rounded-lg" style={{ border: '1px solid var(--border-primary)' }}>
            <AppIcon style={{ width: "32px", height: "32px" }} />
          </div>
        </div>

        {/* 아이콘 메뉴 */}
        <nav className="flex-1 overflow-y-auto py-4 px-2 space-y-2">
          {ALCHAN_MENU_ITEMS.filter(
            (item) => !item.parentId,
          )
            // 선생님은 관리 묶음을 홈 바로 다음에(펼친 메뉴의 «선생님 메뉴»와 같은 순서)
            .sort((a, b) => (isAdmin ? (b.id === "adminCategory") - (a.id === "adminCategory") : 0) || 0)
            .sort((a, b) => (isAdmin ? (b.id === "todayTasks") - (a.id === "todayTasks") : 0))
            .map((item) => {
            if (!shouldShowItem(item)) return null;
            // 보이는 하위가 하나도 없는 묶음은 펼친 메뉴에서도 안 나온다 — 여기서도 같은 규칙.
            if (item.isCategory && !allMenuItems.some((c) => c.parentId === item.id && shouldShowItem(c))) return null;
            const Icon = item.icon;
            const active = item.isCategory ? hasActiveChild(item.id) : isActive(item.path);
            return (
              <button
                key={item.id}
                // 접힌 줄에서도 묶음(아이템·금융·공공기관…)에 닿게 한다 — 예전엔 묶음이 통째로 사라졌다.
                onClick={() => {
                  if (item.id === LEARNING_SITES_CATEGORY_ID) navigate("/learning-sites");
                  else if (item.isCategory) {
                    setExpandedCategories((p) => ({ ...p, [item.id]: true }));
                    onExpand?.();
                  } else handleItemClick(item);
                }}
                title={item.label}
                aria-label={item.label}
                className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center transition-all duration-200"
                style={active ? {
                  background: '#4f46e5',
                  color: 'white',
                  boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)',
                } : {
                  background: 'var(--bg-hover)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <Icon size={24} />
              </button>
            );
          })}
        </nav>

        {/* 사용자 아바타 */}
        <div className="p-4" style={{ borderTop: '1px solid var(--border-primary)' }}>
          <div className="w-10 h-10 mx-auto rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold text-sm shadow-md">
            {userName.charAt(0)}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <>
      {/* 모바일 오버레이 */}
      {isMobile && isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/45 z-[49] lg:hidden"
          onClick={onClose}
        />
      )}

      {/* 사이드바 */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-50 w-72 max-w-[86vw] transform transition-transform duration-200 ease-out
          ${
            isMobile
              ? isOpen
                ? "translate-x-0 h-dvh overflow-y-auto overscroll-contain"
                : "-translate-x-full h-dvh overflow-y-auto"
              : "sticky top-0 min-h-screen translate-x-0"
          }
          lg:sticky lg:top-0 lg:min-h-screen lg:translate-x-0 lg:w-60 xl:w-72 flex flex-col shrink-0
        `}
        // 닫힌 서랍 안 버튼에 키보드·스크린리더가 들어가지 않게 한다.
        inert={isMobile && !isOpen}
        style={{
          background: '#fff',
          borderRight: '1px solid var(--border-primary)',
        }}
      >
        {/* 로고 영역 */}
        {/* 알찬 얼굴이라 둥근 카드 + ALCHAN 을 유지한다 — 12-22 정리 때 빠져 «단조롭다»고 되돌렸다 */}
        <div data-testid="sidebar-brand" className="h-[72px] min-h-[72px] mx-4 mt-3 flex items-center relative rounded-2xl overflow-hidden" style={{ background: 'linear-gradient(115deg, #3730a3, #4f46e5 60%, #7c3aed)', boxShadow: '0 4px 14px rgba(67, 56, 202, 0.28)' }}>
          <div className="flex items-center gap-3.5 px-4 w-full relative z-10">
            <div className="p-1.5 rounded-xl bg-white/20">
              <AppIcon style={{ width: "36px", height: "36px" }} />
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-[22px] font-black leading-tight font-jua text-white">
                알찬
              </span>
              <span className="text-xs font-bold tracking-[0.2em] leading-tight mt-0.5 text-white/80">
                ALCHAN
              </span>
            </div>
          </div>

          {isMobile && (
            <button
              onClick={onClose}
              aria-label="메뉴 닫기"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full border-0 cursor-pointer flex items-center justify-center"
              style={{ background: 'rgba(255,255,255,0.22)', color: '#fff' }}
            >
              <X size={20} />
            </button>
          )}
        </div>

        {/* 아바타 위젯 (사이드바 로고 바로 아래) */}
        <AvatarHeaderWidget size={120} />

        {/* 네비게이션 메뉴 - PC는 자연 높이(스크롤 없음), 모바일만 overflow (aside에 적용됨) */}
        <nav className="flex-1 py-3 px-4 space-y-1">
          {isAdmin ? (
            <>
              {renderTeacherSection()}
              {/* 아래는 학생과 같은 화면 — 시장·법원·음악 신청을 들여다볼 때만 쓴다 */}
              <div className="mx-2 mt-3 mb-1 pt-3" style={{ borderTop: '1px solid #c7d2fe' }} data-testid="teacher-student-divider">
                <p className="px-2 text-xs font-bold text-slate-500">학생 화면 둘러보기</p>
              </div>
              {renderMenuSection("main", ["todayTasks"])}
              {renderMenuSection("economy")}
              {renderMenuSection("society")}
              {renderMenuSection("community")}
              {renderMenuSection("superadmin")}
            </>
          ) : (<>
          {renderMenuSection("main")}
          {renderMenuSection("economy")}
          {renderMenuSection("society")}
          {renderMenuSection("community")}
          {renderMenuSection("delegation")}
          {renderMenuSection("admin")}
          {renderMenuSection("superadmin")}
          </>)}
        </nav>

        {/* 하단 사용자 프로필 */}
        <div className="p-4" style={{ borderTop: '2px solid #a5b4fc' }}>
          <div
            onClick={handleLogout}
            className="flex items-center gap-3 p-3 rounded-xl transition-all cursor-pointer group"
            style={{ background: '#e0e7ff', boxShadow: '0 2px 8px rgba(99, 102, 241, 0.12)', border: '1px solid #a5b4fc' }}
          >
            <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold text-sm shadow-md">
              {userName.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold truncate" style={{ color: '#1e293b' }}>
                {userName}
              </p>
              <p className="text-xs truncate" style={{ color: '#64748b' }}>{userRole}</p>
            </div>
            <LogOut className="w-4 h-4 group-hover:text-red-500 transition-colors" style={{ color: 'var(--text-muted)' }} />
          </div>
        </div>
      </aside>
    </>
  );
}
