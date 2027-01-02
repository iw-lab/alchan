// src/pages/my-profile/MyProfile.js - 내 프로필 페이지
import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { verifyClassCode, db, auth, functions } from "../../firebase";
import { doc, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
 updatePassword,
 EmailAuthProvider,
 reauthenticateWithCredential,
 signOut,
} from "firebase/auth";
import Avatar from "../../components/Avatar";
import { buildAvatarOverlays } from "../../utils/avatarShop";
import { getLevelInfo, LEVEL_THRESHOLDS } from "../../utils/levelSystem";
import {
 evaluateAchievements,
} from "../../utils/achievementSystem";
import { readGoal } from "../../utils/savingsGoal";
import { StreakDisplay, StreakRewardInfo } from "../../components/DailyReward";
import { makeAliasChoices, buildDisplayName } from "../../utils/alias";
import { formatKoreanCurrency } from "../../utils/numberFormatter";
import {
 User,
 Key,
 Building2,
 Trash2,
 LogOut,
 Settings,
 ChevronRight,
} from "lucide-react";
import { toast } from "../../utils/toast";
import { PageHeader } from "../../components/PageWrapper";
import { UserRound, Square, SquareCheck, Dices, AlertTriangle } from "lucide-react";
import { useBackClose } from "../../hooks/useBackClose";

export default function MyProfile() {
 const { user, userDoc, setUserDoc, logout } = useAuth();
 const userId = user?.uid;
 const userName =
 userDoc?.name || userDoc?.nickname || user?.displayName || "사용자";

 const navigate = useNavigate();
 const avatarOverlays = buildAvatarOverlays(userDoc);

 // 계정 설정 모달 상태
 const [showNicknameModal, setShowNicknameModal] = useState(false);
 const [showPasswordModal, setShowPasswordModal] = useState(false);
 const [showClassCodeModal, setShowClassCodeModal] = useState(false);
 const [showDeleteModal, setShowDeleteModal] = useState(false);

 // 입력 상태
 // 🔴 닉네임은 타이핑이 아니라 고르기다 — 자유 입력칸이 있던 동안 학생 45%가 실명을 적었다.
 const [aliasChoices, setAliasChoices] = useState(() => makeAliasChoices(4));
 const [pickedAlias, setPickedAlias] = useState(null);
 const [currentPassword, setCurrentPassword] = useState("");
 const [newPassword, setNewPassword] = useState("");
 const [confirmPassword, setConfirmPassword] = useState("");
 const [newClassCode, setNewClassCode] = useState("");
 const [deleteConfirmText, setDeleteConfirmText] = useState("");
 const [deletePassword, setDeletePassword] = useState("");
 const [isLoading, setIsLoading] = useState(false);
 const [error, setError] = useState("");

 // 자산 계산
 const cash = Number(userDoc?.cash) || 0;
 const stockValue = Number(userDoc?.stockValue) || 0;
 const realEstateValue = Number(userDoc?.realEstateValue) || 0;
 const itemValue = Number(userDoc?.itemValue) || 0;
 const netAssets = cash + stockValue + realEstateValue + itemValue;

 // 레벨 정보
 const levelInfo = getLevelInfo(netAssets);

 // 배지 — 저장하지 않고 지금 상태로 계산한다(utils/achievementSystem.js evaluateAchievements).
 //   여기서 아는 값(순자산·쿠폰·목표)만 넣는다. 통장·주식 배지는 「나의 자산」에서 판정한다.
 const coupons = Number(userDoc?.coupons) || 0;
 const goalSet = !!readGoal(userDoc?.savingsGoal);
 const achievements = useMemo(
 () => evaluateAchievements({ totalAssets: netAssets, coupons, goalSet }).earned,
 [netAssets, coupons, goalSet],
 );

 // 모달 초기화
 const resetModals = () => {
 setPickedAlias(null);
 setCurrentPassword("");
 setNewPassword("");
 setConfirmPassword("");
 setNewClassCode("");
 setDeleteConfirmText("");
 setDeletePassword("");
 setError("");
 setIsLoading(false);
 };

 // 뒤로가기 = 각 모달 닫기(배경 클릭 때와 같은 처리)
 useBackClose(showNicknameModal, () => { setShowNicknameModal(false); resetModals(); });
 useBackClose(showPasswordModal, () => { setShowPasswordModal(false); resetModals(); });
 useBackClose(showClassCodeModal, () => { setShowClassCodeModal(false); resetModals(); });
 useBackClose(showDeleteModal, () => { setShowDeleteModal(false); resetModals(); });

 // 별명 변경 (고른 값만 받는다)
 const handleChangeNickname = async () => {
 if (!pickedAlias) {
 setError("별명을 하나 골라주세요.");
 return;
 }
 // 번호는 여기서 한 번만 합쳐 저장한다 — 이름을 표시하는 곳이 329군데라
 // 표시 시점마다 붙이게 하면 그중 몇 곳은 반드시 빠진다.
 const displayName = buildDisplayName(userDoc?.studentNumber, pickedAlias);

 setIsLoading(true);
 try {
 const userRef = doc(db, "users", userId);
 await updateDoc(userRef, { nickname: pickedAlias, name: displayName, hasSetNickname: true });
 // 로컬 상태도 즉시 갱신
 if (setUserDoc) {
 setUserDoc((prev) => prev ? { ...prev, nickname: pickedAlias, name: displayName, hasSetNickname: true } : prev);
 }
 toast.success("별명이 변경되었습니다.");
 setShowNicknameModal(false);
 resetModals();
 } catch (err) {
 console.error("[MyProfile] 별명 변경 실패:", err);
 setError("별명 변경에 실패했습니다: " + (err.message || err));
 } finally {
 setIsLoading(false);
 }
 };

 // 비밀번호 변경
 const handleChangePassword = async () => {
 if (!currentPassword || !newPassword || !confirmPassword) {
 setError("모든 필드를 입력해주세요.");
 return;
 }
 if (newPassword.length < 6) {
 setError("새 비밀번호는 6자 이상이어야 합니다.");
 return;
 }
 if (newPassword !== confirmPassword) {
 setError("새 비밀번호가 일치하지 않습니다.");
 return;
 }

 setIsLoading(true);
 try {
 const credential = EmailAuthProvider.credential(
 user.email,
 currentPassword,
 );
 await reauthenticateWithCredential(user, credential);
 await updatePassword(user, newPassword);
 toast.success("비밀번호가 변경되었습니다.");
 setShowPasswordModal(false);
 resetModals();
 } catch (err) {
 if (err.code === "auth/wrong-password") {
 setError("현재 비밀번호가 올바르지 않습니다.");
 } else {
 setError("비밀번호 변경에 실패했습니다.");
 }
 } finally {
 setIsLoading(false);
 }
 };

 // 학급 코드 변경
 const handleChangeClassCode = async () => {
 if (!newClassCode.trim()) {
 setError("학급 코드를 입력해주세요.");
 return;
 }

 setIsLoading(true);
 try {
 const isValid = await verifyClassCode(newClassCode.trim());
 if (!isValid) {
 setError("유효하지 않은 학급 코드입니다.");
 setIsLoading(false);
 return;
 }

 const userRef = doc(db, "users", userId);
 await updateDoc(userRef, { classCode: newClassCode.trim() });
 toast.success("학급 코드가 변경되었습니다.");
 setShowClassCodeModal(false);
 resetModals();
 } catch {
 setError("학급 코드 변경에 실패했습니다.");
 } finally {
 setIsLoading(false);
 }
 };

 // 계정 삭제
 const handleDeleteAccount = async () => {
 if (deleteConfirmText !== "계정삭제") {
 setError("'계정삭제'를 정확히 입력해주세요.");
 return;
 }
 if (!deletePassword) {
 setError("비밀번호를 입력해주세요.");
 return;
 }

 setIsLoading(true);
 try {
 // 재인증
 const credential = EmailAuthProvider.credential(
 user.email,
 deletePassword,
 );
 await reauthenticateWithCredential(user, credential);

 // 🗑️ 로그인 계정과 모든 기록을 서버가 지운다. 전에는 로그인 계정을 먼저 지운 뒤
 //    화면에서 문서를 지우려 해서 기록이 남았다(2026-12-30).
 await user.getIdToken(true); // 방금 확인한 비밀번호 시각을 토큰에 싣는다
 await httpsCallable(functions, "deleteAccounts", { timeout: 300000 })({ self: true });
 await signOut(auth);

 toast.success("계정이 삭제되었습니다.");
 } catch (err) {
 if (
 err.code === "auth/wrong-password" ||
 err.code === "auth/invalid-credential"
 ) {
 setError("비밀번호가 올바르지 않습니다.");
 } else {
 setError("계정 삭제에 실패했습니다.");
 }
 } finally {
 setIsLoading(false);
 }
 };

 // 귀한 순으로 이미 정렬돼 있다.
 const sortedAchievements = achievements;
 const bestAchievement = achievements[0] || null;

 if (!user) {
 return (
 <div className="flex items-center justify-center min-h-[400px]">
 <p className="text-slate-500">로그인이 필요합니다.</p>
 </div>
 );
 }

 return (
 <div className="w-full min-h-full">
 <div className="w-full max-w-4xl mx-auto pb-6">
 {/* 제목 줄(2-2) — 내 프로필은 옆 메뉴에 없어 제목을 직접 준다. */}
 <PageHeader title="내 프로필" icon={UserRound} tone="indigo" />

 {/* 프로필 카드 */}
 <div className="bg-white rounded-3xl p-8 mb-6 border border-slate-200 shadow-sm">
 <div className="flex flex-col items-center gap-6">
 {/* 아바타 - 클릭 시 아바타 상점으로 이동 */}
 <div
   className="cursor-pointer hover:opacity-90 transition-opacity"
   onClick={() => navigate("/avatar-shop")}
   title="아바타 상점에서 꾸미기"
 >
   <Avatar shopOverlays={avatarOverlays} size={180} />
 </div>

 {/* 사용자 정보 */}
 <div className="text-center">
 <h2 className="text-2xl font-bold text-slate-800 mb-2">
 {userName}
 </h2>

 {/* 레벨 배지 */}
 <div
 className="inline-flex items-center gap-2 px-4 py-2 rounded-[20px] mb-3"
 style={{
 background: `linear-gradient(135deg, ${levelInfo.color}20 0%, ${levelInfo.color}10 100%)`,
 border: `2px solid ${levelInfo.color}`,
 }}
 >
 <span className="text-xl">{levelInfo.icon}</span>
 <span
 className="font-bold text-sm"
 style={{ color: levelInfo.color }}
 >
 Lv.{levelInfo.level} {levelInfo.title}
 </span>
 </div>

 {/* 최고 업적 */}
 {bestAchievement && (
 <div className="flex items-center justify-center gap-2 mt-2">
 <span className="text-lg">{bestAchievement.icon}</span>
 <span
 className="font-semibold text-[13px]"
 style={{
 color:
 bestAchievement.rarity === "legendary"
 ? "#b45309"
 : bestAchievement.rarity === "epic"
 ? "#7c3aed"
 : bestAchievement.rarity === "rare"
 ? "#2563eb"
 : "#475569",
 }}
 >
 {bestAchievement.name}
 </span>
 </div>
 )}

 {/* 출석 스트릭 */}
 <div className="mt-3">
 <StreakDisplay userId={userId} />
 </div>
 </div>
 </div>
 </div>

 {/* 레벨 진행도 카드 */}
 <div className="bg-white rounded-2xl p-6 mb-6 border border-slate-200 shadow-sm">
 <h3 className="text-indigo-600 text-lg font-bold mb-4 flex items-center gap-2">
 <span>📊</span> 레벨 진행도
 </h3>

 <div className="mb-4">
 <div className="flex justify-between mb-2">
 <span className="text-slate-500 text-sm">
 {levelInfo.icon} Lv.{levelInfo.level} {levelInfo.title}
 </span>
 <span className="text-slate-800 text-sm font-semibold">
 {levelInfo.progress.toFixed(1)}%
 </span>
 </div>
 <div className="h-3 bg-slate-100 rounded-md overflow-hidden">
 <div
 className="h-full rounded-md transition-all duration-500"
 style={{
 width: `${levelInfo.progress}%`,
 background: `linear-gradient(90deg, ${levelInfo.color} 0%, ${levelInfo.color}99 100%)`,
 }}
 />
 </div>
 <div className="flex justify-between mt-2 text-xs text-gray-500">
 <span>현재: {formatKoreanCurrency(netAssets)}</span>
 {levelInfo.level < LEVEL_THRESHOLDS.length - 1 && (
 <span>
 다음:{" "}
 {formatKoreanCurrency(
 LEVEL_THRESHOLDS[levelInfo.level + 1]?.minAssets || 0,
 )}
 </span>
 )}
 </div>
 </div>
 </div>

 {/* 업적 카드 */}
 <div className="bg-white rounded-2xl p-6 mb-6 border border-slate-200 shadow-sm">
 <h3 className="text-indigo-600 text-lg font-bold mb-4 flex items-center gap-2">
 <span>🏆</span> 획득한 업적 ({achievements.length}개)
 </h3>

 {achievements.length === 0 ? (
 <div className="text-center py-8 text-gray-500">
 아직 획득한 업적이 없습니다.
 </div>
 ) : (
 <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
 {sortedAchievements.map((ach) => {
 const achievement = ach;

 const rarityColors = {
 legendary: {
 bg: "#f59e0b20",
 border: "#f59e0b",
 text: "#b45309",
 },
 epic: { bg: "#a78bfa20", border: "#a78bfa", text: "#7c3aed" },
 rare: { bg: "#3b82f620", border: "#3b82f6", text: "#2563eb" },
 common: {
 bg: "#6b728020",
 border: "#6b7280",
 text: "#475569",
 },
 };
 const colors =
 rarityColors[achievement.rarity] || rarityColors.common;

 return (
 <div
 key={ach.id}
 className="rounded-xl p-4 text-center transition-all duration-200"
 style={{
 background: colors.bg,
 border: `2px solid ${colors.border}`,
 }}
 >
 <div className="text-[32px] mb-2">{achievement.icon}</div>
 <div
 className="text-xs font-semibold mb-1"
 style={{ color: colors.text }}
 >
 {achievement.name}
 </div>
 <div className="text-[11.5px] text-gray-500">
 {achievement.description}
 </div>
 </div>
 );
 })}
 </div>
 )}
 </div>

 {/* 출석 보상 안내 */}
 <StreakRewardInfo />

 {/* 계정 설정 섹션 */}
 <div className="bg-white rounded-2xl p-6 mb-6 border border-slate-200 shadow-sm">
 <h3 className="text-indigo-600 text-lg font-bold mb-4 flex items-center gap-2">
 <Settings size={20} /> 계정 설정
 </h3>

 <div className="flex flex-col gap-2">
 {/* 현재 학급 코드 표시 */}
 <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 mb-2">
 <div className="flex justify-between items-center">
 <span className="text-slate-500 text-sm">현재 학급 코드</span>
 <span className="text-slate-800 text-base font-semibold">
 {userDoc?.classCode || "없음"}
 </span>
 </div>
 </div>

 {/* 닉네임 변경 */}
 <button
 onClick={() => {
 setShowNicknameModal(true);
 setError("");
 }}
 className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer transition-all duration-200 hover:border-[#a78bfa]/50"
 >
 <User size={20} className="text-[#a78bfa]" />
 <span className="text-slate-800 text-sm flex-1 text-left">
 별명 바꾸기
 </span>
 <ChevronRight size={18} className="text-gray-500" />
 </button>

 {/* 비밀번호 변경 */}
 <button
 onClick={() => {
 setShowPasswordModal(true);
 setError("");
 }}
 className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer transition-all duration-200 hover:border-[#a78bfa]/50"
 >
 <Key size={20} className="text-[#a78bfa]" />
 <span className="text-slate-800 text-sm flex-1 text-left">
 비밀번호 변경
 </span>
 <ChevronRight size={18} className="text-gray-500" />
 </button>

 {/* 🏫 Phase1(2026-07-19): 학급 코드 변경은 슈퍼관리자 전용(교사 자기-classCode 변경=cross-class hop 봉인). rules도 일치. */}
 {userDoc?.isSuperAdmin && (
 <button
 onClick={() => {
 setShowClassCodeModal(true);
 setError("");
 }}
 className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer transition-all duration-200 hover:border-[#a78bfa]/50"
 >
 <Building2 size={20} className="text-[#a78bfa]" />
 <span className="text-slate-800 text-sm flex-1 text-left">
 학급 코드 변경
 </span>
 <ChevronRight size={18} className="text-gray-500" />
 </button>
 )}

 {/* 로그아웃 */}
 <button
 onClick={logout}
 className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer transition-all duration-200 hover:border-gray-500 mt-2"
 >
 <LogOut size={20} className="text-slate-500" />
 <span className="text-slate-800 text-sm flex-1 text-left">
 로그아웃
 </span>
 <ChevronRight size={18} className="text-gray-500" />
 </button>

 {/* 🔒 batch7-f: 계정 삭제는 관리자 전용(학생 self-delete=재생성-리셋 마스터키 차단, 사용자 결정).
     학생 계정삭제는 교사가 StudentManager로 처리. rules users delete도 isAdmin()으로 잠금됨. */}
 {(userDoc?.isAdmin || userDoc?.isTeacher || userDoc?.isSuperAdmin) && (
 <button
 onClick={() => {
 setShowDeleteModal(true);
 setError("");
 }}
 className="flex items-center gap-3 p-4 bg-red-500/10 rounded-xl border border-red-500/30 cursor-pointer transition-all duration-200 hover:border-red-500/60"
 >
 <Trash2 size={20} className="text-red-500" />
 <span className="text-red-500 text-sm flex-1 text-left">
 계정 삭제
 </span>
 <ChevronRight size={18} className="text-red-500" />
 </button>
 )}
 </div>
 </div>
 </div>

 {/* 닉네임 변경 모달 */}
 {showNicknameModal && (
 <div
 className="fixed inset-0 bg-black/80 flex items-center justify-center z-[2000] p-5"
 onClick={() => {
 setShowNicknameModal(false);
 resetModals();
 }}
 >
 <div
 className="bg-white rounded-2xl p-6 max-w-[400px] w-full border border-slate-200 shadow-xl"
 onClick={(e) => e.stopPropagation()}
 >
 <h3 className="text-slate-800 text-lg font-bold mb-1">
 별명 바꾸기
 </h3>
 <p className="text-slate-500 text-xs mb-4">
 마음에 드는 게 없으면 다시 뽑을 수 있어요
 </p>
 <div className="grid grid-cols-1 gap-2 mb-2">
 {aliasChoices.map((c) => {
 const isPicked = pickedAlias === c;
 return (
 <button
 key={c}
 type="button"
 onClick={() => {
 setPickedAlias(c);
 setError("");
 }}
 disabled={isLoading}
 className={
 "w-full p-3 rounded-xl text-sm text-left cursor-pointer border transition-colors " +
 (isPicked
 ? "bg-indigo-50 border-indigo-400 text-indigo-900 font-semibold"
 : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50")
 }
 >
 {isPicked
 ? <SquareCheck size={18} aria-hidden="true" className="inline-block align-[-4px] mr-2 text-indigo-700" />
 : <Square size={18} aria-hidden="true" className="inline-block align-[-4px] mr-2 text-slate-500" />}
 {buildDisplayName(userDoc?.studentNumber, c)}
 </button>
 );
 })}
 </div>
 <button
 type="button"
 onClick={() => {
 setAliasChoices(makeAliasChoices(4));
 setPickedAlias(null);
 setError("");
 }}
 disabled={isLoading}
 className="w-full min-h-[44px] p-2 mb-3 rounded-xl text-indigo-700 text-sm cursor-pointer bg-white border border-dashed border-indigo-300 hover:bg-indigo-50"
 >
 <Dices size={16} aria-hidden="true" className="inline-block align-[-3px] mr-1" />
 다시 뽑기
 </button>
 {error && <p className="text-red-500 text-[13px] mb-3">{error}</p>}
 <div className="flex gap-2.5">
 <button
 onClick={() => {
 setShowNicknameModal(false);
 resetModals();
 }}
 className="flex-1 p-3 bg-slate-100 border border-slate-200 rounded-[10px] text-slate-700 text-sm cursor-pointer hover:bg-slate-200"
 >
 취소
 </button>
 <button
 onClick={handleChangeNickname}
 disabled={isLoading}
 className="flex-1 p-3 bg-indigo-500 hover:bg-indigo-600 border-none rounded-[10px] text-white text-sm font-semibold cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
 >
 {isLoading ? "변경 중..." : "이걸로 할래요"}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* 비밀번호 변경 모달 */}
 {showPasswordModal && (
 <div
 className="fixed inset-0 bg-black/80 flex items-center justify-center z-[2000] p-5"
 onClick={() => {
 setShowPasswordModal(false);
 resetModals();
 }}
 >
 <div
 className="bg-white rounded-2xl p-6 max-w-[400px] w-full border border-slate-200 shadow-xl"
 onClick={(e) => e.stopPropagation()}
 >
 <h3 className="text-slate-800 text-lg font-bold mb-5">
 비밀번호 변경
 </h3>
 <input
 type="password"
 value={currentPassword}
 onChange={(e) => setCurrentPassword(e.target.value)}
 placeholder="현재 비밀번호"
 className="w-full p-3.5 bg-white border border-slate-200 rounded-xl text-slate-800 text-sm mb-2.5 focus:border-indigo-400 focus:outline-none"
 />
 <input
 type="password"
 value={newPassword}
 onChange={(e) => setNewPassword(e.target.value)}
 placeholder="새 비밀번호 (6자 이상)"
 className="w-full p-3.5 bg-white border border-slate-200 rounded-xl text-slate-800 text-sm mb-2.5 focus:border-indigo-400 focus:outline-none"
 />
 <input
 type="password"
 value={confirmPassword}
 onChange={(e) => setConfirmPassword(e.target.value)}
 placeholder="새 비밀번호 확인"
 className="w-full p-3.5 bg-white border border-slate-200 rounded-xl text-slate-800 text-sm mb-3 focus:border-indigo-400 focus:outline-none"
 />
 {error && <p className="text-red-500 text-[13px] mb-3">{error}</p>}
 <div className="flex gap-2.5">
 <button
 onClick={() => {
 setShowPasswordModal(false);
 resetModals();
 }}
 className="flex-1 p-3 bg-slate-100 border border-slate-200 rounded-[10px] text-slate-700 text-sm cursor-pointer hover:bg-slate-200"
 >
 취소
 </button>
 <button
 onClick={handleChangePassword}
 disabled={isLoading}
 className="flex-1 p-3 bg-indigo-500 hover:bg-indigo-600 border-none rounded-[10px] text-white text-sm font-semibold cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
 >
 {isLoading ? "변경 중..." : "변경"}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* 학급 코드 변경 모달 */}
 {showClassCodeModal && (
 <div
 className="fixed inset-0 bg-black/80 flex items-center justify-center z-[2000] p-5"
 onClick={() => {
 setShowClassCodeModal(false);
 resetModals();
 }}
 >
 <div
 className="bg-white rounded-2xl p-6 max-w-[400px] w-full border border-slate-200 shadow-xl"
 onClick={(e) => e.stopPropagation()}
 >
 <h3 className="text-slate-800 text-lg font-bold mb-5">
 학급 코드 변경
 </h3>
 <p className="text-slate-500 text-[13px] mb-4">
 현재 학급:{" "}
 <span className="text-indigo-600 font-semibold">
 {userDoc?.classCode || "없음"}
 </span>
 </p>
 <input
 type="text"
 value={newClassCode}
 onChange={(e) => setNewClassCode(e.target.value.toUpperCase())}
 placeholder="새 학급 코드"
 className="w-full p-3.5 bg-white border border-slate-200 rounded-xl text-slate-800 text-sm mb-3 uppercase focus:border-indigo-400 focus:outline-none"
 />
 {error && <p className="text-red-500 text-[13px] mb-3">{error}</p>}
 <div className="flex gap-2.5">
 <button
 onClick={() => {
 setShowClassCodeModal(false);
 resetModals();
 }}
 className="flex-1 p-3 bg-slate-100 border border-slate-200 rounded-[10px] text-slate-700 text-sm cursor-pointer hover:bg-slate-200"
 >
 취소
 </button>
 <button
 onClick={handleChangeClassCode}
 disabled={isLoading}
 className="flex-1 p-3 bg-indigo-500 hover:bg-indigo-600 border-none rounded-[10px] text-white text-sm font-semibold cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
 >
 {isLoading ? "변경 중..." : "변경"}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* 계정 삭제 모달 */}
 {showDeleteModal && (
 <div
 className="fixed inset-0 bg-black/80 flex items-center justify-center z-[2000] p-5"
 onClick={() => {
 setShowDeleteModal(false);
 resetModals();
 }}
 >
 <div
 className="bg-white rounded-2xl p-6 max-w-[400px] w-full border-2 border-red-300 shadow-xl"
 onClick={(e) => e.stopPropagation()}
 >
 <h3 className="text-red-700 text-lg font-bold mb-4">
 <AlertTriangle size={20} aria-hidden="true" className="inline-block align-[-4px] mr-1" />
 계정 삭제
 </h3>
 <p className="text-slate-500 text-[13px] mb-4 leading-relaxed">
 계정을 삭제하면 모든 데이터가 영구적으로 삭제되며 복구할 수
 없습니다. 정말 삭제하시려면 아래에{" "}
 <span className="text-red-500 font-semibold">'계정삭제'</span>를
 입력하세요.
 </p>
 <input
 type="text"
 value={deleteConfirmText}
 onChange={(e) => setDeleteConfirmText(e.target.value)}
 placeholder="계정삭제"
 className="w-full p-3.5 bg-white border-2 border-red-300 rounded-xl text-slate-800 text-sm mb-2.5 focus:outline-none"
 />
 <input
 type="password"
 value={deletePassword}
 onChange={(e) => setDeletePassword(e.target.value)}
 placeholder="비밀번호 확인"
 className="w-full p-3.5 bg-white border-2 border-red-300 rounded-xl text-slate-800 text-sm mb-3 focus:outline-none"
 />
 {error && <p className="text-red-500 text-[13px] mb-3">{error}</p>}
 <div className="flex gap-2.5">
 <button
 onClick={() => {
 setShowDeleteModal(false);
 resetModals();
 }}
 className="flex-1 p-3 bg-slate-100 border border-slate-200 rounded-[10px] text-slate-700 text-sm cursor-pointer hover:bg-slate-200"
 >
 취소
 </button>
 <button
 onClick={handleDeleteAccount}
 disabled={isLoading || deleteConfirmText !== "계정삭제"}
 className={`flex-1 p-3 border-none rounded-[10px] text-slate-800 text-sm font-semibold cursor-pointer disabled:cursor-not-allowed ${
 deleteConfirmText === "계정삭제"
 ? "bg-red-500 opacity-100"
 : "bg-slate-300 opacity-60"
 } ${isLoading ? "opacity-50" : ""}`}
 >
 {isLoading ? "삭제 중..." : "삭제"}
 </button>
 </div>
 </div>
 </div>
 )}
 </div>
 );
}
