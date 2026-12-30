// 한 학급에 부동산 추천 세팅을 적용한다(2026-12-30 사용자 결정: 1,200만 · 주 10% · 2채 · 금요일 · 살던 학생 우선 7일).
//   node scripts/ops/real-estate-preset-2026-12-30.mjs <학급코드>          미리 보기(쓰지 않음)
//   node scripts/ops/real-estate-preset-2026-12-30.mjs <학급코드> --apply  백업 후 적용
// 멈춰 있던 월세를 다시 켜려고 세입자 있는 집의 lastRentPayment 를 7일 전으로 둔다 → 다음 월세날부터 한 주치만 걷힌다(밀린 몇 달 치는 안 걷음).
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { authHeaders, firestoreBase } from "./_firestore-rest.mjs";
const [code, flag] = process.argv.slice(2); if (!code) { console.error("학급코드가 필요하다"); process.exit(2); }
const B = firestoreBase(), h = await authHeaders(), name = (p) => `${B.split("/v1/")[1]}/classes/${code}/${p}`;
const get = async (p) => { const r = await fetch(`${B}/classes/${code}/${p}`, { headers: h }); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 200)); return j; };
const docs = (await get("realEstateProperties?pageSize=300")).documents || [], settings = await get("realEstateSettings/settingsDoc");
const I = (n) => ({ integerValue: String(n) }), T = (ms) => ({ timestampValue: new Date(ms).toISOString() }), now = Date.now();
const rented = (d) => d.fields.tenantId?.stringValue && d.fields.tenantId.stringValue !== d.fields.owner?.stringValue;
const writes = docs.map((d) => {
  const fields = { price: I(12000000), rent: I(1200000), updatedAt: T(now), ...(rented(d) ? { lastRentPayment: T(now - 7 * 864e5) } : {}) };
  return { update: { name: d.name, fields }, updateMask: { fieldPaths: Object.keys(fields) }, currentDocument: { updateTime: d.updateTime } }; // 그 사이 누가 고쳤으면 실패
});
const sf = { basePrice: I(12000000), rentPercentage: I(10), maxOwned: I(2), rentDay: I(5), tenantFirstUntil: T(now + 7 * 864e5), updatedAt: T(now) };
writes.push({ update: { name: name("realEstateSettings/settingsDoc"), fields: sf }, updateMask: { fieldPaths: Object.keys(sf) }, currentDocument: { updateTime: settings.updateTime } });
console.log({ 매물: docs.length, 월세낼집: docs.filter(rented).length, 옛값: [settings.fields.basePrice, settings.fields.rentPercentage] });
if (flag !== "--apply") { console.log("미리 보기 — 쓰지 않았다"); process.exit(0); }
const dir = `${homedir()}/alchan-backups`; mkdirSync(dir, { recursive: true }); const file = `${dir}/real-estate-before-${new Date(now).toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify({ settings, docs })); console.log("백업", file);
const r = await fetch(`${B}:commit`, { method: "POST", headers: h, body: JSON.stringify({ writes }) }); if (!r.ok) throw new Error((await r.text()).slice(0, 400)); // 한 번에 전부 아니면 전무
console.log("적용", writes.length, "건");
