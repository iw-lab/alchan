// 학생 첫 화면 맨 아래 바로가기 넷. 선생님이 잠근 메뉴는 여기서도 뺀다(눌러도 튕기기만 한다).
import React from "react";
import { Link } from "react-router-dom";
import { Banknote, Boxes, Send, Store } from "lucide-react";
import { useMenuLocks } from "../contexts/MenuLocksContext";

export const STUDENT_SHORTCUTS = [
  { id: "banking", to: "/banking", label: "은행", icon: Banknote, tone: "green" },
  { id: "itemStore", to: "/item-shop", label: "상점", icon: Store, tone: "amber" },
  { id: "myAssets", to: "/my-assets?transfer=true", label: "송금", icon: Send, tone: "sky" },
  { id: "myItems", to: "/my-items", label: "내 아이템", icon: Boxes, tone: "pink" },
];

export default function StudentShortcuts() {
  const { lockedItemIds } = useMenuLocks();
  return (
    <nav aria-label="바로가기" data-testid="student-shortcuts" className="grid grid-cols-4 gap-2">
      {STUDENT_SHORTCUTS.filter((s) => !lockedItemIds.includes(s.id)).map(({ id, to, label, icon: Icon, tone }) => (
        <Link key={id} to={to} className={`tone-tint tone-${tone} flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl px-1 py-2 text-center text-sm font-bold text-slate-900`}>
          <span className="tone-chip" aria-hidden="true"><Icon className="h-5 w-5" /></span>
          <span className="break-keep">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
