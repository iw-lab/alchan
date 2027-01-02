// 직업 고르기 — 찾기·거르기·하는 일·신청 수·그만두기 확인
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import JobPicker from "../../components/JobPicker";
import { jobDuty, jobLook, similarJobTitles } from "../../utils/jobLook";

afterEach(cleanup);
const JOBS = [
  { id: "a", title: "급식 도우미", description: "급식차를 가져와요", tasks: [] },
  { id: "b", title: "칠판 지킴이", tasks: [{ name: "칠판 지우기" }, { name: "분필 정리" }, { name: "지우개 털기" }] },
  { id: "c", title: "우편부", tasks: [] },
  { id: "d", title: "대통령", appointedOnly: true, tasks: [] },
];
const open = (props = {}) => {
  const onConfirmSelection = vi.fn();
  render(<JobPicker availableJobs={JOBS} onConfirmSelection={onConfirmSelection} onCancel={() => {}} maxJobs={2} {...props} />);
  return onConfirmSelection;
};
const box = (name) => screen.getByRole("checkbox", { name: new RegExp(name) });

describe("하는 일 한 줄", () => {
  it("설명 → 할일 이름 둘까지 → 선생님께", () => {
    expect(jobDuty(JOBS[0])).toBe("급식차를 가져와요");
    expect(jobDuty(JOBS[1])).toBe("하는 일: 칠판 지우기, 분필 정리");
    expect(jobDuty(JOBS[2])).toBe("하는 일은 선생님께 물어보세요");
  });
  it("모르는 이름도 그림과 색이 있고, 늘 같다", () => {
    expect(jobLook("뿅뿅이").Icon).toBeTruthy();
    expect(jobLook("뿅뿅이").tone).toBe(jobLook("뿅뿅이").tone);
  });
  it("띄어쓰기만 다른 이름을 묶는다", () => {
    expect(similarJobTitles([{ title: "급식 도우미" }, { title: "급식도우미" }, { title: "우편부" }])).toEqual([["급식 도우미", "급식도우미"]]);
  });
});

describe("직업 고르기", () => {
  it("이름으로 찾고(띄어쓰기 무시) 거른다", () => {
    open({ pendingJobIds: ["c"] });
    fireEvent.change(screen.getByLabelText("직업 이름으로 찾기"), { target: { value: "급식도우" } });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("직업 이름으로 찾기"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "신청 중" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(box("우편부").getAttribute("aria-checked")).toBe("true"); // 대기 신청은 체크된 채로 — 안 그러면 저장이 그 신청을 취소한다
    fireEvent.click(screen.getByRole("button", { name: "설명 있는 것" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });
  it("고르면 «N개 신청하기», 상한까지만 고른다", () => {
    const done = open();
    expect(screen.getByTestId("job-submit").disabled).toBe(true);
    fireEvent.click(box("급식"));
    fireEvent.click(box("칠판"));
    expect(screen.getByTestId("job-picked").textContent).toBe("2 / 2");
    expect(box("우편부").disabled).toBe(true);
    expect(screen.getByTestId("job-submit").textContent).toBe("2개 신청하기");
    fireEvent.click(screen.getByTestId("job-submit"));
    expect(done).toHaveBeenCalledWith(["a", "b"], []);
  });
  it("삭제된 직업은 개수에 안 센다", () => {
    open({ currentSelectedJobIds: ["a", "ghost"] });
    expect(screen.getByTestId("job-picked").textContent).toBe("1 / 2");
  });
  it("임명직을 풀면 한 번 더 묻고, 그 id 를 이름 대어 보낸다", () => {
    const done = open({ appointedJobIds: ["d"] });
    fireEvent.click(box("대통령"));
    fireEvent.click(screen.getByTestId("job-submit"));
    expect(done).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "그만두기" }));
    expect(done).toHaveBeenCalledWith([], ["d"]);
  });
  it("비슷한 이름 알림·수정·삭제는 선생님에게만, 수정·삭제는 «관리»를 눌러야", () => {
    const twin = [...JOBS, { id: "e", title: "급식도우미", tasks: [] }];
    open({ availableJobs: twin });
    expect(screen.queryByTestId("similar-jobs")).toBeNull();
    expect(screen.queryByRole("button", { name: "관리" })).toBeNull();
    cleanup();
    open({ availableJobs: twin, isAdmin: true, onDeleteJob: () => {}, onEditJob: () => {} });
    expect(screen.getByTestId("similar-jobs").textContent).toContain("이름이 비슷한 직업이 있어요: 급식 도우미, 급식도우미");
    expect(screen.queryByLabelText(/직업 삭제/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "관리" }));
    expect(screen.getAllByLabelText(/직업 삭제/).length).toBe(twin.length);
  });
});
