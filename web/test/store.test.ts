// Edits one after another (actions.apply): an edit made while the previous one is on its way is built from the data
// after it, so two quick edits of a dictionary add the SDO frames of a device once.

import { describe, expect, it, vi } from "vitest";
import type { Op } from "../src/types";

const server = vi.hoisted(() => ({ data: {} as any, version: 0, calls: 0 }));

/** The server's side of an edit: the operations applied to its data (only what the test sends). */
function applyOps(data: any, ops: Op[]): any {
  const out = JSON.parse(JSON.stringify(data));
  for (const o of ops as any[]) {
    let parent = out;
    for (const k of o.path.slice(0, -1)) parent = parent[k];
    const last = o.path[o.path.length - 1];
    if (o.op === "insert") (parent[last] ??= []).push(o.value);
    else if (o.op === "set") parent[last] = o.value;
  }
  return out;
}

vi.mock("../src/api", () => ({
  ApiError: class extends Error {},
  connectEvents: () => undefined,
  api: {
    ops: async (ops: Op[]) => {
      server.calls++;
      await new Promise((r) => setTimeout(r, 20));    // the answer comes after the next click
      server.data = applyOps(server.data, ops);
      return { data: server.data, version: ++server.version, file: "map.yaml", path: "map.yaml" };
    },
  },
}));

import { actions, store } from "../src/store";
import { withSdo } from "../src/od";

describe("actions.apply", () => {
  it("builds an edit from the data after the edits before it", async () => {
    server.data = {
      document: { title: "Map", language: "en" },
      buses: [{ name: "can1", protocol: "canopen", devices: [{ name: "bms", node_id: 1, frames: [] }] }],
    };
    store.state = { data: server.data, version: 0, file: "map.yaml", path: "map.yaml" } as any;
    const object = (index: number, name: string): Op =>
      ({ op: "insert", path: ["buses", 0, "objects"], value: { index, name, data_type: "unsigned8" } });
    // Two objects ticked quickly: the second edit is made before the answer to the first
    const first = actions.apply((d) => withSdo(d, ["buses", 0], [object(0x2000, "a")]));
    const second = actions.apply((d) => withSdo(d, ["buses", 0], [object(0x2001, "b")]));
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    const frames = server.data.buses[0].devices[0].frames;
    expect(frames.map((f: any) => f.name)).toEqual(["bms_sdo_rx", "bms_sdo_tx"]);
    expect(server.data.buses[0].objects.map((o: any) => o.name)).toEqual(["a", "b"]);
  });
});
