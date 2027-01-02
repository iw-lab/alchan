/**
 * 서버 글 속 화폐 단위 → 학급 화폐(normalizeCurrencyText). 서버는 학급 화폐 문서를 더 읽지 않으려고
 * 숫자 뒤에 «원»(옛 글) 또는 기본 «알찬»(2027-01-02 할일 승인 글)을 쓴다. 화면이 둘 다 학급 단위로 바꾼다.
 */
import { describe, it, expect, afterEach } from "vitest";
import { formatLawFine, normalizeCurrencyText, setGlobalCurrencyUnit } from "../../utils/numberFormatter";

afterEach(() => setGlobalCurrencyUnit("알찬"));

describe("normalizeCurrencyText", () => {
  it("할일 승인 결과 글(서버 «알찬»)이 학급 화폐로 바뀐다", () => {
    setGlobalCurrencyUnit("별");
    expect(normalizeCurrencyText("하나의 '교실 청소' 승인 완료! 30,000알찬 지급됨.")).toBe("하나의 '교실 청소' 승인 완료! 30,000별 지급됨.");
    expect(normalizeCurrencyText("'교실 청소' 완료! 5,000알찬 지급됨.")).toBe("'교실 청소' 완료! 5,000별 지급됨.");
  });
  it("학급 화폐가 «원»이어도 «알찬» 글을 바꾼다", () => {
    setGlobalCurrencyUnit("원");
    expect(normalizeCurrencyText("승인 완료! 30,000알찬 지급됨.")).toBe("승인 완료! 30,000원 지급됨.");
    expect(normalizeCurrencyText("보상 3만 알찬")).toBe("보상 3만 원");
  });
  it("옛 «원» 글도 그대로 바뀐다 · «원금» 같은 낱말은 안 건드린다", () => {
    setGlobalCurrencyUnit("알찬");
    expect(normalizeCurrencyText("예금 (원금 12,000원)")).toBe("예금 (원금 12,000알찬)");
    setGlobalCurrencyUnit("별");
    expect(normalizeCurrencyText("3만 원 · 알찬반")).toBe("3만 별 · 알찬반");
  });
  it("쿠폰 글과 단위 없는 글은 그대로", () => {
    setGlobalCurrencyUnit("별");
    expect(normalizeCurrencyText("'청소' 완료! 5쿠폰 지급됨.")).toBe("'청소' 완료! 5쿠폰 지급됨.");
    expect(normalizeCurrencyText("확인을 부탁했어요. 선생님이 확인하면 보상이 들어와요.")).toBe("확인을 부탁했어요. 선생님이 확인하면 보상이 들어와요.");
    expect(normalizeCurrencyText("")).toBe("");
  });
});

describe("formatLawFine — 법안 벌금(사람이 적은 글)", () => {
  it("금액 뒤 «원»은 학급 화폐로, 나머지 낱말은 그대로", () => {
    setGlobalCurrencyUnit("별");
    expect(formatLawFine("50만원")).toBe("50만 별");
    expect(formatLawFine("1회 5,000원, 2회 청소")).toBe("1회 5,000별, 2회 청소");
    expect(formatLawFine("1000000")).toBe("1,000,000별");
    expect(formatLawFine("반성문 한 장")).toBe("반성문 한 장");
    expect(formatLawFine("")).toBe("정보 없음");
  });
});
