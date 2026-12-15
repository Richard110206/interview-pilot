import { generateRequestId } from "@/hooks/interview/shared/interviewUtils";
import MathMarkdown from "@/components/chat/MathMarkdown";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Code2, Loader2, Send, Upload } from "lucide-react";
import { learningService, type StudyItem, type Source } from "@/services/learningService";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SourceViewer, sourceLabel } from "@/components/interview/report/InterviewSourcesPanel";
import ReviewDiagram from "./ReviewDiagram";
import { diagramLabel, outlineDiagram } from "./reviewDiagramLayout";

function reviewKeywords(outline: string[], reference: string, spoken: string) {
  const technicalName = /\b(?:Spring Boot|Spring MVC|MySQL|PostgreSQL|WebSocket|Redis|Redisson|MongoDB|Docker|Kubernetes|Neo4j|GitHub|Java|HTTP|HTTPS|TCP|UDP|SQL|JVM|JDK|API|REST|JSON|Lua|TTL|SSE|RAG|RRF|MVCC|CAS|AOP|IOC|SETNX|HSETNX)\b/gu;
  const topics = outline.flatMap((step) => {
    const label = diagramLabel(step)
      .replace(/^(?:第[一二三四五六七八九十\d]+步|步骤\s*[一二三四五六七八九十\d]+|\d+)[：:、.，,]\s*/u, "")
      .split(/——|[：:，,。；;]/u, 1)[0].trim();
    return label.length >= 2 && label.length <= 16 ? [label] : [];
  });
  const answer = [...outline, reference, spoken].join("\n");
  const concepts = answer.match(/幂等键|分布式锁|并发控制|锁内二次校验|重试回放|请求回放|事务隔离|事务回滚|缓存击穿|索引下推|连接池|一致性哈希|最长公共子序列/gu) ?? [];
  const names = answer.match(technicalName) ?? [];
  return [...new Set([...concepts, ...names, ...topics])].slice(0, 10);
}

export default function ReviewCoachPanel({ item }: { item: StudyItem }) {
  const client = useQueryClient();
  const [tab, setTab] = useState<"guide" | "spoken" | "diagram" | "chat">("guide");
  const [diagramTab, setDiagramTab] = useState<"answer" | "structure">("answer");
  const [message, setMessage] = useState("");
  const [repository, setRepository] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [localError, setLocalError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef<{ message: string; id: string } | null>(null);
  const queryKey = ["learning-coach", item.id];
  const conversation = useQuery({ queryKey, queryFn: () => learningService.coach(item.id), retry: false, refetchOnWindowFocus: false });
  const project = useQuery({ queryKey: ["learning-coach-project", item.id], queryFn: () => learningService.coachProject(item.id), retry: false });
  const coach = useMutation({
    mutationFn: (text: string) => {
      if (!request.current || request.current.message !== text) request.current = { message: text, id: generateRequestId() };
      return learningService.askCoach(item.id, text, request.current.id);
    },
    onSuccess: data => { client.setQueryData(queryKey, data); request.current = null; setMessage(""); },
  });
  const attach = useMutation({
    mutationFn: (input: File | string) => typeof input === "string" ? learningService.attachRepository(item.id, input) : learningService.attachZip(item.id, input),
    onSuccess: async data => { client.setQueryData(["learning-coach-project", item.id], data); request.current = null; coach.reset(); await client.invalidateQueries({ queryKey }); },
  });
  const guide = conversation.data?.guide;
  const answerDiagram = guide && outlineDiagram(guide.outline);
  const structureDiagram = guide?.diagram?.nodes?.length ? guide.diagram : undefined;
  const structureLabel = guide?.hasCode ? "项目结构图" : "知识结构图";
  const activeDiagram = diagramTab === "structure" && structureDiagram ? structureDiagram : answerDiagram;
  const keywords = guide ? reviewKeywords(guide.outline, guide.referenceAnswer, guide.spokenAnswer) : [];
  const reference = item.sources.find(s => s.referenceAnswer?.trim());
  const busy = coach.isPending || attach.isPending;
  const send = (event: FormEvent) => { event.preventDefault(); if (message.trim() && !busy) coach.mutate(message.trim()); };
  return <section className="review-coach" aria-labelledby="review-coach-heading">
    <header className="review-step-heading"><span>01</span><div><h3 id="review-coach-heading">先弄清楚，怎样回答</h3><p>看关键要点，结合项目整理成自己的表达。</p></div></header>
    <details className="review-project" open={guide ? undefined : true}>
      <summary><Code2 size={17} />结合我的项目{project.data?.status === "READY" ? ` · 已读取 ${project.data.fileCount} 个文件` : " · 可选"}</summary>
      <p>项目题可以提供公开 GitHub 链接或源码 ZIP，教练会引用实际文件与行号，整理口述稿和结构图。</p>
      <div className="review-project-input"><input aria-label="复习使用的 GitHub 仓库" value={repository} onChange={e=>setRepository(e.target.value)} placeholder="https://github.com/用户名/仓库，可补充负责模块" disabled={busy} />
        <Button type="button" variant="outline" disabled={busy || !repository.trim()} onClick={()=>attach.mutate(repository.trim())}>读取仓库</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={()=>fileInput.current?.click()}><Upload size={15} />上传源码 ZIP</Button>
        <input ref={fileInput} type="file" accept=".zip" className="hidden" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;if(file.size>10*1024*1024){setLocalError("请选择10MB以内的源码ZIP。");return;}setLocalError("");attach.mutate(file);}} />
      </div>
      {attach.isPending && <p role="status">正在读取源码，请稍候…</p>}
      {project.data?.status === "READY" && <p className="review-project-ready">已读取 {project.data.fileCount} 个文件 / {project.data.chunkCount} 个片段 · 现在可以生成结合项目的回答。</p>}
      {(attach.error || localError || project.error) && <p role="alert" className="text-destructive">{attach.error?.message || localError || project.error?.message}</p>}
    </details>
    {!guide && reference && <article className="review-reference"><h4><BookOpen size={16} />题库已有参考答案</h4><MathMarkdown content={reference.referenceAnswer ?? ""} emphasizeLead />{reference.scoringPoints && <MathMarkdown content={`评分要点：${reference.scoringPoints}`} />}</article>}
    {!guide && <div className="review-guide-empty"><p>{reference ? "可以继续整理成适合这道题的口述版本。" : "先生成一份回答指南，了解应该讲哪些要点；项目代码可以稍后补充。"}</p><Button disabled={busy || conversation.isLoading} onClick={()=>coach.mutate("")}>{coach.isPending ? <Loader2 size={16} className="animate-spin" /> : <BookOpen size={16} />}{coach.isPending ? "正在整理回答…" : "生成回答指南"}</Button></div>}
    {conversation.error && <p role="alert">{conversation.error.message}<Button variant="link" onClick={()=>void conversation.refetch()}>重新读取</Button></p>}
    {coach.error && <p role="alert" className="review-coach-error">{coach.error.message}，可重试本次请求。<Button variant="link" disabled={busy} onClick={()=>coach.mutate(request.current?.message ?? "")}>重试</Button></p>}
    {guide && <>
      <div className="review-guide-tabs" role="group" aria-label="回答指南视图">{([["guide","回答方向"],["spoken","面试口述稿"],["diagram","思路与结构图"],["chat","对话打磨"]] as const).map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>
      {tab === "guide" && (
        <div className="review-guide-body">
          {keywords.length > 0 && (
            <div className="review-keywords">
              <h4>重点技术词</h4>
              <ul>{keywords.map((term) => <li key={term}><strong>{term}</strong></li>)}</ul>
            </div>
          )}
          <h4>回答顺序</h4>
          <ol className="review-answer-steps">
            {guide.outline.map((point, index) => (
              <li key={index}><MathMarkdown content={point} emphasizeLead highlightTerms={keywords} /></li>
            ))}
          </ol>
          <h4>参考回答</h4>
          <MathMarkdown content={guide.referenceAnswer} emphasizeLead highlightTerms={keywords} />
          {guide.followUpQuestions?.length > 0 && (
            <>
              <h4>可能继续追问</h4>
              <ul>{guide.followUpQuestions.map((question, index) => (
                <li key={index}><MathMarkdown content={question} /></li>
              ))}</ul>
            </>
          )}
        </div>
      )}
      {tab === "spoken" && <div className="review-guide-body"><span className="review-source-badge">{guide.hasCode ? "结合实际代码整理" : "通用表达 · 可补充项目代码"}</span><MathMarkdown content={guide.spokenAnswer} emphasizeLead highlightTerms={keywords} /><a href="#practice-answer">用自己的话，再回答一次 ↓</a></div>}
      {tab === "diagram" && (
        <>
          {structureDiagram && (
            <div className="review-guide-tabs" role="group" aria-label="图示类型">
              <button type="button" aria-pressed={activeDiagram === answerDiagram} onClick={() => setDiagramTab("answer")}>回答思路图</button>
              <button type="button" aria-pressed={activeDiagram === structureDiagram} onClick={() => setDiagramTab("structure")}>{structureLabel}</button>
            </div>
          )}
          {activeDiagram?.nodes.length ? <ReviewDiagram diagram={activeDiagram} /> : (
            <p className="review-guide-body">生成回答顺序后即可查看思路图。</p>
          )}
        </>
      )}
      {tab === "chat" && <div className="review-chat"><ol aria-label="复习教练对话">{conversation.data?.messages.map((entry,i)=><li key={i} data-role={entry.role}><strong>{entry.role === "user" ? "你" : "回答教练"}</strong><MathMarkdown content={entry.content} /></li>)}</ol><form onSubmit={send}><label htmlFor="review-coach-message">继续问，或说说你想怎么讲</label><Textarea id="review-coach-message" maxLength={2000} value={message} onChange={e=>setMessage(e.target.value)} placeholder="比如：结合我的事务代码，把这段回答改成一分钟的表达，并解释失败回滚。" disabled={busy} /><Button disabled={busy || !message.trim()}>{coach.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}发送给教练</Button></form></div>}
      {coach.isPending && <p role="status" className="review-guide-body">教练正在结合资料更新回答…</p>}
      <div className="review-guide-sources">{guide.sources?.map(s=><button type="button" key={s.kind+s.id} onClick={()=>setSource(s)}>{sourceLabel(s)}</button>)}</div>
    </>}
    <SourceViewer source={source} onClose={()=>setSource(null)} />
  </section>;
}
