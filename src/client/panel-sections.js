// The sections of the Deeper PTC side panel: tool state, execution environment, background jobs, output
// files, deep creative mode with the virtual DSH, project cards with their scope tree, and deep
// sleep. side-panel.js arranges them; each block lives in panel-sections/<group>.js.
import { createToolSections } from './panel-sections/tools.js';
import { createJobSections } from './panel-sections/jobs.js';
import { createOutputSections } from './panel-sections/outputs.js';
import { createCreativeSection } from './panel-sections/creative.js';
import { createProjectSection } from './panel-sections/project.js';
import { createSleepSection } from './panel-sections/sleep.js';
import { createInterfaceSection } from './panel-sections/interface.js';

export function createPanelSections(deps) {
  const { React, h, tf, commandCode, stripCode, commandText, HOST, PLUGIN, SkillSwitch, commandError, commandResult, commandFailure, useFormValue, allowedEnvironments, effectiveEnvironment, envLabel, shellLabel, useSettingsForm, projectionValue, openConversationTab } = deps;
  const { ToolStateControls, EnvironmentSection } = createToolSections({ React, h, tf, commandText, commandFailure, commandResult, useSettingsForm, allowedEnvironments, effectiveEnvironment, envLabel, shellLabel });
  const { BackgroundJobs, LiveBackgroundJobs } = createJobSections({ React, h, tf });
  const { OutputsSection } = createOutputSections({ React, h, tf, HOST });
  const { CreativeSection } = createCreativeSection({ React, h, commandCode, stripCode, commandError, commandResult, commandFailure, SkillSwitch, projectionValue, HOST, PLUGIN });
  const { ProjectSection } = createProjectSection({ React, h, tf, commandCode, commandResult, commandError, useFormValue, projectionValue, openConversationTab });
  const { DeepSleepSection } = createSleepSection({ React, h, tf, SkillSwitch, commandFailure, commandResult, projectionValue });
  const { InterfaceSection } = createInterfaceSection({ React, h, SkillSwitch, useSettingsForm });
  return { ToolStateControls, EnvironmentSection, BackgroundJobs, LiveBackgroundJobs, OutputsSection, CreativeSection, ProjectSection, DeepSleepSection, InterfaceSection };
}
