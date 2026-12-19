// The stylesheets: the cards and panel (always), and the visual effects, scoped by body[data-dpt-ui].
// The selectors come from index.js so the effects and the stylesheet agree on them. Each component's
// rules live in styles/<component>.js and merge here, in cascade order.
import { cardBase } from './styles/card-base.js';
import { panelBase } from './styles/panel.js';
import { capsuleCss } from './styles/capsule.js';
import { settingsCss } from './styles/settings.js';
import { outputsCss } from './styles/outputs.js';
import { boardCss } from './styles/board.js';
import { themeShell } from './styles/theme-shell.js';
import { themeCards } from './styles/theme-cards.js';
import { themeProject } from './styles/theme-project.js';
import { themeDock } from './styles/theme-dock.js';
import { themeSounds } from './styles/theme-sounds.js';
import { themeDialogs } from './styles/theme-dialogs.js';

export function createStyles({ ON, DARK, ON_DARK, COMPOSER, BUBBLE }) {
  const CARD_CSS = cardBase({ DARK }) + panelBase({ ON }) + capsuleCss + settingsCss + outputsCss + boardCss;
  // The effects restyle a few host elements only. Toggling them never touches a design token, font or
  // inherited value, so switching conversations restyles those elements and not the whole page (#17).
  const THEME_CSS = themeShell({ ON, DARK, ON_DARK, COMPOSER, BUBBLE }) + themeCards({ DARK }) + themeProject({ DARK }) + themeDock({ DARK }) + themeSounds() + themeDialogs({ DARK });
  return { CARD_CSS, THEME_CSS };
}
