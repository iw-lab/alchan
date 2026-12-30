# 에뮬레이터 실조작 E2E

운영 데이터에 닿지 않고 **실제 화면을 눌러** 기능별로 Firestore 결과까지 대조한다.
(개발 모드 `vite` 는 `src/firebase/firebaseConfig.js` 가 에뮬레이터에 붙인다.)

```bash
# 1) 에뮬레이터 — JDK 21+ 필요. NODE_OPTIONS 는 Functions 에뮬레이터 결함 우회(파일 주석 참고).
#    FUNCTIONS_DISCOVERY_TIMEOUT = 함수 읽기 제한 10초 → 120초(부하 100+ 에서 «Failed to load function definition» 이면 함수가 하나도 안 뜬다)
JAVA_HOME=/opt/homebrew/opt/openjdk@21 \
FUNCTIONS_DISCOVERY_TIMEOUT=120 \
NODE_OPTIONS="--require $PWD/scripts/e2e/emulator-admin-bind-patch.cjs" \
  firebase emulators:start --only auth,firestore,functions --project inconomysu-class
# 2) 규칙 업로드 + 앱 관리자 계정
node scripts/e2e/seed.mjs
# 3) 개발 서버
npx vite --port 5199 --strictPort --host 127.0.0.1
# 4) 실행 — 교사 가입 → 승인 → 학생 4명 → 시나리오
node scripts/e2e/run.mjs                 # 전 시나리오
node scripts/e2e/run.mjs --visit         # + 세 역할로 전 화면 순회(콘솔 오류 0 검사)
node scripts/e2e/run.mjs --only=board,wall --shots
E2E_SLOW=6 node scripts/e2e/run.mjs      # 컴퓨터가 바쁠 때(부하 100+) — 모든 기다림을 6배로. 실측: 부하 180 에서 15초 제한이 멀쩡한 단추를 «실패»로 만들었다
```

- **실명 명단 실측** `realname-probe.mjs`(run.mjs 다음에) — 시행일이 지난 상황을 흉내 내 담임만 보이는지, 학생 화면·다른 문서로 새지 않는지, 학생을 지우면 이름도 지워지는지 본다.
- **부동산 실측** `rent-probe.mjs`(run.mjs 다음에) — 추천값 저장 → 세입자 있는 집 사기 → 월세 걷기 → 세입자 알림 → 월세 받기. 서버만 보려면 `scripts/real-estate-emu.mjs`.
- **국고 되팔기 실측** `sellback-probe.mjs`(run.mjs 다음에) — 안내한 돈 = 들어온 돈. 서버만 보려면 `scripts/sellback-emu.mjs`.
- **배치 실측** `layout-probe.mjs` — 폰 2·태블릿 2·PC 2 크기에서 전 화면의 «보이는 결함»(잘림·낱말 꺾임·덮임·화면 CSS 샘·본문 폭·여백·대비)을 센다.
  `node scripts/e2e/seed-rich.mjs` 로 «돈 10억·26명·법안·경매» 씨앗을 넣고 `node scripts/e2e/layout-probe.mjs --strict`(열리는 창까지 = `--open`).
  빌드본을 재려면 정적 서버를 띄우고 `--base http://127.0.0.1:<포트>`. 하나라도 있으면 종료코드 1(`LAYOUT PROBE FAIL`). 2026-11-25 첫 실측 1815 → 0.
- **삭제 실측** `delete-probe.mjs` — 학생 삭제·선생님 탈퇴가 로그인 계정·문서·하위 기록을 전부 지우는지, 남의 반·학생 자가삭제는 막는지(run.mjs 다음에).
- 판정: `console.error`·`pageerror`·에뮬레이터 4xx/5xx·화면의 «권한/오류» 문구 + 시나리오별 Firestore 대조.
  하나라도 어긋나면 종료코드 1 (`E2E FAIL`), 전부 맞으면 `E2E PASS console_errors=0`.
- 실패한 단계는 모든 세션의 화면을 `$E2E_OUT/FAIL-<단계>-<역할>.png` 로 남긴다.
- 학급코드 없는 학생 로그인(`studentLogin`)은 운영 identitytoolkit 에 비밀번호를 묻기 때문에 여기선 재지 않는다.
- `_cf-probe.mjs`·`_rules-probe.mjs` = CF·규칙 단건 확인용(에뮬레이터 계정으로 로그인해 한 번 부른다).

## 8080 이 이미 쓰이고 있을 때
다른 일이 8080 을 잡고 있으면 Firestore 에뮬레이터만 다른 포트로 띄운다(개발 모드 전용 · 배포본 무관):
`firebase.json` 을 복사해 `emulators.firestore.port` 를 8085 로 바꾼 파일을 `--config` 로 주고,
`VITE_FS_EMU_PORT=8085 npx vite …` · 스크립트는 `FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/e2e/…`.
