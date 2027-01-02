// src/ParkingAccount.js
import React, { useState, useEffect, useCallback, useRef } from "react";
import { kstDateString } from "../../utils/kstDate";
import {
  db,
  doc,
  serverTimestamp,
  increment,
  runTransaction,
  onSnapshot,
  collection,
  getDocs,
  deleteDoc,
  query,
  where,
  limit,
  functions,
  httpsCallable,
} from "../../firebase";
import { format, differenceInCalendarDays, startOfDay } from "date-fns";
import {
 PiggyBank,
 Landmark,
 HandCoins,
 Wallet,
 X,
 TrendingUp,
} from "lucide-react";
import {
 formatKoreanCurrency,
 getCurrencyUnit,
} from "../../utils/numberFormatter";
import { logActivity, ACTIVITY_TYPES } from "../../utils/firestoreHelpers";
import { useCurrency } from "../../contexts/CurrencyContext";
import {
 isNetAssetsNegative,
 NEGATIVE_ASSETS_MESSAGE,
 invalidateAssetCaches,
} from "../../utils/netAssets";

import { logger } from "../../utils/logger";
import { fetchCreditRecord, fetchFinanceSwitches } from "../../firebase/db/finance";
import { creditGrade, loanTerms } from "../../utils/creditGrade";
import { useBackClose } from "../../hooks/useBackClose";
import { confirmDialog } from "../../utils/confirmDialog";
// 선생님(관리자) 계정 찾기 - 같은 학급의 관리자
const getTeacherAccount = async (classCode) => {
 if (!classCode) return null;

 try {
 const usersRef = collection(db, "users");
 const q = query(
 usersRef,
 where("classCode", "==", classCode),
 where("isAdmin", "==", true),
 limit(1),
 );
 const snapshot = await getDocs(q);

 if (!snapshot.empty) {
 const teacherDoc = snapshot.docs[0];
 return {
 id: teacherDoc.id,
 ...teacherDoc.data(),
 };
 }
 return null;
 } catch (error) {
 logger.error("선생님 계정 조회 오류:", error);
 return null;
 }
};

// --- Tailwind class helpers ---
const cls = {
 container: "font-sans bg-transparent min-h-0",
 message: (type) =>
 `px-5 py-4 rounded-xl mb-7 text-center text-base font-medium shadow-sm ${
 type === "error"
 ? "text-red-700 bg-red-50 border border-red-200"
 : type === "loan"
 ? "text-amber-800 bg-amber-50 border border-amber-200"
 : "text-emerald-700 bg-emerald-50 border border-emerald-200"
 }`,
 grid: "grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 xl:gap-5 w-full items-start",
 card: "bg-white shadow-sm rounded-2xl p-4 lg:p-5 xl:p-6 border border-slate-200 min-w-0",
 cardHeader: "flex items-center gap-3 mb-4 pb-3 border-b border-slate-900/10",
 cardTitle:
 "text-lg sm:text-xl font-bold text-slate-800 tracking-tight",
 tabContainer: "flex border-b-2 border-slate-200 mb-4 gap-1 sm:gap-2 overflow-x-auto",
 tabButton: (isActive) =>
 `px-3.5 sm:px-6 py-3 min-h-[44px] border-none cursor-pointer text-[15px] sm:text-[17px] whitespace-nowrap shrink-0 rounded-t-lg transition-all duration-200 -mb-0.5 ${
 isActive
 ? "bg-indigo-50 font-bold text-indigo-600 border-b-[3px] border-b-indigo-500"
 : "font-medium text-slate-600 border-b-[3px] border-b-transparent hover:text-slate-800"
 }`,
 button: (disabled, variant = "primary") =>
 `text-white px-5 py-3 min-h-[44px] rounded-xl border-none text-[15px] font-semibold whitespace-nowrap transition-all duration-200 ${
 disabled
 ? "cursor-not-allowed opacity-50"
 : "cursor-pointer shadow-md hover:-translate-y-0.5 hover:shadow-lg"
 } ${
 variant === "primary"
 ? "bg-indigo-500 hover:bg-indigo-600"
 : variant === "danger"
 ? "bg-red-500 hover:bg-red-600"
 : variant === "success"
 ? "bg-emerald-600 hover:bg-emerald-700"
 : variant === "loan"
 ? "bg-amber-700 hover:bg-amber-800"
 : "bg-slate-400 hover:bg-slate-500"
 }`,
 noProduct: "text-center text-slate-600 py-5 text-sm",
 input:
 "w-full py-3.5 px-4 bg-slate-50 border-2 border-slate-200 rounded-xl mb-4 text-base text-slate-800 transition-colors duration-200 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100",
 modalOverlay:
 "fixed inset-0 bg-black/40 flex items-center justify-center z-[1000] p-4",
 modalContent:
 "bg-white p-5 sm:p-8 rounded-2xl w-full max-w-[450px] max-h-[calc(100dvh-2rem)] overflow-y-auto relative shadow-2xl border border-slate-200 text-slate-700",
 modalTitle:
 "text-xl font-bold mb-5 pr-9 text-slate-800",
 modalCloseBtn:
 "absolute top-3 right-3 w-10 h-10 flex items-center justify-center bg-transparent border-none cursor-pointer text-slate-600 transition-colors duration-200 hover:text-slate-800",
};

// --- Helper Functions & Sub-Components ---
const formatCurrency = (amount) =>
 typeof amount === "number" ? Math.round(amount).toLocaleString() : "0";

// 화폐 단위를 포함한 금액 포맷 헬퍼
const formatCurrencyWithUnit = (amount) =>
 `${formatCurrency(amount)}${getCurrencyUnit()}`;

// 일복리 계산
const calculateCompoundInterest = (principal, dailyRate, days) => {
 if (principal <= 0 || !dailyRate || days <= 0)
 return { interest: 0, total: principal };
 const total = principal * Math.pow(1 + dailyRate / 100, days);
 const interest = total - principal;
 return { interest: Math.round(interest), total: Math.round(total) };
};

// 적금 이자 계산: 매일 납입 시 각 납입금이 남은 기간만큼 복리
// Day 0 → termInDays일간 이자, Day 1 → (termInDays-1)일간 이자, ...
const calculateSavingsInterest = (dailyAmount, dailyRate, termInDays, depositsCount) => {
 if (!dailyAmount || !dailyRate || termInDays <= 0)
 return { interest: 0, total: 0, totalDeposited: 0 };
 const r = dailyRate / 100;
 const actualDeposits = depositsCount != null ? depositsCount : termInDays;
 let total = 0;
 for (let i = 0; i < actualDeposits; i++) {
 const daysOfInterest = termInDays - i;
 total += dailyAmount * Math.pow(1 + r, daysOfInterest);
 }
 const totalDeposited = dailyAmount * actualDeposits;
 return {
 interest: Math.round(total - totalDeposited),
 total: Math.round(total),
 totalDeposited,
 };
};

// 일일 이자 계산 (메모이제이션으로 최적화)
const calculateDailyInterest = (principal, dailyRate) => {
 return Math.round(principal * (dailyRate / 100));
};

const ICON_MAP = {
 parking: <Wallet size={28} className="text-sky-700" />,
 deposits: <Landmark size={28} className="text-emerald-600" />,
 savings: <PiggyBank size={28} className="text-violet-600" />,
 loans: <HandCoins size={28} className="text-red-600" />,
};

// 대출 경과 이자 계산 (시작일 또는 마지막 상환일부터 현재까지)
const calculateAccruedLoanInterest = (balance, dailyRate, startDate, lastRepaymentDate) => {
 const baseDate = lastRepaymentDate
 ? new Date(lastRepaymentDate?.toDate ? lastRepaymentDate.toDate() : lastRepaymentDate)
 : new Date(startDate?.toDate ? startDate.toDate() : startDate);
 const elapsedDays = Math.max(0, differenceInCalendarDays(new Date(), baseDate));
 if (elapsedDays <= 0 || balance <= 0 || !dailyRate) return { interest: 0, total: balance, elapsedDays: 0 };
 const total = balance * Math.pow(1 + dailyRate / 100, elapsedDays);
 const interest = Math.round(total - balance);
 return { interest, total: Math.round(total), elapsedDays };
};

export const SubscribedProductItem = ({ product, onCancel, onMaturity, onLoanRepay }) => {
 const isMatured = product.maturityDate && startOfDay(new Date()) >= startOfDay(new Date(product.maturityDate));
 const daysRemaining = product.maturityDate
 ? Math.max(0, differenceInCalendarDays(new Date(product.maturityDate), new Date()))
 : 0;
 const isSavings = product.type === "savings";
 const isLoan = product.type === "loan";

 // 적금: dailyAmount 기반 계산 / 예금·대출: 기존 방식
 const dailyAmount = product.dailyAmount || 0;
 const depositsCount = product.depositsCount || 0;
 const totalDeposited = product.totalDeposited || product.balance;

 let interest, total;
 if (isSavings && dailyAmount > 0) {
 const result = calculateSavingsInterest(dailyAmount, product.rate, product.termInDays, product.termInDays);
 interest = result.interest;
 total = result.total;
 } else {
 const result = calculateCompoundInterest(product.balance, product.rate, product.termInDays);
 interest = result.interest;
 total = result.total;
 }

 // 대출: 경과 이자 계산
 let accruedInterest = 0, accruedTotal = 0, elapsedDays = 0;
 if (isLoan) {
 const accrued = calculateAccruedLoanInterest(
 product.balance, product.rate, product.startDate, product.lastRepaymentDate
 );
 accruedInterest = accrued.interest;
 accruedTotal = accrued.total;
 elapsedDays = accrued.elapsedDays;
 }

 const dailyInterestAmount = calculateDailyInterest(
 isSavings ? totalDeposited : product.balance,
 product.rate,
 );

 const repaymentTypeLabel = product.repaymentType === "installment" ? "분할 상환" : "일시 상환";

 return (
 <div
 className={`p-5 border-2 rounded-xl mb-4 shadow-[0_2px_8px_rgba(0,0,0,0.2)] ${
 isLoan
 ? isMatured
 ? "border-red-400 bg-red-50"
 : "border-red-200 bg-red-50"
 : isMatured
 ? "border-emerald-500/50 bg-emerald-500/10"
 : "border-slate-200 bg-slate-50"
 }`}
 >
 <div className="flex justify-between items-start mb-3">
 <div>
 <div className="font-bold text-lg text-slate-700 mb-1">
 {product.name}
 </div>
 <div className="flex gap-2 mt-1">
 {isMatured && (
 <span className={`${isLoan ? "bg-red-700" : "bg-emerald-600"} text-white px-3 py-1 rounded-full text-[13px] font-semibold`}>
 만기
 </span>
 )}
 {isLoan && (
 <span className="bg-red-50 text-red-700 px-3 py-1 rounded-full text-[13px] font-semibold border border-red-200">
 {repaymentTypeLabel}
 </span>
 )}
 </div>
 </div>
 <span className="text-xl font-bold text-indigo-600">
 {isSavings ? formatCurrencyWithUnit(totalDeposited) : formatCurrencyWithUnit(product.balance)}
 </span>
 </div>

 <div className="text-[15px] text-slate-600 mt-4 grid gap-2.5 bg-slate-50 p-4 rounded-lg border border-slate-200">
 <div className="flex justify-between">
 <span className="font-medium">금리 (일):</span>
 <span className="font-bold text-indigo-600">{product.rate}%</span>
 </div>
 {isLoan ? (
 <>
 <div className="flex justify-between">
 <span className="font-medium">대출 원금:</span>
 <span className="font-bold text-red-600">
 {formatCurrencyWithUnit(product.originalBalance || product.balance)}
 </span>
 </div>
 {product.originalBalance && product.balance < product.originalBalance && (
 <div className="flex justify-between">
 <span className="font-medium">남은 원금:</span>
 <span className="font-bold text-amber-600">
 {formatCurrencyWithUnit(product.balance)}
 </span>
 </div>
 )}
 <div className="flex justify-between">
 <span className="font-medium">경과일:</span>
 <span className="font-bold text-slate-700">{elapsedDays}일</span>
 </div>
 <div className="flex justify-between">
 <span className="font-medium">현재 누적 이자:</span>
 <span className="font-bold text-red-600">
 +{formatCurrencyWithUnit(accruedInterest)}
 </span>
 </div>
 <div className="flex justify-between">
 <span className="font-medium">일일 이자:</span>
 <span className="font-bold text-red-600">
 +{formatCurrencyWithUnit(dailyInterestAmount)}/일
 </span>
 </div>
 {product.totalInterestPaid > 0 && (
 <div className="flex justify-between">
 <span className="font-medium">기납부 이자:</span>
 <span className="font-bold text-slate-700">
 {formatCurrencyWithUnit(product.totalInterestPaid)}
 </span>
 </div>
 )}
 </>
 ) : isSavings && dailyAmount > 0 ? (
 <>
 <div className="flex justify-between">
 <span className="font-medium">일 납입금:</span>
 <span className="font-bold text-violet-600">
 {formatCurrencyWithUnit(dailyAmount)}/일
 </span>
 </div>
 <div className="flex justify-between">
 <span className="font-medium">납입 진행:</span>
 <span className="font-bold text-violet-600">
 {depositsCount}/{product.termInDays}일
 </span>
 </div>
 <div className="w-full bg-slate-100 rounded-full h-2 mt-1">
 <div
 className="bg-violet-500 h-2 rounded-full transition-all"
 style={{ width: `${Math.min(100, (depositsCount / product.termInDays) * 100)}%` }}
 />
 </div>
 </>
 ) : (
 <div className="flex justify-between">
 <span className="font-medium">일일 이자:</span>
 <span className="font-bold text-emerald-700">
 +{formatCurrencyWithUnit(dailyInterestAmount)}/일
 </span>
 </div>
 )}
 {product.maturityDate && (
 <>
 <div className="flex justify-between">
 <span className="font-medium">만기일:</span>
 <span className="font-semibold text-slate-700">
 {format(product.maturityDate, "yyyy-MM-dd")}
 </span>
 </div>
 {!isMatured && (
 <div className="flex justify-between">
 <span className="font-medium">남은 기간:</span>
 <span className="font-semibold text-indigo-600">
 {daysRemaining}일
 </span>
 </div>
 )}
 </>
 )}
 </div>

 <div className="border-t border-dashed border-slate-200 my-4"></div>

 {isLoan ? (
 <div className="text-[15px] text-slate-700 grid gap-2.5 bg-red-50 p-4 rounded-lg border border-red-200">
 <div className="flex justify-between">
 <span className="font-semibold">현재 상환 금액:</span>
 <span className="font-bold text-red-600 text-[17px]">
 {formatCurrencyWithUnit(accruedTotal)}
 </span>
 </div>
 <div className="text-[13px] text-slate-500">
 (원금 {formatCurrency(product.balance)} + 이자 {formatCurrency(accruedInterest)})
 </div>
 <div className="flex justify-between">
 <span className="font-semibold">만기 시 총 상환금:</span>
 <span className="font-bold text-slate-700">
 {formatCurrencyWithUnit(total)}
 </span>
 </div>
 </div>
 ) : (
 <div className="text-[15px] text-slate-700 grid gap-2.5 bg-indigo-50 p-4 rounded-lg border border-indigo-100">
 {isSavings && dailyAmount > 0 && (
 <div className="flex justify-between">
 <span className="font-semibold">총 납입 예정액:</span>
 <span className="font-bold text-slate-700">
 {formatCurrencyWithUnit(dailyAmount * product.termInDays)}
 </span>
 </div>
 )}
 <div className="flex justify-between">
 <span className="font-semibold">만기 시 이자 (세전):</span>
 <span className="font-bold text-emerald-700 text-[17px]">
 +{formatCurrencyWithUnit(interest)}
 </span>
 </div>
 <div className="flex justify-between text-[17px]">
 <span className="font-bold">만기 시 총 수령액:</span>
 <span className="font-bold text-indigo-600">
 {formatCurrencyWithUnit(total)}
 </span>
 </div>
 </div>
 )}

 <div className="mt-5 flex flex-wrap gap-2 justify-end">
 {isLoan ? (
 isMatured ? (
 <button
 onClick={onMaturity}
 className={cls.button(false, "danger") + " !whitespace-normal px-5 py-2.5 text-[15px]"}
 >
 만기 상환 <span className="whitespace-nowrap">({formatCurrencyWithUnit(total)})</span>
 </button>
 ) : (
 // 2026-10-23 사용자 «모든 대출 일부 상환 처리하게» — 일시 상환형도 만기 전에 일부만 먼저 갚을 수 있다
 // (서버 repayLoan mode:installment 는 상환 방식과 무관하게 경과이자 기준으로 처리한다).
 <>
 <button
 onClick={() => onLoanRepay && onLoanRepay(product, "installment")}
 className={cls.button(false, "primary") + " px-5 py-2.5 text-[15px]"}
 >
 일부 상환
 </button>
 <button
 onClick={() => onLoanRepay && onLoanRepay(product, "lumpSum")}
 className={cls.button(false, "danger") + " !whitespace-normal px-5 py-2.5 text-[15px]"}
 >
 전액 상환 <span className="whitespace-nowrap">({formatCurrencyWithUnit(accruedTotal)})</span>
 </button>
 </>
 )
 ) : isMatured ? (
 <button
 onClick={onMaturity}
 className={cls.button(false, "success") + " !whitespace-normal px-5 py-2.5 text-[15px]"}
 >
 만기 수령 <span className="whitespace-nowrap">({formatCurrencyWithUnit(total)})</span>
 </button>
 ) : (
 <button
 onClick={onCancel}
 className={cls.button(false, "danger") + " px-5 py-2.5 text-[15px]"}
 >
 중도 해지
 </button>
 )}
 </div>
 </div>
 );
};

// 상품 한 줄의 «10만 기준» 미리 보기 — 종류마다 다른 말과 색(1-2: 대출이 버는 돈처럼 보이지 않게).
//  · 예금: 10만을 맡기면 · 적금: 날마다 1만씩 · 대출: 10만을 빌리면 갚을 전체 금액(+이자 줄, 주황, 오름 화살표 없음)
//  · 대출 금리는 신용등급 연동이 켜져 있으면 서버(subscribeProduct → creditMath.loanTerms)가 등급으로 바꿔 굳힌다.
//    목록은 상품 기본 금리로 계산하므로 그때는 «기본 금리로»를 붙인다. 이자 식은 서버 calcCompoundInterest 와 같다.
const PREVIEW_PRINCIPAL = 100000;
const PREVIEW_DAILY_SAVING = 10000;

export const AvailableProductItem = ({ product, kind = "deposits", creditAdjusted = false, onSubscribe }) => {
 const dailyRate = product.dailyRate;
 const isLoanKind = kind === "loans";
 const isSavingsKind = kind === "savings";

 let preview;
 if (isLoanKind) {
 const { interest, total } = calculateCompoundInterest(PREVIEW_PRINCIPAL, dailyRate, product.termInDays);
 preview = (
 <div className="text-xs text-amber-800 font-semibold mt-0.5" data-testid="loan-preview">
 <div>
 {creditAdjusted ? "기본 금리로 " : ""}10만을 빌리면 {product.termInDays}일 뒤{" "}
 {formatKoreanCurrency(total)}을 갚아요
 </div>
 <div className="font-medium">이자 {formatCurrencyWithUnit(interest)}</div>
 </div>
 );
 } else if (isSavingsKind) {
 const { interest } = calculateSavingsInterest(PREVIEW_DAILY_SAVING, dailyRate, product.termInDays);
 preview = (
 <div className="text-xs text-emerald-700 font-semibold mt-0.5">
 <TrendingUp size={11} className="inline mr-0.5" />
 날마다 1만씩 {product.termInDays}일 넣으면 이자 +{formatCurrencyWithUnit(interest)}
 </div>
 );
 } else {
 const { interest } = calculateCompoundInterest(PREVIEW_PRINCIPAL, dailyRate, product.termInDays);
 preview = (
 <div className="text-xs text-emerald-700 font-semibold mt-0.5">
 <TrendingUp size={11} className="inline mr-0.5" />
 10만을 맡기면 {product.termInDays}일 뒤 +{formatCurrencyWithUnit(interest)}
 </div>
 );
 }

 return (
 <div
 className={`px-3 py-2.5 border rounded-lg mb-2 flex justify-between items-center hover:bg-white hover:shadow-sm transition-all duration-200 gap-3 ${
 isLoanKind ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50"
 }`}
 >
 <div className="min-w-0 flex-1">
 <div className="font-bold text-sm text-slate-700 leading-tight">
 {product.name}
 </div>
 <div className="text-xs text-slate-600 mt-0.5">
 <strong className={isLoanKind ? "text-amber-800" : "text-indigo-600"}>일 {product.dailyRate}%</strong>{" "}
 · {product.termInDays}일
 </div>
 {preview}
 </div>
 <button
 onClick={onSubscribe}
 className={
 cls.button(false, isLoanKind ? "loan" : "primary") + " px-4 py-2 text-sm flex-shrink-0"
 }
 >
 {isLoanKind ? "빌리기" : "가입"}
 </button>
 </div>
 );
};

const SECTION_WORDS = {
 loans: {
 available: "빌릴 수 있는 상품",
 availableEmpty: "빌릴 수 있는 상품이 없어요.",
 subscribed: "갚아야 할 돈",
 subscribedEmpty: "갚을 돈이 없어요. 좋은 상태예요.",
 },
 default: {
 available: "가입 가능한 상품",
 availableEmpty: "가입 가능한 상품이 없습니다.",
 subscribed: "가입한 상품",
 subscribedEmpty: "가입한 상품이 없습니다.",
 },
};

export const ProductSection = ({
 title,
 kind = "deposits",
 icon,
 subscribedProducts,
 availableProducts,
 onSubscribe,
 onCancel,
 onMaturity,
 onLoanRepay,
 creditAdjusted = false,
 sectionStyle = {},
}) => {
 const words = SECTION_WORDS[kind] || SECTION_WORDS.default;
 return (
 <div
 className={cls.card + " flex flex-col"}
 style={sectionStyle}
 >
 <div className={cls.cardHeader}>
 {icon}
 <h2 className={cls.cardTitle}>{title}</h2>
 </div>
 <div>
 <h3 className="text-sm font-bold text-slate-700 mb-2 pb-1.5 border-b border-slate-900/10">
 {words.available}
 </h3>
 {availableProducts.length > 0 ? (
 availableProducts.map((p) => (
 <AvailableProductItem
 key={p.id}
 product={p}
 kind={kind}
 creditAdjusted={creditAdjusted}
 onSubscribe={() => onSubscribe(p)}
 />
 ))
 ) : (
 <p className={cls.noProduct}>{words.availableEmpty}</p>
 )}
 <h3 className="text-sm font-bold text-slate-700 mt-4 mb-2 pb-1.5 border-b border-slate-900/10">
 {words.subscribed}
 </h3>
 {subscribedProducts.length > 0 ? (
 subscribedProducts.map((p) => (
 <SubscribedProductItem
 key={p.id}
 product={p}
 onCancel={() => onCancel(p)}
 onMaturity={() => onMaturity(p)}
 onLoanRepay={onLoanRepay}
 />
 ))
 ) : (
 <p className={cls.noProduct}>{words.subscribedEmpty}</p>
 )}
 </div>
 </div>
 );
};

export const SubscriptionModal = ({
 isOpen,
 onClose,
 product,
 productType,
 onConfirm,
 isProcessing,
 loanCredit = null,
}) => {
 const [amount, setAmount] = useState("");
 const [repaymentType, setRepaymentType] = useState("lumpSum");

 if (!isOpen || !product) return null;

 const numAmount = parseFloat(amount);
 const isLoanProduct = productType === "loans";
 // 💳 대출은 신용등급이 반영된 금리로 보여 준다(미리보기 — 실제 금리는 서버가 같은 규칙으로 굳힌다).
 const creditTerms = isLoanProduct && loanCredit ? loanTerms(loanCredit.grade, Number(product.dailyRate) || 0, loanCredit.cash) : null;
 const dailyRate = creditTerms ? creditTerms.rate : product.dailyRate;
 const isSavings = productType === "savings";
 const isLoan = productType === "loans";

 // 적금: 일 납입금 기반 예상 이자 / 예금: 일시불 기반
 let projectedInterest = 0, projectedTotal = 0, projectedTotalDeposited = 0;
 if (!isNaN(numAmount) && numAmount > 0) {
 if (isSavings) {
 const result = calculateSavingsInterest(numAmount, dailyRate, product.termInDays);
 projectedInterest = result.interest;
 projectedTotal = result.total;
 projectedTotalDeposited = result.totalDeposited;
 } else {
 const result = calculateCompoundInterest(numAmount, dailyRate, product.termInDays);
 projectedInterest = result.interest;
 projectedTotal = result.total;
 }
 }

 return (
 <div className={cls.modalOverlay} onClick={onClose}>
 <div className={cls.modalContent} onClick={(e) => e.stopPropagation()}>
 <button
 onClick={onClose}
 className={cls.modalCloseBtn}
 aria-label="닫기"
 >
 <X size={24} />
 </button>
 <h3 className={cls.modalTitle}>{product.name} {isLoan ? "빌리기" : "가입"}</h3>

 <div className={`mb-5 p-4 rounded-[10px] border ${isLoan ? "bg-amber-50 border-amber-200" : "bg-indigo-50 border-indigo-200"}`}>
 <div className="text-[15px] text-slate-600 mb-2">
 <strong className={isLoan ? "text-amber-800" : "text-indigo-600"}>금리:</strong> 일{" "}
 {dailyRate}% (일복리)
 </div>
 {creditTerms && (
 <div className="text-[13px] text-slate-700 mb-2" data-testid="loan-credit-terms">
 💳 내 신용 <strong>{loanCredit.grade}등급</strong>
 {creditTerms.rateMult !== 1 ? ` — 상품 금리 ${product.dailyRate}%에서 ${creditTerms.rateMult < 1 ? "깎아" : "더해"} ${dailyRate}%` : " — 상품 금리 그대로"}
 {` · 빌릴 수 있는 돈은 현금의 ${creditTerms.limitMult}배(${formatCurrencyWithUnit(creditTerms.limit)})까지`}
 </div>
 )}
 <div className="text-[15px] text-slate-600">
 <strong className={isLoan ? "text-amber-800" : "text-indigo-600"}>기간:</strong>{" "}
 {product.termInDays}일
 </div>
 {isSavings && (
 <>
 <div className="text-[15px] text-violet-600 mt-2 font-semibold">
 매일 자동으로 납입됩니다 (첫 납입은 즉시 처리)
 </div>
 <div className="text-[13px] text-amber-800 mt-1">
 ※ 일 납입금은 보유 현금 ÷ 기간일 이하만 가능
 </div>
 </>
 )}
 </div>

 {/* 대출 상환 방식 선택 */}
 {isLoan && (
 <div className="mb-5">
 <p className="mb-3 text-base font-semibold text-slate-700">상환 방식을 선택하세요</p>
 <div className="grid grid-cols-2 gap-3">
 <button
 onClick={() => setRepaymentType("lumpSum")}
 className={`p-4 rounded-xl border-2 transition-all text-left ${
 repaymentType === "lumpSum"
 ? "border-amber-500 bg-amber-50"
 : "border-slate-200 bg-slate-50"
 }`}
 >
 <div className="font-bold text-[15px] text-slate-700 mb-1">일시 상환</div>
 <div className="text-[13px] text-slate-600">만기 또는 중도에 원금+이자 전액 상환</div>
 </button>
 <button
 onClick={() => setRepaymentType("installment")}
 className={`p-4 rounded-xl border-2 transition-all text-left ${
 repaymentType === "installment"
 ? "border-amber-500 bg-amber-50"
 : "border-slate-200 bg-slate-50"
 }`}
 >
 <div className="font-bold text-[15px] text-slate-700 mb-1">분할 상환</div>
 <div className="text-[13px] text-slate-600">원하는 금액만큼 나눠서 상환 (이자 우선)</div>
 </button>
 </div>
 </div>
 )}

 <p className="mb-3 text-base font-semibold text-slate-700">
 {isSavings ? "일 납입 금액을 입력해주세요" : isLoan ? "빌릴 금액을 입력해주세요" : "가입 금액을 입력해주세요"}
 </p>
 <input
 type="number"
 value={amount}
 onChange={(e) => setAmount(e.target.value)}
 className={cls.input}
 placeholder={isLoan
 ? `최대 ${formatCurrencyWithUnit(product.maxAmount || 0)}`
 : `${formatCurrencyWithUnit(product.minAmount || 0)} 이상`
 }
 autoFocus
 />

 {numAmount > 0 && (
 <div className={`mb-5 p-4 rounded-[10px] border ${isLoan ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200"}`}>
 {isSavings && (
 <div className="text-[15px] text-slate-600 mb-1.5">
 총 납입 예정액: <strong>{formatCurrencyWithUnit(projectedTotalDeposited)}</strong>
 <span className="text-slate-600 text-sm"> ({formatCurrencyWithUnit(numAmount)} x {product.termInDays}일)</span>
 </div>
 )}
 {isLoan ? (
 <>
 <div className="text-base font-bold text-amber-900 mb-1.5">
 {product.termInDays}일 뒤 갚을 돈: {formatCurrencyWithUnit(projectedTotal)}
 </div>
 <div className="text-[15px] text-amber-800">
 이자 <strong>{formatCurrencyWithUnit(projectedInterest)}</strong>
 </div>
 </>
 ) : (
 <>
 <div className="text-[15px] mb-1.5 text-emerald-700">
 예상 만기 이자: <strong>+{formatCurrencyWithUnit(projectedInterest)}</strong>
 </div>
 <div className="text-base font-bold text-emerald-800">
 만기 시 총 수령액: {formatCurrencyWithUnit(projectedTotal)}
 </div>
 </>
 )}
 </div>
 )}

 <button
 onClick={() => {
 onConfirm(amount, isLoan ? repaymentType : undefined);
 setAmount("");
 setRepaymentType("lumpSum");
 }}
 disabled={isProcessing || !amount}
 className={
 cls.button(isProcessing || !amount, isLoan ? "loan" : "primary") + " w-full text-[17px] py-4"
 }
 >
 {isProcessing ? "처리 중..." : isLoan ? "빌리기" : "가입하기"}
 </button>
 </div>
 </div>
 );
};

// 대출 분할 상환 모달
export const LoanRepaymentModal = ({
 isOpen,
 onClose,
 product,
 onConfirmLumpSum,
 onConfirmInstallment,
 isProcessing,
 repayMode,
}) => {
 const [installmentAmount, setInstallmentAmount] = useState("");
 const [splitMethod, setSplitMethod] = useState("interestFirst"); // "interestFirst" | "proportional"

 if (!isOpen || !product) return null;

 const { interest: accruedInterest, total: accruedTotal, elapsedDays } = calculateAccruedLoanInterest(
 product.balance, product.rate, product.startDate, product.lastRepaymentDate
 );

 const numInstallment = parseFloat(installmentAmount);
 let interestPortion = 0, principalPortion = 0;
 if (!isNaN(numInstallment) && numInstallment > 0) {
 if (splitMethod === "interestFirst") {
 // 이자 우선: 이자 먼저 갚고 나머지로 원금
 interestPortion = Math.min(numInstallment, accruedInterest);
 principalPortion = Math.max(0, numInstallment - interestPortion);
 } else {
 // 원리금 균등: 원금과 이자를 비율로 분배
 if (accruedTotal > 0) {
 const interestRatio = accruedInterest / accruedTotal;
 const principalRatio = product.balance / accruedTotal;
 interestPortion = Math.round(numInstallment * interestRatio);
 principalPortion = Math.round(numInstallment * principalRatio);
 // 반올림 오차 보정
 const diff = numInstallment - (interestPortion + principalPortion);
 principalPortion += diff;
 }
 }
 // 원금 초과 방지
 if (principalPortion > product.balance) {
 principalPortion = product.balance;
 interestPortion = numInstallment - principalPortion;
 }
 }

 const isLumpSum = repayMode === "lumpSum";

 return (
 <div className={cls.modalOverlay} onClick={onClose}>
 <div className={cls.modalContent} onClick={(e) => e.stopPropagation()}>
 <button onClick={onClose} className={cls.modalCloseBtn} aria-label="닫기">
 <X size={24} />
 </button>
 <h3 className={cls.modalTitle}>
 {isLumpSum ? "일시 상환" : "분할 상환"}
 </h3>

 <div className="mb-5 p-4 bg-red-50 rounded-[10px] border border-red-200">
 <div className="text-[15px] text-slate-600 mb-2">
 <strong className="text-slate-800">{product.name}</strong>
 </div>
 <div className="grid gap-2 text-[15px]">
 <div className="flex justify-between">
 <span className="text-slate-600">남은 원금:</span>
 <span className="font-bold text-slate-700">{formatCurrencyWithUnit(product.balance)}</span>
 </div>
 <div className="flex justify-between">
 <span className="text-slate-600">경과일:</span>
 <span className="font-bold text-slate-700">{elapsedDays}일</span>
 </div>
 <div className="flex justify-between">
 <span className="text-slate-600">누적 이자:</span>
 <span className="font-bold text-red-600">+{formatCurrencyWithUnit(accruedInterest)}</span>
 </div>
 <div className="flex justify-between border-t border-slate-200 pt-2 mt-1">
 <span className="text-slate-800 font-semibold">총 상환 필요금:</span>
 <span className="font-bold text-red-600 text-[17px]">{formatCurrencyWithUnit(accruedTotal)}</span>
 </div>
 </div>
 </div>

 {isLumpSum ? (
 <button
 onClick={onConfirmLumpSum}
 disabled={isProcessing}
 className={cls.button(isProcessing, "danger") + " w-full text-[17px] py-4"}
 >
 {isProcessing ? "처리 중..." : `전액 상환 (${formatCurrencyWithUnit(accruedTotal)})`}
 </button>
 ) : (
 <>
 {/* 분할 상환 방식 선택 */}
 <div className="mb-4">
 <p className="mb-2 text-sm font-semibold text-slate-600">상환 배분 방식</p>
 <div className="grid grid-cols-2 gap-2">
 <button
 onClick={() => setSplitMethod("interestFirst")}
 className={`p-3 rounded-lg border-2 transition-all text-left ${
 splitMethod === "interestFirst"
 ? "border-amber-400 bg-amber-500/10"
 : "border-slate-200 bg-slate-50"
 }`}
 >
 <div className="font-bold text-[14px] text-slate-700">이자 우선</div>
 <div className="text-[12px] text-slate-600 mt-0.5">이자 먼저 갚고 나머지 원금</div>
 </button>
 <button
 onClick={() => setSplitMethod("proportional")}
 className={`p-3 rounded-lg border-2 transition-all text-left ${
 splitMethod === "proportional"
 ? "border-amber-400 bg-amber-500/10"
 : "border-slate-200 bg-slate-50"
 }`}
 >
 <div className="font-bold text-[14px] text-slate-700">원리금 균등</div>
 <div className="text-[12px] text-slate-600 mt-0.5">원금·이자 비율로 분배</div>
 </button>
 </div>
 </div>

 <p className="mb-3 text-base font-semibold text-slate-700">상환할 금액을 입력하세요</p>
 <input
 type="number"
 value={installmentAmount}
 onChange={(e) => setInstallmentAmount(e.target.value)}
 className={cls.input}
 placeholder={`최소 1 이상 (총 ${formatCurrency(accruedTotal)})`}
 autoFocus
 />

 {numInstallment > 0 && (
 <div className="mb-5 p-4 bg-amber-500/10 rounded-[10px] border border-amber-500/30">
 <div className="text-[15px] text-slate-600 mb-1.5">
 이자 상환: <strong className="text-red-700">{formatCurrencyWithUnit(interestPortion)}</strong>
 {splitMethod === "proportional" && accruedTotal > 0 && (
 <span className="text-slate-600 text-sm"> ({Math.round((accruedInterest / accruedTotal) * 100)}%)</span>
 )}
 </div>
 <div className="text-[15px] text-slate-600 mb-1.5">
 원금 상환: <strong className="text-slate-800">{formatCurrencyWithUnit(principalPortion)}</strong>
 {splitMethod === "proportional" && accruedTotal > 0 && (
 <span className="text-slate-600 text-sm"> ({Math.round((product.balance / accruedTotal) * 100)}%)</span>
 )}
 </div>
 {principalPortion > 0 && (
 <div className="text-base text-slate-700 font-bold border-t border-slate-200 pt-2 mt-2">
 상환 후 남은 원금: {formatCurrencyWithUnit(Math.max(0, product.balance - principalPortion))}
 </div>
 )}
 {numInstallment >= accruedTotal && (
 <div className="text-[13px] text-amber-800 mt-2 font-semibold">
 * 전액 상환됩니다 (대출 완료)
 </div>
 )}
 </div>
 )}

 <button
 onClick={() => {
 onConfirmInstallment(installmentAmount, splitMethod);
 setInstallmentAmount("");
 }}
 disabled={isProcessing || !installmentAmount || numInstallment <= 0}
 className={cls.button(isProcessing || !installmentAmount || numInstallment <= 0, "danger") + " w-full text-[17px] py-4"}
 >
 {isProcessing ? "처리 중..." : "상환하기"}
 </button>
 </>
 )}
 </div>
 </div>
 );
};

const ParkingAccountSection = ({
 balance,
 dailyInterest,
 onDeposit,
 onWithdraw,
 isProcessing,
 userCash,
 parkingRate = 0.1,
}) => {
 const [amount, setAmount] = useState("");

 return (
 <div data-parking="true" className="parking-wrap bg-white shadow-sm rounded-2xl p-4 lg:p-5 xl:p-6 border border-slate-200 min-w-0">
 <div className="flex items-center gap-3 mb-4 pb-3 border-b border-slate-900/10">
 <Wallet size={28} className="parking-icon" />
 <h2 className="text-xl font-bold parking-title">
 파킹통장
 </h2>
 </div>

 {/* 보유현금 표시 */}
 <div className="bg-white/70 px-4 py-3 rounded-xl mb-4 flex justify-between items-center border border-indigo-100">
 <span className="text-sm font-medium parking-label">보유 현금</span>
 <span className="text-lg font-bold parking-accent">
 {formatCurrencyWithUnit(userCash || 0)}
 </span>
 </div>

 <div className="fit-box mb-1">
 <div className="fit-money font-bold parking-balance">
 {formatCurrencyWithUnit(balance)}
 </div>
 </div>

 <p className="text-sm mb-4 font-medium parking-desc">
 매일 이자가 자동 지급되는 자유 입출금 통장
 </p>

 <div className="bg-white/70 p-4 rounded-xl mb-5 border border-indigo-100">
 <div className="flex items-center gap-2 mb-1.5">
 <TrendingUp size={18} className="parking-interest-icon" />
 <span className="text-sm font-semibold parking-label">
 일일 이자 수익
 </span>
 </div>
 <div className="text-xl sm:text-2xl font-bold parking-interest">
 +{formatCurrencyWithUnit(dailyInterest)}<span className="whitespace-nowrap">/일</span>
 </div>
 <div className="text-xs mt-1 parking-muted">
 (일 {parkingRate}% 복리 기준)
 </div>
 </div>

 <div className="grid grid-cols-2 gap-2.5">
 <input
 type="number"
 inputMode="numeric"
 value={amount}
 onChange={(e) => setAmount(e.target.value)}
 placeholder="금액 입력"
 aria-label="입금하거나 출금할 금액"
 className="col-span-2 min-w-0 w-full py-3 px-4 bg-white border border-slate-200 rounded-xl text-base text-slate-800 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
 disabled={isProcessing}
 />
 <button
 onClick={() => {
 onDeposit(amount);
 setAmount("");
 }}
 disabled={isProcessing}
 className={
 cls.button(isProcessing, "success") + " text-base"
 }
 >
 입금
 </button>
 <button
 onClick={() => {
 onWithdraw(amount);
 setAmount("");
 }}
 disabled={isProcessing}
 className={
 cls.button(isProcessing) +
 " !bg-slate-600 text-base"
 }
 >
 출금
 </button>
 </div>
 </div>
 );
};

// --- Main Component ---
const ParkingAccount = ({
 auth = {},
 depositProducts = [],
 installmentProducts = [],
 loanProducts = [],
 activeView = "parking",
 onViewChange,
 onLoadUserProducts,
 allUserProducts = [],
 onDeleteUserProduct,
}) => {
 const {
 user,
 userDoc,
 loading,
 refreshUserDocument,
 isAdmin,
 } = auth;
 const userId = user?.uid;

 const [isProcessing, setIsProcessing] = useState(false);
 // 동기 재진입 가드: isProcessing 상태는 비동기 반영이라 빠른 더블클릭이 새어들 수 있음.
 // ref는 동기 갱신이라 CF 이중호출을 확실히 차단(멱등키는 매호출 새 UUID라 서버가 못 막음).
 const parkingSubmittingRef = useRef(false);
 const [message, setMessage] = useState(null);
 const [messageType, setMessageType] = useState("");
 const [parkingBalance, setParkingBalance] = useState(0);
 const [parkingDailyInterest, setParkingDailyInterest] = useState(0);
 const [parkingRate, setParkingRate] = useState(0.1);
 const [userDeposits, setUserDeposits] = useState([]);
 const [userSavings, setUserSavings] = useState([]);
 const [userLoans, setUserLoans] = useState([]);
 const [modal, setModal] = useState({
 isOpen: false,
 product: null,
 type: "",
 });
 const [loanRepayModal, setLoanRepayModal] = useState({
 isOpen: false,
 product: null,
 repayMode: "lumpSum",
 });
 const [currentCash, setCurrentCash] = useState(userDoc?.cash || 0);
 // 💳 신용등급 → 대출 조건(2026-11-11). 기록은 서버만 쓰고(creditRecords), 여기는 미리 보여 주려고 읽는다.
 //   못 읽으면 «기록 없음·연동 켜짐»으로 본다 — 실제 금리·한도는 서버(subscribeProduct)가 다시 정한다.
 const [creditRecord, setCreditRecord] = useState(null);
 const [creditLinkOn, setCreditLinkOn] = useState(true);
 const creditClassCode = userDoc?.classCode;
 useEffect(() => {
 let alive = true;
 if (!userId || !creditClassCode) return undefined;
 Promise.all([fetchCreditRecord(userId), fetchFinanceSwitches(creditClassCode)])
 .then(([rec, sw]) => { if (alive) { setCreditRecord(rec); setCreditLinkOn(sw.creditLink); } })
 .catch((e) => logger.warn("[신용] 기록을 못 읽음", e?.code || e?.message));
 return () => { alive = false; };
 }, [userId, creditClassCode]);
 const savedForCredit =
 Math.max(0, Number(parkingBalance) || 0) +
 [...userDeposits, ...userSavings].reduce((t, pr) => t + (Number(pr.balance) || 0), 0);
 const loanCredit = creditLinkOn
 ? {
 cash: Number(currentCash) || 0,
 grade: creditGrade({
 cash: Number(currentCash) || 0,
 savedTotal: savedForCredit,
 savingProducts: userDeposits.length + userSavings.length,
 loans: userLoans,
 record: creditRecord,
 }).grade,
 }
 : null;
 const { currencyUnit } = useCurrency();

 const displayMessage = (text, type = "info", duration = 3000) => {
 setMessage(text);
 setMessageType(type);
 if (duration) setTimeout(() => setMessage(null), duration);
 };

 const loadAllData = useCallback(async () => {
 if (!userId) return;
 setIsProcessing(true);
 try {
 // 🔒 batch7-c: 이자 적립을 accrueParkingInterest CF로 이관(financials rules 잠금 대비).
 //   서버가 KST 하루 1회·복리 0.1%로 balance를 적립(구 클라 로직 충실 이관). balance 직접
 //   클라 write는 이제 rules(if false)로 차단 — 위조→parkingWithdraw 민팅 봉인. 표시는 아래 onSnapshot.
 //   예전엔 «예금 상품이 하나라도 있을 때만» 불렀다(이율을 첫 예금 상품에서 읽던 시절의 흔적). 이율이
 //   서버 고정이 된 뒤로는 의미가 없고, 선생님이 예금 상품을 다 지우면 파킹 이자가 조용히 멈추는 덫이라 걷었다(2026-10-29).
 //   💰 이자는 KST 하루 1회뿐이라, 오늘 이미 성공한 기기는 다시 부르지 않는다(2026-11-14 —
 //   14일 실측 1,705회 중 대부분이 «오늘은 이미 적립됨»을 듣는 호출이었다). 표시는 기기에만 남는다.
 const accruedKey = `parkingAccrued:${userId}`;
 const today = kstDateString();
 let accruedToday = false;
 try { accruedToday = localStorage.getItem(accruedKey) === today; } catch { /* 저장소 불가 — 그냥 부른다 */ }
 if (!accruedToday) {
 try {
 await httpsCallable(functions, "accrueParkingInterest")();
 try { localStorage.setItem(accruedKey, today); } catch { /* 무시 */ }
 } catch (e) {
 logger.error("[ParkingAccount] 이자 적립(CF) 오류:", e);
 }
 }

 // 파킹 잔액·이자 표시는 아래 onSnapshot 실시간 리스너가 담당(getDoc 캐시 stale 제거)

 // 가입 상품 조회
 const productsRef = collection(db, "users", userId, "products");
 const snapshot = await getDocs(productsRef);
 const deposits = [],
 savings = [],
 loans = [];

 snapshot.forEach((docSnap) => {
 const product = {
 id: docSnap.id,
 ...docSnap.data(),
 maturityDate: docSnap.data().maturityDate?.toDate
 ? docSnap.data().maturityDate.toDate()
 : docSnap.data().maturityDate,
 };
 if (product.type === "deposit") deposits.push(product);
 else if (product.type === "savings") savings.push(product);
 else if (product.type === "loan") loans.push(product);
 });

 setUserDeposits(deposits);
 setUserSavings(savings);
 setUserLoans(loans);
 } catch (error) {
 logger.error("데이터 로드 오류:", error);
 displayMessage("데이터를 불러오는 데 실패했습니다.", "error");
 } finally {
 setIsProcessing(false);
 }
 }, [userId]);

 useEffect(() => {
 if (!loading && userId) loadAllData();
 }, [userId, loading, loadAllData]);

 // 🔧 파킹 잔액 실시간 리스너 — getDoc 일회성 조회의 캐시 stale("돈복사"처럼 보이던 표시 버그)를
 // 근본 차단. 단일 문서 구독이라 입금·출금·이자로 그 문서가 바뀔 때만 1회 읽기(읽기 폭증 없음).
 // readloop 방지: deps는 userId만, cleanup에서 반드시 unsubscribe.
 useEffect(() => {
 if (!userId) return;
 const parkingRef = doc(db, "users", userId, "financials", "parkingAccount");
 const unsub = onSnapshot(
 parkingRef,
 (snap) => {
 const balance = snap.exists() ? snap.data().balance || 0 : 0;
 setParkingBalance(balance);
 const dailyRate = 0.1; // 파킹통장 일일 이자율 0.1% 고정
 setParkingRate(dailyRate);
 setParkingDailyInterest(calculateDailyInterest(balance, dailyRate));
 },
 (err) => logger.error("[ParkingAccount] 파킹 잔액 리스너 오류:", err),
 );
 return () => unsub();
 }, [userId]);

 // userDoc의 cash가 변경될 때마다 currentCash 업데이트
 useEffect(() => {
 if (userDoc?.cash !== undefined) {
 setCurrentCash(userDoc.cash);
 logger.log("[ParkingAccount] currentCash 업데이트:", userDoc.cash);
 }
 }, [userDoc?.cash]);

 // 만기 도달 대출 자동 강제 상환은 AlchanLayout의 useAutoLoanRepay hook에서 글로벌 처리

 const handleOpenModal = (product, type) =>
 setModal({ isOpen: true, product, type });
 const handleCloseModal = () =>
 setModal({ isOpen: false, product: null, type: "" });

 const handleOpenLoanRepayModal = (product, repayMode) => {
 setLoanRepayModal({ isOpen: true, product, repayMode });
 };
 const handleCloseLoanRepayModal = () => {
 setLoanRepayModal({ isOpen: false, product: null, repayMode: "lumpSum" });
 };
 // 브라우저 뒤로가기 = 모달 닫기. 단 «처리 중»(가입·대출·상환 제출 진행)에는 닫지 않는다.
 useBackClose(modal.isOpen, () => (isProcessing ? false : handleCloseModal()));
 useBackClose(loanRepayModal.isOpen, () => (isProcessing ? false : handleCloseLoanRepayModal()));

 // 대출 일시 상환 (전액: 원금 + 경과 이자)
 const handleLoanLumpSumRepay = async () => {
 const product = loanRepayModal.product;
 if (!product || !userId) return;

 const { id, balance, rate } = product;
 // 경과이자는 표시용(서버 repayLoan CF가 권위 재계산). 성공 메시지 문구에만 사용.
 const { interest: accruedInterest, total: accruedTotal } = calculateAccruedLoanInterest(
 balance, rate, product.startDate, product.lastRepaymentDate
 );

 setIsProcessing(true);
 handleCloseLoanRepayModal();

 try {
 // 🔒 대출 일시 상환(경과이자 서버 재계산·본인/교사 cash 이동·상품 삭제)을 repayLoan CF로 처리.
 //   구 클라 runTransaction은 본인·교사 cash 직접 write라 batch6 rules 잠금 대상 → CF 이관.
 //   활동로그도 CF가 서버 기록. 표시는 loadAllData 재조회.
 const repayFn = httpsCallable(functions, "repayLoan");
 await repayFn({
 productId: String(id),
 mode: "lumpSum",
 idempotencyKey: crypto.randomUUID(),
 });

 displayMessage(`대출 일시 상환 완료: ${formatCurrency(accruedTotal)}${currencyUnit} (원금 ${formatCurrency(balance)} + 이자 ${formatCurrency(accruedInterest)})`, "loan");

 invalidateAssetCaches(userId);
 if (refreshUserDocument) refreshUserDocument();
 await loadAllData();
 } catch (error) {
 logger.error("일시 상환 오류:", error);
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "상환 처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 }
 };

 // 대출 분할 상환 (부분 상환: 이자 우선 또는 원리금 균등)
 const handleLoanInstallmentRepay = async (repayAmountStr, splitMethod = "interestFirst") => {
 const product = loanRepayModal.product;
 if (!product || !userId) return;

 const repayAmount = Math.round(parseFloat(repayAmountStr));
 if (isNaN(repayAmount) || repayAmount <= 0) {
 return displayMessage("유효한 금액을 입력하세요.", "error");
 }

 // 🔥 친구 송금 받은 직후 24시간은 대출 상환 차단 (돌려막기 방지)
 const lastIncoming =
   userDoc?.lastIncomingTransferAt?.toDate?.() ||
   userDoc?.lastIncomingTransferAt;
 if (lastIncoming) {
   const elapsedMs = Date.now() - new Date(lastIncoming).getTime();
   const COOLDOWN_MS = 24 * 60 * 60 * 1000;
   if (elapsedMs >= 0 && elapsedMs < COOLDOWN_MS) {
     const remainingH = Math.ceil(
       (COOLDOWN_MS - elapsedMs) / (60 * 60 * 1000),
     );
     return displayMessage(
       `친구로부터 송금받은 후 24시간이 지나야 대출 상환이 가능합니다. (남은 시간: ${remainingH}시간)`,
       "error",
     );
   }
 }

 const { id, balance, rate } = product;
 // 경과이자·분배는 표시용(서버 repayLoan CF가 권위 재계산). UX 사전검증·성공 메시지 문구에만 사용.
 const { interest: accruedInterest, total: accruedTotal } = calculateAccruedLoanInterest(
 balance, rate, product.startDate, product.lastRepaymentDate
 );

 if (repayAmount > accruedTotal) {
 return displayMessage(`상환 금액이 총 상환금(${formatCurrency(accruedTotal)}${currencyUnit})을 초과합니다.`, "error");
 }

 let interestPortion, principalPortion;
 if (splitMethod === "proportional" && accruedTotal > 0) {
 const interestRatio = accruedInterest / accruedTotal;
 interestPortion = Math.round(repayAmount * interestRatio);
 principalPortion = repayAmount - interestPortion;
 if (principalPortion > balance) {
 principalPortion = balance;
 interestPortion = repayAmount - principalPortion;
 }
 } else {
 interestPortion = Math.min(repayAmount, accruedInterest);
 principalPortion = Math.max(0, repayAmount - interestPortion);
 }

 const newBalance = Math.max(0, balance - principalPortion);
 const isFullyRepaid = newBalance <= 0 && repayAmount >= accruedTotal;

 setIsProcessing(true);
 handleCloseLoanRepayModal();

 try {
 // 🔒 대출 분할 상환(경과이자·분배 서버 재계산·cash 이동·잔액 갱신/삭제)을 repayLoan CF로 처리.
 //   구 클라 runTransaction은 본인·교사 cash 직접 write라 batch6 rules 잠금 대상 → CF 이관.
 //   incoming 쿨다운·완납 시 lastLoanRepaidAt도 CF가 서버 강제. 활동로그도 CF 서버 기록.
 const repayFn = httpsCallable(functions, "repayLoan");
 await repayFn({
 productId: String(id),
 mode: "installment",
 amount: repayAmount,
 splitMethod,
 idempotencyKey: crypto.randomUUID(),
 });

 const resultMsg = isFullyRepaid
 ? `대출 완납! 총 ${formatCurrency(repayAmount)}${currencyUnit} 상환 (대출 종료)`
 : `분할 상환 완료: ${formatCurrency(repayAmount)}${currencyUnit} (이자 ${formatCurrency(interestPortion)} + 원금 ${formatCurrency(principalPortion)}) / 남은 원금: ${formatCurrency(newBalance)}${currencyUnit}`;
 displayMessage(resultMsg, "loan");

 invalidateAssetCaches(userId);
 if (refreshUserDocument) refreshUserDocument();
 await loadAllData();
 } catch (error) {
 logger.error("분할 상환 오류:", error);
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "상환 처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 }
 };

 const handleSubscribe = async (subscribeAmount, repaymentType) => {
 // 🚨 중복 결제 방지 — 이미 처리 중이면 무시
 if (isProcessing) {
 logger.warn("[ParkingAccount] handleSubscribe 중복 호출 차단");
 return;
 }
 logger.log("--- handleSubscribe 시작 ---");
 const amount = parseFloat(subscribeAmount);
 const { product, type } = modal;
 const isLoanType = type === "loans";
 const actionWord = isLoanType ? "대출" : "가입";

 if (isNaN(amount) || amount <= 0) {
 return displayMessage("유효한 금액을 입력하세요.", "error");
 }
 if (!Number.isInteger(amount)) {
 return displayMessage(`${actionWord} 금액은 정수여야 합니다.`, "error");
 }
 // UX 사전검증(즉시 피드백용) — 최종 강제는 서버 subscribeProduct CF가 카탈로그 기준으로 수행.
 if (product.minAmount && amount < product.minAmount) {
 return displayMessage(
 `최소 ${actionWord} 금액은 ${formatCurrency(product.minAmount)}${currencyUnit}입니다.`,
 "error",
 );
 }
 if (product.maxAmount && amount > product.maxAmount) {
 return displayMessage(
 `최대 ${actionWord} 한도는 ${formatCurrency(product.maxAmount)}${currencyUnit}입니다.`,
 "error",
 );
 }

 // 🔥 대출 사전검증(UX) — CF가 동일 규칙을 서버에서 재강제한다.
 if (isLoanType) {
 const hasActiveLoan = (userLoans || []).some(
 (l) => !l.isOptimistic && Number(l.balance) > 0,
 );
 if (hasActiveLoan) {
 return displayMessage(
 "이미 미상환 대출이 있습니다. 기존 대출을 먼저 갚아주세요.",
 "error",
 );
 }
 const lastRepaid =
 userDoc?.lastLoanRepaidAt?.toDate?.() || userDoc?.lastLoanRepaidAt;
 if (lastRepaid) {
 const elapsedMs = Date.now() - new Date(lastRepaid).getTime();
 const COOLDOWN_MS = 24 * 60 * 60 * 1000;
 if (elapsedMs >= 0 && elapsedMs < COOLDOWN_MS) {
 const remainingH = Math.ceil((COOLDOWN_MS - elapsedMs) / (60 * 60 * 1000));
 return displayMessage(
 `대출 상환 후 24시간이 지나야 새 대출이 가능합니다. (남은 시간: ${remainingH}시간)`,
 "error",
 );
 }
 }
 // 순자산 음수 차단은 클라 UX 게이트로 유지(서버 CF는 무결성 경계 규칙만 강제 —
 // 활성대출 차단+현금>0+10배 레버리지가 이미 실효 제약이라 서버 순자산 포팅 생략).
 if (await isNetAssetsNegative(userDoc)) {
 return displayMessage(NEGATIVE_ASSETS_MESSAGE, "error");
 }
 const availableCash = Number(currentCash) || 0;
 if (availableCash <= 0) {
 return displayMessage(
 `대출은 현금을 1${currencyUnit} 이상 보유해야 신청할 수 있습니다.`,
 "error",
 );
 }
 const limitMult = loanCredit ? loanTerms(loanCredit.grade, 0, availableCash).limitMult : 10;
 const maxLoan = Math.floor(availableCash * limitMult);
 if (amount > maxLoan) {
 return displayMessage(
 `대출 한도 초과: ${loanCredit ? `신용 ${loanCredit.grade}등급은 ` : ""}보유 현금(${formatCurrency(availableCash)}${currencyUnit})의 ${limitMult}배(${formatCurrency(maxLoan)}${currencyUnit})까지만 가능합니다.`,
 "error",
 );
 }
 }

 setIsProcessing(true);
 handleCloseModal(); // UX 개선을 위해 모달 즉시 닫기

 try {
 // 🔒 상품 가입(cash 이동·products 문서 생성)을 서버 CF(단일 트랜잭션)로 처리.
 // 구 클라 runTransaction은 본인·교사 cash 및 products 서브컬렉션 직접 write라 money-glitch 벡터 →
 // subscribeProduct CF로 이관. 상품 rate/term/min/max는 서버 카탈로그(bankingSettings)에서 재조회해
 // 클라 위조를 차단하고, 대출 규칙(활성대출·쿨다운·레버리지·적금 일한도)을 서버에서 강제한다.
 // 활동 로그도 CF가 서버 기록(중복 방지). 표시는 loadAllData 재조회로 서버값 반영.
 const subscribeFn = httpsCallable(functions, "subscribeProduct");
 await subscribeFn({
 productType: type,
 productId: product.id,
 amount,
 repaymentType: repaymentType || "lumpSum",
 idempotencyKey: crypto.randomUUID(),
 });

 const repayLabel = isLoanType
 ? repaymentType === "installment"
 ? " [분할 상환]"
 : " [일시 상환]"
 : "";
 displayMessage(
 `${product.name} ${actionWord}이 완료되었습니다.${repayLabel} (선생님 계정과 연동)`,
 isLoanType ? "loan" : "success",
 );

 // 서버 데이터로 다시 로드(상품 목록·현금). 순자산 캐시 무효화로 MyAssets/배너 반영.
 invalidateAssetCaches(userId);
 await loadAllData();
 if (refreshUserDocument) refreshUserDocument();
 } catch (error) {
 logger.error("가입 처리 중 오류 발생:", error);
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 }
 };

 // 만기 수령 / 강제 상환 (force=true면 confirm 스킵, 자동 트리거 용도)
 const handleMaturity = async (product, options = {}) => {
 const { force = false } = options;
 logger.log(`--- handleMaturity 시작 ${force ? "(강제 상환)" : ""} ---`);
 logger.log("처리할 상품:", product);

 const { id, type, balance, termInDays, rate } = product;
 const isLoan = type === "loan";

 if (!userId) {
 displayMessage("사용자 정보가 없습니다. 다시 로그인해주세요.", "error");
 logger.error("handleMaturity: userId가 없습니다.");
 return;
 }

 const dailyRate = rate;
 const isSavings = type === "savings" && product.dailyAmount > 0;
 let total, interest;
 if (isSavings) {
 const result = calculateSavingsInterest(product.dailyAmount, dailyRate, termInDays, termInDays);
 total = result.total;
 interest = result.interest;
 } else {
 const result = calculateCompoundInterest(balance, dailyRate, termInDays);
 total = result.total;
 interest = result.interest;
 }

 logger.log(`계산 결과: ${isSavings ? '적금' : '예금'} 원금=${isSavings ? product.totalDeposited : balance}, 이자=${interest}, 총액=${total}`);

 // 강제 상환(force)은 만기 도달 시 자동 트리거 — 학생 동의 없이 즉시 차감
 if (!force) {
 const confirmMsg = isLoan
 ? `대출 만기 상환: 원금 ${formatCurrency(balance)}${currencyUnit} + 이자 ${formatCurrency(interest)}${currencyUnit} = ${formatCurrency(total)}${currencyUnit}을 상환하시겠습니까?`
 : `만기 수령: 원금 ${formatCurrency(balance)}${currencyUnit} + 이자 ${formatCurrency(interest)}${currencyUnit} = ${formatCurrency(total)}${currencyUnit}을 수령하시겠습니까?`;

 if (!(await confirmDialog(confirmMsg, { danger: true }))) {
 logger.log("사용자가 만기 처리를 취소했습니다.");
 return;
 }
 }

 setIsProcessing(true);
 logger.log("만기 처리 시작...");

 // 🔒 예금/적금 만기 = 서버 redeemDepositSavings CF (이자 서버 재계산·만기도달 서버검증으로
 //   조기 만기 이자 민팅 차단). 구 클라 runTransaction은 본인·교사 cash 직접 write라 batch6 rules
 //   잠금 대상 → CF 이관. total은 표시용(서버가 권위 재계산). 대출 만기(강제상환)는 아래 구 경로 유지(배치5-c2).
 if (!isLoan) {
 try {
 const redeemFn = httpsCallable(functions, "redeemDepositSavings");
 await redeemFn({
 productId: String(id),
 mode: "maturity",
 idempotencyKey: crypto.randomUUID(),
 });
 displayMessage(
 `만기 수령 완료: ${formatCurrency(total)}${currencyUnit} (선생님 계정에서 지급)`,
 "success",
 );
 invalidateAssetCaches(userId);
 await loadAllData();
 if (refreshUserDocument) refreshUserDocument();
 } catch (error) {
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "만기 처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 }
 return;
 }

 // 🔒 대출 만기(강제) 상환 = repayLoan CF mode:maturity (원금 + full-term 이자 서버 재계산, 마이너스 허용).
 //   구 클라 runTransaction은 본인·교사 cash 직접 write라 batch6 rules 잠금 대상 → CF 이관.
 //   total은 표시용(서버 권위 재계산). 예적금 만기는 위 !isLoan 브랜치(redeemDepositSavings)가 이미 처리.
 try {
 const repayFn = httpsCallable(functions, "repayLoan");
 await repayFn({
 productId: String(id),
 mode: "maturity",
 idempotencyKey: crypto.randomUUID(),
 });

 const finalCash = (currentCash || 0) - total;
 displayMessage(
 `${force ? "⚠️ 만기일 도래 - 자동 강제 상환: " : "대출 상환 완료: "}${formatCurrency(total)}${currencyUnit} (선생님 계정으로 이체)${finalCash < 0 ? ` · 잔액 ${formatCurrency(finalCash)}${currencyUnit} (마이너스)` : ""}`,
 "loan",
 );

 invalidateAssetCaches(userId);
 if (refreshUserDocument) refreshUserDocument();
 await loadAllData();
 } catch (error) {
 logger.error("만기 처리 중 오류 발생:", error);
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "만기 처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 logger.log("--- handleMaturity 종료 ---");
 }
 };

 // 중도 해지
 const handleCancelEarly = async (product) => {
 logger.log("--- handleCancelEarly 시작 ---");
 logger.log("중도 해지할 상품:", product);

 const { id, name, type, balance } = product;
 const isLoan = type === "loan";

 // 🔥 대출 상환 시 친구 송금 받은 직후 24시간 차단 (돌려막기 방지)
 if (isLoan) {
   const lastIncoming =
     userDoc?.lastIncomingTransferAt?.toDate?.() ||
     userDoc?.lastIncomingTransferAt;
   if (lastIncoming) {
     const elapsedMs = Date.now() - new Date(lastIncoming).getTime();
     const COOLDOWN_MS = 24 * 60 * 60 * 1000;
     if (elapsedMs >= 0 && elapsedMs < COOLDOWN_MS) {
       const remainingH = Math.ceil(
         (COOLDOWN_MS - elapsedMs) / (60 * 60 * 1000),
       );
       displayMessage(
         `친구로부터 송금받은 후 24시간이 지나야 대출 상환이 가능합니다. (남은 시간: ${remainingH}시간)`,
         "error",
       );
       return;
     }
   }
 }
 // 적금: totalDeposited 사용 (실제 납입한 금액만 반환)
 const refundAmount = (type === "savings" && product.totalDeposited) ? product.totalDeposited : balance;

 // 🔥 대출 일시 상환: 경과 이자까지 합산 (원금 + 누적 이자)
 let loanAccruedInterest = 0;
 let loanTotalRepay = balance;
 let loanElapsedDays = 0;
 if (isLoan) {
 const accrued = calculateAccruedLoanInterest(
 product.balance,
 product.rate,
 product.startDate,
 product.lastRepaymentDate,
 );
 loanAccruedInterest = accrued.interest;
 loanTotalRepay = accrued.total;
 loanElapsedDays = accrued.elapsedDays;
 }

 if (!userId) {
 displayMessage("사용자 정보가 없습니다. 다시 로그인해주세요.", "error");
 logger.error("handleCancelEarly: userId가 없습니다.");
 return;
 }

 const confirmMessage = isLoan
 ? `대출 일시 상환\n\n원금: ${formatCurrency(balance)}${currencyUnit}\n경과 이자: ${formatCurrency(loanAccruedInterest)}${currencyUnit} (${loanElapsedDays}일)\n총 상환액: ${formatCurrency(loanTotalRepay)}${currencyUnit}\n\n상환하시겠습니까?`
 : `'${name}'을(를) 중도 해지하시겠습니까? (이자 없이 납입 원금 ${formatCurrency(refundAmount)}${currencyUnit}만 반환됩니다)`;

 if (!(await confirmDialog(confirmMessage, { danger: true }))) {
 logger.log("사용자가 중도 해지를 취소했습니다.");
 return;
 }

 setIsProcessing(true);
 logger.log("중도 해지 처리 시작...");

 // 🔒 예금/적금 중도 해지 = 서버 redeemDepositSavings CF(mode:cancel — 원금만 환불·무이자).
 //   구 클라 runTransaction은 본인·교사 cash 직접 write라 batch6 rules 잠금 대상 → CF 이관.
 //   refundAmount는 표시용(서버가 권위 재계산). 대출 일시 상환(경과 이자)은 아래 구 경로 유지(배치5-c2).
 if (!isLoan) {
 try {
 const redeemFn = httpsCallable(functions, "redeemDepositSavings");
 await redeemFn({
 productId: String(id),
 mode: "cancel",
 idempotencyKey: crypto.randomUUID(),
 });
 displayMessage(
 `중도 해지 완료: 원금 ${formatCurrency(refundAmount)}${currencyUnit} 반환 (선생님 계정에서 지급)`,
 "success",
 );
 invalidateAssetCaches(userId);
 await loadAllData();
 if (refreshUserDocument) refreshUserDocument();
 } catch (error) {
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "중도 해지 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 }
 return;
 }

 // 선생님 계정 조회 (저장된 teacherId 사용 또는 새로 조회) — 대출 일시상환(구 경로) 전용
 const teacherId = product.teacherId;
 let teacherAccountId = teacherId;
 if (!teacherAccountId) {
 const teacherAccount = await getTeacherAccount(userDoc?.classCode);
 if (!teacherAccount) {
 displayMessage("선생님(은행) 계정을 찾을 수 없습니다.", "error");
 setIsProcessing(false);
 return;
 }
 teacherAccountId = teacherAccount.id;
 }
 logger.log("선생님 계정 ID:", teacherAccountId);

 // --- 낙관적 업데이트 (Optimistic Update) ---
 const originalProducts = {
 deposit: [...userDeposits],
 savings: [...userSavings],
 loan: [...userLoans],
 };
 const originalCash = currentCash;

 const cashChangeAmount = isLoan ? -loanTotalRepay : refundAmount;
 setCurrentCash((prev) => prev + cashChangeAmount);

 if (type === "deposit") {
 setUserDeposits((prev) => prev.filter((p) => p.id !== id));
 } else if (type === "savings") {
 setUserSavings((prev) => prev.filter((p) => p.id !== id));
 } else if (type === "loan") {
 setUserLoans((prev) => prev.filter((p) => p.id !== id));
 }

 try {
 const productRef = doc(db, "users", userId, "products", String(id));
 logger.log("Firestore 문서 참조:", productRef.path);

 await runTransaction(db, async (transaction) => {
 logger.log("트랜잭션 시작");
 const userRef = doc(db, "users", userId);
 const teacherRef = doc(db, "users", teacherAccountId);

 const userSnapshot = await transaction.get(userRef);
 const teacherSnapshot = await transaction.get(teacherRef);

 if (!userSnapshot.exists())
 throw new Error("사용자 정보를 찾을 수 없습니다.");
 if (!teacherSnapshot.exists())
 throw new Error("선생님(은행) 계정을 찾을 수 없습니다.");

 const currentCashInDb = userSnapshot.data()?.cash ?? 0;
 const teacherCashInDb = teacherSnapshot.data()?.cash ?? 0;
 logger.log(
 `현재 보유 현금 (DB): ${currentCashInDb}, 선생님 보유 현금: ${teacherCashInDb}`,
 );

 if (isLoan) {
 // 대출 일시 상환: 학생 → 선생님 (원금 + 경과 이자)
 if (currentCashInDb < loanTotalRepay) {
 throw new Error(
 `대출금을 상환하기에 현금이 부족합니다. (필요: ${formatCurrency(loanTotalRepay)}${currencyUnit} = 원금 ${formatCurrency(balance)} + 이자 ${formatCurrency(loanAccruedInterest)})`
 );
 }
 transaction.update(userRef, {
 cash: increment(-loanTotalRepay),
 lastLoanRepaidAt: serverTimestamp(), // 돌려막기 차단 쿨다운 기록
 });
 transaction.update(teacherRef, { cash: increment(loanTotalRepay) });
 logger.log(`대출 일시 상환: 학생 -${loanTotalRepay} (원금 ${balance} + 이자 ${loanAccruedInterest}, ${loanElapsedDays}일 경과)`);
 } else {
 // 예금/적금 중도 해지: 선생님 → 학생 (납입 원금만, 이자 없음, 마이너스 허용)
 if (teacherCashInDb < refundAmount) {
 logger.log(`[은행] 중도 해지 - 선생님 잔액 부족하지만 진행 (필요: ${refundAmount}, 보유: ${teacherCashInDb})`);
 }
 transaction.update(userRef, { cash: increment(refundAmount) });
 transaction.update(teacherRef, { cash: increment(-refundAmount) });
 logger.log(`중도 해지: 학생 +${refundAmount}, 선생님 -${refundAmount}`);
 }

 transaction.delete(productRef);
 logger.log("상품 문서 삭제 예약");
 logger.log("트랜잭션 커밋 시도");
 });

 logger.log("트랜잭션 성공");

 const successMsg = isLoan
 ? `대출 상환 완료: 원금 ${formatCurrency(balance)} + 이자 ${formatCurrency(loanAccruedInterest)} = 총 ${formatCurrency(loanTotalRepay)}${currencyUnit} (${loanElapsedDays}일 경과)`
 : `중도 해지 완료: 원금 ${formatCurrency(balance)}${currencyUnit} 반환 (선생님 계정에서 지급)`;
 displayMessage(successMsg, isLoan ? "loan" : "success");

 // 🔥 활동 로그 기록 (중도 해지 / 대출 상환)
 const activityType = isLoan
 ? ACTIVITY_TYPES.LOAN_REPAY
 : ACTIVITY_TYPES.DEPOSIT_WITHDRAW;
 logActivity(db, {
 classCode: userDoc?.classCode,
 userId: userId,
 userName: userDoc?.name || "사용자",
 type: activityType,
 description: isLoan
 ? `대출 일시 상환: ${name} (원금 ${formatCurrency(balance)} + 이자 ${formatCurrency(loanAccruedInterest)} = ${formatCurrency(loanTotalRepay)}${currencyUnit}, ${loanElapsedDays}일 경과)`
 : `중도 해지: ${name} (원금 ${formatCurrency(balance)}${currencyUnit}) - 선생님 계정에서`,
 amount: cashChangeAmount,
 metadata: {
 productName: name,
 productType: type,
 principal: balance,
 ...(isLoan && {
 accruedInterest: loanAccruedInterest,
 totalRepaid: loanTotalRepay,
 elapsedDays: loanElapsedDays,
 }),
 isEarlyCancellation: true,
 teacherId: teacherAccountId,
 },
 });

 // 백그라운드에서 userDoc 갱신
 if (refreshUserDocument) {
 logger.log("userDoc 갱신 시작");
 refreshUserDocument();
 }
 await loadAllData();
 } catch (error) {
 logger.error("중도 해지 처리 중 오류 발생:", error);
 displayMessage(`처리 오류: ${error.message}`, "error");

 // --- 낙관적 업데이트 롤백 ---
 setUserDeposits(originalProducts.deposit);
 setUserSavings(originalProducts.savings);
 setUserLoans(originalProducts.loan);
 setCurrentCash(originalCash);
 } finally {
 setIsProcessing(false);
 logger.log("--- handleCancelEarly 종료 ---");
 }
 };

 // 🔒 만기 수령/중도 해지 이중제출(더블클릭 이중 현금이체) 방지 래퍼.
 //   parkingSubmittingRef(동기 가드)로 CF 이중호출 차단. 내부 핸들러는 setIsProcessing을
 //   전 경로 finally로 이미 관리하므로 래퍼는 ref만 관리(단일 해제 지점 → 데드락 없음).
 const handleMaturityGuarded = async (product, options = {}) => {
 if (parkingSubmittingRef.current) return;
 parkingSubmittingRef.current = true;
 try {
 await handleMaturity(product, options);
 } finally {
 parkingSubmittingRef.current = false;
 }
 };
 const handleCancelEarlyGuarded = async (product) => {
 if (parkingSubmittingRef.current) return;
 parkingSubmittingRef.current = true;
 try {
 await handleCancelEarly(product);
 } finally {
 parkingSubmittingRef.current = false;
 }
 };

 const handleParkingDeposit = async (amountStr) => {
 const amount = parseFloat(amountStr);
 if (isNaN(amount) || amount <= 0)
 return displayMessage("유효한 금액을 입력하세요.", "error");
 if (!Number.isInteger(amount))
 return displayMessage("입금액은 정수여야 합니다.", "error");

 // 동기 재진입 가드(더블클릭 이중입금 차단)
 if (parkingSubmittingRef.current) return;
 parkingSubmittingRef.current = true;

 setIsProcessing(true);

 try {
 // 🔒 cash 차감 + 파킹 balance 적립을 서버 CF(단일 트랜잭션)로 처리.
 // 구 클라 runTransaction은 본인 문서/서브컬렉션 직접 write라 money-glitch 벡터 →
 // parkingDeposit CF로 이관(uid=auth.uid 강제·서버 잔액검증·멱등·로그 서버 기록).
 const parkingDepositFn = httpsCallable(functions, "parkingDeposit");
 await parkingDepositFn({ amount, idempotencyKey: crypto.randomUUID() });

 displayMessage(
 `${formatCurrency(amount)}${currencyUnit} 입금 완료.`,
 "success",
 );

 // 파킹 잔액은 onSnapshot 실시간 리스너(위 useEffect)가 CF 커밋 후 서버값으로 자동 수렴한다.
 // 낙관적 업데이트·에러 롤백을 두면 응답 유실 시 리스너의 정확한 값을 stale 값으로 덮어써
 // 잔액이 잘못 표시될 수 있어(교차검증 지적), 표시는 전적으로 리스너에 맡긴다.
 // 활동 로그는 CF가 서버에서 기록(중복 방지).
 // 순자산 표시용 자산 캐시 무효화 → MyAssets/배너가 다음 진입·폴링 시 새 parking 반영.
 invalidateAssetCaches(userId);
 } catch (error) {
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "입금 처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 parkingSubmittingRef.current = false;
 }
 };

 const handleParkingWithdraw = async (amountStr) => {
 const amount = parseFloat(amountStr);
 if (isNaN(amount) || amount <= 0)
 return displayMessage("유효한 금액을 입력하세요.", "error");
 if (!Number.isInteger(amount))
 return displayMessage("출금액은 정수여야 합니다.", "error");

 // 동기 재진입 가드(더블클릭 이중출금 차단)
 if (parkingSubmittingRef.current) return;
 parkingSubmittingRef.current = true;

 setIsProcessing(true);

 try {
 // 🔒 파킹 balance 차감 + cash 적립을 서버 CF(단일 트랜잭션)로 처리.
 // 구 클라 runTransaction은 본인 문서/서브컬렉션 직접 write라 money-glitch 벡터 →
 // parkingWithdraw CF로 이관(uid=auth.uid 강제·서버 잔액검증·멱등·로그 서버 기록).
 const parkingWithdrawFn = httpsCallable(functions, "parkingWithdraw");
 await parkingWithdrawFn({ amount, idempotencyKey: crypto.randomUUID() });

 displayMessage(
 `${formatCurrency(amount)}${currencyUnit} 출금 완료.`,
 "success",
 );

 // 파킹 잔액 표시는 onSnapshot 실시간 리스너가 서버값으로 자동 수렴(입금 핸들러와 동일 사유 —
 // 낙관적 업데이트·롤백 제거로 응답 유실 시 stale 덮어쓰기 방지).
 // 활동 로그는 CF가 서버에서 기록(중복 방지).
 // 순자산 표시용 자산 캐시 무효화 → MyAssets/배너가 다음 진입·폴링 시 새 parking 반영.
 invalidateAssetCaches(userId);
 } catch (error) {
 const msg =
 error?.code === "functions/already-exists"
 ? "이미 처리된 요청입니다."
 : error?.message || "출금 처리 중 오류가 발생했습니다.";
 displayMessage(`처리 오류: ${msg}`, "error");
 } finally {
 setIsProcessing(false);
 parkingSubmittingRef.current = false;
 }
 };

 const handleAdminDeleteSubscribedProduct = async (product) => {
 if (!isAdmin()) {
 displayMessage("관리자 권한이 필요합니다.", "error");
 return;
 }

 if (
 !(await confirmDialog(
 `정말로 이 상품(${product.name})을 강제로 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.`, { danger: true }))
 ) {
 return;
 }

 setIsProcessing(true);
 try {
 const productRef = doc(
 db,
 "users",
 product.userId,
 "products",
 product.id,
 );
 await deleteDoc(productRef);
 displayMessage("상품이 강제로 삭제되었습니다.", "success");
 loadAllData();
 } catch (error) {
 logger.error("관리자 상품 삭제 중 오류:", error);
 displayMessage(`삭제 처리 오류: ${error.message}`, "error");
 } finally {
 setIsProcessing(false);
 }
 };

 if (loading)
 return (
 <div className={cls.container}>금융 정보를 불러오는 중입니다...</div>
 );
 if (!user) return <div className={cls.container}>로그인이 필요합니다.</div>;

 const mainTabClass = (isActive) =>
 `px-3 sm:px-6 py-3 shrink-0 border-none cursor-pointer text-base rounded-t-lg transition-all duration-200 -mb-0.5 ${
 isActive
 ? "bg-indigo-50 font-bold text-indigo-600 border-b-[3px] border-b-indigo-500"
 : "font-medium text-slate-600 border-b-[3px] border-b-transparent hover:text-slate-800"
 }`;

 return (
 <div className={cls.container}>
 {/* 탭 메뉴 */}
 {isAdmin && isAdmin() && (
 <div className="flex gap-1 sm:gap-2.5 mb-6 border-b-2 border-slate-200 relative overflow-x-auto whitespace-nowrap">
 <button
 onClick={() => onViewChange && onViewChange("parking")}
 className={mainTabClass(activeView === "parking")}
 >
 나의 금융 현황
 </button>
  {/* 🗑️ [2026-07-25] '파킹 복구(비활성)' 탭 제거 — 2026-06-22에 봉인된 기능이라 눌러도
      비활성 안내만 떴다(죽은 UI). 비멱등 머니프린터 코드가 번들에 남아 있는 것도 위험해
      버튼과 핸들러를 함께 삭제한다. 복구가 필요하면 git history(ParkingAccount.js)를 참조. */}
 <button
 onClick={() => onViewChange && onViewChange("admin")}
 className={mainTabClass(activeView === "admin")}
 >
 상품 관리
 </button>
 <button
 onClick={() => {
 if (onViewChange) onViewChange("userProducts");
 if (onLoadUserProducts) onLoadUserProducts();
 }}
 className={mainTabClass(activeView === "userProducts")}
 >
 유저 상품 조회
 </button>
 </div>
 )}

 {message && <div className={cls.message(messageType)}>{message}</div>}

 {/* 유저 상품 조회 화면 */}
 {activeView === "userProducts" && isAdmin && isAdmin() && (
 <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
 <h2 className="text-2xl font-bold mb-4 text-slate-800">
 유저별 가입 상품 조회 및 관리
 </h2>
 <p className="text-sm text-slate-400 mb-5">
 클래스 내 모든 유저의 가입 상품을 조회하고 필요시 강제 삭제할 수
 있습니다.
 </p>

 {allUserProducts.length === 0 ? (
 <p className="text-center p-10 text-slate-400">
 가입된 상품이 없습니다.
 </p>
 ) : (
 <div className="overflow-x-auto">
 <table className="w-full border-collapse [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
 <thead>
 <tr className="bg-white/5 border-b-2 border-slate-200">
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 사용자
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 상품명
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 종류
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 잔액/금액
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 금리(일)
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 기간(일)
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 만기일
 </th>
 <th className="p-3 text-left text-sm font-semibold text-slate-400">
 관리
 </th>
 </tr>
 </thead>
 <tbody>
 {allUserProducts.map((product, index) => {
 const typeLabel =
 product.type === "deposit"
 ? "예금"
 : product.type === "savings"
 ? "적금"
 : product.type === "loan"
 ? "대출"
 : "기타";
 return (
 <tr
 key={`${product.userId}-${product.id}-${index}`}
 className="border-b border-slate-100"
 >
 <td className="p-3 text-sm text-slate-700">
 {product.userName}
 </td>
 <td className="p-3 text-sm text-slate-700">
 {product.name}
 </td>
 <td className="p-3 text-sm text-slate-700">
 {typeLabel}
 </td>
 <td className="p-3 text-sm text-indigo-600">
 {formatKoreanCurrency(product.balance || 0)}
 </td>
 <td className="p-3 text-sm text-slate-700">
 {product.rate}%
 </td>
 <td className="p-3 text-sm text-slate-700">
 {product.termInDays}일
 </td>
 <td className="p-3 text-sm text-slate-700">
 {product.maturityDate
 ? new Date(product.maturityDate).toLocaleDateString(
 "ko-KR",
 )
 : "-"}
 </td>
 <td className="p-3">
 <button
 onClick={() =>
 onDeleteUserProduct &&
 onDeleteUserProduct(product)
 }
 className={
 cls.button(false, "danger") +
 " text-xs px-3 py-1.5"
 }
 >
 삭제
 </button>
 </td>
 </tr>
 );
 })}
 </tbody>
 </table>
 <div className="mt-5 text-right text-slate-400 text-sm">
 총 {allUserProducts.length}개의 상품
 </div>
 </div>
 )}
 </div>
 )}

 {/* 기존 금융 현황 화면 */}
 {activeView === "parking" && (
 <div className={cls.grid}>
 <ParkingAccountSection
 balance={parkingBalance}
 dailyInterest={parkingDailyInterest}
 onDeposit={handleParkingDeposit}
 onWithdraw={handleParkingWithdraw}
 isProcessing={isProcessing}
 userCash={currentCash}
 parkingRate={parkingRate}
 />
 <ProductSection
 title="예금"
 kind="deposits"
 icon={ICON_MAP.deposits}
 subscribedProducts={userDeposits}
 availableProducts={depositProducts}
 onSubscribe={(p) => handleOpenModal(p, "deposits")}
 onCancel={handleCancelEarlyGuarded}
 onMaturity={handleMaturityGuarded}
 isAdmin={isAdmin()}
 onAdminDelete={handleAdminDeleteSubscribedProduct}
 />
 <ProductSection
 title="적금"
 kind="savings"
 icon={ICON_MAP.savings}
 subscribedProducts={userSavings}
 availableProducts={installmentProducts}
 onSubscribe={(p) => handleOpenModal(p, "savings")}
 onCancel={handleCancelEarlyGuarded}
 onMaturity={handleMaturityGuarded}
 isAdmin={isAdmin()}
 onAdminDelete={handleAdminDeleteSubscribedProduct}
 />
 <ProductSection
 title="대출"
 kind="loans"
 creditAdjusted={!!loanCredit}
 icon={ICON_MAP.loans}
 subscribedProducts={userLoans}
 availableProducts={loanProducts}
 onSubscribe={(p) => {
 const hasActiveLoan = (userLoans || []).some(
 (l) => !l.isOptimistic && Number(l.balance) > 0,
 );
 if (hasActiveLoan) {
 return displayMessage(
 "이미 미상환 대출이 있습니다. 기존 대출을 먼저 갚아주세요.",
 "error",
 );
 }
 handleOpenModal(p, "loans");
 }}
 onCancel={handleCancelEarlyGuarded}
 onMaturity={handleMaturityGuarded}
 onLoanRepay={handleOpenLoanRepayModal}
 isAdmin={isAdmin()}
 onAdminDelete={handleAdminDeleteSubscribedProduct}
 />
 </div>
 )}
 <SubscriptionModal
 isOpen={modal.isOpen}
 onClose={handleCloseModal}
 product={modal.product}
 productType={modal.type}
 onConfirm={handleSubscribe}
 isProcessing={isProcessing}
 loanCredit={loanCredit}
 />
 <LoanRepaymentModal
 isOpen={loanRepayModal.isOpen}
 onClose={handleCloseLoanRepayModal}
 product={loanRepayModal.product}
 repayMode={loanRepayModal.repayMode}
 onConfirmLumpSum={handleLoanLumpSumRepay}
 onConfirmInstallment={handleLoanInstallmentRepay}
 isProcessing={isProcessing}
 />
 </div>
 );
};

export default ParkingAccount;
