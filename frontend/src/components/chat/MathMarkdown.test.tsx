import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MathMarkdown, { normalizeMath } from "./MathMarkdown";

describe("interview math", () => {
  it("renders sums, fractions and alternative model delimiters", () => {
    const { container } = render(<MathMarkdown content={String.raw`\[\operatorname{score}(d)=\sum_i\frac{w_i}{k+\operatorname{rank}_i(d)}\]`} />);
    expect(container.querySelector(".katex-display .katex")).not.toBeNull();
    expect(container.querySelector(".katex-error")).toBeNull();
    expect(container.querySelector("math")).not.toBeNull();
  });
  it("renders legacy RRF notation while preserving code and ordinary text", () => {
    const formula = "score(d)=Σ_i w_i/(k+rank_i(d)";
    const { container } = render(<MathMarkdown content={formula} />);
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(normalizeMath('`'+formula+'`')).toBe('`'+formula+'`');
    expect(normalizeMath("数据库不会丢失数据")).toBe("数据库不会丢失数据");
  });
  it("emphasizes the content of each answer step and keeps the original text", () => {
    const content = "第一步：说明幂等键。随后说明字段。第二步，术语：锁内复核。补充失败分支。";
    const { container } = render(<MathMarkdown content={content} emphasizeLead />);
    const highlighted = [...container.querySelectorAll("strong")].map((node) => node.textContent);
    expect(highlighted).toEqual(["第一步：说明幂等键", "第二步，术语：锁内复核"]);
    expect(container.textContent).toBe(content);
  });
  it("highlights technical terms inside prose without matching partial identifiers", () => {
    const { container } = render(
      <MathMarkdown content="用 Redis 保存幂等键，超时后执行重试，保留 RedisCache 的原名。" highlightTerms={["Redis", "幂等键"]} />,
    );
    expect([...container.querySelectorAll("strong")].map((node) => node.textContent)).toEqual(["Redis", "幂等键"]);
  });
  it("keeps invalid math readable and does not execute embedded HTML", () => {
    const { container } = render(<MathMarkdown content={String.raw`$\frac{x}$ <script>alert(1)</script>`} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("frac");
  });
});
