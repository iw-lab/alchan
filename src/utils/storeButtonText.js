// 상점 단추 글 — «잔액 부족» 대신 학생이 «왜 못 사는지 / 무엇을 하면 되는지»를 알게 한다(spec 1-4).
//   새 학생은 돈이 0이라 모든 단추가 «잔액 부족»이었다. 직업이 없으면 직업부터, 주급이 오면 살 수
//   있으면 그렇다고, 그 밖에는 «모으는 중». 아이템 상점·아바타 상점이 이 함수 하나를 함께 쓴다.
//   순수 함수 — 읽기·쓰기 없음. 신청 중 여부(pendingJob)는 부르는 쪽이 직업 없는 학생일 때만 읽어 넘긴다.

export const PICK_JOB_PATH = "/dashboard/tasks?pickJob=1";

export const STORE_TEXT = {
  soldOut: "품절",
  buy: "구매하기",
  loan: "빌린 돈으로는 살 수 없어요",
  pickJob: "직업부터 시작해요",
  afterPayday: "주급 받으면 살 수 있어요",
  saving: "모으는 중",
  paydayHint: "주급은 월요일에 들어와요. 갖고 싶은 물건을 미리 골라 보세요.",
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const state = (kind, action, enabled, shortfall = 0) => ({
  kind,
  text: STORE_TEXT[kind === "unknown" ? "buy" : kind],
  action,
  enabled,
  shortfall: Math.max(0, shortfall),
});

/**
 * @param {object} p
 * @param {number} p.price 이번에 낼 돈(개수를 곱한 값)
 * @param {boolean} [p.soldOut]
 * @param {number|null|undefined} p.cash 가진 현금. undefined·null = 아직 모름
 * @param {number} [p.loanBalance] 갚지 않은 대출금 — 상점에서는 이만큼 못 쓴다
 * @param {boolean} [p.isTeacher] 선생님이면 직업·주급 안내를 하지 않는다
 * @param {boolean} [p.hasJob] utils/jobPermissions.getEffectiveJobIds(userDoc).length > 0
 * @param {boolean|null} [p.pendingJob] 직업 신청 중인가. null = 모름(못 읽음·안 읽음)
 * @param {number} [p.lastNetSalary] userDoc.lastNetSalary(지난 주급, 세후)
 * @returns {{kind:string,text:string,action:"buy"|"pickJob"|"none",enabled:boolean,shortfall:number}}
 */
export const storeButtonState = ({
  price,
  soldOut = false,
  cash,
  loanBalance = 0,
  isTeacher = false,
  hasJob = true,
  pendingJob = null,
  lastNetSalary = 0,
} = {}) => {
  if (soldOut) return state("soldOut", "none", false);
  if (cash === undefined || cash === null) return state("unknown", "none", false);

  const total = Math.max(0, num(price));
  const rawCash = num(cash);
  const loan = Math.max(0, num(loanBalance));
  const spendable = Math.max(0, rawCash - loan);
  const shortfall = total - spendable;

  if (shortfall <= 0) return state("buy", "buy", true);

  // 현금으로는 되는데 그 안에 빌린 돈이 섞여 있어 못 사는 경우
  if (loan > 0 && rawCash >= total) return state("loan", "none", false, shortfall);

  if (!isTeacher) {
    if (!hasJob) {
      if (pendingJob === false) return state("pickJob", "pickJob", true, shortfall);
      // 신청 여부를 모르면 «신청 안 함»으로 단정하지 않는다
      if (pendingJob !== true) return state("saving", "none", false, shortfall);
    }
    const salary = num(lastNetSalary);
    if (salary > 0 && spendable + salary >= total) {
      return state("afterPayday", "none", false, shortfall);
    }
  }
  return state("saving", "none", false, shortfall);
};

/** 살 수 있는 물건이 하나도 없는가 — 현금을 모르는 단추가 섞이면 단정하지 않는다 */
export const noneAffordable = (states) =>
  Array.isArray(states) &&
  states.length > 0 &&
  states.every((s) => s && s.kind !== "buy" && s.kind !== "unknown");
