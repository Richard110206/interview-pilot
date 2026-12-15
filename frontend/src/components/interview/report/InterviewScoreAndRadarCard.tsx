import { Card } from "@/components/ui/card";
import type { RadarPoint } from "@/components/interview/report/types";
import type { Insights } from "@/services/learningService";

const abilityPatterns = ["╱", "+", "★", "✦"];

type ScoreCardProps = {
  resumeScore: number | null;
  interviewScore: number | null;
  compositeScore: number | null;
  isCompositeEstimated: boolean;
  radarPoints: RadarPoint[];
  insights?: Insights;
};

export default function InterviewScoreAndRadarCard({
  resumeScore,
  interviewScore,
  compositeScore,
  isCompositeEstimated,
  radarPoints,
  insights,
}: ScoreCardProps) {
  const scoreCards = [
    { label: "综合评分", value: compositeScore, note: isCompositeEstimated ? "估算值" : null },
    { label: "回答得分", value: interviewScore },
    { label: "简历得分", value: resumeScore },
  ];
  const mainQuestions = insights?.questions.filter((question) => !question.followUp) ?? [];
  const dimensions = insights?.dimensions.map(({ label, value, weight }) => ({ label, value, weight }))
    ?? radarPoints.map(({ label, value }) => ({ label, value, weight: null }));

  return (
    <Card className="report-overview">
      <h2 className="report-section-title">得分与答题概况</h2>
      <dl className="report-score-strip">
        {scoreCards.map(({ label, value, note }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? "—"}{value !== null && <small> / 100</small>}</dd>
            {note && value !== null && <span>{note}</span>}
          </div>
        ))}
      </dl>

      {insights && (
        <dl className="report-session-stats">
          <div>
            <dt>主问题作答</dt>
            <dd>{insights.primaryCount} / {mainQuestions.length}</dd>
          </div>
          <div>
            <dt>四维评分覆盖</dt>
            <dd>{insights.dimensionCoverage} / {insights.primaryCount}</dd>
          </div>
          <div>
            <dt>已答追问</dt>
            <dd>{insights.questions.filter((question) => question.followUp && question.score != null).length}</dd>
          </div>
          <div>
            <dt>有资料引用的主问题</dt>
            <dd>{mainQuestions.filter((question) => question.sources.length > 0).length}</dd>
          </div>
        </dl>
      )}

      <section className="report-abilities" aria-labelledby="report-abilities-heading">
        <h3 id="report-abilities-heading">能力维度</h3>
        {dimensions.length > 0 ? (
          <dl className="report-ability-list">
            {dimensions.map(({ label, value, weight }, index) => (
              <div key={label}>
                <dt>{label}{weight !== null && <small>权重 {weight}%</small>}</dt>
                <dd>
                  <span className="report-ability-track" aria-hidden="true">
                    <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }}>
                      {abilityPatterns[index % abilityPatterns.length].repeat(50)}
                    </span>
                  </span>
                  <strong>{value}<small> 分</small></strong>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="report-empty-copy">本场的逐题总分与反馈可在问答回放中查看。</p>
        )}
      </section>
    </Card>
  );
}
