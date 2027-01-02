import { describe, it, expect } from "vitest";
import { currentNickname } from "../../utils/displayName";

const members = [
  { id: "a", name: "3번 빠른 사자", nickname: "빠른 사자" },
  { uid: "b", nickname: "느린 거북이" },
  { id: "t", isAdmin: true },
  { id: "x", name: "" },
];
describe("currentNickname — 글쓴이·주인은 지금 별명으로", () => {
  it("구성원 목록의 지금 이름을 쓴다(id·uid 둘 다)", () => {
    expect(currentNickname("a", members)).toBe("3번 빠른 사자");
    expect(currentNickname("b", members)).toBe("느린 거북이");
  });
  it("⭐ 못 찾으면 «친구» — 굳은 이름을 대신 보이지 않는다", () => {
    expect(currentNickname("gone", members)).toBe("친구");
    expect(currentNickname("x", members)).toBe("친구");
    expect(currentNickname(undefined, members)).toBe("친구");
    expect(currentNickname("a", undefined)).toBe("친구");
  });
  it("이름 없는 선생님은 «선생님»", () => expect(currentNickname("t", members)).toBe("선생님"));
});
