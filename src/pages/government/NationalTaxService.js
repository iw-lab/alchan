// src/NationalTaxService.js
// ========================================
// 국세청 - 관리자(선생님) 현금 = 국고
// ========================================
// 국고는 별도의 문서가 아닌 학급 관리자(선생님)의 현금으로 통합됨
// 모든 세금은 관리자 계정으로 직접 입금됨
// ========================================
import { getCurrencyUnit } from "../../utils/numberFormatter";
import React, { useState, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import { db, getCachedDocument } from "../../firebase";
import { invalidateCache } from "../../firebase/firebaseUtils"; // firebase.js 를 거치면 조각끼리 서로 물린다(빌드 경고)
import {
  doc,
  getDoc,
  updateDoc,
  setDoc,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { usePolling } from "../../hooks/usePolling";
import { useBackClose } from "../../hooks/useBackClose";
import { formatKoreanCurrency } from "../../utils/numberFormatter";
import { useAuth } from "../../contexts/AuthContext";
import { hasAppointedJobTitle, TAX_CHIEF_TITLES } from "../../utils/jobPermissions";
import { logger } from '../../utils/logger';
import { toast } from "../../utils/toast";
import { PageHeader } from "../../components/PageWrapper";
import { LayoutDashboard, Coins, ClipboardList, LineChart, Landmark } from "lucide-react";
import { confirmDialog } from "../../utils/confirmDialog";

const formatDate = (timestamp) => {
  if (!timestamp) return "-";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  if (isNaN(date.getTime())) return "유효하지 않은 날짜";
  return date.toLocaleString("ko-KR");
};

// 세금 정책 필드 표시값 포맷 — 세율은 %, 금액(isAmount)은 원, 주기는 한글.
//   면세 기준처럼 '비율이 아닌 금액' 필드를 %로 찍으면 5억%처럼 보이므로 반드시 분기한다.
const formatTaxFieldValue = (field, value) => {
  if (field.type === "select") {
    return value === "daily" ? "매일" : value === "monthly" ? "매월" : "매주";
  }
  if (field.isAmount) {
    return `${Number(value || 0).toLocaleString()}${getCurrencyUnit()}`;
  }
  const decimals = field.name.includes("propertyHoldingTaxRate") ? 2 : 1;
  return `${((value || 0) * 100).toFixed(decimals)}%`;
};

// 주차 키(KST) — 서버 computeKstWeekKey(UTC 런타임)와 동일 결과를 브라우저 TZ와 무관하게 내려면
//   반드시 UTC getter를 써야 한다. 로컬 getFullYear/월 계산을 쓰면 KST(UTC+9) 브라우저에서 +9h가
//   이중 적용돼 주차가 어긋난다(codex 지적). 쿨다운 배지 표시용(정보성) — 실제 쿨다운은 서버가 판정.
const getKstWeekKey = () => {
  const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const y = kstNow.getUTCFullYear();
  const startUtc = Date.UTC(y, 0, 1);
  return `${y}-W${Math.ceil(((kstNow.getTime() - startUtc) / 86400000 + 1) / 7)}`;
};

// 세수 통계용 (국고 잔액은 관리자 현금에서 가져옴)
const DEFAULT_TREASURY_DATA = {
  totalAmount: 0, // 이 값은 사용하지 않음 - 관리자 현금으로 대체
  stockTaxRevenue: 0,
  stockCommissionRevenue: 0,
  realEstateTransactionTaxRevenue: 0,
  vatRevenue: 0,
  auctionTaxRevenue: 0,
  propertyHoldingTaxRevenue: 0,
  netAssetTaxRevenue: 0,
  itemMarketTaxRevenue: 0,
  incomeTaxRevenue: 0,
  corporateTaxRevenue: 0,
  otherTaxRevenue: 0,
  lastUpdated: null,
};

const DEFAULT_TAX_SETTINGS = {
  netAssetTaxRate: 0.005, // 주간 순자산세율(기본 0.5%)
  netAssetTaxExemption: 0, // 순자산세 면세 기준(원) — 순자산이 이 값을 '초과'하면 과세. 0=모두 과세
  stockTransactionTaxRate: 0.01,
  realEstateTransactionTaxRate: 0.03,
  itemStoreVATRate: 0.1,
  auctionTransactionTaxRate: 0.03,
  propertyHoldingTaxRate: 0.002,
  propertyHoldingTaxInterval: "weekly",
  itemMarketTransactionTaxRate: 0.03,
  lastUpdated: null,
};

const NationalTaxService = ({ classCode }) => {
  const [treasuryData, setTreasuryData] = useState(DEFAULT_TREASURY_DATA);
  const [taxSettings, setTaxSettings] = useState(DEFAULT_TAX_SETTINGS);
  const [adminCash, setAdminCash] = useState(0); // 관리자(선생님) 현금 = 국고
  const [loadingTreasury, setLoadingTreasury] = useState(true);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");

  // 뒤로가기 = 기본 탭(개요)으로
  useBackClose(activeTab !== "overview", () => setActiveTab("overview"));
  const [editableSettings, setEditableSettings] = useState(DEFAULT_TAX_SETTINGS);
  const [collectingTax, setCollectingTax] = useState(false);
  const [lastTaxWeekKey, setLastTaxWeekKey] = useState(null); // 이번 주 징수 여부(governmentSettings)

  // 🔑 역할 판정 — 교사(관리자) / 국세청장(교사 임명 국세청 직원) / 일반 학생.
  //   화면 게이팅 전용이며, 실제 권한(징수·세율편집)은 서버가 재검증한다.
  const { isAdmin, userDoc } = useAuth();
  const isAdminUser = typeof isAdmin === "function" ? isAdmin() : !!isAdmin;

  // 같은 학급 직업 목록 — 정부·경찰서 등과 세션 캐시(jobs:{classCode}) 공유 → 추가 읽기 없음.
  const fetchJobs = useCallback(async () => {
    if (!classCode) return [];
    const jobsRef = collection(db, "jobs");
    const snap = await getDocs(query(jobsRef, where("classCode", "==", classCode)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }, [classCode]);
  const { data: jobs } = usePolling(fetchJobs, {
    interval: 60 * 60 * 1000,
    enabled: !!classCode,
    cacheKey: classCode ? `jobs:${classCode}` : null,
    deps: [classCode],
  });

  // 국세청장 = 교사가 appointedJobIds로 임명한 '국세청 직원'만(자가선택 무효 — 서버와 동일 의미).
  const isTaxOfficer = useMemo(
    () => hasAppointedJobTitle(userDoc, jobs || [], TAX_CHIEF_TITLES),
    [userDoc, jobs],
  );
  const canCollect = isAdminUser || isTaxOfficer; // 징수 버튼 노출 대상
  const canEditPolicy = isAdminUser; // 세율 편집은 교사 전용
  const weekKeyNow = getKstWeekKey();
  const alreadyCollectedThisWeek = !!lastTaxWeekKey && lastTaxWeekKey === weekKeyNow;

  // 관리자(선생님) 현금 가져오기 - 이것이 곧 국고
  const fetchAdminCash = useCallback(async () => {
    if (!classCode) {
      setAdminCash(0);
      return;
    }
    try {
      const usersRef = collection(db, "users");
      const q = query(
        usersRef,
        where("classCode", "==", classCode),
        where("isAdmin", "==", true)
      );
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const adminData = snapshot.docs[0].data();
        setAdminCash(adminData.cash || 0);
      } else {
        setAdminCash(0);
      }
    } catch (error) {
      logger.error(`[${classCode}] 관리자 현금(국고) 로드 실패:`, error);
      setAdminCash(0);
    }
  }, [classCode]);

  // 세수 통계 데이터 가져오기 (참고용 - 국고 잔액은 관리자 현금 사용)
  const fetchTreasuryData = useCallback(async () => {
    if (!classCode) {
      setLoadingTreasury(false);
      setTreasuryData(DEFAULT_TREASURY_DATA);
      return;
    }
    setLoadingTreasury(true);

    // 관리자 현금 먼저 가져오기
    await fetchAdminCash();

    const treasuryRef = doc(db, "nationalTreasuries", classCode);
    try {
      const cached = await getCachedDocument("nationalTreasuries", classCode, 5 * 60 * 1000);
      if (cached) {
        setTreasuryData({ ...DEFAULT_TREASURY_DATA, ...cached });
        setLoadingTreasury(false);
        return;
      }

      const docSnap = await getDoc(treasuryRef);
      if (docSnap.exists()) {
        setTreasuryData({ ...DEFAULT_TREASURY_DATA, ...docSnap.data() });
        invalidateCache(`doc_nationalTreasuries_${classCode}`);
      } else {
        // 세수 통계 문서가 없으면 생성 (국고 잔액은 관리자 현금이므로 totalAmount는 0으로)
        await setDoc(treasuryRef, {
          ...DEFAULT_TREASURY_DATA,
          createdAt: serverTimestamp(),
          lastUpdated: serverTimestamp(),
        });
        invalidateCache(`doc_nationalTreasuries_${classCode}`);
        setTreasuryData({
          ...DEFAULT_TREASURY_DATA,
          lastUpdated: new Date(),
        });
      }
      setLoadingTreasury(false);
    } catch (error) {
      logger.error(`[${classCode}] 세수 통계 데이터 로드 실패:`, error);
      setLoadingTreasury(false);
    }
  }, [classCode, fetchAdminCash]);

  // 🔥 [비용 최적화] 5분 → 15분 (국고 데이터는 자주 안 바뀜)
  const { refetch: refetchTreasury } = usePolling(fetchTreasuryData, { interval: 15 * 60 * 1000, enabled: !!classCode });

  const fetchTaxSettings = useCallback(async () => {
    if (!classCode) {
      setLoadingSettings(false);
      setTaxSettings(DEFAULT_TAX_SETTINGS);
      setEditableSettings(DEFAULT_TAX_SETTINGS);
      return;
    }
    setLoadingSettings(true);
    const settingsRef = doc(db, "governmentSettings", classCode);
    try {
      const cached = await getCachedDocument("governmentSettings", classCode, 5 * 60 * 1000);
      if (cached?.taxSettings) {
        const newSettings = { ...DEFAULT_TAX_SETTINGS, ...cached.taxSettings };
        setTaxSettings(newSettings);
        setEditableSettings(newSettings);
        setLastTaxWeekKey(cached.lastWeeklyTaxWeekKey || null);
        setLoadingSettings(false);
        return;
      }

      const docSnap = await getDoc(settingsRef);
      if (docSnap.exists() && docSnap.data().taxSettings) {
        const newSettings = { ...DEFAULT_TAX_SETTINGS, ...docSnap.data().taxSettings };
        setTaxSettings(newSettings);
        setEditableSettings(newSettings);
        setLastTaxWeekKey(docSnap.data().lastWeeklyTaxWeekKey || null);
        invalidateCache(`doc_governmentSettings_${classCode}`);
      } else if (!isAdminUser) {
        // 설정 문서가 아직 없는 학급 — 학생(국세청장 포함)은 만들 권한이 없다(rules). 기본값으로 보여 주기만 한다
        setTaxSettings(DEFAULT_TAX_SETTINGS);
        setEditableSettings(DEFAULT_TAX_SETTINGS);
      } else {
        await setDoc(settingsRef, {
          taxSettings: {
            ...DEFAULT_TAX_SETTINGS,
            lastUpdated: serverTimestamp(),
          },
        }, { merge: true });
        invalidateCache(`doc_governmentSettings_${classCode}`);
        setTaxSettings(DEFAULT_TAX_SETTINGS);
        setEditableSettings(DEFAULT_TAX_SETTINGS);
      }
      setLoadingSettings(false);
    } catch (error) {
      logger.error(`[${classCode}] 세금 정책 로드 실패:`, error);
      setLoadingSettings(false);
    }
  }, [classCode, isAdminUser]);

  // 🔥 [비용 최적화] 5분 → 1시간 (세금 설정은 거의 안 바뀜)
  const { refetch: refetchSettings } = usePolling(fetchTaxSettings, { interval: 60 * 60 * 1000, enabled: !!classCode });

  const handleSettingChange = (e) => {
    const { name, value } = e.target;
    const numericValue = value === "" ? "" : parseFloat(value);
    setEditableSettings((prev) => ({
      ...prev,
      [name]: numericValue,
    }));
  };

  const handleIntervalChange = (e) => {
    const { name, value } = e.target;
    setEditableSettings((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const saveTaxSettings = async () => {
    if (!classCode) return;
    for (const key in editableSettings) {
      // 면세 기준은 '비율'이 아니라 금액(원) — 0 이상만 허용(음수면 전원 과세로 뒤집힘).
      if (key === "netAssetTaxExemption" && editableSettings[key] !== "") {
        const won = Number(editableSettings[key]);
        if (!Number.isFinite(won) || won < 0) {
          toast.error(
            `순자산세 면세 기준은 0 이상의 금액(${getCurrencyUnit()})이어야 합니다. 현재값: ${editableSettings[key]}`
          );
          return;
        }
      }
      if (
        key.endsWith("Rate") &&
        (editableSettings[key] < 0 || editableSettings[key] > 1)
      ) {
        if (
          editableSettings[key] !== "" &&
          !(key === "itemStoreVATRate" && editableSettings[key] > 1)
        ) {
          toast.error(
            `${key} 세율은 0과 1 사이의 값이어야 합니다 (예: 3%는 0.03). 현재값: ${editableSettings[key]}`
          );
          return;
        }
      }
    }

    const settingsRef = doc(db, "governmentSettings", classCode);
    try {
      await updateDoc(settingsRef, {
        taxSettings: {
          ...editableSettings,
          lastUpdated: serverTimestamp(),
        },
      });
      refetchSettings();
      toast.success("세금 정책이 성공적으로 업데이트되었습니다.");
    } catch (error) {
      logger.error("세금 정책 업데이트 실패:", error);
      toast.error("세금 정책 업데이트 중 오류가 발생했습니다.");
    }
  };

  const handleCollectPropertyTax = async () => {
    if (!classCode) return;
    if (!canCollect) return; // 서버도 재검증하지만 UI에서도 차단

    const confirmMsg = isAdminUser
      ? "이번 주 세금을 지금 징수하시겠습니까?\n" +
        "· 순자산세: 순자산이 있는 모든 학생\n" +
        "· 부동산 보유세: 부동산 소유 학생\n" +
        "(금요일 자동 징수와 동일하게 계산되어 국고로 들어갑니다)"
      : "국세청장 권한으로 이번 주 세금을 징수하시겠습니까?\n" +
        "· 순자산세 + 부동산 보유세를 반 전체에서 걷습니다\n" +
        "· 한 주에 한 번만 징수할 수 있어요 (금요일 자동 징수 포함)";
    // 반 전체에서 현금을 걷고 주 1회만 가능하다 = 되돌릴 수 없다.
    // (메시지를 변수로 조립해서, 리터럴만 보는 자동 분류가 이 건을 놓쳤다.)
    if (!(await confirmDialog(confirmMsg, { danger: true }))) return;

    setCollectingTax(true);
    try {
      // 교사=관리자용 즉시 징수, 국세청장=학생용 CF(권한·주1회 쿨다운 서버 검증).
      // 국고 통계는 클라우드 함수가 직접 갱신하므로 여기서 별도 증가 처리 안 함(중복 방지).
      const { collectWeeklyTaxes, collectWeeklyTaxesAsOfficer } = await import("../../firebase");
      const result = isAdminUser
        ? await collectWeeklyTaxes()
        : await collectWeeklyTaxesAsOfficer();

      if (result?.skipped) {
        setLastTaxWeekKey(result.weekKey || weekKeyNow);
        toast.error("이번 주 세금은 이미 징수되었습니다. 다음 주에 다시 징수할 수 있어요.");
      } else if (result?.success) {
        setLastTaxWeekKey(result.weekKey || weekKeyNow);
        toast.success(`세금 징수 완료!\n처리 학생: ${result.userCount}명\n총 징수액: ${(result.totalCollected || 0).toLocaleString()}${getCurrencyUnit()}`);
        // 캐시 무효화 후 재조회 — 안 하면 묵은 governmentSettings 캐시가 방금 세운 weekKey를 덮어써 배지가 사라짐.
        invalidateCache(`doc_governmentSettings_${classCode}`);
        invalidateCache(`doc_nationalTreasuries_${classCode}`);
        refetchTreasury();
        refetchSettings();
      } else {
        toast.error("세금 징수에 실패했습니다.");
      }
    } catch (error) {
      logger.error("세금 징수 실패:", error);
      toast.error("세금 징수 중 오류가 발생했습니다: " + error.message);
    } finally {
      setCollectingTax(false);
    }
  };

  if (!classCode) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-bold text-slate-800 mb-2">학급 코드가 필요합니다</h2>
        <p className="text-slate-500">
          정부 메뉴에서 국세청 기능을 사용하려면 학급에 먼저 참여해야 합니다.
        </p>
      </div>
    );
  }

  if (loadingTreasury || loadingSettings) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-500 font-medium">국세청 데이터를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  const totalTaxRevenue = Object.keys(treasuryData)
    .filter((key) => key.endsWith("Revenue") && key !== "totalAmount")
    .reduce((sum, key) => sum + (treasuryData[key] || 0), 0);

  const taxPolicyFields = [
    { name: "netAssetTaxRate", label: "주간 순자산세율", type: "number", step: "0.001", min: "0", max: "1" },
    { name: "netAssetTaxExemption", label: `순자산세 면세 기준(${getCurrencyUnit()})`, type: "number", step: "10000", min: "0", isAmount: true },
    { name: "stockTransactionTaxRate", label: "주식 거래세율", type: "number", step: "0.001", min: "0", max: "1" },
    { name: "realEstateTransactionTaxRate", label: "부동산 거래세율", type: "number", step: "0.001", min: "0", max: "1" },
    { name: "itemStoreVATRate", label: "아이템 상점 부가세율", type: "number", step: "0.01", min: "0", max: "1" },
    { name: "auctionTransactionTaxRate", label: "경매장 거래세율", type: "number", step: "0.001", min: "0", max: "1" },
    { name: "propertyHoldingTaxRate", label: "부동산 보유세율", type: "number", step: "0.0001", min: "0", max: "1" },
    { name: "propertyHoldingTaxInterval", label: "부동산 보유세 징수 주기", type: "select", options: ["daily", "weekly", "monthly"] },
    { name: "itemMarketTransactionTaxRate", label: "아이템 시장 거래세율", type: "number", step: "0.001", min: "0", max: "1" },
  ];

  const tabs = [
    { id: "overview", label: "개요", icon: LayoutDashboard },
    { id: "revenue", label: "세수 현황", icon: Coins },
    { id: "policy", label: "세금 정책", icon: ClipboardList },
    { id: "analytics", label: "분석", icon: LineChart },
  ];

  return (
    <div className="space-y-4">
      {/* 제목 줄(2-2) — 제목·아이콘·색은 옆 메뉴(nationalTax). 국세청장 표시는 제목 옆 이름표로. */}
      <PageHeader
        menuId="nationalTax"
        badge={!isAdminUser && isTaxOfficer ? (
          <span className="inline-flex min-h-[28px] items-center rounded-full border border-lime-300 bg-lime-50 px-3 text-sm font-bold text-lime-800">
            🎖️ 국세청장
          </span>
        ) : null}
      />

      {/* 탭 네비게이션 - 세련된 네온 스타일 */}
      <div className="flex gap-2 p-1 rounded-xl" style={{ background: 'rgba(240, 245, 255, 0.6)', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className="flex-1 min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2 sm:py-3 px-1 sm:px-4 rounded-lg font-bold text-sm whitespace-nowrap transition-all duration-300"
            style={activeTab === tab.id
              ? {
                  background: 'rgba(99, 102, 241, 0.2)',
                  color: 'rgb(30, 41, 59)',
                  border: '1px solid rgba(99, 102, 241, 0.3)',
                  boxShadow: '0 0 15px rgba(99, 102, 241, 0.15), inset 0 1px 0 rgba(255,255,255,0.1)',
                  textShadow: '0 0 8px rgba(99, 102, 241, 0.2)',
                  fontFamily: 'Rajdhani, sans-serif',
                  letterSpacing: '0.5px',
                }
              : {
                  background: 'transparent',
                  color: '#475569',
                  border: '1px solid transparent',
                  fontFamily: 'Rajdhani, sans-serif',
                  letterSpacing: '0.5px',
                }
            }
          >
            <tab.icon size={18} aria-hidden="true" className="shrink-0" />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* 개요 탭 */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-4">
            {[
              { icon: "💰", label: "총 국고", value: adminCash, sub: "= 학급 관리자 현금", accent: "#4338ca", bg: "rgba(99, 102, 241, 0.08)", border: "rgba(99, 102, 241, 0.25)" },
              { icon: "📈", label: "주식 거래세 수입", value: treasuryData.stockTaxRevenue, accent: "#2563eb", bg: "rgba(96, 165, 250, 0.08)", border: "rgba(96, 165, 250, 0.25)" },
              { icon: "📊", label: "주식 수수료 수입", value: treasuryData.stockCommissionRevenue, accent: "#4f46e5", bg: "rgba(129, 140, 248, 0.08)", border: "rgba(129, 140, 248, 0.25)" },
              { icon: "🏠", label: "부동산 거래세", value: treasuryData.realEstateTransactionTaxRevenue, accent: "#b45309", bg: "rgba(251, 191, 36, 0.08)", border: "rgba(251, 191, 36, 0.25)" },
              { icon: "🛒", label: "부가세 수입", value: treasuryData.vatRevenue, accent: "#be185d", bg: "rgba(244, 114, 182, 0.08)", border: "rgba(244, 114, 182, 0.25)" },
              { icon: "🔨", label: "경매장 거래세", value: treasuryData.auctionTaxRevenue, accent: "#0e7490", bg: "rgba(34, 211, 238, 0.08)", border: "rgba(34, 211, 238, 0.25)" },
              { icon: "🏘️", label: "부동산 보유세", value: treasuryData.propertyHoldingTaxRevenue, accent: "#4d7c0f", bg: "rgba(163, 230, 53, 0.08)", border: "rgba(163, 230, 53, 0.25)" },
              { icon: "🏦", label: "순자산세", value: treasuryData.netAssetTaxRevenue, accent: "#047857", bg: "rgba(52, 211, 153, 0.08)", border: "rgba(52, 211, 153, 0.25)" },
              { icon: "🏪", label: "아이템 시장세", value: treasuryData.itemMarketTaxRevenue, accent: "#c2410c", bg: "rgba(251, 146, 60, 0.08)", border: "rgba(251, 146, 60, 0.25)" },
            ].map((card) => (
              <div
                key={card.label}
                className="fit-box rounded-xl p-3.5 sm:p-5 transition-all duration-300 hover:scale-[1.02]"
                style={{
                  background: `linear-gradient(135deg, ${card.bg}, rgba(255, 255, 255, 0.9))`,
                  border: `1px solid ${card.border}`,
                  boxShadow: `0 0 12px ${card.bg}`,
                }}
              >
                <p className="text-xs font-semibold mb-2 tracking-wide" style={{ color: card.accent, fontFamily: 'Rajdhani, sans-serif', letterSpacing: '1px' }}>
                  {card.icon} {card.label}
                </p>
                <p className="fit-money fit-money-md font-bold text-slate-800">
                  {formatKoreanCurrency(card.value)}
                </p>
                {card.sub && <p className="text-xs mt-1" style={{ color: '#475569' }}>{card.sub}</p>}
              </div>
            ))}
          </div>

          {/* 주간 세금 수동 징수 — 교사 또는 국세청장(임명 학생)만 노출 */}
          {canCollect && (() => {
            // 국세청장은 주 1회 쿨다운(이미 이번 주 걷혔으면 비활성). 교사는 제한 없음.
            const officerBlocked = !isAdminUser && alreadyCollectedThisWeek;
            const btnDisabled = collectingTax || officerBlocked;
            return (
              <div className="rounded-xl p-5" style={{ background: 'rgba(240, 253, 244, 0.8)', border: '1px solid rgba(163, 230, 53, 0.2)' }}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold mb-1" style={{ color: '#4d7c0f', fontFamily: 'Rajdhani, sans-serif', letterSpacing: '1px' }}>
                      <Landmark size={16} aria-hidden="true" className="inline-block align-[-3px] mr-1" />이번 주 세금 징수
                    </h3>
                    <p className="text-xs" style={{ color: '#475569' }}>
                      순자산세(순자산 있는 모든 학생) + 부동산 보유세를 금요일 자동 징수와 동일하게 걷습니다.
                      {!isAdminUser && " 국세청장은 한 주에 한 번만 징수할 수 있어요."}
                    </p>
                    {officerBlocked && (
                      <p className="text-xs mt-1 font-semibold" style={{ color: '#4d7c0f' }}>
                        ✅ 이번 주 세금은 이미 징수되었습니다 (다음 주에 다시 징수 가능)
                      </p>
                    )}
                  </div>
                  <button
                    onClick={handleCollectPropertyTax}
                    disabled={btnDisabled}
                    className="px-5 py-2.5 rounded-lg font-bold text-sm text-slate-800 transition-all duration-300"
                    style={{
                      background: btnDisabled ? 'rgba(75, 85, 99, 0.3)' : 'rgba(163, 230, 53, 0.3)',
                      border: `1px solid ${btnDisabled ? 'rgba(75, 85, 99, 0.5)' : 'rgba(163, 230, 53, 0.4)'}`,
                      color: btnDisabled ? '#64748b' : '#4d7c0f',
                      cursor: btnDisabled ? 'not-allowed' : 'pointer',
                      fontFamily: 'Rajdhani, sans-serif',
                      letterSpacing: '1px',
                    }}
                  >
                    {collectingTax ? "징수 중..." : officerBlocked ? "이번 주 징수 완료" : "세금 징수"}
                  </button>
                </div>
              </div>
            );
          })()}
          {/* 🧾 세금정산(주간 정산표 사진 → 벌금·상금·쿠폰) — 교사·국세청장(2026-11-17) */}
          {canCollect && (
            <Link to="/admin/tax-settlement" data-tax-settle-link className="block rounded-xl p-4 text-sm font-bold text-emerald-800" style={{ background: 'rgba(236, 253, 245, 0.9)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              🧾 세금정산 — 주간 정산표 사진으로 벌금·상금·쿠폰 넣기 →
            </Link>
          )}

          {/* 최근 업데이트 - 인라인 */}
          <p className="text-xs px-1" style={{ color: '#475569' }}>
            최근 업데이트: {formatDate(treasuryData.lastUpdated)} · 정책: {formatDate(taxSettings.lastUpdated)}
          </p>
        </div>
      )}

      {/* 세수 현황 탭 */}
      {activeTab === "revenue" && (
        <div className="rounded-xl p-6" style={{ background: 'rgba(240, 249, 255, 0.8)', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-lg font-bold" style={{ color: '#6366f1', fontFamily: 'Rajdhani, sans-serif', letterSpacing: '1px' }}>
              <Coins size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />세수 현황 분석
            </h3>
            <div className="text-right">
              <p className="text-xs" style={{ color: '#475569' }}>세수 총합</p>
              <p className="text-xl font-bold text-slate-800" style={{ fontFamily: 'Rajdhani, sans-serif' }}>{formatKoreanCurrency(totalTaxRevenue)}</p>
            </div>
          </div>

          <div className="space-y-3">
            {[
              { label: "주식 거래세", amount: treasuryData.stockTaxRevenue, color: "#2563eb" },
              { label: "주식 수수료", amount: treasuryData.stockCommissionRevenue, color: "#4f46e5" },
              { label: "부동산 거래세", amount: treasuryData.realEstateTransactionTaxRevenue, color: "#b45309" },
              { label: "부가세", amount: treasuryData.vatRevenue, color: "#be185d" },
              { label: "경매장 거래세", amount: treasuryData.auctionTaxRevenue, color: "#0e7490" },
              { label: "부동산 보유세", amount: treasuryData.propertyHoldingTaxRevenue, color: "#4d7c0f" },
              { label: "순자산세", amount: treasuryData.netAssetTaxRevenue, color: "#047857" },
              { label: "아이템 시장세", amount: treasuryData.itemMarketTaxRevenue, color: "#c2410c" },
            ].map((item) => {
              const percentage = totalTaxRevenue > 0 ? ((item.amount / totalTaxRevenue) * 100).toFixed(1) : "0.0";
              return (
                <div key={item.label} className="flex items-center gap-3">
                  <div className="w-28 text-xs font-semibold" style={{ color: item.color, fontFamily: 'Rajdhani, sans-serif' }}>{item.label}</div>
                  <div className="flex-1 h-5 rounded-md overflow-hidden" style={{ background: 'rgba(240, 249, 255, 0.8)', border: '1px solid rgba(203, 213, 225, 0.4)' }}>
                    <div
                      className="h-full rounded-md transition-all duration-700"
                      style={{
                        width: `${Math.max(parseFloat(percentage), 0.5)}%`,
                        background: `linear-gradient(90deg, ${item.color}40, ${item.color}90)`,
                        boxShadow: `0 0 8px ${item.color}30`,
                      }}
                    />
                  </div>
                  <div className="w-36 text-right text-xs">
                    <span className="font-bold text-slate-800">{formatKoreanCurrency(item.amount)}</span>
                    <span className="ml-1.5" style={{ color: '#475569' }}>({percentage}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 세금 정책 탭 */}
      {activeTab === "policy" && (
        <div className="space-y-5">
          <div className="rounded-xl p-6" style={{ background: 'rgba(240, 249, 255, 0.8)', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
            <h3 className="text-lg font-bold mb-5" style={{ color: '#6366f1', fontFamily: 'Rajdhani, sans-serif', letterSpacing: '1px' }}>
              <ClipboardList size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />현행 세금 정책 ({classCode})
            </h3>

            {!canEditPolicy && (
              <p className="text-xs mb-4 px-3 py-2 rounded-lg" style={{ background: 'rgba(99, 102, 241, 0.06)', color: 'rgba(71, 85, 105, 0.85)', border: '1px solid rgba(99, 102, 241, 0.15)' }}>
                ℹ️ 세율은 선생님만 바꿀 수 있어요. 우리 반의 현행 세금 정책을 확인해 보세요.
              </p>
            )}

            {canEditPolicy ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {taxPolicyFields.map((field) => (
                <div key={field.name}>
                  <label className="block text-xs font-bold mb-2" style={{ color: 'rgba(71, 85, 105, 0.9)', fontFamily: 'Rajdhani, sans-serif', letterSpacing: '0.5px' }}>
                    {field.label}
                    <span className="ml-2" style={{ color: '#6366f1', fontWeight: 400 }}>
                      (현재: {formatTaxFieldValue(field, taxSettings[field.name])})
                    </span>
                  </label>
                  {field.type === "select" ? (
                    <select
                      name={field.name}
                      value={editableSettings[field.name] || DEFAULT_TAX_SETTINGS[field.name]}
                      onChange={handleIntervalChange}
                      className="w-full px-4 py-2.5 rounded-lg text-slate-800 text-sm transition-all duration-200"
                      style={{ background: 'rgba(255, 255, 255, 0.9)', border: '1px solid rgba(203, 213, 225, 0.5)', outline: 'none' }}
                      onFocus={(e) => e.target.style.borderColor = 'rgba(99, 102, 241, 0.5)'}
                      onBlur={(e) => e.target.style.borderColor = 'rgba(100, 116, 139, 0.3)'}
                    >
                      {field.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt === "daily" ? "매일" : opt === "weekly" ? "매주" : "매월"}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type}
                      name={field.name}
                      value={editableSettings[field.name] === "" ? "" : editableSettings[field.name]}
                      onChange={handleSettingChange}
                      step={field.step}
                      min={field.min}
                      max={field.max}
                      placeholder={
                        field.isAmount
                          ? `예: 500000 (50만 ${getCurrencyUnit()} 초과분부터 과세, 0=모두 과세)`
                          : `예: ${field.label.includes("부가") ? "0.1 (10%)" : "0.03 (3%)"}`
                      }
                      className="w-full px-4 py-2.5 rounded-lg text-slate-800 text-sm transition-all duration-200"
                      style={{ background: 'rgba(255, 255, 255, 0.9)', border: '1px solid rgba(203, 213, 225, 0.5)', outline: 'none' }}
                      onFocus={(e) => e.target.style.borderColor = 'rgba(99, 102, 241, 0.5)'}
                      onBlur={(e) => e.target.style.borderColor = 'rgba(100, 116, 139, 0.3)'}
                    />
                  )}
                </div>
              ))}
            </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {taxPolicyFields.map((field) => (
                <div
                  key={field.name}
                  className="flex items-center justify-between px-4 py-3 rounded-lg"
                  style={{ background: 'rgba(255, 255, 255, 0.7)', border: '1px solid rgba(203, 213, 225, 0.5)' }}
                >
                  <span className="text-xs font-bold" style={{ color: 'rgba(71, 85, 105, 0.9)', fontFamily: 'Rajdhani, sans-serif' }}>
                    {field.label}
                  </span>
                  <span className="text-sm font-bold" style={{ color: '#6366f1', fontFamily: 'Rajdhani, sans-serif' }}>
                    {formatTaxFieldValue(field, taxSettings[field.name])}
                  </span>
                </div>
              ))}
            </div>
            )}

            {canEditPolicy && (
            <button
              onClick={saveTaxSettings}
              className="mt-5 px-7 py-2.5 rounded-lg font-bold text-sm text-white transition-colors duration-200"
              style={{
                background: '#4f46e5',
                color: '#ffffff',
                border: 'none',
                fontFamily: 'Rajdhani, sans-serif',
                letterSpacing: '1px',
              }}
              onMouseEnter={(e) => {
                e.target.style.background = '#4f46e5';
              }}
              onMouseLeave={(e) => {
                e.target.style.background = '#6366f1';
              }}
            >
              세금 정책 저장
            </button>
            )}
          </div>

        </div>
      )}

      {/* 분석 탭 */}
      {activeTab === "analytics" && (
        <div className="rounded-xl p-6" style={{ background: 'rgba(240, 249, 255, 0.8)', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
          <h3 className="text-lg font-bold mb-5" style={{ color: '#6366f1', fontFamily: 'Rajdhani, sans-serif', letterSpacing: '1px' }}>
            <LineChart size={18} aria-hidden="true" className="inline-block align-[-3px] mr-1" />세수 분석 ({classCode})
          </h3>

          {/* 세수 비율 시각화 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
            {[
              { label: "주식 관련", amount: (treasuryData.stockTaxRevenue || 0) + (treasuryData.stockCommissionRevenue || 0), color: "#2563eb" },
              { label: "부동산 관련", amount: (treasuryData.realEstateTransactionTaxRevenue || 0) + (treasuryData.propertyHoldingTaxRevenue || 0), color: "#b45309" },
              { label: "아이템/상점", amount: (treasuryData.vatRevenue || 0) + (treasuryData.itemMarketTaxRevenue || 0), color: "#be185d" },
              { label: "경매/기타", amount: (treasuryData.auctionTaxRevenue || 0) + (treasuryData.otherTaxRevenue || 0), color: "#0e7490" },
            ].map((cat) => {
              const pct = totalTaxRevenue > 0 ? ((cat.amount / totalTaxRevenue) * 100).toFixed(1) : "0.0";
              return (
                <div key={cat.label} className="rounded-lg p-4 text-center" style={{ background: `${cat.color}08`, border: `1px solid ${cat.color}25` }}>
                  <p className="text-2xl font-bold" style={{ color: cat.color, fontFamily: 'Rajdhani, sans-serif' }}>{pct}%</p>
                  <p className="text-xs mt-1" style={{ color: '#475569' }}>{cat.label}</p>
                  <p className="text-xs font-semibold mt-0.5 text-slate-800">{formatKoreanCurrency(cat.amount)}</p>
                </div>
              );
            })}
          </div>

        </div>
      )}
    </div>
  );
};

export default NationalTaxService;
