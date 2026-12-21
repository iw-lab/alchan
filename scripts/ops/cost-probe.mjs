// scripts/ops/cost-probe.mjs — 돈이 나가는 자리의 «사용량» 을 한 번에 잰다(읽기 전용).
// 실행: node scripts/ops/cost-probe.mjs [--days 14]
// 재는 것: Firestore 읽기·쓰기·삭제(일별) · 함수별 실행 횟수 · 예약 작업 수 · Hosting 버전 수·용량 · Artifact Registry 용량 · Storage 용량
import { accessToken } from "./_auth.mjs";
const P = "inconomysu-class", i = process.argv.indexOf("--days"), DAYS = i < 0 ? 14 : +process.argv[i + 1];
const tok = await accessToken(), H = { Authorization: `Bearer ${tok}`, "x-goog-user-project": P };
const get = async (u) => { const r = await fetch(u, { headers: H }); const t = await r.text(); if (!r.ok) return { __err: `${r.status} ${t.slice(0, 160).replace(/\s+/g, " ")}` }; return JSON.parse(t); };
const end = new Date(), start = new Date(end - DAYS * 864e5);
const ts = async (filter, period, reducer, groupBy = [], aligner = "ALIGN_SUM") => {
  const q = new URLSearchParams({ filter, "interval.startTime": start.toISOString(), "interval.endTime": end.toISOString(), "aggregation.alignmentPeriod": `${period}s`, "aggregation.perSeriesAligner": aligner, "aggregation.crossSeriesReducer": reducer });
  for (const g of groupBy) q.append("aggregation.groupByFields", g);
  let out = [], pt = "";
  do { const j = await get(`https://monitoring.googleapis.com/v3/projects/${P}/timeSeries?${q}${pt ? `&pageToken=${pt}` : ""}`); if (j.__err) return j; out.push(...(j.timeSeries || [])); pt = j.nextPageToken; } while (pt);
  return out;
};
const sum = (s) => s.points.reduce((a, p) => a + Number(p.value.int64Value ?? p.value.doubleValue ?? 0), 0);
const out = {};
for (const m of ["read_count", "write_count", "delete_count"]) {
  const s = await ts(`metric.type="firestore.googleapis.com/document/${m}"`, 86400, "REDUCE_SUM");
  if (s.__err) { out[m] = s.__err; continue; }
  const days = (s[0]?.points || []).map((p) => [p.interval.endTime.slice(5, 10), Number(p.value.int64Value)]).reverse();
  out[m] = { total: days.reduce((a, d) => a + d[1], 0), max: Math.max(0, ...days.map((d) => d[1])), days: days.map((d) => `${d[0]}:${d[1]}`).join(" ") };
}
const rt = await ts(`metric.type="firestore.googleapis.com/document/read_count"`, DAYS * 86400, "REDUCE_SUM", ["metric.labels.type"]);
out.read_by_type = rt.__err || Object.fromEntries(rt.map((s) => [s.metric.labels.type, sum(s)]));
const fx = await ts(`metric.type="run.googleapis.com/request_count"`, DAYS * 86400, "REDUCE_SUM", ["resource.labels.service_name"]);
out.fn_calls = fx.__err || Object.fromEntries(fx.map((s) => [s.resource.labels.service_name, sum(s)]).sort((a, b) => b[1] - a[1]));
const bt = await ts(`metric.type="run.googleapis.com/container/billable_instance_time"`, DAYS * 86400, "REDUCE_SUM", ["resource.labels.service_name"]);
out.fn_billable_sec = bt.__err || Object.fromEntries(bt.map((s) => [s.resource.labels.service_name, Math.round(sum(s))]).sort((a, b) => b[1] - a[1]).slice(0, 15));
const eg = await ts(`metric.type="firebasehosting.googleapis.com/network/sent_bytes_count"`, DAYS * 86400, "REDUCE_SUM");
out.hosting_sent_MB = eg.__err || Math.round((eg[0] ? sum(eg[0]) : 0) / 1e6);
for (const loc of ["asia-northeast3", "us-central1"]) { const j = await get(`https://cloudscheduler.googleapis.com/v1/projects/${P}/locations/${loc}/jobs`); out[`scheduler_${loc}`] = j.__err || (j.jobs || []).map((x) => `${x.name.split("/").pop()} [${x.schedule}] ${x.state}`); }
const sites = await get(`https://firebasehosting.googleapis.com/v1beta1/projects/${P}/sites`);
out.hosting = {};
for (const s of sites.sites || []) { const id = s.name.split("/").pop(); let n = 0, bytes = 0, pt = ""; do { const j = await get(`https://firebasehosting.googleapis.com/v1beta1/sites/${id}/versions?pageSize=100${pt ? `&pageToken=${pt}` : ""}`); if (j.__err) { out.hosting[id] = j.__err; break; } for (const v of j.versions || []) { if (v.status !== "FINALIZED") continue; n++; bytes += Number(v.versionBytes || 0); } /* 지워진·만료된 판은 목록에 남아도 용량이 아니다 */ pt = j.nextPageToken; } while (pt); const c = await get(`https://firebasehosting.googleapis.com/v1beta1/sites/${id}/config`); out.hosting[id] ||= { versions: n, MB: Math.round(bytes / 1e6), maxVersions: c.maxVersions }; }
for (const loc of ["asia-northeast3", "us-central1"]) { const j = await get(`https://artifactregistry.googleapis.com/v1/projects/${P}/locations/${loc}/repositories`); const full = j.__err ? [] : await Promise.all((j.repositories || []).map((r) => get(`https://artifactregistry.googleapis.com/v1/${r.name}`))); /* 목록 응답에는 정리 규칙이 안 실린다 */ out[`artifacts_${loc}`] = j.__err || full.map((r) => `${r.name.split("/").pop()} ${Math.round(Number(r.sizeBytes || 0) / 1e6)}MB 정리규칙=${Object.values(r.cleanupPolicies || {}).map((c) => `${c.action}${c.condition?.olderThan ? ":" + c.condition.olderThan : ""}${c.mostRecentVersions ? ":keep" + c.mostRecentVersions.keepCount : ""}`).join(",") || "없음"}`); }
const sb = await ts(`metric.type="storage.googleapis.com/storage/total_bytes"`, 86400, "REDUCE_MEAN", ["resource.labels.bucket_name"], "ALIGN_MEAN"); // 게이지라 더하면 표본 수만큼 부푼다
out.storage_MB = sb.__err || Object.fromEntries(sb.map((s) => [s.resource.labels.bucket_name, Math.round(Number(s.points[0]?.value.doubleValue || 0) / 1e6)]));
console.log(JSON.stringify(out, null, 1));
