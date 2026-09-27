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
}

// Minimal theme decorators plus in-progress (/), forwarded (>) and scheduled (<).
export const DEFAULT_EXCLUDED_CHARS = '?!*"lbiSIpcfkwud/<>';

const CHECKBOX_RE = /^(\s*)([-*+]|\d+\.)\s+\[(.)\]\s/;
const HEADING_RE = /^#{1,6}\s/;
const FENCE_RE = /^(\s*)(```|~~~)/;
const BLOCKQUOTE_RE = /^(\s*>)/;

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

export function isInsideFence(docLines: string[], lineIndex: number): boolean {
  let insideFence = false;
  for (let i = 0; i < lineIndex; i++) {
    if (FENCE_RE.test(docLines[i])) {
      insideFence = !insideFence;
    }
  }
  return insideFence;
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
  let inFence = false;

  while (i < lines.length) {
    if (FENCE_RE.test(lines[i])) inFence = !inFence;
    const parsed = inFence ? null : parseCheckbox(lines[i]);
    if (!parsed) {
      output.push(lines[i]);
      i++;
      continue;
    }

    const groupIndent = getIndentLevel(parsed.indent);
    const incomplete: string[][] = [];
    const completed: string[][] = [];

    while (i < lines.length) {
      const p = parseCheckbox(lines[i]);
      if (!p || getIndentLevel(p.indent) !== groupIndent) break;
      const end = blockEnd(lines, i, groupIndent);
      (isCompleted(p.status, settings.excludedChars) ? completed : incomplete).push(lines.slice(i, end + 1));
      i = end + 1;
    }

    const emit = (blocks: string[][], parentCompleted: boolean) => {
      for (const block of blocks) {
        output.push(block[0]);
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

export function collectCompleted(lines: string[], settings: ReorderSettings): string[] {
  const completedHeading = `## ${settings.completedHeading}`;
  let i = frontmatterEnd(lines);
  const remaining = lines.slice(0, i);
  const flat: string[] = [];
  // Bumped source heading -> collected task lines (Map keeps first-seen order)
  const sections = new Map<string, string[]>();
  // Body of an existing Completed section, and where it sits in `remaining`
  let section: string[] | null = null;
  let sectionAt = -1;
  let currentHeading: string | null = null;
  let inFence = false;

  for (; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE_RE.test(line)) inFence = !inFence;

    if (!inFence && line === completedHeading && section === null) {
      // The existing section runs to the next H1/H2 heading
      let end = i + 1;
      while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++;
      section = lines.slice(i + 1, end);
      sectionAt = remaining.length;
      i = end - 1;
      continue;
    }

    if (!inFence && HEADING_RE.test(line)) currentHeading = line;

    const parsed = inFence ? null : parseCheckbox(line);
    if (!parsed || !isCompleted(parsed.status, settings.excludedChars) ||
        (settings.skipSubtasksWithOpenParent && hasOpenParent(lines, i, settings.excludedChars))) {
      remaining.push(line);
      continue;
    }

    const end = settings.moveWithSubtasks ? blockEnd(lines, i, getIndentLevel(parsed.indent)) : i;
    const block = lines.slice(i, end + 1).map((l) => (l.startsWith(parsed.indent) ? l.slice(parsed.indent.length) : l));
    i = end;

    if (settings.sectionAwareCollection && currentHeading) {
      // Bump one level, but never above H3 so it stays nested inside the H2 Completed section
      const [, hashes, text] = currentHeading.match(/^(#+)\s+(.*)/) ?? [];
      const key = `${"#".repeat(Math.min(6, Math.max(3, hashes.length + 1)))} ${text}`;
      sections.set(key, [...(sections.get(key) ?? []), ...block]);
    } else {
      flat.push(...block);
    }
  }

  if (flat.length === 0 && sections.size === 0) return lines;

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

  body.splice(runEnd(1), 0, ...flat);
  for (const [heading, tasks] of sections) {
    const at = body.indexOf(heading);
    if (at === -1) body.push(heading, ...tasks);
    else body.splice(runEnd(at + 1), 0, ...tasks);
  }

  let result: string[];
  if (sectionAt === -1) {
    while (remaining.length > 0 && remaining[remaining.length - 1].trim() === "") remaining.pop();
    result = [...remaining, "", completedHeading, ...body];
  } else {
    const after = remaining.slice(sectionAt);
    result = [...remaining.slice(0, sectionAt), completedHeading, ...body, ...(after.length > 0 ? ["", ...after] : [])];
  }

  if (lines[lines.length - 1] === "" && result[result.length - 1] !== "") result.push("");
  return result;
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

  return {
    removeFrom: completedLineIndex,
    removeTo: movedEnd,
    insertAt,
    lines: docLines.slice(completedLineIndex, movedEnd + 1),
  };
}

/** CodeMirror changes that perform `move` on `doc`, plus where the moved block starts in the new doc. */
export function buildMoveChanges(doc: Text, move: MoveDescriptor): { changes: ChangeSet; movedLineStart: number } {
  const start = doc.line(move.removeFrom + 1);
  const end = doc.line(move.removeTo + 1);
  const anchor = doc.line(move.insertAt + 1).to;
  // Delete the block with one adjacent newline: the trailing one, or the leading one when the block ends the doc.
  const del = end.to < doc.length ? { from: start.from, to: end.to + 1 } : { from: start.from - 1, to: end.to };
  const changes = ChangeSet.of([del, { from: anchor, insert: "\n" + doc.sliceString(start.from, end.to) }], doc.length);
  return { changes, movedLineStart: changes.mapPos(anchor, -1) + 1 };
}

/** Line-start positions (in the new doc) of checkboxes this transaction completed or un-completed. Undo/redo is ignored. */
export function checkboxToggles(tr: Transaction, excludedChars: string): { done: number[]; undone: number[] } {
  const done: number[] = [];
  const undone: number[] = [];
  if (tr.isUserEvent("undo") || tr.isUserEvent("redo")) return { done, undone };

  tr.changes.iterChanges((fromA, _toA, fromB) => {
    const oldParsed = parseCheckbox(tr.startState.doc.lineAt(fromA).text);
    const newLine = tr.state.doc.lineAt(fromB);
    const newParsed = parseCheckbox(newLine.text);
    if (!oldParsed || !newParsed) return;

    const was = isCompleted(oldParsed.status, excludedChars);
    const now = isCompleted(newParsed.status, excludedChars);
    if (!was && now) done.push(newLine.from);
    else if (was && !now) undone.push(newLine.from);
  });
  return { done, undone };
}
