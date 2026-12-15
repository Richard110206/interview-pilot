import { describe, expect, it } from "vitest";
import { buildDrawio, layoutReviewDiagram, outlineDiagram } from "./reviewDiagramLayout";

describe("editable review diagrams", () => {
  it("exports editable shapes and connectors and preserves literal labels", () => {
    const diagram = {
      title: '并发 < Redis',
      nodes: [{ id: "key&1", label: "**校验** Redis <键>" }, { id: "2", label: "返回结果" }],
      edges: [{ from: "key&1", to: "2", label: '命中 & 回放' }, { from: "missing", to: "2" }],
    };
    const xml = new DOMParser().parseFromString(buildDrawio(diagram), "application/xml");
    expect(xml.querySelector("parsererror")).toBeNull();
    expect(xml.querySelector("diagram")?.getAttribute("name")).toBe(diagram.title);
    const vertices = [...xml.querySelectorAll('mxCell[vertex="1"]')];
    const edges = [...xml.querySelectorAll('mxCell[edge="1"]')];
    expect(vertices.map((node) => node.getAttribute("value"))).toEqual(["校验 Redis <键>", "返回结果"]);
    expect(edges).toHaveLength(1);
    expect(edges[0].getAttribute("source")).toBe(vertices[0].id);
    expect(edges[0].getAttribute("target")).toBe(vertices[1].id);
    expect(edges[0].getAttribute("value")).toBe("命中 & 回放");
  });

  it("derives sequential nodes from the outline and wraps long text", () => {
    const diagram = outlineDiagram(["步骤一：幂等键", "第二步：" + "比较锁内与锁外的校验过程".repeat(5)]);
    expect(diagram.nodes[0].label).toBe("幂等键");
    expect(diagram.edges).toEqual([{ from: "0", to: "1" }]);
    const [first, second] = layoutReviewDiagram(diagram).nodes;
    expect(second.lines.length).toBeGreaterThan(1);
    expect(second.y).toBeGreaterThan(first.y + first.height);
  });
});
