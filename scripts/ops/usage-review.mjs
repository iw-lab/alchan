// scripts/ops/usage-review.mjs — 실사용 집계(읽기 전용). 최근 N일 activity_logs 를 종류·학급·날짜로 센다.
//   node scripts/ops/usage-review.mjs [--days 30] [--json]
// 쓰기 없음. 필드 마스크로 type·userId·classCode·timestamp 만 받는다(이름·금액은 안 읽는다).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { firestoreBase, authHeaders } from "./_firestore-rest.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DAYS = Number(arg("--days", 30));
const H = await authHeaders();
// 💰 [읽기 절감 2026-12-22] 한 번 돌릴 때마다 30일치(≈1.1만 문서)를 전부 다시 읽어, 이 도구 혼자 하루 무료 한도의 1/5 을 썼다.
//   지난 날의 기록은 바뀌지 않으므로 날짜별로 로컬에 두고 «오늘» 만 새로 읽는다. 다시 다 읽기 = --no-cache.
const CACHE = process.env.USAGE_REVIEW_CACHE || join(homedir(), ".claude/state/usage/alchan-days");
const NO_CACHE = process.argv.includes("--no-cache");
const KST = 9 * 3600e3, DAY = 86400e3;
const today = Math.floor((Date.now() + KST) / DAY);
const hash = (v) => createHash("sha256").update(v).digest("hex").slice(0, 12); // 학생 아이디 원문은 디스크에 안 남긴다
let docsRead = 0;
async function fetchDay(n) {
  const from = new Date(n * DAY - KST).toISOString(), to = new Date((n + 1) * DAY - KST).toISOString(), got = [];
  for (let offset = 0; ; offset += 5000) {
    const cond = (op, v) => ({ fieldFilter: { field: { fieldPath: "timestamp" }, op, value: { timestampValue: v } } });
    const q = {
      from: [{ collectionId: "activity_logs" }],
      where: { compositeFilter: { op: "AND", filters: [cond("GREATER_THAN_OR_EQUAL", from), cond("LESS_THAN", to)] } },
      orderBy: [{ field: { fieldPath: "timestamp" }, direction: "ASCENDING" }],
      select: { fields: ["type", "userId", "classCode", "timestamp"].map((fieldPath) => ({ fieldPath })) },
      limit: 5000, offset,
    };
    const j = await fetch(`${firestoreBase()}:runQuery`, { method: "POST", headers: H, body: JSON.stringify({ structuredQuery: q }) }).then((r) => r.json());
    if (!Array.isArray(j)) throw new Error("질의 실패: " + JSON.stringify(j).slice(0, 200));
    const docs = j.filter((x) => x.document);
    docsRead += docs.length;
    for (const d of docs) {
      const f = d.document.fields || {};
      got.push({ type: f.type?.stringValue || "?", uid: hash(f.userId?.stringValue || "?"), cls: f.classCode?.stringValue || "?", ts: f.timestamp?.timestampValue });
    }
    if (docs.length < 5000) return got;
  }
}
async function loadDay(n) {
  const file = join(CACHE, new Date(n * DAY).toISOString().slice(0, 10) + ".json");
  if (!NO_CACHE && n < today && existsSync(file)) { try { return JSON.parse(readFileSync(file, "utf8")); } catch { /* 깨진 파일 = 다시 읽는다 */ } }
  const got = await fetchDay(n);
  if (n < today) { mkdirSync(CACHE, { recursive: true, mode: 0o700 }); writeFileSync(file + ".tmp", JSON.stringify(got), { mode: 0o600 }); renameSync(file + ".tmp", file); }
  return got;
}
const wanted = Array.from({ length: DAYS }, (_, i) => today - DAYS + 1 + i), rows = [];
for (let i = 0; i < wanted.length; i += 6) for (const d of await Promise.all(wanted.slice(i, i + 6).map(loadDay))) rows.push(...d);
if (!process.argv.includes("--metrics") && !process.argv.includes("--json")) console.log(`(새로 읽은 문서 ${docsRead}건)`);
const kst = (ts) => new Date(new Date(ts).getTime() + 9 * 3600e3);
const by = (fn) => rows.reduce((m, r) => { const k = fn(r); m[k] = (m[k] || 0) + 1; return m; }, {});
const uniq = (fn, sel) => { const m = {}; for (const r of rows) (m[fn(r)] ||= new Set()).add(sel(r)); return Object.fromEntries(Object.entries(m).map(([k, s]) => [k, s.size])); };
const types = by((r) => r.type), typeUsers = uniq((r) => r.type, (r) => r.uid);
const days = uniq((r) => kst(r.ts).toISOString().slice(0, 10), (r) => r.uid);
const hours = by((r) => String(kst(r.ts).getUTCHours()).padStart(2, "0"));
const classes = by((r) => r.cls), classUsers = uniq((r) => r.cls, (r) => r.uid);
const out = {
  days: DAYS, events: rows.length, users: new Set(rows.map((r) => r.uid)).size,
  types: Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ type: t, n, users: typeUsers[t] })),
  classes: Object.entries(classes).sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ cls: c, n, users: classUsers[c] })),
  dau: days, hours,
};
// --metrics: 전역 usage-review.py 가 받는 납작한 지표(JSON 한 줄). 새 기능(저축 목표·퀴즈)은 원장에 안 남으므로
//   학생 문서에서 그 두 필드만(이름·잔액 없이) 읽어 센다.
if (process.argv.includes("--metrics")) {
  const n = (t) => types[t] || 0, u = (t) => typeUsers[t] || 0;
  const weekdays = Object.entries(days).filter(([d]) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w >= 1 && w <= 5; }).map(([, v]) => v);
  const uq = { from: [{ collectionId: "users" }], select: { fields: [{ fieldPath: "savingsGoal.amount" }, { fieldPath: "econQuiz.day" }] }, limit: 2000 };
  const uj = await fetch(`${firestoreBase()}:runQuery`, { method: "POST", headers: H, body: JSON.stringify({ structuredQuery: uq }) }).then((r) => r.json());
  const weekAgo = new Date(Date.now() + 9 * 3600e3 - 7 * 86400e3).toISOString().slice(0, 10);
  let goalUsers = 0, quizWeekUsers = 0;
  for (const x of Array.isArray(uj) ? uj : []) {
    const f = x.document?.fields || {};
    if (f.savingsGoal?.mapValue?.fields?.amount) goalUsers++;
    const qd = f.econQuiz?.mapValue?.fields?.day?.stringValue;
    if (qd && qd >= weekAgo) quizWeekUsers++;
  }
  console.log(JSON.stringify({
    users: out.users,
    weekday_active_avg: weekdays.length ? Math.round(weekdays.reduce((a, b) => a + b, 0) / weekdays.length) : 0,
    estate_events: n("부동산 구매") + n("realEstateRent"),
    deposit_users: u("예금 가입"),
    loan_users: u("대출 실행"),
    insurance_users: u("보험료 납부"),
    quiz_reward_users: u("퀴즈 상금"),
    parking_users: u("파킹통장 입금"),
    shop_seller_users: u("shop_sale"),
    approvals: n("할일 승인 완료"),
    goal_users: goalUsers,
    quiz_week_users: quizWeekUsers,
  }));
} else if (process.argv.includes("--json")) console.log(JSON.stringify(out));
else {
  console.log(`최근 ${DAYS}일 · 사건 ${out.events} · 사용자 ${out.users}`);
  console.log("\n[종류별] 건수 / 쓴 사람 수"); for (const t of out.types) console.log(`  ${String(t.n).padStart(6)} ${String(t.users).padStart(4)}명  ${t.type}`);
  console.log("\n[학급별]"); for (const c of out.classes) console.log(`  ${String(c.n).padStart(6)} ${String(c.users).padStart(4)}명  ${c.cls}`);
  console.log("\n[날짜별 활동 인원]"); console.log("  " + Object.entries(days).sort().map(([d, n]) => `${d.slice(5)}:${n}`).join(" "));
  console.log("\n[시간대(KST)]"); console.log("  " + Object.entries(hours).sort().map(([h, n]) => `${h}시:${n}`).join(" "));
}
