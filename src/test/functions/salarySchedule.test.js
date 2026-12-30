/**
 * 자동 주급 지급 시각 — 크론과 화면 문구가 **같은 말을 하는지** 지킨다.
 *
 * 이 프로젝트는 같은 함정을 이미 밟았다: 주식 스케줄러 주기를 15분→20분으로 바꾸고
 * "15분마다 자동으로 갱신됩니다" 문구를 그대로 둬서, 화면이 사실과 다른 말을 했다.
 * 주급은 돈이 실제로 나가는 시각이라 어긋나면 더 나쁘다 — 선생님이 8시 30분에 안 들어온다.
 *
 * ⚠️ 시각을 바꿀 때 고쳐야 할 곳이 둘이다(둘 다 안 고치면 이 테스트가 잡는다):
 *   ① functions/scheduleTickPlan.js (2026-12-08부터 주간 경제는 hourlySchedulerV2 "0,30 * * * *" 의 :30 틱)
 *   ② src/components/modals/AdminSettingsModal.js 의 안내 문구 3곳
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { describe, it, expect } from "vitest";

const require = createRequire(import.meta.url);
const { scheduleTickPlan } = require("../../../functions/scheduleTickPlan.js");
const at = (kstIso) => scheduleTickPlan(new Date(`${kstIso}+09:00`).getTime());

const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");

const SCHEDULER = read("functions/scheduler-http.js");
const ADMIN_UI = read("src/components/modals/AdminSettingsModal.js");

describe("자동 주급 지급 시각", () => {
  it("⭐ 매시간 job 이 KST 기준 정각·30분에 돈다", () => {
    expect(SCHEDULER).toContain('schedule: "0,30 * * * *"');
    expect(SCHEDULER).toContain('timeZone: "Asia/Seoul"');
    // 합치기 전 job 이 되살아나면 주급이 두 진입점에서 돈다(잠금이 막지만 의도가 아니다)
    expect(SCHEDULER).not.toMatch(/exports\.weeklyEconomySchedulerV2\s*=/);
    expect(SCHEDULER).not.toMatch(/exports\.dividendSchedulerV2\s*=/);
  });

  it("⭐ 주간 경제는 월·금 08:30 틱에만 (2026-12 실제 달력)", () => {
    expect(at("2026-12-07T08:30:00").weeklyEconomy).toBe(true); // 월
    expect(at("2026-12-11T08:30:05").weeklyEconomy).toBe(true); // 금
    expect(at("2026-12-11T08:31:40").weeklyEconomy).toBe(true); // 늦게 깨어나도
    expect(at("2026-12-08T08:30:00").weeklyEconomy).toBe(false); // 화
    expect(at("2026-12-07T08:00:00").weeklyEconomy).toBe(false); // 정각 틱 아님
    expect(at("2026-12-07T09:30:00").weeklyEconomy).toBe(false);
    expect(at("2026-12-07T08:00:00").halfTick).toBe(false);
  });

  it("⭐ 배당 시도는 옛 크론 0 9 1-7 * 5 와 같은 발사(1~7일 매일 또는 금요일 9시 정각 틱)", () => {
    // 유닉스 크론은 날짜·요일을 둘 다 정하면 «또는»이다 — 실제 지급은 잠금 때문에 매월 1일 09:00 (12/1 화 실측)
    expect(at("2026-12-01T09:00:10").monthlyDividend).toBe(true); // 1일 화 = 실제 지급일
    expect(at("2026-12-03T09:00:00").monthlyDividend).toBe(true); // 3일 목(잠금이 막음)
    expect(at("2026-12-11T09:00:00").monthlyDividend).toBe(true); // 둘째 금(잠금이 막음)
    expect(at("2026-12-10T09:00:00").monthlyDividend).toBe(false); // 10일 목
    expect(at("2026-12-01T09:30:00").monthlyDividend).toBe(false); // :30 틱
    expect(at("2026-12-01T10:00:00").monthlyDividend).toBe(false);
  });

  it("⭐ 옛 크론 발사 집합과 1년치 전수 일치", () => {
    const start = new Date("2027-01-01T00:00:00+09:00").getTime();
    for (let t = start; t < start + 365 * 86400e3; t += 30 * 60e3) {
      const k = new Date(t + 9 * 3600e3);
      const m = k.getUTCMinutes(), h = k.getUTCHours(), d = k.getUTCDay(), dt = k.getUTCDate();
      const oldDividend = m === 0 && h === 9 && (dt <= 7 || d === 5); // "0 9 1-7 * 5" (OR)
      const oldWeekly = m === 30 && h === 8 && (d === 1 || d === 5); // "30 8 * * 1,5"
      const p = scheduleTickPlan(t);
      expect(p.monthlyDividend, k.toISOString()).toBe(oldDividend);
      expect(p.weeklyEconomy, k.toISOString()).toBe(oldWeekly);
    }
  });

  it("⭐ 월세 틱은 금요일 빼고 매일 08:30 한 번(금요일은 주간 경제가 세금 다음에 걷는다)", () => {
    const days = ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];
    expect(days.map((d) => at(`${d}T08:30:00`).rentTick)).toEqual([true, true, true, true, true, false, true]);
    expect(at("2027-01-05T08:00:00").rentTick).toBe(false); expect(at("2027-01-05T09:30:00").rentTick).toBe(false);
  });

  it("⭐ 한 해 모든 30분 틱 — 주간 경제 주 2회, 배당 시도 횟수", () => {
    let weekly = 0, dividend = 0;
    const start = new Date("2027-01-01T00:00:00+09:00").getTime();
    for (let t = start; t < start + 365 * 86400e3; t += 30 * 60e3) {
      const p = scheduleTickPlan(t);
      if (p.weeklyEconomy) weekly++;
      if (p.monthlyDividend) dividend++;
      expect(p.weeklyEconomy && p.monthlyDividend).toBe(false);
    }
    expect(dividend).toBe(12 * 7 + 53 - 12); // 1~7일 매일 84 + 금요일 53 − 겹침(1~7일 금요일 12)
    expect(weekly).toBe(52 + 53); // 2027: 월 52번 · 금 53번
  });

  it("⭐ timeZone 을 UTC 로 되돌리면서 요일을 안 당기는 실수를 막는다", () => {
    // UTC 표기로 돌아갔다면 KST 08:30 은 '전날' 23:30 이라 요일이 0,4 여야 한다.
    // 요일이 1,5 인 채 UTC 로 바뀌면 지급이 통째로 하루 밀린다.
    const utcMode = /timeZone:\s*"UTC"/.test(SCHEDULER);
    if (utcMode) {
      expect(SCHEDULER, "UTC 표기라면 요일은 0,4(일·목 23:30)여야 한다").toContain(
        '"30 23 * * 0,4"',
      );
    }
  });

  it("⭐ 화면 안내 문구가 크론과 같은 시각을 말한다", () => {
    // 문구가 3곳이라 한 곳만 고치는 사고가 난다 — 전부 새 시각인지 본다.
    const stale = ADMIN_UI.match(/월요일 오전 9시/g) || [];
    expect(stale, "옛 '월요일 오전 9시' 문구가 남아 있다").toHaveLength(0);

    const fresh = ADMIN_UI.match(/월요일 오전 8시 30분/g) || [];
    expect(fresh.length, "안내 문구 3곳이 모두 갱신돼야 한다").toBe(3);
  });

  it("⭐ 판정은 «예약 시각» 기준 — 늦게 뜬 08:30 틱이 09:00 틱으로 갈리지 않는다", () => {
    // 늦게 시작해도 scheduleTime 은 08:30 이라 주간 경제를 한다(Date.now() 였다면 09:05 = 정각 틱)
    const sched = Date.parse("2026-12-11T08:30:00+09:00");
    expect(scheduleTickPlan(sched).weeklyEconomy).toBe(true);
    expect(SCHEDULER).toMatch(/const firedAtMs = Date\.parse\(event\?\.scheduleTime\) \|\| Date\.now\(\)/);
    expect(SCHEDULER).toContain("scheduleTickPlan(firedAtMs)");
    expect(SCHEDULER).toContain("runWeeklyEconomy(firedAtMs)");
    expect(SCHEDULER).not.toContain("scheduleTickPlan(Date.now())");
  });

  it("⭐ 배당 실패가 주말 조기 return 에 삼켜지지 않고, 경제 이벤트와 나란히 돈다", () => {
    const body = SCHEDULER.slice(SCHEDULER.indexOf("exports.hourlySchedulerV2"));
    const handler = body.slice(0, body.indexOf("\n);\n"));
    // 분기 뒤 «시간대 밖이면 return» 이 branchErrors 검사보다 앞서면 주말 09:00 배당 실패가 초록색이 된다
    expect(handler).not.toMatch(/no-op: 빠른 종료/);
    const dividendStart = handler.indexOf("runMonthlyDividends()");
    const economy = handler.indexOf("runEconomicEventsForAllClasses()");
    const collect = handler.indexOf("await dividendRun");
    const rethrow = handler.indexOf("if (branchErrors.length > 0)");
    expect(dividendStart).toBeGreaterThan(0);
    expect(dividendStart).toBeLessThan(economy); // 먼저 띄우고
    expect(collect).toBeGreaterThan(economy); // 경제 이벤트 뒤에 모으고
    expect(rethrow).toBeGreaterThan(collect); // 모은 뒤 던진다
    // 금요일 징수: 잠금 트랜잭션이 터져도 다음 작업(월세·물가)은 돈다
    expect(SCHEDULER).toMatch(/catch \(lockError\)[\s\S]{0,300}continue;/);
  });

  it("본문 요일 판정은 실제 시각 기준이라 timeZone 설정과 무관하다", () => {
    // kstNow = now + 9h → getUTCDay() 로 KST 요일을 읽는다.
    // 스케줄러 timeZone 을 바꿔도 이 판정은 그대로 맞아야 한다.
    expect(SCHEDULER).toContain("const kstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000)");
    expect(SCHEDULER).toContain("const day = kstNow.getUTCDay()");

    const at = (utcIso) => {
      const now = new Date(utcIso);
      return new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCDay();
    };
    // KST 월 08:30 = UTC 일 23:30 → 월(1)로 읽혀야 주급이 나간다
    expect(at("2026-08-16T23:30:00Z")).toBe(1);
    // KST 금 08:30 = UTC 목 23:30 → 금(5)로 읽혀야 재산세·월세가 걷힌다
    expect(at("2026-08-20T23:30:00Z")).toBe(5);
  });
});
