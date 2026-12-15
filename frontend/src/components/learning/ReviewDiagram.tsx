import { useId } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CoachDiagram } from "@/services/learningService";
import { buildDrawio, layoutReviewDiagram } from "./reviewDiagramLayout";

export default function ReviewDiagram({ diagram }: { diagram: CoachDiagram }) {
  const marker = useId().replace(/:/g, "");
  const { nodes, edges, width, height } = layoutReviewDiagram(diagram);
  if (!nodes.length) return null;
  const title = diagram.title || "回答思路图";
  const download = () => {
    const blob = new Blob([buildDrawio(diagram)], { type: "application/vnd.jgraph.mxfile" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = (title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "复习结构图") + ".drawio";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <figure className="review-diagram">
      <figcaption className="review-diagram-heading">
        <span>{title}</span>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <Download size={16} aria-hidden="true" />
          下载 .drawio
        </Button>
      </figcaption>
      <div className="review-diagram-canvas">
        <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`}>
          <defs>
            <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
            </marker>
          </defs>
          {edges.map(({ from, to, label }, index) => {
            const middle = from.x + from.width / 2;
            const side = from.x + from.width + 22 + index % 3 * 22;
            const fromEnd = from.y + from.height;
            const fromCenter = from.y + from.height / 2;
            const toCenter = to.y + to.height / 2;
            const right = from.x + from.width;
            const adjacent = to.y - fromEnd === 56;
            const loop = from.id === to.id;
            const path = adjacent
              ? `M ${middle} ${fromEnd} V ${to.y}`
              : `M ${right} ${fromCenter} H ${side} V ${loop ? from.y + 8 : toCenter} H ${right}`;
            return (
              <g key={index}>
                <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker})`} />
                {label && <text x={adjacent ? middle + 10 : side + 4} y={adjacent ? fromEnd + 30 : (fromCenter + toCenter) / 2 - 5}>
                  {label.length > 10 ? label.slice(0, 10) + "…" : label}
                </text>}
              </g>
            );
          })}
          {nodes.map((node) => (
            <g key={node.id}>
              <rect x={node.x} y={node.y} width={node.width} height={node.height} rx="10" />
              <text x={node.x + node.width / 2} y={node.y + 26} textAnchor="middle" className="review-diagram-node-label">
                {node.lines.map((line, index) => (
                  <tspan key={index} x={node.x + node.width / 2} dy={index === 0 ? 0 : 21}>{line}</tspan>
                ))}
              </text>
            </g>
          ))}
        </svg>
      </div>
      {edges.length > 0 && (
        <details>
          <summary>查看节点之间的关系</summary>
          <ul>{edges.map(({ from, to, label }, index) => (
            <li key={index}>{from.label} → {to.label}{label ? `（${label}）` : ""}</li>
          ))}</ul>
        </details>
      )}
    </figure>
  );
}
