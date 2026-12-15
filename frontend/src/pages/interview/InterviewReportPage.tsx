import { useLocation } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import InterviewSourcesPanel from "@/components/interview/report/InterviewSourcesPanel";
import InterviewExecutionPanel from "@/components/interview/InterviewExecutionPanel";
import InterviewReportHeader from "@/components/interview/report/InterviewReportHeader";
import InterviewScoreAndRadarCard from "@/components/interview/report/InterviewScoreAndRadarCard";
import InterviewConclusionCard from "@/components/interview/report/InterviewConclusionCard";
import InterviewNextActionsCard from "@/components/interview/report/InterviewNextActionsCard";
import InterviewQaReplayCard from "@/components/interview/report/InterviewQaReplayCard";
import InterviewQuestionScoreTable from "@/components/interview/report/InterviewQuestionScoreTable";
import { useInterviewReportData } from "@/hooks/interview/report/useInterviewReportData";
import { getReportSessionIdFromLocation } from "@/lib/interviewReportRoute";
import "./interview-report.css";

export default function InterviewReportPage() {
  const location = useLocation();
  const reportSessionId = getReportSessionIdFromLocation(location);
  const {
    isRecordLoading,
    recordError,
    resumeScore,
    interviewScore,
    compositeScore,
    isCompositeEstimated,
    radarPoints,
    sortedSuggestions,
    interviewDirection,
    qaReviews,
    reviewFeedback,
    insights,
    insightsError,
    retryReport,
  } = useInterviewReportData(reportSessionId);

  return (
    <div className="report-page h-full overflow-y-auto">
      <div className="report-shell">
        <InterviewReportHeader interviewDirection={interviewDirection} />

        {!reportSessionId && (
          <Card className="p-4 text-sm">完成面试后即可查看本场报告。</Card>
        )}
        {(recordError || insightsError) && (
          <div role="alert" className="rounded-xl border bg-white p-4 text-sm">
            {recordError || insightsError}
            <Button variant="link" onClick={retryReport}>重新加载</Button>
          </div>
        )}

        <div className="report-overview-grid">
          <InterviewScoreAndRadarCard
            resumeScore={resumeScore}
            interviewScore={interviewScore}
            compositeScore={compositeScore}
            isCompositeEstimated={isCompositeEstimated}
            radarPoints={radarPoints}
            insights={insights}
          />
          <InterviewConclusionCard
            reviewFeedback={reviewFeedback}
            isRecordLoading={isRecordLoading}
            recordError={recordError}
          />
        </div>

        {insights && <InterviewQuestionScoreTable insights={insights} />}

        <InterviewNextActionsCard
          reviewFeedback={reviewFeedback}
          sortedSuggestions={sortedSuggestions}
          isRecordLoading={isRecordLoading}
          recordError={recordError}
        />

        <InterviewQaReplayCard
          qaReviews={qaReviews}
          isRecordLoading={isRecordLoading}
          recordError={recordError}
        />

        {insights && <InterviewSourcesPanel insights={insights} />}
        {insights && (
          <details className="report-grading-policy">
            <summary>评分口径</summary>
            <p>{insights.gradingPolicyText}</p>
          </details>
        )}
        {reportSessionId && (
          <details className="report-execution-details">
            <summary>本场任务与工具记录</summary>
            <InterviewExecutionPanel sessionId={reportSessionId} finished />
          </details>
        )}
      </div>
    </div>
  );
}
