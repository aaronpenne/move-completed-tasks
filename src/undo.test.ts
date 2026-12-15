import { EditorState, Annotation, Transaction, TransactionSpec } from "@codemirror/state";
import { history, undo, isolateHistory } from "@codemirror/commands";
import { computeReorder, buildMoveChanges, checkboxToggles, DEFAULT_EXCLUDED_CHARS, ReorderSettings } from "./reorder";

const settings: ReorderSettings = {
  moveWithSubtasks: true,
  placement: "bottom",
  excludedChars: DEFAULT_EXCLUDED_CHARS,
  completedHeading: "Completed",
  skipSubtasksWithOpenParent: false,
  sectionAwareCollection: false,
};

// Mirrors the spec dispatchReorder in main.ts builds
const reorderAnnotation = Annotation.define<boolean>();
function moveSpec(state: EditorState, line: number): TransactionSpec {
  const move = computeReorder(state.doc.toJSON(), line, settings);
  if (!move) throw new Error("no move");
  return {
    changes: buildMoveChanges(state.doc, move).changes,
    annotations: [reorderAnnotation.of(true), isolateHistory.of("before")],
    scrollIntoView: false,
  };
}

describe("undo after auto-move", () => {
  it("first undo reverts the move only, second unchecks; undo does not re-trigger a move", () => {
    let state = EditorState.create({ doc: "- [ ] a\n- [ ] b", extensions: [history()] });
    const run = (cmd: typeof undo) => {
      let tr: Transaction | null = null;
      cmd({ state, dispatch: (t) => { tr = t; state = t.state; } });
      return tr as Transaction | null;
    };

    // Toggle, then the move immediately after (moveDelay 0: same tick, well inside newGroupDelay)
    state = state.update({ changes: { from: 3, to: 4, insert: "x" }, userEvent: "input" }).state;
    state = state.update(moveSpec(state, 0)).state;
    expect(state.doc.toString()).toBe("- [ ] b\n- [x] a");

    const u1 = run(undo);
    expect(state.doc.toString()).toBe("- [x] a\n- [ ] b");
    expect(checkboxToggles(u1!, settings.excludedChars)).toEqual({ done: [], undone: [] });

    const u2 = run(undo);
    expect(state.doc.toString()).toBe("- [ ] a\n- [ ] b");
    expect(checkboxToggles(u2!, settings.excludedChars)).toEqual({ done: [], undone: [] });
  });
});
