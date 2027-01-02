// ↩️ 할일 승인 되돌리기 — 승인 화면과 선생님 첫 화면이 함께 쓴다. 진짜 판정(선생님만·10분·잔액)은 서버 undoTaskApproval.
import { useCallback, useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { addUndoGroup, loadUndoGroups, pruneUndoGroups, removeUndoItem, saveUndoGroups, toUndoItem, undoConfirmMessage } from "../utils/approvalUndo";
import { normalizeCurrencyText } from "../utils/numberFormatter";
import { confirmDialog } from "../utils/confirmDialog";
import { logger } from "../utils/logger";
import { toast } from "../utils/toast";

export default function useApprovalUndo(userDoc, authUid) {
  const myUid = userDoc?.id || authUid || null;
  // **승인된 선생님만**(서버와 같은 판정 — hasAdminPower). 국무총리·대통령·위임 학생·미승인 교사에게는 줄 자체가 없다.
  const canUndo =
    userDoc?.isSuperAdmin === true || (userDoc?.isAdmin === true && userDoc?.isApproved === true);
  const undoTaskApproval = useMemo(() => httpsCallable(functions, "undoTaskApproval"), []);

  // sessionStorage 에만 둔다 — 새로 고쳐도 남고, Firestore 읽기는 늘지 않는다.
  const [undoGroups, setUndoGroups] = useState(() => (canUndo ? loadUndoGroups(myUid) : []));
  const [undoBusyId, setUndoBusyId] = useState(null);
  useEffect(() => {
    setUndoGroups(canUndo ? loadUndoGroups(myUid) : []);
  }, [canUndo, myUid]);
  useEffect(() => {
    if (canUndo) saveUndoGroups(myUid, undoGroups);
  }, [canUndo, myUid, undoGroups]);
  // 10분이 지난 줄은 저절로 걷는다. 줄이 없으면 타이머도 없다.
  const hasUndo = undoGroups.length > 0;
  useEffect(() => {
    if (!hasUndo) return undefined;
    const timer = setInterval(() => {
      setUndoGroups((prev) => {
        const next = pruneUndoGroups(prev);
        return next.length === prev.length ? prev : next;
      });
    }, 15000);
    return () => clearInterval(timer);
  }, [hasUndo]);

  const rememberApproved = useCallback(
    (approvalDocs) => {
      if (!canUndo || approvalDocs.length === 0) return;
      setUndoGroups((prev) => addUndoGroup(prev, approvalDocs.map(toUndoItem)));
    },
    [canUndo],
  );

  const handleUndo = useCallback(
    async (item) => {
      if (undoBusyId) return;
      if (!(await confirmDialog(undoConfirmMessage(item), { confirmText: "되돌리기", danger: true }))) return;
      setUndoBusyId(item.id);
      try {
        const result = await undoTaskApproval({ approvalId: item.id });
        if (result.data?.success) toast.success(normalizeCurrencyText(result.data.message));
        setUndoGroups((prev) => removeUndoItem(prev, item.id));
      } catch (error) {
        logger.error("[승인 되돌리기] 실패:", error);
        toast.error(error.message || "되돌리지 못했어요.");
        // 다시 눌러도 안 되는 까닭(10분 지남·이미 되돌림·이미 씀·권한)이면 줄을 걷는다. 잠깐의 통신 오류면 남긴다.
        if (/(failed-precondition|permission-denied|not-found)$/.test(String(error?.code || ""))) {
          setUndoGroups((prev) => removeUndoItem(prev, item.id));
        }
      } finally {
        setUndoBusyId(null);
      }
    },
    [undoBusyId, undoTaskApproval],
  );
  return { undoGroups, undoBusyId, rememberApproved, handleUndo };
}
