// 상점 물건에 그림 주소가 없을 때 — 이름 낱말로 고른 선 아이콘 + 기능 색(tone-*) 바탕(spec 2-4).
//   위에서부터 먼저 맞는 줄을 쓴다(«급식 자리 우선권» = 자리). 맞는 줄이 없으면 Package.
//   바탕은 기능 색만 — 회색으로 두면 카드 열여덟 장이 밋밋해진다.
import {
  Candy,
  CupSoda,
  Armchair,
  Clock,
  FileCheck,
  Utensils,
  Music,
  Gamepad2,
  Volleyball,
  Pencil,
  Ticket,
  Gift,
  Package,
} from "lucide-react";

export const ITEM_ICON_RULES = [
  { words: ["간식", "과자", "사탕", "젤리"], icon: Candy, iconName: "Candy", tone: "pink" },
  { words: ["음료"], icon: CupSoda, iconName: "CupSoda", tone: "sky" },
  { words: ["자리"], icon: Armchair, iconName: "Armchair", tone: "violet" },
  { words: ["시간", "자유"], icon: Clock, iconName: "Clock", tone: "indigo" },
  { words: ["숙제", "면제"], icon: FileCheck, iconName: "FileCheck", tone: "green" },
  { words: ["급식"], icon: Utensils, iconName: "Utensils", tone: "amber" },
  { words: ["음악", "노래"], icon: Music, iconName: "Music", tone: "violet" },
  { words: ["게임"], icon: Gamepad2, iconName: "Gamepad2", tone: "indigo" },
  { words: ["체육", "피구"], icon: Volleyball, iconName: "Volleyball", tone: "green" },
  { words: ["연필", "펜", "학용품"], icon: Pencil, iconName: "Pencil", tone: "sky" },
  { words: ["쿠폰"], icon: Ticket, iconName: "Ticket", tone: "pink" },
  { words: ["뽑기", "랜덤"], icon: Gift, iconName: "Gift", tone: "amber" },
];

const FALLBACK = { icon: Package, iconName: "Package", tone: "indigo" };

/** @returns {{icon: import("react").ComponentType, iconName: string, tone: string}} */
export const itemLook = (name) => {
  const text = String(name || "");
  const hit = ITEM_ICON_RULES.find((r) => r.words.some((w) => text.includes(w)));
  const { icon, iconName, tone } = hit || FALLBACK;
  return { icon, iconName, tone };
};
