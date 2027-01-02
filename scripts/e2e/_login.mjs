// scripts/e2e/_login.mjs — e2e 도구들이 함께 쓰는 학생 로그인 한 벌.
//   학급코드 칸은 «학급코드 입력(필요한 경우)»을 눌러야 펼쳐진다(2027-01). 이미 펼쳐져 있으면(주소·지난 기록) 그대로 적는다.
export async function fillClassCode(page, code) {
  const box = page.getByPlaceholder("비워도 됩니다");
  if (!(await box.isVisible().catch(() => false))) {
    const more = page.getByRole("button", { name: "학급코드 입력(필요한 경우)" });
    if (await more.count()) await more.click();
  }
  await box.fill(code || "");
}
export async function loginStudentPage(page, base, { number, classCode, password }) {
  await page.goto(`${base}/login`);
  await page.getByPlaceholder("예: alchan01").fill(String(number));
  await fillClassCode(page, classCode);
  await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
  await page.getByRole("button", { name: /^로그인/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
export async function loginTeacherPage(page, base, { email, password }) {
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: "선생님" }).first().click();
  await page.getByPlaceholder("이메일을 입력하세요").fill(email);
  await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
  await page.getByRole("button", { name: /^로그인/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
