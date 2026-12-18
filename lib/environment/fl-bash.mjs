import { createPlugin } from '../fl-bash.js';

const plugin = createPlugin({ owner: 'deeper-ptc' });

export const name = plugin.name;
export const inject = plugin.inject;
export const Config = plugin.Config;
export const apply = plugin.apply;
export default plugin;
