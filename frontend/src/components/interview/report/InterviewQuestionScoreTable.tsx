import type { Insights } from "@/services/learningService";
import { Card } from "@/components/ui/card";

export default function InterviewQuestionScoreTable({ insights }: { insights: Insights }) {
  const scored = insights.questions.filter((question) => question.score != null);
  if (scored.length === 0) return null;

  return (
    <Card className="report-question-scores">
      <h2 className="report-section-title" id="report-question-scores-heading">逐题得分</h2>
      <div className="report-table-scroll" role="region" aria-labelledby="report-question-scores-heading" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">题目</th>
              <th scope="col">总分</th>
              {insights.dimensions.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}
              <th scope="col">引用数</th>
            </tr>
          </thead>
          <tbody>
            {scored.map((question) => (
              <tr key={question.questionNumber}>
                <th scope="row">
                  <span className="report-question-number">
                    {question.followUp ? "追问" : "主问题"} {question.questionNumber}
                  </span>
                  {question.question}
                </th>
                <td className="report-question-total">{question.score}</td>
                {insights.dimensions.map(({ key }) => <td key={key}>{question.dimensions[key] ?? "—"}</td>)}
                <td>{question.sources.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
