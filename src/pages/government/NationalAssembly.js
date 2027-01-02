// src/NationalAssembly.js
import { getCurrencyUnit } from "../../utils/numberFormatter";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import pageCss from "./NationalAssembly.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import { useAuth } from "../../contexts/AuthContext";
import { db } from "../../firebase";
import { usePolling } from "../../hooks/usePolling";
import { useBackClose } from "../../hooks/useBackClose";
import { invalidateCache as invalidateFetchCache } from "../../utils/fetchCache";
import { AlchanLoading } from "../../components/AlchanLayout";

import { logger } from "../../utils/logger";
// Firestore v9 모듈식 API에서 필요한 함수들을 직접 한 번에 가져옵니다.
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  increment,
  writeBatch,
  setDoc,
  serverTimestamp,
  runTransaction, // ❗ runTransaction 함수 추가
} from "firebase/firestore";

import { hasJobTitle } from "../../utils/jobPermissions";
import { formatLawFine } from "../../utils/numberFormatter";
import { toast } from "../../utils/toast";
import { confirmDialog } from "../../utils/confirmDialog";
import { currentNickname } from "../../utils/displayName";
import { PageHeader } from "../../components/PageWrapper";
import { Megaphone, ScrollText, Landmark, Trash2, Lock, PenLine, Pencil } from "lucide-react";
import { isVetoDiscarded, vetoDeadlineOf } from "../../utils/vetoDeadline";
// 과반 = 절반 «초과»(rules naStatusOk 와 같은 기준) — 투표 판정과 화면 안내가 같은 수를 쓴다.
const majorityOf = (totalStudents) => Math.floor(totalStudents / 2) + 1;

const NationalAssembly = () => {
  usePageCss(pageCss);
  // 제안자는 지금 별명으로(문서의 proposerName 은 낼 때 굳은 글자). 못 찾으면 «친구».
  const { userDoc: currentUser, loading: authLoading, isAdmin, allClassMembers } = useAuth();

  const { data: jobs } = usePolling(
    async () => {
      if (!currentUser?.classCode) return [];
      const jobsRef = collection(db, "jobs");
      const q = query(jobsRef, where("classCode", "==", currentUser.classCode));
      const snapshot = await getDocs(q);
      return snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
    },
    {
      // 🔥 [비용 최적화] 5분 → 30분 (직업 목록은 거의 안 바뀜)
      interval: 30 * 60 * 1000,
      enabled: !!currentUser?.classCode,
      deps: [currentUser?.classCode],
      // 🔥 [읽기 절감 1단계] 정부 계열 5개 페이지가 같은 jobs 쿼리 공유 → 세션 캐시
      cacheKey: currentUser?.classCode ? `jobs:${currentUser.classCode}` : null,
    }
  );

  const canProposeLaw = useCallback(() => {
    if (isAdmin()) return true;
    return hasJobTitle(currentUser, jobs, '국회의원');
  }, [isAdmin, currentUser, jobs]);

  const classCode = currentUser?.classCode;

  const [activeTab, setActiveTab] = useState("propose");
  const [showProposeLawModal, setShowProposeLawModal] = useState(false);
  const [showEditLawModal, setShowEditLawModal] = useState(false);
  const [newLaw, setNewLaw] = useState({
    title: "",
    purpose: "",
    description: "",
    fine: "",
  });
  const [editingLaw, setEditingLaw] = useState(null);

  // 뒤로가기 = 기본 탭(법안 제안)으로
  useBackClose(activeTab !== "propose", () => setActiveTab("propose"));
  // 뒤로가기 = 취소(오버레이 클릭)와 동일하게 모달 닫기
  useBackClose(showProposeLawModal, () => setShowProposeLawModal(false));
  useBackClose(showEditLawModal, () => {
    setShowEditLawModal(false);
    setEditingLaw(null);
  });
  const [localAdminSettings, setLocalAdminSettings] = useState(null);
  const [localGovSettings, setLocalGovSettings] = useState(null);

  // 낙관적 업데이트를 위한 로컬 상태
  const [optimisticVotes, setOptimisticVotes] = useState({});
  const [optimisticUserVotes, setOptimisticUserVotes] = useState({});
  const [optimisticDeletedLaws, setOptimisticDeletedLaws] = useState(new Set());
  const [optimisticEditedLaws, setOptimisticEditedLaws] = useState({});
  const [optimisticNewLaws, setOptimisticNewLaws] = useState([]);

  // 관리자 설정 로드 및 초기화
  const { data: adminSettings, loading: adminSettingsLoading } = usePolling(
    async () => {
      if (!classCode) return { totalStudents: 25 };

      const adminSettingsDocRefNode = doc(
        db,
        "classes",
        classCode,
        "nationalAssemblySettings",
        "admin"
      );

      const docSnap = await getDoc(adminSettingsDocRefNode);

      if (docSnap.exists()) {
        return docSnap.data();
      } else {
        const defaultAdminSettings = { totalStudents: 25 };
        // 설정 문서는 교사만 쓸 수 있다(rules) — 학생이 먼저 열면 만들지 않고 기본값으로 본다.
        if (isAdmin()) await setDoc(adminSettingsDocRefNode, defaultAdminSettings);
        return defaultAdminSettings;
      }
    },
    {
      interval: 60 * 60 * 1000, // 🔥 [비용 최적화] 5분 → 1시간 (설정은 거의 안 바뀜)
      enabled: !!classCode,
      deps: [classCode],
      // 🔥 [읽기 절감 1단계] 재방문 시 중복 읽기 차단
      cacheKey: classCode ? `naSettings:admin:${classCode}` : null,
      defaultValue: { totalStudents: 25 },
      onError: (error) => {
        logger.error("Error fetching admin settings:", error);
      }
    }
  );

  // 정부 설정 로드 및 초기화
  const { data: governmentSettings, loading: govSettingsLoading } = usePolling(
    async () => {
      if (!classCode || adminSettingsLoading) {
        return {
          vetoOverrideRequired: Math.ceil(
            ((adminSettings?.totalStudents) || 25) * (2 / 3)
          ),
        };
      }

      const govSettingsDocRefNode = doc(
        db,
        "classes",
        classCode,
        "nationalAssemblySettings",
        "government"
      );

      const docSnap = await getDoc(govSettingsDocRefNode);

      if (docSnap.exists()) {
        return docSnap.data();
      } else {
        const defaultGovSettings = {
          vetoOverrideRequired: Math.ceil(
            ((adminSettings?.totalStudents) || 25) * (2 / 3)
          ),
        };
        if (isAdmin()) await setDoc(govSettingsDocRefNode, defaultGovSettings);
        return defaultGovSettings;
      }
    },
    {
      interval: 60 * 60 * 1000, // 🔥 [비용 최적화] 5분 → 1시간 (설정은 거의 안 바뀜)
      enabled: !!classCode && !adminSettingsLoading,
      deps: [classCode, adminSettings?.totalStudents, adminSettingsLoading],
      // 🔥 [읽기 절감 1단계] 재방문 시 중복 읽기 차단
      cacheKey: classCode ? `naSettings:gov:${classCode}` : null,
      defaultValue: {
        vetoOverrideRequired: Math.ceil(
          ((adminSettings?.totalStudents) || 25) * (2 / 3)
        ),
      },
      onError: (error) => {
        logger.error("Error fetching government settings:", error);
      }
    }
  );

  // 법안 데이터 로드
  const { data: laws, loading: lawsLoading, refetch: refetchLawsRaw } = usePolling(
    async () => {
      if (!classCode) return [];

      const lawsCollectionRefNode = collection(
        db,
        "classes",
        classCode,
        "nationalAssemblyLaws"
      );
      const q = query(lawsCollectionRefNode, orderBy("timestamp", "desc"), limit(100));
      const querySnapshot = await getDocs(q);

      return querySnapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
        timestamp: doc.data().timestamp?.toDate
          ? doc.data().timestamp.toDate().toISOString()
          : new Date().toISOString(),
        vetoDate: doc.data().vetoDate?.toDate
          ? doc.data().vetoDate.toDate().toISOString()
          : null,
        finalApprovalDate: doc.data().finalApprovalDate?.toDate
          ? doc.data().finalApprovalDate.toDate().toISOString()
          : null,
      }));
    },
    {
      interval: 10 * 60 * 1000, // 🔥 [비용 최적화] 5분 → 10분 (법안은 투표 시 수동 갱신됨)
      enabled: !!classCode,
      deps: [classCode],
      // 🔥 [읽기 절감 1단계] 재방문 중복 읽기 차단. 투표 진행 중 득표 반영 지연을
      // 3분으로 제한(짧은 TTL) — 자기 투표는 refetchLaws(force)로 즉시 반영.
      cacheKey: classCode ? `naLaws:${classCode}` : null,
      cacheTTL: 3 * 60 * 1000,
      defaultValue: [],
      onError: (error) => {
        logger.error("Error fetching laws:", error);
      }
    }
  );

  // 🔥 [읽기 절감 1단계] 법안 쓰기 후 갱신 시 경찰서의 승인법안 캐시(naLawsApproved:)도
  // 함께 무효화 — 폐지/승인된 법이 벌금 산정에 stale하게 남지 않도록(교차검증 C2 반영)
  const refetchLaws = useCallback(() => {
    invalidateFetchCache("naLawsApproved");
    return refetchLawsRaw();
  }, [refetchLawsRaw]);

  // 사용자 투표 이력 로드
  const { data: userVotes, loading: userVotesLoading } = usePolling(
    async () => {
      if (!classCode || !currentUser?.id) return {};

      const userVotesDocRefNode = doc(
        db,
        "classes",
        classCode,
        "userVotes",
        currentUser.id
      );

      const docSnap = await getDoc(userVotesDocRefNode);

      if (docSnap.exists()) {
        return docSnap.data();
      } else {
        return {};
      }
    },
    {
      interval: 30 * 60 * 1000, // 🔥 [비용 최적화] 5분 → 30분 (투표 이력은 투표 시 업데이트됨)
      enabled: !!classCode && !!currentUser?.id,
      deps: [classCode, currentUser?.id],
      defaultValue: {},
      onError: (error) => {
        logger.error("Error fetching user votes:", error);
      }
    }
  );

  // --- 🔥 [수정] 새 법안 제안 함수 (낙관적 업데이트 적용) ---
  const handleProposeLaw = async () => {
    logger.log("[NationalAssembly] handleProposeLaw 시작");
    logger.log("[NationalAssembly] classCode:", classCode);
    logger.log("[NationalAssembly] currentUser:", currentUser);
    logger.log("[NationalAssembly] newLaw:", newLaw);

    if (!classCode || !currentUser) {
      logger.log("[NationalAssembly] 학급 정보 또는 유저 정보 없음");
      toast.error("학급 정보가 없거나 로그인되지 않았습니다.");
      return;
    }
    if (!newLaw.title || !newLaw.description || !newLaw.fine) {
      logger.log("[NationalAssembly] 필수 필드 누락");
      toast.error("모든 필드를 입력해주세요.");
      return;
    }

    // 임시 ID 생성 (낙관적 업데이트용)
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;

    // 낙관적 업데이트: 즉시 UI에 새 법안 추가
    const optimisticLaw = {
      id: tempId,
      ...newLaw,
      proposerId: currentUser.id,
      proposerName: currentUser.name || "익명",
      approvals: 0,
      disapprovals: 0,
      status: "pending",
      timestamp: new Date().toISOString(),
      classCode: classCode,
      voters: {},
      isOptimistic: true, // 낙관적 업데이트 플래그
    };

    setOptimisticNewLaws(prev => [optimisticLaw, ...prev]);
    setShowProposeLawModal(false);
    const savedNewLaw = { ...newLaw };
    setNewLaw({ title: "", purpose: "", description: "", fine: "" });

    // 🔥 collection 함수의 올바른 사용법: db 인스턴스와 전체 경로를 인자로 전달합니다.
    const lawsCollectionRef = collection(db, "classes", classCode, "nationalAssemblyLaws");

    const newLawData = {
      ...savedNewLaw,
      proposerId: currentUser.id,
      proposerName: currentUser.name || "익명",
      approvals: 0,
      disapprovals: 0,
      status: "pending",
      timestamp: serverTimestamp(),
      classCode: classCode,
      voters: {},
    };

    try {
      // 🔥 수정된 collection 참조를 사용하여 문서를 추가합니다.
      await addDoc(lawsCollectionRef, newLawData);
      logger.log("새 법안이 성공적으로 제안되었습니다:", newLawData.title);

      // 성공 시: 즉시 서버에서 최신 법안 목록을 가져옴
      await refetchLaws();

      // refetch 완료 후 임시 법안 제거
      setOptimisticNewLaws(prev => prev.filter(law => law.id !== tempId));
    } catch (error) {
      logger.error("Error proposing new law:", error);

      // 롤백: 낙관적으로 추가된 법안 제거
      setOptimisticNewLaws(prev => prev.filter(law => law.id !== tempId));

      toast.error("법안 제안 중 오류가 발생했습니다.");
    }
  };

  const handleOpenEditModal = (law) => {
    if (!isAdmin()) {
      toast.error("관리자만 법안을 수정할 수 있습니다.");
      return;
    }
    setEditingLaw({ ...law, _origStatus: law.status });
    setShowEditLawModal(true);
  };

  const handleSaveEditLaw = async () => {
    if (!classCode || !editingLaw || !editingLaw.id || !isAdmin()) {
      toast.error("수정 권한이 없거나 정보가 부족합니다.");
      return;
    }
    if (!editingLaw.title || !editingLaw.description || !editingLaw.fine) {
      toast.error("모든 필드를 입력해주세요.");
      return;
    }

    // 낙관적 업데이트: 즉시 UI에 반영
    setOptimisticEditedLaws(prev => ({
      ...prev,
      [editingLaw.id]: editingLaw
    }));
    setShowEditLawModal(false);
    const previousEditingLaw = editingLaw;
    setEditingLaw(null);

    const lawDocRef = doc(
      db,
      "classes",
      classCode,
      "nationalAssemblyLaws",
      previousEditingLaw.id
    );
    try {
      // 🔴 2026-10-14: 전엔 화면 사본(...law)을 통째로 썼다 — 목록에서 ISO 문자열로 바꾼 날짜
      //   (timestamp·vetoDeadline…)가 문자열로 저장되고, 모달을 연 뒤 들어온 표·상태(최대 3분 캐시)를
      //   옛 값으로 되돌렸다(가결된 법이 심의중으로). 모달이 고치는 칸만 쓰고, 상태는 바꿨을 때만.
      const { title, purpose, description, fine, status, _origStatus } = previousEditingLaw;
      const dataToUpdate = { title, purpose: purpose ?? "", description, fine, updatedAt: serverTimestamp() };
      if (status !== _origStatus) {
        dataToUpdate.status = status;
        // 경찰서 벌금 목록은 finalStatus 로 고른다 — 상태와 같이 맞춘다
        const passed = status === "approved" || status === "veto_overridden";
        dataToUpdate.finalStatus = passed ? "final_approved" : null;
        dataToUpdate.finalApprovalDate = passed ? serverTimestamp() : null;
      }
      await updateDoc(lawDocRef, dataToUpdate);

      // 성공 시: 즉시 서버에서 최신 법안 목록을 가져옴
      await refetchLaws();

      // refetch 완료 후 낙관적 수정 상태 제거
      setOptimisticEditedLaws(prev => {
        const newState = { ...prev };
        delete newState[previousEditingLaw.id];
        return newState;
      });
    } catch (error) {
      logger.error("Error saving edited law:", error);

      // 롤백: 수정 취소
      setOptimisticEditedLaws(prev => {
        const newState = { ...prev };
        delete newState[previousEditingLaw.id];
        return newState;
      });

      toast.error("법안 저장 중 오류가 발생했습니다.");
    }
  };

  const handleVote = async (lawId, voteType) => {
    if (!classCode || !currentUser?.id) {
      toast.error("투표를 처리할 수 없습니다. (정보 부족)");
      return;
    }

    const law = laws.find(l => l.id === lawId);
    if (!law) {
      toast.error("법안을 찾을 수 없습니다.");
      return;
    }
    // 재의결 기한(거부 + 7일)이 지난 법은 폐기 — 표를 받지 않는다(rules naVetoOpen 이 최종 판정)
    if (isVetoDiscarded(law)) {
      toast.error("재의결 기한이 지나 폐기된 법안입니다.");
      return;
    }

    // 중복 투표 체크 (낙관적 상태 또는 서버 상태)
    //   🔴 2026-10-14: 재의결(거부권 뒤)은 **새 회차**다. 전엔 1차 투표 기록(userVotes)으로 막아,
    //   1차에서 찬성한 학생은 재의결 찬성을 못 했다 — 25명 반에서 1차 가결(13명↑) 뒤 남은 12명으로는
    //   재의결 정족수(17명)를 영영 못 채웠다(운영 거부 9건 · 재의결 성공 0건). 재의결 회차의 중복은
    //   거부권 때 비워지는 법안의 voters 로 본다.
    const isOverrideRound = law.status === "vetoed";
    const hasVoted = isOverrideRound
      ? optimisticUserVotes[lawId] === "override" || !!law.voters?.[currentUser.id]
      : !!(optimisticUserVotes[lawId] || userVotes[lawId]);
    if (!isAdmin() && hasVoted) {
      toast.error("이미 이 법안에 투표하셨습니다.");
      return;
    }

    // 낙관적 업데이트: 즉시 UI 업데이트
    setOptimisticUserVotes(prev => ({ ...prev, [lawId]: isOverrideRound ? "override" : voteType }));
    setOptimisticVotes(prev => ({
      ...prev,
      [lawId]: {
        approvals: (prev[lawId]?.approvals || law.approvals || 0) + (voteType === "approvals" ? 1 : 0),
        disapprovals: (prev[lawId]?.disapprovals || law.disapprovals || 0) + (voteType === "disapprovals" ? 1 : 0),
      }
    }));

    const userVotesDocRefNode = doc(
      db,
      "classes",
      classCode,
      "userVotes",
      currentUser.id
    );
    const lawRef = doc(db, "classes", classCode, "nationalAssemblyLaws", lawId);

    try {
      await runTransaction(db, async (transaction) => {
        const lawDoc = await transaction.get(lawRef);
        const userVotesDoc = await transaction.get(userVotesDocRefNode);

        if (!lawDoc.exists()) {
          throw new Error("법안이 존재하지 않습니다.");
        }

        const lawData = lawDoc.data();
        const userVotesData = userVotesDoc.exists() ? userVotesDoc.data() : {};
        // 화면을 연 뒤 기한이 지났을 수 있다 — 문서 기준으로 다시 본다(rules naVetoOpen 이 최종 판정)
        if (isVetoDiscarded(lawData)) {
          throw new Error("재의결 기한이 지나 폐기된 법안입니다.");
        }
        // 재의결 정족수는 문서에서 직접 — 화면의 정부 설정은 다른 폴링 뒤에 늦게 온다(그 사이엔 기본값).
        const govSnap = lawData.status === "vetoed"
          ? await transaction.get(doc(db, "classes", classCode, "nationalAssemblySettings", "government"))
          : null;

        // 중복 투표 확인 — 재의결 회차는 법안의 voters(거부권 때 비워짐)로, 그 외엔 1차 기록으로
        if (!isAdmin()) {
          const votedThisRound = lawData.status === "vetoed"
            ? !!lawData.voters?.[currentUser.id]
            : !!(userVotesData[lawId] || lawData.voters?.[currentUser.id]);
          if (votedThisRound) throw new Error("이미 이 법안에 투표하셨습니다.");
        }

        const totalStudents = adminSettings.totalStudents;
        // 과반 = 절반 «초과»(rules naStatusOk 와 같은 기준). 전엔 ceil(n/2) 라 짝수 반에선 동수(12:12)로
        //   가결·부결이 둘 다 열렸고, 부결된 법이 다음 찬성 한 표에 가결로 뒤집혔다.
        const halfStudents = majorityOf(totalStudents);
        const vetoOverrideRequiredCount = Number.isInteger(govSnap?.data()?.vetoOverrideRequired)
          ? govSnap.data().vetoOverrideRequired
          : Math.ceil(totalStudents * (2 / 3)); // rules naOverrideOk 기본값과 같다

        const newApprovals = (lawData.approvals || 0) + (voteType === "approvals" ? 1 : 0);
        const newDisapprovals = (lawData.disapprovals || 0) + (voteType === "disapprovals" ? 1 : 0);

        const updates = { updatedAt: serverTimestamp() };

        if (voteType === "approvals") {
          updates.approvals = increment(1);
        } else {
          updates.disapprovals = increment(1);
        }

        if (!isAdmin()) {
          updates[`voters.${currentUser.id}`] = voteType;
        }

        // 법안 상태에 따라 로직 적용
        if (lawData.status === "vetoed") {
          if (voteType === "approvals" && newApprovals >= vetoOverrideRequiredCount) {
            updates.status = "veto_overridden";
            updates.finalStatus = "final_approved";
            updates.finalApprovalDate = serverTimestamp();
          }
        } else if (["pending", "rejected", "auto_rejected"].includes(lawData.status)) {
          if (voteType === "approvals" && newApprovals >= halfStudents) {
            updates.status = "pending_government_approval";
            updates.approvalDate = serverTimestamp();
          } else if (voteType === "disapprovals" && newDisapprovals >= halfStudents) {
            updates.status = "rejected";
          }
        } else {
          throw new Error("이미 처리되었거나 투표가 불가능한 법안입니다.");
        }

        transaction.update(lawRef, updates);

        if (!isAdmin()) {
          transaction.set(userVotesDocRefNode, { [lawId]: voteType }, { merge: true });
        }
      });

      // 트랜잭션 성공 시 낙관적 업데이트 상태 정리 (서버 데이터로 대체됨)
      // 🔥 [읽기 절감 1단계] 투표로 법안 상태가 바뀔 수 있으므로(가결·재의결 등)
      // 세션 캐시를 무효화 — 다음 마운트/tick이 서버에서 재조회(추가 읽기 0)
      invalidateFetchCache("naLaws");
    } catch (error) {
      logger.error("Error voting on law:", error);

      // 롤백: 낙관적 업데이트 취소
      setOptimisticUserVotes(prev => {
        const newState = { ...prev };
        delete newState[lawId];
        return newState;
      });
      setOptimisticVotes(prev => {
        const newState = { ...prev };
        delete newState[lawId];
        return newState;
      });

      toast.error(`투표 중 오류 발생: ${error.message || error}`);
    }
  };


  const handleResetVotes = async (lawId) => {
    if (!isAdmin() || !classCode) {
      toast.error("관리자만 이 작업을 수행할 수 있습니다.");
      return;
    }
    if (await confirmDialog("이 법안의 모든 투표를 초기화하시겠습니까?", { danger: true, confirmText: "초기화하기" })) {
      const lawDocRef = doc(
        db,
        "classes",
        classCode,
        "nationalAssemblyLaws",
        lawId
      );
      try {
        // 낙관적 업데이트 상태 초기화
        setOptimisticVotes(prev => {
          const newState = { ...prev };
          delete newState[lawId];
          return newState;
        });
        setOptimisticUserVotes(prev => {
          const newState = { ...prev };
          delete newState[lawId];
          return newState;
        });

        await updateDoc(lawDocRef, {
          approvals: 0,
          disapprovals: 0,
          status: "pending",
          voters: {},
          updatedAt: serverTimestamp(),
          finalStatus: null,
          finalApprovalDate: null,
        });
        // 🔥 [읽기 절감 1단계] finalStatus 변경 → 관련 세션 캐시 무효화
        invalidateFetchCache("naLaws");
        toast.success("법안 투표가 초기화되었습니다.");
      } catch (error) {
        logger.error("Error resetting votes:", error);
        toast.error("투표 초기화 중 오류가 발생했습니다.");
      }
    }
  };

  const handleDeleteLaw = async (id) => {
    if (!classCode) return;
    const lawToDelete = laws.find((law) => law.id === id);
    if (!lawToDelete) return;

    if (
      !isAdmin() &&
      !(
        (lawToDelete.status === "rejected" ||
          lawToDelete.status === "auto_rejected") &&
        lawToDelete.proposerId === currentUser?.id
      )
    ) {
      toast.error("관리자 또는 부결된 법안의 제안자만 삭제할 수 있습니다.");
      return;
    }
    if (await confirmDialog("정말로 이 법안을 삭제하시겠습니까?", { danger: true })) {
      // 낙관적 업데이트: 즉시 UI에서 제거
      setOptimisticDeletedLaws(prev => new Set([...prev, id]));

      const lawDocRef = doc(
        db,
        "classes",
        classCode,
        "nationalAssemblyLaws",
        id
      );
      try {
        await deleteDoc(lawDocRef);

        // 성공 시: 즉시 서버에서 최신 법안 목록을 가져옴
        await refetchLaws();

        // refetch 완료 후 낙관적 삭제 상태 제거
        setOptimisticDeletedLaws(prev => {
          const newSet = new Set(prev);
          newSet.delete(id);
          return newSet;
        });
      } catch (error) {
        logger.error("Error deleting law:", error);

        // 롤백: 삭제 취소
        setOptimisticDeletedLaws(prev => {
          const newSet = new Set(prev);
          newSet.delete(id);
          return newSet;
        });

        toast.error("법안 삭제 중 오류가 발생했습니다.");
      }
    }
  };

  const handleSaveAdminSettings = async () => {
    if (!classCode || !isAdmin()) {
      toast.error("관리자 권한이 없거나 학급 정보가 없습니다.");
      return;
    }
    const adminSettingsDocRefNode = doc(
      db,
      "classes",
      classCode,
      "nationalAssemblySettings",
      "admin"
    );
    try {
      const settingsToSave = localAdminSettings || adminSettings;
      await setDoc(
        adminSettingsDocRefNode,
        {
          totalStudents: parseInt(settingsToSave.totalStudents, 10) || 25,
        },
        { merge: true }
      );
      setLocalAdminSettings(null);
      // 🔥 [읽기 절감 1단계] 설정 쓰기 → 세션 캐시 무효화(재방문 시 구설정 재서빙 방지)
      invalidateFetchCache(`naSettings:admin:${classCode}`);
      toast.success("관리자 설정이 저장되었습니다.");
    } catch (error) {
      logger.error("Error saving admin settings:", error);
      toast.error("관리자 설정 저장 중 오류가 발생했습니다.");
    }
  };

  const handleSaveGovernmentSettings = async () => {
    if (!classCode || !isAdmin()) {
      toast.error("설정 저장 권한이 없거나 학급 정보가 없습니다.");
      return;
    }
    const govSettingsDocRefNode = doc(
      db,
      "classes",
      classCode,
      "nationalAssemblySettings",
      "government"
    );
    try {
      const settingsToSave = localGovSettings || governmentSettings;
      await setDoc(
        govSettingsDocRefNode,
        {
          vetoOverrideRequired:
            parseInt(settingsToSave.vetoOverrideRequired, 10) ||
            Math.ceil(adminSettings.totalStudents * (2 / 3)),
        },
        { merge: true }
      );
      setLocalGovSettings(null);
      // 🔥 [읽기 절감 1단계] 설정 쓰기 → 세션 캐시 무효화
      invalidateFetchCache(`naSettings:gov:${classCode}`);
      toast.success("재의결 설정이 저장되었습니다.");
    } catch (error) {
      logger.error("Error saving government settings:", error);
      toast.error("재의결 설정 저장 중 오류가 발생했습니다.");
    }
  };

  // 낙관적 업데이트를 laws 배열에 반영
  const displayLaws = useMemo(() => {
    let result = (laws || [])
      // 낙관적으로 삭제된 법안 제외
      .filter(law => !optimisticDeletedLaws.has(law.id))
      // 낙관적으로 수정된 법안 반영
      .map(law => {
        if (optimisticEditedLaws[law.id]) {
          return { ...law, ...optimisticEditedLaws[law.id] };
        }
        return law;
      });

    // 낙관적으로 추가된 새 법안을 맨 앞에 추가
    if (optimisticNewLaws.length > 0) {
      result = [...optimisticNewLaws, ...result];
    }

    return result;
  }, [laws, optimisticDeletedLaws, optimisticEditedLaws, optimisticNewLaws]);

  // 투표 미참여 법안 알림 시스템
  const unvotedPendingLaws = useMemo(() => {
    if (!currentUser?.id || isAdmin()) return [];
    return (displayLaws || []).filter(law => {
      if (law.status !== "pending") return false;
      // 이미 투표했는지 확인 (낙관적 + 서버 + voters 필드)
      if (optimisticUserVotes[law.id]) return false;
      if (userVotes && userVotes[law.id]) return false;
      if (law.voters && law.voters[currentUser.id]) return false;
      return true;
    });
  }, [displayLaws, currentUser?.id, isAdmin, optimisticUserVotes, userVotes]);

  const approvedLaws = displayLaws.filter(
    (law) =>
      law.status === "veto_overridden" ||
      law.finalStatus === "final_approved"
  );
  // ✨ 수정된 부분: pendingLaws 필터에 'pending_government_approval' 추가
  const pendingLaws = displayLaws.filter(
    (law) =>
      law.status === "pending" ||
      law.status === "rejected" ||
      law.status === "auto_rejected" ||
      law.status === "pending_government_approval"
  );
  // 재의결 기한(거부 + 7일)이 지난 법은 폐기 — 서버가 상태를 확정하기 전에도 화면은 바로 폐기로 본다
  const vetoedLaws = displayLaws.filter((law) => law.status === "vetoed" && !isVetoDiscarded(law));
  const discardedLaws = displayLaws.filter((law) => isVetoDiscarded(law));

  let displayedLaws;
  if (activeTab === "approved") {
    displayedLaws = approvedLaws;
  } else if (activeTab === "vetoed") {
    displayedLaws = vetoedLaws;
  } else {
    displayedLaws = pendingLaws;
  }

  const sortedLaws = [...displayedLaws];

  const getLawStatusDisplay = (law) => {
    if (law.finalStatus === "final_approved") {
      return <span className="law-status final-approved">최종 가결</span>;
    }
    if (isVetoDiscarded(law)) {
      return <span className="law-status discarded">폐기 (재의결 기한 만료)</span>;
    }
    switch (law.status) {
      // ✨ 추가된 부분: '정부 이송' 상태 표시
      case "pending_government_approval":
        return <span className="law-status pending-gov">정부 이송</span>;
      case "approved":
        return <span className="law-status approved">가결됨</span>;
      case "veto_overridden":
        return <span className="law-status override">재의결 가결</span>;
      case "vetoed":
        return <span className="law-status vetoed">거부권 행사됨</span>;
      case "rejected":
        return <span className="law-status rejected">부결됨</span>;
      case "auto_rejected":
        return <span className="law-status auto-rejected">자동 부결됨</span>;
      default:
        return <span className="law-status pending">심의중</span>;
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return "정보 없음";
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return "유효하지 않은 날짜";
      return `${date.getFullYear()}년 ${
        date.getMonth() + 1
      }월 ${date.getDate()}일 ${date.getHours()}시 ${date.getMinutes()}분`;
    } catch {
      return "날짜 변환 오류";
    }
  };

  const getRemainingTime = (deadlineString) => {
    if (!deadlineString) return "기한 없음";
    const now = new Date();
    const deadlineDate = new Date(deadlineString);
    if (isNaN(deadlineDate.getTime())) return "유효하지 않은 기한";
    const diff = deadlineDate - now;

    if (diff <= 0) return "시간 만료";

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    let remaining = "";
    if (days > 0) remaining += `${days}일 `;
    if (hours > 0 || days > 0) remaining += `${hours}시간 `;
    if (minutes > 0 || (days === 0 && hours === 0)) remaining += `${minutes}분`;

    return remaining.trim() + " 남음" || "곧 만료";
  };

  const renderAdminActions = (law) => {
    if (!isAdmin()) return null;
    return (
      <div className="admin-actions">
        <button
          onClick={() => handleOpenEditModal(law)}
          className="admin-button edit-button"
        >
          수정
        </button>
        <button
          onClick={() => handleDeleteLaw(law.id)}
          className="admin-button delete-button"
        >
          삭제
        </button>
        {(law.status === "pending" ||
          law.status === "rejected" ||
          law.status === "vetoed" ||
          law.status === "veto_expired" ||
          law.status === "auto_rejected") && (
          <button
            onClick={() => handleResetVotes(law.id)}
            className="admin-button reset-button"
          >
            투표 초기화
          </button>
        )}
      </div>
    );
  };

  if (authLoading) {
    return <AlchanLoading />;
  }
  if (!currentUser) {
    return (
      <div className="loading-container">
        로그인이 필요합니다. 국회 기능을 사용하려면 다시 로그인해주세요.
      </div>
    );
  }
  if (!classCode) {
    return (
      <div className="loading-container">
        국회 기능을 사용하려면 학급 코드가 사용자 정보에 설정되어 있어야 합니다.
        프로필에서 학급 코드를 설정해주세요.
      </div>
    );
  }
  if (
    lawsLoading ||
    adminSettingsLoading ||
    govSettingsLoading ||
    userVotesLoading
  ) {
    return <AlchanLoading />;
  }

  if (!adminSettings) {
    return <AlchanLoading />;
  }

  return (
    <div className="national-assembly-container">
      {/* 제목 줄 한 벌(2-2) — 이름·아이콘·색은 옆 메뉴(nationalAssembly). 탭은 그 아래 그대로 */}
      <PageHeader menuId="nationalAssembly" />
      <div className="assembly-header">
        <div className="assembly-tabs">
          <button
            className={`assembly-tab ${
              activeTab === "propose" ? "active" : ""
            }`}
            onClick={() => setActiveTab("propose")}
          >
            법안 올리기/심의
          </button>
          <button
            className={`assembly-tab ${
              activeTab === "approved" ? "active" : ""
            }`}
            onClick={() => setActiveTab("approved")}
          >
            우리반 법
          </button>
          <button
            className={`assembly-tab ${activeTab === "vetoed" ? "active" : ""}`}
            onClick={() => setActiveTab("vetoed")}
          >
            재의결 법안
          </button>
          {isAdmin() && (
            <button
              className={`assembly-tab ${
                activeTab === "admin" ? "active" : ""
              }`}
              onClick={() => setActiveTab("admin")}
            >
              관리자 설정
            </button>
          )}
        </div>
      </div>

      {/* 투표 미참여 법안 알림 배너 */}
      {unvotedPendingLaws.length > 0 && !isAdmin() && (
        <div className="vote-reminder-banner">
          <span className="vote-reminder-icon"><Megaphone size={24} aria-hidden="true" /></span>
          <div className="vote-reminder-content">
            <strong>투표 참여 안내</strong>
            <span>아직 투표하지 않은 심의중 법안이 <strong>{unvotedPendingLaws.length}건</strong> 있습니다. 찬반 투표에 참여해주세요!</span>
          </div>
          <button
            className="vote-reminder-btn"
            onClick={() => setActiveTab("propose")}
          >
            투표하러 가기
          </button>
        </div>
      )}

      <div className="assembly-content">
        {activeTab === "propose" && (
          <>
            {canProposeLaw() && (
              <div className="content-actions">
                <button
                  onClick={() => setShowProposeLawModal(true)}
                  className="action-button propose-button"
                >
                  새 법안 제안하기
                </button>
              </div>
            )}
            {sortedLaws.length === 0 ? (
              <div className="empty-state">
                아직 등록되거나 심의중인 법안이 없습니다. 새 법안을
                제안해보세요!
              </div>
            ) : (
              <div className="law-list">
                {sortedLaws.map((law) => (
                  <div key={law.id} className={`law-card ${law.status}`}>
                    <div className="law-content-wrapper">
                      <div className="law-header">
                        <h2 className="law-title">{law.title}</h2>
                        <div className="law-status-container">
                          {getLawStatusDisplay(law)}
                        </div>
                      </div>
                      <div className="law-content">
                        <p>
                          <strong>제안자:</strong>{" "}
                          {currentNickname(law.proposerId, allClassMembers)}
                        </p>
                        <p>
                          <strong>취지:</strong> {law.purpose}
                        </p>
                        <p>
                          <strong>설명:</strong> {law.description}
                        </p>
                        <p>
                          <strong>벌금:</strong> {formatLawFine(law.fine, "")}
                        </p>
                        <p className="law-timestamp">
                          제안일: {formatDate(law.timestamp)}
                        </p>
                      </div>
                      <div className="law-footer">
                        <div className="vote-stats">
                          <div className="vote-count">
                            <div className="vote-type approval">
                              찬성:{" "}
                              <span className="vote-number">
                                {optimisticVotes[law.id]?.approvals ?? law.approvals ?? 0}
                              </span>
                              {/* ✨ 수정된 부분: 필요 투표 수 안내 문구 변경 */}
                              <span className="vote-required">
                                /{majorityOf(adminSettings.totalStudents)}표 필요 (정부 이송)
                              </span>
                            </div>
                            <div className="vote-type disapproval">
                              반대:{" "}
                              <span className="vote-number">
                                {optimisticVotes[law.id]?.disapprovals ?? law.disapprovals ?? 0}
                              </span>
                              <span className="vote-required">
                                /{majorityOf(adminSettings.totalStudents)}{" "}
                                필요 (부결)
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="action-buttons">
                          {(law.status === "pending" ||
                            ((law.status === "rejected" ||
                              law.status === "auto_rejected") &&
                              law.proposerId === currentUser?.id)) && (
                            <div className="vote-actions">
                              <button
                                onClick={() => handleVote(law.id, "approvals")}
                                className={`vote-button approve ${
                                  !isAdmin() && (optimisticUserVotes[law.id] || userVotes[law.id] ||
                                  (law.voters && law.voters[currentUser?.id]))
                                    ? "voted"
                                    : ""
                                }`}
                                disabled={
                                  !isAdmin() && (optimisticUserVotes[law.id] || userVotes[law.id] ||
                                  (law.voters && law.voters[currentUser?.id]))
                                }
                              >
                                찬성
                              </button>
                              <button
                                onClick={() =>
                                  handleVote(law.id, "disapprovals")
                                }
                                className={`vote-button disapprove ${
                                  !isAdmin() && (optimisticUserVotes[law.id] || userVotes[law.id] ||
                                  (law.voters && law.voters[currentUser?.id]))
                                    ? "voted"
                                    : ""
                                }`}
                                disabled={
                                  !isAdmin() && (optimisticUserVotes[law.id] || userVotes[law.id] ||
                                  (law.voters && law.voters[currentUser?.id]))
                                }
                              >
                                반대
                              </button>
                            </div>
                          )}
                          {(law.status === "rejected" ||
                            law.status === "auto_rejected") &&
                            law.proposerId === currentUser?.id &&
                            !isAdmin() && (
                              <button
                                onClick={() => handleDeleteLaw(law.id)}
                                className="reject-delete-button"
                              >
                                부결 법안 삭제
                              </button>
                            )}
                          {renderAdminActions(law)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === "approved" && (
          <div className="approved-laws-container">
            <h2 className="section-title"><ScrollText size={20} aria-hidden="true" /> 우리반 법안 목록</h2>
            {approvedLaws.length === 0 ? (
              <div className="empty-state">아직 가결된 법안이 없습니다.</div>
            ) : (
              <div className="law-list">
                {approvedLaws.map((law) => (
                  <div
                    key={law.id}
                    className={`law-card ${law.finalStatus || law.status}`}
                  >
                    <div className="law-content-wrapper">
                      <div className="law-header">
                        <h2 className="law-title">{law.title}</h2>
                        {getLawStatusDisplay(law)}
                      </div>
                      <div className="law-content">
                        <p>
                          <strong>제안자:</strong>{" "}
                          {currentNickname(law.proposerId, allClassMembers)}
                        </p>
                        <p>
                          <strong>취지:</strong> {law.purpose}
                        </p>
                        <p>
                          <strong>설명:</strong> {law.description}
                        </p>
                        <p>
                          <strong>벌금:</strong> {formatLawFine(law.fine, "")}
                        </p>
                        <p className="law-timestamp">
                          {law.finalStatus === "final_approved" &&
                          law.finalApprovalDate
                            ? "최종 승인일: "
                            : "가결일: "}
                          {formatDate(law.finalApprovalDate || law.timestamp)}
                        </p>
                      </div>
                      <div className="law-footer">
                        <div className="vote-stats">
                          <div className="vote-count">
                            <div className="vote-type approval">
                              찬성:{" "}
                              <span className="vote-number">
                                {law.approvals || 0}
                              </span>
                            </div>
                            <div className="vote-type disapproval">
                              반대:{" "}
                              <span className="vote-number">
                                {law.disapprovals || 0}
                              </span>
                            </div>
                          </div>
                        </div>
                        {renderAdminActions(law)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "vetoed" && (
          <div className="vetoed-laws-container">
            <h2 className="section-title"><Landmark size={20} aria-hidden="true" /> 재의결 진행 중인 법안</h2>
            {vetoedLaws.length === 0 ? (
              <div className="empty-state">재의결 중인 법안이 없습니다.</div>
            ) : (
              <div className="law-list">
                {vetoedLaws.map((law) => (
                  <div key={law.id} className="law-card vetoed">
                    <div className="law-content-wrapper">
                      <div className="law-header">
                        <h2 className="law-title">{law.title}</h2>
                        {getLawStatusDisplay(law)}
                      </div>
                      <div className="law-content">
                        <p>
                          <strong>제안자:</strong>{" "}
                          {currentNickname(law.proposerId, allClassMembers)}
                        </p>
                        <p>
                          <strong>취지:</strong> {law.purpose}
                        </p>
                        <p>
                          <strong>설명:</strong> {law.description}
                        </p>
                        <p>
                          <strong>벌금:</strong> {formatLawFine(law.fine, "")}
                        </p>
                        <p>
                          <strong>거부 사유:</strong>{" "}
                          {law.vetoReason || "사유 없음"}
                        </p>
                        <p>
                          <strong>거부 일시:</strong> {formatDate(law.vetoDate)}
                        </p>
                        <p>
                          <strong>재의결 기한:</strong>{" "}
                          {getRemainingTime(vetoDeadlineOf(law))}
                        </p>
                      </div>
                      <div className="law-footer">
                        <div className="vote-stats">
                          <div className="vote-count">
                            <div className="vote-type approval">
                              찬성:{" "}
                              <span className="vote-number">
                                {optimisticVotes[law.id]?.approvals ?? law.approvals ?? 0}
                              </span>
                              <span className="vote-required">
                                /{governmentSettings.vetoOverrideRequired} 필요
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="action-buttons">
                          <div className="vote-actions">
                            <button
                              onClick={() => handleVote(law.id, "approvals")}
                              className={`vote-button approve ${
                                !isAdmin() && (optimisticUserVotes[law.id] === "override" ||
                                  !!law.voters?.[currentUser?.id])
                                  ? "voted"
                                  : ""
                              }`}
                              disabled={
                                !isAdmin() && (optimisticUserVotes[law.id] === "override" ||
                                  !!law.voters?.[currentUser?.id])
                              }
                            >
                              재의결 찬성
                            </button>
                          </div>
                          {renderAdminActions(law)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {discardedLaws.length > 0 && (
              <>
                <h2 className="section-title"><Trash2 size={20} aria-hidden="true" /> 폐기된 법안 (재의결 기한 만료)</h2>
                <div className="law-list discarded-laws">
                  {discardedLaws.map((law) => (
                    <div key={law.id} className="law-card discarded">
                      <div className="law-content-wrapper">
                        <div className="law-header">
                          <h2 className="law-title">{law.title}</h2>
                          {getLawStatusDisplay(law)}
                        </div>
                        <div className="law-content">
                          <p>
                            <strong>거부 사유:</strong> {law.vetoReason || "사유 없음"}
                          </p>
                          <p>
                            <strong>거부 일시:</strong> {formatDate(law.vetoDate)}
                          </p>
                          <p>
                            <strong>재의결 마감:</strong> {formatDate(vetoDeadlineOf(law))} — 재의결 정족수를
                            채우지 못해 폐기되었습니다.
                          </p>
                        </div>
                        <div className="law-footer">
                          <div className="action-buttons">{renderAdminActions(law)}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "admin" && isAdmin() && (
          <div className="admin-container">
            <h2 className="section-title"><Lock size={20} aria-hidden="true" /> 관리자 설정</h2>
            <div className="admin-content">
              <div className="admin-setting-card">
                <div className="setting-header">
                  <h3>총 학생 수 설정</h3>
                </div>
                <div className="setting-content">
                  <div className="form-group">
                    <div className="student-count-control">
                      <button
                        className="count-button decrease"
                        onClick={() =>
                          setLocalAdminSettings((prev) => ({
                            ...(prev || adminSettings),
                            totalStudents: Math.max(
                              1,
                              ((prev || adminSettings).totalStudents || 25) - 1
                            ),
                          }))
                        }
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="1"
                        className="setting-input student-count"
                        value={(localAdminSettings || adminSettings).totalStudents || 25}
                        onChange={(e) =>
                          setLocalAdminSettings((prev) => ({
                            ...(prev || adminSettings),
                            totalStudents: Math.max(
                              1,
                              parseInt(e.target.value) || 1
                            ),
                          }))
                        }
                      />
                      <button
                        className="count-button increase"
                        onClick={() =>
                          setLocalAdminSettings((prev) => ({
                            ...(prev || adminSettings),
                            totalStudents: ((prev || adminSettings).totalStudents || 25) + 1,
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div className="setting-info">
                    <p>
                      가결/부결 필요 투표 수:{" "}
                      <strong>
                        {majorityOf((localAdminSettings || adminSettings).totalStudents || 25)}
                      </strong>
                      명
                    </p>
                  </div>
                  <button
                    onClick={handleSaveAdminSettings}
                    className="admin-button save-settings-button"
                  >
                    학생 수 저장
                  </button>
                </div>
              </div>

              <div className="admin-setting-card">
                <div className="setting-header">
                  <h3>재의결 설정</h3>
                </div>
                <div className="setting-content">
                  <div className="form-group">
                    <label className="form-label">
                      재의결 필요 찬성수 (현재:{" "}
                      {(localGovSettings || governmentSettings).vetoOverrideRequired ||
                        Math.ceil(
                          (adminSettings.totalStudents || 25) * (2 / 3)
                        )}
                      )
                    </label>
                    <div className="student-count-control">
                      <button
                        className="count-button decrease"
                        onClick={() =>
                          setLocalGovSettings((prev) => ({
                            ...(prev || governmentSettings),
                            vetoOverrideRequired: Math.max(
                              1,
                              ((prev || governmentSettings).vetoOverrideRequired || 1) - 1
                            ),
                          }))
                        }
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="1"
                        max={adminSettings.totalStudents || 25}
                        className="setting-input student-count"
                        value={(localGovSettings || governmentSettings).vetoOverrideRequired || ""}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          const maxVal = adminSettings.totalStudents || 25;
                          setLocalGovSettings((prev) => ({
                            ...(prev || governmentSettings),
                            vetoOverrideRequired: Math.max(
                              1,
                              Math.min(val || 1, maxVal)
                            ),
                          }));
                        }}
                      />
                      <button
                        className="count-button increase"
                        onClick={() =>
                          setLocalGovSettings((prev) => ({
                            ...(prev || governmentSettings),
                            vetoOverrideRequired: Math.min(
                              adminSettings.totalStudents || 25,
                              ((prev || governmentSettings).vetoOverrideRequired || 0) + 1
                            ),
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div className="setting-info">
                    <p className="setting-description">
                      거부권 행사 후 법안이 최종 가결되기 위해 필요한 찬성표
                      수입니다.
                    </p>
                  </div>
                  <button
                    onClick={handleSaveGovernmentSettings}
                    className="admin-button save-settings-button"
                  >
                    재의결 설정 저장
                  </button>
                </div>
              </div>

              <div className="admin-setting-card">
                <div className="setting-header">
                  <h3>법안 관리</h3>
                </div>
                <div className="setting-content">
                  <p>
                    법안 개수: <strong>{laws?.length || 0}</strong>개
                  </p>
                  <p>
                    가결된 법안: <strong>{approvedLaws.length}</strong>개
                  </p>
                  <p>
                    심의/부결 법안: <strong>{pendingLaws.length}</strong>개
                  </p>
                  <p>
                    재의결 중인 법안: <strong>{vetoedLaws.length}</strong>개
                  </p>
                  <button
                    className="admin-button danger"
                    onClick={async () => {
                      if (
                        await confirmDialog(
                          "모든 법안을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.",
                          { danger: true, confirmText: "전부 삭제하기" },
                        )
                      ) {
                        const batch = writeBatch(db);
                        laws.forEach((law) => {
                          const lawDocRef = doc(
                            db,
                            "classes",
                            classCode,
                            "nationalAssemblyLaws",
                            law.id
                          );
                          batch.delete(lawDocRef);
                        });
                        // 사용자 투표 이력 문서들도 삭제 (선택적, 주의 필요)
                        // 예를 들어 모든 userVotes 문서를 가져와서 삭제하는 로직 추가 가능
                        batch
                          .commit()
                          .then(() => {
                            toast.success("모든 법안이 삭제되었습니다.");
                          })
                          .catch((err) => {
                            logger.error("Error deleting all laws:", err);
                            toast.error("모든 법안 삭제 중 오류가 발생했습니다.");
                          });
                      }
                    }}
                  >
                    모든 법안 삭제
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {activeTab === "admin" && !isAdmin() && (
          <div className="empty-state">
            관리자만 접근할 수 있는 페이지입니다.
          </div>
        )}
      </div>

      {showProposeLawModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            logger.log("[NationalAssembly] 모달 오버레이 클릭됨 (닫기)");
            setShowProposeLawModal(false);
          }}
        >
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title"><PenLine size={20} aria-hidden="true" /> 새 법안 제안</h2>
            </div>
            <div className="modal-content">
              <div className="form-group">
                <label className="form-label">법안 제목</label>
                <input
                  type="text"
                  className="form-input"
                  value={newLaw.title}
                  onChange={(e) =>
                    setNewLaw({ ...newLaw, title: e.target.value })
                  }
                  placeholder="법안의 제목을 입력하세요"
                />
              </div>
              <div className="form-group">
                <label className="form-label">법안 취지</label>
                <input
                  type="text"
                  className="form-input"
                  value={newLaw.purpose}
                  onChange={(e) =>
                    setNewLaw({ ...newLaw, purpose: e.target.value })
                  }
                  placeholder="법안의 취지를 간략히 설명하세요"
                />
              </div>
              <div className="form-group">
                <label className="form-label">법안 설명</label>
                <textarea
                  className="form-textarea"
                  rows="3"
                  value={newLaw.description}
                  onChange={(e) =>
                    setNewLaw({ ...newLaw, description: e.target.value })
                  }
                  placeholder="법안에 대한 자세한 설명을 작성하세요"
                ></textarea>
              </div>
              <div className="form-group">
                <label className="form-label">벌금</label>
                <input
                  type="text"
                  className="form-input"
                  value={newLaw.fine}
                  onChange={(e) =>
                    setNewLaw({ ...newLaw, fine: e.target.value })
                  }
                  placeholder={`위반 시 벌금 (예: 5,000${getCurrencyUnit()})`}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                onClick={() => {
                  logger.log("[NationalAssembly] 취소 버튼 클릭됨");
                  setShowProposeLawModal(false);
                }}
                className="modal-button cancel"
              >
                취소
              </button>
              <button
                onClick={() => {
                  logger.log("[NationalAssembly] 제안하기 버튼 클릭됨");
                  logger.log("[NationalAssembly] 버튼 disabled 상태:", !newLaw.title || !newLaw.description || !newLaw.fine);
                  handleProposeLaw();
                }}
                className="modal-button submit"
                disabled={!newLaw.title || !newLaw.description || !newLaw.fine}
              >
                제안하기
              </button>
            </div>
          </div>
        </div>
      )}

      {showEditLawModal && editingLaw && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowEditLawModal(false);
            setEditingLaw(null);
          }}
        >
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title"><Pencil size={20} aria-hidden="true" /> 법안 수정</h2>
            </div>
            <div className="modal-content">
              <div className="form-group">
                <label className="form-label">법안 제목</label>
                <input
                  type="text"
                  className="form-input"
                  value={editingLaw.title}
                  onChange={(e) =>
                    setEditingLaw({ ...editingLaw, title: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label">법안 취지</label>
                <input
                  type="text"
                  className="form-input"
                  value={editingLaw.purpose}
                  onChange={(e) =>
                    setEditingLaw({ ...editingLaw, purpose: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label">법안 설명</label>
                <textarea
                  className="form-textarea"
                  rows="3"
                  value={editingLaw.description}
                  onChange={(e) =>
                    setEditingLaw({
                      ...editingLaw,
                      description: e.target.value,
                    })
                  }
                ></textarea>
              </div>
              <div className="form-group">
                <label className="form-label">벌금</label>
                <input
                  type="text"
                  className="form-input"
                  value={editingLaw.fine}
                  onChange={(e) =>
                    setEditingLaw({ ...editingLaw, fine: e.target.value })
                  }
                />
              </div>
              {isAdmin() && (
                <div className="form-group">
                  <label className="form-label">상태</label>
                  <select
                    className="form-input"
                    value={editingLaw.status}
                    onChange={(e) =>
                      setEditingLaw({ ...editingLaw, status: e.target.value })
                    }
                  >
                    <option value="pending">심의중</option>
                    <option value="pending_government_approval">정부 이송</option>
                    <option value="approved">가결됨</option>
                    <option value="rejected">부결됨</option>
                    <option value="vetoed">거부권 행사됨</option>
                    <option value="veto_overridden">재의결 가결됨</option>
                    <option value="veto_expired">폐기 (재의결 기한 만료)</option>
                  </select>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                onClick={() => {
                  setShowEditLawModal(false);
                  setEditingLaw(null);
                }}
                className="modal-button cancel"
              >
                취소
              </button>
              <button
                onClick={handleSaveEditLaw}
                className="modal-button submit"
                disabled={
                  !editingLaw.title ||
                  !editingLaw.description ||
                  !editingLaw.fine
                }
              >
                저장하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default NationalAssembly;