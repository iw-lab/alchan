// 상점 단추(utils/storeButtonText)에 넘길 «직업이 있나 / 신청 중인가».
//   읽기를 늘리지 않으려고 **직업이 없는 학생일 때만** 대기 신청을 한 번 읽는다.
//   선생님·직업 있는 학생은 읽지 않는다. 못 읽으면 null(모름) — 화면은 «모으는 중»으로 둔다.
import { useEffect, useState } from "react";
import { getEffectiveJobIds } from "../../utils/jobPermissions";
import { fetchPendingJobIds } from "../../firebase/db/jobApplications";

export function useStoreJobState(uid, userDoc, isTeacher) {
  const hasJob = getEffectiveJobIds(userDoc).length > 0;
  const classCode = userDoc?.classCode;
  const needsCheck = !!uid && !!userDoc && !isTeacher && !hasJob;
  const [pendingJob, setPendingJob] = useState(null);

  useEffect(() => {
    if (!needsCheck) {
      setPendingJob(null);
      return undefined;
    }
    let alive = true;
    fetchPendingJobIds(uid, classCode).then(
      (ids) => {
        if (alive) setPendingJob(Array.isArray(ids) ? ids.length > 0 : null);
      },
      () => {
        if (alive) setPendingJob(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [needsCheck, uid, classCode]);

  return { hasJob, pendingJob };
}
