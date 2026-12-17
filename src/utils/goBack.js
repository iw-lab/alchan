// ← 뒤로 — 앱 안에서 온 길이 있으면 바로 전 화면(열린 상세 화면이면 그것만 닫힘), 주소로 바로 들어왔으면 홈으로.
//   __alchanLayer = useBackClose 가 쌓은 칸.
export const HOME_PATH = "/dashboard/tasks";
export const goBack = (navigate) => {
  const st = window.history.state || {};
  if (st.idx > 0 || st.__alchanLayer > 0) navigate(-1);
  else navigate(HOME_PATH, { replace: true });
};
