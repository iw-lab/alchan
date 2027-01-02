// scripts/e2e/page-head.mjs — 학생 화면 22곳의 제목 줄이 한 벌인지, 폰(360x740)에서 머리띠+알림 줄+제목이 150px 안인지 잰다(2027-01).
//   실행: E2E_BASE=http://127.0.0.1:5199 node scripts/e2e/page-head.mjs
import { chromium } from "@playwright/test"; import { createRequire } from "node:module"; import { loginStudentPage } from "./_login.mjs";
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080"; const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin"); admin.initializeApp({ projectId: "inconomysu-class" });
const T=(await admin.firestore().collection("users").where("isAdmin","==",true).get()).docs.map(d=>d.data()).filter(u=>/^teacher\d+@e2e\.test$/.test(u.email||"")).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0))[0];
const BASE=process.env.E2E_BASE||"http://127.0.0.1:5199"; let bad=0;
const b=await chromium.launch(); const p=await b.newPage({viewport:{width:360,height:740}}); p.setDefaultTimeout(90000); await loginStudentPage(p,BASE,{number:2,classCode:T.classCode,password:"pass2222"});
for(const r of ["/coupon-goal","/my-assets","/my-items","/item-shop","/personal-shop","/group-purchase","/avatar-shop","/banking","/stock-trading","/auction","/real-estate","/organization-chart","/national-assembly","/court","/police","/national-tax","/personal-board","/learning-board/music-request","/learning-board","/learning-sites","/kkamji","/my-profile"]){
 await p.goto(BASE+r); await p.getByTestId("page-head").first().waitFor().catch(()=>{}); await p.waitForTimeout(3500);
 const v=await p.evaluate(()=>{const h=document.querySelector('[data-testid="page-head"]'); if(!h) return null; const r=h.getBoundingClientRect(),n=h.querySelector("h1"); const cash=[...document.querySelectorAll("header .truncate")].filter(e=>e.getClientRects().length).map(e=>e.innerText+(e.scrollWidth>e.clientWidth?"✂":"")); return [Math.round(r.top+scrollY),Math.round(r.bottom+scrollY),Math.round(r.height),n.innerText,getComputedStyle(n).fontSize,n.scrollWidth>n.clientWidth,document.querySelectorAll('[data-testid="page-head"]').length,cash]});
 const good=!!v && v[1]<=150 && v[2]===48 && v[4]==="20px" && !v[5] && v[6]===1 && !v[7].some((t)=>t.includes("✂")); if(!good) bad++;
 console.log(good?"✅":"❌", r, JSON.stringify(v));
}
await b.close(); console.log(bad?`PAGE-HEAD FAIL ${bad}`:"PAGE-HEAD PASS"); process.exit(bad?1:0);
