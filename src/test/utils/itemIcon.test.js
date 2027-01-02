import { describe, it, expect } from "vitest";
import * as lucide from "lucide-react";
import { itemLook, ITEM_ICON_RULES } from "../../utils/itemIcon";

// spec 2-4: 그림 주소가 없는 물건은 이름 낱말로 고른 선 아이콘 + 기능 색 바탕
describe("itemLook — 물건 이름으로 아이콘 고르기", () => {
  it.each([
    ["과자류", "Candy"],
    ["사탕 한 개", "Candy"],
    ["젤리", "Candy"],
    ["간식 교환권", "Candy"],
    ["음료수", "CupSoda"],
    ["급식 자리 우선권", "Armchair"],
    ["자유 시간", "Clock"],
    ["시간표 교체권", "Clock"],
    ["숙제 면제권", "FileCheck"],
    ["급식 우선권", "Utensils"],
    ["노래 신청권", "Music"],
    ["음악 듣기", "Music"],
    ["게임 10분", "Gamepad2"],
    ["피구 주장", "Volleyball"],
    ["체육 도우미", "Volleyball"],
    ["연필", "Pencil"],
    ["학용품 세트", "Pencil"],
    ["쿠폰 묶음", "Ticket"],
    ["랜덤 상자", "Gift"],
    ["뽑기권", "Gift"],
    ["비타민 c", "Package"],
    ["", "Package"],
  ])("%s → %s", (name, want) => {
    expect(itemLook(name).iconName).toBe(want);
  });

  it("모든 아이콘이 설치된 lucide 에 있다", () => {
    for (const r of ITEM_ICON_RULES) expect(lucide[r.iconName], r.iconName).toBeTruthy();
    expect(itemLook("아무거나").icon).toBe(lucide.Package);
  });

  it("바탕은 기능 색 — 회색(slate)으로 두지 않는다", () => {
    for (const r of ITEM_ICON_RULES) expect(r.tone).toMatch(/^(green|sky|pink|amber|indigo|violet)$/);
    expect(itemLook(undefined).tone).not.toBe("slate");
  });
});
