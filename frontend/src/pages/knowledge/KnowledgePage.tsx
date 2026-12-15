import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, Files, ArrowUpRight, SlidersHorizontal, LibraryBig } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants";
import QuestionCardsPanel from "./QuestionCardsPanel";
import KnowledgeDocumentsPanel from "./KnowledgeDocumentsPanel";
import "./study-library.css";
import { useQuery } from "@tanstack/react-query";
import { useAppSelector } from "@/store/hooks";
import { knowledgeService } from "@/services/knowledgeService";

export default function KnowledgePage() {
  const { currentUser, authEpoch } = useAppSelector((state) => state.user);
  const roles = useQuery({
    queryKey: [
      "knowledge-roles",
      `${currentUser?.username ?? "anonymous"}:${authEpoch}`,
    ],
    queryFn: knowledgeService.roles,
  });
  const [params, setParams] = useSearchParams();
  const section =
    params.get("section") === "documents" ? "documents" : "questions";
  return (
    <div className="study-library h-full overflow-y-auto">
      <div className="study-library-shell">
        <header className="study-library-heading">
          <div className="study-heading-copy">
            <span className="study-heading-icon" aria-hidden="true">
              <LibraryBig size={24} />
            </span>
            <div>
              <h1 className="app-title">题库与知识库</h1>
              <p className="app-subtitle">按考点练题，用资料深化理解。</p>
            </div>
          </div>
          <div className="study-header-actions">
            {roles.data?.admin && (
              <Button asChild variant="outline">
                <Link to={ROUTES.questionBankManage}>
                  <SlidersHorizontal size={15} aria-hidden="true" />
                  管理题目
                </Link>
              </Button>
            )}
            <Button asChild>
              <Link to={ROUTES.interviewIntro}>
                去面试练习
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </header>
        <Tabs
          value={section}
          onValueChange={(value) =>
            setParams(value === "documents" ? { section: value } : {}, {
              replace: true,
            })
          }
        >
          <TabsList className="study-section-tabs" aria-label="学习内容分区">
            <TabsTrigger value="questions">
              <span className="study-tab-icon" aria-hidden="true"><BookOpen size={21} /></span>
              <span>
                <strong>面试题卡</strong>
                <small>题目、参考解答与回答要点</small>
              </span>
            </TabsTrigger>
            <TabsTrigger value="documents">
              <span className="study-tab-icon study-tab-icon-documents" aria-hidden="true"><Files size={21} /></span>
              <span>
                <strong>知识资料</strong>
                <small>个人知识库与审核共享资料</small>
              </span>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="questions" className="study-tab-content">
            <QuestionCardsPanel />
          </TabsContent>
          <TabsContent value="documents" className="study-tab-content">
            <KnowledgeDocumentsPanel />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
