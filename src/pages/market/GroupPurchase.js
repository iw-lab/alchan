// src/pages/market/GroupPurchase.js
// 함께구매 - 학급 친구들과 함께 모금하여 아이템을 구매하는 기능
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { useItems } from "../../contexts/ItemContext";
import { useCurrency } from "../../contexts/CurrencyContext";
import {
  db,
  doc,
  collection,
  addDoc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  serverTimestamp,
  functions,
} from "../../firebase";
import { httpsCallable } from "firebase/functions";
import {
  Users,
  Plus,
  HandCoins,
  Trophy,
  Clock,
  X,
  ChevronDown,
  ChevronUp,
  Trash2,
  AlertCircle,
} from "lucide-react";
import { formatKoreanNumber } from "../../utils/numberFormatter";
import {
  isNetAssetsNegative,
  NEGATIVE_ASSETS_MESSAGE,
} from "../../utils/netAssets";
import { logger } from "../../utils/logger";
import { toast } from "../../utils/toast";
import { confirmDialog } from "../../utils/confirmDialog";
import { useBackClose } from "../../hooks/useBackClose";
import { currentNickname } from "../../utils/displayName";

// completeGroupPurchase Cloud Function 도입 시점(2026-05-18, 1643a13).
// 그 이전 캠페인은 클라이언트가 직접 지급했고 awardedAt 을 남기지 않으므로,
// 필드 부재를 '지급 실패'로 읽으면 과거 기록 전부가 거짓 경고가 된다.
// 라이브 검증(2026-08-24): 이 시점 이전 완료 6건 전부 awardedAt 부재,
// 이후 완료 9건 전부 존재 — 경계에 걸치는 기록 0건.
const AWARD_FLAG_SINCE = Date.parse("2026-05-18T00:00:00+09:00");

const toMillis = (t) =>
  t?.toDate ? t.toDate().getTime() : t ? Date.parse(t) : NaN;

// 완료 캠페인인데 지급 CF 가 끝나지 않은 경우(= 학생이 아이템을 못 받음)를 판정한다.
// CF 도입 이전 기록은 판정 근거가 없으므로 실패로 보지 않는다.
const isAwardFailed = (c) => {
  if (c.status !== "completed" || c.awardedAt) return false;
  const done = toMillis(c.completedAt);
  return !Number.isNaN(done) && done >= AWARD_FLAG_SINCE;
};

export default function GroupPurchase() {
  const { user, userDoc, isAdmin, optimisticUpdate, allClassMembers } = useAuth();
  // 선생님이 남의 함께구매를 지우는 단추는 위쪽 «관리»를 켠 때만(spec 1-6). 들어올 때 늘 꺼짐.
  const [manageMode, setManageMode] = useState(false);
  // 글쓴이·참여자·당첨자는 문서에 굳은 이름이 아니라 지금 별명으로(spec 1-9)
  const nameOf = (memberId) => currentNickname(memberId, allClassMembers);
  const { items } = useItems() || { items: [] };
  const { currencyUnit } = useCurrency?.() || { currencyUnit: "알찬" };
  const classCode = userDoc?.classCode;

  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [contributeModal, setContributeModal] = useState(null);
  const [contributeAmount, setContributeAmount] = useState("");
  // 🚨 중복 결제 방지 lock
  const [isContributing, setIsContributing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [filter, setFilter] = useState("active"); // active, completed, all

  // 새 캠페인 폼
  const [newCampaign, setNewCampaign] = useState({
    itemName: "",
    itemIcon: "🎁",
    itemDescription: "",
    targetPrice: "",
    useStoreItem: false,
    selectedItemId: "",
  });

  // 캠페인 목록 로드
  const fetchCampaigns = useCallback(async () => {
    if (!classCode) return;
    try {
      const q = query(
        collection(db, "groupPurchases"),
        where("classCode", "==", classCode),
        orderBy("createdAt", "desc"),
      );
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setCampaigns(list);
    } catch (err) {
      logger.error("함께구매 로드 실패:", err);
    } finally {
      setLoading(false);
    }
  }, [classCode]);

  useEffect(() => {
    fetchCampaigns();
  }, [fetchCampaigns]);

  // 🔥 진행 중 캠페인의 targetPrice를 상점 현재가로 실시간 동기화
  // 상점 가격 인상/인하 시 함께구매도 자동으로 따라감
  // ⚠️ 완료 캠페인은 제외 — 저장된 targetPrice 는 '달성 당시 목표가'라는 과거 사실이다.
  //    게다가 completeGroupPurchase 는 지급하며 재고를 보충하고 상점가를 인상하므로,
  //    동기화하면 완료 처리 자신이 자기 진행률을 100%→50% 로 깨뜨린다(2026-08-24 실측).
  const enrichedCampaigns = useMemo(() => {
    if (!items || items.length === 0) return campaigns;
    return campaigns.map((c) => {
      if (c.status === "completed") return c;
      if (!c.selectedItemId) return c;
      const storeItem = items.find((i) => i.id === c.selectedItemId);
      const currentShopPrice = Number(storeItem?.price) || 0;
      if (currentShopPrice <= 0) return c;
      // 상점 가격이 저장된 targetPrice와 다르면 override
      if (currentShopPrice !== Number(c.targetPrice)) {
        return { ...c, targetPrice: currentShopPrice };
      }
      return c;
    });
  }, [campaigns, items]);

  // 캠페인 생성
  const handleCreate = async () => {
    if (!newCampaign.selectedItemId) {
      toast.error("아이템을 먼저 선택해주세요.");
      return;
    }

    // 🔥 상점 아이템의 현재 가격 강제 사용 + 같은 아이템에 대해 1건만 허용
    let currentShopPrice = 0;
    try {
      const storeItemRef = doc(db, "storeItems", newCampaign.selectedItemId);
      const storeItemSnap = await getDoc(storeItemRef);
      if (!storeItemSnap.exists()) {
        toast.error("상점에서 아이템을 찾을 수 없습니다.");
        return;
      }
      const storeData = storeItemSnap.data();
      currentShopPrice = Number(storeData.price) || 0;
      if (currentShopPrice <= 0) {
        toast.error("유효한 가격이 없는 아이템입니다.");
        return;
      }

      // 해당 아이템에 대해 이미 진행 중인 캠페인이 있으면 차단 (학급 내)
      const dupQuery = query(
        collection(db, "groupPurchases"),
        where("selectedItemId", "==", newCampaign.selectedItemId),
        where("classCode", "==", classCode),
        where("status", "==", "active"),
      );
      const dupSnap = await getDocs(dupQuery);
      if (!dupSnap.empty) {
        toast.error(
          "이미 같은 아이템의 함께구매가 진행 중입니다. 완료되거나 취소된 후에 새로 만들 수 있습니다.\n(한 번에 한 건만 허용됨)",
        );
        return;
      }
    } catch (err) {
      logger.error("캠페인 사전 체크 실패:", err);
      toast.error("캠페인 생성 전 확인에 실패했습니다.");
      return;
    }

    try {
      await addDoc(collection(db, "groupPurchases"), {
        classCode,
        itemName: newCampaign.itemName.trim(),
        itemIcon: newCampaign.itemIcon || "🎁",
        itemDescription: newCampaign.itemDescription.trim(),
        selectedItemId: newCampaign.selectedItemId || null,
        // 🔥 목표 가격은 상점 현재 가격으로 강제 고정 (사용자 입력 무시)
        targetPrice: currentShopPrice,
        currentAmount: 0,
        initiatorId: user.uid,
        initiatorName: userDoc?.name || "알 수 없음",
        contributors: [],
        status: "active",
        createdAt: serverTimestamp(),
        completedAt: null,
        winnerId: null,
        winnerName: null,
      });
      setShowCreateModal(false);
      setNewCampaign({
        itemName: "",
        itemIcon: "🎁",
        itemDescription: "",
        targetPrice: "",
        useStoreItem: false,
        selectedItemId: "",
      });
      fetchCampaigns();
    } catch (err) {
      logger.error("함께구매 생성 실패:", err);
      toast.error("생성에 실패했습니다.");
    }
  };

  // 기여(모금 참여)
  const handleContribute = async () => {
    // 🚨 중복 결제 방지 — 이미 처리 중이면 무시
    if (isContributing) {
      logger.warn?.("[GroupPurchase] handleContribute 중복 호출 차단");
      return;
    }
    setIsContributing(true);

    const amount = parseInt(contributeAmount);
    if (!amount || amount <= 0 || !contributeModal) {
      setIsContributing(false);
      return;
    }

    const campaign = contributeModal;
    const remaining = campaign.targetPrice - campaign.currentAmount;
    const actualAmount = Math.min(amount, remaining);

    if ((userDoc?.cash || 0) < actualAmount) {
      setIsContributing(false);
      toast.error(
        `모으는 중이에요. ${formatKoreanNumber(actualAmount - (userDoc?.cash || 0))}${currencyUnit} 더 모으면 참여할 수 있어요.`,
      );
      return;
    }

    // 순자산(자산-대출미상환금) 마이너스면 참여 금지
    if (await isNetAssetsNegative(userDoc)) {
      setIsContributing(false);
      toast.error(NEGATIVE_ASSETS_MESSAGE);
      return;
    }

    // 🔥 낙관적 업데이트: 즉시 현금 차감 표시
    const finalAmount = actualAmount;
    if (optimisticUpdate) {
      optimisticUpdate({ cash: -finalAmount });
    }

    let transactionCommitted = false;
    try {
      // 구매자 cash 차감 + 캠페인 기여자/진행도 갱신을 서버(joinGroupPurchase CF)에서 원자 처리.
      //   (구 클라 runTransaction의 cash 직접 write 제거 → batch6-e)
      const joinFn = httpsCallable(functions, "joinGroupPurchase");
      const joinResp = await joinFn({
        campaignId: campaign.id,
        amount: actualAmount,
        idempotencyKey: crypto.randomUUID(),
      });
      const result = joinResp?.data || {};

      // 트랜잭션 커밋 성공 - 이후 에러는 cash 롤백 대상이 아님
      transactionCommitted = true;

      // 목표 달성 시: 서버사이드 Cloud Function으로 위임
      //   - 아이템 지급 (서버 권한)
      //   - storeItems 재고/가격 갱신 (admin SDK)
      //   - 관리자 cash 입금 + 재고보충비 차감
      //   - VAT 기록, activity_logs (winner + admin)
      if (result?.isCompleted) {
        try {
          const completeFn = httpsCallable(functions, "completeGroupPurchase");
          const cfResult = await completeFn({ campaignId: campaign.id });
          if (cfResult?.data?.alreadyAwarded) {
            // 이미 처리됨 - 알림 생략
          } else {
            toast.success(
              `🎉 목표 달성! ${nameOf(result.winnerId)}님이 최다 기여자로 '${campaign.itemName}'을(를) 획득했습니다!`,
            );
          }
        } catch (cfErr) {
          logger.error("함께구매 완료 처리(CF) 실패:", cfErr);
          // 🔒 P4(2026-07-18): 구 폴백(클라가 winner 인벤토리 직접 지급)은 inventory rules 잠금
          //   (batch7-e, create/update if false) 후 winner 본인·관리자 포함 항상 403이라 dead-effect였다.
          //   지급은 joinGroupPurchase/completeGroupPurchase CF(Admin SDK) 전용 — CF 실패 시 서버 재처리 안내만.
          toast.error(
            "목표는 달성했지만 아이템 지급 중 오류가 발생했어요. 선생님께 말해 주세요.",
          );
        }
      }

      setContributeModal(null);
      setContributeAmount("");
      fetchCampaigns();
    } catch (err) {
      // 트랜잭션 커밋 전 실패만 롤백 (커밋 후 후처리 오류는 cash 무관)
      if (!transactionCommitted && optimisticUpdate) {
        optimisticUpdate({ cash: finalAmount });
      }
      logger.error("모금 참여 실패:", err);
      toast.error(err.message || "참여에 실패했습니다.");
    } finally {
      setIsContributing(false);
    }
  };

  // 캠페인 삭제 (관리자 또는 생성자)
  const handleDelete = async (campaign) => {
    if (
      !(await confirmDialog(
        "정말 삭제하시겠습니까? 진행 중인 모금은 참여자에게 환불되며, 이미 지급 완료된 캠페인은 환불되지 않습니다.", { danger: true }))
    )
      return;
    if (isDeleting) return; // 더블클릭 재진입 차단
    setIsDeleting(true);

    try {
      // 환불(미지급 캠페인만) + 삭제를 서버(deleteGroupPurchase CF)에서 원자 처리.
      //   (구 클라 절대값 cash 덮어쓰기 레이스 + 완료 캠페인 환불 민팅 버그 제거 → batch6-e)
      const deleteFn = httpsCallable(functions, "deleteGroupPurchase");
      await deleteFn({ campaignId: campaign.id });
      fetchCampaigns();
    } catch (err) {
      logger.error("함께구매 삭제 실패:", err);
      toast.error(err.message || "삭제에 실패했습니다.");
    } finally {
      setIsDeleting(false);
    }
  };

  // 필터된 캠페인
  const filtered = enrichedCampaigns.filter((c) => {
    if (filter === "active") return c.status === "active";
    if (filter === "completed") return c.status === "completed";
    return true;
  });

  // 진행률 계산
  const getProgress = (c) =>
    Math.min(100, Math.round((c.currentAmount / c.targetPrice) * 100));

  // 내 기여금
  const getMyContribution = (c) => {
    const me = c.contributors?.find((x) => x.userId === user?.uid);
    return me?.amount || 0;
  };

  // 상점 아이템 선택 시 폼 자동 채우기
  const handleSelectStoreItem = (itemId) => {
    const item = items?.find((i) => i.id === itemId);
    if (item) {
      setNewCampaign((prev) => ({
        ...prev,
        selectedItemId: itemId,
        itemName: item.name,
        itemIcon: item.icon || "🎁",
        itemDescription: item.description || "",
        targetPrice: String(item.price || ""),
      }));
    }
  };

  // 뒤로가기 = 모달 닫기(기존 닫기 단추와 동일)
  useBackClose(showCreateModal, () => setShowCreateModal(false));
  useBackClose(!!contributeModal, () => setContributeModal(null));

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 border-2 border-cyber-cyan border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full px-4 md:px-6 lg:px-8 py-6 space-y-6">
      {/* 헤더 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-500/30 flex items-center justify-center">
            <Users className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">함께구매</h1>
            <p className="text-xs text-slate-500">
              친구들과 모금하고, 최다 기여자가 아이템을 획득해요!
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
        {isAdmin() && (
          <button
            type="button"
            onClick={() => setManageMode((on) => !on)}
            aria-pressed={manageMode}
            data-testid="group-manage-toggle"
            className={`flex shrink-0 items-center px-3.5 min-h-[44px] whitespace-nowrap rounded-xl text-sm font-bold border transition-all ${
              manageMode
                ? "bg-indigo-600 text-white border-indigo-700"
                : "bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50"
            }`}
          >
            관리
          </button>
        )}
        <button
          onClick={() => setShowCreateModal(true)}
          className="flex shrink-0 items-center gap-1.5 px-3.5 min-h-[44px] whitespace-nowrap rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition-all hover:scale-105 shadow-lg shadow-indigo-500/20"
        >
          <Plus className="w-4 h-4" />새 함께구매
        </button>
        </div>
      </div>

      {/* 필터 탭 */}
      <div className="flex gap-2">
        {[
          { key: "active", label: "진행중", icon: Clock },
          { key: "completed", label: "완료", icon: Trophy },
          { key: "all", label: "전체", icon: Users },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
              filter === key
                ? "bg-indigo-500/20 text-indigo-600 border border-indigo-500/30"
                : "bg-slate-100 text-slate-500 border border-transparent hover:bg-slate-200"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* 캠페인 목록 */}
      {filtered.length === 0 ? (
        <div className="text-center py-16">
          <div className="text-5xl mb-4 opacity-50">🤝</div>
          <p className="text-slate-500 text-lg font-medium">
            {filter === "active"
              ? "진행 중인 함께구매가 없습니다"
              : filter === "completed"
                ? "완료된 함께구매가 없습니다"
                : "함께구매 내역이 없습니다"}
          </p>
          <p className="text-gray-500 text-sm mt-1">
            새 함께구매를 시작해보세요!
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((campaign) => {
            const progress = getProgress(campaign);
            const myAmount = getMyContribution(campaign);
            const isCompleted = campaign.status === "completed";
            const awardFailed = isAwardFailed(campaign);
            const isExpanded = expandedId === campaign.id;
            // 내가 연 함께구매는 늘 지울 수 있고, 선생님이 남의 것을 지우는 단추는 «관리»를 켠 때만
            const canDelete =
              campaign.initiatorId === user?.uid || (isAdmin() && manageMode);
            const remaining = campaign.targetPrice - campaign.currentAmount;

            return (
              <div
                key={campaign.id}
                className={`rounded-2xl border transition-all ${
                  isCompleted
                    ? "bg-emerald-50 border-emerald-300"
                    : "bg-white border-slate-200 hover:border-indigo-500/30"
                }`}
              >
                {/* 메인 카드 */}
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    {/* 아이콘 */}
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center text-2xl flex-shrink-0 ${
                        isCompleted
                          ? "bg-emerald-500/20"
                          : "bg-indigo-500/10 border border-indigo-500/20"
                      }`}
                    >
                      {campaign.itemIcon}
                    </div>

                    {/* 내용 */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="text-base font-bold text-slate-800 truncate">
                          {campaign.itemName}
                        </h3>
                        {isCompleted && (
                          <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 text-xs font-bold">
                            <Trophy className="w-3 h-3" />
                            달성
                          </span>
                        )}
                        {isCompleted && (campaign.winnerId || campaign.winnerName) && (
                          <span
                            className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold ${
                              awardFailed
                                ? "bg-red-500/20 text-red-600"
                                : "bg-amber-500/20 text-amber-600"
                            }`}
                          >
                            {awardFailed ? "⚠️" : "🏆"} {nameOf(campaign.winnerId)}
                          </span>
                        )}
                      </div>

                      {campaign.itemDescription && (
                        <p className="text-xs text-slate-500 mb-2 line-clamp-1">
                          {campaign.itemDescription}
                        </p>
                      )}

                      {/* 진행 바 */}
                      <div className="relative h-3 bg-slate-100 rounded-full overflow-hidden mb-2">
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${
                            isCompleted
                              ? "bg-emerald-600"
                              : "bg-indigo-600"
                          }`}
                          style={{ width: `${progress}%` }}
                        />
                        <div className="absolute inset-0 flex items-center justify-center">
                          <span className="text-[11.5px] font-bold text-slate-800">
                            {progress}%
                          </span>
                        </div>
                      </div>

                      {/* 금액 정보 */}
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500">
                          {formatKoreanNumber(campaign.currentAmount)}
                          {currencyUnit} /{" "}
                          {formatKoreanNumber(campaign.targetPrice)}
                          {currencyUnit}
                        </span>
                        <span className="text-gray-500">
                          참여 {campaign.contributors?.length || 0}명
                        </span>
                      </div>

                      {/* 내 기여 */}
                      {myAmount > 0 && (
                        <div className="mt-1.5 text-xs text-indigo-600">
                          내 기여: {formatKoreanNumber(myAmount)}
                          {currencyUnit}
                        </div>
                      )}
                    </div>

                    {/* 참여/상세 버튼 */}
                    <div className="flex flex-col gap-1.5 flex-shrink-0">
                      {!isCompleted && (
                        <button
                          onClick={() => {
                            setContributeModal(campaign);
                            setContributeAmount("");
                          }}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all"
                        >
                          <HandCoins className="w-3.5 h-3.5" />
                          참여
                        </button>
                      )}
                      <button
                        onClick={() =>
                          setExpandedId(isExpanded ? null : campaign.id)
                        }
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 text-xs transition-all"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        상세
                      </button>
                    </div>
                  </div>
                </div>

                {/* 상세 패널 */}
                {isExpanded && (
                  <div className="px-4 pb-4 border-t border-slate-200 pt-3 space-y-3">
                    <div className="text-xs text-gray-500">
                      시작: {nameOf(campaign.initiatorId)} ·{" "}
                      {campaign.createdAt?.toDate
                        ? campaign.createdAt
                            .toDate()
                            .toLocaleDateString("ko-KR")
                        : ""}
                    </div>

                    {/* 당첨자 안내 */}
                    {isCompleted && (campaign.winnerId || campaign.winnerName) && (
                      <div
                        className={`flex items-center gap-2 border rounded-lg px-3 py-2.5 ${
                          awardFailed
                            ? "bg-red-500/10 border-red-500/20"
                            : "bg-amber-500/10 border-amber-500/20"
                        }`}
                      >
                        <span className="text-lg">
                          {awardFailed ? "⚠️" : "🏆"}
                        </span>
                        <div>
                          <p
                            className={`text-sm font-bold ${
                              awardFailed ? "text-red-600" : "text-amber-600"
                            }`}
                          >
                            {awardFailed ? "당첨자" : "아이템 획득"}:{" "}
                            {nameOf(campaign.winnerId)}
                          </p>
                          <p
                            className={`text-xs ${
                              awardFailed ? "text-red-600" : "text-amber-600"
                            }`}
                          >
                            {awardFailed
                              ? "지급이 완료되지 않았어요 — 선생님 확인이 필요해요"
                              : "최다 기여자에게 아이템이 지급되었습니다"}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* 참여자 목록 */}
                    {campaign.contributors?.length > 0 && (
                      <div>
                        <p className="text-xs font-bold text-slate-600 mb-2">
                          참여자 ({campaign.contributors.length}명)
                        </p>
                        <div className="space-y-1.5">
                          {[...campaign.contributors]
                            .sort((a, b) => {
                              if (b.amount !== a.amount)
                                return b.amount - a.amount;
                              const aT =
                                a.firstContributedAt || a.contributedAt;
                              const bT =
                                b.firstContributedAt || b.contributedAt;
                              const aMs =
                                aT?.toMillis?.() || aT?.getTime?.() || 0;
                              const bMs =
                                bT?.toMillis?.() || bT?.getTime?.() || 0;
                              return aMs - bMs;
                            })
                            .map((c, i) => {
                              const isWinner = campaign.winnerId === c.userId;
                              return (
                                <div
                                  key={i}
                                  className={`flex items-center justify-between rounded-lg px-3 py-2 ${isWinner ? "bg-amber-500/10 border border-amber-500/20" : "bg-slate-100"}`}
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-600">
                                      {i === 0
                                        ? "🥇"
                                        : i === 1
                                          ? "🥈"
                                          : i === 2
                                            ? "🥉"
                                            : `${i + 1}.`}
                                    </span>
                                    <span
                                      className={`text-sm ${isWinner ? "text-amber-600 font-bold" : "text-slate-800"}`}
                                    >
                                      {nameOf(c.userId)}
                                    </span>
                                  </div>
                                  <span
                                    className={`text-sm font-bold ${isWinner ? "text-amber-600" : "text-indigo-600"}`}
                                  >
                                    {formatKoreanNumber(c.amount)}
                                    {currencyUnit}
                                  </span>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    {/* 남은 금액 */}
                    {!isCompleted && remaining > 0 && (
                      <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                        <AlertCircle className="w-4 h-4 text-amber-700 flex-shrink-0" />
                        <span className="text-xs text-amber-800">
                          목표까지{" "}
                          <strong>
                            {formatKoreanNumber(remaining)}
                            {currencyUnit}
                          </strong>{" "}
                          더 필요합니다
                        </span>
                      </div>
                    )}

                    {/* 삭제 버튼 */}
                    {canDelete && (
                      <button
                        onClick={() => handleDelete(campaign)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-600 text-xs font-medium transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        삭제 (환불 처리)
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ========== 새 캠페인 생성 모달 ========== */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="w-full max-w-md bg-white border border-indigo-500/30 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 모달 헤더 */}
            <div className="flex items-center justify-between px-5 py-4 bg-indigo-50 border-b border-indigo-500/20">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Plus className="w-5 h-5 text-indigo-600" />새 함께구매
              </h2>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* 상점 아이템 선택 (필수) */}
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  아이템 선택 *
                </label>
                <select
                  value={newCampaign.selectedItemId}
                  onChange={(e) => handleSelectStoreItem(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-800 text-sm focus:border-indigo-500/50 focus:outline-none [&>option]:bg-white [&>option]:text-slate-800"
                >
                  <option value="">-- 아이템을 선택하세요 --</option>
                  {(items || [])
                    .filter((i) => i.available !== false)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.icon || "🎁"} {i.name} -{" "}
                        {formatKoreanNumber(i.price)}
                        {currencyUnit}
                      </option>
                    ))}
                </select>
              </div>

              {/* 선택된 아이템 미리보기 */}
              {newCampaign.selectedItemId && (
                <div className="flex items-center gap-3 bg-indigo-500/10 border border-indigo-500/20 rounded-xl p-3">
                  <span className="text-2xl">{newCampaign.itemIcon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-800">
                      {newCampaign.itemName}
                    </p>
                    {newCampaign.itemDescription && (
                      <p className="text-xs text-slate-500 truncate">
                        {newCampaign.itemDescription}
                      </p>
                    )}
                    <p className="text-xs text-indigo-600 font-bold mt-0.5">
                      목표: {formatKoreanNumber(newCampaign.targetPrice)}
                      {currencyUnit}
                    </p>
                  </div>
                </div>
              )}

              {/* 목표 금액 (상점 가격으로 자동 고정) */}
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  목표 금액 (상점 현재 가격 자동 적용)
                </label>
                <div className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-sm font-bold">
                  {newCampaign.selectedItemId
                    ? `${formatKoreanNumber(newCampaign.targetPrice)}${currencyUnit}`
                    : "아이템을 먼저 선택하세요"}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  💡 품절 시 자동 가격 상승이 함께구매에도 적용됩니다.
                  한 아이템은 한 번에 한 건만 진행 가능합니다.
                </p>
              </div>

              {/* 생성 버튼 */}
              <button
                onClick={handleCreate}
                disabled={
                  !newCampaign.selectedItemId ||
                  !newCampaign.targetPrice ||
                  parseInt(newCampaign.targetPrice) <= 0
                }
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm transition-all"
              >
                함께구매 시작하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========== 모금 참여 모달 ========== */}
      {contributeModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setContributeModal(null)}
        >
          <div
            className="w-full max-w-sm bg-white border border-indigo-500/30 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-indigo-50 border-b border-indigo-500/20">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <HandCoins className="w-5 h-5 text-indigo-600" />
                모금 참여
              </h2>
            </div>

            <div className="p-5 space-y-4">
              {/* 캠페인 정보 */}
              <div className="flex items-center gap-3 bg-slate-100 rounded-xl p-3">
                <span className="text-2xl">{contributeModal.itemIcon}</span>
                <div>
                  <p className="text-sm font-bold text-slate-800">
                    {contributeModal.itemName}
                  </p>
                  <p className="text-xs text-slate-500">
                    남은 금액:{" "}
                    {formatKoreanNumber(
                      contributeModal.targetPrice -
                        contributeModal.currentAmount,
                    )}
                    {currencyUnit}
                  </p>
                </div>
              </div>

              {/* 내 잔액 */}
              <div className="text-xs text-slate-500">
                내 잔액:{" "}
                <span className="text-slate-800 font-bold">
                  {formatKoreanNumber(userDoc?.cash || 0)}
                  {currencyUnit}
                </span>
              </div>

              {/* 금액 입력 */}
              <div className="relative">
                <input
                  type="number"
                  value={contributeAmount}
                  onChange={(e) => setContributeAmount(e.target.value)}
                  className="w-full px-3 py-3 pr-14 rounded-xl bg-white border border-slate-200 text-slate-800 text-lg font-bold focus:border-indigo-500/50 focus:outline-none text-center"
                  placeholder="0"
                  min="1"
                  max={Math.min(
                    userDoc?.cash || 0,
                    contributeModal.targetPrice - contributeModal.currentAmount,
                  )}
                  autoFocus
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">
                  {currencyUnit}
                </span>
              </div>

              {/* 빠른 금액 버튼 */}
              <div className="flex gap-2">
                {[100, 500, 1000, 5000].map((amt) => (
                  <button
                    key={amt}
                    onClick={() => setContributeAmount(String(amt))}
                    className="flex-1 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-500/20 text-slate-600 text-xs font-medium transition-all"
                  >
                    {formatKoreanNumber(amt)}
                  </button>
                ))}
              </div>

              {/* 전액 투입 */}
              <button
                onClick={() => {
                  const max = Math.min(
                    userDoc?.cash || 0,
                    contributeModal.targetPrice - contributeModal.currentAmount,
                  );
                  setContributeAmount(String(max));
                }}
                className="w-full py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-medium transition-all"
              >
                남은 금액 전부 참여
              </button>

              {/* 참여 버튼 */}
              <div className="flex gap-2">
                <button
                  onClick={() => setContributeModal(null)}
                  className="flex-1 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 font-bold text-sm transition-all"
                >
                  취소
                </button>
                <button
                  onClick={handleContribute}
                  disabled={
                    isContributing ||
                    !contributeAmount ||
                    parseInt(contributeAmount) <= 0 ||
                    parseInt(contributeAmount) > (userDoc?.cash || 0)
                  }
                  className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm transition-all"
                >
                  {isContributing ? "처리 중..." : "참여하기"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
