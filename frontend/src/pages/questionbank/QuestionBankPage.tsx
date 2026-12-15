import { Navigate } from "react-router-dom";
import { ROUTES } from "@/lib/constants";

export default function QuestionBankPage() {
  return <Navigate to={ROUTES.knowledge} replace />;
}
