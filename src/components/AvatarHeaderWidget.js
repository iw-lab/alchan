// src/components/AvatarHeaderWidget.js
// 사이드바 안에 표시되는 인라인 아바타 위젯 (전신)
import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import Avatar from "./Avatar";
import { buildAvatarOverlays } from "../utils/avatarShop";
import { X, Eye } from "lucide-react";

const STORAGE_KEY = "avatarWidgetHidden";

export default function AvatarHeaderWidget({ size = 120 }) {
  const { userDoc } = useAuth() || {};
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, hidden ? "1" : "0");
    } catch {}
  }, [hidden]);

  const overlays = useMemo(() => buildAvatarOverlays(userDoc), [userDoc]);

  if (!userDoc) return null;

  if (hidden) {
    return (
      <div className="px-4 py-2">
        <button
          onClick={() => setHidden(false)}
          title="아바타 표시"
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-slate-100 text-slate-500 text-xs"
        >
          <Eye className="w-3 h-3" />
          내 아바타
        </button>
      </div>
    );
  }

  // 메뉴 단추와 같은 좌우 선(px-4)에 맞춘 가로 무대 — 배경이 폭을 다 채워 양옆이 비지 않는다
  return (
    <div className="px-4 pt-3 relative group">
      <div
        onClick={() => navigate("/avatar-shop")}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            navigate("/avatar-shop");
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="내 아바타 - 아바타 상점으로 이동"
        className="rounded-xl overflow-hidden cursor-pointer ring-1 ring-slate-200 hover:ring-2 hover:ring-indigo-400 transition-shadow"
        title="내 아바타 - 클릭하여 꾸미기"
      >
        <Avatar shopOverlays={overlays} size={size} showBorder={false} defaultBackground wide />
      </div>
      <button
        onClick={() => setHidden(true)}
        title="위젯 숨기기"
        aria-label="아바타 위젯 숨기기"
        /* 터치 기기(hover 없음)엔 상시 노출, 마우스가 있는 기기만 hover 시 노출.
           기존 md: 기준은 화면 폭만 봐서 아이패드 가로(≥768px·터치)에선 버튼이 영영 안 보였다. */
        className="absolute top-4 right-5 w-9 h-9 !min-w-0 !min-h-0 rounded-full bg-white/90 hover:bg-white text-slate-600 hover:text-slate-800 shadow-sm opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity flex items-center justify-center"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
