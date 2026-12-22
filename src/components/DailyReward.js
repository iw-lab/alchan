// src/components/DailyReward.js - 일일 접속 보상 컴포넌트 (Firestore 동기화)
import { getCurrencyUnit } from "../utils/numberFormatter";
import React, { useState, useEffect } from "react";
import { db, functions } from "../firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { logger } from "../utils/logger";

/**
 * 일일 접속 스트릭 보상 시스템
 * 1일차: 1만원부터 시작
 * 10일차: 10만원
 * 10일 이후: 계속 10만원 유지 (스트릭이 깨지지 않으면)
 * Firestore에 저장하여 기기간 동기화
 */

const STREAK_REWARDS = [
  { day: 1, reward: 10000, icon: "🎁", label: "1일차" },
  { day: 2, reward: 15000, icon: "🎁", label: "2일차" },
  { day: 3, reward: 20000, icon: "🎁", label: "3일차" },
  { day: 4, reward: 30000, icon: "🎁", label: "4일차" },
  { day: 5, reward: 40000, icon: "🎁", label: "5일차" },
  { day: 6, reward: 50000, icon: "🎁", label: "6일차" },
  { day: 7, reward: 60000, icon: "🎉", label: "7일차" },
  { day: 8, reward: 70000, icon: "🎉", label: "8일차" },
  { day: 9, reward: 85000, icon: "🎉", label: "9일차" },
  { day: 10, reward: 100000, icon: "🏆", label: "10일차!" },
];

// 10일 이후 보상
const STREAK_BONUS_AFTER_10 = 100000;

/**
 * Firestore에서 스트릭 정보를 가져옵니다.
 * localStorage 폴백으로 마이그레이션 지원
 */
export async function getStreakInfo(userId) {
  const today = new Date().toDateString();

  const cacheKey = `streakCache_${userId}`;

  try {
    // 1단계: localStorage 캐시 확인 (오늘 이미 보상받았으면 Firestore 안 읽음)
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const data = JSON.parse(cached);
      const lastLogin = new Date(data.lastLogin).toDateString();
      if (lastLogin === today) {
        // 오늘 이미 처리됨 → Firestore 읽기 0회
        return { ...data, isNewDay: false, canClaim: false };
      }
    }

    // 2단계: 캐시 miss → Firestore에서 읽기 (하루 최대 1회)
    const streakRef = doc(db, "users", userId, "meta", "dailyStreak");
    const streakDoc = await getDoc(streakRef);

    let data = null;

    if (streakDoc.exists()) {
      data = streakDoc.data();
    } else {
      // localStorage 마이그레이션 (구버전 호환)
      const oldKey = `dailyStreak_${userId}`;
      const saved = localStorage.getItem(oldKey);
      if (saved) {
        data = JSON.parse(saved);
        await setDoc(streakRef, data);
        localStorage.removeItem(oldKey);
      }
    }

    if (data) {
      // 캐시 갱신
      localStorage.setItem(cacheKey, JSON.stringify(data));

      const lastLogin = new Date(data.lastLogin).toDateString();
      const yesterday = new Date(Date.now() - 86400000).toDateString();

      if (lastLogin === today) {
        return { ...data, isNewDay: false, canClaim: false };
      } else if (lastLogin === yesterday) {
        return {
          streak: data.streak,
          lastLogin: data.lastLogin,
          totalClaimed: data.totalClaimed || 0,
          isNewDay: true,
          canClaim: true,
        };
      } else {
        return {
          streak: 0,
          lastLogin: null,
          totalClaimed: data.totalClaimed || 0,
          isNewDay: true,
          canClaim: true,
          streakBroken: true,
        };
      }
    }
    return { streak: 0, lastLogin: null, totalClaimed: 0, isNewDay: true, canClaim: true };
  } catch (error) {
    logger.error("getStreakInfo error:", error);
    return { streak: 0, lastLogin: null, totalClaimed: 0, isNewDay: true, canClaim: true };
  }
}

/**
 * 스트릭 보상 금액 계산
 */
function getRewardForDay(day) {
  if (day <= 10) {
    return STREAK_REWARDS[day - 1]?.reward || 10000;
  }
  return STREAK_BONUS_AFTER_10;
}

/**
 * 스트릭 보상 수령 — 서버(claimDailyReward CF)가 streak·날짜·보상액을 판정하고
 * cash 지급과 streak 갱신을 한 트랜잭션으로 처리한다.
 *
 * 🔒 2026-07 P2 보안: 기존에는 클라가 streak/보상을 계산하고 별도로 cash를 직접
 *    increment 했다(비원자적 + canClaim 클라판정 → 무한 반복 가능). 이제 지급 권위는
 *    전적으로 서버에 있고, 클라는 결과로 UI/캐시만 갱신한다. cash write는 하지 않는다.
 */
async function claimDailyReward(userId) {
  try {
    // KST 오늘 날짜로 idempotencyKey 구성 → 같은 날 이중클릭 이중지급 차단
    const todayKst = new Date(Date.now() + 9 * 60 * 60 * 1000)
      .toISOString()
      .split("T")[0];
    const call = httpsCallable(functions, "claimDailyReward");
    const res = await call({ idempotencyKey: `daily_${userId}_${todayKst}` });
    const data = res.data || {};

    if (data.success) {
      // localStorage 캐시 갱신 → 이후 getStreakInfo가 Firestore 안 읽음(오늘 받음 표시)
      const newData = {
        streak: data.newStreak,
        lastLogin: new Date().toISOString(),
        totalClaimed: data.totalClaimed || 0,
      };
      localStorage.setItem(`streakCache_${userId}`, JSON.stringify(newData));
    }
    return data;
  } catch (error) {
    // 이미 받은 날(다른 기기에서 받았거나 받는 도중 새로고침) — 이 기기의 낡은 기록을 서버 값으로 바꿔 둔다.
    // 안 바꾸면 앱을 열 때마다 «받기» 팝업이 또 뜬다.
    if (error?.code === "functions/already-exists") {
      localStorage.removeItem(`streakCache_${userId}`);
      await getStreakInfo(userId);
      return { success: false, already: true };
    }
    logger.error("claimDailyReward error:", error);
    return { success: false, message: "보상을 못 받았어요. 인터넷을 확인하고 다시 눌러 주세요." };
  }
}

/**
 * 일일 보상 배너 컴포넌트
 */
/**
 * @param {object} [prefetchedStreakInfo] 이미 `getStreakInfo` 를 부른 호출부가 그 결과를 넘긴다.
 *   AlchanLayout 은 팝업을 띄울지 판단하려고 앱 진입 시 한 번 부르는데, 그 판단이 참이면
 *   배너도 마운트돼 **같은 문서를 또** 읽었다. 넘겨 주면 그 두 번째 읽기가 사라진다.
 *   안 넘어오면 종전대로 직접 읽는다 — MyAssets 처럼 prop 없이 쓰는 호출부가 있다.
 * @param {() => void} [onHide] 배너가 사라질 때(받음·이미 받은 날) 부른다 — 팝업으로 감싼 쪽은 이때 같이 닫아야
 *   빈 팝업이 화면을 덮은 채 남지 않는다.
 */
export function DailyRewardBanner({
  userId,
  onClaim,
  onHide,
  prefetchedStreakInfo = null,
}) {
  const [streakInfo, setStreakInfo] = useState(null);
  const [claimed, setClaimed] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [rewardResult, setRewardResult] = useState(null);
  const [errorText, setErrorText] = useState("");
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const apply = (info) => {
      setStreakInfo(info);
      setIsVisible(info.canClaim);
    };
    if (prefetchedStreakInfo) {
      apply(prefetchedStreakInfo);
      return;
    }
    getStreakInfo(userId).then(apply);
  }, [userId, prefetchedStreakInfo]);

  const handleClaim = async () => {
    // 중복 클릭 가드 — 서버가 idempotency로 이중지급은 막지만, 실패 응답이 성공 UI로
    // 새는 것을 막기 위해 진행 중/완료 상태에서는 재호출하지 않는다.
    if (claiming || claimed) return;
    const hide = () => {
      setIsVisible(false);
      onHide?.();
    };
    setClaiming(true);
    setErrorText("");
    try {
      const result = await claimDailyReward(userId);
      if (result.success) {
        setRewardResult(result);
        setClaimed(true);
        if (onClaim) onClaim(result.reward);
        setTimeout(hide, 5000);
      } else if (result.already) {
        hide();
      } else {
        setErrorText(result.message); // 배너를 남겨 다시 누를 수 있게 한다
      }
    } finally {
      setClaiming(false);
    }
  };

  if (!isVisible || !streakInfo) return null;

  const nextDay = streakInfo.streak + 1;
  const nextReward = getRewardForDay(nextDay);
  const isBigReward = nextDay >= 10;

  return (
    <div
      className="rounded-2xl p-4 sm:p-5 mb-5"
      style={{
        // 받기 전 = 크림·살구빛 도장판(갈색 글자 7:1 이상), 받은 뒤 = 초록
        background: claimed ? "#047857" : "linear-gradient(105deg, #fff4cc 0%, #ffe3c2 55%, #ffd3cf 100%)",
        border: claimed ? "none" : "1px solid #fbcf9b",
        color: claimed ? "#fff" : "#7c2d12",
        animation: "slideDown 0.3s ease-out",
      }}
    >
      {!claimed ? (
        <>
          <div className="flex justify-between items-center gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-4xl sm:text-5xl shrink-0" aria-hidden="true">{isBigReward ? "🏆" : "🎁"}</span>
              <div className="min-w-0">
                <div className="text-base sm:text-lg font-bold break-keep">
                  {nextDay}일차 출석 보상{isBigReward ? " 🔥" : ""}
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold leading-tight" style={{ color: "#9a3412" }}>
                  +{nextReward.toLocaleString()}{getCurrencyUnit()}
                </div>
                {streakInfo.streakBroken && (
                  <div className="text-xs sm:text-sm break-keep">연속 출석이 끊어졌어요. 다시 1일차부터 시작!</div>
                )}
              </div>
            </div>
            <button
              onClick={handleClaim}
              disabled={claiming}
              className="shrink-0 border-none py-3.5 px-5 sm:px-8 rounded-xl text-base font-bold text-white cursor-pointer transition-colors whitespace-nowrap bg-orange-700 hover:bg-orange-800 shadow-md disabled:opacity-70 disabled:cursor-wait"
            >
              {claiming ? "받는 중…" : "받기! 🎉"}
            </button>
          </div>
          {errorText && (
            <div role="alert" className="mt-3 px-3 py-2 rounded-lg text-sm font-semibold text-white bg-red-700">
              {errorText}
            </div>
          )}

          {/* 도장판 — 받은 날은 도장, 오늘은 테두리, 남은 날은 빈칸 */}
          <div className="mt-4 grid grid-cols-10 gap-1 sm:gap-2" role="img" aria-label={`10일 중 ${Math.min(streakInfo.streak, 10)}일 출석`}>
            {STREAK_REWARDS.map((day, idx) => {
              const done = idx < streakInfo.streak;
              const today = idx === streakInfo.streak;
              return (
                <div key={day.day} className="flex justify-center">
                  <span
                    className="flex w-full max-w-[44px] aspect-square items-center justify-center rounded-full text-sm font-extrabold"
                    style={
                      done
                        ? { background: "#c2410c", color: "#fff" }
                        : today
                          ? { background: "#fff", color: "#9a3412", border: "3px solid #ea580c" }
                          : { background: "rgba(255,255,255,0.65)", color: "#9a3412", border: "1px dashed #f0a868" }
                    }
                  >
                    {done ? "✓" : idx === 9 ? "🏆" : idx + 1}
                  </span>
                </div>
              );
            })}
          </div>
          {nextDay > 10 && (
            <div className="text-center mt-2 text-xs font-semibold">
              ✨ 10일 이상 연속 출석 시 매일 10만 {getCurrencyUnit()}!
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-2.5">
          <div className="text-5xl mb-3" style={{ animation: "bounce 0.5s ease" }}>
            {rewardResult?.icon || "🎉"}
          </div>
          <div className="text-white text-3xl font-extrabold mb-2">
            +{rewardResult?.reward?.toLocaleString()}{getCurrencyUnit()}
          </div>
          <div className="text-base font-semibold" style={{ color: "rgba(255,255,255,0.9)" }}>
            🔥 {rewardResult?.newStreak}일 연속 출석!
          </div>
          {rewardResult?.isMilestone && (
            <div
              className="mt-2.5 px-4 py-2 rounded-2xl inline-block text-sm text-white"
              style={{ background: "rgba(255,255,255,0.2)" }}
            >
              🏆 축하합니다! 마일스톤 달성!
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 스트릭 표시 컴포넌트 (컴팩트)
 */
export function StreakDisplay({ userId }) {
  const [streakInfo, setStreakInfo] = useState({ streak: 0 });

  useEffect(() => {
    if (userId) {
      getStreakInfo(userId).then((info) => setStreakInfo(info));
    }
  }, [userId]);

  const currentStreak = streakInfo.streak || 0;

  if (currentStreak === 0) return null;

  return (
    <div
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-sm font-semibold"
      style={{
        background: currentStreak >= 10
          ? "linear-gradient(135deg, #f59e0b20 0%, #ea580c20 100%)"
          : "linear-gradient(135deg, #8b5cf620 0%, #6366f120 100%)",
        border: `1px solid ${currentStreak >= 10 ? "#f59e0b40" : "#8b5cf640"}`,
        color: currentStreak >= 10 ? "#b45309" : "#6d28d9",
      }}
    >
      <span>🔥</span>
      <span>{currentStreak}일 연속</span>
      {currentStreak >= 10 && <span>🏆</span>}
    </div>
  );
}

/**
 * 출석 보상 안내 컴포넌트
 */
export function StreakRewardInfo() {
  return (
    <div
      className="rounded-2xl p-4 bg-white border border-slate-200 shadow-sm mb-6"
    >
      <h4 className="text-sm font-bold mb-3 flex items-center gap-2 text-slate-800">
        🎁 일일 출석 보상 안내
      </h4>
      <div className="flex flex-col gap-1.5">
        {STREAK_REWARDS.map((day) => (
          <div
            key={day.day}
            className="flex justify-between items-center px-2.5 py-1.5 rounded-lg"
            style={{
              background: day.day === 10 ? "#fef3c7" : "transparent",
              border: day.day === 10 ? "1px solid #fcd34d" : "none",
            }}
          >
            <span
              className="text-sm"
              style={{ color: day.day === 10 ? "#b45309" : "#64748b" }}
            >
              {day.icon} {day.label}
            </span>
            <span
              style={{
                color: day.day === 10 ? "#b45309" : "#0f172a",
                fontWeight: day.day === 10 ? "700" : "500",
                fontSize: day.day === 10 ? "15px" : "13px",
              }}
            >
              {day.reward.toLocaleString()}{getCurrencyUnit()}
            </span>
          </div>
        ))}
        <div
          className="mt-2 p-2.5 rounded-xl text-center"
          style={{
            background: "#fef3c7",
            border: "1px solid #fcd34d",
          }}
        >
          <span className="text-sm font-semibold" style={{ color: "#b45309" }}>
            🏆 10일 이후: 매일 100,000{getCurrencyUnit()}!
          </span>
        </div>
      </div>
    </div>
  );
}

