import { App, PluginSettingTab, Setting } from "obsidian";
import type MoveCompletedPlugin from "./main";
import { DEFAULT_EXCLUDED_CHARS, ReorderSettings } from "./reorder";

export interface MoveCompletedSettings extends ReorderSettings {
  enabled: boolean;
  highlightMove: boolean;
  moveDelay: number;
  autoMoveTarget: 'group' | 'completed-section';
}

export const DEFAULT_SETTINGS: MoveCompletedSettings = {
  enabled: true,
  moveWithSubtasks: true,
  placement: 'above-completed',
  excludedChars: DEFAULT_EXCLUDED_CHARS,
  completedHeading: 'Completed',
  skipSubtasksWithOpenParent: false,
  sectionAwareCollection: false,
  highlightMove: true,
  moveDelay: 0,
  autoMoveTarget: 'group',
};

type BooleanKey = { [K in keyof MoveCompletedSettings]: MoveCompletedSettings[K] extends boolean ? K : never }[keyof MoveCompletedSettings];

export class MoveCompletedSettingTab extends PluginSettingTab {
  plugin: MoveCompletedPlugin;

  constructor(app: App, plugin: MoveCompletedPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  private toggle(name: string, desc: string, key: BooleanKey) {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings[key])
          .onChange(async (value) => {
            this.plugin.settings[key] = value;
            await this.plugin.saveSettings();
          })
      );
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Auto-move on check").setHeading();
    this.toggle("Enable auto-move", "Automatically move tasks when you check them", "enabled");

    new Setting(containerEl)
      .setName("When a task is checked")
      .setDesc("Move it to the bottom of its group, or into the Completed section (created at the end of the note if missing)")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("group", "Bottom of its group")
          .addOption("completed-section", "Completed section")
          .setValue(this.plugin.settings.autoMoveTarget)
          .onChange(async (value: string) => {
            this.plugin.settings.autoMoveTarget = value as 'group' | 'completed-section';
            await this.plugin.saveSettings();
            this.display(); // Placement only applies to group mode
          })
      );

    this.toggle("Move with subtasks", "Move the task and all its nested subtasks as a block", "moveWithSubtasks");
    this.toggle(
      "Skip subtasks with open parent",
      "Don't move a completed subtask if its parent task is still open",
      "skipSubtasksWithOpenParent"
    );

    if (this.plugin.settings.autoMoveTarget === "group") new Setting(containerEl)
      .setName("Placement")
      .setDesc("Where to place the newly completed task within its group")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("bottom", "Bottom of group")
          .addOption("above-completed", "Above existing completed tasks")
          .setValue(this.plugin.settings.placement)
          .onChange(async (value: string) => {
            this.plugin.settings.placement = value as 'bottom' | 'above-completed';
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Excluded characters")
      .setDesc(
        "Checkbox characters that never trigger a move (Minimal theme decorators plus in-progress, forwarded and scheduled by default)"
      )
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_EXCLUDED_CHARS)
          .setValue(this.plugin.settings.excludedChars)
          .onChange(async (value) => {
            this.plugin.settings.excludedChars = value;
            await this.plugin.saveSettings();
          })
      );

    this.toggle("Highlight moved task", "Briefly highlight the task at its new position", "highlightMove");

    new Setting(containerEl)
      .setName("Move delay (seconds)")
      .setDesc(
        "Wait this many seconds before moving a completed task. Set to 0 for instant. Unchecking before the delay cancels the move."
      )
      .addSlider((slider) =>
        slider
          .setLimits(0, 10, 1)
          .setValue(this.plugin.settings.moveDelay)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.moveDelay = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Completed section").setHeading();
    new Setting(containerEl)
      .setName("Completed heading")
      .setDesc(
        "H2 heading that completed tasks are collected under, by the collect command and by auto-move in Completed section mode"
      )
      .addText((text) =>
        text
          .setPlaceholder("Completed")
          .setValue(this.plugin.settings.completedHeading)
          .onChange(async (value) => {
            this.plugin.settings.completedHeading = value.replace(/^#+\s*/, "").trim() || "Completed";
            await this.plugin.saveSettings();
          })
      );

    this.toggle(
      "Section-aware collection",
      "In the Completed section, group tasks under sub-headings that mirror the headings they came from",
      "sectionAwareCollection"
    );
  }
}
