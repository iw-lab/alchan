// 사용자 문서를 새로 읽어도 uid 가 빠지지 않는다 — 빠지면 별명·출석·월세 창이 통째로 사라진다(2027-01).
import { describe, it, expect, vi } from "vitest";
vi.mock("firebase/firestore", async (orig) => ({
  ...(await orig()),
  doc: (_db, _col, id) => ({ id }),
  getDoc: async (ref) => ({ exists: () => ref.id !== "none", id: ref.id, data: () => ({ name: "28번", hasSetNickname: false }) }),
}));
vi.mock("../../firebase/firebaseConfig", () => ({ db: {}, auth: {}, functions: {}, storage: {} }));
import { getUserDocument } from "../../firebase/db/users";

describe("getUserDocument", () => {
  it("문서에 uid 칸이 없어도 id·uid 를 붙여 준다", async () => {
    expect(await getUserDocument("stu28", true)).toMatchObject({ id: "stu28", uid: "stu28" });
  });
  it("없는 사용자는 null", async () => {
    expect(await getUserDocument("none", true)).toBeNull();
  });
});
