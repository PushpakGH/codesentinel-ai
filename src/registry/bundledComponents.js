const fs = require('node:fs/promises');
const path = require('node:path');

const components = {
  button: {
    category: 'forms', description: 'Native button with an explicit default type.',
    source: 'import type { ComponentProps } from "react";\n\nexport function Button({ type = "button", ...props }: ComponentProps<"button">) {\n  return <button type={type} {...props} />;\n}\n'
  },
  input: {
    category: 'forms', description: 'Native input that forwards form and accessibility attributes.',
    source: 'import type { ComponentProps } from "react";\n\nexport function Input(props: ComponentProps<"input">) {\n  return <input {...props} />;\n}\n'
  },
  card: {
    category: 'layout', description: 'Semantic section for related content.',
    source: 'import type { ComponentProps } from "react";\n\nexport function Card(props: ComponentProps<"section">) {\n  return <section {...props} />;\n}\n'
  }
};

function listBundled(category) {
  const items = Object.entries(components).map(([name, { description, category }]) => ({ name, category, description, kind: 'component-based', installation: 'bundled' }));
  const filtered = items.filter(item => !category || item.category === category);
  return { registry: 'codesentinel', totalComponents: filtered.length, components: filtered };
}

async function installBundled(root, names, approve) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('Choose an absolute path to a React project.');
  if (!Array.isArray(names) || !names.length || names.length > 25 || names.some(name => typeof name !== 'string' || !Object.hasOwn(components, name))) {
    throw new Error('Choose bundled components from the registry listing.');
  }
  const requested = [...new Set(names)];
  const directory = await fs.realpath(root);
  const manifestPath = path.join(directory, 'package.json');
  if (!(await fs.lstat(manifestPath)).isFile()) throw new Error('Choose a React package directory.');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  if (!manifest.dependencies?.react && !manifest.devDependencies?.react && !manifest.peerDependencies?.react) {
    throw new Error('Choose the React package directory. In a MERN workspace, select apps/web.');
  }
  if (!await approve(directory, requested)) return { status: 'cancelled', success: false, installed: [], failed: [] };
  let output = directory;
  for (const segment of ['components', 'codesentinel']) {
    output = path.join(output, segment);
    await fs.mkdir(output).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (!(await fs.lstat(output)).isDirectory()) throw new Error('Component destination must be a normal directory.');
  }
  const installed = [];
  const present = [];
  const failed = [];
  for (const name of requested) {
    const filename = path.join(output, `${name}.tsx`);
    const source = components[name].source;
    try {
      await fs.writeFile(filename, source, { flag: 'wx' });
      installed.push(name);
    } catch (error) {
      if (error.code === 'EEXIST' && (await fs.lstat(filename)).isFile() && await fs.readFile(filename, 'utf8') === source) present.push(name);
      else failed.push(name);
    }
  }
  return { registry: 'codesentinel', status: failed.length ? 'failed' : 'installed', success: !failed.length, installed, present, failed,
    message: failed.length ? 'Some components could not be written. Existing files were preserved.' : 'Components are available under components/codesentinel.' };
}

module.exports = { listBundled, installBundled };
