/**
 * 세금정산표 사진 판독 — Claude 쪽(functions/taxSheetClaude.js) 시험.
 * 키가 없거나 Claude 가 실패하면 Gemini 로 넘어가야 판독이 멈추지 않는다(2026-12-08 «클로드로 바꿔»).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const require = createRequire(import.meta.url);
const C = require("../../../functions/taxSheetClaude.js");
const SERVICE = readFileSync(resolve(process.cwd(), "functions/taxSettlementService.js"), "utf8");

const GEMINI_STYLE = {
  type: "OBJECT",
  properties: {
    rows: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          no: { type: "INTEGER" },
          cells: { type: "ARRAY", items: { type: "OBJECT", properties: { day: { type: "STRING", enum: ["월", "화"] } }, required: ["day"] } },
        },
        required: ["no", "cells"],
      },
    },
  },
  required: ["rows"],
};

const fakeClient = (message, seen = {}) => ({
  messages: {
    stream: (req) => {
      seen.req = req;
      return { finalMessage: async () => message };
    },
  },
});

describe("toClaudeSchema", () => {
  it("⭐ 모든 object 에 additionalProperties:false · type 은 소문자 · enum·required 는 그대로", () => {
    const s = C.toClaudeSchema(GEMINI_STYLE);
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (n.type) expect(n.type).toBe(n.type.toLowerCase());
      if (n.type === "object") expect(n.additionalProperties).toBe(false);
      Object.values(n.properties || {}).forEach(walk);
      if (n.items) walk(n.items);
    };
    walk(s);
    expect(s.properties.rows.items.properties.cells.items.properties.day.enum).toEqual(["월", "화"]);
    expect(s.properties.rows.items.required).toEqual(["no", "cells"]);
    expect(GEMINI_STYLE.type).toBe("OBJECT"); // 원본은 안 바뀐다(Gemini 가 계속 쓴다)
  });

  it("⭐ 실제 판독 스키마도 Claude 규칙을 지킨다", () => {
    // taxSettlementService 의 SCHEMA 를 그대로 바꿔 넣는지 — 따로 적은 사본이 아니어야 두 모델이 같은 모양을 낸다
    expect(SERVICE).toMatch(/prompt: PROMPT, schema: SCHEMA/);
  });
});

describe("askClaude", () => {
  const ok = { stop_reason: "end_turn", content: [{ type: "text", text: '{"rows":[{"no":1,"cells":[]}]}' }], usage: { input_tokens: 3000, output_tokens: 900 } };

  it("⭐ 사진·지시문·구조화 출력으로 묻고 JSON 을 돌려준다", async () => {
    const seen = {};
    const r = await C.askClaude({ imageBase64: "A".repeat(2000), mimeType: "image/jpeg", prompt: "읽어라", schema: GEMINI_STYLE, timeoutMs: 1000, client: fakeClient(ok, seen) });
    expect(r.data).toEqual({ rows: [{ no: 1, cells: [] }] });
    expect(seen.req.model).toBe(C.CLAUDE_MODEL);
    expect(seen.req.output_config.format.type).toBe("json_schema");
    expect(seen.req.output_config.format.schema.additionalProperties).toBe(false);
    const [img, txt] = seen.req.messages[0].content;
    expect(img).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "A".repeat(2000) } });
    expect(txt).toEqual({ type: "text", text: "읽어라" });
  });

  it("⭐ 출력 상한·거절은 던진다(부르는 쪽이 Gemini 로 넘긴다)", async () => {
    const base = { imageBase64: "A".repeat(2000), mimeType: "image/jpeg", prompt: "p", schema: GEMINI_STYLE, timeoutMs: 1000 };
    await expect(C.askClaude({ ...base, client: fakeClient({ ...ok, stop_reason: "max_tokens" }) })).rejects.toThrow(/출력 상한/);
    await expect(C.askClaude({ ...base, client: fakeClient({ ...ok, stop_reason: "refusal" }) })).rejects.toThrow(/거절/);
  });

  it("⭐ 5MB 넘는 사진은 Claude 에 보내지 않는다", async () => {
    const seen = {};
    const big = "A".repeat(Math.ceil((C.MAX_IMAGE_BYTES + 10) * 4 / 3));
    await expect(C.askClaude({ imageBase64: big, mimeType: "image/jpeg", prompt: "p", schema: GEMINI_STYLE, timeoutMs: 1000, client: fakeClient(ok, seen) })).rejects.toThrow(/5MB/);
    expect(seen.req).toBeUndefined();
  });
});

describe("anthropicKey — Secret Manager 최신 버전", () => {
  const token = async () => "t";
  const secretResp = (v) => ({ ok: true, json: async () => ({ payload: { data: Buffer.from(v).toString("base64") } }) });
  beforeEach(() => C.resetKeyCache());
  afterEach(() => vi.unstubAllGlobals());

  it("⭐ 키가 없으면(버전 0개 = 404) null → Gemini", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));
    expect(await C.anthropicKey("p", token, 1e6)).toBeNull();
  });

  it("⭐ 키 모양이 아니면 null (빈 값·자리표시)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => secretResp("unset")));
    expect(await C.anthropicKey("p", token, 1e6)).toBeNull();
  });

  it("⭐ 키가 있으면 10분 캐시, 없으면 1분 뒤 다시 본다(넣자마자 Claude 로)", async () => {
    const f = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.stubGlobal("fetch", f);
    await C.anthropicKey("p", token, 1e6);
    await C.anthropicKey("p", token, 1e6 + 30e3);
    expect(f).toHaveBeenCalledTimes(1);
    f.mockImplementation(async () => secretResp("sk-ant-api03-xyz\n"));
    expect(await C.anthropicKey("p", token, 1e6 + 61e3)).toBe("sk-ant-api03-xyz");
    await C.anthropicKey("p", token, 1e6 + 61e3 + 9 * 60e3);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("⭐ 금고 요청이 터져도 던지지 않고 null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network"); }));
    expect(await C.anthropicKey("p", token, 1e6)).toBeNull();
  });
});

describe("교차검증 2026-12-08 지적 막기", () => {
  const token = async () => "t";
  beforeEach(() => C.resetKeyCache());
  afterEach(() => vi.unstubAllGlobals());

  it("⭐ anyOf 안쪽 대문자 type 도 바꾼다", () => {
    const s = C.toClaudeSchema({ type: "OBJECT", properties: { v: { anyOf: [{ type: "STRING" }, { type: "OBJECT", properties: {} }] } } });
    expect(s.properties.v.anyOf[0].type).toBe("string");
    expect(s.properties.v.anyOf[1].additionalProperties).toBe(false);
  });

  it("⭐ 금고가 멈춰도 정해진 시간 안에 null 로 끝난다", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const t0 = Date.now();
    expect(await C.anthropicKey("p", token, 1e6, 50)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("⭐ 늦게 끝난 옛 조회(404)가 새로 읽은 키를 null 로 덮지 않는다", async () => {
    let releaseOld;
    const f = vi.fn()
      .mockImplementationOnce(() => new Promise((r) => { releaseOld = () => r({ ok: false, status: 404 }); }))
      .mockImplementationOnce(async () => ({ ok: true, json: async () => ({ payload: { data: Buffer.from("sk-ant-new").toString("base64") } }) }));
    vi.stubGlobal("fetch", f);
    const old = C.anthropicKey("p", token, 1e6);
    await new Promise((r) => setTimeout(r, 0));
    expect(await C.anthropicKey("p", token, 1e6 + 1)).toBe("sk-ant-new");
    releaseOld();
    await old;
    expect(await C.anthropicKey("p", token, 1e6 + 2)).toBe("sk-ant-new");
  });

  it("⭐ 로그에 키가 남지 않는다", () => {
    expect(C.redactKey("401 bad key sk-ant-api03-AbC_d-9 end")).toBe("401 bad key sk-ant-*** end");
    expect(SERVICE).toMatch(/logger\.error\([^\n]*Claude 판독 실패[^\n]*redactKey\(/);
  });

  it("⭐ 정확히 5MB 사진(패딩 포함)은 Claude 로 간다", async () => {
    const b64 = Buffer.alloc(C.MAX_IMAGE_BYTES).toString("base64");
    const r = await C.askClaude({ imageBase64: b64, mimeType: "image/jpeg", prompt: "p", schema: GEMINI_STYLE, timeoutMs: 1000,
      client: fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: "{}" }], usage: {} }) });
    expect(r.data).toEqual({});
  });

  it("⭐ 스트림 전체에 중단 신호를 건다(SDK timeout 은 머리까지만)", async () => {
    let opts;
    const client = { messages: { stream: (_req, o) => { opts = o; return { finalMessage: () => new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(new Error("aborted")))) }; } } };
    await expect(C.askClaude({ imageBase64: "A".repeat(2000), mimeType: "image/jpeg", prompt: "p", schema: GEMINI_STYLE, timeoutMs: 30, client })).rejects.toThrow(/aborted/);
    expect(opts.signal).toBeDefined();
  });

  it("⭐ 판독 예산은 readTaxSheet 진입부터 잰다", () => {
    expect(SERVICE).toMatch(/async \(request\) => \{\n  const startedAt = Date\.now\(\);/);
    expect(SERVICE).toContain("readWithClaudeOrGemini(image, mimeType, classCode, startedAt)");
    expect(SERVICE).toMatch(/Math\.max\(GEMINI_MIN_MS, Math\.min\(GEMINI_WAIT_MS, left\)\)/);
  });
});

describe("readTaxSheet 배선", () => {
  it("⭐ Claude 실패는 Gemini 로 넘어가고, 시간 예산 안에서 끝난다", () => {
    const fn = SERVICE.slice(SERVICE.indexOf("async function readWithClaudeOrGemini"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    expect(body).toMatch(/catch \(e\)[\s\S]*Gemini 로 다시 읽음/);
    const n = (name) => Number(SERVICE.match(new RegExp(`const ${name} = (\\d+)`))[1]);
    expect(n("CLAUDE_WAIT_MS") < n("READ_BUDGET_MS")).toBe(true);
    expect(n("READ_BUDGET_MS")).toBeLessThan(240000); // readTaxSheet timeoutSeconds: 240
    expect(SERVICE).toMatch(/onCall\(\{ region: "asia-northeast3", timeoutSeconds: 240/);
    expect(SERVICE).toContain("return { rows, sheetHash, model: usedModel, applied }");
  });
});

describe("개인정보 처리방침", () => {
  it("⭐ 판독 업체(Anthropic·Google Gemini)를 위탁·국외 이전에 적는다 — 업체를 바꾸면 방침도 같이", () => {
    const policy = readFileSync(resolve(process.cwd(), "src/pages/legal/PrivacyPolicy.js"), "utf8");
    expect(policy).toContain("Anthropic, PBC (미국)");
    expect(policy).toMatch(/Google LLC \(미국, Gemini\)/);
    expect(policy).toContain("세금정산표 사진 판독");
  });
});
