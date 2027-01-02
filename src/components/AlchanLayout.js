// src/components/AlchanLayout.js
// 알찬 UI 메인 레이아웃 컴포넌트 - Tailwind CSS 버전
// 🔥 성능 최적화: 게임/관리자 페이지 lazy loading 적용

import React, { useState, useEffect, useCallback, lazy, Suspense } from "react";

// 🔥 ChunkLoadError 방지 - lazy import 실패 시 캐시/SW 삭제 후 1회 리로드
function lazyWithRetry(importFn) {
  return lazy(() =>
    importFn().catch(async () => {
      const reloaded = sessionStorage.getItem("chunk_reload");
      if (reloaded) {
        sessionStorage.removeItem("chunk_reload");
        return importFn();
      }
      sessionStorage.setItem("chunk_reload", "1");
      // 🔥 캐시·SW를 모두 삭제해야 새 번들이 잡힘 (v1 SW가 옛 index.html 잡고 있을 때)
      try {
        if ("caches" in window) {
          const names = await caches.keys();
          await Promise.all(names.map((n) => caches.delete(n)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      } catch {
        // 무시 - 그래도 리로드 시도
      }
      window.location.reload();
      return new Promise(() => {});
    }),
  );
}
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { ItemProvider } from "../contexts/ItemContext"; // 🔥 [최적화] 로그인 후에만 마운트
import AlchanSidebar from "./AlchanSidebar";
import { MenuLocksProvider, useMenuLocks } from "../contexts/MenuLocksContext";
import { ALCHAN_MENU_ITEMS } from "./AlchanSidebar";
import AlchanHeader from "./AlchanHeader";
import MobileNav from "./MobileNav";
import { HOME_PATH } from "../utils/goBack";
import PWAInstallPrompt from "./PWAInstallPrompt";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { useStudentProducts } from "../hooks/useStudentProducts";
import { useAutoLoanRepay } from "../hooks/useAutoLoanRepay";
import { useAutoSavingsDeposit } from "../hooks/useAutoSavingsDeposit";
import { useAutoDepositMature } from "../hooks/useAutoDepositMature";
import { useBackClose } from "../hooks/useBackClose";
import { AlchanLoadingScreen } from "./ui/Skeleton";
import { isCompactViewport } from "../utils/viewport";
import { WifiOff, ReceiptText, Home, CalendarCheck, Smartphone } from "lucide-react";
// DailyReward 는 getStreakInfo 때문에 어차피 이 청크에 정적으로 들어온다 — lazy 로 감싸도 쪼개지지 않았다(빌드 경고)
import { getStreakInfo, DailyRewardBanner } from "./DailyReward";
import EconomicEventBanner from "./EconomicEventBanner";
import AutoPriceNotice from "./AutoPriceNotice";
import PolicyChangeNotice from "./PolicyChangeNotice";
import { loadRealNames } from "../services/realNames";
import KkamjiDueBanner from "./KkamjiDueBanner";
import NoticeStrip, { NoticeLine } from "./NoticeStrip";
import WelcomeNotice from "./WelcomePopup";
import RentNotice, { RentInboxBanner, shouldShowRentNotice } from "./RentNotice";
import { usePopupQueue } from "../hooks/usePopupQueue";
import { EconomicEventProvider } from "../hooks/useActiveEconomicEvent";
const VoteReminderBanner = lazyWithRetry(() =>
  import("./VoteReminderBanner"),
);
const FinancialRestrictionBanner = lazyWithRetry(() =>
  import("./FinancialRestrictionBanner"),
);
const HelpButton = lazyWithRetry(() => import("./HelpButton"));
const IOSInstallPrompt = lazyWithRetry(() => import("./IOSInstallPrompt"));
const NicknameSetupPopup = lazyWithRetry(() => import("./NicknameSetupPopup"));
const WeeklyTaxSummaryPopup = lazyWithRetry(() => import("./WeeklyTaxSummaryPopup"));
import globalCacheService from "../services/globalCacheService";

// 🔥 핵심 페이지 - Dashboard도 lazy로 전환
const Dashboard = lazyWithRetry(() => import("../pages/dashboard/Dashboard"));

// 🔥 [최적화] 자주 사용하지만 초기 로드 불필요한 페이지 - 동적 로딩
const ItemStore = lazyWithRetry(() => import("../pages/market/ItemStore"));
const MyItems = lazyWithRetry(() => import("../pages/my-items/MyItems"));

// 🔥 [최적화] 자주 사용하지만 초기 로드 불필요한 페이지 - 동적 로딩
const PersonalShop = lazyWithRetry(
  () => import("../pages/market/PersonalShop"),
);
const AvatarShop = lazyWithRetry(() => import("../pages/market/AvatarShop"));
const GroupPurchase = lazyWithRetry(
  () => import("../pages/market/GroupPurchase"),
);
const Banking = lazyWithRetry(() => import("../pages/banking/Banking"));
const MyProfile = lazyWithRetry(() => import("../pages/my-profile/MyProfile"));
const MyAssets = lazyWithRetry(() => import("../pages/my-assets/MyAssets"));

// 게임(오목·체스·타자)은 2026-08-03 제거 — 경제 교육 본질과 무관하고
// three.js 875KB 청크·에셋 1.4MB를 끌고 왔으며, grantGameReward는 서버가
// "실제로 이겼는지" 검증할 수 없는 구조적 공격면이었다.

// 🔥 관리자/선생님 페이지 - 동적 로딩
const AdminApprovalPanel = lazyWithRetry(
  () => import("../pages/admin/AdminApprovalPanel"),
);
const JobApprovalsPage = lazyWithRetry(
  () => import("../pages/admin/JobApprovalsPage"),
);
const TeacherGuide = lazyWithRetry(() => import("../pages/admin/TeacherGuide"));
// AdminItemPage 는 여기서 직접 라우팅하지 않는다 — 아래 /admin/items 주석 참조.
const AdminDatabase = lazyWithRetry(
  () => import("../pages/admin/AdminDatabase"),
);
// 🏛️ 알찬광장 — 교사 전용. 학생 번들에 섞이지 않게 lazy 로 둔다.
const AlchanPlaza = lazyWithRetry(() => import("../pages/plaza/AlchanPlaza"));
// 🖼️ 학습 사이트 갤러리 — 사이드바 «학습 사이트» 를 누르면 오른쪽에 썸네일 카드로 뜬다.
const LearningSitesGallery = lazyWithRetry(() => import("../pages/learning/LearningSitesGallery"));
const TaxSettlement = lazyWithRetry(() => import("../pages/admin/TaxSettlement"));
const KkamjiAdmin = lazyWithRetry(() => import("../pages/admin/KkamjiAdmin"));
const KkamjiPage = lazyWithRetry(() => import("../pages/kkamji/KkamjiPage"));
const ClassEconomyReport = lazyWithRetry(
  () => import("../pages/admin/ClassEconomyReport"),
);
const AdminEconomicEvents = lazyWithRetry(
  () => import("../pages/admin/AdminEconomicEvents"),
);
// 🧭 학습앱 현황(P1-5) — 학급 학습기록·보상 지급·환수. 파일럿 게이트 ②가 이 화면이다.
const AppRewardDashboard = lazyWithRetry(
  () => import("../pages/admin/AppRewardDashboard"),
);
const AdminPermissionManager = lazyWithRetry(
  () => import("../pages/admin/AdminPermissionManager"),
);
const StudentManager = lazyWithRetry(() => import("./StudentManager"));

// 🔥 앱 관리자(SuperAdmin) 전용 대시보드
const SuperAdminDashboard = lazyWithRetry(
  () => import("../pages/superadmin/SuperAdminDashboard"),
);
const AvatarShopSeed = lazyWithRetry(
  () => import("../pages/superadmin/AvatarShopSeed"),
);

// 🔥 덜 자주 사용하는 페이지 - 동적 로딩
const LearningBoard = lazyWithRetry(
  () => import("../pages/learning/LearningBoard"),
);
const PersonalBoard = lazyWithRetry(
  () => import("../pages/personal-board/PersonalBoard"),
);
const MusicRequest = lazyWithRetry(() => import("../pages/music/MusicRequest"));
const MusicRoom = lazyWithRetry(() => import("../pages/music/MusicRoom"));
const StudentRequest = lazyWithRetry(
  () => import("../pages/student/StudentRequest"),
);
const StockExchange = lazyWithRetry(
  () => import("../pages/banking/StockExchange"),
);
const RealEstateRegistry = lazyWithRetry(
  () => import("../pages/real-estate/RealEstateRegistry"),
);
const NationalAssembly = lazyWithRetry(
  () => import("../pages/government/NationalAssembly"),
);
const NationalTaxService = lazyWithRetry(
  () => import("../pages/government/NationalTaxService"),
);
const Court = lazyWithRetry(() => import("../pages/government/Court"));
const PoliceStation = lazyWithRetry(
  () => import("../pages/government/PoliceStation"),
);
const OrganizationChart = lazyWithRetry(
  () => import("../pages/organization/OrganizationChart"),
);
const Auction = lazyWithRetry(() => import("../pages/market/Auction"));
const MoneyTransfer = lazyWithRetry(
  () => import("../pages/banking/MoneyTransfer"),
);
const CouponTransfer = lazyWithRetry(
  () => import("../pages/banking/CouponTransfer"),
);
const CouponGoalPage = lazyWithRetry(
  () => import("../pages/coupon/CouponGoalPage"),
);

// 저절로 뜨지 않고 알림 줄에서 기다리는 창 — 누르면 열린다(hooks/usePopupQueue.js)
const WAITING_POPUP_LINES = {
  tax: { icon: ReceiptText, tone: "amber", text: "이번 주에 낸 세금을 볼 수 있어요.", label: "세금 보기" },
  rent: { icon: Home, tone: "amber", text: "월세 소식이 왔어요.", label: "월세 보기" },
  daily: { icon: CalendarCheck, tone: "green", text: "오늘 출석 보상을 아직 안 받았어요.", label: "받으러 가기" },
  install: { icon: Smartphone, tone: "sky", text: "알찬을 홈 화면에 두면 더 빨리 열 수 있어요.", label: "설치 방법 보기" },
};

// 전체 화면이 필요한 페이지 경로 (자동으로 사이드바 접기)
const FULLSCREEN_PAGES = [
  "/music-room",
];

// 공통 로딩 컴포넌트 - 항상 통일된 보라색 전체화면 로딩 사용
const AlchanLoading = ({ message = "로딩 중..." }) => {
  return <AlchanLoadingScreen message={message} />;
};

// Protected Route 컴포넌트
// 경로 → 메뉴 항목 id 조회표. 잠금은 메뉴 id 로 저장되는데 라우트는 경로만 알기 때문이다.
// ALCHAN_MENU_ITEMS 를 한 번만 훑어 만든다(모듈 수준 = 렌더마다 다시 만들지 않는다).
const PATH_TO_MENU_ID = (() => {
  const map = new Map();
  for (const item of ALCHAN_MENU_ITEMS) {
    if (item?.path && item?.id) map.set(item.path, item.id);
  }
  return map;
})();

const ProtectedRoute = ({ children }) => {
  const { user, userDoc, loading } = useAuth();
  const location = useLocation();
  const { lockedItemIds, ready: locksReady } = useMenuLocks();

  if (loading) {
    return <AlchanLoading />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 🔒 선생님이 잠근 기능은 **주소로도** 못 들어간다.
  //    전에는 잠금이 사이드바 표시에만 걸려서, 주소를 아는 학생은 그대로 들어갈 수 있었다.
  //
  //    ⚠️ `locksReady` 전에는 판정하지 않는다 — 잠금을 읽기 전에 튕기면 정상 페이지가
  //       깜빡이며 쫓겨난다(로드 전 기본값은 "잠긴 것 없음"이라 전부 잠긴 것처럼 보인다).
  //    ⚠️ 선생님은 면제 — 관리자 설정에서 잠근 화면을 본인은 계속 볼 수 있어야 한다
  //       (그 화면의 안내 문구도 "학생에게만 숨겨집니다" 다).
  //    이 가드는 교육적 편의(안 쓰는 기능 감추기)이지 보안 경계가 아니다 —
  //    돈·권한은 firestore.rules 와 Cloud Functions 가 막는다.
  const isTeacher =
    userDoc?.isAdmin === true ||
    userDoc?.isSuperAdmin === true ||
    userDoc?.isTeacher === true;
  if (locksReady && !isTeacher && lockedItemIds.length > 0) {
    const menuId = PATH_TO_MENU_ID.get(location.pathname);
    if (menuId && lockedItemIds.includes(menuId)) {
      return <Navigate to="/dashboard/tasks" replace />;
    }
  }

  return children;
};

// Admin Route 컴포넌트
const AdminRoute = ({ children }) => {
  const { user, userDoc, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <AlchanLoading />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const isAdmin =
    userDoc?.isAdmin || userDoc?.role === "admin" || userDoc?.isSuperAdmin;
  if (!isAdmin) {
    return <Navigate to="/dashboard/tasks" replace />;
  }

  return children;
};

// 선생님/관리자 Route 컴포넌트
const TeacherRoute = ({ children }) => {
  const { user, userDoc, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <AlchanLoading />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const isTeacher =
    userDoc?.isTeacher || userDoc?.isAdmin || userDoc?.isSuperAdmin;
  if (!isTeacher) {
    return <Navigate to="/dashboard/tasks" replace />;
  }

  return children;
};

// 🔥 앱 관리자(SuperAdmin) 전용 Route 컴포넌트
const SuperAdminRoute = ({ children }) => {
  const { user, userDoc, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <AlchanLoading />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!userDoc?.isSuperAdmin) {
    return <Navigate to="/dashboard/tasks" replace />;
  }

  return children;
};

// 메인 레이아웃 컴포넌트
export default function AlchanLayout() {
  const location = useLocation();
  const { user, userDoc, loading, logout, refreshUserDocument } = useAuth();
  const isImmersiveMusicRoom = location.pathname.startsWith("/music-room/");

  // 금융 상품(대출·적금·예금)을 **한 번만** 읽어 아래 세 훅이 나눠 쓴다.
  // 예전엔 세 훅이 같은 서브컬렉션을 각자 조회했고(적금은 두 번 읽혔다), 게다가
  // 탭 전환마다 다시 읽었다. 사정은 useStudentProducts.js 헤더에 적어 뒀다.
  // 🔒 담임 전용 실명 명단 — 선생님이면 세션에 한 번 읽고, 계정이 바뀌거나 나가면 비운다
  const isApprovedTeacher = userDoc?.isAdmin === true || userDoc?.isSuperAdmin === true;
  useEffect(() => { loadRealNames(user?.uid, isApprovedTeacher); }, [user?.uid, isApprovedTeacher]);
  const studentProducts = useStudentProducts(userDoc);
  // 만기 도달 대출 자동 강제 상환 (학생 전용 — 어떤 페이지든 진입/복귀 시 처리)
  useAutoLoanRepay(userDoc, refreshUserDocument, studentProducts);
  // 적금 일일 자동 납입 (학생 전용 — 가입 후 매일 dailyAmount 학생→선생님 이체)
  useAutoSavingsDeposit(userDoc, refreshUserDocument, studentProducts);
  // 만기 도달 예금/적금 자동 지급 (학생 전용 — 선생님→학생 원금+이자 이체 후 상품 삭제)
  useAutoDepositMature(userDoc, refreshUserDocument, studentProducts);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(isCompactViewport);
  // 아래 게이트 체크가 읽은 출석 정보. 배너에 넘겨 같은 문서를 두 번 읽지 않는다.
  const [dailyStreakInfo, setDailyStreakInfo] = useState(null);

  const [dailyClaimed, setDailyClaimed] = useState(false);
  const [installReady, setInstallReady] = useState(false);

  // 🪟 저절로 뜨는 창은 한 번에 하나, 한 번 접속에 둘까지 — 나머지는 알림 줄(hooks/usePopupQueue.js)
  const isStudent = !!userDoc?.uid && !userDoc.isAdmin && !userDoc.isSuperAdmin && !userDoc.isTeacher;
  const taxSummary = isStudent ? userDoc.pendingTaxSummary : null;
  const { active: activePopup, waiting: waitingPopups, open: openPopup, close: closePopup } = usePopupQueue(userDoc?.uid, {
    nickname: isStudent && !userDoc.hasSetNickname,
    tax: Array.isArray(taxSummary?.items) && (taxSummary.weekKey || true),
    rent: isStudent && shouldShowRentNotice(userDoc) && userDoc.rentNotice.at,
    daily: isStudent && dailyStreakInfo?.canClaim === true,
    install: installReady,
  });

  const isOnline = useOnlineStatus();

  // 🎁 출석 보상 팝업 - 앱 진입(탭 열기) 시 자동 표시
  useEffect(() => {
    if (
      userDoc?.uid &&
      !userDoc?.isAdmin &&
      !userDoc?.isSuperAdmin &&
      !userDoc?.isTeacher
    ) {
      let cancelled = false;
      getStreakInfo(userDoc.uid).then((streakInfo) => {
        if (cancelled) return;
        // 결과를 보관해 아래 DailyRewardBanner 에 넘긴다 — 넘기지 않으면 배너가
        // **같은 dailyStreak 문서를 한 번 더** 읽는다(팝업이 뜨는 경우가 정확히 그 경우다).
        setDailyStreakInfo(streakInfo);
      });
      return () => { cancelled = true; };
    }
  }, [
    userDoc?.uid,
    userDoc?.isAdmin,
    userDoc?.isSuperAdmin,
    userDoc?.isTeacher,
  ]);

  // 🎁 출석 보상 수령 처리
  //   💰 실제 cash 지급은 claimDailyReward CF가 처리함(DailyReward.js). 여기서는 캐시 무효화·팝업 닫기만.
  //      중복 지급 방지를 위해 클라는 cash를 쓰지 않는다.
  const handleDailyRewardClaim = useCallback(
    (rewardAmount) => {
      if (!userDoc?.uid || !rewardAmount) return;
      globalCacheService.invalidate(`user_${userDoc.uid}`);
      setDailyClaimed(true);
      setTimeout(() => closePopup("daily"), 3000);
    },
    [userDoc?.uid, closePopup],
  );
  // ✕·배경으로 닫으면 아직 안 받은 것이므로 알림 줄에 남긴다. 받은 뒤에 닫으면 끝난 일이다.
  const dismissDailyReward = useCallback(() => closePopup("daily", dailyClaimed), [closePopup, dailyClaimed]);


  // 🔥 페이지 이동 시 스크롤 최상단으로 이동
  //   옮긴 직후엔 브라우저의 «보던 자리 지키기»(scroll anchoring)를 잠깐 끈다 — 새 화면이 자라는 동안 저절로
  //   48px 내려가 머리띠와 «뒤로»가 잘렸다(2027-01, scripts/e2e/run.mjs back 시험이 잡음). 그 뒤엔 다시 켠다.
  useEffect(() => {
    const root = document.documentElement;
    root.style.overflowAnchor = "none";
    window.scrollTo(0, 0);
    const t = setTimeout(() => { root.style.overflowAnchor = ""; }, 1000);
    return () => clearTimeout(t);
  }, [location.pathname]);

  // 전체 화면 페이지에서 자동으로 사이드바 접기
  useEffect(() => {
    const isFullscreenPage = FULLSCREEN_PAGES.some((page) =>
      location.pathname.startsWith(page),
    );
    if (isFullscreenPage && !isMobile) {
      setIsSidebarCollapsed(true);
    }
  }, [location.pathname, isMobile]);

  // 화면 크기 감지 (디바운스 적용)
  useEffect(() => {
    let timeoutId;
    const handleResize = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        const mobile = isCompactViewport();
        setIsMobile(mobile);
        if (mobile) {
          setIsSidebarOpen(false);
        }
      }, 150);
    };

    window.addEventListener("resize", handleResize);
    handleResize();

    return () => {
      window.removeEventListener("resize", handleResize);
      clearTimeout(timeoutId);
    };
  }, []);

  const toggleSidebar = useCallback(() => {
    setIsSidebarOpen((prev) => !prev);
  }, []);

  const closeSidebar = useCallback(() => {
    setIsSidebarOpen(false);
  }, []);

  // 뒤로가기 = 모바일 드로어 사이드바 닫기 (데스크톱은 항상 보이는 구조라 모바일일 때만 기록을 쌓는다)
  useBackClose(isSidebarOpen && isMobile, closeSidebar);

  const toggleSidebarCollapse = useCallback(() => {
    setIsSidebarCollapsed((prev) => !prev);
  }, []);

  const expandSidebar = useCallback(() => setIsSidebarCollapsed(false), []);

  // 🔥 비로그인 상태면 즉시 로그인 페이지로 리다이렉트 (흰화면 방지)
  if (!loading && !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 로딩 상태 (loading 중이거나, 로그인했는데 userDoc 아직 없음)
  if (loading || (user && !userDoc)) {
    return <AlchanLoading />;
  }

  // 로그인 페이지 (이미 로그인했으면 대시보드로)
  if (location.pathname === "/login") {
    return <Navigate to={user ? "/dashboard/tasks" : "/login"} replace />;
  }

  // 🔥 선생님 승인 대기 중 (isApproved === false인 경우만 차단)
  if (
    (userDoc.isTeacher || userDoc.isAdmin) &&
    !userDoc.isSuperAdmin &&
    userDoc.isApproved === false
  ) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-xl p-8 max-w-sm w-full text-center">
          <div className="w-16 h-16 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto mb-4 text-3xl">
            ⏳
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">승인 대기 중</h2>
          <p className="text-gray-500 mb-2">
            앱 관리자의 승인을 기다리고 있습니다.
          </p>
          <p className="text-slate-500 text-sm mb-6">
            승인이 완료되면 모든 기능을 사용할 수 있습니다.
          </p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 bg-indigo-500 hover:bg-indigo-600 text-white rounded-xl font-semibold transition-colors"
            >
              새로고침
            </button>
            <button
              onClick={() => logout()}
              className="px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold transition-colors"
            >
              로그아웃
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 학급 코드 없음
  if (!userDoc.classCode) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-xl p-8 max-w-sm w-full text-center">
          <div className="w-16 h-16 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto mb-4 text-3xl">
            ⚠️
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">
            학급 코드가 필요합니다
          </h2>
          <p className="text-gray-500 mb-6">
            선생님께 학급 코드를 받아 입력해주세요.
          </p>
          <button
            onClick={() => logout()}
            className="px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold transition-colors"
          >
            로그아웃
          </button>
        </div>
      </div>
    );
  }

  return (
    // 🔥 [최적화] ItemProvider를 여기에 배치 - 로그인 후에만 마운트되어 불필요한 Firestore 읽기 방지
    <ItemProvider>
      <EconomicEventProvider>
      {/* 🔒 메뉴 잠금은 사이드바(표시)와 ProtectedRoute(접근 차단)가 **같은 값**을 봐야 한다.
          둘 다 이 안에 있어야 하므로 여기(레이아웃 최상위)에 둔다 — 읽기는 여전히 1회. */}
      <MenuLocksProvider>
      <div className="min-h-screen text-slate-800 font-sans selection:bg-indigo-500/30 selection:text-indigo-800 flex flex-col lg:flex-row">
        {/* PC 사이드바 */}
        <AlchanSidebar
          isOpen={isSidebarOpen}
          onClose={closeSidebar}
          isCollapsed={isSidebarCollapsed}
          onExpand={expandSidebar}
        />

        {/* 메인 콘텐츠 영역 - 스크롤 문제 수정 + sticky footer 패턴 */}
        <main
          className={`flex-1 min-w-0 lg:min-h-screen relative flex flex-col ${userDoc?.isAdmin && location.pathname === HOME_PATH ? "notices-below " : ""}${
            isImmersiveMusicRoom ? "overflow-hidden" : ""
          }`}
        >
          {/* 헤더 */}
          {!isImmersiveMusicRoom && (
            <AlchanHeader
              toggleSidebar={toggleSidebar}
              isMobile={isMobile}
              isSidebarCollapsed={isSidebarCollapsed}
              onToggleSidebarCollapse={toggleSidebarCollapse}
              helpButton={
                <Suspense fallback={null}>
                  <HelpButton />
                </Suspense>
              }
            />
          )}

          {/* 알림 배너 5종 — 본문과 같은 폭에서 멈춘다(index.css .app-banner) */}
          {!isImmersiveMusicRoom && (
            <NoticeStrip>
              {/* 📥 깜지벌금 — 낼 깜지가 남은 학생에게, 다 낼 때까지 */}
              <KkamjiDueBanner />
              {/* 경제 이벤트 */}
              <EconomicEventBanner />
              {/* 📢 자동 물가 기본 켜짐 — 선생님에게 한 번 안내 */}
              <AutoPriceNotice />
              {/* 📢 개인정보 처리방침 변경 고지 — 모두에게, 시행 1주 뒤까지 */}
              <PolicyChangeNotice />
              <Suspense fallback={null}>
                {/* 📢 투표 미참여 법안 */}
                <VoteReminderBanner />
                {/* 💸 재정 제한 상태 안내 (순자산 마이너스 / 미상환 대출) */}
                <FinancialRestrictionBanner />
              </Suspense>
              {/* 🏠 받을 월세 */}
              <RentInboxBanner userDoc={userDoc} />
              {waitingPopups.map((id) => (
                <NoticeLine key={id} testId={`waiting-${id}`} {...WAITING_POPUP_LINES[id]} onClick={() => openPopup(id)} />
              ))}
              {/* 👋 사용법 — 저절로 뜨던 환영 창을 여기서 연다 */}
              <WelcomeNotice />
            </NoticeStrip>
          )}
          {/* 콘텐츠 영역 - 🔥 Suspense로 lazy loading 지원 */}
          {/* flex-1: main이 flex-col일 때 남은 수직 공간을 차지 → 푸터가 바닥에 고정 */}
          <div
            className={`w-full flex-1 ${isImmersiveMusicRoom ? "pb-0" : "app-content-wrap"}`}
          >
            <Suspense fallback={<AlchanLoading message="페이지 로딩 중..." />}>
              <Routes>
                {/* 메인 페이지 */}
                <Route
                  path="/dashboard/tasks"
                  element={
                    <ProtectedRoute>
                      <Dashboard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/my-assets"
                  element={
                    <ProtectedRoute>
                      <MyAssets />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/my-profile"
                  element={
                    <ProtectedRoute>
                      <MyProfile />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/coupon-goal"
                  element={
                    <ProtectedRoute>
                      <CouponGoalPage />
                    </ProtectedRoute>
                  }
                />

                {/* 게임 라우트(/learning-games/*)는 2026-08-03 제거 —
                    사이드바 항목도 함께 삭제. 옛 링크는 아래 * 폴백이 처리한다. */}

                {/* 아이템 */}
                <Route
                  path="/learning-sites"
                  element={
                    <ProtectedRoute>
                      <LearningSitesGallery />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/item-shop"
                  element={
                    <ProtectedRoute>
                      <ItemStore />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/my-items"
                  element={
                    <ProtectedRoute>
                      <MyItems />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/item-market"
                  element={
                    <ProtectedRoute>
                      <PersonalShop />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/personal-shop"
                  element={
                    <ProtectedRoute>
                      <PersonalShop />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/group-purchase"
                  element={
                    <ProtectedRoute>
                      <GroupPurchase />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/avatar-shop"
                  element={
                    <ProtectedRoute>
                      <AvatarShop />
                    </ProtectedRoute>
                  }
                />

                {/* 금융 */}
                <Route
                  path="/banking"
                  element={
                    <ProtectedRoute>
                      <Banking />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/stock-trading"
                  element={
                    <ProtectedRoute>
                      <StockExchange />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/auction"
                  element={
                    <ProtectedRoute>
                      <Auction />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/real-estate"
                  element={
                    <ProtectedRoute>
                      <RealEstateRegistry />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/kkamji"
                  element={
                    <ProtectedRoute>
                      <KkamjiPage />
                    </ProtectedRoute>
                  }
                />

                {/* 공공기관 */}
                <Route
                  path="/national-tax"
                  element={
                    <ProtectedRoute>
                      <NationalTaxService classCode={userDoc.classCode} />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/national-assembly"
                  element={
                    <ProtectedRoute>
                      <NationalAssembly />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/court"
                  element={
                    <ProtectedRoute>
                      <Court />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/police"
                  element={
                    <ProtectedRoute>
                      <PoliceStation />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/organization-chart"
                  element={
                    <ProtectedRoute>
                      <OrganizationChart classCode={userDoc.classCode} />
                    </ProtectedRoute>
                  }
                />

                {/* 게시판 */}
                <Route
                  path="/learning-board"
                  element={
                    <ProtectedRoute>
                      <LearningBoard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/personal-board"
                  element={
                    <ProtectedRoute>
                      <PersonalBoard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/learning-board/music-request"
                  element={
                    <ProtectedRoute>
                      <MusicRequest user={user} />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/music-room/:roomId"
                  element={
                    <ProtectedRoute>
                      <MusicRoom user={user} />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/student-request/:roomId"
                  element={<StudentRequest />}
                />

                {/* 관리자 페이지 */}
                <Route
                  path="/admin/app-settings"
                  element={
                    <AdminRoute>
                      <Dashboard adminTabMode="generalSettings" />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/job-settings"
                  element={
                    <AdminRoute>
                      <Dashboard adminTabMode="jobSettings" />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/class-members"
                  element={
                    <AdminRoute>
                      <Dashboard adminTabMode="memberManagement" />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/coupon-transfer"
                  element={
                    <ProtectedRoute>
                      <CouponTransfer />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/money-transfer"
                  element={
                    <ProtectedRoute>
                      <MoneyTransfer />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/approvals"
                  element={
                    <ProtectedRoute>
                      <AdminApprovalPanel />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/job-approvals"
                  element={
                    <ProtectedRoute>
                      <JobApprovalsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/guide"
                  element={
                    <AdminRoute>
                      <TeacherGuide />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/permissions"
                  element={
                    <AdminRoute>
                      <AdminPermissionManager />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/activity-log"
                  element={
                    <AdminRoute>
                      <AdminDatabase />
                    </AdminRoute>
                  }
                />
                {/* /admin/items 는 AdminItemPage 를 **props 없이** 렌더하고 있었다.
                    그런데 AdminItemPage 는 onAddItem/onUpdateItem/classCode 를 전부 부모에게서
                    받아 쓴다(AdminItemPage.js 의 `await onAddItem(itemData)` 는 가드가 없다).
                    즉 화면은 멀쩡히 뜨는데 '추가하기'를 누르면 TypeError 로 죽고 아무것도 저장되지 않았다.
                    사이드바 어디에도 링크가 없어 아무도 안 밟았을 뿐이다.
                    정상 동작하는 진짜 경로는 아이템 상점 안의 관리 패널(ItemStore.js)이므로 그리로 보낸다. */}
                <Route
                  path="/admin/items"
                  element={<Navigate to="/item-shop" replace />}
                />
                <Route
                  path="/admin/learning-apps"
                  element={
                    <AdminRoute>
                      <AppRewardDashboard />
                    </AdminRoute>
                  }
                />
                {/* 🏛️ 알찬광장 — AdminRoute 로 학생을 막는다. 데이터 자체도
                    firestore.rules 의 plazaPosts/plazaApps read 가 isAdmin() 으로 잠겨 있다
                    (화면 가드만 있으면 devtools 로 컬렉션을 그냥 읽을 수 있다). */}
                <Route
                  path="/plaza"
                  element={
                    <AdminRoute>
                      <AlchanPlaza />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/economic-events"
                  element={
                    <AdminRoute>
                      <AdminEconomicEvents />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/kkamji"
                  element={
                    <ProtectedRoute>
                      <KkamjiAdmin />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/tax-settlement"
                  element={
                    <ProtectedRoute>
                      <TaxSettlement />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/economy-report"
                  element={
                    <AdminRoute>
                      <ClassEconomyReport />
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/students"
                  element={
                    <TeacherRoute>
                      <StudentManager />
                    </TeacherRoute>
                  }
                />

                {/* 🔥 앱 관리자(SuperAdmin) 전용 */}
                <Route
                  path="/super-admin"
                  element={
                    <SuperAdminRoute>
                      <SuperAdminDashboard />
                    </SuperAdminRoute>
                  }
                />
                <Route
                  path="/super-admin/avatar-seed"
                  element={
                    <SuperAdminRoute>
                      <AvatarShopSeed />
                    </SuperAdminRoute>
                  }
                />
                <Route
                  path="/super-admin/*"
                  element={
                    <SuperAdminRoute>
                      <SuperAdminDashboard />
                    </SuperAdminRoute>
                  }
                />

                {/* 기본 리다이렉트 */}
                <Route
                  path="/"
                  element={<Navigate to="/dashboard/tasks" replace />}
                />
                <Route
                  path="*"
                  element={<Navigate to="/dashboard/tasks" replace />}
                />
              </Routes>
            </Suspense>
          </div>

          {/* 푸터 - PC만 */}
          {!isImmersiveMusicRoom && (
          <footer className="hidden lg:block py-8 text-center text-sm text-slate-500 font-medium">
            © 2026 알찬 Corp. All rights reserved.
          </footer>
          )}
        </main>

        {/* 모바일 하단 네비게이션 */}
        {!isImmersiveMusicRoom && (
          <MobileNav
            onOpenMenu={toggleSidebar}
            isTeacher={Boolean(userDoc?.isAdmin || userDoc?.isSuperAdmin || userDoc?.isTeacher)}
            isAdmin={Boolean(userDoc?.isAdmin || userDoc?.isSuperAdmin)}
          />
        )}

        {/* PWA 설치 프롬프트 */}
        <PWAInstallPrompt active={activePopup === "install"} onReady={setInstallReady} onClosed={() => closePopup("install")} />

        {/* 오프라인 알림 */}
        {!isOnline && (
          <div role="status" className="fixed left-1/2 -translate-x-1/2 bottom-[76px] lg:bottom-4 max-w-[calc(100vw-24px)] rounded-full px-4 py-2 bg-amber-700 text-white text-sm font-medium z-50 flex items-center justify-center gap-2 shadow-lg pointer-events-none whitespace-nowrap">
            <WifiOff size={16} />
            오프라인이에요 · 일부 기능이 안 될 수 있어요
          </div>
        )}

        {/* 🎓 첫 로그인 닉네임 설정 팝업 (학생 전용) */}
        {activePopup === "nickname" && (
          <Suspense fallback={null}>
            <NicknameSetupPopup />
          </Suspense>
        )}

        {/* 📱 iOS 홈화면 설치 안내 */}
        <Suspense fallback={null}>
          <IOSInstallPrompt active={activePopup === "install"} onReady={setInstallReady} onClosed={() => closePopup("install")} />
        </Suspense>

        {/* 📊 주간 세금 안내 팝업 (학생 전용, pendingTaxSummary가 있을 때만) */}
        {activePopup === "tax" && (
          <Suspense fallback={null}>
            <WeeklyTaxSummaryPopup userDoc={userDoc} userId={userDoc.uid} onClosed={() => closePopup("tax")} />
          </Suspense>
        )}

        {/* 🏠 월세 알림 */}
        {activePopup === "rent" && <RentNotice userDoc={userDoc} userId={userDoc.uid} onClosed={() => closePopup("rent")} />}

        {/* 🎁 출석 보상 팝업 모달 */}
        {activePopup === "daily" && (
          <div
            className="fixed inset-0 flex items-center justify-center p-5 bg-slate-900/30 z-[9999] animate-fadeIn"
            onClick={dismissDailyReward}
          >
            <div
              className="w-full max-w-[400px] animate-slideUp"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-right mb-2">
                <button
                  onClick={dismissDailyReward}
                  aria-label="출석 보상 닫기"
                  className="h-11 w-11 rounded-full border-none cursor-pointer text-lg text-slate-800 flex items-center justify-center ml-auto bg-white"
                >
                  ✕
                </button>
              </div>
              <DailyRewardBanner
                userId={userDoc.uid}
                onClaim={handleDailyRewardClaim}
                onHide={() => closePopup("daily")}
                prefetchedStreakInfo={dailyStreakInfo}
              />
              <div className="mx-auto mt-3 w-fit rounded-full bg-white px-3 py-1 text-center text-[13px] text-slate-800">
                배경을 터치하면 닫힙니다
              </div>
            </div>
          </div>
        )}

        {/* 전역 스타일은 index.css로 이동됨 */}
      </div>
      </MenuLocksProvider>
      </EconomicEventProvider>
    </ItemProvider>
  );
}

// AlchanLoading 컴포넌트 export
export { AlchanLoading };
