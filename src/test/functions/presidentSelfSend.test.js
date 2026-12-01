/**
 * 대통령은 «돈 보내기»로 자기 자신에게도 보낼 수 있다(2026-12-01 사용자
 * «대통령이 자기 자신에게 스스로 돈을 보낼 수 있게 해줘»).
 *
 * 열리는 것은 딱 하나 — 교사가 임명한 대통령(byJob)의 **보내기(send)**.
 * 그대로 막히는 것:
 *   · 위임만 받은 학생이 자기에게 보내기(자기 돈을 스스로 찍어낸다)
 *   · 대통령·위임 학생이 자기 돈을 가져오기·없애기(종전과 같음)
 * 교사는 원래 자기 자신을 고를 수 있다(이 판정을 타지 않는다).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isSelfTargetBlocked } from "../../../functions/selfTarget.js";

const ME = "president-uid";

describe("자기 자신 대상 판정", () => {
  it("⭐ 임명된 대통령은 자기에게 보낼 수 있다", () => {
    expect(isSelfTargetBlocked({ isDelegated: true, byJob: true, action: "send", targetId: ME, uid: ME })).toBe(false);
  });

  it("⭐ 위임만 받은 학생은 자기에게 못 보낸다", () => {
    expect(isSelfTargetBlocked({ isDelegated: true, byJob: false, action: "send", targetId: ME, uid: ME })).toBe(true);
  });

  it("⭐ 대통령도 자기 돈 가져오기·없애기는 여전히 막힌다", () => {
    expect(isSelfTargetBlocked({ isDelegated: true, byJob: true, action: "take", targetId: ME, uid: ME })).toBe(true);
  });

  it("남에게 보내는 것은 판정 대상이 아니다", () => {
    for (const byJob of [true, false]) {
      for (const action of ["send", "take"]) {
        expect(isSelfTargetBlocked({ isDelegated: true, byJob, action, targetId: "other", uid: ME })).toBe(false);
      }
    }
  });

  it("교사(위임 아님)는 이 판정에 안 걸린다", () => {
    expect(isSelfTargetBlocked({ isDelegated: false, byJob: false, action: "send", targetId: ME, uid: ME })).toBe(false);
  });

  it("⭐ byJob 이 진짜 true 일 때만 연다 — 빠졌거나 truthy 문자열이면 막는다", () => {
    for (const byJob of [undefined, null, "true", 1]) {
      expect(isSelfTargetBlocked({ isDelegated: true, byJob, action: "send", targetId: ME, uid: ME })).toBe(true);
    }
  });

  it("⭐ action 이 send 가 아니면(빠짐·오타) 막는다", () => {
    for (const action of [undefined, "give", "SEND", ""]) {
      expect(isSelfTargetBlocked({ isDelegated: true, byJob: true, action, targetId: ME, uid: ME })).toBe(true);
    }
  });
});

describe("index.js 배선 — 판정 함수가 맞아도 안 불리면 소용없다", () => {
  const INDEX = readFileSync(resolve(process.cwd(), "functions/index.js"), "utf8");
  const fn = INDEX.slice(
    INDEX.indexOf("exports.adminCashAction = onCall"),
    INDEX.indexOf("exports.requestMusicPayment = onCall"),
  );

  it("⭐ adminCashAction 이 판정 함수로 자기 대상을 거른다", () => {
    expect(fn).toMatch(/isSelfTargetBlocked\(\{[^}]*byJob:\s*power\.byJob[^}]*\}\)\)\s*continue;/);
  });

  it("⭐ 옛 «위임이면 무조건 건너뛰기» 줄이 남아 있지 않다", () => {
    expect(fn).not.toMatch(/if \(isDelegated && targetId === uid\) continue;/);
  });

  it("⭐ 대통령은 자기에게 보내도 교사(국고) 계정 보호·같은 학급 검사를 그대로 탄다", () => {
    const gate = fn.indexOf("isSelfTargetBlocked(");
    expect(gate).toBeGreaterThan(-1);
    expect(fn.indexOf("같은 학급의 학생만 처리할 수 있습니다.")).toBeGreaterThan(gate);
    expect(fn.indexOf("선생님 계정은 처리할 수 없습니다.")).toBeGreaterThan(gate);
  });
});
