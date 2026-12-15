# Move Completed Tasks

[![GitHub release](https://img.shields.io/github/v/release/aaronpenne/move-completed-tasks?style=flat-square&logo=github)](https://github.com/aaronpenne/move-completed-tasks/releases/latest)
![Obsidian](https://img.shields.io/badge/obsidian-1.13.0+-7c3aed?style=flat-square)
![License](https://img.shields.io/github/license/aaronpenne/move-completed-tasks?style=flat-square)

Yet another [Obsidian](https://obsidian.md) plugin that moves completed tasks to the bottom of the list when you check them off. This one behaves like Apple Notes, Todoist, and Noteplan.

![Before and after](imgs/before_and_after.png)

It does two things:

1. When you check a task, it drops to the bottom of its list. A highlight flashes so you can see where it went. Ctrl+Z to undo.
2. Two commands tidy a whole note that's already messy. **Move all completed tasks down (scoped)** sorts every list. **Collect all completed tasks to end of document** moves every checked task into the Completed section. Both can have hotkeys.

## Install

**Community plugins:** Settings > Community plugins > Browse, search "Move Completed Tasks", Install, Enable. Or [install directly](https://obsidian.md/plugins?id=move-completed-tasks).

**Manual:** Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/aaronpenne/move-completed-tasks/releases/latest) into `<vault>/.obsidian/plugins/move-completed-tasks/`, then enable in Settings > Community plugins.

**[BRAT](https://github.com/TfTHacker/obsidian42-brat):** Add `aaronpenne/move-completed-tasks`.

## How it works

Check a task and it moves to the bottom of its list. Its subtasks go with it. A subtask only moves within its parent's list.

A list is a run of checkboxes at the same indent. A blank line, heading, code block or plain text line ends it.

Want a done pile instead? Turn on **Move to Completed section**. Checked tasks then move under a Completed heading, which is added to the end of the note if it isn't there yet. A new heading matches your note's section level: `#` if your sections are H1, `##` if they're H2 under a title, and so on. To always use one level, put the `#`s in the setting, like `# Completed`. An existing Completed heading is used at whatever level it's at. Change the name with **Completed heading**. Tasks already in that section stay put, and unchecking one doesn't move it back.

If you mark tasks with icons like `[?]` or `[!]`, those tasks stay put. **Ignored checkbox marks** sets which characters count as icons.

## Per-note opt-out

Add `move-completed: false` to a note's frontmatter to turn off all moves and both commands for that note:

```yaml
---
move-completed: false
---
```

## Theme compatibility

Works with any theme that uses standard markdown checkboxes. Themes like Minimal, AnuPpuccin, and ITS Theme add alternative checkbox states (`[?]` for question, `[!]` for important, etc.), and the **Ignored checkbox marks** setting keeps those tasks from moving. The defaults cover all [Minimal theme](https://github.com/kepano/obsidian-minimal) icons plus three common status marks:

```
[?] question    [!] important
[*] star        ["] quote
[l] location    [b] bookmark
[i] info        [S] savings
[I] idea        [p] pros
[c] cons        [f] fire
[k] key         [w] win
[u] up          [d] down
[/] in progress [>] forwarded
[<] scheduled
```

## Related plugins

There are a lot of great task plugins for Obsidian. Here's what else is out there:

- [Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks): full task management with dates, recurrence, and queries
- [Completed Task Display](https://github.com/heliostatic/completed-task-display): hides completed tasks with CSS rather than moving them
- [Todo Sort](https://github.com/ryangomba/obsidian-todo-sort): sorts tasks when you open the file
- [Task Mover](https://github.com/thomascherickal/obsidian-task-mover): moves completed tasks to a separate file or heading
- [Archiver](https://github.com/ivan-lednev/obsidian-task-archiver): archives completed tasks to a designated section or separate file
- [To-Do to Done Mover](https://github.com/Quorafind/Obsidian-Todo-Done-Mover): moves done tasks between specific headings
- [DoneDrop](https://github.com/McMasterJoey/DoneDrop-Obsidian-Plugin): drops completed tasks to the bottom of the note
- [Move Completed Tasks Down](https://github.com/optimummost001/move-completed-tasks-down): similar idea with a fixed 5-second delay

## Plugin compatibility

- [Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks): moves happen after Tasks appends completion dates, so timestamps are preserved
- [Dataview](https://github.com/blacksmithgu/obsidian-dataview): no conflicts (Dataview reads, this plugin writes)

## License

[MIT](LICENSE)
