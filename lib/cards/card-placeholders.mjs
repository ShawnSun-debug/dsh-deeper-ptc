// The `{name}` placeholders a card button substitutes: one grammar and its helpers.
export const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]{0,23})\}/gu;

export function placeholderNames(...templates) {
  return [...new Set(templates.filter(template => typeof template === 'string')
    .flatMap(template => [...template.matchAll(PLACEHOLDER)].map(match => match[1])))];
}

export function actionPlaceholderNames(action) {
  return placeholderNames(action?.run?.command, typeof action?.reply === 'string' ? action.reply : undefined);
}

/** A value a button command substitutes: a written answer must never reach one. */
export function commandBound(card, name) {
  return (card.actions ?? []).some(action => typeof action.run?.command === 'string' && action.run.command.includes('{' + name + '}'));
}

/** Fill `{name}` placeholders; `{ missing }` lists names without a value. */
export function fillPlaceholders(template, values) {
  const missing = [];
  const filled = template.replace(PLACEHOLDER, (whole, name) => {
    if (!Object.hasOwn(values, name)) { missing.push(name); return whole; }
    return values[name];
  });
  return missing.length > 0 ? { missing } : { text: filled };
}
