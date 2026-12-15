import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import Panel from "./KnowledgeDocumentsPanel";
import {
  knowledgeService as api,
  type KnowledgeDocumentItem,
} from "@/services/knowledgeService";
vi.mock("@/store/hooks", () => ({
  useAppSelector: (select: (state: unknown) => unknown) =>
    select({ user: { currentUser: { username: "alice" }, authEpoch: 1 } }),
}));
vi.mock("@/services/knowledgeService", () => ({
  knowledgeService: {
    roles: vi.fn(),
    libraries: vi.fn(),
    listDocuments: vi.fn(),
    queue: vi.fn(),
    members: vi.fn(),
    content: vi.fn(),
    review: vi.fn(),
    submit: vi.fn(),
    uploadDocument: vi.fn(),
    createLibrary: vi.fn(),
    setReviewer: vi.fn(),
  },
}));
const document: KnowledgeDocumentItem = {
  id: 10,
  title: "事务隔离学习笔记",
  fileName: "notes.md",
  chunkCount: 1,
  status: 1,
  libraryId: 7,
  ownerId: 1,
  visibility: "PRIVATE",
  reviewStatus: "NONE",
  sourceNote: "本人原创并同意分享",
  version: 3,
};
const mount = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Panel />
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.mocked(api.roles).mockResolvedValue({
    userId: 1,
    admin: false,
    reviewer: false,
    roles: ["USER"],
  });
  vi.mocked(api.libraries).mockResolvedValue([
    { id: 1, name: "系统知识库", description: "公共资料" },
    { id: 7, ownerId: 1, name: "Java专题", description: "个人学习" },
  ]);
  vi.mocked(api.listDocuments).mockImplementation(async (id) =>
    id === 1 ? [] : [document],
  );
  vi.mocked(api.queue).mockResolvedValue([
    { ...document, reviewStatus: "PENDING" },
  ]);
  vi.mocked(api.content).mockResolvedValue({
    items: [
      { id: 1, chunkSeq: 1, heading: "事务", content: "隔离级别与并发异常" },
    ],
    total: 1,
    page: 1,
    size: 20,
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe("personal libraries and moderated sharing", () => {
  it("keeps a newly created library selected while the library list refreshes", async () => {
    vi.mocked(api.createLibrary).mockResolvedValue({
      id: 8,
      ownerId: 1,
      name: "新建专题",
      description: "",
    });
    vi.mocked(api.uploadDocument).mockResolvedValue({
      documentId: 20,
      libraryId: 8,
      pages: 0,
      chunks: 1,
      duplicate: false,
      vectorIndexed: true,
      cleaningSummary: "保留1块",
    });
    mount();
    await screen.findByText("当前知识库还没有资料。");
    fireEvent.click(screen.getByRole("button", { name: "我的知识库" }));
    fireEvent.click(screen.getByRole("button", { name: "新建知识库" }));
    fireEvent.change(screen.getByLabelText("知识库名称"), {
      target: { value: "新建专题" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存知识库" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "上传资料" }));
    fireEvent.change(screen.getByLabelText("学习资料文件"), {
      target: {
        files: [
          new File(["事务".repeat(50)], "new.md", { type: "text/markdown" }),
        ],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "导入个人库" }));
    await waitFor(() =>
      expect(api.uploadDocument).toHaveBeenCalledWith(
        expect.objectContaining({ libraryId: 8 }),
      ),
    );
  });
  it("ordinary users see public/private sections and cannot see management actions", async () => {
    mount();
    await screen.findByText("当前知识库还没有资料。");
    expect(screen.queryByRole("button", { name: "投稿审核" })).toBeNull();
    expect(screen.queryByRole("button", { name: "用户权限" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "我的知识库" }));
    await screen.findByText(document.title);
    expect(api.listDocuments).toHaveBeenCalledWith(7);
    expect(screen.getByText("仅自己可见")).toBeTruthy();
    expect(await screen.findByText("隔离级别与并发异常")).toBeTruthy();
    expect(api.content).toHaveBeenCalledWith(document.id, 1);
  });
  it("submission requires explicit sharing confirmation", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "我的知识库" }));
    await screen.findByText(document.title);
    fireEvent.click(screen.getByRole("button", { name: "投稿到系统库" }));
    const dialog = screen.getByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "提交审核" });
    expect(send.hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(dialog).getByRole("checkbox"));
    vi.mocked(api.submit).mockResolvedValue({
      ...document,
      reviewStatus: "PENDING",
    });
    fireEvent.click(send);
    await waitFor(() => expect(api.submit).toHaveBeenCalledWith(10));
  });
  it("upload opened from public view honors the selected personal library", async () => {
    vi.mocked(api.uploadDocument).mockResolvedValue({
      documentId: 10,
      libraryId: 7,
      pages: 0,
      chunks: 1,
      duplicate: false,
      vectorIndexed: true,
      cleaningSummary: "保留1块",
    });
    mount();
    await screen.findByText("当前知识库还没有资料。");
    fireEvent.click(screen.getByRole("button", { name: "上传资料" }));
    fireEvent.change(screen.getByLabelText("存入知识库"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("学习资料文件"), {
      target: {
        files: [
          new File(["事务".repeat(50)], "notes.md", { type: "text/markdown" }),
        ],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "导入个人库" }));
    await waitFor(() =>
      expect(api.uploadDocument).toHaveBeenCalledWith(
        expect.objectContaining({ libraryId: 7 }),
      ),
    );
  });
  it("reviewer must read content and provide a rejection reason with the observed version", async () => {
    vi.mocked(api.roles).mockResolvedValue({
      userId: 2,
      admin: false,
      reviewer: true,
      roles: ["USER", "REVIEWER"],
    });
    vi.mocked(api.review).mockResolvedValue({
      ...document,
      reviewStatus: "REJECTED",
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "投稿审核" }));
    fireEvent.click(await screen.findByRole("button", { name: "阅读并审核" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText("隔离级别与并发异常");
    const reject = within(dialog).getByRole("button", { name: "驳回并反馈" });
    expect(reject.hasAttribute("disabled")).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("审核意见（驳回时必填）"), {
      target: { value: "请补充原作者许可" },
    });
    fireEvent.click(reject);
    await waitFor(() =>
      expect(api.review).toHaveBeenCalledWith(10, false, "请补充原作者许可", 3),
    );
  });
  it("reviewer cannot approve their own pending submission", async () => {
    vi.mocked(api.roles).mockResolvedValue({
      userId: 1,
      admin: false,
      reviewer: true,
      roles: ["USER", "REVIEWER"],
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "投稿审核" }));
    fireEvent.click(await screen.findByRole("button", { name: "阅读并审核" }));
    await screen.findByText("本人投稿需由其他审核员处理。");
    expect(
      screen
        .getByRole("button", { name: "通过并发布" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });
});
