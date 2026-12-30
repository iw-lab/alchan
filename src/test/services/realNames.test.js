// 담임 전용 실명 — 시행일 전에는 읽지도 않고, 학생에게는 언제나 비어 있고, users 문서로 새지 않는다.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const db = vi.hoisted(() => ({ getDoc: vi.fn(), getDocs: vi.fn(), deleteDoc: vi.fn(), tx: { get: vi.fn(), set: vi.fn(), delete: vi.fn() } }));
vi.mock("../../firebase", () => ({ ...db, db: {}, collection: () => 0, query: () => 0, where: () => 0, runTransaction: (_d, f) => f(db.tx), doc: (_d, ...p) => p.join("/"), serverTimestamp: () => "ts" }));
import * as R from "../../services/realNames";
import { NEXT_POLICY } from "../../utils/policyVersion";
const ON = NEXT_POLICY.ms, read = (p) => readFileSync(p, "utf8");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

beforeEach(() => { R.clearRealNames(); R.setRealNamesHidden(false); vi.clearAllMocks(); db.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ names: { s1: "가나다" } }) }); });

describe("담임 전용 실명", () => {
  it("⭐ 학생이면 읽지 않고 비어 있다", async () => {
    await R.loadRealNames("s9", false, ON);
    expect(db.getDoc).not.toHaveBeenCalled();
    expect(R.realNameOf({ id: "s1" })).toBe("");
  });
  it("⭐ 시행일 전에는 선생님도 읽지 않는다", async () => {
    await R.loadRealNames("t1", true, ON - 1);
    expect(db.getDoc).not.toHaveBeenCalled();
  });
  it("선생님은 자기 문서만 한 번 읽고, 비우면 사라진다", async () => {
    await R.loadRealNames("t1", true, ON); await R.loadRealNames("t1", true, ON);
    expect(db.getDoc).toHaveBeenCalledTimes(1);
    expect(db.getDoc).toHaveBeenCalledWith("teacherRosters/t1");
    expect(R.teacherStudentName({ id: "s1", studentNumber: 3, name: "3번 빠른 다람쥐" })).toBe("3번 빠른 다람쥐 (가나다)");
    R.setRealNamesHidden(true); expect(R.realNameOf("s1")).toBe(""); R.setRealNamesHidden(false);
    R.clearRealNames(); expect(R.realNameOf("s1")).toBe("");
  });
  it("⭐ 읽는 사이 계정이 바뀌면 앞사람 이름을 넣지 않는다", async () => {
    let done; db.getDoc.mockReturnValue(new Promise((r) => { done = r; }));
    const p = R.loadRealNames("t1", true, ON); R.clearRealNames();
    done({ exists: () => true, data: () => ({ names: { s1: "가나다" } }) }); await p;
    expect(R.realNameOf("s1")).toBe("");
  });
  const server = (names, ids = ["s1", "s2"]) => { db.getDocs.mockResolvedValue({ docs: ids.map((id) => ({ id })) });  db.tx.get.mockResolvedValue({ exists: () => !!names, data: () => ({ names }) }); };
  it("모두 비우면 문서를 지운다", async () => {
    server({ s1: "가나다" }); await R.saveRealNames("t1", "C1", { s1: " " });
    expect(db.tx.delete).toHaveBeenCalledWith("teacherRosters/t1"); expect(db.tx.set).not.toHaveBeenCalled();
  });
  it("⭐ 고친 칸만 얹는다: 다른 탭이 넣은 이름은 남고, 학급에 없는 이름은 빠진다", async () => {
    server({ s1: "가나다", s2: "라마바", gone: "사아자" }); await R.saveRealNames("t1", "C1", { s1: "차카타", 지운학생: "파하" });
    expect(db.tx.set.mock.calls[0][1].names).toEqual({ s1: "차카타", s2: "라마바" });
  });
  it("⭐ 학생 목록이 비어 있으면 저장하지 않는다(명단이 통째로 지워지던 길)", async () => {
    server({ s1: "가나다" }, []); await expect(R.saveRealNames("t1", "C1", {})).rejects.toThrow(); expect(db.tx.delete).not.toHaveBeenCalled();
  });
  it("⭐ 저장하는 사이 로그아웃하면 이름이 화면으로 돌아오지 않는다", async () => {
    await R.loadRealNames("t1", true, ON); let done; server(null); db.tx.get.mockReturnValue(new Promise((r) => { done = r; }));
    const p = R.saveRealNames("t1", "C1", { s1: "차카타" }); await vi.waitFor(() => expect(db.tx.get).toHaveBeenCalled()); R.clearRealNames();
    done({ exists: () => false }); await p; expect(R.realNameOf("s1")).toBe("");
  });
  it("⭐ 다른 탭에서 숨기면 이 탭에서도 숨는다(전자칠판)", async () => {
    await R.loadRealNames("t1", true, ON); expect(R.realNameOf("s1")).toBe("가나다");
    localStorage.getItem.mockReturnValueOnce("1"); window.dispatchEvent(new StorageEvent("storage", { key: "alchan_hide_real_names" }));
    expect(R.realNameOf("s1")).toBe("");
  });
  it("지운 학생 이름은 화면에서도 바로 빠지고, 글자가 아닌 값은 버린다", async () => {
    db.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ names: { s1: "가나다", s2: 7, s3: "라마바" } }) });
    await R.loadRealNames("t1", true, ON); expect(R.realNameOf("s2")).toBe("");
    R.forgetRealNames(["s1"]); expect(R.realNameOf("s1")).toBe(""); expect(R.realNameOf("s3")).toBe("라마바");
  });
  it("엑셀 붙여넣기: 탭·점·«번»을 모두 읽고 엉뚱한 줄은 버린다", () => {
    expect(R.parseRosterText("1\t홍길동\n2. 김 알찬\r\n3번 이하나\n번호 이름\n\n12 박둘")).toEqual({ 1: "홍길동", 2: "김 알찬", 3: "이하나", 12: "박둘" });
  });
  it("⭐ 규칙의 시행 시각이 화면과 같다", () => {
    expect(NEXT_POLICY.ms).toBe(1801407600000);
    expect(read("firestore.rules")).toContain(`timestamp.value(${NEXT_POLICY.ms})`);
  });
  it("⭐ 서버 함수는 삭제 말고는 실명 명단을 건드리지 않는다(학습앱·AI 로 새는 길 차단)", () => {
    const hit = readdirSync("functions").filter((f) => f.endsWith(".js")).map((f) => join("functions", f)).concat(walk("functions/aap")).filter((f) => read(f).includes("teacherRosters"));
    expect(hit).toEqual(["functions/accountDeletionService.js"]);
  });
  it("⭐ 화면에서 명단 문서를 만지는 곳은 한 파일뿐이다", () => {
    expect(walk("src").filter((f) => !f.includes("/test/") && /teacherRosters["/]/.test(read(f)) && /["']teacherRosters["']/.test(read(f)))).toEqual(["src/services/realNames.js"]);
  });
});
