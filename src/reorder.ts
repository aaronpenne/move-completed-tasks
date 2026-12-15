import { ChangeSet, Text, Transaction } from "@codemirror/state";

export interface ReorderSettings {
  moveWithSubtasks: boolean;
  placement: 'bottom' | 'above-completed';
  excludedChars: string;
  completedHeading: string;
  skipSubtasksWithOpenParent: boolean;
  sectionAwareCollection: boolean;
}

export interface MoveDescriptor {
  removeFrom: number;
  removeTo: number;
  insertAt: number;
  lines: string[];
  /** Ordered-list siblings (original line index) whose number changes so the list stays sequential. */
  renumber?: { line: number; num: string }[];
}

// Minimal theme decorators plus in-progress (/), forwarded (>) and scheduled (<).
export const DEFAULT_EXCLUDED_CHARS = '?!*"lbiSIpcfkwud/<>';

const CHECKBOX_RE = /^(\s*)([-*+]|\d+\.)\s+\[(.)\]\s/;
const HEADING_RE = /^#{1,6}\s/;
const FENCE_RE = /^(\s*)(```|~~~)/;
const FENCE_OPEN_RE = /^\s*(`{3,}(?!.*`)|~{3,})/;
const BLOCKQUOTE_RE = /^(\s*>)/;
const NUMBER_RE = /^(\s*)(\d+)\./;

function listNumber(line: string): string | null {
  return line.match(NUMBER_RE)?.[2] ?? null;
}

function withNumber(line: string, num: string): string {
  return line.replace(NUMBER_RE, `$1${num}.`);
}

/** ATX heading level and text (closing #s stripped), or null. */
function parseHeading(line: string): { level: number; text: string } | null {
  const m = line.match(/^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
  return m ? { level: m[1].length, text: m[2] } : null;
}

function headingLevel(line: string): number {
  return parseHeading(line)?.level ?? 0;
}

export function parseCheckbox(line: string): { indent: string; status: string } | null {
  const m = line.match(CHECKBOX_RE);
  if (!m) return null;
  return { indent: m[1], status: m[3] };
}

export function getIndentLevel(indent: string): number {
  let level = 0;
  for (const ch of indent) {
    level += ch === "\t" ? 4 : 1;
  }
  return level;
}

function indentOf(line: string): number {
  return getIndentLevel(line.match(/^\s*/)?.[0] ?? "");
}

export function isGroupBoundary(line: string): boolean {
  if (line.trim() === "") return true;
  if (HEADING_RE.test(line)) return true;
  if (FENCE_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  return false;
}

export function isCompleted(status: string, excludedChars: string): boolean {
  if (status === " ") return false;
  if (excludedChars.includes(status)) return false;
  return true;
}

/**
 * Fence state after `line`: the open fence marker, or null outside code.
 * Per CommonMark, a fence closes only with the same char, at least as long, and no info string.
 */
function nextFence(line: string, open: string | null): string | null {
  if (open === null) return line.match(FENCE_OPEN_RE)?.[1] ?? null;
  const m = line.match(/^\s*(`+|~+)\s*$/);
  return m && m[1][0] === open[0] && m[1].length >= open.length ? null : open;
}

export function isInsideFence(docLines: string[], lineIndex: number): boolean {
  let fence: string | null = null;
  for (let i = 0; i < lineIndex; i++) fence = nextFence(docLines[i], fence);
  return fence !== null;
}

/** Number of leading lines that are YAML frontmatter (0 if none). */
function frontmatterEnd(lines: string[]): number {
  if (lines[0] !== "---") return 0;
  const close = lines.indexOf("---", 1);
  return close === -1 ? 0 : close + 1;
}

/** Last line of the block starting at `start`: the line plus following non-blank lines indented deeper than `indent`. */
function blockEnd(lines: string[], start: number, indent: number): number {
  let end = start;
  while (end + 1 < lines.length && lines[end + 1].trim() !== "" && indentOf(lines[end + 1]) > indent) end++;
  return end;
}

export function hasOpenParent(docLines: string[], lineIndex: number, excludedChars: string): boolean {
  const lineParsed = parseCheckbox(docLines[lineIndex]);
  if (!lineParsed) return false;
  const lineIndent = getIndentLevel(lineParsed.indent);

  for (let i = lineIndex - 1; i >= 0; i--) {
    const line = docLines[i];
    if (isGroupBoundary(line)) return false;
    if (indentOf(line) >= lineIndent) continue;
    const p = parseCheckbox(line);
    return p !== null && !isCompleted(p.status, excludedChars);
  }
  return false;
}

interface SiblingEntry {
  lineIndex: number;
  blockEnd: number;
}

function findSiblingGroup(
  docLines: string[],
  startIndex: number,
  startEnd: number,
  targetIndentLevel: number
): SiblingEntry[] {
  const siblings: SiblingEntry[] = [{ lineIndex: startIndex, blockEnd: startEnd }];

  // Returns true if line i is a sibling checkbox, false if it ends the group, null if it is a deeper line to skip.
  const classify = (i: number): boolean | null => {
    const l = docLines[i];
    if (isGroupBoundary(l)) return false;
    const indent = indentOf(l);
    if (indent > targetIndentLevel) return null;
    return indent === targetIndentLevel && parseCheckbox(l) !== null;
  };

  for (let i = startIndex - 1; i >= 0; i--) {
    const c = classify(i);
    if (c === false) break;
    if (c) siblings.unshift({ lineIndex: i, blockEnd: blockEnd(docLines, i, targetIndentLevel) });
  }

  for (let i = startEnd + 1; i < docLines.length; i++) {
    const c = classify(i);
    if (c === false) break;
    if (c) {
      const end = blockEnd(docLines, i, targetIndentLevel);
      siblings.push({ lineIndex: i, blockEnd: end });
      i = end;
    }
  }

  return siblings;
}

function computeInsertionPoint(docLines: string[], group: SiblingEntry[], settings: ReorderSettings): number {
  if (settings.placement === "bottom") {
    return group[group.length - 1].blockEnd;
  }

  // "above-completed": walk backward from group end past completed siblings
  let insertIdx = group.length - 1;
  while (insertIdx > 0) {
    const p = parseCheckbox(docLines[group[insertIdx].lineIndex]);
    if (p && isCompleted(p.status, settings.excludedChars)) {
      insertIdx--;
    } else {
      break;
    }
  }

  return group[insertIdx].blockEnd;
}

export function partitionGroups(lines: string[], settings: ReorderSettings): string[] {
  let i = frontmatterEnd(lines);
  const output = lines.slice(0, i);
  let fence: string | null = null;

  while (i < lines.length) {
    fence = nextFence(lines[i], fence);
    const parsed = fence ? null : parseCheckbox(lines[i]);
    if (!parsed) {
      output.push(lines[i]);
      i++;
      continue;
    }

    const groupIndent = getIndentLevel(parsed.indent);
    const incomplete: string[][] = [];
    const completed: string[][] = [];

    const nums: (string | null)[] = [];
    while (i < lines.length) {
      const p = parseCheckbox(lines[i]);
      if (!p || getIndentLevel(p.indent) !== groupIndent) break;
      const end = blockEnd(lines, i, groupIndent);
      nums.push(listNumber(lines[i]));
      (isCompleted(p.status, settings.excludedChars) ? completed : incomplete).push(lines.slice(i, end + 1));
      i = end + 1;
    }

    // Ordered lists keep their numbers by position, so the list still counts 1, 2, 3 after sorting
    const ordered = nums.every((n) => n !== null);
    let pos = 0;
    const emit = (blocks: string[][], parentCompleted: boolean) => {
      for (const block of blocks) {
        const num = nums[pos++];
        output.push(ordered && num !== null ? withNumber(block[0], num) : block[0]);
        const subtaskLines = block.slice(1);
        if (settings.skipSubtasksWithOpenParent && !parentCompleted) {
          output.push(...subtaskLines);
        } else {
          output.push(...partitionGroups(subtaskLines, settings));
        }
      }
    };

    emit(incomplete, false);
    emit(completed, true);
  }

  return output;
}

/** Collect completed tasks under the Completed heading; with `only`, collect just the task block starting at that line. */
export function collectCompleted(lines: string[], settings: ReorderSettings, only?: number): string[] {
  return collect(lines, settings, only).result;
}

/** `movedAt` is where the `only` block's first line lands in `result` (-1 when nothing moved). */
function collect(lines: string[], settings: ReorderSettings, only?: number): { result: string[]; movedAt: number } {
  // "Done" matches the note's level; "# Done" pins the level for new sections
  const [, pinned = "", rawName] = settings.completedHeading.match(/^(#{1,6})?\s*(.*)$/) as RegExpMatchArray;
  const name = rawName.toLowerCase();
  let i = frontmatterEnd(lines);
  const remaining = lines.slice(0, i);
  const flat: string[] = [];
  // Source heading line -> collected task lines (Map keeps first-seen order)
  const sources = new Map<string, string[]>();
  // Existing Completed heading line, its body, and where it sits in `remaining`
  let sectionLine = "";
  let section: string[] | null = null;
  let sectionAt = -1;
  let currentHeading: string | null = null;
  const levels: number[] = [];
  let fence: string | null = null;

  for (; i < lines.length; i++) {
    const line = lines[i];
    fence = nextFence(line, fence);
    const h = fence ? null : parseHeading(line);

    if (h && section === null && h.text.toLowerCase() === name) {
      // The existing section runs to the next heading of the same or a higher level
      let end = i + 1;
      while (end < lines.length && !(headingLevel(lines[end]) && headingLevel(lines[end]) <= h.level)) end++;
      sectionLine = line;
      section = lines.slice(i + 1, end);
      sectionAt = remaining.length;
      i = end - 1;
      continue;
    }

    if (h) {
      currentHeading = line;
      levels.push(h.level);
    }

    const parsed = fence ? null : parseCheckbox(line);
    if (!parsed || (only !== undefined && i !== only) || !isCompleted(parsed.status, settings.excludedChars) ||
        (settings.skipSubtasksWithOpenParent && hasOpenParent(lines, i, settings.excludedChars))) {
      remaining.push(line);
      continue;
    }

    const end = settings.moveWithSubtasks ? blockEnd(lines, i, getIndentLevel(parsed.indent)) : i;
    const block = lines.slice(i, end + 1).map((l) => (l.startsWith(parsed.indent) ? l.slice(parsed.indent.length) : l));
    i = end;

    if (settings.sectionAwareCollection && currentHeading) {
      sources.set(currentHeading, [...(sources.get(currentHeading) ?? []), ...block]);
    } else {
      flat.push(...block);
    }
  }

  if (flat.length === 0 && sources.size === 0) return { result: lines, movedAt: -1 };

  // A new section sits at the note's top section level; a lone leading H1 is the title, not a section
  const sectionLevels = levels[0] === 1 && levels.filter((l) => l === 1).length === 1 ? levels.slice(1) : levels;
  const level = section ? headingLevel(sectionLine)
    : pinned ? pinned.length : sectionLevels.length ? Math.min(...sectionLevels) : 2;
  const completedHeading = section ? sectionLine : `${"#".repeat(level)} ${rawName}`;

  // Bump source headings one level, but never above level + 1 so they stay nested inside Completed
  const sections = new Map<string, string[]>();
  for (const [heading, tasks] of sources) {
    const h = parseHeading(heading) as { level: number; text: string };
    const key = `${"#".repeat(Math.min(6, Math.max(level + 1, h.level + 1)))} ${h.text}`;
    sections.set(key, [...(sections.get(key) ?? []), ...tasks]);
  }

  const body = section ?? [];
  while (body.length > 0 && body[body.length - 1].trim() === "") body.pop();
  if (body.length === 0 || body[0].trim() !== "") body.unshift("");

  // End of the run starting at `from`: stops before the next heading and any blank lines preceding it
  const runEnd = (from: number) => {
    let end = from;
    while (end < body.length && !HEADING_RE.test(body[end])) end++;
    while (end > from && body[end - 1].trim() === "") end--;
    return end;
  };

  // Body index of the last inserted run; with `only` there is exactly one
  let movedAt = runEnd(1);
  body.splice(movedAt, 0, ...flat);
  for (const [heading, tasks] of sections) {
    const at = body.indexOf(heading);
    if (at === -1) {
      movedAt = body.length + 1;
      body.push(heading, ...tasks);
    } else {
      movedAt = runEnd(at + 1);
      body.splice(movedAt, 0, ...tasks);
    }
  }

  let result: string[];
  let offset: number;
  if (sectionAt === -1) {
    while (remaining.length > 0 && remaining[remaining.length - 1].trim() === "") remaining.pop();
    offset = remaining.length + 2;
    result = [...remaining, "", completedHeading, ...body];
  } else {
    const after = remaining.slice(sectionAt);
    offset = sectionAt + 1;
    result = [...remaining.slice(0, sectionAt), completedHeading, ...body, ...(after.length > 0 ? ["", ...after] : [])];
  }

  if (lines[lines.length - 1] === "" && result[result.length - 1] !== "") result.push("");
  return { result, movedAt: offset + movedAt };
}

/**
 * CodeMirror changes that move the task block at `lineIndex` into the Completed section, as `collectCompleted`
 * with `only` would. Two hunks (delete the block, insert at the section) so text in between is left untouched.
 */
export function buildCollectChanges(
  doc: Text,
  lineIndex: number,
  settings: ReorderSettings
): { changes: ChangeSet; movedLineStart: number } | null {
  const lines = doc.toJSON();
  const parsed = parseCheckbox(lines[lineIndex] ?? "");
  if (!parsed) return null;
  const { result, movedAt } = collect(lines, settings, lineIndex);
  if (movedAt === -1) return null;

  const endIdx = settings.moveWithSubtasks ? blockEnd(lines, lineIndex, getIndentLevel(parsed.indent)) : lineIndex;
  const start = doc.line(lineIndex + 1);
  const end = doc.line(endIdx + 1);
  // Delete the block with one adjacent newline, as buildMoveChanges does (none if it is the whole doc)
  const del = ChangeSet.of(
    end.to < doc.length ? { from: start.from, to: end.to + 1 } : { from: Math.max(0, start.from - 1), to: end.to },
    doc.length
  );

  // The rest of the edit is a single span around the Completed section
  const oldText = del.apply(doc).toString();
  const newText = result.join("\n");
  let from = 0;
  while (from < oldText.length && oldText[from] === newText[from]) from++;
  let oldEnd = oldText.length;
  let newEnd = newText.length;
  while (oldEnd > from && newEnd > from && oldText[oldEnd - 1] === newText[newEnd - 1]) { oldEnd--; newEnd--; }

  const changes = del.compose(ChangeSet.of({ from, to: oldEnd, insert: newText.slice(from, newEnd) }, oldText.length));
  return { changes, movedLineStart: changes.apply(doc).line(movedAt + 1).from };
}

export function computeReorder(
  docLines: string[],
  completedLineIndex: number,
  settings: ReorderSettings
): MoveDescriptor | null {
  const line = docLines[completedLineIndex];
  if (line === undefined) return null;

  if (isInsideFence(docLines, completedLineIndex)) return null;

  const parsed = parseCheckbox(line);
  if (!parsed) return null;
  if (!isCompleted(parsed.status, settings.excludedChars)) return null;
  if (settings.skipSubtasksWithOpenParent && hasOpenParent(docLines, completedLineIndex, settings.excludedChars)) return null;

  const targetIndentLevel = getIndentLevel(parsed.indent);
  const movedEnd = settings.moveWithSubtasks ? blockEnd(docLines, completedLineIndex, targetIndentLevel) : completedLineIndex;
  const group = findSiblingGroup(docLines, completedLineIndex, movedEnd, targetIndentLevel);
  if (group.length <= 1) return null;

  const insertAt = computeInsertionPoint(docLines, group, settings);
  if (insertAt === movedEnd || insertAt === completedLineIndex - 1) return null;

  const lines = docLines.slice(completedLineIndex, movedEnd + 1);
  const renumber: { line: number; num: string }[] = [];
  const nums = group.map((g) => listNumber(docLines[g.lineIndex]));
  if (nums.every((n) => n !== null)) {
    // Reorder siblings as the move will, then hand out the original numbers by position
    const from = group.findIndex((g) => g.lineIndex === completedLineIndex);
    const to = group.findIndex((g) => g.blockEnd === insertAt);
    const order = group.map((g) => g.lineIndex);
    order.splice(to > from ? to : to + 1, 0, ...order.splice(from, 1));
    order.forEach((line, k) => {
      const num = nums[k] as string;
      if (num === listNumber(docLines[line])) return;
      if (line === completedLineIndex) lines[0] = withNumber(lines[0], num);
      else renumber.push({ line, num });
    });
  }

  return { removeFrom: completedLineIndex, removeTo: movedEnd, insertAt, lines, ...(renumber.length ? { renumber } : {}) };
}

/** CodeMirror changes that perform `move` on `doc`, plus where the moved block starts in the new doc. */
export function buildMoveChanges(doc: Text, move: MoveDescriptor): { changes: ChangeSet; movedLineStart: number } {
  const start = doc.line(move.removeFrom + 1);
  const end = doc.line(move.removeTo + 1);
  const anchor = doc.line(move.insertAt + 1).to;
  // Delete the block with one adjacent newline: the trailing one, or the leading one when the block ends the doc.
  const del = end.to < doc.length ? { from: start.from, to: end.to + 1 } : { from: start.from - 1, to: end.to };
  const renumber = (move.renumber ?? []).map(({ line, num }) => {
    const l = doc.line(line + 1);
    const m = l.text.match(NUMBER_RE) as RegExpMatchArray;
    return { from: l.from + m[1].length, to: l.from + m[1].length + m[2].length, insert: num };
  });
  const changes = ChangeSet.of([del, { from: anchor, insert: "\n" + move.lines.join("\n") }, ...renumber], doc.length);
  return { changes, movedLineStart: changes.mapPos(anchor, -1) + 1 };
}

/**
 * Line-start positions (in the new doc) of checkboxes this transaction completed or un-completed.
 * Undo/redo, line moves and line deletions are ignored: only edits that keep the line count are compared
 * line by line, plus one Tasks-plugin case (a recurring task replaced by next occurrence + completed copy).
 */
export function checkboxToggles(tr: Transaction, excludedChars: string): { done: number[]; undone: number[] } {
  const done: number[] = [];
  const undone: number[] = [];
  if (tr.isUserEvent("undo") || tr.isUserEvent("redo")) return { done, undone };
  const oldDoc = tr.startState.doc;
  const newDoc = tr.state.doc;
  const state = (text: string) => {
    const p = parseCheckbox(text);
    return p ? isCompleted(p.status, excludedChars) : null;
  };

  tr.changes.iterChanges((fromA, toA, fromB, toB) => {
    const a0 = oldDoc.lineAt(fromA).number;
    const a1 = oldDoc.lineAt(toA).number;
    const b0 = newDoc.lineAt(fromB).number;
    const b1 = newDoc.lineAt(toB).number;

    if (a1 - a0 === b1 - b0) {
      for (let k = 0; k <= a1 - a0; k++) {
        const was = state(oldDoc.line(a0 + k).text);
        const newLine = newDoc.line(b0 + k);
        const now = state(newLine.text);
        if (was === false && now === true) done.push(newLine.from);
        else if (was === true && now === false) undone.push(newLine.from);
      }
    } else if (a0 === a1 && toA > fromA && state(oldDoc.line(a0).text) === false) {
      const completed = [];
      for (let n = b0; n <= b1; n++) if (state(newDoc.line(n).text) === true) completed.push(newDoc.line(n).from);
      if (completed.length === 1) done.push(completed[0]);
    }
  });
  return { done, undone };
}
