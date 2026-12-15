import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
  Sparkles,
} from "lucide-react";
import {
  questionBankService,
  type QuestionBankItem,
} from "@/services/questionBankService";
import MathMarkdown from "@/components/chat/MathMarkdown";
import QuestionBookmarkButton from "@/components/interview/QuestionBookmarkButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

const PAGE_SIZE = 9;
const difficulty: Record<number, string> = {
  1: "容易",
  2: "一般",
  3: "中等",
  4: "较难",
  5: "困难",
};

export default function QuestionCardsPanel() {
  const [category, setCategory] = useState("");
  const [skill, setSkill] = useState("");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState({ text: "", semantic: false });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<QuestionBankItem | null>(null);
  const categories = useQuery({
    queryKey: ["study-categories"],
    queryFn: questionBankService.countByCategory,
  });
  const skills = useQuery({
    queryKey: ["study-skills", category],
    queryFn: () => questionBankService.countBySkillTag(category || undefined),
  });
  const questions = useQuery({
    queryKey: ["study-questions", category, skill, page, search],
    queryFn: async () => {
      if (search.semantic && search.text) {
        const hits = await questionBankService.searchQuestions(
          [category, skill, search.text].filter(Boolean).join(" "),
          20,
        );
        const matching = hits
          .filter(
            (hit) =>
              (!category || hit.category === category) &&
              (!skill || hit.skillTag === skill),
          )
          .slice(0, PAGE_SIZE);
        const records = (
          await Promise.all(
            matching.map((hit) => questionBankService.getQuestion(hit.id)),
          )
        ).filter((item) => item.status === 1);
        return { records, total: records.length };
      }
      return questionBankService.pageQuestions({
        pageNum: page,
        pageSize: PAGE_SIZE,
        category: category || undefined,
        skillTag: skill || undefined,
        keyword: search.text || undefined,
        status: 1,
      });
    },
  });
  const submit = (event?: FormEvent, semantic = false) => {
    event?.preventDefault();
    setSearch({ text: input.trim(), semantic });
    setPage(1);
  };
  const records = questions.data?.records ?? [];
  const total = questions.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const clear = () => {
    setCategory("");
    setSkill("");
    setInput("");
    setSearch({ text: "", semantic: false });
    setPage(1);
  };
  return (
    <section
      className="study-questions"
      aria-labelledby="study-questions-title"
    >
      <div className="study-zone-heading">
        <div>
          <span className="study-eyebrow">QUESTION CARDS</span>
          <h2 id="study-questions-title">一道题，一份清晰的解答。</h2>
          <p>先想想自己会怎么答，再读参考解答；想反复练的题可以收藏。</p>
        </div>
        <span className="study-result-count">
          {questions.isPending
            ? "正在整理题卡…"
            : `${total} 道${search.semantic ? "相关" : ""}题目`}
        </span>
      </div>
      <div className="study-filter-panel">
        <div className="study-filter-selects">
          <label>
            岗位方向
            <select
              aria-label="岗位方向"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setSkill("");
                setPage(1);
              }}
            >
              <option value="">全部岗位</option>
              {Object.entries(categories.data ?? {}).map(([name, count]) => (
                <option key={name} value={name}>
                  {name} · {count}
                </option>
              ))}
            </select>
          </label>
          <label>
            技术分类
            <select
              aria-label="技术分类"
              value={skill}
              onChange={(e) => {
                setSkill(e.target.value);
                setPage(1);
              }}
            >
              <option value="">全部技术</option>
              {Object.entries(skills.data ?? {}).map(([name, count]) => (
                <option key={name} value={name}>
                  {name} · {count}
                </option>
              ))}
            </select>
          </label>
        </div>
        <form
          className="study-question-search"
          onSubmit={(event) => submit(event)}
        >
          <label htmlFor="study-question-search">查找题目</label>
          <div>
            <Input
              id="study-question-search"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入关键词，或描述想练的考点"
            />
            <Button disabled={questions.isFetching} type="submit">
              <Search size={15} aria-hidden="true" />
              搜索
            </Button>
            <Button
              disabled={questions.isFetching || !input.trim()}
              variant="outline"
              type="button"
              onClick={() => submit(undefined, true)}
            >
              <Sparkles size={15} aria-hidden="true" />
              智能找题
            </Button>
          </div>
        </form>
      </div>
      {(categories.error || skills.error) && (
        <p role="alert" className="study-notice">
          筛选分类加载失败，仍可搜索题目。
          <Button
            variant="link"
            onClick={() => {
              void categories.refetch();
              void skills.refetch();
            }}
          >
            重试分类
          </Button>
        </p>
      )}
      {(category || skill || search.text) && (
        <div className="study-active-filters">
          <span>
            {[
              category,
              skill,
              search.text &&
                `${search.semantic ? "智能查找" : "关键词"}：${search.text}`,
            ]
              .filter(Boolean)
              .join(" / ")}
          </span>
          <button type="button" onClick={clear}>
            清除筛选
          </button>
        </div>
      )}
      {questions.isPending ? (
        <div className="study-card-grid" aria-label="正在加载题目">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-72 rounded-xl" />
          ))}
        </div>
      ) : questions.error ? (
        <div className="study-empty" role="alert">
          <p>题目加载失败，请稍后重试。</p>
          <Button variant="outline" onClick={() => void questions.refetch()}>
            重新加载题目
          </Button>
        </div>
      ) : records.length === 0 ? (
        <div className="study-empty">
          <h3>还没有找到符合条件的题目</h3>
          <p>可以换个关键词，或清除筛选看看其他题目。</p>
          <Button variant="outline" onClick={clear}>
            查看全部题目
          </Button>
        </div>
      ) : (
        <div className="study-card-grid">
          {records.map((question) => (
            <article
              className="study-question-card"
              key={question.id}
              aria-label={`面试题：${question.questionText}`}
            >
              <div className="study-card-meta">
                <span>{question.skillTag || question.category}</span>
                <span>{difficulty[question.difficulty] ?? "未标难度"}</span>
              </div>
              <div className="study-card-question">
                <span className="study-content-label">题目</span>
                <h3>{question.questionText}</h3>
              </div>
              <div className="study-card-answer">
                <span className="study-content-label">参考解答</span>
                {question.referenceAnswer?.trim() ? (
                  <div className="study-answer-excerpt">
                    <MathMarkdown content={question.referenceAnswer} emphasizeLead />
                  </div>
                ) : (
                  <p className="study-missing-answer">
                    这道题暂未整理参考解答，可以先收藏练习。
                  </p>
                )}
              </div>
              <footer>
                <Button
                  variant="ghost"
                  onClick={() => setSelected(question)}
                  aria-label={`查看完整解答：${question.questionText}`}
                >
                  查看完整解答
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Button>
                <QuestionBookmarkButton
                  id={question.id}
                  question={question.questionText}
                />
              </footer>
            </article>
          ))}
        </div>
      )}
      {!questions.isPending && !questions.error && total > 0 && (
        <div className="study-pagination">
          <Button
            variant="outline"
            disabled={page <= 1 || questions.isFetching}
            onClick={() => setPage((value) => value - 1)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            上一页
          </Button>
          <span>
            {search.semantic
              ? `找到 ${total} 道相关题目`
              : `第 ${page} / ${totalPages} 页 · 共 ${total} 题`}
          </span>
          <Button
            variant="outline"
            disabled={
              search.semantic || page >= totalPages || questions.isFetching
            }
            onClick={() => setPage((value) => value + 1)}
          >
            下一页
            <ChevronRight size={15} aria-hidden="true" />
          </Button>
        </div>
      )}
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="study-answer-dialog max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="pr-5 leading-relaxed">
              {selected?.questionText}
            </DialogTitle>
            <DialogDescription>
              {selected?.category} · {selected?.skillTag} · 参考解答与回答要点
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="study-full-answer">
              <section>
                <h3>参考解答</h3>
                {selected.referenceAnswer?.trim() ? (
                  <MathMarkdown content={selected.referenceAnswer} emphasizeLead />
                ) : (
                  <p>暂未整理参考解答。</p>
                )}
              </section>
              {Array.isArray(selected.scoringPoints) &&
                selected.scoringPoints.length > 0 && (
                  <section>
                    <h3>回答要点</h3>
                    <ol className="study-answer-points">
                      {selected.scoringPoints.map((point, i) => (
                        <li key={i}>
                          <MathMarkdown content={point} emphasizeLead />
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
              <section className="study-answer-source">
                <h3>资料来源</h3>
                <p>{selected.source || "暂未标注来源"}</p>
              </section>
              <QuestionBookmarkButton
                id={selected.id}
                question={selected.questionText}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
