import { Children, Fragment, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import "./math-markdown.css";

// Normalize model delimiters outside code only; source code must stay verbatim.
export function normalizeMath(content: string) {
  return content.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((part, index) => index % 2 ? part : part
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math: string) => `\n$$\n${math.trim()}\n$$\n`)
    .replace(/\\\(([^\n]*?)\\\)/g, (_, math: string) => `$${math}$`)
    // Legacy plain-text RRF notation, including the missing outer closing parenthesis.
    .replace(/(?<![$\\\w])score\(d\)\s*=\s*[Σ∑]_i\s*w_i\s*\/\s*\(k\s*\+\s*rank_i\(d\)\)?(?!\w)/g,
      () => "\n$$\n\\operatorname{score}(d)=\\sum_i \\frac{w_i}{k+\\operatorname{rank}_i(d)}\n$$\n"))
    .join("");
}

function keywordPattern(terms: readonly string[]) {
  const alternatives = [...new Set(terms.map((term) => term.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((term) => {
      const escaped = term.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&");
      return (/^[\w]/u.test(term) ? "(?<![\\w])" : "") + escaped +
        (/[\w]$/u.test(term) ? "(?![\\w])" : "");
    });
  return alternatives.length ? new RegExp(alternatives.join("|"), "giu") : null;
}

function markKeywords(value: string, pattern: RegExp | null) {
  if (!pattern) return value;
  const matches = [...value.matchAll(pattern)];
  if (!matches.length) return value;
  let position = 0;
  const pieces = matches.map((match) => {
    const prefix = value.slice(position, match.index);
    position = match.index + match[0].length;
    return <span key={match.index}>{prefix}<strong>{match[0]}</strong></span>;
  });
  return <>{pieces}{value.slice(position)}</>;
}

function emphasizeText(children: ReactNode, lead: boolean, pattern: RegExp | null) {
  if (!lead && !pattern) return children;
  const mark = (value: ReactNode) => typeof value === "string" ? markKeywords(value, pattern) : value;
  const [first, ...rest] = Children.toArray(children);
  const tail = rest.map((child, index) => <Fragment key={index}>{mark(child)}</Fragment>);
  if (typeof first !== "string" || !lead) return <>{mark(first)}{tail}</>;
  const steps = Array.from(first.matchAll(
    /(?:第[一二三四五六七八九十\d]+步|步骤\s*[一二三四五六七八九十\d]+)[：:，,、]\s*(?:术语[：:]\s*)?[^。！？；—\n]{2,36}(?=[。！？；—\n]|$)/gu,
  ));
  if (steps.length > 0) {
    let position = 0;
    const parts = steps.map((match) => {
      const prefix = first.slice(position, match.index);
      position = match.index + match[0].length;
      return <span key={match.index}>{mark(prefix)}<strong>{match[0]}</strong></span>;
    });
    return <>{parts}{mark(first.slice(position))}{tail}</>;
  }
  const opening = first.match(/^.{2,26}?(?=[：:，,；;。.])/u)?.[0];
  if (rest.length === 0 && (!opening || /^[。.!！？?；;]$/.test(first.slice(opening.length))) &&
      first.trim().length <= 42) return <strong>{first}</strong>;
  if (opening) return <><strong>{opening}</strong>{mark(first.slice(opening.length))}{tail}</>;
  return <>{mark(first)}{tail}</>;
}

export default function MathMarkdown({
  content,
  emphasizeLead = false,
  highlightTerms = [],
}: { content: string; emphasizeLead?: boolean; highlightTerms?: readonly string[] }) {
  const keywords = keywordPattern(highlightTerms);
  return <div className="math-markdown prose prose-sm dark:prose-invert max-w-none break-words">
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, { trust: false, strict: "ignore", throwOnError: false }]]}
      components={{
        p: ({ children }) => (
          <p className="mb-2 last:mb-0">{emphasizeText(children, emphasizeLead, keywords)}</p>
        ),
        li: ({ children }) => <li>{emphasizeText(children, emphasizeLead, keywords)}</li>,
      }}>
      {normalizeMath(content)}
    </ReactMarkdown>
  </div>;
}
