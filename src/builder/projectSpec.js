const STACKS = Object.freeze({ nextjs: 'Next.js', 'vite-react': 'React + Vite', mern: 'MERN' });
const SPEC_VERSION = 1;
const MAX_PROMPT_LENGTH = 6000;
const FIELD_TYPES = ['text', 'number', 'date', 'boolean'];

const DOMAINS = [
  [/\b(?:inventory|stock|warehouse)\b/i, 'Inventory', 'items', 'Item', [
    { key: 'name', label: 'Item name', type: 'text' },
    { key: 'quantity', label: 'Quantity', type: 'number' },
    { key: 'location', label: 'Location', type: 'text' }
  ]],
  [/\b(?:events?|attendees?|check[ -]?ins?)\b/i, 'Event check-ins', 'attendees', 'Attendee', [
    { key: 'name', label: 'Attendee name', type: 'text' },
    { key: 'event', label: 'Event', type: 'text' },
    { key: 'checkedIn', label: 'Checked in', type: 'boolean' }
  ]],
  [/\b(?:to[ -]?do|tasks?)\b/i, 'Task tracker', 'tasks', 'Task', [
    { key: 'name', label: 'Task name', type: 'text' },
    { key: 'dueDate', label: 'Due date', type: 'date' },
    { key: 'done', label: 'Completed', type: 'boolean' }
  ]]
];

function selectStack(prompt, choice = 'auto') {
  if (['react', 'vite'].includes(choice)) return 'vite-react';
  if (choice !== 'auto') {
    if (!Object.hasOwn(STACKS, choice)) throw new Error('Choose Next.js, React + Vite, or MERN.');
    return choice;
  }
  if (/\bmern\b/i.test(prompt)) return 'mern';
  if (/\bnext(?:\.js|js)\b/i.test(prompt)) return 'nextjs';
  if (/\b(?:mongodb|express|full[ -]?stack|backend)\b/i.test(prompt)) return 'mern';
  return /\b(?:react|vite)\b/i.test(prompt) ? 'vite-react' : 'nextjs';
}

function createLocalSpec(prompt, stack, title) {
  const database = stack === 'mern' || (stack === 'nextjs' && /\b(?:mongo(?:db)?|database|persist\w*|full[ -]?stack|backend|crud)\b/i.test(prompt));
  if (stack === 'vite-react' && /\b(?:mongodb|database|express|full[ -]?stack|backend)\b/i.test(prompt)) {
    throw new Error('This request needs a server. Choose MERN or Next.js with MongoDB.');
  }
  const domain = DOMAINS.find(([pattern]) => pattern.test(prompt));
  const [, domainTitle, slug, label, fields] = domain || [null, title, 'records', 'Record', [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'notes', label: 'Notes', type: 'text' }
  ]];
  const pages = [{ route: '/', label: 'Overview', heading: domainTitle, body: database
    ? `Create, review, and update your ${slug} in one place.`
    : `Explore ${domainTitle}.` }];
  for (const [word, heading] of [['about', 'About'], ['features', 'Features'], ['projects', 'Projects'], ['contact', 'Contact']]) {
    if (new RegExp(`\\b${word}\\s+page\\b`, 'i').test(prompt)) {
      pages.push({ route: `/${word}`, label: heading, heading, body: `${heading} for ${domainTitle}.` });
    }
  }
  return { title: domainTitle, description: database ? `Manage ${slug}.` : `Overview of ${domainTitle}.`, pages,
    entity: database ? { slug, label, fields } : null };
}

function validateSpec(candidate, starter, stack) {
  const text = (value, max) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max || /\p{Cc}/u.test(value)) {
      throw new Error('Plan contains missing or invalid text.');
    }
    return value.trim();
  };
  if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.pages) || !candidate.pages.length || candidate.pages.length > 6) {
    throw new Error('Plan must define between one and six pages.');
  }
  const seen = new Set();
  const pages = candidate.pages.map(({ route, label, heading, body }) => {
    if (typeof route !== 'string' || !/^\/(?:[a-z][a-z0-9-]{0,30}(?:\/[a-z][a-z0-9-]{0,30})?)?$/.test(route) ||
        /^\/(?:api|_next)(?:\/|$)/.test(route) || seen.has(route)) {
      throw new Error('Plan contains an invalid or duplicate route.');
    }
    seen.add(route);
    return { route, label: text(label, 36), heading: text(heading, 80), body: text(body, 480) };
  });
  if (!seen.has('/')) throw new Error('Plan must include the overview route.');
  let entity = null;
  if (starter.entity) {
    const value = candidate.entity;
    if (!value || typeof value.slug !== 'string' || !/^[a-z][a-z0-9-]{0,30}$/.test(value.slug) ||
        !Array.isArray(value.fields) || !value.fields.length || value.fields.length > 8) {
      throw new Error('The database plan must define a record type and up to eight fields.');
    }
    if (seen.has(`/${value.slug}`)) throw new Error('A page conflicts with the records route.');
    const keys = new Set(['_id', 'id', 'constructor', 'prototype', 'createdAt', 'updatedAt']);
    const fields = value.fields.map(({ key, label, type }) => {
      if (typeof key !== 'string' || !/^[a-z][a-zA-Z0-9]{0,23}$/.test(key) || keys.has(key) || !FIELD_TYPES.includes(type)) {
        throw new Error('Plan contains an invalid or duplicate field.');
      }
      keys.add(key);
      return { key, label: text(label, 40), type };
    });
    if (!fields.some(field => field.type === 'text')) throw new Error('Include a text field to identify each record.');
    entity = { slug: value.slug, label: text(value.label, 40), fields };
  } else if (candidate.entity != null) {
    throw new Error('The selected plan does not include a database.');
  }
  return { version: SPEC_VERSION, stack, title: text(candidate.title, 80), description: text(candidate.description, 240), pages, entity };
}

async function planProject({ prompt, choice, title, propose, signal }) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) {
    throw new Error(`Enter a project description of up to ${MAX_PROMPT_LENGTH} characters.`);
  }
  if (/\b(?:oauth|single sign-on|user authentication|authentication|user roles|role-based|payments?|subscriptions?|file uploads?|multi-tenant|webhooks?)\b/i.test(prompt)) {
    throw new Error('This starter supports local informational pages and single-user CRUD. The request includes a capability that needs a separate implementation.');
  }
  const stack = selectStack(prompt, choice);
  const starter = createLocalSpec(prompt, stack, title);
  const fallback = validateSpec(starter, starter, stack);
  if (!propose) return { spec: fallback, source: 'template' };
  const context = JSON.stringify({ stack, request: prompt, example: starter });
  try {
    const response = await propose(context, { signal, maxTokens: 2800, stream: false, temperature: 0.2,
      systemPrompt: 'Project plan schema v1. Return only a JSON object shaped exactly like example. Use the request to adapt the heading, description, informational pages and, where present, the single CRUD entity. Fields may be text, number, date or boolean. Keep the selected stack, overview, and database mode. No code, actions, HTML, secrets, or scripts.' });
    signal?.throwIfAborted();
    if (typeof response !== 'string' || response.length > 16000) throw new Error('Invalid model response');
    return { spec: validateSpec(JSON.parse(response.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')), starter, stack), source: 'ai' };
  } catch {
    signal?.throwIfAborted();
    return { spec: fallback, source: 'template', notice: 'AI planning was unavailable or invalid. Review the local starter scope before building.' };
  }
}

module.exports = { STACKS, SPEC_VERSION, MAX_PROMPT_LENGTH, planProject, selectStack, validateSpec };
