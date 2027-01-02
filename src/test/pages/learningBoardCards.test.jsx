// 학습 게시판 글 카드(2-5 + 1-7 + 1-9) — 실제 화면을 메모리 Firestore 위에 띄워 본다.
//  ① 글은 표가 아니라 카드: 첫 줄 지금 별명·지난 시간(«3일 전»), 제목, 본문 미리보기, 댓글·좋아요 수
//  ② 글쓴이 = 지금 별명(굳은 author 글자 안 씀) · 글쓴이 id 없는 옛 글 = «친구» · 익명 = 학생 «익명» / 선생님 «익명 (별명)»
//  ③ 빈 게시판 = «첫 글을 써 볼까요?» + «글쓰기» 하나
//  ④ 새 글이 짧으면 «조금만 더 써 주세요(10자부터)» 그리고 저장 안 함 · 옛 짧은 글은 목록에 그대로
//  ⑤ 글 카드는 키보드(단추)로 열린다
//  ⑥ 60일 넘게 조용한 게시판 = «요즘 조용해요» · 선생님만 «60일 동안 글이 없는 게시판 N개 · 숨기기 정하기»
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, configure } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// 컴퓨터가 바쁠 때 첫 그리기가 1초를 넘겨 findBy 가 가끔 빨갛던 것 — 기다리는 한도만 늘린다(확인 내용은 그대로)
configure({ asyncUtilTimeout: 5000 });

const store = new Map();
const NOW = new Date("2027-01-02T09:00:00+09:00").getTime();
const DAY = 24 * 3600 * 1000;
const ts = (ms) => ({ toDate: () => new Date(ms), seconds: Math.floor(ms / 1000) });

vi.mock("../../firebase/firebaseConfig", () => ({ db: {} }));
vi.mock("../../firebase", () => ({ db: {}, storage: {}, functions: {}, addActivityLog: vi.fn(async () => {}) }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => vi.fn(async () => ({ data: {} })) }));
vi.mock("firebase/storage", () => ({ ref: vi.fn(), uploadBytes: vi.fn(), getDownloadURL: vi.fn(), deleteObject: vi.fn() }));
vi.mock("firebase/firestore", () => {
  const join = (segs) => segs.filter((s) => typeof s === "string").join("/");
  const childrenOf = (col) =>
    [...store.keys()].filter((p) => p.startsWith(col + "/") && !p.slice(col.length + 1).includes("/"));
  let auto = 0;
  return {
    collection: (_db, ...segs) => ({ path: join(segs) }),
    doc: (_db, ...segs) => ({ path: join(segs) }),
    query: (col) => ({ path: col.path }),
    orderBy: () => ({}),
    limit: () => ({}),
    serverTimestamp: () => ts(NOW),
    increment: (n) => n,
    getDocs: async (q) => {
      const paths = childrenOf(q.path).sort((a, b) => {
        const ta = store.get(a).timestamp?.seconds || 0;
        const tb = store.get(b).timestamp?.seconds || 0;
        return tb - ta;
      });
      return { docs: paths.map((p) => ({ id: p.split("/").pop(), ref: { path: p }, data: () => store.get(p) })), size: paths.length };
    },
    addDoc: async (col, data) => {
      const path = `${col.path}/n${++auto}`;
      store.set(path, data);
      return { id: path.split("/").pop() };
    },
    updateDoc: async (ref, data) => store.set(ref.path, { ...(store.get(ref.path) || {}), ...data }),
    deleteDoc: async (ref) => store.delete(ref.path),
    writeBatch: () => ({ delete: () => {}, commit: async () => {} }),
    runTransaction: vi.fn(),
  };
});
// usePolling: 한 번 읽고 refetch 만 지원하는 단순판(주기·캐시는 이 시험의 관심 밖)
vi.mock("../../hooks/usePolling", async () => {
  const R = await import("react");
  return {
    usePolling: (fn, { enabled = true, deps = [] } = {}) => {
      const [data, setData] = R.useState(null);
      const [loading, setLoading] = R.useState(true);
      const fnRef = R.useRef(fn);
      fnRef.current = fn;
      const run = R.useCallback(async () => {
        setLoading(true);
        setData(await fnRef.current());
        setLoading(false);
      }, []);
      const key = JSON.stringify(deps);
      R.useEffect(() => {
        if (enabled) run();
      }, [enabled, key, run]);
      return { data, loading, refetch: run };
    },
  };
});
vi.mock("../../utils/logger", () => ({ logger: { error: vi.fn(), log: vi.fn(), warn: vi.fn() } }));
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("../../utils/toast", () => ({ toast: toastMock }));
vi.mock("../../utils/confirmDialog", () => ({ confirmDialog: vi.fn(async () => true) }));

let auth;
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import LearningBoard from "../../pages/learning/LearningBoard";

const mem = new Map();
const realStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
Object.defineProperty(globalThis, "localStorage", { value: realStorage, configurable: true });
Object.defineProperty(window, "localStorage", { value: realStorage, configurable: true });

const MEMBERS = [
  { id: "stu1", name: "3번 빠른 사자", nickname: "빠른 사자" },
  { id: "stu2", name: "7번 느린 거북", nickname: "느린 거북" },
  { id: "tch1", name: "담임", isAdmin: true },
];
const asStudent = () => {
  auth = { userDoc: { id: "stu1", name: "3번 빠른 사자", classCode: "C1" }, isAdmin: () => false, loading: false, allClassMembers: MEMBERS };
};
const asTeacher = () => {
  auth = { userDoc: { id: "tch1", name: "담임", classCode: "C1" }, isAdmin: () => true, loading: false, allClassMembers: MEMBERS };
};

const BOARDS = "classes/C1/learningBoards";
const mount = (url = "/learning-board") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <LearningBoard />
    </MemoryRouter>,
  );

beforeEach(() => {
  store.clear();
  mem.clear();
  toastMock.error.mockClear();
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  store.set(`${BOARDS}/b1`, { name: "독서 나눔", isHidden: false, isAnonymous: false, createdAt: ts(NOW - 200 * DAY) });
  store.set(`${BOARDS}/b1/posts/p1`, {
    title: "어린 왕자를 읽고",
    content: "길들인다는 것은 서로에게 하나뿐인 존재가 된다는 뜻이라는 말이 기억에 남았다.\n다음엔 다른 책도 읽고 싶다.",
    author: "옛날에 굳은 이름",
    authorId: "stu2",
    likes: 4,
    commentCount: 2,
    timestamp: ts(NOW - 3 * DAY),
  });
  store.set(`${BOARDS}/b1/posts/p0`, { title: "응", content: "짧음", author: "아주 옛 글", likes: 0, commentCount: 0, timestamp: ts(NOW - 10 * DAY) });
});
afterEach(() => vi.restoreAllMocks());

describe("학습 게시판 — 글 카드", () => {
  it("첫 줄 지금 별명·«3일 전», 제목, 미리보기, 댓글·좋아요 수 — 표는 없다", async () => {
    asStudent();
    const { container } = mount();
    const cards = await screen.findAllByTestId("lb-post");
    expect(cards).toHaveLength(2);
    const c = within(cards[0]);
    expect(c.getByText("7번 느린 거북")).toBeTruthy();
    expect(c.getByText("3일 전")).toBeTruthy();
    expect(c.getByText("어린 왕자를 읽고")).toBeTruthy();
    expect(c.getByText(/길들인다는 것은/)).toBeTruthy();
    // 수는 선 아이콘(2-6) 옆 숫자 — 화면 읽기 프로그램에는 «댓글 2개»·«좋아요 4개»
    expect(c.getByLabelText("댓글 2개").textContent).toBe("2");
    expect(c.getByLabelText("좋아요 4개").textContent).toBe("4");
    expect(screen.queryByText("옛날에 굳은 이름")).toBeNull(); // 굳은 글자는 안 보인다
    expect(container.querySelector("table")).toBeNull(); // 1-7: 어긋날 표 자체가 없다
  });

  it("글쓴이 id 없는 옛 짧은 글도 그대로 보이고 글쓴이는 «친구»", async () => {
    asStudent();
    mount();
    const cards = await screen.findAllByTestId("lb-post");
    const old = within(cards[1]);
    expect(old.getByText("응")).toBeTruthy();
    expect(old.getByText("친구")).toBeTruthy();
    expect(old.getByText("10일 전")).toBeTruthy();
    expect(screen.queryByText("아주 옛 글")).toBeNull();
  });

  it("글 카드는 단추라 키보드(Enter)로 열린다", async () => {
    asStudent();
    mount();
    const cards = await screen.findAllByTestId("lb-post");
    const open = within(cards[0]).getAllByRole("button")[0];
    expect(open.tagName).toBe("BUTTON");
    open.focus();
    expect(document.activeElement).toBe(open);
    fireEvent.click(open); // 단추는 Enter·Space 가 click 으로 온다(브라우저 기본)
    expect(await screen.findByText("← 목록으로")).toBeTruthy();
    expect(screen.getByText(/작성자:/).textContent).toContain("7번 느린 거북");
  });

  it("익명 게시판: 학생 «익명», 선생님 «익명 (지금 별명)»", async () => {
    store.set(`${BOARDS}/b1`, { ...store.get(`${BOARDS}/b1`), isAnonymous: true });
    asStudent();
    const first = mount();
    let cards = await first.findAllByTestId("lb-post");
    expect(within(cards[0]).getByText("익명")).toBeTruthy();
    expect(within(cards[0]).queryByText(/느린 거북/)).toBeNull();
    first.unmount();

    asTeacher();
    mount();
    cards = await screen.findAllByTestId("lb-post");
    expect(cards[0].textContent).toContain("익명 (7번 느린 거북)");
  });

  it("빈 게시판: «첫 글을 써 볼까요?» 와 «글쓰기» 단추 하나", async () => {
    store.set(`${BOARDS}/b2`, { name: "질문 있어요", isHidden: false, isAnonymous: false, createdAt: ts(NOW - DAY) });
    asStudent();
    mount("/learning-board?board=b2");
    expect(await screen.findByText("첫 글을 써 볼까요?")).toBeTruthy();
    const writes = screen.getAllByRole("button", { name: "글쓰기" });
    expect(writes).toHaveLength(1);
    fireEvent.click(writes[0]);
    expect(await screen.findByText("질문 있어요에 글쓰기")).toBeTruthy();
  });

  it("짧은 새 글은 «조금만 더 써 주세요(10자부터)» 그리고 저장 안 함 · 길면 저장", async () => {
    asStudent();
    mount();
    await screen.findAllByTestId("lb-post");
    fireEvent.click(screen.getByRole("button", { name: "글쓰기" }));
    fireEvent.change(screen.getByPlaceholderText("제목을 입력하세요"), { target: { value: "안녕" } });
    fireEvent.change(screen.getByPlaceholderText("내용을 입력하세요"), { target: { value: "아홉 글자입니다" } }); // 8자
    fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
    expect(await screen.findByText("조금만 더 써 주세요(10자부터)")).toBeTruthy();
    const postsBefore = [...store.keys()].filter((k) => k.startsWith(`${BOARDS}/b1/posts/`)).length;
    expect(postsBefore).toBe(2);

    fireEvent.change(screen.getByPlaceholderText("내용을 입력하세요"), { target: { value: "오늘 읽은 책이 정말 재미있었어요" } });
    expect(screen.queryByText("조금만 더 써 주세요(10자부터)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
    await waitFor(() =>
      expect([...store.keys()].filter((k) => k.startsWith(`${BOARDS}/b1/posts/`)).length).toBe(3),
    );
  });

  it("제목 한 글자도 막는다", async () => {
    asStudent();
    mount();
    await screen.findAllByTestId("lb-post");
    fireEvent.click(screen.getByRole("button", { name: "글쓰기" }));
    fireEvent.change(screen.getByPlaceholderText("제목을 입력하세요"), { target: { value: "책" } });
    fireEvent.change(screen.getByPlaceholderText("내용을 입력하세요"), { target: { value: "오늘 읽은 책이 정말 재미있었어요" } });
    fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
    expect(await screen.findByText("조금만 더 써 주세요(10자부터)")).toBeTruthy();
  });
});

describe("학습 게시판 — 제목 줄(2-2)·선 아이콘(2-6)", () => {
  it("제목 줄은 메뉴 이름 «학습 게시판» 하나 · 선생님 «관리자 열기» 는 제목 줄 단추", async () => {
    asTeacher();
    mount();
    await screen.findAllByTestId("lb-post");
    const head = screen.getByTestId("page-head");
    expect(within(head).getByRole("heading", { level: 1 }).textContent).toBe("학습 게시판");
    const toggle = within(head).getByRole("button", { name: "관리자 열기" });
    fireEvent.click(toggle);
    expect(within(head).getByRole("button", { name: "관리자 닫기" })).toBeTruthy();
  });

  it("학생에겐 제목 줄 단추가 없고, 단추·수 표시에 이모지가 없다", async () => {
    asStudent();
    const { container } = mount();
    await screen.findAllByTestId("lb-post");
    expect(within(screen.getByTestId("page-head")).queryAllByRole("button")).toHaveLength(0);
    const buttonsText = [...container.querySelectorAll("button")].map((b) => b.textContent).join(" ");
    for (const emoji of ["💬", "👍", "👎", "🔒", "📂", "💾", "✏", "🗑"]) expect(buttonsText).not.toContain(emoji);
  });
});

describe("학습 게시판 — 요즘 조용해요", () => {
  beforeEach(() => {
    store.set(`${BOARDS}/b3`, { name: "옛 토론", isHidden: false, isAnonymous: false, createdAt: ts(NOW - 300 * DAY) });
    store.set(`${BOARDS}/b3/posts/q1`, { title: "지난 학기 글", content: "지난 학기에 쓴 토론 글입니다.", authorId: "stu1", timestamp: ts(NOW - 90 * DAY) });
  });

  it("열어 본 게시판의 마지막 글이 60일 넘었으면 흐린 «요즘 조용해요» — 숨기지 않는다, 학생에겐 선생님 줄 없음", async () => {
    asStudent();
    mount("/learning-board?board=b3");
    await screen.findByText("지난 학기 글");
    const tab = await screen.findByRole("button", { name: /옛 토론/ });
    await waitFor(() => expect(within(tab).getByText("요즘 조용해요")).toBeTruthy());
    const fresh = screen.getByRole("button", { name: /독서 나눔/ });
    expect(within(fresh).queryByText("요즘 조용해요")).toBeNull();
    expect(screen.queryByText(/60일 동안 글이 없는 게시판/)).toBeNull();
  });

  it("한 번도 열지 않은 게시판도 안다 — 선생님 줄의 N 이 모든 게시판을 센다", async () => {
    store.set(`${BOARDS}/b4`, { name: "옛 과학", isHidden: false, isAnonymous: false, createdAt: ts(NOW - 300 * DAY) });
    asTeacher();
    mount();
    const tab = await screen.findByRole("button", { name: /옛 토론/ });
    await waitFor(() => expect(within(tab).getByText("요즘 조용해요")).toBeTruthy());
    expect(await screen.findByRole("button", { name: "60일 동안 글이 없는 게시판 2개 · 숨기기 정하기" })).toBeTruthy();
  });

  it("선생님에게만 «60일 동안 글이 없는 게시판 1개 · 숨기기 정하기» → 숨김 관리로", async () => {
    asTeacher();
    mount("/learning-board?board=b3");
    await screen.findByText("지난 학기 글", {}, { timeout: 3000 });
    const line = await screen.findByRole("button", { name: "60일 동안 글이 없는 게시판 1개 · 숨기기 정하기" }, { timeout: 3000 });
    fireEvent.click(line);
    expect(await screen.findByText("숨김 게시판 관리")).toBeTruthy();
  });

  it("새 게시판 만드는 칸에 안내 한 줄", async () => {
    asTeacher();
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "관리자 열기" }));
    expect(
      screen.getByText("이곳의 글은 반 친구들도 읽을 수 있어요. 선생님만 봐야 하는 이야기는 담벼락의 «선생님과 나만»을 쓰게 해 주세요."),
    ).toBeTruthy();
  });
});
