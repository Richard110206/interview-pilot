import { Link } from "react-router-dom";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants";

export default function InterviewReportHeader({ interviewDirection }: { interviewDirection: string | null }) {
  return (
    <header className="report-heading">
      <div>
        <h1>面试表现报告</h1>
        {interviewDirection && <p>面试方向：{interviewDirection}</p>}
      </div>
      <Button asChild>
        <Link to={ROUTES.interviewIntro}>
          <RotateCcw size={16} aria-hidden="true" />
          重新面试
        </Link>
      </Button>
    </header>
  );
}
