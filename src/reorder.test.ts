import {
  computeReorder,
  ReorderSettings,
  partitionGroups,
  collectCompleted,
  isInsideFence,
  getIndentLevel,
  isGroupBoundary,
  hasOpenParent,
  buildMoveChanges,
  buildCollectChanges,
  checkboxToggles,
  DEFAULT_EXCLUDED_CHARS,
} from "./reorder";
import { EditorState } from "@codemirror/state";

const DEFAULT_TEST_SETTINGS: ReorderSettings = {
  moveWithSubtasks: true,
  placement: "bottom",
  excludedChars: '?!*"lbiSIpcfkwud',
  completedHeading: "Completed",
  skipSubtasksWithOpenParent: false,
  sectionAwareCollection: false,
};

describe("parseCheckbox", () => {
  it("recognizes - [ ] as incomplete checkbox", () => {
    const lines = ["- [x] task one", "- [ ] task two"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).not.toBeNull();
  });

  it("recognizes * [x] as complete checkbox", () => {
    const lines = ["* [x] task one", "* [ ] task two", "* [ ] task three"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).not.toBeNull();
  });

  it("recognizes + [X] as complete checkbox", () => {
    const lines = ["+ [X] task one", "+ [ ] task two"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).not.toBeNull();
  });

  it("recognizes 1. [x] ordered list checkbox", () => {
    const lines = ["1. [x] task one", "2. [ ] task two", "3. [ ] task three"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).not.toBeNull();
  });

  it("recognizes multi-digit ordered list 10. [X] checkbox", () => {
    const lines = ["10. [X] done", "11. [ ] pending"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).not.toBeNull();
  });

  it("moves ordered list completed task to bottom", () => {
    const lines = ["1. [x] done", "2. [ ] pending", "3. [ ] also pending"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).not.toBeNull();
    expect(result!.insertAt).toBe(2);
  });

  it("does not trigger for excluded decorator characters", () => {
    const excluded = '?!*"lbiSIpcfkwud';
    for (const ch of excluded) {
      const lines = [`- [${ch}] task one`, "- [ ] task two"];
      const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
      expect(result).toBeNull();
    }
  });

  it("respects custom excluded characters", () => {
    const settings: ReorderSettings = {
      ...DEFAULT_TEST_SETTINGS,
      excludedChars: "x",
    };
    const lines = ["- [x] task one", "- [ ] task two"];
    const result = computeReorder(lines, 0, settings);
    expect(result).toBeNull();
  });

  it("non-checkbox lines are not treated as tasks", () => {
    const lines = ["- [x] task one", "some plain text", "- [ ] task two"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toBeNull();
  });
});

describe("computeReorder - bottom placement", () => {
  it("moves completed task to bottom of group", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "- [ ] task three",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 2,
      lines: ["- [x] done task"],
    });
  });

  it("moves completed task from middle to bottom", () => {
    const lines = [
      "- [ ] task one",
      "- [x] done task",
      "- [ ] task three",
    ];
    const result = computeReorder(lines, 1, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 1,
      removeTo: 1,
      insertAt: 2,
      lines: ["- [x] done task"],
    });
  });

  it("no-op when task already at bottom", () => {
    const lines = [
      "- [ ] task one",
      "- [ ] task two",
      "- [x] done task",
    ];
    const result = computeReorder(lines, 2, DEFAULT_TEST_SETTINGS);
    expect(result).toBeNull();
  });

  it("no-op for group of one", () => {
    const lines = ["- [x] only task"];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toBeNull();
  });

  it("group stops at blank line", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "",
      "- [ ] task in different group",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] done task"],
    });
  });

  it("group stops at heading", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "## New section",
      "- [ ] task under heading",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] done task"],
    });
  });

  it("group stops at code fence", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "```",
      "- [ ] not a real task",
      "```",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] done task"],
    });
  });

  it("group stops at blockquote", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "> some quote",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] done task"],
    });
  });
});

describe("computeReorder - subtasks", () => {
  it("moves parent with its subtasks as a block", () => {
    const lines = [
      "- [x] parent done",
      "  - [ ] child one",
      "  - [ ] child two",
      "- [ ] sibling task",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 2,
      insertAt: 3,
      lines: ["- [x] parent done", "  - [ ] child one", "  - [ ] child two"],
    });
  });

  it("moves only the line when moveWithSubtasks is false", () => {
    const lines = [
      "- [x] parent done",
      "  - [ ] child one",
      "  - [ ] child two",
      "- [ ] sibling task",
    ];
    const settings: ReorderSettings = {
      ...DEFAULT_TEST_SETTINGS,
      moveWithSubtasks: false,
    };
    const result = computeReorder(lines, 0, settings);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 3,
      lines: ["- [x] parent done"],
    });
  });

  it("subtask completion stays scoped within parent", () => {
    const lines = [
      "- [ ] parent task",
      "  - [x] subtask done",
      "  - [ ] subtask two",
      "  - [ ] subtask three",
      "- [ ] another parent",
    ];
    const result = computeReorder(lines, 1, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 1,
      removeTo: 1,
      insertAt: 3,
      lines: ["  - [x] subtask done"],
    });
  });

  it("subtask never escapes its parent scope", () => {
    const lines = [
      "- [ ] parent task",
      "  - [x] subtask done",
      "  - [ ] subtask two",
      "- [ ] another parent",
    ];
    const result = computeReorder(lines, 1, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 1,
      removeTo: 1,
      insertAt: 2,
      lines: ["  - [x] subtask done"],
    });
  });

  it("handles deeply nested subtasks", () => {
    const lines = [
      "- [ ] parent",
      "  - [x] sub done",
      "    - [ ] sub-sub one",
      "  - [ ] sub two",
    ];
    const result = computeReorder(lines, 1, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 1,
      removeTo: 2,
      insertAt: 3,
      lines: ["  - [x] sub done", "    - [ ] sub-sub one"],
    });
  });
});

describe("computeReorder - mixed indent levels", () => {
  it("does not mix indent scopes", () => {
    const lines = [
      "- [ ] top level one",
      "  - [x] nested done",
      "  - [ ] nested two",
      "- [ ] top level two",
    ];
    const result = computeReorder(lines, 1, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 1,
      removeTo: 1,
      insertAt: 2,
      lines: ["  - [x] nested done"],
    });
  });

  it("tabs work as indent", () => {
    const lines = [
      "- [x] done task",
      "\t- [ ] child",
      "- [ ] sibling",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 1,
      insertAt: 2,
      lines: ["- [x] done task", "\t- [ ] child"],
    });
  });
});

describe("computeReorder - above-completed placement", () => {
  const aboveSettings: ReorderSettings = {
    ...DEFAULT_TEST_SETTINGS,
    placement: "above-completed",
  };

  it("places newly completed task above existing completed tasks", () => {
    const lines = [
      "- [x] newly done",
      "- [ ] incomplete",
      "- [x] previously done",
    ];
    const result = computeReorder(lines, 0, aboveSettings);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] newly done"],
    });
  });

  it("places after last incomplete when multiple completed at end", () => {
    const lines = [
      "- [x] newly done",
      "- [ ] incomplete one",
      "- [ ] incomplete two",
      "- [x] old done one",
      "- [x] old done two",
    ];
    const result = computeReorder(lines, 0, aboveSettings);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 2,
      lines: ["- [x] newly done"],
    });
  });

  it("no-op when already at correct position", () => {
    const lines = [
      "- [ ] incomplete",
      "- [x] newly done",
      "- [x] old done",
    ];
    const result = computeReorder(lines, 1, aboveSettings);
    expect(result).toBeNull();
  });

  it("moves to bottom when no existing completed tasks", () => {
    const lines = [
      "- [x] newly done",
      "- [ ] task two",
      "- [ ] task three",
    ];
    const result = computeReorder(lines, 0, aboveSettings);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 2,
      lines: ["- [x] newly done"],
    });
  });
});

describe("computeReorder - code fence immunity", () => {
  it("checkbox-like lines inside code fence are ignored", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "```",
      "- [x] this is code not a task",
      "```",
      "- [ ] task after fence",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] done task"],
    });
  });

  it("tilde fence also bounds group", () => {
    const lines = [
      "- [x] done task",
      "- [ ] task two",
      "~~~",
      "- [ ] inside fence",
      "~~~",
    ];
    const result = computeReorder(lines, 0, DEFAULT_TEST_SETTINGS);
    expect(result).toEqual({
      removeFrom: 0,
      removeTo: 0,
      insertAt: 1,
      lines: ["- [x] done task"],
    });
  });

  it("completed line index inside a fence returns null", () => {
    const lines = [
      "```",
      "- [x] this looks complete but is inside a fence",
      "- [ ] also in fence",
      "```",
    ];
    const result = computeReorder(lines, 1, DEFAULT_TEST_SETTINGS);
    expect(result).toBeNull();
  });
});

describe("getIndentLevel", () => {
  it("empty string returns 0", () => {
    expect(getIndentLevel("")).toBe(0);
  });

  it("two spaces returns 2", () => {
    expect(getIndentLevel("  ")).toBe(2);
  });

  it("one tab returns 4", () => {
    expect(getIndentLevel("\t")).toBe(4);
  });

  it("mixed tab and space returns sum", () => {
    expect(getIndentLevel("\t ")).toBe(5);
  });

  it("four spaces returns 4", () => {
    expect(getIndentLevel("    ")).toBe(4);
  });
});

describe("isGroupBoundary", () => {
  it("blank line is boundary", () => {
    expect(isGroupBoundary("")).toBe(true);
  });

  it("whitespace-only line is boundary", () => {
    expect(isGroupBoundary("   ")).toBe(true);
  });

  it("h1 heading is boundary", () => {
    expect(isGroupBoundary("# Title")).toBe(true);
  });

  it("h3 heading is boundary", () => {
    expect(isGroupBoundary("### Section")).toBe(true);
  });

  it("code fence is boundary", () => {
    expect(isGroupBoundary("```")).toBe(true);
  });

  it("tilde fence is boundary", () => {
    expect(isGroupBoundary("~~~")).toBe(true);
  });

  it("blockquote is boundary", () => {
    expect(isGroupBoundary("> quote")).toBe(true);
  });

  it("normal text is not boundary", () => {
    expect(isGroupBoundary("some text")).toBe(false);
  });

  it("checkbox line is not boundary", () => {
    expect(isGroupBoundary("- [ ] task")).toBe(false);
  });
});

describe("isInsideFence", () => {
  it("line before any fence returns false", () => {
    const lines = ["normal text", "```", "code", "```"];
    expect(isInsideFence(lines, 0)).toBe(false);
  });

  it("line inside fence returns true", () => {
    const lines = ["```", "- [x] inside fence", "```"];
    expect(isInsideFence(lines, 1)).toBe(true);
  });

  it("line after closed fence returns false", () => {
    const lines = ["```", "code", "```", "after fence"];
    expect(isInsideFence(lines, 3)).toBe(false);
  });

  it("tilde fence works the same", () => {
    const lines = ["~~~", "inside", "~~~"];
    expect(isInsideFence(lines, 1)).toBe(true);
  });

  it("multiple fences track toggle state", () => {
    const lines = ["```", "a", "```", "between", "```", "b", "```"];
    expect(isInsideFence(lines, 1)).toBe(true);
    expect(isInsideFence(lines, 3)).toBe(false);
    expect(isInsideFence(lines, 5)).toBe(true);
  });

  it("~~~ inside a ``` block does not close it", () => {
    const lines = ["```", "~~~", "- [x] still code", "```", "after"];
    expect(isInsideFence(lines, 2)).toBe(true);
    expect(isInsideFence(lines, 4)).toBe(false);
  });

  it("longer opener is not closed by a shorter fence", () => {
    const lines = ["````", "```", "- [x] still code", "````", "after"];
    expect(isInsideFence(lines, 2)).toBe(true);
    expect(isInsideFence(lines, 4)).toBe(false);
  });

  it("fence with an info string does not close", () => {
    const lines = ["```", "```js", "- [x] still code", "```", "after"];
    expect(isInsideFence(lines, 2)).toBe(true);
    expect(isInsideFence(lines, 4)).toBe(false);
  });

  it("partitionGroups and collectCompleted leave tasks in mismatched fences alone", () => {
    const lines = ["```", "~~~", "- [x] code A", "- [ ] code B", "```"];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual(lines);
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual(lines);
  });
});

describe("partitionGroups", () => {
  it("moves completed task to bottom of flat group", () => {
    const lines = [
      "- [x] done",
      "- [ ] pending one",
      "- [ ] pending two",
    ];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending one",
      "- [ ] pending two",
      "- [x] done",
    ]);
  });

  it("handles multiple groups separated by blank line", () => {
    const lines = [
      "- [x] done A",
      "- [ ] pending A",
      "",
      "- [x] done B",
      "- [ ] pending B",
    ];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending A",
      "- [x] done A",
      "",
      "- [ ] pending B",
      "- [x] done B",
    ]);
  });

  it("handles nested subtasks following their parent", () => {
    const lines = [
      "- [x] done parent",
      "  - [ ] child one",
      "  - [ ] child two",
      "- [ ] pending parent",
    ];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending parent",
      "- [x] done parent",
      "  - [ ] child one",
      "  - [ ] child two",
    ]);
  });

  it("recursively partitions subtask groups", () => {
    const lines = [
      "- [ ] parent",
      "  - [x] sub done",
      "  - [ ] sub pending",
    ];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] parent",
      "  - [ ] sub pending",
      "  - [x] sub done",
    ]);
  });

  it("returns non-checkbox lines unchanged", () => {
    const lines = ["plain text", "more text"];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "plain text",
      "more text",
    ]);
  });

  it("returns empty array for empty input", () => {
    expect(partitionGroups([], DEFAULT_TEST_SETTINGS)).toEqual([]);
  });

  it("handles heading-separated groups independently", () => {
    const lines = [
      "## Section A",
      "- [x] done",
      "- [ ] pending",
      "## Section B",
      "- [x] also done",
      "- [ ] also pending",
    ];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "## Section A",
      "- [ ] pending",
      "- [x] done",
      "## Section B",
      "- [ ] also pending",
      "- [x] also done",
    ]);
  });

  it("preserves order when all completed", () => {
    const lines = ["- [x] first", "- [x] second", "- [x] third"];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [x] first",
      "- [x] second",
      "- [x] third",
    ]);
  });

  it("preserves order when all incomplete", () => {
    const lines = ["- [ ] first", "- [ ] second", "- [ ] third"];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] first",
      "- [ ] second",
      "- [ ] third",
    ]);
  });

  it("respects excluded characters", () => {
    const lines = [
      "- [?] question task",
      "- [ ] pending",
      "- [x] done",
    ];
    expect(partitionGroups(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [?] question task",
      "- [ ] pending",
      "- [x] done",
    ]);
  });
});

describe("collectCompleted", () => {
  it("moves completed tasks under a Completed heading", () => {
    const lines = [
      "- [x] done",
      "- [ ] pending",
    ];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] done",
    ]);
  });

  it("moves subtasks with parent when moveWithSubtasks is true", () => {
    const lines = [
      "- [x] done parent",
      "  - [ ] child",
      "- [ ] pending",
    ];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] done parent",
      "  - [ ] child",
    ]);
  });

  it("moves only parent line when moveWithSubtasks is false", () => {
    const lines = [
      "- [x] done parent",
      "  - [ ] child",
      "- [ ] pending",
    ];
    const settings: ReorderSettings = {
      ...DEFAULT_TEST_SETTINGS,
      moveWithSubtasks: false,
    };
    expect(collectCompleted(lines, settings)).toEqual([
      "  - [ ] child",
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] done parent",
    ]);
  });

  it("returns input unchanged when no completed tasks", () => {
    const lines = ["- [ ] one", "- [ ] two"];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual(lines);
  });

  it("trims trailing blank lines before appending section", () => {
    const lines = [
      "- [ ] pending",
      "- [x] done",
      "",
      "",
    ];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] done",
      "",
    ]);
  });

  it("respects excluded characters", () => {
    const lines = [
      "- [?] question",
      "- [x] done",
      "- [ ] pending",
    ];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [?] question",
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] done",
    ]);
  });

  it("collects multiple completed tasks in order", () => {
    const lines = [
      "- [x] first done",
      "- [ ] pending",
      "- [x] second done",
    ];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] first done",
      "- [x] second done",
    ]);
  });

  it("uses custom completed heading", () => {
    const lines = [
      "- [x] done",
      "- [ ] pending",
    ];
    const settings: ReorderSettings = {
      ...DEFAULT_TEST_SETTINGS,
      completedHeading: "Done",
    };
    expect(collectCompleted(lines, settings)).toEqual([
      "- [ ] pending",
      "",
      "## Done",
      "",
      "- [x] done",
    ]);
  });
});

describe("hasOpenParent", () => {
  it("returns false for top-level task", () => {
    const lines = ["- [x] done"];
    expect(hasOpenParent(lines, 0, DEFAULT_TEST_SETTINGS.excludedChars)).toBe(false);
  });

  it("returns true when parent is open", () => {
    const lines = [
      "- [ ] parent",
      "  - [x] child",
    ];
    expect(hasOpenParent(lines, 1, DEFAULT_TEST_SETTINGS.excludedChars)).toBe(true);
  });

  it("returns false when parent is completed", () => {
    const lines = [
      "- [x] parent",
      "  - [x] child",
    ];
    expect(hasOpenParent(lines, 1, DEFAULT_TEST_SETTINGS.excludedChars)).toBe(false);
  });

  it("returns true for deeply nested with open ancestor", () => {
    const lines = [
      "- [ ] grandparent",
      "  - [x] parent",
      "    - [x] child",
    ];
    expect(hasOpenParent(lines, 2, DEFAULT_TEST_SETTINGS.excludedChars)).toBe(false);
  });
});

describe("skipSubtasksWithOpenParent", () => {
  const skipSettings: ReorderSettings = {
    ...DEFAULT_TEST_SETTINGS,
    skipSubtasksWithOpenParent: true,
  };

  it("computeReorder skips completed subtask with open parent", () => {
    const lines = [
      "- [ ] parent",
      "  - [x] child",
      "  - [ ] sibling",
    ];
    const result = computeReorder(lines, 1, skipSettings);
    expect(result).toBeNull();
  });

  it("computeReorder moves completed subtask with completed parent", () => {
    const lines = [
      "- [x] parent",
      "  - [x] child",
      "  - [ ] sibling",
    ];
    const result = computeReorder(lines, 1, skipSettings);
    expect(result).not.toBeNull();
  });

  it("collectCompleted skips subtask with open parent", () => {
    const lines = [
      "- [ ] parent",
      "  - [x] child",
      "- [x] top-level done",
    ];
    expect(collectCompleted(lines, skipSettings)).toEqual([
      "- [ ] parent",
      "  - [x] child",
      "",
      "## Completed",
      "",
      "- [x] top-level done",
    ]);
  });

  it("partitionGroups preserves subtask order under open parent", () => {
    const lines = [
      "- [ ] parent",
      "  - [x] done child",
      "  - [ ] open child",
    ];
    expect(partitionGroups(lines, skipSettings)).toEqual([
      "- [ ] parent",
      "  - [x] done child",
      "  - [ ] open child",
    ]);
  });
});

describe("sectionAwareCollection", () => {
  const sectionSettings: ReorderSettings = {
    ...DEFAULT_TEST_SETTINGS,
    sectionAwareCollection: true,
  };

  it("groups collected tasks under their source headings", () => {
    const lines = [
      "## Shopping",
      "- [x] milk",
      "- [ ] bread",
      "## Work",
      "- [x] email",
      "- [ ] report",
    ];
    expect(collectCompleted(lines, sectionSettings)).toEqual([
      "## Shopping",
      "- [ ] bread",
      "## Work",
      "- [ ] report",
      "",
      "## Completed",
      "",
      "### Shopping",
      "- [x] milk",
      "### Work",
      "- [x] email",
    ]);
  });

  it("bumps heading level by one", () => {
    const lines = [
      "### Deep section",
      "- [x] done",
      "- [ ] pending",
    ];
    expect(collectCompleted(lines, sectionSettings)).toEqual([
      "### Deep section",
      "- [ ] pending",
      "",
      "### Completed",
      "",
      "#### Deep section",
      "- [x] done",
    ]);
  });

  it("puts unsectioned tasks before sectioned ones", () => {
    const lines = [
      "- [x] no section",
      "## Section A",
      "- [x] in section",
      "- [ ] pending",
    ];
    expect(collectCompleted(lines, sectionSettings)).toEqual([
      "## Section A",
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] no section",
      "### Section A",
      "- [x] in section",
    ]);
  });

  it("falls back to flat collection when disabled", () => {
    const lines = [
      "## Section",
      "- [x] done",
      "- [ ] pending",
    ];
    expect(collectCompleted(lines, DEFAULT_TEST_SETTINGS)).toEqual([
      "## Section",
      "- [ ] pending",
      "",
      "## Completed",
      "",
      "- [x] done",
    ]);
  });
});

describe("review regressions", () => {
  const S = DEFAULT_TEST_SETTINGS;
  const MINIMAL = { ...S, excludedChars: DEFAULT_EXCLUDED_CHARS };

  it("treats [/] in-progress as not completed by default", () => {
    expect(computeReorder(["- [/] a", "- [ ] b"], 0, MINIMAL)).toBeNull();
  });

  it("collectCompleted is idempotent", () => {
    const once = collectCompleted(["- [ ] a", "- [x] b", ""], S);
    expect(collectCompleted(once, S)).toEqual(once);
  });

  it("collectCompleted appends into an existing Completed section", () => {
    const lines = ["- [ ] a", "- [x] c", "", "## Completed", "", "- [x] b", "", "## Later", "- [x] d"];
    expect(collectCompleted(lines, S)).toEqual([
      "- [ ] a", "", "## Completed", "", "- [x] b", "- [x] c", "- [x] d", "", "## Later",
    ]);
  });

  it("section-aware collect is idempotent and never nests Completed", () => {
    const SA = { ...S, sectionAwareCollection: true };
    const once = collectCompleted(["# H", "- [ ] a", "- [x] b"], SA);
    expect(once).toEqual(["# H", "- [ ] a", "", "## Completed", "", "### H", "- [x] b"]);
    expect(collectCompleted(once, SA)).toEqual(once);
    const more = collectCompleted([...once.slice(0, 2), "- [x] c", ...once.slice(2)], SA);
    expect(more).toEqual(["# H", "- [ ] a", "", "## Completed", "", "### H", "- [x] b", "- [x] c"]);
  });

  it("bulk commands ignore code fences and frontmatter", () => {
    const lines = ["---", "- [x] yaml", "- [ ] yaml", "---", "```", "- [x] code", "- [ ] code", "```", "- [ ] p"];
    expect(collectCompleted(lines, S)).toEqual(lines);
    expect(partitionGroups(lines, S)).toEqual(lines);
  });

  it("reuses an existing Completed heading at any level, case and closing #s aside", () => {
    for (const h of ["# Completed", "## completed", "### Completed ###"]) {
      expect(collectCompleted(["- [x] a", "- [ ] b", "", h, "- [x] old"], S)).toEqual([
        "- [ ] b", "", h, "", "- [x] old", "- [x] a",
      ]);
    }
  });

  it("creates Completed at the note's top section level", () => {
    const make = (lines: string[]) => collectCompleted(lines, S).find((l) => l.endsWith("Completed"));
    expect(make(["# A", "- [x] a", "# B"])).toBe("# Completed");
    expect(make(["# Title", "## A", "- [x] a"])).toBe("## Completed");
    expect(make(["### A", "- [x] a", "#### B"])).toBe("### Completed");
    expect(make(["- [x] a"])).toBe("## Completed");
  });

  it("a heading setting with #s pins the level and still matches other levels", () => {
    const P = { ...S, completedHeading: "# Done" };
    expect(collectCompleted(["## A", "- [x] a"], P)).toEqual(["## A", "", "# Done", "", "- [x] a"]);
    expect(collectCompleted(["- [x] a", "", "### Done"], P)).toEqual(["", "### Done", "", "- [x] a"]);
  });

  it("ends the Completed section at the next heading of its level or higher", () => {
    const lines = ["- [x] a", "", "# Completed", "- [x] old", "## Notes", "text", "# After"];
    expect(collectCompleted(lines, S)).toEqual([
      "", "# Completed", "", "- [x] old", "- [x] a", "## Notes", "text", "", "# After",
    ]);
  });

  it("nests source headings one level under an H1 Completed", () => {
    const SA = { ...S, sectionAwareCollection: true };
    expect(collectCompleted(["# A", "- [x] a", "# B", "- [ ] b"], SA)).toEqual([
      "# A", "# B", "- [ ] b", "", "# Completed", "", "## A", "- [x] a",
    ]);
  });

  it("collectCompleted dedents collected subtasks", () => {
    expect(collectCompleted(["- [ ] p", "    - [x] deep", "      - [ ] kid"], S)).toEqual([
      "- [ ] p", "", "## Completed", "", "- [x] deep", "  - [ ] kid",
    ]);
  });

  it("collectCompleted keeps the file's trailing newline", () => {
    expect(collectCompleted(["- [x] a", "- [ ] b", ""], S)).toEqual(["- [ ] b", "", "## Completed", "", "- [x] a", ""]);
  });

  it("hasOpenParent stops at a plain-bullet parent", () => {
    expect(hasOpenParent(["- [ ] other", "- project", "  - [x] sub"], 2, S.excludedChars)).toBe(false);
  });

  it("partitionGroups and computeReorder agree on tab = 4 spaces", () => {
    const lines = ["- [ ] p", "\t- [x] c1", "    - [ ] c2"];
    expect(computeReorder(lines, 1, S)).not.toBeNull();
    expect(partitionGroups(lines, S)).toEqual(["- [ ] p", "    - [ ] c2", "\t- [x] c1"]);
  });

  it("partitionGroups treats whitespace-only lines as boundaries", () => {
    const lines = ["- [x] a", "   ", "- [ ] b"];
    expect(partitionGroups(lines, S)).toEqual(lines);
  });
});

describe("buildMoveChanges", () => {
  const apply = (doc: string, index: number, placement: ReorderSettings["placement"]) => {
    const state = EditorState.create({ doc });
    const r = computeReorder(state.doc.toJSON(), index, { ...DEFAULT_TEST_SETTINGS, placement });
    if (!r) throw new Error("no move");
    const { changes, movedLineStart } = buildMoveChanges(state.doc, r);
    const next = state.update({ changes }).state.doc;
    return { text: next.toString(), moved: next.lineAt(movedLineStart).text };
  };

  it("moves down", () => {
    expect(apply("- [x] a\n- [ ] b\n- [ ] c", 0, "bottom")).toEqual({ text: "- [ ] b\n- [ ] c\n- [x] a", moved: "- [x] a" });
  });

  it("moves up from the last line without adding a trailing newline", () => {
    expect(apply("- [ ] a\n- [x] c\n- [x] n", 2, "above-completed")).toEqual({
      text: "- [ ] a\n- [x] n\n- [x] c", moved: "- [x] n",
    });
  });
});

describe("checkboxToggles", () => {
  const ex = DEFAULT_EXCLUDED_CHARS;
  const state = EditorState.create({ doc: "- [ ] a\n- [/] b\n- [x] c" });
  const toggle = (at: number, ch: string, userEvent?: string) =>
    checkboxToggles(state.update({ changes: { from: at, to: at + 1, insert: ch }, userEvent }), ex);

  it("reports newly completed lines", () => expect(toggle(3, "x")).toEqual({ done: [0], undone: [] }));
  it("treats in-progress to done as completion", () => expect(toggle(11, "x")).toEqual({ done: [8], undone: [] }));
  it("ignores open to in-progress", () => expect(toggle(3, "/")).toEqual({ done: [], undone: [] }));
  it("reports unchecking", () => expect(toggle(19, " ")).toEqual({ done: [], undone: [16] }));
  it("ignores undo and redo", () => {
    expect(toggle(3, "x", "undo")).toEqual({ done: [], undone: [] });
    expect(toggle(3, "x", "redo")).toEqual({ done: [], undone: [] });
  });
});

describe("polish regressions", () => {
  const ex = DEFAULT_EXCLUDED_CHARS;
  const run = (doc: string, spec: Parameters<EditorState["update"]>[0]) => {
    const s = EditorState.create({ doc });
    return checkboxToggles(s.update(spec), ex);
  };

  it("ignores Alt+Up line moves of a completed task", () => {
    expect(run("- [ ] open\n- [x] done", { changes: [{ from: 0, to: 11 }, { from: 21, insert: "\n- [ ] open" }], userEvent: "move.line" }))
      .toEqual({ done: [], undone: [] });
  });

  it("ignores deleting the line above a completed task", () => {
    expect(run("- [ ] a\n- [x] b", { changes: { from: 0, to: 8 } })).toEqual({ done: [], undone: [] });
  });

  it("ignores pasting a completed task", () => {
    expect(run("- [ ] a", { changes: { from: 7, insert: "\n- [x] pasted" } })).toEqual({ done: [], undone: [] });
  });

  it("detects Tasks recurring completion (line replaced by next + done copy)", () => {
    const doc = "- [ ] a\n- [ ] r 🔁 every day";
    const res = run(doc, { changes: { from: 8, to: doc.length, insert: "- [ ] r 🔁 every day\n- [x] r ✅ today" } });
    expect(res.done).toHaveLength(1);
  });

  it("renumbers an ordered list on auto-move", () => {
    const state = EditorState.create({ doc: "1. [x] a\n2. [ ] b\n3. [ ] c" });
    const r = computeReorder(state.doc.toJSON(), 0, { ...DEFAULT_TEST_SETTINGS, placement: "bottom" });
    if (!r) throw new Error("no move");
    const next = state.update({ changes: buildMoveChanges(state.doc, r).changes }).state.doc.toString();
    expect(next).toBe("1. [ ] b\n2. [ ] c\n3. [x] a");
  });

  it("renumbers when moving above existing completed tasks", () => {
    const state = EditorState.create({ doc: "1. [x] a\n2. [ ] b\n3. [x] c\n   - sub\n4. [x] d" });
    const r = computeReorder(state.doc.toJSON(), 0, { ...DEFAULT_TEST_SETTINGS, placement: "above-completed" });
    if (!r) throw new Error("no move");
    const next = state.update({ changes: buildMoveChanges(state.doc, r).changes }).state.doc.toString();
    expect(next).toBe("1. [ ] b\n2. [x] a\n3. [x] c\n   - sub\n4. [x] d");
  });

  it("renumbers when the task moves up", () => {
    const state = EditorState.create({ doc: "1. [ ] a\n2. [x] c\n3. [x] n" });
    const r = computeReorder(state.doc.toJSON(), 2, { ...DEFAULT_TEST_SETTINGS, placement: "above-completed" });
    if (!r) throw new Error("no move");
    expect(state.update({ changes: buildMoveChanges(state.doc, r).changes }).state.doc.toString()).toBe("1. [ ] a\n2. [x] n\n3. [x] c");
  });

  it("leaves numbers alone in a list mixing bullets and numbers", () => {
    const r = computeReorder(["1. [x] a", "- [ ] b"], 0, DEFAULT_TEST_SETTINGS);
    expect(r?.renumber).toBeUndefined();
  });

  it("partitionGroups renumbers ordered lists", () => {
    expect(partitionGroups(["1. [x] a", "2. [ ] b", "3. [x] c", "4. [ ] d"], DEFAULT_TEST_SETTINGS))
      .toEqual(["1. [ ] b", "2. [ ] d", "3. [x] a", "4. [x] c"]);
  });
});

describe("buildCollectChanges", () => {
  const SA = { ...DEFAULT_TEST_SETTINGS, sectionAwareCollection: true };
  const run = (text: string, index: number, settings: ReorderSettings = DEFAULT_TEST_SETTINGS) => {
    const doc = EditorState.create({ doc: text }).doc;
    const r = buildCollectChanges(doc, index, settings);
    if (!r) return null;
    const next = r.changes.apply(doc);
    const hunks: number[] = [];
    r.changes.iterChangedRanges((fromA) => hunks.push(fromA));
    // Must equal collectCompleted restricted to that task
    expect(next.toString()).toBe(collectCompleted(doc.toJSON(), settings, index).join("\n"));
    expect(next.lineAt(r.movedLineStart).text).toBe(doc.line(index + 1).text.trimStart());
    return { text: next.toString(), moved: next.lineAt(r.movedLineStart).text, hunks: hunks.length };
  };

  it("moves the issue's snippet into an existing Completed section", () => {
    const text = "## Section\n- [ ] pending\n- [x] done\n## Completed\n\n";
    expect(run(text, 2)).toEqual({
      text: "## Section\n- [ ] pending\n## Completed\n\n- [x] done\n", moved: "- [x] done", hunks: 2,
    });
    expect(run(text, 2, SA)).toMatchObject({
      text: "## Section\n- [ ] pending\n## Completed\n\n### Section\n- [x] done\n", moved: "- [x] done",
    });
  });

  it("creates the section when missing", () => {
    expect(run("## Section\n- [ ] pending\n- [x] done", 2)).toMatchObject({
      text: "## Section\n- [ ] pending\n\n## Completed\n\n- [x] done", moved: "- [x] done",
    });
    expect(run("## Section\n- [x] done\n- [ ] pending\n", 1, SA)?.text).toBe(
      "## Section\n- [ ] pending\n\n## Completed\n\n### Section\n- [x] done\n"
    );
  });

  it("handles the task as the last line with no section", () => {
    expect(run("- [ ] a\n- [x] b", 1)).toMatchObject({ text: "- [ ] a\n\n## Completed\n\n- [x] b", moved: "- [x] b" });
    expect(run("- [x] only", 0)?.text).toBe("\n## Completed\n\n- [x] only");
  });

  it("leaves text between the task and the section untouched", () => {
    const r = run("- [x] a\n- [ ] b\n\nsome notes\nmore notes\n\n## Completed\n\n- [x] old\n\n## Later\nx", 0);
    expect(r).toEqual({
      text: "- [ ] b\n\nsome notes\nmore notes\n\n## Completed\n\n- [x] old\n- [x] a\n\n## Later\nx",
      moved: "- [x] a",
      hunks: 2,
    });
  });

  it("only moves the requested task", () => {
    expect(run("- [x] a\n- [x] b\n- [ ] c", 1)?.text).toBe("- [x] a\n- [ ] c\n\n## Completed\n\n- [x] b");
  });

  it("matches collectCompleted across fixtures", () => {
    const fixtures = [
      "# A\n- [ ] p\n    - [x] sub\n- [x] q\n  - [ ] kid\n\n# B\n- [x] r\n\n## Completed\n\n### A\n- [x] old",
      "---\ntitle: t\n---\n1. [x] one\n2. [ ] two\n",
      "- [x] a\n```\n- [x] fenced\n```\n## Completed  \n- [x] z\n## After\n",
    ];
    for (const text of fixtures) {
      const lines = text.split("\n");
      for (const s of [DEFAULT_TEST_SETTINGS, SA, { ...SA, moveWithSubtasks: false }]) {
        lines.forEach((_, i) => run(text, i, s));
      }
    }
  });

  it("is a no-op inside Completed, in a fence, or under an open parent with skip on", () => {
    expect(run("- [ ] a\n\n## Completed\n\n- [x] b", 4)).toBeNull();
    expect(run("- [ ] a\n\n## Completed  \n\n- [x] b", 4)).toBeNull();
    expect(run("```\n- [x] a\n```", 1)).toBeNull();
    expect(run("- [ ] open\n  - [x] child", 1, { ...DEFAULT_TEST_SETTINGS, skipSubtasksWithOpenParent: true })).toBeNull();
    expect(run("- [ ] open", 0)).toBeNull();
  });

  it("moves subtasks along only with moveWithSubtasks on", () => {
    const text = "- [x] p\n  - [ ] kid\n- [ ] q";
    expect(run(text, 0)?.text).toBe("- [ ] q\n\n## Completed\n\n- [x] p\n  - [ ] kid");
    expect(run(text, 0, { ...DEFAULT_TEST_SETTINGS, moveWithSubtasks: false })?.text).toBe(
      "  - [ ] kid\n- [ ] q\n\n## Completed\n\n- [x] p"
    );
  });
});
