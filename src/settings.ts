import { App, PluginSettingTab, SettingDefinitionItem } from "obsidian";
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

/** "## Done" keeps its #s (pinned level); empty falls back to "Completed". */
export function normalizeHeading(value: string): string {
  const m = value.trim().match(/^(#{1,6})?\s*(.*)$/) as RegExpMatchArray;
  return m[2] ? (m[1] ? `${m[1]} ${m[2]}` : m[2]) : "Completed";
}

type Key = keyof MoveCompletedSettings;

export class MoveCompletedSettingTab extends PluginSettingTab {
  plugin: MoveCompletedPlugin;

  constructor(app: App, plugin: MoveCompletedPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  async setControlValue(key: string, value: unknown) {
    await super.setControlValue(key, key === "completedHeading" ? normalizeHeading(value as string) : value);
  }

  getSettingDefinitions(): SettingDefinitionItem<Key>[] {
    return [
      {
        type: "group",
        heading: "When you check a task",
        items: [
          { name: "Move checked tasks", desc: "Turn this off to stop all automatic moves.", control: { type: "toggle", key: "enabled" } },
          { name: "Move with subtasks", desc: "Subtasks move together with their parent task.", control: { type: "toggle", key: "moveWithSubtasks" } },
          {
            name: "Leave subtasks in place",
            desc: "Don't move a checked subtask while its parent task is still open.",
            control: { type: "toggle", key: "skipSubtasksWithOpenParent" },
          },
          {
            name: "Where it lands",
            desc: "Where a checked task goes in its list.",
            visible: () => this.plugin.settings.autoMoveTarget === "group",
            control: { type: "dropdown", key: "placement", options: { bottom: "Bottom of the list", "above-completed": "Above other checked tasks" } },
          },
          {
            name: "Ignored checkbox marks",
            desc: "A task marked with one of these characters stays put. The defaults cover the Minimal theme icons and the [/] [>] [<] marks.",
            control: { type: "text", key: "excludedChars", placeholder: DEFAULT_EXCLUDED_CHARS },
          },
          { name: "Highlight moved task", desc: "Flash the task after it moves so you can see where it went.", control: { type: "toggle", key: "highlightMove" } },
          {
            name: "Move delay (seconds)",
            desc: "Seconds to wait before a checked task moves. Uncheck it during the wait to cancel. Set to 0 to move right away.",
            control: { type: "slider", key: "moveDelay", min: 0, max: 10, step: 1 },
          },
        ],
      },
      {
        type: "group",
        heading: "Completed section",
        items: [
          {
            name: "Move to Completed section",
            desc: "Send checked tasks to the Completed section instead of the bottom of their list. The section is added to the end of the note if it isn't there yet.",
            // Rendered by hand: the setting is a string, the UI is an on/off switch
            render: (setting) => {
              setting.addToggle((toggle) =>
                toggle.setValue(this.plugin.settings.autoMoveTarget === "completed-section").onChange(async (on) => {
                  this.plugin.settings.autoMoveTarget = on ? "completed-section" : "group";
                  await this.plugin.saveSettings();
                  this.refreshDomState(); // "Where it lands" only applies when tasks stay in their list
                })
              );
            },
          },
          {
            name: "Completed heading",
            desc: "Name of the heading that checked tasks move under. The collect command uses it too. A new heading matches your note's section level; start with #s (like \"# Completed\") to always use that level.",
            control: { type: "text", key: "completedHeading", placeholder: "Completed" },
          },
          {
            name: "Keep original headings",
            desc: "Group tasks in the Completed section under the heading they came from.",
            control: { type: "toggle", key: "sectionAwareCollection" },
          },
        ],
      },
    ];
  }
}
