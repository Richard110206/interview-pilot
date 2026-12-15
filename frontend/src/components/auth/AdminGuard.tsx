import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAppSelector } from "@/store/hooks";
import { knowledgeService } from "@/services/knowledgeService";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants";
export default function AdminGuard({ children }: { children: ReactNode }) {
  const { currentUser, authEpoch } = useAppSelector((state) => state.user);
  const roles = useQuery({
    queryKey: [
      "knowledge-roles",
      `${currentUser?.username ?? "anonymous"}:${authEpoch}`,
    ],
    queryFn: knowledgeService.roles,
  });
  if (roles.isPending)
    return (
      <p className="p-8" role="status">
        正在确认管理权限…
      </p>
    );
  if (!roles.data?.admin)
    return (
      <section className="space-y-4 p-8">
        <h1 className="text-xl font-semibold">此页面仅管理员可用</h1>
        <p>可以在题库与知识库查阅题目、维护个人学习资料。</p>
        <Button asChild>
          <Link to={ROUTES.knowledge}>返回题库与知识库</Link>
        </Button>
      </section>
    );
  return children;
}
