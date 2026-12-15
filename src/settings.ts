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

    new Setting(containerEl).setName("When you check a task").setHeading();
    this.toggle("Move checked tasks", "Turn this off to stop all automatic moves.", "enabled");

    this.toggle("Move with subtasks", "Subtasks move together with their parent task.", "moveWithSubtasks");
    this.toggle(
      "Leave subtasks in place",
      "Don't move a checked subtask while its parent task is still open.",
      "skipSubtasksWithOpenParent"
    );

    if (this.plugin.settings.autoMoveTarget === "group") new Setting(containerEl)
      .setName("Where it lands")
      .setDesc("Where a checked task goes in its list.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("bottom", "Bottom of the list")
          .addOption("above-completed", "Above other checked tasks")
          .setValue(this.plugin.settings.placement)
          .onChange(async (value: string) => {
            this.plugin.settings.placement = value as 'bottom' | 'above-completed';
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Ignored checkbox marks")
      .setDesc(
        "A task marked with one of these characters stays put. The defaults cover the Minimal theme icons and the [/] [>] [<] marks."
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

    this.toggle("Highlight moved task", "Flash the task after it moves so you can see where it went.", "highlightMove");

    new Setting(containerEl)
      .setName("Move delay (seconds)")
      .setDesc(
        "Seconds to wait before a checked task moves. Uncheck it during the wait to cancel. Set to 0 to move right away."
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
      .setName("Move to Completed section")
      .setDesc("Send checked tasks to the Completed section instead of the bottom of their list. The section is added to the end of the note if it isn't there yet.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoMoveTarget === "completed-section")
          .onChange(async (value) => {
            this.plugin.settings.autoMoveTarget = value ? "completed-section" : "group";
            await this.plugin.saveSettings();
            this.display(); // "Where it lands" only applies when tasks stay in their list
          })
      );
    new Setting(containerEl)
      .setName("Completed heading")
      .setDesc(
        "Name of the heading that checked tasks move under. The collect command uses it too. A new heading matches your note's section level; start with #s (like \"# Completed\") to always use that level."
      )
      .addText((text) =>
        text
          .setPlaceholder("Completed")
          .setValue(this.plugin.settings.completedHeading)
          .onChange(async (value) => {
            const m = value.trim().match(/^(#{1,6})?\s*(.*)$/) as RegExpMatchArray;
            this.plugin.settings.completedHeading = m[2] ? (m[1] ? `${m[1]} ${m[2]}` : m[2]) : "Completed";
            await this.plugin.saveSettings();
          })
      );

    this.toggle(
      "Keep original headings",
      "Group tasks in the Completed section under the heading they came from.",
      "sectionAwareCollection"
    );
  }
}
