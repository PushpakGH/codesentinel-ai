const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { STACKS } = require('./projectSpec');
const { describeBlueprint, describeApi } = require('./blueprintArtifacts');
const { designRules } = require('./designPlan');

const templates = path.join(__dirname, 'templates');
const workspaceManifests = ['apps/web/package.json', 'apps/api/package.json', 'packages/contracts/package.json'];

async function writeTemplate(destination, spec, projectPath) {
  const flavor = { nextjs: 'next', 'vite-react': 'vite', mern: 'mern' }[spec.stack];
  const web = flavor === 'mern' ? 'apps/web/' : '';
  const model = flavor === 'mern' ? 'packages/contracts/index.ts' : 'src/model.ts';
  const modelDir = path.posix.dirname(model);
  const files = {
    'package.json': `${flavor}/package.json`,
    'package-lock.json': `${flavor}/package-lock.json`,
    'tsconfig.json': 'shared/tsconfig.json.template',
    [`${web}src/Site.tsx`]: 'shared/Site.tsx.template',
    [`${web}src/Records.tsx`]: 'shared/Records.tsx.template',
    [model]: 'shared/model.ts.template'
  };
  if (flavor === 'next') {
    Object.assign(files, {
      'app/layout.tsx': 'next/layout.tsx.template',
      'app/[[...slug]]/page.tsx': 'next/page.tsx.template',
      'app/api/health/route.ts': 'next/health.ts.template'
    });
    if (spec.entities.length) {
      files['app/api/[collection]/[[...id]]/route.ts'] = 'next/records.ts.template';
      files['src/mongo.ts'] = 'shared/mongo.ts.template';
    }
  } else {
    files[`${web}index.html`] = 'shared/index.html.template';
    files[`${web}src/main.tsx`] = 'shared/main.tsx.template';
  }
  if (flavor === 'mern') {
    Object.assign(files, {
      'apps/web/vite.config.ts': 'mern/vite.config.ts.template',
      'apps/api/server.ts': 'mern/server.ts.template',
      'apps/api/mongo.ts': 'shared/mongo.ts.template',
      'scripts/dev.mjs': 'mern/dev.mjs.template'
    });
    for (const manifest of workspaceManifests) files[manifest] = `mern/${manifest}`;
  }

  const databaseName = `codesentinel_${createHash('sha256').update(projectPath).digest('hex').slice(0, 14)}`;
  const outputs = {
    [`${web}src/site.css`]: (await fs.readFile(path.join(templates, 'shared/site.css.template'), 'utf8')) + '\n' + designRules(spec.design),
    [`${modelDir}/project.json`]: JSON.stringify({ ...spec, databaseName }, null, 2) + '\n',
    'docs/blueprint.md': describeBlueprint(spec),
    'scripts/contract.test.mjs': (await fs.readFile(path.join(templates, 'shared/contract-test.mjs.template'), 'utf8')).replace('__MODEL_PATH__', `../${model}`),
    'AGENTS.md': '# Generated project guidance\n\nUse `docs/blueprint.md` to understand routes, data, and user journeys. Read `docs/build-report.json` for the initial build evidence and skipped checks. Keep API documentation aligned with changes using `docs/openapi.json` when present. Run `npm run typecheck`, `npm run test:contract`, and `npm run build` before handoff. Start the app locally and verify the changed journey.\n',
    '.gitignore': 'node_modules/\n.next/\ndist/\n.env\n.env.*\n!.env.example\n*.tsbuildinfo\n',
    'README.md': readme(spec)
  };
  if (flavor !== 'vite') outputs['docs/openapi.json'] = JSON.stringify(describeApi(spec), null, 2) + '\n';
  if (spec.entities.length) outputs['.env.example'] = `MONGODB_URI=mongodb://127.0.0.1:27017\nMONGODB_DATABASE=${databaseName}\n`;
  if (flavor === 'mern') {
    outputs['apps/api/model.ts'] = "export * from '../../packages/contracts/index.ts';\n";
    outputs['apps/web/src/model.ts'] = "export * from '../../../packages/contracts/index.ts';\n";
  }
  const paths = [];
  for (const name of Object.keys({ ...files, ...outputs })) {
    const output = path.join(destination, name);
    await fs.mkdir(path.dirname(output), { recursive: true });
    if (Object.hasOwn(files, name)) await fs.copyFile(path.join(templates, files[name]), output);
    else await fs.writeFile(output, outputs[name], 'utf8');
    paths.push(name);
  }
  return paths;
}

function readme(spec) {
  const database = spec.entities.length ? [
    '', 'Start a local MongoDB server on port 27017 before using the records page.',
    `To use a different database, copy \`.env.example\` to \`.env\` and set the connection variables. The browser uses same-origin endpoints for ${spec.entities.map(entity => `\`/api/${entity.slug}\``).join(', ')}.`,
    'The starter binds to localhost and is designed for one local user. Add authentication and access controls before exposing it to other users.'
  ] : [];
  return [
    `# ${STACKS[spec.stack]} project`, '',
    'Use Node.js 22.18+ on the 22.x line, or Node.js 24+. Run these commands in the project folder.', '',
    '```sh', 'npm ci --ignore-scripts', 'npm run dev', '```', ...database, '',
    'Read `docs/blueprint.md` for the app structure and acceptance checks. Run `npm run typecheck`, `npm run test:contract`, and `npm run build`. Run `npm start` after a production build to serve it locally.', '',
    spec.stack === 'mern' ? 'The workspace contains `apps/web`, `apps/api`, and `packages/contracts`. Development proxies API requests from Vite to Express. The production server serves both the React build and API.' :
      spec.stack === 'nextjs' ? 'Next.js App Router handles navigation and provides `/api/health`. The project plan lives in `src/project.json`.' : 'The project plan and routes live in `src/project.json`.', ''
  ].join('\n');
}

module.exports = { writeTemplate };
