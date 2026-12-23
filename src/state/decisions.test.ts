import { describe, expect, it } from "vitest";
import {
  applyChanges,
  attrsFor,
  canRevert,
  namePreview,
  pushUndo,
  revert,
  UNDO_MAX,
  type DecisionState,
} from "./decisions";
import { diffDecisions } from "../lib/session";

const accept = { kind: "accept" as const, includeArw: false, newName: "" };
const reject = { kind: "reject" as const, includeArw: false, newName: "" };

function empty(n: number): DecisionState {
  return { decisions: Array(n).fill(undefined), earlier: {}, reviewed: {}, drafts: {}, labels: {} };
}

describe("labels", () => {
  it("are applied per category and undone", () => {
    const one = applyChanges(empty(2), [{ index: 0, hash: "a", decision: undefined, labels: { group: true } }]);
    expect(one.state.labels).toEqual({ a: { group: true } });
    const two = applyChanges(one.state, [
      { index: 0, hash: "a", decision: undefined, labels: { group: null, kow: false } },
      { index: 1, hash: "b", decision: undefined, labels: { group: true } },
    ]);
    expect(two.state.labels).toEqual({ a: { kow: false }, b: { group: true } });
    const back = revert(two.state, two.entry!);
    expect(back.state.labels).toEqual({ a: { group: true } });
    expect(back.indices).toEqual([0, 1]);
  });

  it("change nothing when already so", () => {
    const one = applyChanges(empty(1), [{ index: 0, hash: "a", decision: undefined, labels: { group: true } }]);
    expect(applyChanges(one.state, [{ index: 0, hash: "a", decision: undefined, labels: { group: true } }]).entry).toBeNull();
  });

  it("go back on a photo copied meanwhile, its decision stays", () => {
    const start = { ...empty(1), decisions: [accept], reviewed: { a: accept } };
    const { state, entry } = applyChanges(start, [
      { index: 0, hash: "a", decision: reject, labels: { partners: true } },
    ]);
    const back = revert(state, entry!, () => true);
    expect(back.state.labels).toEqual({});
    expect(back.state.decisions[0]).toEqual(reject);
    expect(back.indices).toEqual([0]);
  });

  it("leave the decision and its draft alone", () => {
    const start = { ...empty(1), drafts: { a: { includeArw: true, newName: "Ania" } } };
    const { state } = applyChanges(start, [{ index: 0, hash: "a", decision: undefined, labels: { group: true } }]);
    expect(state.drafts.a).toEqual({ includeArw: true, newName: "Ania" });
    expect(state.decisions[0]).toBeUndefined();
  });
});

describe("applyChanges + revert", () => {
  it("undoes an accept back to undecided", () => {
    const { state, entry } = applyChanges(empty(2), [{ index: 1, hash: "b", decision: accept }]);
    expect(state.decisions[1]).toEqual(accept);
    expect(state.reviewed.b).toEqual(accept);
    const back = revert(state, entry!);
    expect(back.state.decisions[1]).toBeUndefined();
    expect(back.state.reviewed.b).toBeUndefined();
    expect(back.indices).toEqual([1]);
  });

  it("undoing a saved reject clears it in the session", () => {
    const { state, entry } = applyChanges(empty(1), [{ index: 0, hash: "a", decision: reject }]);
    const saved = state.reviewed; // the reject reached the destination
    const back = revert(state, entry!).state;
    // Saving now writes a tombstone, so the photo isn't skipped on the next scan.
    expect(diffDecisions(saved, back.reviewed)).toEqual({ a: null });
  });

  it("puts a restored reject back among the earlier rejects", () => {
    const start: DecisionState = {
      decisions: [undefined],
      earlier: { a: "rejected" },
      reviewed: { a: reject },
      drafts: {},
      labels: {},
    };
    const { state, entry } = applyChanges(start, [
      { index: 0, hash: "a", decision: accept, earlier: null },
    ]);
    expect(state.earlier).toEqual({});
    expect(state.reviewed.a).toEqual(accept);
    expect(revert(state, entry!).state).toEqual(start);
  });

  it("restoring to undecided forgets the reject", () => {
    const start: DecisionState = {
      decisions: [undefined],
      earlier: { a: "rejected" },
      reviewed: { a: reject },
      drafts: {},
      labels: {},
    };
    const { state } = applyChanges(start, [
      { index: 0, hash: "a", decision: undefined, earlier: null },
    ]);
    expect(state.reviewed.a).toBeUndefined();
  });

  it("an earlier reject keeps its record while still hidden", () => {
    const start: DecisionState = { decisions: [undefined], earlier: { a: "rejected" }, reviewed: { a: reject }, drafts: {}, labels: {} };
    const { entry } = applyChanges(start, [{ index: 0, hash: "a", decision: undefined }]);
    expect(entry).toBeNull();
  });

  it("unqueuing an added RAW drops the session record but keeps the group", () => {
    const start: DecisionState = { decisions: [undefined], earlier: { a: "noRaw" }, reviewed: {}, drafts: {}, labels: {} };
    const add = { kind: "accept" as const, includeArw: true, newName: "" };
    const queued = applyChanges(start, [{ index: 0, hash: "a", decision: add }]).state;
    expect(queued.reviewed.a).toEqual(add);
    const off = applyChanges(queued, [{ index: 0, hash: "a", decision: undefined }]).state;
    expect(off.reviewed.a).toBeUndefined();
    expect(off.earlier.a).toBe("noRaw");
  });

  it("one entry undoes a whole batch", () => {
    const { state, entry } = applyChanges(empty(3), [
      { index: 2, hash: "c", decision: reject },
      { index: 0, hash: "a", decision: reject },
    ]);
    const back = revert(state, entry!);
    expect(back.state.decisions).toEqual([undefined, undefined, undefined]);
    expect(back.indices).toEqual([0, 2]);
  });

  it("records nothing when nothing changes", () => {
    const first = applyChanges(empty(1), [{ index: 0, hash: "a", decision: accept }]).state;
    expect(applyChanges(first, [{ index: 0, hash: "a", decision: { ...accept } }]).entry).toBeNull();
  });

  it("an item changed twice in one entry ends as it first was", () => {
    const { state, entry } = applyChanges(empty(1), [
      { index: 0, hash: "a", decision: accept },
      { index: 0, hash: "a", decision: reject },
    ]);
    expect(revert(state, entry!).state.decisions[0]).toBeUndefined();
  });

  it("leaves copied items alone", () => {
    const { state, entry } = applyChanges(empty(2), [
      { index: 0, hash: "a", decision: accept },
      { index: 1, hash: "b", decision: accept },
    ]);
    const back = revert(state, entry!, (h) => h === "a");
    expect(back.state.decisions[0]).toEqual(accept);
    expect(back.state.decisions[1]).toBeUndefined();
    expect(back.indices).toEqual([1]);
  });
});

describe("drafts", () => {
  it("naming a burst is one undo step for decided and undecided frames", () => {
    const start = applyChanges(empty(3), [{ index: 0, hash: "a", decision: accept }]).state;
    const name = { includeArw: false, newName: "Ania" };
    const { state, entry } = applyChanges(start, [
      { index: 0, hash: "a", decision: { ...accept, newName: "Ania" } },
      { index: 1, hash: "b", decision: undefined, draft: name },
      { index: 2, hash: "c", decision: undefined, draft: name },
    ]);
    expect(state.decisions[0]?.newName).toBe("Ania");
    expect(state.drafts).toEqual({ b: name, c: name });
    expect(revert(state, entry!).state).toEqual(start);
  });

  it("a decision replaces the draft", () => {
    const withDraft = applyChanges(empty(1), [
      { index: 0, hash: "a", decision: undefined, draft: { includeArw: true, newName: "Ola" } },
    ]).state;
    const { state, entry } = applyChanges(withDraft, [
      { index: 0, hash: "a", decision: { kind: "accept", includeArw: true, newName: "Ola" } },
    ]);
    expect(state.drafts).toEqual({});
    expect(revert(state, entry!).state.drafts).toEqual(withDraft.drafts);
  });
});

describe("namePreview", () => {
  it("shows the suffixes a copy will add", () => {
    expect(namePreview("Ania", 1)).toBe("Ania");
    expect(namePreview("Ania", 3)).toBe("Ania, Ania_1, Ania_2");
    expect(namePreview("Ania", 7)).toBe("Ania, Ania_1, Ania_2, …");
  });
});

describe("canRevert", () => {
  it("is what revert would do", () => {
    const changes = [
      [{ index: 0, hash: "a", decision: accept }],
      [{ index: 0, hash: "a", decision: undefined, labels: { group: true } }],
      [{ index: 0, hash: "a", decision: reject }, { index: 1, hash: "b", decision: accept }],
    ];
    for (const change of changes) {
      const { state, entry } = applyChanges(empty(2), change);
      for (const locked of [[], ["a"], ["a", "b"]]) {
        const isLocked = (h: string | undefined) => !!h && locked.includes(h);
        const { indices } = revert(state, entry!, isLocked);
        expect(canRevert(state.labels, entry!, isLocked)).toBe(indices.length > 0);
      }
    }
  });
});

describe("pushUndo", () => {
  it("keeps the newest entries", () => {
    let stack = [] as ReturnType<typeof pushUndo>;
    for (let i = 0; i < UNDO_MAX + 3; i++) {
      stack = pushUndo(stack, {
        items: [{ index: i, hash: undefined, decision: undefined, earlier: undefined, reviewed: undefined, draft: undefined, labels: undefined }],
      });
    }
    expect(stack).toHaveLength(UNDO_MAX);
    expect(stack[0].items[0].index).toBe(3);
  });
});

describe("attrsFor", () => {
  it("prefers the decision, then the draft, then the defaults", () => {
    const draft = { includeArw: true, newName: "Ania" };
    expect(attrsFor({ ...accept, newName: "Ola" }, draft, true, false)).toEqual({ includeArw: false, newName: "Ola" });
    expect(attrsFor(undefined, draft, true, false)).toEqual(draft);
    expect(attrsFor(undefined, undefined, true, true)).toEqual({ includeArw: true, newName: "" });
    expect(attrsFor(undefined, undefined, false, true)).toEqual({ includeArw: false, newName: "" });
  });
});
