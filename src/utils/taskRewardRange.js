// 할일 보상 뽑기의 최솟값 — 화면 안내용.
//   정본은 서버 표(functions/index.js TASK_REWARD_TABLES)다. 화면은 서버 코드를 못 불러오니 최솟값만 두고,
//   두 값이 같은지는 시험(src/test/utils/taskRewardRange.test.js)이 견준다.
//   ⚠️ 평균이나 나올 금액은 적지 않는다 — 서버가 뽑기 때문에 약속이 된다.
import { formatKoreanShort } from "./numberFormatter";

export const TASK_REWARD_MIN = { cash: 1000, coupon: 1 };

const cashText = (n) => (n >= 1000 && n < 10000 && n % 1000 === 0 ? `${n / 1000}천` : formatKoreanShort(n));

export const TASK_REWARD_HINT = `끝내면 보상 뽑기 · 현금 ${cashText(TASK_REWARD_MIN.cash)}부터 또는 쿠폰 ${TASK_REWARD_MIN.coupon}장부터`;
export const TASK_CONFIRM_HINT = "선생님 확인 뒤 들어와요";
