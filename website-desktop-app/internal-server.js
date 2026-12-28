/**
 * Internal Next.js Server Runner for Packaged Electron App
 *
 * This script starts the Next.js server as a child process using the bundled
 * Next.js installation. It's used when the Electron app is packaged.
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// Get the Next.js build directory (where .next folder is located)
const electronDir = __dirname;
const nodeModulesDir = path.join(electronDir, 'node_modules');

// Check for build in multiple possible locations
let projectRoot = null;
let hasBuild = false;

// When running from app.asar, __dirname points inside asar
// The .next folder and package.json are in app.asar
const asarPath = electronDir.includes('app.asar')
  ? electronDir.replace('/resources/app.asar.unpacked', '/resources/app.asar')
     .replace(/\\resources\\app\.asar\.unpacked$/, '\\resources\\app.asar')
  : null;

const possibleRoots = [
  asarPath,                 // Inside app.asar when packaged
  electronDir,              // website-desktop-app (where package.json will be)
  path.join(electronDir, '..') // parent (during dev/beforeBuild)
].filter(Boolean);

for (const dir of possibleRoots) {
  const buildIdPath = path.join(dir, '.next', 'BUILD_ID');
  const packageJsonPath = path.join(dir, 'package.json');
  if (fs.existsSync(buildIdPath) && fs.existsSync(packageJsonPath)) {
    projectRoot = dir;
    hasBuild = true;
    console.log(`[InternalServer] Found build at: ${dir}`);
    break;
  }
}

if (!hasBuild) {
  console.error('[InternalServer] No production build found.');
  console.error('[InternalServer] Checked locations:', possibleRoots.join(', '));
  process.exit(1);
}

const port = process.env.PORT || 3000;

// Find the next package
const nextPkgPath = path.join(nodeModulesDir, 'next', 'package.json');

if (!fs.existsSync(nextPkgPath)) {
  console.error('[InternalServer] Next.js package not found.');
  console.error('[InternalServer] Checked:', nextPkgPath);
  process.exit(1);
}

console.log('[InternalServer] Starting Next.js server...');
console.log('[InternalServer] Project root:', projectRoot);
console.log('[InternalServer] Port:', port);
console.log('[InternalServer] Node modules:', nodeModulesDir);

// Spawn the Next.js server as a separate Node.js process using CLI
const spawnOptions = {
  cwd: projectRoot,
  env: {
    ...process.env,
    PORT: port.toString(),
    NODE_PATH: nodeModulesDir
  },
  stdio: 'inherit'
};

// Spawn next start via CLI
const nextStartPath = path.join(nodeModulesDir, 'next', 'dist', 'cli', 'next-start.js');
const serverProcess = spawn(process.execPath, [nextStartPath, 'start', '--port', port.toString(), '--hostname', 'localhost'], spawnOptions);

// Handle process events
serverProcess.on('error', (err) => {
  console.error('[InternalServer] Process error:', err);
  process.exit(1);
});

serverProcess.on('exit', (code, signal) => {
  if (code !== 0) {
    console.error(`[InternalServer] Process exited with code=${code}, signal=${signal}`);
    process.exit(code || 1);
  }
  console.log('[InternalServer] Server started successfully and is running');
});

serverProcess.on('close', (code) => {
  console.log(`[InternalServer] Process closed with code=${code}`);
});

// Keep the process alive
process.stdin.resume();

// Process event handlers for clean shutdown
process.on('error', (err) => {
  console.error('[InternalServer] Process error:', err);
  process.exit(1);
});

process.on('exit', (code) => {
  console.log(`[InternalServer] Process exiting with code=${code}`);
});

process.on('close', (code) => {
  console.log(`[InternalServer] Process closed with code=${code}`);
});