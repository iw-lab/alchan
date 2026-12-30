// src/pages/legal/PrivacyPolicy.js
// 개인정보처리방침 페이지 (한국 개인정보보호법 준수, 14세 미만 아동 포함)

import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NEXT_POLICY, isNextPolicyOn } from '../../utils/policyVersion';
import { goBack } from "../../utils/goBack";
import { ArrowLeft, Shield, Mail, Calendar, Lock, FileText, ChevronRight, AlertCircle, Printer, Server, Eye, Trash2, Globe } from 'lucide-react';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';

// 두 판을 한 화면이 들고 있다: 지금 판(2026-12-15)과 다음 판(NEXT_POLICY). 시행일이 되면 저절로 다음 판이 기본이 된다.
const PrivacyPolicy = ({ now = Date.now() }) => {
 useDocumentTitle('개인정보처리방침');
 const navigate = useNavigate();
 const [params] = useSearchParams();
 const started = isNextPolicyOn(now);
 const [next, setNext] = useState(started || params.get('v') === 'next');
 const effective = next ? NEXT_POLICY.label : '2026년 12월 15일';
 return (
 <div className="min-h-screen text-slate-700 py-8 px-4 md:px-8">
 <div className="max-w-4xl mx-auto">
 <button type="button" onClick={() => goBack(navigate)} data-testid="header-back" className="mb-4 h-11 px-3 rounded-xl inline-flex items-center gap-1 text-sm font-bold border border-slate-300 bg-white text-slate-800">
 <ArrowLeft size={18} aria-hidden="true" />뒤로
 </button>
 {/* 헤더 */}
 <div className="mb-8">
 <div className="flex items-center gap-3 mb-4">
 <div className="w-14 h-14 bg-violet-500/20 rounded-2xl flex items-center justify-center">
 <Shield className="w-7 h-7 text-violet-600" />
 </div>
 <div>
 <h1 className="text-3xl font-bold text-slate-800">개인정보처리방침</h1>
 <p className="text-slate-500 text-sm mt-1">{next ? `공지일: 2026년 12월 30일 · 시행일: ${NEXT_POLICY.label}` : "최종 수정일: 2026년 12월 8일 · 시행일: 2026년 12월 15일"}</p>
 </div>
 </div>

 <div className="mb-4 rounded-2xl border border-slate-300 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-800" data-testid="policy-version">
 <span>{next
 ? (started ? <b>지금 적용되는 처리방침입니다.</b> : <><b>{NEXT_POLICY.label}부터</b> 적용될 처리방침입니다. 바뀌는 곳: 담임교사 전용 이름 수집(2·3·4·5조), 실제 처리에 맞춘 설명 보완(2·4·5·6·7·8조)</>)
 : (started ? <b>예전 처리방침입니다.</b> : <><b>지금 적용되는 처리방침입니다.</b> {NEXT_POLICY.label}부터 새 처리방침이 적용됩니다.</>)}</span>
 <button type="button" onClick={() => setNext(!next)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-800">{next ? (started ? '이전 방침 보기' : '지금 방침 보기') : (started ? '현재 방침 보기' : '새 방침 미리 보기')}</button>
 </div>
 {/* 중요 안내 배너 */}
 <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3">
 <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
 <div className="text-sm text-amber-800">
 <p className="font-semibold mb-1">법정대리인(부모님/보호자)께</p>
 <p className="text-amber-700">
 본 서비스는 학교 교육 목적으로 14세 미만 아동의 개인정보를 최소한으로 수집합니다.
 「개인정보 보호법」 제22조의2에 따라 법정대리인의 동의가 필요하며,
 아동의 개인정보 열람·정정·삭제를 언제든 요청하실 수 있습니다.
 </p>
 </div>
 </div>

 {/* 가정통신문 링크 (선생님용) */}
 <div
 onClick={() => navigate('/consent-form')}
 className="bg-violet-500/10 border border-violet-500/30 rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:bg-violet-500/20 transition-colors mt-4"
 >
 <div className="flex items-center gap-3">
 <Printer className="w-5 h-5 text-violet-600 flex-shrink-0" />
 <div className="text-sm text-violet-800">
 <p className="font-semibold">가정통신문 (개인정보 수집 동의서)</p>
 <p className="text-violet-700">인쇄/PDF 저장 가능한 학부모 동의서 양식</p>
 </div>
 </div>
 <ChevronRight className="w-5 h-5 text-violet-600" />
 </div>
 </div>

 {/* 콘텐츠 */}
 <div className="space-y-8">

 {/* 1. 개요 */}
 <Section
 icon={<FileText className="w-6 h-6" />}
 title="1. 개요"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 알찬 경제교육(이하 "서비스")은 초등학교 학급 경제 시뮬레이션을 통해 학생들에게
 경제 교육을 제공하는 교육용 웹 애플리케이션입니다.
 현직 초등교사가 직접 개발·운영하며, 학급 코드를 받은 학급의 담임교사와 그 학급 학생에게만 제공됩니다.
 각 학급의 학생 계정과 학급 데이터는 그 학급 담임교사가 관리합니다.
 </p>
 <p className="text-slate-700 leading-relaxed mb-4">
 본 방침은 「개인정보 보호법」 제30조에 따라 정보주체의 개인정보를 보호하고
 이와 관련한 고충을 신속하고 원활하게 처리할 수 있도록 수립·공개합니다.
 </p>
 <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
 <p className="text-blue-700 text-sm font-semibold mb-2">📌 최소 수집 원칙</p>
 <p className="text-blue-700 text-sm leading-relaxed">
 서비스는 교육 활동에 꼭 필요한 최소한의 정보만 수집합니다.
 {next
 ? '학생의 이름은 보호자가 동의한 경우에만 담임교사가 입력하고 그 교사만 봅니다. 주소, 전화번호, 학생의 학교명은 수집하지 않습니다.'
 : '학생의 실제 이름, 주소, 전화번호, 학교명 등 민감 정보는 수집하지 않습니다.'}
 </p>
 </div>
 </>
 }
 />

 {/* 2. 수집하는 개인정보 */}
 <Section
 icon={<Lock className="w-6 h-6" />}
 title="2. 수집하는 개인정보의 항목"
 content={
 <>
 <div className="glass-card rounded-2xl p-5 mb-4">
 <h4 className="text-slate-800 font-semibold mb-3 flex items-center gap-2">
 <ChevronRight className="w-4 h-4 text-violet-600" />
 학생 계정
 </h4>
 <ul className="space-y-2 ml-6">
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">필수 항목:</strong> {next ? '별명(제시된 것 중 학생이 고름), 출석번호, 학급 코드' : '닉네임(학생이 직접 설정한 가명), 학급 코드'}</span>
 </li>
 {next && (
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">선택 항목:</strong> 이름 — 보호자가 동의한 학생만, 담임교사가 입력합니다. 담임교사 본인 계정에서만 보이며 다른 학생·다른 교사에게 보이지 않습니다. 동의하지 않아도 번호와 별명으로 똑같이 이용할 수 있습니다.</span>
 </li>
 )}
 {next && (
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">동의 기록:</strong> 법정대리인 동의를 확인했다는 표시와 그 일시</span>
 </li>
 )}
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">시스템 식별자:</strong> 로그인 ID(아이디@학급코드 형식의 내부 식별자 — 실제 개인 이메일 아님)</span>
 </li>
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">서비스 이용 기록:</strong> 로그인 시간, 마지막 접속일, 가상 경제 활동 기록(가상 잔액·거래 내역·보유 주식·부동산·할일 수행 이력)</span>
 </li>
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">학생이 직접 쓴 글:</strong> 게시판 글, 법안, 경찰서 신고·법원 고소장의 사유 등 — 같은 학급 안에서만 보입니다. 입력란에 «친구의 실제 이름·연락처를 쓰지 말 것»을 안내하며, 적힌 경우 담임교사가 삭제합니다.</span>
 </li>
 </ul>
 <div className="mt-3 ml-6 text-xs text-slate-500 bg-slate-100/70 rounded-lg p-3">
 ※ 수집하지 않는 정보: {next ? '생년월일, 주소, 전화번호, 학생의 학교명·학년·반' : '실명, 생년월일, 주소, 전화번호, 학교명, 학번'}
 </div>
 </div>

 <div className="glass-card rounded-2xl p-5">
 <h4 className="text-slate-800 font-semibold mb-3 flex items-center gap-2">
 <ChevronRight className="w-4 h-4 text-violet-600" />
 선생님 계정
 </h4>
 <ul className="space-y-2 ml-6">
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">필수 항목:</strong> 이메일 주소, 이름, 비밀번호</span>
 </li>
 <li className="text-slate-700 flex items-start gap-2">
 <span className="text-violet-600 mt-1">•</span>
 <span><strong className="text-slate-800">선택 항목:</strong> 학교명, 학급명</span>
 </li>
 </ul>
 </div>
 </>
 }
 />

 {/* 3. 수집 목적 */}
 <Section
 icon={<FileText className="w-6 h-6" />}
 title="3. 개인정보의 수집 및 이용 목적"
 content={
 <ul className="space-y-3">
 <ListItem>회원 가입 및 관리: 학급 구성원 확인, 학급별 서비스 분리 제공</ListItem>
 <ListItem>교육 서비스 제공: 학급 경제 시뮬레이션 운영, 가상 화폐·직업·세금 등 경제 활동 기록 관리</ListItem>
 {next && <ListItem>학생 확인: 담임교사가 상금·벌금 등을 처리할 때 대상 학생을 정확히 확인(이름·출석번호)</ListItem>}
 <ListItem>서비스 안정성 유지: 비정상 접근 탐지, 오류 진단</ListItem>
 <ListItem>고충 처리: 민원 접수 및 처리, 공지사항 전달</ListItem>
 <ListItem className="text-red-700">위 목적 이외의 용도로는 절대 사용하지 않으며, 목적 변경 시 사전에 동의를 받습니다.</ListItem>
 </ul>
 }
 />

 {/* 4. 보유 및 이용 기간 */}
 <Section
 icon={<Calendar className="w-6 h-6" />}
 title="4. 개인정보의 보유 및 이용 기간"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 수집 목적이 달성된 후에는 해당 정보를 지체 없이 파기합니다.
 </p>
 <div className="glass-card rounded-2xl p-5">
 <ul className="space-y-3">
 <ListItem>
 <strong className="text-slate-800">학년도 종료 시:</strong> 매 학년 말(2월) 담임교사가 학급 데이터 일괄 삭제 — 학생 계정 포함 즉시 파기
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">회원 탈퇴(계정 삭제) 시:</strong> {next ? '즉시 파기 — 학생 계정은 담임교사가 삭제하며, 삭제하면 로그인 계정·이름·개인 기록이 함께 지워집니다' : '즉시 파기'}
 </ListItem>
 {next && (
 <ListItem>
 <strong className="text-slate-800">이름:</strong> 동의를 거두거나 학생 계정을 삭제할 때, 늦어도 학년도 종료 시 파기
 </ListItem>
 )}
 {next && (
 <ListItem>
 <strong className="text-slate-800">학급 활동 기록(거래·할일 등):</strong> 기록한 날부터 90일이 지나면 자동 삭제
 </ListItem>
 )}
 <ListItem>
 <strong className="text-slate-800">휴면 계정:</strong> 1년 이상 로그인 기록 없는 경우 별도 고지 후 파기
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">경찰서 신고·법원 고소장:</strong> 접수일부터 180일이 지나면 자동 삭제(그 전에도 담임교사가 삭제할 수 있음)
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">법령 의무 보존:</strong> 관련 법령에서 보존 의무를 부과하는 경우 해당 기간 준수
 </ListItem>
 </ul>
 </div>
 </>
 }
 />

 {/* 5. 14세 미만 아동 */}
 <Section
 icon={<Shield className="w-6 h-6" />}
 title="5. 14세 미만 아동의 개인정보 처리"
 highlighted={true}
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 서비스 이용자의 대부분이 14세 미만 아동입니다.
 「개인정보 보호법」 제22조의2에 따라 다음과 같이 처리합니다:
 </p>
 <div className="bg-violet-500/10 border border-violet-500/30 rounded-xl p-5 space-y-3">
 <ListItem>
 <strong className="text-violet-800">법정대리인 동의 필수:</strong> 담임교사가 가정통신문을 통해 보호자 동의서를 수령한 후 서비스를 사용합니다.
 </ListItem>
 <ListItem>
 <strong className="text-violet-800">최소 정보 수집:</strong> {next ? '생년월일·연락처·학교명은 수집하지 않으며, 별명·출석번호·학급 코드로 이용합니다. 이름은 법정대리인이 따로 동의한 경우에만 수집합니다.' : '실명·생년월일·연락처 등 민감 정보는 수집하지 않으며, 닉네임 및 학급 코드만 사용합니다.'}
 </ListItem>
 <ListItem>
 <strong className="text-violet-800">접근 통제:</strong> {next ? '이름은 입력한 담임교사 본인만 볼 수 있습니다. 같은 학급 학생끼리는 번호·별명·직업·학급 활동 글을 볼 수 있으며, 다른 학급과 외부에는 공개되지 않습니다. 운영자는 장애 처리에 꼭 필요한 범위에서만 저장소에 접근합니다.' : '학생 데이터는 해당 학급 담임교사만 접근 가능하며, 타 학급·외부에 공개되지 않습니다.'}
 </ListItem>
 <ListItem>
 <strong className="text-violet-800">열람·정정·삭제·처리정지 권리:</strong> 법정대리인은 언제든지 개인정보 보호책임자에게 요청할 수 있으며, 지체 없이 조치합니다.
 </ListItem>
 <ListItem>
 <strong className="text-violet-800">제3자 제공 금지:</strong> 아동의 개인정보를 광고, 마케팅, 외부 서비스에 절대 제공하지 않습니다.
 </ListItem>
 </div>
 </>
 }
 />

 {/* 6. 제3자 제공 */}
 <Section
 icon={<Globe className="w-6 h-6" />}
 title="6. 개인정보의 제3자 제공"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-3">
 서비스는 원칙적으로 이용자의 개인정보를 외부에 제공하지 않습니다.
 다음의 경우에만 예외적으로 제공될 수 있습니다:
 </p>
 <ul className="space-y-2">
 <ListItem>이용자 또는 법정대리인이 명시적으로 동의한 경우</ListItem>
 <ListItem>법령에 의해 수사기관 등이 요구하는 경우</ListItem>
 </ul>
 {next && <p className="text-slate-700 leading-relaxed mt-3">알찬에서 여는 학습앱에는 이름·별명·번호·학급을 보내지 않습니다. 일부 앱에는 기록을 잇기 위해 앱마다 서로 다른 임의의 식별값만 전달하며, 그 값으로는 앱 쪽에서 학생이 누구인지 알 수 없습니다.</p>}
 </>
 }
 />

 {/* 7. 처리 위탁 */}
 <Section
 icon={<Server className="w-6 h-6" />}
 title="7. 개인정보 처리의 위탁 및 국외 이전"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 원활한 서비스 제공을 위해 아래와 같이 개인정보 처리 업무를 위탁합니다:
 </p>
 <div className="glass-card rounded-2xl p-5 mb-4">
 <div className="space-y-3">
 <div>
 <p className="text-slate-800 font-semibold mb-1">Google Firebase (Google LLC)</p>
 <p className="text-slate-700 text-sm">위탁 업무: 클라우드 서버 운영, 데이터베이스(Firestore), 인증(Firebase Auth), 파일 저장(Cloud Storage)</p>
 <p className="text-slate-700 text-sm">서버 위치: <span className="text-green-600 font-medium">대한민국 서울 리전 (asia-northeast3)</span> — 학생 계정·자산·활동 기록과 게시판 첨부파일 모두 국내 서버에 저장됩니다. (2026-08-19~20 미국 리전에서 국내로 이전 완료)</p>
 </div>
 <div>
 <p className="text-slate-800 font-semibold mb-1">Anthropic, PBC (미국) · Google LLC (미국, Gemini)</p>
 <p className="text-slate-700 text-sm">위탁 업무: 세금정산표 사진 판독(선생님·국세청장이 올린 주간 정산표의 손글씨 금액 읽기). Anthropic Claude 가 먼저 읽고, 안 될 때만 Google Gemini 가 읽습니다.</p>
 <p className="text-slate-700 text-sm">이전 항목: 이름 칸을 기기 안에서 검게 가린 정산표 사진(학생 번호·금액). 이름은 보내지 않습니다.</p>
 <p className="text-slate-700 text-sm">이전 국가·시기·방법: 미국 · 사진 읽기 버튼을 누를 때 · 암호화된 통신(HTTPS)으로 전송</p>
 <p className="text-slate-700 text-sm">보유 기간: 알찬은 사진을 저장하지 않습니다. 판독 업체는 각자의 API 약관에 따라 사진을 AI 학습에 쓰지 않으며, 오남용 감시를 위해 정해진 기간만 보관한 뒤 지웁니다.</p>
 </div>
 {next && (
 <div>
 <p className="text-slate-800 font-semibold mb-1">화면에 쓰는 외부 기능 (Google LLC, 미국)</p>
 <p className="text-slate-700 text-sm">reCAPTCHA(자동 접속 차단), Google Fonts(글꼴), YouTube(음악 신청 영상). 이 기능을 불러올 때 접속 IP·브라우저 정보가 Google 로 전달될 수 있습니다. 학생의 이름·별명·번호는 보내지 않습니다.</p>
 </div>
 )}
 </div>
 </div>
 <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-xl p-4">
 <p className="text-yellow-700 text-sm font-semibold mb-2">⚠ 국외 이전 안내</p>
 <p className="text-yellow-700 text-sm leading-relaxed">
 학생의 개인정보(계정·자산·활동 기록·게시판 첨부파일)는 <strong>모두 대한민국(서울) 리전에 저장</strong>됩니다.
 다만 Google LLC 본사는 미국에 있으며, Google의 개인정보처리방침에 따라
 일부 기술적 처리(보안 모니터링 등)가 국외에서 이루어질 수 있습니다.
 Google의 개인정보처리방침: <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className="underline text-yellow-700">policies.google.com/privacy</a>
 </p>
 </div>
 </>
 }
 />

 {/* 8. 정보주체의 권리 */}
 <Section
 icon={<Eye className="w-6 h-6" />}
 title="8. 정보주체의 권리·의무 및 행사 방법"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 이용자(및 법정대리인)는 언제든지 다음 권리를 행사할 수 있습니다:
 </p>
 <ul className="space-y-3 mb-4">
 <ListItem>개인정보 열람 요구</ListItem>
 <ListItem>개인정보 정정·삭제 요구</ListItem>
 <ListItem>개인정보 처리정지 요구</ListItem>
 <ListItem>{next ? '계정 삭제 요구 (학생은 담임교사나 보호책임자에게 요청)' : '회원 탈퇴 (계정 및 모든 데이터 즉시 삭제)'}</ListItem>
 {next && <ListItem>이름 수집 동의 철회 (이름만 지우고 계속 이용할 수 있음)</ListItem>}
 </ul>
 <div className="glass-card rounded-2xl p-4">
 <p className="text-slate-700 text-sm">
 권리 행사 방법: 아래 개인정보 보호책임자 이메일로 요청 →
 <strong className="text-violet-700"> 10일 이내</strong> 처리 및 결과 통보
 </p>
 </div>
 </>
 }
 />

 {/* 9. 안전성 확보 조치 */}
 <Section
 icon={<Lock className="w-6 h-6" />}
 title="9. 개인정보의 안전성 확보 조치"
 content={
 <ul className="space-y-3">
 <ListItem>
 <strong className="text-slate-800">암호화:</strong> 비밀번호는 Firebase Auth에 의해 단방향 암호화(해시) 저장 — 관리자도 복호화 불가
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">전송 구간 암호화:</strong> 모든 통신은 HTTPS/TLS로 암호화 전송
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">접근 권한 최소화:</strong> 학생 데이터는 해당 학급 담임교사 계정만 관리자 권한 보유. 다른 학급의 정보는 열람할 수 없으며, 같은 학급 안에서는 닉네임·직업·학급 활동 글(게시판·법안·신고·고소장)만 서로 볼 수 있습니다
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">Firebase Security Rules:</strong> Firestore 보안 규칙으로 미인증 접근 및 권한 외 접근 차단
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">세션 관리:</strong> 비활성 세션 자동 만료, 로그인 이상 징후 감지(Firebase 내장)
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">정기 점검:</strong> Firebase 보안 업데이트 및 정기적 보안 설정 점검
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">개인정보 유출 대응:</strong> 유출 사고 발생 시 72시간 이내 정보주체 및 관련 기관에 통지
 </ListItem>
 </ul>
 }
 />

 {/* 10. 파기 절차 */}
 <Section
 icon={<Trash2 className="w-6 h-6" />}
 title="10. 개인정보의 파기 절차 및 방법"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 보유 기간 종료 또는 처리 목적 달성 시 지체 없이 파기합니다.
 </p>
 <div className="glass-card rounded-2xl p-5">
 <ul className="space-y-3">
 <ListItem>
 <strong className="text-slate-800">전자적 파일:</strong> Firestore 문서 및 Firebase Auth 계정 영구 삭제 — 복구 불가능한 방법으로 처리
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">삭제 범위:</strong> 사용자 문서, 거래 내역, 인벤토리, 주식 포트폴리오 등 모든 연관 데이터 포함
 </ListItem>
 <ListItem>
 <strong className="text-slate-800">파기 확인:</strong> 파기 완료 시 담임교사가 확인 후 기록 보관
 </ListItem>
 </ul>
 </div>
 </>
 }
 />

 {/* 11. 보호책임자 */}
 <Section
 icon={<Mail className="w-6 h-6" />}
 title="11. 개인정보 보호책임자"
 content={
 <>
 <p className="text-slate-700 leading-relaxed mb-4">
 개인정보 처리에 관한 업무를 총괄하고, 정보주체의 불만 처리 및 피해구제를 위해
 아래와 같이 개인정보 보호책임자를 지정합니다.
 </p>
 <div className="glass-card rounded-2xl p-5 mb-4">
 <div className="space-y-2">
 <p className="text-slate-800 font-semibold text-lg">개인정보 보호책임자</p>
 <p className="text-slate-700">성명: 심인수</p>
 <p className="text-slate-700">소속·직책: 김제동초등학교 교사 (서비스 운영자)</p>
 <p className="text-slate-700 flex items-center gap-2">
 <Mail className="w-4 h-4 text-violet-600" />
 이메일: <a href="mailto:simssijjang@gmail.com" className="text-violet-600 hover:text-violet-700 underline">simssijjang@gmail.com</a>
 </p>
 <p className="text-slate-500 text-sm mt-2">※ 이메일 문의 시 10일 이내 회신합니다.</p>
 </div>
 </div>
 <div className="glass-card rounded-2xl p-5">
 <p className="text-slate-700 text-sm mb-3 font-semibold text-slate-800">개인정보 침해 신고·상담 기관</p>
 <ul className="space-y-2 text-sm text-slate-500">
 <li>• 개인정보침해신고센터: <span className="text-slate-700">privacy.kisa.or.kr / 국번없이 118</span></li>
 <li>• 개인정보 분쟁조정위원회: <span className="text-slate-700">www.kopico.go.kr / 1833-6972</span></li>
 <li>• 대검찰청 사이버범죄수사단: <span className="text-slate-700">국번없이 1301</span></li>
 <li>• 경찰청 사이버안전국: <span className="text-slate-700">cyberbureau.police.go.kr / 국번없이 182</span></li>
 </ul>
 </div>
 </>
 }
 />

 {/* 12. 변경 고지 */}
 <Section
 icon={<Calendar className="w-6 h-6" />}
 title="12. 개인정보처리방침 변경"
 content={
 <p className="text-slate-700 leading-relaxed">
 이 개인정보처리방침은 {effective}부터 적용됩니다(처음 시행 2026년 3월 16일).
 내용 변경 시 시행 <strong className="text-slate-800">7일 전</strong>부터 서비스 공지사항을 통해 고지합니다.
 중요한 변경(수집 항목 추가, 제3자 제공 등)은 <strong className="text-slate-800">30일 전</strong>에 고지하고 별도 동의를 받습니다.
 </p>
 }
 />
 </div>

 {/* 하단 */}
 <div className="mt-12 pt-8 border-t border-slate-200">
 <p className="text-center text-slate-500 text-sm">
 본 개인정보처리방침은 「개인정보 보호법」에 따라 작성되었습니다. · 시행일 {effective}
 </p>
 </div>
 </div>
 </div>
 );
};

// Section 컴포넌트
const Section = ({ icon, title, content, highlighted = false }) => {
 return (
 <div className={`rounded-2xl p-6 ${highlighted ? 'bg-violet-500/5 border-2 border-violet-500/30' : 'glass-card'}`}>
 <div className="flex items-start gap-4 mb-4">
 <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${highlighted ? 'bg-violet-500/20' : 'bg-violet-500/10'}`}>
 <div className="text-violet-600">{icon}</div>
 </div>
 <h2 className="text-xl font-bold text-slate-800 pt-2">{title}</h2>
 </div>
 <div className="ml-16">{content}</div>
 </div>
 );
};

// ListItem 컴포넌트
const ListItem = ({ children }) => {
 return (
 <li className="text-slate-700 flex items-start gap-3">
 <ChevronRight className="w-5 h-5 text-violet-600 flex-shrink-0 mt-0.5" />
 <span>{children}</span>
 </li>
 );
};

export default PrivacyPolicy;
