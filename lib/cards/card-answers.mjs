// One answer, in the words the user saw: free text as written, choices by option label.
const objects = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function answerLabel(question, answer) {
  if (objects(answer)) return String(answer.custom ?? '');
  if (question.type === 'text') return String(answer);
  return (Array.isArray(answer) ? answer : [answer])
    .map(value => question.options?.find(option => option.value === value)?.label ?? value).join('、');
}
