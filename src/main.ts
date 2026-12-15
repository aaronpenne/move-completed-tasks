import { Editor, Notice, Plugin, TFile, editorInfoField } from "obsidian";
import { Decoration, DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import { Annotation, ChangeSet, MapMode, StateEffect, StateField } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import {
  MoveCompletedSettings,
  DEFAULT_SETTINGS,
  MoveCompletedSettingTab,
} from "./settings";
import { computeReorder, partitionGroups, collectCompleted, buildMoveChanges, buildCollectChanges, checkboxToggles } from "./reorder";

interface EditorWithCm extends Editor {
  cm: EditorView;
}

interface PendingMove {
  view: EditorView;
  file: TFile | null;
  pos: number; // start of the task's line, kept mapped through edits
  timer: number;
}

const reorderAnnotation = Annotation.define<boolean>();
const highlightEffect = StateEffect.define<number>();

const highlightDeco = Decoration.line({ class: "move-completed-highlight" });

// ponytail: the highlight clears on the next doc change rather than on a timer; the CSS flash
// has already faded by then. If the line re-renders before that (scrolled away and back), it replays.
const highlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    for (const e of tr.effects) {
      if (e.is(highlightEffect)) return Decoration.set([highlightDeco.range(e.value)]);
    }
    return tr.docChanged ? Decoration.none : decos;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export default class MoveCompletedPlugin extends Plugin {
  settings: MoveCompletedSettings = DEFAULT_SETTINGS;
  private pending: PendingMove[] = [];

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new MoveCompletedSettingTab(this.app, this));
    this.registerEditorExtension([highlightField, this.createEditorExtension()]);

    this.addCommand({
      id: "move-all-completed-down",
      name: "Move all completed tasks down (scoped)",
      editorCallback: (editor) => {
        const cmView = (editor as EditorWithCm).cm;
        if (cmView) this.rewrite(cmView, (lines) => partitionGroups(lines, this.settings));
      },
    });

    this.addCommand({
      id: "collect-completed-to-end",
      name: "Collect all completed tasks to end of document",
      editorCallback: (editor) => {
        const cmView = (editor as EditorWithCm).cm;
        if (cmView) this.rewrite(cmView, (lines) => collectCompleted(lines, this.settings));
      },
    });
  }

  onunload() {
    for (const p of this.pending) window.clearTimeout(p.timer);
    this.pending = [];
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<MoveCompletedSettings>);
    // Saved settings froze the pre-0.4.2 default, which moved in-progress [/] tasks; upgrade it unless customized
    if (this.settings.excludedChars === '?!*"lbiSIpcfkwud') this.settings.excludedChars = DEFAULT_SETTINGS.excludedChars;
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  private createEditorExtension() {
    return EditorView.updateListener.of((update: ViewUpdate) => {
      if (!update.docChanged) return;
      const view = update.view;

      for (const tr of update.transactions) {
        this.mapPending(view, tr.changes);
        if (!this.settings.enabled || tr.annotation(reorderAnnotation)) continue;

        const { done, undone } = checkboxToggles(tr, this.settings.excludedChars);
        for (const pos of undone) this.cancel((p) => p.view === view && p.pos === pos);
        for (const pos of done) this.schedule(view, pos);
      }
    });
  }

  /** Keep pending positions pointing at their task; drop any whose line start was deleted (including a file swap). */
  private mapPending(view: EditorView, changes: ChangeSet) {
    for (const p of this.pending) {
      if (p.view !== view) continue;
      const pos = changes.mapPos(p.pos, -1, MapMode.TrackAfter);
      if (pos === null) this.cancel((q) => q === p);
      else p.pos = pos;
    }
  }

  private schedule(view: EditorView, pos: number) {
    this.cancel((p) => p.view === view && p.pos === pos);
    const p: PendingMove = { view, file: this.fileOf(view), pos, timer: 0 };
    const run = () => {
      if (!this.pending.includes(p)) return; // cancelled
      this.pending = this.pending.filter((q) => q !== p);
      this.dispatchReorder(p);
    };
    const delay = this.settings.moveDelay * 1000;
    // Delay 0 runs in a microtask so the task never paints in place before moving.
    if (delay > 0) p.timer = window.setTimeout(run, delay);
    else queueMicrotask(run);
    this.pending.push(p);
  }

  private cancel(match: (p: PendingMove) => boolean) {
    for (const p of this.pending) if (match(p)) window.clearTimeout(p.timer);
    this.pending = this.pending.filter((p) => !match(p));
  }

  private fileOf(view: EditorView): TFile | null {
    return view.state.field(editorInfoField, false)?.file ?? null;
  }

  private isNoteDisabled(view: EditorView): boolean {
    const file = this.fileOf(view);
    return !!file && this.app.metadataCache.getFileCache(file)?.frontmatter?.["move-completed"] === false;
  }

  private dispatchReorder({ view, file, pos }: PendingMove) {
    if (!this.settings.enabled || !view.dom.isConnected) return;
    // Obsidian reuses the editor view when switching files without a mappable transaction
    if (this.fileOf(view) !== file || this.isNoteDisabled(view)) return;

    const doc = view.state.doc;
    const line = doc.lineAt(pos).number - 1;
    let built;
    if (this.settings.autoMoveTarget === "completed-section") {
      built = buildCollectChanges(doc, line, this.settings);
    } else {
      const move = computeReorder(doc.toJSON(), line, this.settings);
      built = move && buildMoveChanges(doc, move);
    }
    if (!built) return;

    const { changes, movedLineStart } = built;
    view.dispatch({
      changes,
      // Own undo step, so Ctrl+Z reverts only the move and leaves the task checked in place
      annotations: [reorderAnnotation.of(true), isolateHistory.of("before")],
      effects: this.settings.highlightMove ? [highlightEffect.of(movedLineStart)] : [],
      scrollIntoView: false,
    });
  }

  private rewrite(view: EditorView, transform: (lines: string[]) => string[]) {
    if (this.isNoteDisabled(view)) {
      new Notice("Move Completed Tasks is turned off for this note.");
      return;
    }
    const doc = view.state.doc;
    const oldText = doc.toString();
    const newText = transform(doc.toJSON()).join("\n");
    if (newText === oldText) {
      new Notice("No completed tasks to move.");
      return;
    }

    // Replace only the span that differs so the cursor, folds and scroll outside it are left alone
    let from = 0;
    while (from < oldText.length && oldText[from] === newText[from]) from++;
    let oldEnd = oldText.length;
    let newEnd = newText.length;
    while (oldEnd > from && newEnd > from && oldText[oldEnd - 1] === newText[newEnd - 1]) { oldEnd--; newEnd--; }

    const scrollTop = view.scrollDOM.scrollTop;
    view.dispatch({
      changes: { from, to: oldEnd, insert: newText.slice(from, newEnd) },
      annotations: [reorderAnnotation.of(true)],
      scrollIntoView: false,
    });
    view.scrollDOM.scrollTop = scrollTop;
  }
}
