// src/utils/storageReset.js
// localStorage 전체 삭제 시 "지우면 안 되는 키"를 보존하는 공용 유틸.
//
// 배경(2회 사고): 캐시 초기화가 게시판 작성 중 글과 '사용 중 아이템 5분 표시'를 함께 날려버림.
// App.js(에러 복구)와 쿠폰 목표 페이지(사용자 버튼)가 각자 localStorage.clear()를 호출하고 있어
// 한쪽만 고치면 다른 쪽에서 그대로 재발한다 → 보존 목록을 여기 한 곳에만 둔다.

/** 삭제에서 제외할 키 접두사 */
export const PRESERVED_KEY_PREFIXES = [
  "alchan_lb_draft_", // 학습 게시판 작성 중 글(임시저장)
  "recentlyUsedItems_", // 사용 중 아이템 5분 타이머 표시(기기 로컬 전용 상태)
  "alchan_transfer_default_", // 돈·쿠폰 보내기 기본 값(transferDefaults.js — 선생님이 정한 값)
  // 🔑 로그인 힌트(비밀번호 아님). 학생이 '아이디 저장'을 켰을 때만 생기는 값들이고,
  //    이게 날아가면 다음 로그인에 **학급코드까지 다시 타이핑**해야 한다.
  //    웨일북처럼 껐다 켜는 교실 기기에서 「자동 채움이 없다」의 실체가 이것이었다.
  //    ('아이디 저장'을 끄면 Login.js 가 이 키들을 직접 지운다 — 보존은 그 결정을 덮지 않는다.)
  "savedStudentId", // 학생 아이디
  "savedClassCode", // 학급코드
  "studentEmail_", // 아이디 → 로그인 이메일(학급코드 재입력 생략용)
  "savedLoginId", // 교사 이메일
];

const isPreserved = (key) =>
  typeof key === "string" &&
  PRESERVED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));

/**
 * 보존 키를 남기고 localStorage를 비운다.
 * @returns {number} 보존된 키 개수
 */
export const clearLocalStoragePreserving = () => {
  try {
    const preserved = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (isPreserved(key)) {
        preserved.push([key, localStorage.getItem(key)]);
      }
    }
    localStorage.clear();
    preserved.forEach(([key, value]) => {
      if (value != null) localStorage.setItem(key, value);
    });
    return preserved.length;
  } catch {
    // 보존 로직이 실패해도 초기화 자체는 수행(복구 경로가 막히면 안 됨)
    try {
      localStorage.clear();
    } catch {
      /* noop */
    }
    return 0;
  }
};

