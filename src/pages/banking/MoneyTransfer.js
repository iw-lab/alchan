// src/MoneyTransfer.js - 서버 응답 기반 상태 업데이트 수정 버전

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { useCurrency } from "../../contexts/CurrencyContext";
import { functions, httpsCallable } from "../../firebase";
import pageCss from "./MoneyTransfer.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import { logger } from "../../utils/logger";
import { confirmDialog } from "../../utils/confirmDialog";
import { takeSignature, describeElapsed } from "../../utils/takeSignature";
import { toast } from "../../utils/toast";
import { sortByStudentNumber, plainStudentName, studentNumberOf } from "../../utils/studentOrder";
import { toAmount, loadTransferDefault, saveTransferDefault } from "../../utils/transferDefaults";
import SendGrid from "../../components/SendGrid";
import useAppointedJobTitle from "../../hooks/useAppointedJobTitle";

function MoneyTransfer() {
  usePageCss(pageCss);
  // AuthContext에서 필요한 데이터와 함수를 가져옵니다.
  const {
    userDoc,
    allClassMembers,
    loading: authLoading,
    setUserDoc,
    setAllClassMembers,
    refreshAllUsers,
  } = useAuth();
  const { currencyUnit } = useCurrency();

  // 컴포넌트 내부 상태 관리
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [amount, setAmount] = useState(""); // 기본 금액 — 고치면 이 기기에 남는다(transferDefaults)
  const [own, setOwn] = useState({}); // 그 학생에게만 다르게 보낼 값(비면 기본 금액)
  const [done, setDone] = useState({}); // 칸마다 «✓ 보냈어요»
  const [amountType, setAmountType] = useState("fixed");
  const [action, setAction] = useState("send");
  const [takeMode, setTakeMode] = useState("toMe"); // "toMe" 또는 "remove"
  // 🔴 마이너스까지 회수할지 — **기본 켜짐**(2026-08-31 사용자 지시).
  //    2026-07-27 에 −50,000,000 회수가 28분 간격으로 두 번 들어가 한 학생이 −99,724,000 이
  //    된 사고가 있었고, 그 뒤로 이 스위치는 '매번 손으로 켜고 제출하면 다시 꺼지는' 것이었다.
  //    그런데 이 학급에선 벌칙·빚 회수가 일상이라, 매번 켜는 쪽이 오히려 실수를 부른다는
  //    선생님 판단으로 기본 켜짐이 됐다. 화면이 마음대로 끄지도 않는다.
  //    ⚠️ 그래서 사고를 가르는 자리가 **전부 확인창으로 옮겨갔다**:
  //       ① 마이너스 회수마다 금액·인원·결과를 글자로 보여주고 확인을 받고
  //       ② 직전에 성공한 **같은 회수**가 있으면 "N분 전에 같은 걸 했다"고 함께 알린다.
  //       둘 중 하나라도 지우면 2026-07-27 형태를 막는 것이 하나도 안 남는다.
  const [allowNegative, setAllowNegative] = useState(true);
  // 기본 세금 10% (보내기 시 학생은 90% 수령). 마이너스 학생 보충 시 부족분만큼만
  // 보내면 10%가 빠져 1/10이 마이너스로 남으니, 그때는 세금 칸을 0으로 두고 보낼 것.
  const [taxRate, setTaxRate] = useState(10);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selectAll, setSelectAll] = useState(false);
  const [busyIds, setBusyIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // 동기 재진입 가드(더블클릭 이중지급/회수 차단 — 화면 상태가 늦게 바뀌는 틈 보완).
  // 학생별로 잠근다 — 1번을 보내는 동안 2번 버튼을 눌러도 씹히지 않게.
  const inFlightRef = useRef(new Set());
  // 🔴 직전에 **성공한 회수**의 지문. 2026-07-27 사고는 같은 −50,000,000 회수를 28분 뒤
  //    한 번 더 누른 것이었다. 확인창은 "마이너스인 줄 몰랐다"는 막지만 "이미 한 걸 잊었다"는
  //    못 막는다 — 그 자리를 이 기억이 맡는다. **막지 않고 알려만 준다**(사용자 결정):
  //    정말 두 번 하려는 경우가 있기 때문이다.
  //    화면을 벗어나면 사라진다(서버에 저장하지 않는다 — 판단 재료일 뿐 통제가 아니다).
  const lastTakeRef = useRef(null); // { sig, at, count }
  // 요청 내용(대상·금액·방식)마다 고정 멱등키: 실패 뒤 같은 요청을 다시 누르면 같은 키를 써서 이미 처리된
  // 학생의 중복 지급/회수를 막는다(대상별 서브키 `${key}_${id}`가 서버에서 already-exists로 skip).
  // 전부 끝나면 지운다(다음은 별개 작업). 내용이 바뀌면 키도 다르다 — 옛 키로 새 금액이 «이미 처리됨»에 빠지지 않게.
  const idemKeysRef = useRef(new Map());

  // 위임 학생인 경우 실제 관리자 정보 사용
  // 위임받은 학생 또는 교사가 임명한 대통령(2026-11-17) — 서버 transferPower.js 가 다시 판정한다
  const isAppointedPresident = useAppointedJobTitle(userDoc, "대통령");
  const isDelegated = !userDoc?.isAdmin && !userDoc?.isSuperAdmin && (userDoc?.delegatedPermissions?.moneyTransfer === true || isAppointedPresident);
  // 마이너스(빚)까지 가져오기: 교사 · 교사가 임명한 대통령만(2026-11-20). 위임만 받은 학생은 서버가 무시한다.
  const canGoNegative = !isDelegated || isAppointedPresident;
  // 대통령은 «마이너스 허용»이 꺼진 채로 시작한다 — 켜는 것은 대통령이 직접 고른다(교사 화면 기본값은 그대로).
  useEffect(() => {
    if (isAppointedPresident) setAllowNegative(false);
  }, [isAppointedPresident]);
  const classAdmin = isDelegated
    ? allClassMembers?.find(m => m.isAdmin || m.isSuperAdmin)
    : null;
  // effectiveAdminId(국고 대상)는 서버 CF가 auth·delegatedPermissions에서 파생한다(클라 미신뢰).
  const adminName = isDelegated ? classAdmin?.name : userDoc?.name;
  const adminClassCode = userDoc?.classCode;

  // 학번 순(utils/studentOrder) — 번호 없는 교사·관리자는 맨 뒤
  const users = useMemo(() => sortByStudentNumber(allClassMembers), [allClassMembers]);

  // 번호 없는 사람(교사 등)만 이름 옆에 구분 정보를 붙인다 — 학생은 앞의 큰 번호가 구분이다
  const getUserIdentityText = useCallback((member) => {
    if (member.email) {
      return member.email;
    }

    return `ID ${String(member.id || "").slice(0, 6)}`;
  }, []);

  // 🔥 [버그픽스] 학생 목록 새로고침은 학급당 1회만.
  // refreshAllUsers(=refreshClassmates)는 force=true로 전교생을 캐시 무시하고 읽는데,
  // 그 identity가 매 fetch마다 바뀌어(AuthContext의 fetchClassmatesFromFirestore가
  // 자신이 set하는 users/classmates/allClassMembers를 deps로 가짐) effect가 무한 재실행 →
  // 송금 페이지를 켜둔 탭이 전교생 읽기를 끝없이 반복(밤중 읽기 폭주의 정체)했다.
  // ref 가드로 같은 학급은 1회만 새로고침하여 루프를 차단한다.
  const lastRefreshedClassCodeRef = useRef(null);
  useEffect(() => {
    if (!adminClassCode || typeof refreshAllUsers !== "function") return;
    if (lastRefreshedClassCodeRef.current === adminClassCode) return;
    lastRefreshedClassCodeRef.current = adminClassCode;

    refreshAllUsers().catch((refreshError) => {
      logger.warn("[MoneyTransfer] 학생 목록 새로고침 실패:", refreshError);
    });
  }, [adminClassCode, refreshAllUsers]);

  // 금액 타입(고정/퍼센트)이 변경될 때만 선택 초기화 (보내기↔가져오기 전환 시 유지)
  useEffect(() => {
    setSelectedUsers([]);
    setSelectAll(false);
    setOwn({});
  }, [amountType]);

  // 정해 둔 기본 금액 불러오기 — 고정 금액과 퍼센트는 따로 기억한다
  const myUid = userDoc?.uid || userDoc?.id;
  useEffect(() => {
    setAmount(loadTransferDefault(`money_${amountType}`, myUid));
  }, [amountType, myUid]);
  const changeDefault = (value) => {
    setAmount(value);
    if (isValidValue(toAmount(value))) saveTransferDefault(`money_${amountType}`, myUid, value);
  };
  const isValidValue = (n) => n >= 1 && n <= (amountType === "percentage" ? 100 : 10000000000);
  // 칸에 적은 값이 있으면 그것만 본다 — 잘못 적은 값을 기본 금액으로 바꿔 보내지 않는다
  const valueOf = (id) => toAmount(!selectedUsers.includes(id) && own[id] ? own[id] : amount);
  useEffect(() => { setDone({}); }, [action]);

  // 사용자 선택 핸들러
  const handleUserSelection = (userId) => {
    setSelectedUsers((prevSelected) =>
      prevSelected.includes(userId)
        ? prevSelected.filter((id) => id !== userId)
        : [...prevSelected, userId],
    );
  };

  // 전체 선택 핸들러
  const handleSelectAll = () => {
    setSelectAll((prev) => {
      const newSelectAll = !prev;
      setSelectedUsers(newSelectAll ? users.map((user) => user.id) : []);
      return newSelectAll;
    });
  };

  // 미리보기 금액 계산 함수
  const calculatePreviewAmount = useCallback(
    (userCash, inputValue, applyTax = false) => {
      let baseAmount;
      if (amountType === "percentage") {
        baseAmount = Math.floor((userCash * Number(inputValue)) / 100);
      } else {
        baseAmount = Number(inputValue);
      }

      if (applyTax && action === "send") {
        const taxAmount = Math.floor((baseAmount * taxRate) / 100);
        return baseAmount - taxAmount;
      }

      return baseAmount;
    },
    [amountType, action, taxRate],
  );

  // 고른 학생 모두에게 기본 금액으로
  const handleSubmit = (e) => {
    e.preventDefault();
    if (selectedUsers.length === 0 || !isValidValue(toAmount(amount))) {
      setError("학생을 고르고 기본 금액(퍼센트는 1~100)을 정해 주세요.");
      return;
    }
    runTransfer(selectedUsers, toAmount(amount), null);
  };

  // 보내기/가져오기 실행. single = 칸의 버튼으로 바로 보낼 때 그 학생, 여러 명이면 null
  // 잠금은 확인창보다 먼저 — 빠르게 두 번 눌러 확인창이 두 개 떠 두 번 처리되지 않게. 취소·실패해도 반드시 푼다.
  const runTransfer = async (targetIds, inputValue, single) => {
    if (targetIds.some((id) => inFlightRef.current.has(id))) {
      if (!single) toast.error("아직 처리 중인 학생이 있어요. 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    targetIds.forEach((id) => inFlightRef.current.add(id));
    setBusyIds(new Set(inFlightRef.current));
    if (!single) setBulkBusy(true);
    try {
      await processTransfer(targetIds, inputValue, single);
    } finally {
      targetIds.forEach((id) => inFlightRef.current.delete(id));
      setBusyIds(new Set(inFlightRef.current));
      if (!single) setBulkBusy(false);
    }
  };

  const processTransfer = async (targetIds, inputValue, single) => {
    // 🔴 마이너스 회수는 **숫자를 눈으로 다시 보게** 한다 (2026-08-28, grok 레인 지적).
    //    체크박스 하나만으로는 오타(0 하나 더)와 의도를 못 가른다. 2026-07-27 사고도
    //    악의가 아니라 같은 회수를 28분 뒤 한 번 더 누른 것이었다. 금액과 결과를 글자로
    //    보여주고 확인을 받는다 — 자동으로 자르는 대신 **사람이 판단할 재료**를 준다.
    if (action === "take" && allowNegative && canGoNegative) {
      const 대상 = targetIds.length;
      const 표기 =
        amountType === "percentage"
          ? `현재 잔액의 ${inputValue}%`
          : `${Number(inputValue).toLocaleString()}${currencyUnit}`;
      // 직전에 성공한 회수와 **같은 금액·같은 학생들**이면 그 사실을 함께 보여준다.
      // (막지 않는다 — 정말 두 번 회수할 때가 있다. 잊고 누른 것인지 아닌지는 사람이 안다.)
      const 지문 = takeSignature(action, amountType, inputValue, targetIds);
      const 직전 = lastTakeRef.current;
      const 중복문구 =
        직전 && 직전.sig === 지문
          ? `⏰ ${describeElapsed(Date.now() - 직전.at)} 전에 같은 금액을 같은 학생들에게서 가져갔습니다.\n\n`
          : "";
      const ok = await confirmDialog(
        `학생 ${대상}명에게서 ${표기}을(를) 가져옵니다.\n\n` +
          중복문구 +
          `⚠️ 잔액이 모자라면 **마이너스(빚)** 가 됩니다. 계속할까요?`,
        { danger: true, confirmText: "마이너스까지 가져오기" },
      );
      if (!ok) return;
    }

    if (single) setDone((v) => ({ ...v, [single.id]: "" })); // 앞서 성공한 «✓» 가 이번 실패를 가리지 않게
    setMessage("");
    setError("");

    try {
      // 한 명씩 누를 때는 목록을 다시 읽지 않는다 — 누를 때마다 전교생을 읽게 되고, 잔액 계산은 어차피 서버가 한다
      const refreshedUsers =
        !single && typeof refreshAllUsers === "function"
          ? await refreshAllUsers()
          : allClassMembers;
      const latestUsers = Array.isArray(refreshedUsers)
        ? refreshedUsers
        : allClassMembers;

      if (!single && latestUsers.length > 0) {
        setAllClassMembers(latestUsers);
      }

      const latestUsersById = new Map(
        latestUsers.map((member) => [member.id, member]),
      );
      const targetUsersData = targetIds
        .map((userId) => latestUsersById.get(userId))
        .filter(Boolean);

      if (targetUsersData.length !== targetIds.length) {
        throw new Error(
          "학생 목록이 변경되었습니다. 대상 학생을 다시 선택한 뒤 다시 시도해주세요.",
        );
      }

      // ✨ 서버 CF로 지급/회수 실행(권한·국고 대상은 서버가 auth에서 파생 — adminId/classCode 미신뢰).
      const reqSig = [takeSignature(action, amountType, inputValue, targetIds), action === "send" ? taxRate : `${takeMode}_${allowNegative}`].join("|");
      if (!idemKeysRef.current.has(reqSig)) idemKeysRef.current.set(reqSig, crypto.randomUUID());
      const adminCashActionFn = httpsCallable(functions, "adminCashAction");
      const {
        count,
        totalProcessed,
        updatedUsers,
        failures,
        clampedCount,
        clampedShortfall,
        noBalanceCount,
      } = (
        await adminCashActionFn({
          targetUserIds: targetUsersData.map((u) => u.id),
          action,
          takeMode: action === "take" ? takeMode : undefined,
          amountType,
          amount: inputValue,
          taxRate,
          // 회수에만 의미가 있다. 서버도 action!=="send" 이고 **진짜 관리자**일 때만 받아들인다.
          allowNegative: action === "take" && canGoNegative ? allowNegative === true : undefined,
          idempotencyKey: idemKeysRef.current.get(reqSig),
        })
      ).data;

      // ✨ 서버에서 받은 '진짜' 데이터로 로컬 상태 업데이트
      if (updatedUsers && updatedUsers.length > 0) {
        // 1. 대상 사용자들의 잔액 업데이트
        setAllClassMembers((currentMembers) =>
          currentMembers.map((member) => {
            const updatedInfo = updatedUsers.find((u) => u.id === member.id);
            return updatedInfo
              ? { ...member, cash: updatedInfo.newCash }
              : member;
          }),
        );

        // 2. 관리자 본인의 잔액 업데이트 (위임 학생이면 본인 잔액은 변경 없음)
        //    ⚠️ send는 학급경제 민팅 모델이라 서버가 관리자 cash를 차감하지 않는다(원본·CF 동일).
        //    과거엔 여기서 -totalProcessed로 낙관 차감했으나, 서버가 관리자 문서를 write하지 않아
        //    onSnapshot이 안 울려 새로고침 전까지 잘못된 값이 남았다(민팅 모델과 모순) → 제거.
        //    take/toMe만 국고(관리자)에 +totalProcessed 적립(서버 increment과 수렴).
        if (!isDelegated && action === "take" && takeMode === "toMe") {
          setUserDoc((currentAdminDoc) => {
            const currentAdminCash = Number(currentAdminDoc.cash || 0);
            return { ...currentAdminDoc, cash: currentAdminCash + totalProcessed };
          });
        }
      }

      // 성공 메시지 설정
      const actionText =
        action === "send"
          ? "보내기"
          : takeMode === "toMe"
            ? "가져오기"
            : "없애기";
      const failCount = Array.isArray(failures) ? failures.length : 0;
      // 🔒 잔액이 모자라 요청보다 적게 회수된 경우를 **여기서 바로** 알린다(2026-08-20).
      //   회수는 0원을 바닥으로 하므로 "50만 눌렀는데 12만만 갔다"가 정상 동작인데,
      //   화면이 아무 말도 안 하면 선생님은 실패로 읽는다(그러면 다시 누른다).
      const clamped = Number(clampedCount) || 0;
      const shortfall = Number(clampedShortfall) || 0;
      const clampNote =
        clamped > 0
          ? ` · ${clamped}명은 잔액이 모자라 가진 만큼만 회수(${shortfall.toLocaleString()}${currencyUnit} 미처리 — 0${currencyUnit} 아래로는 내려가지 않습니다)`
          : "";
      // 잔액이 0 이하라 아예 못 가져간 학생. 종전엔 결과에서 통째로 빠져서
      // 선생님이 "왜 이 학생은 안 됐지"를 알 방법이 없었다.
      const noBalance = Number(noBalanceCount) || 0;
      const noBalanceNote =
        noBalance > 0 ? ` · ${noBalance}명은 잔액이 없어 건너뜀` : "";
      // 🔴 한 푼도 안 옮겨졌는데 «0명에게 … 가져오기 완료!»라고 하면 된 줄 안다(2026-11-20 —
      //    대통령이 가져오기를 4번 눌렀고 4번 모두 대상 잔액이 마이너스라 서버가 건너뛰었다).
      const movedNothing = action === "take" && !(count > 0) && failCount === 0;
      if (movedNothing) {
        setError(
          `가져온 돈이 없습니다 — 고른 ${noBalance || targetIds.length}명의 잔액이 0${currencyUnit} 이하입니다.` +
            (!canGoNegative
              ? " 잔액이 있는 친구만 가져올 수 있어요(빚을 지게 하는 것은 선생님만)."
              : " 빚이 되더라도 가져오려면 «마이너스 허용»을 체크하세요."),
        );
        setTimeout(() => setError(""), 9000);
      } else if (single) {
        // 서버 합계는 세금 빼기 전 값이라, 학생이 실제로 받은 돈으로 적는다(서버와 같은 셈: 세금은 내림)
        const total = Number(totalProcessed || 0);
        const net = action === "send" ? total - Math.floor((total * taxRate) / 100) : total;
        const moved = `${net.toLocaleString()}${currencyUnit}`;
        if (failCount > 0) {
          toast.error(`${plainStudentName(single)} — 처리하지 못했어요: ${failures[0]?.reason || failures[0]?.message || "다시 눌러 주세요."}`);
        } else {
          setDone((v) => ({
            ...v,
            [single.id]: count > 0
              ? `✓ ${moved} ${action === "send" ? "보냈어요" : takeMode === "toMe" ? "가져왔어요" : "없앴어요"}`
              : noBalance > 0 ? "잔액이 없어 건너뛰었어요" : "이미 처리된 요청이에요",
          }));
        }
      } else
      setMessage(
        `${count}명에게 ${amountType === "percentage" ? `${inputValue}%` : `${inputValue.toLocaleString()}${currencyUnit}`} ${actionText} 완료! (총 ${totalProcessed.toLocaleString()}${currencyUnit} 처리${action === "send" && taxRate > 0 ? `, 세금 ${taxRate}% 적용` : ""})${failCount > 0 ? ` · ⚠️ ${failCount}명 처리 실패(실패한 학생만 골라 두었어요)` : ""}${clampNote}${noBalanceNote}`,
      );

      // 🔴 성공한 **회수**만 기억한다(지급은 대상 아님). 다음에 같은 금액·같은 학생들을
      //    다시 회수하려 하면 확인창이 "N분 전에 같은 걸 했다"고 알려 준다.
      //    실패분이 있으면 기억하지 않는다 — 재시도를 중복으로 오해시키면 안 된다.
      if (action === "take" && failCount === 0 && count > 0) {
        lastTakeRef.current = {
          sig: takeSignature(action, amountType, inputValue, targetIds),
          at: Date.now(),
          count,
        };
      }

      // 서버가 답을 줬으면 이 요청은 끝난 것 — 키를 지운다(한 명짜리 실패만 같은 키로 다시). 답이 없으면(catch) 키를
      // 남겨, 같은 요청을 다시 눌러도 이미 처리된 학생은 서버가 건너뛴다.
      if (failCount === 0) {
        idemKeysRef.current.delete(reqSig);
        if (single) {
          setOwn((v) => ({ ...v, [single.id]: "" }));
        } else {
          setSelectedUsers((prev) => prev.filter((id) => !targetIds.includes(id)));
          setSelectAll(false);
        }
      } else if (!single) {
        // 실패한 학생만 골라 둔다 — 다시 누르면 그 학생들만 가고, 이미 받은 학생은 또 받지 않는다
        idemKeysRef.current.delete(reqSig);
        const failedIds = failures.map((f) => f.id);
        setSelectedUsers((prev) => prev.filter((id) => !targetIds.includes(id) || failedIds.includes(id)));
        setSelectAll(false);
      }

      if (!single) setTimeout(() => setMessage(""), failCount > 0 ? 6000 : 3000);
    } catch (err) {
      logger.error("처리 중 오류 발생:", err);
      if (single) {
        toast.error(`${plainStudentName(single)} — 처리하지 못했어요: ${err.message} (다시 눌러도 두 번 처리되지 않아요)`);
        return;
      }
      setError(`오류가 발생했습니다: ${err.message} — 고른 학생 그대로 다시 누르면 두 번 처리되지 않아요.`);
      // 오류 발생 시에는 데이터를 다시 불러오는 것이 가장 정확하지만,
      // Firestore 사용 최소화를 위해 여기서는 에러 메시지만 표시합니다.
      setTimeout(() => setError(""), 5000);
    } finally {
      // 예전엔 여기서 스위치를 껐다(한 번 쓰고 꺼짐). 2026-08-31 사용자 지시로 그만뒀다 —
      // 선생님이 끈 것이 아니라 **화면이 마음대로 끄는 것**이 불편했기 때문이다.
      // 끄고 싶으면 선생님이 직접 체크를 푼다. 그 선택은 이 화면에 있는 동안 유지된다.
      // ⚠️ 반복 회수를 막는 것은 이 초기화가 아니라 위의 확인창이다 — 그걸 지울 때는
      //    2026-07-27 사고를 다시 읽고 결정할 것.
    }
  };

  const previewAmounts = useMemo(() => {
    if (!toAmount(amount) || selectedUsers.length === 0) return {};
    const preview = {};
    selectedUsers.forEach((userId) => {
      const user = users.find((u) => u.id === userId);
      if (user) {
        const userCash = Number(user.cash || 0);
        const applyTax = action === "send";
        preview[userId] = calculatePreviewAmount(userCash, amount, applyTax);
      }
    });
    return preview;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUsers, amount, action, users, calculatePreviewAmount]); // amountType과 taxRate는 calculatePreviewAmount 내부에서 사용됨

  // 관리자 또는 위임된 학생이 아닌 경우 접근 제한
  const isAdminUser = userDoc?.isAdmin || userDoc?.isSuperAdmin;
  const hasDelegatedMoneyPermission = userDoc?.delegatedPermissions?.moneyTransfer === true || isAppointedPresident;
  if (!isAdminUser && !hasDelegatedMoneyPermission) {
    return (
      <div className="money-transfer-container">
        <div style={{padding:'40px',textAlign:'center',color:'#f87171'}}>
          권한이 없습니다. 관리자, 위임받은 학생, 임명된 대통령만 사용할 수 있습니다.
        </div>
      </div>
    );
  }

  return (
    <div className="money-transfer-container">
      <div className="header">
        <div className="admin-info">
          <span className="admin-label">{isDelegated ? "위임 실행" : "관리자"}</span>
          <span className="admin-name">{isDelegated ? `${userDoc?.name} (위임: ${adminName})` : (adminName || "로딩 중...")}</span>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      <form onSubmit={handleSubmit} className="transfer-form">
        <div className="action-selector">
          <button
            type="button"
            className={`action-btn ${action === "send" ? "active send" : ""}`}
            onClick={() => setAction("send")}
          >
            <span className="icon">📤</span> 보내기
          </button>
          <button
            type="button"
            className={`action-btn ${action === "take" ? "active take" : ""}`}
            onClick={() => setAction("take")}
          >
            <span className="icon">📥</span> 가져오기
          </button>
        </div>

        {action === "take" && (
          <div className="take-mode-section">
            <h4>가져오기 옵션</h4>
            <div className="take-mode-selector">
              <label
                className={`mode-option ${takeMode === "toMe" ? "active" : ""}`}
              >
                <input
                  type="radio"
                  name="takeMode"
                  value="toMe"
                  checked={takeMode === "toMe"}
                  onChange={(e) => setTakeMode(e.target.value)}
                />
                <span className="radio-custom"></span>
                <span className="mode-text">
                  <strong>{isDelegated ? "💰 국고로 가져오기" : "💰 나에게 가져오기"}</strong>
                  <small>
                    {isDelegated
                      ? `선택한 학생들의 돈을 국고(${adminName || "선생님"} 계좌)로 가져옵니다. 내 계좌로는 들어오지 않아요.`
                      : "선택한 학생들의 돈을 내 계좌로 가져옵니다"}
                  </small>
                </span>
              </label>
              <label
                className={`mode-option ${takeMode === "remove" ? "active" : ""}`}
              >
                <input
                  type="radio"
                  name="takeMode"
                  value="remove"
                  checked={takeMode === "remove"}
                  onChange={(e) => setTakeMode(e.target.value)}
                />
                <span className="radio-custom"></span>
                <span className="mode-text">
                  <strong>🗑️ 돈 없애기</strong>
                  <small>선택한 학생들의 돈을 영구적으로 제거합니다</small>
                </span>
              </label>
            </div>
            {!canGoNegative ? (
              <p className="take-floor-note" style={{ marginTop: "12px", padding: "10px 12px", borderRadius: "10px", border: "1px solid #e2e8f0", background: "#f8fafc", fontSize: "13px", color: "#334155" }}>
                잔액이 0{currencyUnit} 이하인 친구에게서는 가져올 수 없어요. 가진 만큼까지만 가져옵니다.
                (빚을 지게 하는 것은 선생님만 할 수 있어요.)
              </p>
            ) : (
            <label
              style={{
                display: "flex", alignItems: "flex-start", gap: "8px",
                marginTop: "12px", padding: "10px 12px", borderRadius: "10px",
                border: `1px solid ${allowNegative ? "#fca5a5" : "#e2e8f0"}`,
                background: allowNegative ? "#fef2f2" : "#f8fafc",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={allowNegative}
                onChange={(e) => setAllowNegative(e.target.checked)}
                style={{ marginTop: "3px" }}
              />
              <span className="mode-text">
                <strong style={{ color: allowNegative ? "#b91c1c" : "#334155" }}>
                  ⚠️ 잔액보다 많이 가져오기(마이너스 허용)
                </strong>
                <small>
                  체크하면 학생 잔액이 <b>마이너스</b>가 될 때까지 가져옵니다. 벌칙·빚
                  용도예요. 체크하지 않으면 가진 만큼만 가져옵니다.
                </small>
              </span>
            </label>
            )}
          </div>
        )}

        {/* 금액 + 세금 한 줄 배치 — 외곽 카드 제거(카드 안에 카드 방지), 간격으로만 구분 */}
        <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '20px' }}>
          {/* 금액 설정 */}
          <div style={{ flex: '1 1 260px', minWidth: '220px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <strong style={{ fontSize: '14px', color: '#1e293b' }}>기본 {amountType === "fixed" ? "금액" : "퍼센트"} <small style={{ fontWeight: 500, color: '#64748b' }}>— 정해 두면 다음에도 그대로예요</small></strong>
            <div className="amount-type-selector" style={{ margin: 0, justifyContent: 'flex-start' }}>
              <label className={`type-option ${amountType === "fixed" ? "active" : ""}`}>
                <input type="radio" name="amountType" value="fixed" checked={amountType === "fixed"} onChange={(e) => setAmountType(e.target.value)} />
                <span className="radio-custom"></span> 고정 금액
              </label>
              <label className={`type-option ${amountType === "percentage" ? "active" : ""}`}>
                <input type="radio" name="amountType" value="percentage" checked={amountType === "percentage"} onChange={(e) => setAmountType(e.target.value)} />
                <span className="radio-custom"></span> 퍼센트 (%)
              </label>
            </div>
            <div className="amount-input-group">
              <input type="number" value={amount} onChange={(e) => changeDefault(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} aria-label="기본 금액" placeholder={amountType === "fixed" ? "기본 금액" : "기본 퍼센트"} min="1" max={amountType === "percentage" ? "100" : undefined} className="amount-input" />
              <span className="amount-unit">{amountType === "fixed" ? currencyUnit : "%"}</span>
            </div>
          </div>

          {/* 세금 설정 (보내기일 때만) */}
          {action === "send" && (
            <div style={{ flex: '0 0 160px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="taxRate" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)' }}>💸 세금</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#ffffff', border: '1px solid #e0e7ff', borderRadius: '10px', padding: '0 12px', height: '44px' }}>
                <input type="number" id="taxRate" value={taxRate} onChange={(e) => setTaxRate(Math.max(0, Math.min(100, Number(e.target.value))))} min="0" max="100" className="tax-input" style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '15px', fontWeight: 600 }} />
                <span style={{ fontWeight: 600, color: '#64748b' }}>%</span>
              </div>
            </div>
          )}
        </div>

        {/* 세금 미리보기 */}
        {action === "send" && isValidValue(toAmount(amount)) && (
          <div className="tax-preview" style={{ marginBottom: '16px', padding: '10px 14px', background: 'var(--accent-bg)', borderRadius: '10px', fontSize: '13px', border: '1px solid var(--border-accent)' }}>
            {amountType === "fixed" ? (
              <>
                실제 지급액: {calculatePreviewAmount(0, amount, true).toLocaleString()}{currencyUnit}
                (세금 {Math.floor((Number(amount) * taxRate) / 100).toLocaleString()}{currencyUnit} 제외)
              </>
            ) : (
              `각 학생 잔액의 ${amount}%에서 세금 ${taxRate}%가 추가로 차감됩니다.`
            )}
          </div>
        )}

        <div className="send-section">
          <div className="section-header" style={{ flexWrap: "wrap", gap: "8px" }}>
            <p style={{ margin: 0, fontSize: "14px", color: "#475569", wordBreak: "keep-all" }}>
              학생 칸의 «{action === "send" ? "보내기" : "가져오기"}»를 누르면 바로 처리돼요. 칸을 비워 두면 기본 {amountType === "fixed" ? "금액이에요" : "퍼센트예요"}.
            </p>
            <label className="select-all-label" style={{ minHeight: "44px" }}>
              <input type="checkbox" className="h-5 w-5" checked={selectAll} onChange={handleSelectAll} />
              전체 선택
            </label>
          </div>
          {selectedUsers.length > 0 && (
            <button type="submit" className={`submit-btn ${action}`} style={{ marginBottom: "12px" }}
              disabled={authLoading || bulkBusy || !isValidValue(toAmount(amount))}>
              {bulkBusy ? <><span className="spinner"></span> 처리 중...</> : `고른 ${selectedUsers.length}명에게${action === "send" ? "" : "서"} ${toAmount(amount) ? `${toAmount(amount).toLocaleString()}${amountType === "fixed" ? currencyUnit : "%"}씩 ` : ""}${action === "send" ? "보내기" : "가져오기"}`}
            </button>
          )}
          {authLoading && users.length === 0 ? (
            <div className="loading">사용자 목록을 불러오는 중입니다...</div>
          ) : (
            <SendGrid
              users={users} selected={selectedUsers} onToggle={handleUserSelection}
              own={own} onOwn={(id, v) => setOwn((prev) => ({ ...prev, [id]: v }))}
              valueOf={valueOf} isValid={isValidValue} busyIds={busyIds} done={done}
              onSend={(user) => runTransfer([user.id], valueOf(user.id), user)}
              action={action} unit={amountType === "fixed" ? currencyUnit : "%"}
              defaultText={toAmount(amount) ? toAmount(amount).toLocaleString() : amountType === "fixed" ? "금액" : "%"}
              subText={(u) => (studentNumberOf(u) === null ? getUserIdentityText(u) : "")}
              balanceText={(u) => `잔액 ${u.cash?.toLocaleString() || 0}${currencyUnit}`}
              previewText={(u) => (previewAmounts[u.id] === undefined ? "" : `${action === "send" ? "+" : "−"}${previewAmounts[u.id].toLocaleString()}${currencyUnit}`)}
            />
          )}
        </div>

      </form>
    </div>
  );
}

export default MoneyTransfer;
