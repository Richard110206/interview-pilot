import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppSelector } from "@/store/hooks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import MathMarkdown from "@/components/chat/MathMarkdown";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BookOpen,
  FolderPlus,
  Globe,
  LockKeyhole,
  Upload,
  ShieldCheck,
  Users,
  RefreshCcw,
  FileText,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  knowledgeService as api,
  type KnowledgeDocumentItem,
  type KnowledgeLibrary,
  type KnowledgeSearchHit,
} from "@/services/knowledgeService";
import "./knowledge-governance.css";

type Section = "public" | "private" | "review" | "users";
const statusLabel: Record<string, string> = {
  NONE: "仅自己可见",
  PENDING: "待审核",
  APPROVED: "已发布公共副本",
  REJECTED: "需修改",
  WITHDRAWN: "公共副本已下架",
};
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "操作失败，请重试";

export default function KnowledgeDocumentsPanel() {
  const { currentUser, authEpoch } = useAppSelector((state) => state.user);
  const identity = `${currentUser?.username ?? "anonymous"}:${authEpoch}`;
  const client = useQueryClient();
  const [section, setSection] = useState<Section>("public");
  const [selectedLibrary, setSelectedLibrary] = useState<number>();
  const [readerId, setReaderId] = useState<number>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const roles = useQuery({
    queryKey: ["knowledge-roles", identity],
    queryFn: api.roles,
  });
  const libraries = useQuery({
    queryKey: ["knowledge-libraries", identity],
    queryFn: api.libraries,
  });
  const privateLibraries = (libraries.data ?? []).filter(
    (lib) => lib.ownerId === roles.data?.userId,
  );
  const activeLibrary =
    section === "public" ? 1 : (selectedLibrary ?? privateLibraries[0]?.id);
  const active = privateLibraries.find((lib) => lib.id === activeLibrary);
  const documents = useQuery({
    queryKey: ["knowledge-documents", identity, activeLibrary],
    queryFn: () => api.listDocuments(activeLibrary),
    enabled:
      (section === "public" || section === "private") &&
      activeLibrary !== undefined,
  });
  const queue = useQuery({
    queryKey: ["knowledge-queue", identity],
    queryFn: api.queue,
    enabled: section === "review" && roles.data?.reviewer === true,
  });
  const members = useQuery({
    queryKey: ["knowledge-members", identity],
    queryFn: api.members,
    enabled: section === "users" && roles.data?.admin === true,
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["knowledge-documents", identity] }),
      client.invalidateQueries({ queryKey: ["knowledge-libraries", identity] }),
      client.invalidateQueries({ queryKey: ["knowledge-queue", identity] }),
      client.invalidateQueries({ queryKey: ["knowledge-members", identity] }),
    ]);
  };
  const perform = async (
    action: string,
    job: () => Promise<unknown>,
    message: string,
  ) => {
    setBusy(action);
    setError("");
    setNotice("");
    try {
      await job();
      if (message) setNotice(message);
      await refresh();
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy("");
    }
  };

  const [libraryDialog, setLibraryDialog] = useState<{
    id?: number;
    name: string;
    description: string;
  } | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [sourceNote, setSourceNote] = useState("");
  const [password, setPassword] = useState("");
  const [edit, setEdit] = useState<KnowledgeDocumentItem | null>(null);
  const [submit, setSubmit] = useState<KnowledgeDocumentItem | null>(null);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<{
    document: KnowledgeDocumentItem;
    review: boolean;
  } | null>(null);
  const [contentPage, setContentPage] = useState(1);
  const [reviewNote, setReviewNote] = useState("");
  const content = useQuery({
    queryKey: [
      "knowledge-content",
      identity,
      preview?.document.id,
      contentPage,
    ],
    queryFn: () => api.content(preview!.document.id, contentPage),
    enabled: preview !== null,
  });
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const changeSection = (next: Section) => {
    setSection(next);
    setReaderId(undefined);
    setHits(null);
    setError("");
    setNotice("");
  };
  const openPreview = (document: KnowledgeDocumentItem, review = false) => {
    setPreview({ document, review });
    setContentPage(1);
    setReviewNote("");
    setError("");
  };
  const upload = () => {
    if (!file) {
      setError("请选择 PDF、TXT 或 Markdown 文件");
      return;
    }
    void perform(
      "upload",
      async () => {
        const result = await api.uploadDocument({
          file,
          title,
          category,
          sourceNote,
          password,
          libraryId: selectedLibrary,
        });
        setSelectedLibrary(result.libraryId);
        setSection("private");
        setUploadOpen(false);
        setFile(null);
        setTitle("");
        setCategory("");
        setSourceNote("");
        setPassword("");
        setNotice(
          result.duplicate
            ? "同一知识库已有这份资料，已保留原文档。"
            : `导入完成：${result.cleaningSummary}`,
        );
      },
      "",
    );
  };
  const review = (approve: boolean) => {
    if (!preview) return;
    void perform(
      "review",
      async () => {
        await api.review(
          preview.document.id,
          approve,
          reviewNote,
          preview.document.version,
        );
        setPreview(null);
      },
      approve
        ? "审核通过，公共副本已加入系统知识库。"
        : "已驳回，投稿人可查看原因并重新投稿。",
    );
  };
  const rows =
    section === "review" ? (queue.data ?? []) : (documents.data ?? []);
  const loading = section === "review" ? queue.isPending : documents.isPending;
  const listError = section === "review" ? queue.error : documents.error;
  const browsing = section === "public" || section === "private";
  const papers = browsing && !listError ? rows : [];
  const reader = papers.find((document) => document.id === readerId) ?? papers[0];
  const readerContent = useQuery({
    queryKey: ["knowledge-content", identity, reader?.id, 1],
    queryFn: () => api.content(reader!.id, 1),
    enabled: reader !== undefined && reader.chunkCount > 0,
  });
  const excerpt = readerContent.data?.items.find((item) => item.content.trim());
  const excerptTitle = excerpt?.heading?.trim() ?? "";
  const excerptText = excerpt?.content.trim() ?? "";
  const previewText = excerptTitle && excerptText.startsWith(excerptTitle)
    ? excerptText.slice(excerptTitle.length).trim() || excerptText
    : excerptText;
  const categories = new Set(papers.flatMap((document) => document.category ? [document.category] : [])).size;

  return (
    <div className="knowledge-resources knowledge-governance">
      <div className="governance-heading">
        <div>
          <h2>知识资料</h2>
          <p>个人积累，审核共享。面试检索结合系统资料与本人知识库。</p>
        </div>
        <Button
          onClick={() => {
            setError("");
            setSelectedLibrary(
              section === "private" ? activeLibrary : undefined,
            );
            setUploadOpen(true);
          }}
        >
          <Upload size={16} aria-hidden="true" />
          上传资料
        </Button>
      </div>
      <div className="governance-tabs" role="group" aria-label="知识库分区">
        <Button
          variant={section === "public" ? "default" : "outline"}
          aria-pressed={section === "public"}
          onClick={() => changeSection("public")}
        >
          <Globe size={16} aria-hidden="true" />
          系统知识库
        </Button>
        <Button
          variant={section === "private" ? "default" : "outline"}
          aria-pressed={section === "private"}
          onClick={() => changeSection("private")}
        >
          <LockKeyhole size={16} aria-hidden="true" />
          我的知识库
        </Button>
        {roles.data?.reviewer && (
          <Button
            variant={section === "review" ? "default" : "outline"}
            aria-pressed={section === "review"}
            onClick={() => changeSection("review")}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            投稿审核
          </Button>
        )}
        {roles.data?.admin && (
          <Button
            variant={section === "users" ? "default" : "outline"}
            aria-pressed={section === "users"}
            onClick={() => changeSection("users")}
          >
            <Users size={16} aria-hidden="true" />
            用户权限
          </Button>
        )}
      </div>
      {roles.isError && <p role="alert">权限读取失败，请刷新页面。</p>}
      {error && (
        <p className="governance-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="governance-notice" role="status">
          {notice}
        </p>
      )}
      {section === "users" && roles.data?.admin ? (
        <section className="governance-role-panel" aria-label="用户权限管理">
          <h3>角色与审核权限</h3>
          <p>
            普通用户管理个人资料，审核员处理公共投稿，管理员维护公共资料和角色。
          </p>
          {members.isError && <p role="alert">用户列表读取失败。</p>}
          {members.isPending ? (
            <p>正在读取用户…</p>
          ) : (
            <div className="governance-member-list">
              {members.data?.map((member) => (
                <Card key={member.username} className="governance-member">
                  <div>
                    <strong>{member.realName || member.username}</strong>
                    <p>{member.username}</p>
                    <Badge variant="outline">
                      {member.permissions.admin
                        ? "管理员"
                        : member.permissions.reviewer
                          ? "审核员"
                          : "普通用户"}
                    </Badge>
                  </div>
                  {!member.permissions.admin && (
                    <Button
                      variant="outline"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        void perform(
                          "role",
                          () =>
                            api.setReviewer(
                              member.username,
                              !member.permissions.reviewer,
                            ),
                          "用户审核权限已更新。",
                        )
                      }
                    >
                      {member.permissions.reviewer
                        ? "移除审核权限"
                        : "设为审核员"}
                    </Button>
                  )}
                </Card>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          {section === "private" && (
            <div className="governance-library-bar">
              <div>
                <Label htmlFor="private-library">选择个人知识库</Label>
                <select
                  id="private-library"
                  value={activeLibrary ?? ""}
                  onChange={(e) => {
                    setSelectedLibrary(Number(e.target.value));
                    setHits(null);
                  }}
                >
                  <option value="" disabled>
                    先创建一个知识库
                  </option>
                  {privateLibraries.map((lib) => (
                    <option key={lib.id} value={lib.id}>
                      {lib.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="governance-actions">
                <Button
                  variant="outline"
                  onClick={() =>
                    setLibraryDialog({ name: "", description: "" })
                  }
                >
                  <FolderPlus size={16} aria-hidden="true" />
                  新建知识库
                </Button>
                {active && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => setLibraryDialog({ ...active })}
                    >
                      编辑知识库
                    </Button>
                    <Button
                      variant="outline"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        if (window.confirm(`删除空知识库“${active.name}”？`))
                          void perform(
                            "delete-library",
                            async () => {
                              await api.deleteLibrary(active.id);
                              setSelectedLibrary(undefined);
                            },
                            "知识库已删除。",
                          );
                      }}
                    >
                      删除空库
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
          {libraries.isError && (
            <p role="alert">知识库列表读取失败，请刷新重试。</p>
          )}
          {section === "review" ? (
            <div className="governance-intro">
              <h3>待审核投稿</h3>
              <p>
                检查正文、来源和清洗结果后决定是否发布。通过时生成独立公共副本，本人投稿由其他审核员处理。
              </p>
            </div>
          ) : (
            <div className="governance-intro">
              <h3>
                {section === "public"
                  ? "系统知识库"
                  : (active?.name ?? "建立你的个人知识库")}
              </h3>
              <p>
                {section === "public"
                  ? "共享八股、面经与技术资料，所有登录用户均可查阅。"
                  : active?.description ||
                    "个人库仅自己可见；需要共享时，可主动投稿。"}
              </p>
              {papers.length > 0 && (
                <dl className="governance-library-stats">
                  <div><dt>资料</dt><dd>{papers.length} 份</dd></div>
                  <div><dt>分类</dt><dd>{categories} 类</dd></div>
                  <div><dt>知识片段</dt><dd>{papers.reduce((sum, document) => sum + document.chunkCount, 0)} 段</dd></div>
                </dl>
              )}
            </div>
          )}
          {section !== "review" && activeLibrary !== undefined && (
            <section className="governance-search" aria-label="当前知识库检索">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!query.trim()) return;
                  setSearching(true);
                  setError("");
                  api
                    .searchKnowledge(query, 6, activeLibrary)
                    .then(setHits)
                    .catch((ex) => setError(errorMessage(ex)))
                    .finally(() => setSearching(false));
                }}
              >
                <Input
                  aria-label="检索当前知识库"
                  placeholder="搜索知识点，如 TCP 三次握手"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <Button type="submit" disabled={searching}>
                  {searching ? "检索中…" : "检索当前库"}
                </Button>
                {(section === "private" || roles.data?.admin) && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      void perform(
                        "rebuild",
                        () => api.rebuildIndex(activeLibrary),
                        "当前知识库检索已更新。实时可用性以检索结果为准。",
                      )
                    }
                  >
                    <RefreshCcw size={16} aria-hidden="true" />
                    更新检索
                  </Button>
                )}
              </form>
              {hits !== null && (
                <div className="governance-hits">
                  {hits.length === 0 ? (
                    <p>当前知识库未找到相关内容。</p>
                  ) : (
                    hits.map((hit) => (
                      <Card key={hit.chunkKey}>
                        <strong>{hit.heading || "知识片段"}</strong>
                        <p>{hit.content}</p>
                      </Card>
                    ))
                  )}
                </div>
              )}
            </section>
          )}
          {listError && <p role="alert">{errorMessage(listError)}</p>}
          <div className={reader ? "governance-reader-layout" : undefined}>
            <div className={reader ? "governance-document-grid governance-document-list" : "governance-document-grid"}>
            {section === "private" && activeLibrary === undefined ? (
              <Card className="governance-empty">
                <BookOpen aria-hidden="true" />
                <p>为自己的八股、面经和项目笔记建一个知识库。</p>
                <Button
                  onClick={() =>
                    setLibraryDialog({ name: "", description: "" })
                  }
                >
                  创建个人知识库
                </Button>
              </Card>
            ) : loading ? (
              <p role="status">正在读取资料…</p>
            ) : rows.length === 0 ? (
              <Card className="governance-empty">
                <FileText aria-hidden="true" />
                <p>
                  {section === "review"
                    ? "暂无待审核投稿。"
                    : "当前知识库还没有资料。"}
                </p>
              </Card>
            ) : (
              rows.map((doc) => (
                <Card key={doc.id} className="governance-document">
                  <div className="governance-document-title">
                    <h4>{doc.title}</h4>
                    <Badge variant="outline">
                      {doc.visibility === "PUBLIC"
                        ? "系统公开"
                        : (statusLabel[doc.reviewStatus] ?? "仅自己可见")}
                    </Badge>
                  </div>
                  <p className="governance-document-meta">
                    {doc.category || "未分类"} ·{" "}
                    {doc.pageCount ? `${doc.pageCount} 页 · ` : ""}
                    {doc.chunkCount} 个片段
                  </p>
                  <p className="governance-source">
                    {doc.sourceNote || "尚未填写来源说明"}
                  </p>
                  {doc.cleaningSummary && (
                    <p className="governance-cleaning">{doc.cleaningSummary}</p>
                  )}
                  {doc.reviewNote && doc.visibility !== "PUBLIC" && (
                    <p className="governance-review-note">
                      审核反馈：{doc.reviewNote}
                    </p>
                  )}
                  {doc.indexStatus === "FAILED" && (
                    <p className="governance-review-note">
                      语义检索暂不可用，仍可阅读正文和进行文本检索。
                    </p>
                  )}
                  <div className="governance-document-actions">
                    {reader && papers.length > 1 && (
                      <Button
                        variant="ghost"
                        aria-pressed={reader.id === doc.id}
                        onClick={() => setReaderId(doc.id)}
                      >
                        {reader.id === doc.id ? "正在预览" : "预览片段"}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => openPreview(doc, section === "review")}
                    >
                      {section === "review" ? "阅读并审核" : "阅读资料"}
                    </Button>
                    {section === "private" && (
                      <>
                        {doc.reviewStatus === "PENDING" ? (
                          <Button
                            variant="outline"
                            disabled={Boolean(busy)}
                            onClick={() =>
                              void perform(
                                "cancel",
                                () => api.cancel(doc.id),
                                "已撤回投稿，资料仍保留在个人库。",
                              )
                            }
                          >
                            撤回投稿
                          </Button>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              disabled={Boolean(busy)}
                              onClick={() => {
                                setEdit(doc);
                                setError("");
                              }}
                            >
                              <Pencil size={15} aria-hidden="true" />
                              编辑说明
                            </Button>
                            {doc.reviewStatus !== "APPROVED" && (
                              <Button
                                variant="outline"
                                disabled={Boolean(busy)}
                                onClick={() => {
                                  setSubmit(doc);
                                  setConsent(false);
                                  setError("");
                                }}
                              >
                                投稿到系统库
                              </Button>
                            )}
                          </>
                        )}
                        <Button
                          variant="ghost"
                          disabled={
                            Boolean(busy) || doc.reviewStatus === "PENDING"
                          }
                          onClick={() => {
                            if (
                              window.confirm(
                                `删除个人资料“${doc.title}”？已发布的公共副本将保留。`,
                              )
                            )
                              void perform(
                                "delete",
                                () => api.deleteDocument(doc.id),
                                "个人资料已删除。",
                              );
                          }}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          删除
                        </Button>
                      </>
                    )}
                    {section === "public" && roles.data?.admin && (
                      <Button
                        variant="ghost"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          if (
                            window.confirm(
                              `下架公共资料“${doc.title}”？后续检索将不再使用。`,
                            )
                          )
                            void perform(
                              "remove-public",
                              () => api.deleteDocument(doc.id),
                              "公共资料已下架。",
                            );
                        }}
                      >
                        下架公共资料
                      </Button>
                    )}
                  </div>
                </Card>
              ))
            )}
            </div>
            {reader && (
              <Card className="governance-reader">
                <header>
                  <BookOpen size={19} aria-hidden="true" />
                  <div>
                    <h3>资料预览</h3>
                    {papers.length > 1 && <p>{reader.title}</p>}
                  </div>
                </header>
                {excerpt ? (
                  <div className="governance-reader-content">
                    <h4>{excerpt.heading || "正文片段"}</h4>
                    {excerpt.pageStart && (
                      <p className="governance-document-meta">原文第 {excerpt.pageStart} 页</p>
                    )}
                    <div className="governance-reader-excerpt">
                      <MathMarkdown content={previewText} emphasizeLead />
                    </div>
                  </div>
                ) : (
                  <p className="governance-document-meta">
                    {reader.chunkCount > 0 && readerContent.isPending ? "正在读取片段…" : "打开全文查看资料内容。"}
                  </p>
                )}
                <Button variant="outline" onClick={() => openPreview(reader)}>打开全文</Button>
              </Card>
            )}
          </div>
        </>
      )}

      <Dialog
        open={uploadOpen}
        onOpenChange={(open) => {
          if (!busy) setUploadOpen(open);
        }}
      >
        <DialogContent className="governance-dialog">
          <DialogHeader>
            <DialogTitle>上传到个人知识库</DialogTitle>
            <DialogDescription>
              支持 PDF（最多50MB）、UTF-8 TXT /
              Markdown（最多2MB）。导入后仅自己可见。
            </DialogDescription>
          </DialogHeader>
          <div className="governance-form">
            <Label htmlFor="knowledge-upload">学习资料文件</Label>
            <Input
              id="knowledge-upload"
              type="file"
              accept=".pdf,.txt,.md"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Label htmlFor="upload-library">存入知识库</Label>
            <select
              id="upload-library"
              value={selectedLibrary ?? ""}
              onChange={(e) =>
                setSelectedLibrary(
                  e.target.value ? Number(e.target.value) : undefined,
                )
              }
            >
              <option value="">默认个人知识库</option>
              {privateLibraries.map((lib) => (
                <option key={lib.id} value={lib.id}>
                  {lib.name}
                </option>
              ))}
            </select>
            <Label htmlFor="knowledge-title">标题</Label>
            <Input
              id="knowledge-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={256}
              placeholder="默认使用文件名"
            />
            <Label htmlFor="knowledge-category">分类</Label>
            <Input
              id="knowledge-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              maxLength={64}
              placeholder="八股 / 面经 / 项目笔记"
            />
            <Label htmlFor="knowledge-source">来源与分享授权说明</Label>
            <Textarea
              id="knowledge-source"
              value={sourceNote}
              onChange={(e) => setSourceNote(e.target.value)}
              maxLength={256}
              placeholder="如：本人原创学习笔记。投稿时需填写。"
            />
            <Label htmlFor="knowledge-password">PDF 密码（如有）</Label>
            <Input
              id="knowledge-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
            />
            {error && <p role="alert">{error}</p>}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={Boolean(busy)}
              onClick={() => setUploadOpen(false)}
            >
              取消
            </Button>
            <Button disabled={Boolean(busy) || !file} onClick={upload}>
              {busy === "upload" ? "清洗导入中…" : "导入个人库"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={libraryDialog !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setLibraryDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {libraryDialog?.id ? "编辑知识库" : "新建个人知识库"}
            </DialogTitle>
            <DialogDescription>
              按岗位、专题或项目整理自己的学习资料。
            </DialogDescription>
          </DialogHeader>
          <div className="governance-form">
            <Label htmlFor="library-name">知识库名称</Label>
            <Input
              id="library-name"
              maxLength={100}
              value={libraryDialog?.name ?? ""}
              onChange={(e) =>
                setLibraryDialog((v) =>
                  v ? { ...v, name: e.target.value } : v,
                )
              }
            />
            <Label htmlFor="library-description">说明</Label>
            <Textarea
              id="library-description"
              maxLength={500}
              value={libraryDialog?.description ?? ""}
              onChange={(e) =>
                setLibraryDialog((v) =>
                  v ? { ...v, description: e.target.value } : v,
                )
              }
            />
            {error && <p role="alert">{error}</p>}
          </div>
          <DialogFooter>
            <Button
              disabled={Boolean(busy) || !libraryDialog?.name.trim()}
              onClick={() => {
                if (!libraryDialog) return;
                void perform(
                  "library",
                  async () => {
                    const lib: KnowledgeLibrary = libraryDialog.id
                      ? await api.updateLibrary(
                          libraryDialog.id,
                          libraryDialog.name,
                          libraryDialog.description,
                        )
                      : await api.createLibrary(
                          libraryDialog.name,
                          libraryDialog.description,
                        );
                    setSelectedLibrary(lib.id);
                    setSection("private");
                    setLibraryDialog(null);
                  },
                  "知识库已保存。",
                );
              }}
            >
              保存知识库
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={edit !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setEdit(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑资料说明</DialogTitle>
            <DialogDescription>
              修改标题、分类和来源说明；正文仍保留导入时的清洗结果。
            </DialogDescription>
          </DialogHeader>
          <div className="governance-form">
            <Label htmlFor="edit-title">标题</Label>
            <Input
              id="edit-title"
              value={edit?.title ?? ""}
              maxLength={256}
              onChange={(e) =>
                setEdit((v) => (v ? { ...v, title: e.target.value } : v))
              }
            />
            <Label htmlFor="edit-category">分类</Label>
            <Input
              id="edit-category"
              value={edit?.category ?? ""}
              maxLength={64}
              onChange={(e) =>
                setEdit((v) => (v ? { ...v, category: e.target.value } : v))
              }
            />
            <Label htmlFor="edit-source">来源与分享授权说明</Label>
            <Textarea
              id="edit-source"
              value={edit?.sourceNote ?? ""}
              maxLength={256}
              onChange={(e) =>
                setEdit((v) => (v ? { ...v, sourceNote: e.target.value } : v))
              }
            />
            {error && <p role="alert">{error}</p>}
          </div>
          <DialogFooter>
            <Button
              disabled={Boolean(busy) || !edit?.title.trim()}
              onClick={() => {
                if (edit)
                  void perform(
                    "metadata",
                    async () => {
                      await api.updateMetadata(edit.id, {
                        title: edit.title,
                        category: edit.category ?? "",
                        sourceNote: edit.sourceNote ?? "",
                      });
                      setEdit(null);
                    },
                    "资料说明已更新。",
                  );
              }}
            >
              保存说明
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={submit !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setSubmit(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>投稿到系统知识库</DialogTitle>
            <DialogDescription>
              审核通过后，将生成所有登录用户可见的公共副本；原资料继续保留在个人库。
            </DialogDescription>
          </DialogHeader>
          <p>{submit?.title}</p>
          <p className="governance-source">
            来源说明：
            {submit?.sourceNote || "请先编辑资料，补充来源与授权说明。"}
          </p>
          <label className="governance-consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              我确认有权分享这份资料，并已检查、移除个人隐私及保密信息。
            </span>
          </label>
          {error && <p role="alert">{error}</p>}
          <DialogFooter>
            <Button
              disabled={
                Boolean(busy) || !consent || !submit?.sourceNote?.trim()
              }
              onClick={() => {
                if (submit)
                  void perform(
                    "submit",
                    async () => {
                      await api.submit(submit.id);
                      setSubmit(null);
                    },
                    "投稿已提交，审核前不会进入公共库。",
                  );
              }}
            >
              提交审核
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPreview(null);
        }}
      >
        <DialogContent className="governance-dialog governance-content-dialog">
          <DialogHeader>
            <DialogTitle>{preview?.document.title}</DialogTitle>
            <DialogDescription>
              {preview?.document.sourceNote || "未填写来源说明"}
            </DialogDescription>
          </DialogHeader>
          <p className="governance-cleaning">
            {preview?.document.cleaningSummary}
          </p>
          {content.isPending ? (
            <p role="status">正在读取正文…</p>
          ) : content.isError ? (
            <p role="alert">{errorMessage(content.error)}</p>
          ) : (
            <div className="governance-chunks">
              {content.data?.items.map((chunk) => (
                <section key={chunk.id}>
                  <h4>
                    片段 {chunk.chunkSeq}
                    {chunk.pageStart ? ` · PDF第${chunk.pageStart}页` : ""}
                    {chunk.heading ? ` · ${chunk.heading}` : ""}
                  </h4>
                  <p>{chunk.content}</p>
                </section>
              ))}
            </div>
          )}
          <div className="governance-pagination">
            <Button
              variant="outline"
              disabled={contentPage === 1 || content.isFetching}
              onClick={() => setContentPage((v) => v - 1)}
            >
              上一页
            </Button>
            <span>
              第 {contentPage} /{" "}
              {Math.max(1, Math.ceil((content.data?.total ?? 0) / 20))} 页
            </span>
            <Button
              variant="outline"
              disabled={
                contentPage * 20 >= (content.data?.total ?? 0) ||
                content.isFetching
              }
              onClick={() => setContentPage((v) => v + 1)}
            >
              下一页
            </Button>
          </div>
          {preview?.review && (
            <>
              <Label htmlFor="review-note">审核意见（驳回时必填）</Label>
              <Textarea
                id="review-note"
                value={reviewNote}
                maxLength={500}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="核查来源、内容质量、重复情况和隐私后填写"
              />
              {preview.document.ownerId === roles.data?.userId && (
                <p>本人投稿需由其他审核员处理。</p>
              )}
              {error && <p role="alert">{error}</p>}
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={
                    Boolean(busy) ||
                    !reviewNote.trim() ||
                    preview.document.ownerId === roles.data?.userId
                  }
                  onClick={() => review(false)}
                >
                  驳回并反馈
                </Button>
                <Button
                  disabled={
                    Boolean(busy) ||
                    content.isError ||
                    content.isPending ||
                    preview.document.ownerId === roles.data?.userId
                  }
                  onClick={() => review(true)}
                >
                  {busy === "review" ? "处理中…" : "通过并发布"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
