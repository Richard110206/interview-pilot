import { generateRequestId } from "@/hooks/interview/shared/interviewUtils";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  Bookmark,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Target,
  BookOpen,
  Loader2,
  History,
  MessageSquareText,
  ChevronDown,
  ChevronRight,
  PenLine,
} from "lucide-react";
import MathMarkdown from "@/components/chat/MathMarkdown";
import {
  learningService,
  type StudyItem,
  type Source,
} from "@/services/learningService";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SourceViewer } from "@/components/interview/report/InterviewSourcesPanel";
import { ROUTES } from "@/lib/constants";
import StudyArtwork from "@/components/brand/StudyArtwork";
import ReviewCoachPanel from "@/components/learning/ReviewCoachPanel";
import {
  studyCategories,
  studyCategory,
  studyLabel,
} from "@/lib/studyCategory";
import "./learning-review.css";

const studyStatusIcons = {
  wrong: CircleAlert,
  weak: Target,
  mastered: CircleCheck,
  unanswered: CircleHelp,
  favorite: Bookmark,
};

function StudyStatus({ score, className }: { score: number | null; className: string }) {
  const tone = studyCategory(score);
  const Icon = studyStatusIcons[tone];
  return (
    <span className={className} data-tone={tone}>
      <Icon size={15} aria-hidden="true" />
      {studyLabel(score)}
    </span>
  );
}

const labels: Record<string, string> = {
  accuracy: "技术准确性",
  completeness: "要点完整性",
  reasoning: "分析与取舍",
  expression: "表达清晰度",
};
export function PracticeWorkspace({ item }: { item: StudyItem }) {
  const client = useQueryClient();
  const [answer, setAnswer] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [favoriteError, setFavoriteError] = useState("");
  const request = useRef<{ answer: string; id: string } | null>(null);
  const history = useQuery({
    queryKey: ["learning-attempts", item.id],
    queryFn: () => learningService.attempts(item.id),
  });
  const favorite = useMutation({
    mutationFn: () => learningService.favorite(item.id, !item.favorite),
    onSuccess: async () => {
      setFavoriteError("");
      await client.invalidateQueries({ queryKey: ["learning-items"] });
      await client.invalidateQueries({ queryKey: ["learning-item", item.id] });
      await client.invalidateQueries({ queryKey: ["learning-summary"] });
    },
    onError: (e) => setFavoriteError(e.message),
  });
  const grade = useMutation({
    mutationFn: async () => {
      if (!request.current || request.current.answer !== answer)
        request.current = { answer, id: generateRequestId() };
      return learningService.submit(item.id, answer, request.current.id);
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["learning-items"] }),
        client.invalidateQueries({ queryKey: ["learning-summary"] }),
        client.invalidateQueries({ queryKey: ["learning-item", item.id] }),
        client.invalidateQueries({ queryKey: ["learning-attempts", item.id] }),
      ]);
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (answer.trim() && !grade.isPending) grade.mutate();
  };
  return (
    <section
      className="practice-workspace"
      id="practice-workspace"
      aria-labelledby="practice-question-heading"
    >
      <div className="review-question-toolbar">
        <StudyStatus score={item.latestScore} className="review-status-badge" />
        <span className="review-latest-score">
          最新得分 <strong>{item.latestScore ?? "—"}</strong>
          {item.latestScore != null && " / 100"}
        </span>
        <Button
          variant="ghost"
          size="sm"
          disabled={favorite.isPending}
          onClick={() => favorite.mutate()}
        >
          <Bookmark
            size={14}
            className="mr-2"
            fill={item.favorite ? "currentColor" : "none"}
          />
          {item.favorite ? "已收藏" : "收藏"}
        </Button>
      </div>
      {favoriteError && (
        <p role="alert" className="text-sm text-destructive">
          {favoriteError}
        </p>
      )}
      <h2
        id="practice-question-heading"
        className="mt-4 text-lg font-semibold leading-8"
      >
        {item.question}
      </h2>
      <details className="review-previous-block">
        <summary>
          <span className="review-block-icon">
            <MessageSquareText size={18} aria-hidden="true" />
          </span>
          <span>
            <strong>查看上次作答与反馈</strong>
            <small>对照原回答，找到这次需要补充的内容</small>
          </span>
          <ChevronDown
            size={17}
            className="review-disclosure-arrow"
            aria-hidden="true"
          />
        </summary>
        <div className="review-previous-content">
          <section className="review-previous-answer">
            <h3>你的作答</h3>
            <p>{item.answer || "尚未作答"}</p>
          </section>
          <section className="review-previous-feedback">
            <h3>面试反馈</h3>
            {item.feedback ? (
              <MathMarkdown content={item.feedback} />
            ) : (
              <p>这道题暂时没有上次反馈。</p>
            )}
          </section>
        </div>
      </details>
      <ReviewCoachPanel item={item} />
      <section
        className="review-block review-practice-block"
        aria-labelledby="review-practice-heading"
      >
        <header className="review-step-heading">
          <span>
            <PenLine size={18} aria-hidden="true" />
          </span>
          <div>
            <h3 id="review-practice-heading">合上参考，再答一遍</h3>
            <p>用自己的话说明原理、项目实现和取舍。</p>
          </div>
        </header>
        <form className="mt-5" onSubmit={submit}>
          <label htmlFor="practice-answer" className="text-sm font-medium">
            这一次，你会怎样回答？
          </label>
          <Textarea
            id="practice-answer"
            className="mt-3 min-h-44"
            maxLength={12000}
            value={answer}
            disabled={grade.isPending}
            onChange={(event) => {
              setAnswer(event.target.value);
              if (grade.data) grade.reset();
            }}
            placeholder="围绕问题说明原理、做法和取舍…"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button disabled={!answer.trim() || grade.isPending}>
              {grade.isPending ? (
                <>
                  <Loader2 size={15} className="mr-2 animate-spin" />
                  正在评分…
                </>
              ) : grade.isError ? (
                "重试本次评分"
              ) : (
                "提交练习回答"
              )}
            </Button>
            <span className="text-xs text-muted-foreground">
              按四维标准评分，不影响原面试报告
            </span>
          </div>
        </form>
        {grade.error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {grade.error.message}。重试会沿用同一次请求。
          </p>
        )}
        {grade.data && (
          <div className="practice-result" role="status" data-tone={studyCategory(grade.data.score)}>
            <StudyStatus score={grade.data.score} className="review-status-badge" />
            <h3 className="mt-2 font-semibold">
              本次练习 {grade.data.score} 分
              {grade.data.previousScore != null
                ? ` · 上次 ${grade.data.previousScore} 分`
                : ""}
            </h3>
            <MathMarkdown content={grade.data.feedback} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {Object.entries(grade.data.dimensions).map(([key, value]) => (
                <div key={key}>
                  <p className="flex justify-between text-xs">
                    <span>{labels[key] ?? key}</span>
                    <span>{value}</span>
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
                    <div
                      style={{ width: `${value}%` }}
                      className="h-full bg-primary"
                    />
                  </div>
                </div>
              ))}
            </div>
            {grade.data.missing_points?.length > 0 && (
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">
                {grade.data.missing_points.map((point, index) => (
                  <li key={index}>{point}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
      <div className="review-support-grid">
        <section
          className="review-block review-sources-block"
          aria-labelledby="review-sources-heading"
        >
          <header className="review-block-heading">
            <span className="review-block-icon">
              <BookOpen size={18} aria-hidden="true" />
            </span>
            <div>
              <h3 id="review-sources-heading">参考资料</h3>
              <p>查看本题引用的内容与出处。</p>
            </div>
            <span className="review-section-count">
              {item.sources.length} 份
            </span>
          </header>
          {item.sources.length ? (
            <div className="review-source-list">
              {item.sources.map((s) => (
                <button
                  type="button"
                  key={s.kind + s.id}
                  onClick={() => setSource(s)}
                  className="review-source-card"
                >
                  <BookOpen size={16} aria-hidden="true" />
                  <span>
                    <strong>
                      {s.kind === "code"
                        ? "项目源码"
                        : s.kind === "knowledge"
                          ? "知识资料"
                          : "原题"}{" "}
                      · #{s.id}
                    </strong>
                    <span>
                      {s.kind === "code"
                        ? s.filePath || s.title
                        : s.title || "查看参考内容"}
                    </span>
                    {s.pageStart && (
                      <small>
                        第 {s.pageStart}
                        {s.pageEnd && s.pageEnd !== s.pageStart
                          ? `—${s.pageEnd}`
                          : ""}{" "}
                        页
                      </small>
                    )}
                  </span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <p className="review-support-empty">
              本题暂未关联参考资料，可以在上方补充项目源码。
            </p>
          )}
        </section>
        <section
          className="review-block review-history-block"
          aria-labelledby="review-history-heading"
        >
          <header className="review-block-heading">
            <span className="review-block-icon">
              <History size={18} aria-hidden="true" />
            </span>
            <div>
              <h3 id="review-history-heading">这道题的练习记录</h3>
              <p>每一次作答，都会留下进步的轨迹。</p>
            </div>
            <span className="review-section-count">
              {history.data?.length ?? 0} 次
            </span>
          </header>
          {history.isLoading ? (
            <p className="mt-3 text-xs text-muted-foreground">
              正在读取练习记录…
            </p>
          ) : history.error ? (
            <Button variant="link" onClick={() => void history.refetch()}>
              读取失败，点击重试
            </Button>
          ) : !history.data?.length ? (
            <div className="review-history-empty">
              <History size={24} aria-hidden="true" />
              <strong>还没有专项练习记录</strong>
              <p>完成上方作答后，这里会记录练习时间和得分，方便回看进步。</p>
            </div>
          ) : (
            <ol className="review-attempt-list">
              {history.data.map((attempt) => {
                let score: unknown;
                try {
                  score = JSON.parse(attempt.resultJson).score;
                } catch {
                  score = "—";
                }
                return (
                  <li className="review-attempt-row" key={attempt.id}>
                    <time>
                      {new Date(attempt.createdAt).toLocaleString("zh-CN")}
                    </time>
                    <strong>{String(score)} 分</strong>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
      <SourceViewer source={source} onClose={() => setSource(null)} />
    </section>
  );
}

export default function LearningPage() {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const selected = params.get("item");
  const filter = params.get("view") || (selected ? "all" : "wrong");
  const [search, setSearch] = useState("");
  const history = useQuery({
    queryKey: ["learning-history"],
    queryFn: learningService.history,
    refetchOnWindowFocus: false,
  });
  const summary = useQuery({
    queryKey: ["learning-summary"],
    queryFn: learningService.summary,
  });
  const items = useQuery({
    queryKey: ["learning-items", filter],
    queryFn: () => learningService.items(filter),
    refetchOnWindowFocus: false,
  });
  const selection = useQuery({
    queryKey: ["learning-item", selected],
    queryFn: () => learningService.item(selected!),
    enabled: Boolean(selected),
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (history.isSuccess) {
      void client.invalidateQueries({ queryKey: ["learning-items"] });
      void client.invalidateQueries({ queryKey: ["learning-summary"] });
    }
  }, [history.dataUpdatedAt, history.isSuccess, client]);
  useEffect(() => {
    if (!selected && items.data?.length)
      setParams({ item: items.data[0].id, view: filter }, { replace: true });
  }, [selected, items.data, setParams, filter]);
  const rows = (items.data ?? []).filter((item) =>
    item.question.toLowerCase().includes(search.toLowerCase()),
  );
  const group = studyCategories.find((c) => c.id === filter);
  return (
    <div className="library-page learning-review-page h-full overflow-y-auto">
      <div className="library-shell mx-auto max-w-6xl">
        <header className="page-heading flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="review-eyebrow">REVIEW & PRACTICE</span>
            <h1 className="app-title">我的练习</h1>
            <p className="app-subtitle mt-2">
              先补知识，再讲清项目，最后用一次作答验证。
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to={ROUTES.interviewIntro}>开始新的面试</Link>
          </Button>
        </header>
        <section className="review-category-grid" aria-label="练习分区">
          {studyCategories.map((category) => {
            const Icon = studyStatusIcons[category.tone];
            return (
              <button
                type="button"
                key={category.id}
                data-tone={category.tone}
                aria-pressed={filter === category.id}
                onClick={() => {
                  setSearch("");
                  setParams({ view: category.id });
                }}
              >
                <span><Icon size={17} aria-hidden="true" />{category.label}</span>
                <strong>{summary.data?.[category.id] ?? "—"}</strong>
                <small>{category.description}</small>
              </button>
            );
          })}
        </section>
        {summary.error && (
          <p role="alert">
            分区数量读取失败。
            <Button variant="link" onClick={() => void summary.refetch()}>
              重试
            </Button>
          </p>
        )}
        <div className="review-workbench-heading">
          <div>
            <h2>{group?.label || "全部练习"}</h2>
            <p>
              {group?.description || "所有面试题与收藏题"} · 按最新作答成绩归类
            </p>
          </div>
          <button
            type="button"
            aria-pressed={filter === "all"}
            onClick={() => {
              setSearch("");
              setParams({ view: "all" });
            }}
          >
            查看全部 {summary.data?.all ?? ""} 题
          </button>
        </div>
        <div className="learning-workbench">
          <aside className="learning-item-rail review-item-rail">
            <label className="review-list-search">
              查找本分区题目
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="输入题目关键词"
              />
            </label>
            <nav aria-label="练习题目列表" className="learning-item-list">
              {items.isLoading ? (
                <p role="status">正在读取题目…</p>
              ) : items.error ? (
                <p role="alert">
                  {items.error.message}
                  <Button variant="link" onClick={() => void items.refetch()}>
                    重试
                  </Button>
                </p>
              ) : !rows.length ? (
                <p className="review-list-empty">
                  {search
                    ? "没有匹配的题目，换个关键词试试。"
                    : "这个分区还没有题目。可查看全部练习，或从题库收藏一道题。"}
                </p>
              ) : (
                rows.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    data-tone={studyCategory(item.latestScore)}
                    aria-current={selected === item.id ? "true" : undefined}
                    onClick={() => setParams({ item: item.id, view: filter })}
                  >
                    <StudyStatus score={item.latestScore} className="review-item-category" />
                    <span className="review-item-question">
                      {item.question}
                    </span>
                    <span className="review-item-meta">
                      <span>{item.favorite ? "已收藏" : "面试复习"}</span>
                      <strong>
                        {item.latestScore == null
                          ? "未答"
                          : `${item.latestScore} 分`}
                      </strong>
                    </span>
                  </button>
                ))
              )}
            </nav>
          </aside>
          <div className="min-w-0">
            {selection.isLoading ? (
              <p className="p-8" role="status">
                正在读取题目…
              </p>
            ) : selection.error ? (
              <p role="alert" className="p-8">
                {selection.error.message}
                <Button variant="link" onClick={() => void selection.refetch()}>
                  重试
                </Button>
              </p>
            ) : selection.data ? (
              <PracticeWorkspace
                key={selection.data.id}
                item={selection.data}
              />
            ) : (
              <div className="practice-workspace practice-welcome">
                <StudyArtwork />
                <h2 className="display-heading text-2xl">
                  选择一道题，开始复习。
                </h2>
                <p className="mt-4">
                  先看回答方向，再结合代码讲清实现，最后重新作答。
                </p>
              </div>
            )}
          </div>
        </div>
        <details className="learning-comparison review-comparison">
          <summary>
            <strong>成长记录</strong>
            <span>最近 20 场面试对比，点击展开</span>
          </summary>
          {history.isLoading ? (
            <p>正在读取记录…</p>
          ) : history.error ? (
            <p role="alert">
              {history.error.message}
              <Button variant="link" onClick={() => void history.refetch()}>
                重试
              </Button>
            </p>
          ) : !history.data?.length ? (
            <p>完成一次面试后，会在这里保留成绩记录。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="learning-history-table">
                <thead>
                  <tr>
                    <th>面试日期</th>
                    <th>岗位方向</th>
                    <th>已答主问题</th>
                    <th>回答均分</th>
                    <th>评分版本</th>
                    <th>同方向同版本变化</th>
                  </tr>
                </thead>
                <tbody>
                  {history.data.map((row, index) => {
                    const previous = history.data
                      .slice(index + 1)
                      .find(
                        (other) =>
                          other.direction === row.direction &&
                          other.gradingPolicy === row.gradingPolicy,
                      );
                    const delta = previous
                      ? row.interviewScore - previous.interviewScore
                      : null;
                    return (
                      <tr key={row.sessionId}>
                        <td>
                          <Link
                            to={`${ROUTES.interviewReport}?sessionId=${encodeURIComponent(row.sessionId)}`}
                          >
                            {row.date
                              ? new Date(row.date).toLocaleDateString("zh-CN")
                              : "查看报告"}
                          </Link>
                        </td>
                        <td>{row.direction || "未标注"}</td>
                        <td>{row.primaryCount}</td>
                        <td>{row.interviewScore} 分</td>
                        <td>
                          {row.gradingPolicy === "text-v1"
                            ? "四维 v1"
                            : "历史评分"}
                        </td>
                        <td>
                          {delta == null
                            ? "—"
                            : `${delta > 0 ? "+" : ""}${delta} 分`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </details>
      </div>
    </div>
  );
}
