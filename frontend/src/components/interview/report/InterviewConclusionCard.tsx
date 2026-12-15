import { CircleCheck, Target } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { ReviewFeedback } from "@/components/interview/report/types";

type InterviewConclusionCardProps = {
  reviewFeedback: ReviewFeedback;
  isRecordLoading: boolean;
  recordError: string | null;
};

export default function InterviewConclusionCard({
  reviewFeedback,
  isRecordLoading,
  recordError,
}: InterviewConclusionCardProps) {
  const { overallComment, highlights, improvementTips } = reviewFeedback;
  return (
    <Card className="report-conclusion">
      <h2 className="report-section-title">面试反馈</h2>
      {isRecordLoading ? (
        <p role="status" className="report-empty-copy">正在加载面试反馈…</p>
      ) : recordError ? (
        <p className="report-empty-copy">重新加载报告后查看反馈。</p>
      ) : (
        <>
          {overallComment && <p className="report-overall-comment">{overallComment}</p>}
          {highlights.length > 0 && (
            <section className="report-feedback-group">
              <h3><CircleCheck size={17} aria-hidden="true" /> 表现亮点</h3>
              <ul>{highlights.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
            </section>
          )}
          {improvementTips.length > 0 && (
            <section className="report-feedback-group">
              <h3><Target size={17} aria-hidden="true" /> 优先改进</h3>
              <ul>{improvementTips.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
            </section>
          )}
          {!overallComment && highlights.length === 0 && improvementTips.length === 0 && (
            <p className="report-empty-copy">本场暂无面试反馈。</p>
          )}
        </>
      )}
    </Card>
  );
}
