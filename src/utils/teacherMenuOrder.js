// src/utils/teacherMenuOrder.js — 사이드바 «선생님 메뉴» 순서(시험이 Firebase 없이 부를 수 있게 따로 둔다)
// 🧑‍🏫 선생님 메뉴 순서(2026-12-21) — 선생님이 실제로 하는 일 순서다(최근 60일: 할일 승인 1,097 ·
//    돈 보내기/가져오기 508 · 쿠폰 45 · 직업 승인 39). 예전엔 학생 메뉴(자산·상점·은행…) 맨 아래에
//    «알찬 관리자» 묶음이 접혀 있어 승인 한 번에 스크롤+펼치기 두 단계가 필요했다.
//    여기 없는 관리 항목은 맨 뒤에 붙는다(새 항목을 넣고 순서를 깜빡해도 사라지지 않는다).
export const TEACHER_MENU_ORDER = [
  "taskApprovals",
  "jobApprovals",
  "moneyTransfer",
  "couponTransfer",
  "studentManagement",
  "economyReport",
  "adminSettings",
  "taxSettlement",
  "kkamji",
  "economicEvents",
  "permissionManager",
  "activityLog",
  "learningApps",
  "alchanPlaza",
  "teacherGuide",
];

export function orderTeacherItems(items) {
  const rank = (id) => {
    const i = TEACHER_MENU_ORDER.indexOf(id);
    return i < 0 ? TEACHER_MENU_ORDER.length : i;
  };
  return [...items].sort((a, b) => rank(a.id) - rank(b.id));
}

// 2027-01: 늘 보이는 것은 여섯, 나머지는 «관리 더 보기» 안에. 순서는 위 표를 따르되 시작 가이드만 앞으로 온다.
export const TEACHER_MAIN_IDS = ["taskApprovals", "jobApprovals", "moneyTransfer", "couponTransfer", "studentManagement", "teacherGuide"];

/** 학생 메뉴 맨 위 «자주 쓰는 곳». 여기 있는 것은 아래 묶음에서 되풀이하지 않는다. */
export const STUDENT_QUICK_IDS = ["todayTasks", "myAssets", "banking", "itemStore", "myItems"];
