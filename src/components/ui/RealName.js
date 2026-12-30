import React from "react";
import { realNameOf, useRealNames } from "../../services/realNames";

// 담임선생님 화면에만 뜨는 실명. 학생은 명단을 읽을 수 없어 언제나 빈칸이다.
export default function RealName({ member, className = "" }) {
  const name = realNameOf(member, useRealNames());
  return name ? <span data-real-name className={`font-extrabold text-emerald-800 ${className}`}>{name}</span> : null;
}
