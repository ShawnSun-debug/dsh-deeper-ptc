// The plugin's interface text in Chinese and English, registered by apply() as the deeper-ptc locale
// namespace. Each language lives in its own module; placeholders such as {count} are filled by tf()
// in index.js.
import { ZH } from './i18n/zh.js';
import { EN } from './i18n/en.js';

export function createDictionaries() {
  return { zh: { ...ZH }, en: { ...EN } };
}
