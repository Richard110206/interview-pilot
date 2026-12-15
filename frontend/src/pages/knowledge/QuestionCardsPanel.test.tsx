import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import QuestionCardsPanel from "./QuestionCardsPanel";
import {
  questionBankService,
  type QuestionBankItem,
} from "@/services/questionBankService";

vi.mock("@/services/questionBankService", () => ({
  questionBankService: {
    countByCategory: vi.fn().mockResolvedValue({ Java: 12 }),
    countBySkillTag: vi.fn().mockResolvedValue({ Redis: 12 }),
    pageQuestions: vi.fn(),
    getQuestion: vi.fn(),
    searchQuestions: vi.fn(),
  },
}));
vi.mock("@/components/interview/QuestionBookmarkButton", () => ({
  default: () => <button>收藏练习</button>,
}));
const question: QuestionBankItem = {
  id: 1,
  category: "Java",
  skillTag: "Redis",
  difficulty: 3,
  questionType: "CONCEPT",
  questionText: "怎样避免缓存穿透？",
  referenceAnswer: "缓存空值或使用布隆过滤器。",
  scoringPoints: ["说明误判与更新的取舍"],
  source: "公开参考资料",
  status: 1,
};
function mount() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <QuestionCardsPanel />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("merged library question cards", () => {
  it("pairs each question with its own answer and opens full points and source", async () => {
    vi.mocked(questionBankService.pageQuestions).mockResolvedValue({
      records: [
        question,
        {
          ...question,
          id: 2,
          questionText: "如何处理缓存失效？",
          referenceAnswer: null,
        },
      ],
      total: 2,
    });
    mount();
    const card = await screen.findByRole("article", {
      name: `面试题：${question.questionText}`,
    });
    expect(within(card).getByText(question.referenceAnswer!)).toBeTruthy();
    expect(
      screen.getByText("这道题暂未整理参考解答，可以先收藏练习。"),
    ).toBeTruthy();
    fireEvent.click(
      within(card).getByRole("button", {
        name: `查看完整解答：${question.questionText}`,
      }),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("说明误判与更新的取舍")).toBeTruthy();
    expect(within(dialog).getByText("公开参考资料")).toBeTruthy();
  });
  it("resets pagination when category changes and sends keyword search to the list API", async () => {
    vi.mocked(questionBankService.pageQuestions).mockResolvedValue({
      records: [question],
      total: 12,
    });
    mount();
    await screen.findByRole("article");
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await waitFor(() =>
      expect(questionBankService.pageQuestions).toHaveBeenLastCalledWith(
        expect.objectContaining({ pageNum: 2 }),
      ),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "岗位方向" }), {
      target: { value: "Java" },
    });
    await waitFor(() =>
      expect(questionBankService.pageQuestions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          pageNum: 1,
          category: "Java",
          skillTag: undefined,
        }),
      ),
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "搜索" })
          .hasAttribute("disabled"),
      ).toBe(false),
    );
    fireEvent.change(screen.getByLabelText("查找题目"), {
      target: { value: "缓存" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    await waitFor(() =>
      expect(questionBankService.pageQuestions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          keyword: "缓存",
          pageNum: 1,
          category: "Java",
        }),
      ),
    );
  });
  it("loads actual answers for semantic hits instead of displaying answerless results", async () => {
    vi.mocked(questionBankService.pageQuestions).mockResolvedValue({
      records: [question],
      total: 1,
    });
    vi.mocked(questionBankService.searchQuestions).mockResolvedValue([
      {
        id: 3,
        score: 0.8,
        category: "Java",
        skillTag: "Redis",
        difficulty: 3,
        questionText: "如何防止雪崩？",
      },
    ]);
    vi.mocked(questionBankService.getQuestion).mockResolvedValue({
      ...question,
      id: 3,
      questionText: "如何防止雪崩？",
      referenceAnswer: "设置随机过期时间。",
    });
    mount();
    await screen.findByRole("article");
    fireEvent.change(screen.getByLabelText("查找题目"), {
      target: { value: "大量缓存同时失效" },
    });
    fireEvent.click(screen.getByRole("button", { name: "智能找题" }));
    expect(await screen.findByText("设置随机过期时间。")).toBeTruthy();
    expect(questionBankService.getQuestion).toHaveBeenCalledWith(3);
    expect(
      screen.queryByRole("article", {
        name: `面试题：${question.questionText}`,
      }),
    ).toBeNull();
  });
});
