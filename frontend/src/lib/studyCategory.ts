export const studyCategories = [
  { id: "wrong", label: "错题重练", description: "低于 60 分 · 先补核心知识", tone: "wrong" },
  { id: "weak", label: "待巩固", description: "60–74 分 · 补齐要点与取舍", tone: "weak" },
  { id: "mastered", label: "已掌握", description: "75 分及以上 · 定期回顾", tone: "mastered" },
  { id: "unanswered", label: "尚未作答", description: "还没有评分 · 从第一次练习开始", tone: "unanswered" },
  { id: "favorite", label: "我的收藏", description: "主动收藏 · 可以属于任意分组", tone: "favorite" },
] as const;
export function studyCategory(score: number | null) {
  return score == null ? "unanswered" : score < 60 ? "wrong" : score < 75 ? "weak" : "mastered";
}
export function studyLabel(score: number | null) { return studyCategories.find(c => c.id === studyCategory(score))!.label; }
