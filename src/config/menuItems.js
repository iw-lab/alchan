// 메뉴 정의 — 옆 메뉴(AlchanSidebar)·주소 잠금(AlchanLayout)·화면 제목 줄(PageWrapper.PageHeader)이 함께 본다.
import {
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
    icon: ReceiptText,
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
export const CATEGORY_LABELS = {
  main: "메인",
  economy: "경제",
  society: "사회",
  community: "커뮤니티",
  delegation: "위임 기능",
  admin: "관리",
  superadmin: "앱 관리",
};

// 메뉴 색 — 본문 제목 줄·카드와 같은 이름표(index.css .tone-*). 글자를 못 읽어도 색·그림으로 찾는다.
const MENU_TONES = {
  green: ["financeCategory", "moneyTransfer", "delegatedMoneyTransfer", "banking", "myAssets", "groupPurchase", "nationalTax"],
  pink: ["couponTransfer", "delegatedCouponTransfer", "boardCategory", "couponGoal", "alchanPlaza", "personalShop", "personalBoard"],
  amber: ["itemsCategory", "kkamji", "delegatedKkamji", "studentManagement", "economicEvents", "itemStore", "myItems", "auction", "kkamjiMarket"],
  sky: ["publicCategory", "jobApprovals", "delegatedJobApprovals", "learningApps", "taxSettlement", "delegatedTaxSettlement", "realEstate", "nationalAssembly", "policeStation", "learningBoard"],
  violet: ["learningSitesCategory", "economyReport", "permissionManager", "teacherGuide", "avatarShop", "court", "musicRequest"],
  slate: ["adminSettings", "adminCategory", "activityLog", "superAdminCategory", "superAdminDashboard"],
};
const TONE_OF = Object.fromEntries(Object.entries(MENU_TONES).flatMap(([t, ids]) => ids.map((id) => [id, t])));
export const menuTone = (id) => TONE_OF[id] || "indigo";

/** 화면 제목 = 옆 메뉴 이름에서 «알찬 » 머리말만 뺀 것. 이름을 두 곳에 적으면 반드시 갈라진다. */
export const plainMenuLabel = (label = "") => String(label).replace(/^알찬\s+/, "");
export const menuItemById = (id) => ALCHAN_MENU_ITEMS.find((i) => i.id === id) || null;
