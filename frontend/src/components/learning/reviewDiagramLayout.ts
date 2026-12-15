import type { CoachDiagram } from "@/services/learningService";

const nodeWidth = 372;
const nodeX = 24;

export function diagramLabel(text: string) {
  const validXmlText = [...text].filter((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code === 9 || code === 10 || code === 13 ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) || code >= 0x10000;
  }).join("");
  return validXmlText.replace(/\*\*|~~~|`/g, "").trim();
}

export function outlineDiagram(outline: string[]): CoachDiagram {
  const labels = outline.map(diagramLabel).filter(Boolean);
  const nodes = labels.map((label, index) => {
    const text = label
      .replace(/^(?:第[一二三四五六七八九十\d]+步|步骤\s*[一二三四五六七八九十\d]+|\d+)[：:、.，,]\s*/u, "")
      .replace(/^术语[：:]\s*/u, "");
    const opening = text.split(/——|[，。；：]/u, 1)[0].trim();
    return { id: String(index), label: opening.length > 3 ? opening : text || label };
  });
  return {
    title: "回答思路图",
    nodes,
    edges: nodes.slice(1).map((node, index) => ({ from: nodes[index].id, to: node.id })),
  };
}

function wrapLabel(label: string) {
  const lines: string[] = [];
  for (const paragraph of diagramLabel(label).split(/\r?\n/u)) {
    let line = "";
    let length = 0;
    for (const char of paragraph) {
      const width = /[\u0020-\u007e]/u.test(char) ? 1 : 2;
      if (length + width > 40) {
        lines.push(line);
        line = "";
        length = 0;
      }
      line += char;
      length += width;
    }
    lines.push(line);
  }
  return lines;
}

export function layoutReviewDiagram(diagram: CoachDiagram) {
  let y = 24;
  const positions = new Map<string, { id: string; label: string; lines: string[]; x: number; y: number; width: number; height: number }>();
  for (const node of diagram.nodes) {
    if (positions.has(node.id)) continue;
    const lines = wrapLabel(node.label);
    const height = Math.max(54, lines.length * 21 + 22);
    positions.set(node.id, { id: "node-" + (positions.size + 1), label: diagramLabel(node.label), lines, x: nodeX, y, width: nodeWidth, height });
    y += height + 56;
  }
  const edges = diagram.edges.flatMap((edge) => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    return from && to ? [{ from, to, label: diagramLabel(edge.label ?? "") }] : [];
  });
  return { nodes: [...positions.values()], edges, width: 580, height: Math.max(78, y - 32) };
}

export function buildDrawio(diagram: CoachDiagram) {
  const layout = layoutReviewDiagram(diagram);
  const xml = document.implementation.createDocument(null, "mxfile");
  const append = (parent: Element, name: string, attributes: Record<string, string | number>) => {
    const node = xml.createElement(name);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
    parent.appendChild(node);
    return node;
  };
  const page = append(xml.documentElement, "diagram", { id: "review", name: diagramLabel(diagram.title) || "回答思路图" });
  const model = append(page, "mxGraphModel", { grid: 1, gridSize: 10, page: 1, pageWidth: 850, pageHeight: Math.max(1100, layout.height + 50) });
  const root = append(model, "root", {});
  append(root, "mxCell", { id: "0" });
  append(root, "mxCell", { id: "1", parent: "0" });
  for (const { id, label, x, y, width, height } of layout.nodes) {
    const cell = append(root, "mxCell", {
      id, parent: "1", vertex: 1, value: label,
      style: "rounded=1;whiteSpace=wrap;html=0;spacing=10;fontSize=16;fillColor=#eef2ff;strokeColor=#7585bd;fontColor=#273557;",
    });
    append(cell, "mxGeometry", { x, y, width, height, as: "geometry" });
  }
  for (const { from, to, label } of layout.edges) {
    const cell = append(root, "mxCell", {
      id: "edge-" + root.childElementCount, parent: "1", edge: 1, value: label,
      source: from.id, target: to.id,
      style: "edgeStyle=orthogonalEdgeStyle;rounded=0;html=0;endArrow=block;strokeColor=#6378ab;fontSize=13;",
    });
    append(cell, "mxGeometry", { relative: 1, as: "geometry" });
  }
  return new XMLSerializer().serializeToString(xml);
}
