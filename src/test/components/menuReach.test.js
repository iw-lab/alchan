// 메뉴를 접고 옮겨도 닿지 않는 화면이 생기지 않는다(2027-01) — 모든 항목이 정해진 자리 하나에 들어간다.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ALCHAN_MENU_ITEMS } from "../../config/menuItems";
import { orderTeacherItems, STUDENT_QUICK_IDS, TEACHER_MAIN_IDS } from "../../utils/teacherMenuOrder";

const SIDEBAR = readFileSync("src/components/AlchanSidebar.js", "utf8");
const LAYOUT = readFileSync("src/components/AlchanLayout.js", "utf8");
const leaf = ALCHAN_MENU_ITEMS.filter((i) => i.path);
const drawn = [...SIDEBAR.matchAll(/renderMenuSection\("(\w+)"/g)].map((m) => m[1]);
const student = SIDEBAR.slice(SIDEBAR.indexOf("{renderQuickSection()}"));

describe("모든 화면 주소가 «전체»에서 닿는다", () => {
  it("자주 쓰는 곳 다섯은 실제로 있는 메뉴다", () => {
    expect(STUDENT_QUICK_IDS.map((id) => leaf.find((i) => i.id === id)?.path)).toEqual(["/dashboard/tasks", "/my-assets", "/banking", "/item-shop", "/my-items"]);
  });
  it("⭐ 학생 쪽 나머지 항목은 모두 그려지는 묶음 안에 있다", () => {
    for (const item of leaf.filter((i) => !i.adminOnly && !i.superAdminOnly && !STUDENT_QUICK_IDS.includes(i.id))) {
      const top = item.parentId ? ALCHAN_MENU_ITEMS.find((i) => i.id === item.parentId) : item;
      expect(student, `${item.id} 를 그리는 자리가 없다`).toContain(`renderMenuSection("${top.category}"`);
    }
  });
  it("⭐ 선생님 항목은 여섯 + «관리 더 보기»로 빠짐없이 나뉜다", () => {
    const kids = orderTeacherItems(leaf.filter((i) => i.parentId === "adminCategory"));
    expect(TEACHER_MAIN_IDS.every((id) => kids.some((k) => k.id === id))).toBe(true);
    expect(SIDEBAR).toMatch(/const more = kids\.filter\(\(k\) => !TEACHER_MAIN_IDS\.includes\(k\.id\)\)/);
    expect(new Set(drawn)).toEqual(new Set(["main", "economy", "society", "community", "delegation", "admin", "superadmin"]));
  });
  it("메뉴의 주소는 모두 화면 길(Route)에 있다", () => {
    for (const item of leaf) expect(LAYOUT, item.path).toContain(`path="${item.path}"`);
  });
});
