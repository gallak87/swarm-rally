export const taskBriefFields = Object.freeze({
  title: 120,
  outcome: 240,
  budget: 60,
  judge: 100,
  check: 240,
  evidence: 240,
});

const fieldHeadings = {
  title: 'Title',
  outcome: 'Outcome',
  budget: 'Budget',
  judge: 'Judge',
  check: 'Acceptance check',
  evidence: 'Expected evidence',
};
const bodyFields = Object.keys(taskBriefFields).filter(field => field !== 'title');
const singleLineFields = new Set(['title', 'budget', 'judge']);
const marker = '<!-- swarm-rally-task:v1 -->';
const markdownPunctuation = /[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g;
const escapedPunctuation = /\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/g;

function normalizeField(field, value) {
  const label = fieldHeadings[field];
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  if (!text) throw new Error(label + ' is required.');
  if (text.length > taskBriefFields[field]) {
    throw new Error(label + ' must be ' + taskBriefFields[field] + ' characters or less.');
  }
  if (singleLineFields.has(field) && text.includes('\n')) throw new Error(label + ' must be on one line.');
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(text)) throw new Error(label + ' contains an unsupported character.');
  return text;
}

export function normalizeTaskBrief(values) {
  return Object.fromEntries(Object.keys(taskBriefFields).map(field => [field, normalizeField(field, values?.[field])]));
}

export function formatIssueBody(brief) {
  const sections = bodyFields.map(field => {
    const quoted = normalizeField(field, brief?.[field]).split('\n')
      .map(line => line ? '> ' + line.replace(markdownPunctuation, '\\$&') : '>')
      .join('\n');
    return fieldHeadings[field] + '\n\n' + quoted;
  });
  return [marker, ...sections].join('\n\n### ');
}

export function parseIssueBody(body) {
  if (typeof body !== 'string' || body.length > 4096) return null;
  const [header, ...sections] = body.replace(/\r\n?/g, '\n').trim().split('\n\n### ');
  if (header !== marker || sections.length !== bodyFields.length) return null;
  const brief = {};

  for (const [index, field] of bodyFields.entries()) {
    const prefix = fieldHeadings[field] + '\n\n';
    const section = sections[index];
    if (!section.startsWith(prefix)) return null;
    const lines = section.slice(prefix.length).split('\n');
    if (lines.some(line => line !== '>' && !line.startsWith('> '))) return null;
    const text = lines.map(line => line.slice(2).replace(escapedPunctuation, '$1')).join('\n');
    try {
      brief[field] = normalizeField(field, text);
    } catch {
      return null;
    }
  }

  return brief;
}
