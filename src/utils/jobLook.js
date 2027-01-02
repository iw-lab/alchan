// 직업 이름의 낱말로 고르는 그림과 색 — 잔액 카드·직업 고르기·할일 묶음이 같은 것을 쓴다.
//   직업 문서에는 그림이 없다(선생님이 이름만 적는다). 낱말 표에 없으면 서류 가방 + 이름으로 고른 색.
import {
  Banknote, BookOpen, Briefcase, Camera, ClipboardList, Crown, DoorOpen, Droplets, Gavel, HeartPulse, Landmark, Leaf, Lightbulb,
  Mail, Megaphone, Monitor, Music, Newspaper, Palette, Recycle, ReceiptText, Scale, Shield, Sparkles, Store, Trophy, Users, Utensils,
} from "lucide-react";

const LOOKS = [
  [/대통령/, Crown, "amber"], [/국무총리|부통령/, Landmark, "indigo"], [/국회|의원/, Users, "sky"], [/판사|재판/, Gavel, "violet"], [/검사|변호|법/, Scale, "violet"],
  [/경찰|보안|안전|지킴/, Shield, "sky"], [/국세|세무|세금/, ReceiptText, "green"], [/은행|금융|회계/, Banknote, "green"], [/상점|가게|매점|판매|경매/, Store, "amber"],
  [/급식|배식|우유|식당/, Utensils, "amber"], [/분리|재활용|쓰레기/, Recycle, "green"], [/청소|칠판|닦|쓸|정리|환경/, Sparkles, "sky"], [/화분|식물|식목|텃밭/, Leaf, "green"],
  [/도서|사서|독서|책/, BookOpen, "violet"], [/음악|디제이|DJ/i, Music, "pink"], [/방송|안내|홍보/, Megaphone, "pink"], [/기자|신문/, Newspaper, "slate"], [/사진|영상|촬영/, Camera, "pink"],
  [/미술|디자인|그림|게시/, Palette, "pink"], [/컴퓨터|기기|전자|태블릿/, Monitor, "sky"], [/전기|전등|에너지|불/, Lightbulb, "amber"], [/체육|운동/, Trophy, "amber"],
  [/보건|간호|의사|건강/, HeartPulse, "pink"], [/우편|배달|심부름|전달/, Mail, "sky"], [/출석|기록|서기|검사원|통계/, ClipboardList, "indigo"], [/문|창문/, DoorOpen, "indigo"], [/물/, Droplets, "sky"],
];
const TONES = ["indigo", "green", "sky", "amber", "pink", "violet"];

/** @returns {{Icon: import("react").ComponentType<any>, tone: string}} */
export function jobLook(title = "") {
  const name = String(title);
  const hit = LOOKS.find(([re]) => re.test(name));
  if (hit) return { Icon: hit[1], tone: hit[2] };
  let sum = 0;
  for (const ch of name) sum += ch.codePointAt(0);
  return { Icon: Briefcase, tone: TONES[sum % TONES.length] };
}

/** 하는 일 한 줄 — 설명 → 할일 이름 둘까지 → 선생님께 물어보기 */
export function jobDuty(job) {
  const desc = [job?.description, job?.howToSelect].map((t) => String(t || "").trim()).filter(Boolean).join(" ");
  if (desc) return desc;
  const tasks = (Array.isArray(job?.tasks) ? job.tasks : []).map((t) => String(t?.name || "").trim()).filter(Boolean).slice(0, 2);
  return tasks.length ? `하는 일: ${tasks.join(", ")}` : "하는 일은 선생님께 물어보세요";
}
export const hasJobText = (job) => !!(String(job?.description || "").trim() || String(job?.howToSelect || "").trim());

/** 띄어쓰기만 다른 같은 이름의 직업 묶음 — 선생님에게 알려 주기만 한다(저절로 합치지 않는다) */
export function similarJobTitles(jobs) {
  const by = new Map();
  for (const j of Array.isArray(jobs) ? jobs : []) {
    const key = String(j?.title || "").replace(/\s+/g, "");
    if (key) by.set(key, [...(by.get(key) || []), j.title]);
  }
  return [...by.values()].filter((list) => list.length > 1);
}
