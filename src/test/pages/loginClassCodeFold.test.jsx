// 로그인의 학급코드 칸(1-11) — 처음엔 «학급코드 입력(필요한 경우)» 로 접혀 있고, 누르면 펼친다.
//  주소에 학급코드(?class=)가 있거나 전에 적은 적이 있으면 펼친 채. «학급코드도 함께» 오류면 저절로 펼친다.
//  placeholder «비워도 됩니다» 는 그대로(e2e 스크립트가 그 글로 칸을 찾는다).
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const callable = vi.hoisted(() => ({ impl: async () => ({ data: {} }) }));
vi.mock("../../firebase", () => ({
  registerWithEmailAndPassword: vi.fn(),
  updateUserProfile: vi.fn(),
  addUserDocument: vi.fn(),
  serverTimestamp: vi.fn(),
  httpsCallable: () => (...a) => callable.impl(...a),
  functions: {},
}));
vi.mock("../../utils/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn() } }));
vi.mock("../../hooks/useDocumentTitle", () => ({ useDocumentTitle: () => {} }));
vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: null, userDoc: null, loading: false, firebaseReady: true, loginWithEmailPassword: vi.fn(), auth: {}, logout: vi.fn() }),
}));

import Login from "../../pages/auth/Login";

const mem = new Map();
const realStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
Object.defineProperty(globalThis, "localStorage", { value: realStorage, configurable: true });
Object.defineProperty(window, "localStorage", { value: realStorage, configurable: true });

const mount = () => render(<MemoryRouter initialEntries={["/login"]}><Login /></MemoryRouter>);
const OPEN_LABEL = "학급코드 입력(필요한 경우)";

beforeEach(() => {
  mem.clear();
  window.history.replaceState(null, "", "/login");
  callable.impl = async () => ({ data: {} });
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("로그인 — 학급코드 칸 접기", () => {
  it("처음엔 접혀 있고 누르면 펼쳐져 칸에 커서가 간다", () => {
    mount();
    expect(screen.queryByPlaceholderText("비워도 됩니다")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: OPEN_LABEL }));
    const box = screen.getByPlaceholderText("비워도 됩니다");
    expect(document.activeElement).toBe(box);
    expect(screen.queryByRole("button", { name: OPEN_LABEL })).toBeNull();
  });

  it("전에 적은 학급코드가 있으면 펼친 채 채워져 있다", () => {
    mem.set("savedClassCode", "ABC123");
    mount();
    expect(screen.getByPlaceholderText("비워도 됩니다").value).toBe("ABC123");
    expect(screen.queryByRole("button", { name: OPEN_LABEL })).toBeNull();
  });

  it("주소에 학급코드(?class=)가 있으면 펼친 채", () => {
    window.history.replaceState(null, "", "/login?class=bg6quc");
    mount();
    expect(screen.getByPlaceholderText("비워도 됩니다").value).toBe("BG6QUC");
  });

  it("서버가 학급코드를 찾지 못하면(«학급코드도 함께») 저절로 펼친다", async () => {
    callable.impl = async () => {
      throw Object.assign(new Error("x"), { code: "functions/unavailable" });
    };
    mount();
    fireEvent.change(screen.getByPlaceholderText("예: alchan01"), { target: { value: "7" } });
    fireEvent.change(screen.getByPlaceholderText("비밀번호를 입력하세요"), { target: { value: "pw123456" } });
    fireEvent.click(screen.getByRole("button", { name: /^로그인/ }));
    expect(await screen.findByText("지금은 학급코드도 함께 입력해주세요.")).toBeTruthy();
    expect(screen.getByPlaceholderText("비워도 됩니다")).toBeTruthy();
  });
});
