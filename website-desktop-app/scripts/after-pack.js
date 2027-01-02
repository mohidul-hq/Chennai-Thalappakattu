const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  const src = path.join(context.packager.projectDir, '.next', 'node_modules');
  const dest = path.join(context.appOutDir, 'resources', '.next', 'node_modules');
  if (fs.existsSync(src)) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(src, dest, { recursive: true, dereference: true });
    console.log('[AfterPack] Copied .next/node_modules to', dest);
  }
};

