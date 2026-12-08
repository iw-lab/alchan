/**
 * 세금정산표 사진 판독 — Claude(Anthropic API) 쪽(2026-12-08 사용자 «제미나이 말고 클로드로 바꿔»).
 *
 * 키는 Secret Manager `ANTHROPIC_API_KEY` 의 최신 버전을 «부를 때» 읽는다(재배포 없이 키를 넣고 바꿀 수 있게).
 *   키가 없거나·틀렸거나·Claude 가 실패하면 null/throw → taxSettlementService 가 Gemini 로 넘어간다(판독이 멈추지 않게).
 *   키 넣기(사람만): `firebase functions:secrets:set ANTHROPIC_API_KEY --project inconomysu-class`
 *     — 이 시크릿은 함수에 묶지 않았다(defineSecret 아님). 재배포를 물으면 «아니오»: 로컬엔 functions/.env 가 없어 환경변수가 날아간다.
 * 사진은 저장하지 않는다 — 요청 한 번에 보내고 끝.
 */
// SDK 는 판독할 때만 불러온다 — index.js 가 이 파일을 싣는 함수 118개 모두의 콜드 스타트에 얹히지 않게.

const CLAUDE_MODEL = process.env.TAX_SHEET_CLAUDE_MODEL || "claude-haiku-5-5";
const SECRET_NAME = "ANTHROPIC_API_KEY";
const KEY_TTL_MS = 10 * 60e3; // 키가 있으면 10분 동안 다시 안 읽는다
const NO_KEY_TTL_MS = 60e3; // 없으면 1분 뒤 다시 본다 — 키를 넣은 직후 바로 Claude 로 가게
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // Claude 이미지 한 장 상한(넘으면 Gemini 로)
const KEY_LOOKUP_MS = 5000; // 금고가 멈춰도 판독 예산을 먹지 않게 — 넘으면 «키 없음»으로 Gemini

let keyCache = { at: 0, key: null };

/** Gemini 식 스키마(대문자 type) → Claude 구조화 출력 스키마(소문자 type · 모든 object 에 additionalProperties:false). */
const LITERAL_KEYS = new Set(["enum", "required", "const", "default", "description", "format"]);
function toClaudeSchema(node) {
  if (Array.isArray(node)) return node.map(toClaudeSchema);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "type" && typeof v === "string") out.type = v.toLowerCase();
    else if (k === "properties") out.properties = Object.fromEntries(Object.entries(v).map(([p, s]) => [p, toClaudeSchema(s)]));
    else if (LITERAL_KEYS.has(k)) out[k] = v;
    else out[k] = toClaudeSchema(v); // items·anyOf·allOf·$defs 안쪽도 같은 규칙으로
  }
  if (out.type === "object") out.additionalProperties = false;
  return out;
}

/** Secret Manager 최신 버전. 없으면(버전 0개·권한 없음·형식 틀림) null. */
async function readSecret(project, accessToken) {
  const token = await accessToken();
  const r = await fetch(
    `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${SECRET_NAME}/versions/latest:access`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(KEY_LOOKUP_MS) },
  );
  if (!r.ok) return null;
  const v = Buffer.from((await r.json())?.payload?.data || "", "base64").toString("utf8").trim();
  return v.startsWith("sk-ant-") ? v : null;
}

async function anthropicKey(project, accessToken, now = Date.now(), lookupMs = KEY_LOOKUP_MS) {
  const ttl = keyCache.key ? KEY_TTL_MS : NO_KEY_TTL_MS;
  if (keyCache.at && now - keyCache.at < ttl) return keyCache.key;
  let key = null;
  let timer;
  try {
    // 토큰 발급·금고 응답 어디서 멈춰도 lookupMs 안에 끝낸다(교차검증 2026-12-08)
    key = await Promise.race([
      readSecret(project, accessToken),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), lookupMs); }),
    ]);
  } catch (_) {
    key = null; // 금고가 안 닿으면 Gemini 로 — 판독은 계속된다
  } finally {
    clearTimeout(timer);
  }
  // 늦게 끝난 옛 조회가 더 새 조회의 결과를 덮지 않게(교차검증 2026-12-08: 옛 404 가 새 키를 null 로 덮음)
  if (keyCache.at > now) return keyCache.key;
  // eslint-disable-next-line require-atomic-updates
  keyCache = { at: now, key };
  return key;
}

/** 오류 문구에 섞인 키를 가린다(로그용). */
const redactKey = (s) => String(s).replace(/sk-ant-[A-Za-z0-9_-]+/g, "sk-ant-***");

function resetKeyCache() {
  keyCache = { at: 0, key: null };
}

/**
 * 사진 한 장 → 판독 JSON. 실패는 던진다(부르는 쪽이 Gemini 로 넘김).
 * @returns {{ data: object, usage: object, seconds: number }}
 */
async function askClaude({ apiKey, imageBase64, mimeType, prompt, schema, timeoutMs, client }) {
  const pad = imageBase64.endsWith("==") ? 2 : imageBase64.endsWith("=") ? 1 : 0;
  if (Math.floor((imageBase64.length * 3) / 4) - pad > MAX_IMAGE_BYTES) {
    throw new Error("사진이 Claude 한도(5MB)를 넘음");
  }
  // 재시도 대신 Gemini 로 넘긴다(시간 예산)
  const Anthropic = client ? null : require("@anthropic-ai/sdk");
  const anthropic = client || new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });
  const t0 = Date.now();
  // SDK timeout 은 응답 머리까지만 잰다 — 스트림 전체를 timeoutMs 안에 끊으려고 신호를 따로 건다(교차검증 2026-12-08)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let msg;
  try {
    // 긴 출력(표 21줄 ≈ 5k 토큰)이라 스트리밍으로 받고 끝에서 한 번에 모은다.
    msg = await anthropic.messages.stream({
      model: CLAUDE_MODEL,
      max_tokens: 20000, // 60줄 상한 + 여유 — 되풀이 폭주를 끊는다(Gemini 쪽과 같은 값)
      output_config: {
        effort: "low", // 손글씨 칸 읽기 = 추론이 아니라 옮겨 적기. 생각을 짧게 해 시간·비용을 줄인다
        format: { type: "json_schema", schema: toClaudeSchema(schema) },
      },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mimeType, data: imageBase64 } },
          { type: "text", text: prompt },
        ],
      }],
    }, { signal: ctrl.signal }).finalMessage();
  } finally {
    clearTimeout(timer);
  }
  const seconds = Math.round((Date.now() - t0) / 1000);
  if (msg.stop_reason === "max_tokens") throw new Error("출력 상한 도달(표가 너무 크거나 판독이 되풀이됨)");
  if (msg.stop_reason === "refusal") throw new Error("Claude 가 판독을 거절함");
  const text = (msg.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  return { data: JSON.parse(text), usage: msg.usage || {}, seconds, stop: msg.stop_reason };
}

module.exports = { CLAUDE_MODEL, toClaudeSchema, anthropicKey, resetKeyCache, askClaude, redactKey, MAX_IMAGE_BYTES };
