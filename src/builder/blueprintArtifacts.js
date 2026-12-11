const { STACKS } = require('./projectSpec');

function markdown(value) {
  return value.replace(/[\\`*_{}\[\]<>#+.!|]/g, '\\$&');
}

function describeBlueprint(spec) {
  const lines = [`# ${markdown(spec.title)}`, '', markdown(spec.description), '', `Stack: ${STACKS[spec.stack]}`,
    `Design: ${spec.design.palette} palette, ${spec.design.typography} typography, ${spec.design.spacing} spacing, ${spec.design.navigation} navigation`,
    ...(spec.design.rationale ? [markdown(spec.design.rationale)] : []), '', '## Routes', ''];
  for (const page of spec.pages) {
    lines.push(`- \`${page.route}\` — ${markdown(page.heading)} (\`${page.hero}\`)`);
    for (const section of page.sections) lines.push(`  - ${markdown(section.heading)} (\`${section.component}\`${section.columns ? `, ${section.columns} columns` : ''})`);
    if (page.action) lines.push(`  - ${markdown(page.action.label)} links to \`${page.action.route}\``);
  }
  for (const entity of spec.entities) lines.push(`- \`/${entity.slug}\` — ${markdown(entity.label)} management (${entity.view})`);
  if (spec.entities.length) {
    lines.push('', '## Backend and data', '', 'The local API uses MongoDB and validates values before writes. Only active records appear in lists and counts. Archiving preserves identities used by existing relationships.', '');
    for (const entity of spec.entities) {
      lines.push(`### ${markdown(entity.label)}`, '', `CRUD endpoint: \`/api/${entity.slug}\``, '');
      for (const field of entity.fields) {
        const details = field.type === 'relation' ? ` → \`${field.collection}\`` : field.type === 'select' ? ` (${field.options.map(markdown).join(', ')})` : '';
        lines.push(`- \`${field.key}\` — ${markdown(field.label)}, ${field.type}${details}`);
      }
      lines.push('');
    }
  }
  lines.push('', '## Acceptance checks', '', '- Every planned page has a route.', '- The app passes typechecking, contract tests, build, and server startup.');
  if (spec.entities.length) lines.push('- Create, edit, and archive a record. Reload the browser to verify persistence.', '- Exercise related records and verify live dashboard counts with MongoDB running.');
  return lines.join('\n') + '\n';
}

function fieldSchema(field) {
  switch (field.type) {
    case 'number': return { type: 'number' };
    case 'boolean': return { type: 'boolean' };
    case 'date': return { type: 'string', format: 'date' };
    case 'select': return { type: 'string', enum: field.options };
    case 'relation': return { type: 'string', pattern: '^[a-fA-F0-9]{24}$', description: `Record ID in ${field.collection}` };
    default: return { type: 'string', minLength: 1, maxLength: 400 };
  }
}

const recordId = { type: 'string', pattern: '^[a-fA-F0-9]{24}$' };
const dateTime = { type: 'string', format: 'date-time' };
const json = schema => ({ 'application/json': { schema } });
const success = (description, schema) => ({ description, content: json(schema) });
const error = description => success(description, { type: 'object', required: ['error'], properties: { error: { type: 'string' } } });

function describeApi(spec) {
  const paths = { '/api/health': { get: { responses: { 200: success('Server health', { type: 'object', properties: { status: { const: 'ok' } } }) } } } };
  for (const entity of spec.entities) {
    const properties = Object.fromEntries(entity.fields.map(field => [field.key, fieldSchema(field)]));
    const input = { type: 'object', additionalProperties: false, properties, required: Object.keys(properties) };
    const record = { type: 'object', required: ['id', 'values', 'createdAt', 'updatedAt'], properties: { id: recordId, values: input, createdAt: dateTime, updatedAt: dateTime } };
    const write = (method, schema, code) => ({ summary: `${method} ${entity.label.toLowerCase()}`,
      requestBody: { required: true, content: json(schema) },
      responses: { [code]: success('Saved record', record), 400: error('Invalid fields or relation'), ...(code === 200 ? { 404: error('Missing or archived record') } : {}), 503: error('MongoDB unavailable') } });
    paths[`/api/${entity.slug}`] = {
      get: { summary: `List active ${entity.label.toLowerCase()} records or count them`,
        parameters: [{ in: 'query', name: 'summary', schema: { type: 'string', const: '1' } }],
        responses: { 200: success('Up to 200 recent records or the full count', { oneOf: [{ type: 'array', items: record }, { type: 'object', required: ['count'], properties: { count: { type: 'integer', minimum: 0 } } }] }), 503: error('MongoDB unavailable') } },
      post: write('Create', input, 201)
    };
    paths[`/api/${entity.slug}/{id}`] = {
      parameters: [{ in: 'path', name: 'id', required: true, schema: recordId }],
      get: { summary: 'Read a record', responses: { 200: success('Active record', record), 400: error('Invalid ID'), 404: error('Missing or archived record'), 503: error('MongoDB unavailable') } },
      patch: write('Update', { type: 'object', minProperties: 1, additionalProperties: false, properties }, 200),
      delete: { summary: 'Archive a record', responses: { 204: { description: 'Archived' }, 400: error('Invalid ID'), 404: error('Missing or archived record'), 503: error('MongoDB unavailable') } }
    };
  }
  return { openapi: '3.1.0', info: { title: spec.title, version: '0.1.0' }, paths };
}

module.exports = { describeBlueprint, describeApi };
