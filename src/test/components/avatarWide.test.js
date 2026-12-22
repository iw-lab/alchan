/**
 * 사이드바 아바타 칸은 메뉴 폭을 다 채운다 — 2026-12-23 신고 «좌우로 여백이 너무 많다».
 * 282px 사이드바 한가운데 96px 정사각형만 떠 있어 양옆이 비어 보였다.
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

vi.mock("react-router-dom", () => ({ useNavigate: () => () => {} }));
vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({
    userDoc: {
      equippedAvatarItems: { background: "bg_x", effect: "fx_x" },
      ownedAvatarItems: { bg_x: { imageUrl: "/b.webp" }, fx_x: { imageUrl: "/e.webp" } },
    },
  }),
}));

import Avatar from "../../components/Avatar";
import AvatarHeaderWidget from "../../components/AvatarHeaderWidget";

describe("사이드바 아바타 칸", () => {
  it("배경 칸이 폭을 다 채우고, 캐릭터는 찌그러지지 않게 가운데 정사각형에 선다", () => {
    const { container, getByTestId } = render(<AvatarHeaderWidget size={120} />);
    const bg = container.querySelector('img[alt="background"]');
    expect(bg.parentElement.style.width).toBe("100%");
    const fig = getByTestId("avatar-figure");
    expect([fig.style.width, fig.style.height]).toEqual(["120px", "120px"]);
    expect(fig.contains(bg)).toBe(false);
    // 쌓임 맥락이 생기면 효과의 mix-blend-mode 가 배경과 안 섞인다
    expect([fig.style.transform, fig.style.zIndex]).toEqual(["", ""]);
  });

  it("다른 화면(상점·목록)의 아바타는 그대로 정사각형이다", () => {
    const { container, queryByTestId } = render(<Avatar size={80} />);
    expect(container.firstChild.style.width).toBe("80px");
    expect(queryByTestId("avatar-figure")).toBeNull();
  });
});
