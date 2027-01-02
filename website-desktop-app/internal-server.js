/**
 * Internal Next.js Server Runner for Packaged Electron App
 *
 * This script starts the Next.js server using the Next.js module API.
 * It's used when the Electron app is packaged.
 */

const path = require('path');
const fs = require('fs');

// Get the Next.js build directory (where .next folder is located)
const electronDir = __dirname;
const nodeModulesDir = path.join(electronDir, 'node_modules');
const unpackedNodeModulesDir = electronDir.includes('app.asar')
  ? path.join(electronDir.replace(/app\.asar$/, 'app.asar.unpacked'), 'node_modules')
  : null;
const resourcesNodeModulesDir = process.resourcesPath
  ? path.join(process.resourcesPath, '.next', 'node_modules')
  : null;
const extraNodePaths = [unpackedNodeModulesDir, nodeModulesDir, resourcesNodeModulesDir].filter(Boolean);
process.env.NODE_PATH = [process.env.NODE_PATH, ...extraNodePaths].filter(Boolean).join(path.delimiter);
require('module').Module._initPaths();

// Check for build in multiple possible locations
let projectRoot = null;
let hasBuild = false;

// When running from app.asar, __dirname points inside asar
// The .next folder and package.json are in app.asar
const asarPath = electronDir.includes('app.asar')
  ? electronDir.replace('/resources/app.asar.unpacked', '/resources/app.asar')
     .replace(/\\resources\\app\.asar\.unpacked$/, '\\resources\\app.asar')
  : null;

const resourcesDir = process.resourcesPath || (electronDir.includes('resources') ? path.resolve(electronDir, '..') : null);
const possibleRoots = [
  resourcesDir,             // Packaged extraResources (.next + package.json in resources/)
  asarPath,                 // Inside app.asar when packaged
  electronDir,              // website-desktop-app (where package.json will be)
  path.join(electronDir, '..') // parent (during dev/beforeBuild)
].filter(Boolean);

for (const dir of possibleRoots) {
  const buildIdPath = path.join(dir, '.next', 'BUILD_ID');
  if (fs.existsSync(buildIdPath)) {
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

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
const port = Number(process.env.PORT || 3000);
const hostname = '127.0.0.1';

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

// Use Next.js module API to start server
const nextStartPath = path.join(nodeModulesDir, 'next', 'dist', 'cli', 'next-start.js');
const { nextStart } = require(nextStartPath);

// Create the missing preview-props.json if it doesn't exist
// This file is required by Next.js 16.3.7+ but might be missing in some build scenarios
const serverDir = path.join(projectRoot, '.next', 'server');
const previewPropsFile = path.join(serverDir, 'preview-props.json');

// Try to get preview keys from cache if available
const cacheDir = path.join(projectRoot, '.next', 'cache');
const previewInfoPath = path.join(cacheDir, '.previewinfo');

let previewPropsContent = {
  previewModeId: 'local-preview-id',
  previewModeSigningKey: 'local-signing-key',
  previewModeEncryptionKey: 'local-encryption-key'
};

if (fs.existsSync(previewInfoPath)) {
  try {
    const cachedPreviewInfo = JSON.parse(fs.readFileSync(previewInfoPath, 'utf8').split('\t')[1]);
    previewPropsContent = cachedPreviewInfo;
  } catch (e) {
    console.log('[InternalServer] Could not read cached preview info, using defaults');
  }
}

// Write the preview-props.json file
try {
  if (!fs.existsSync(serverDir)) {
    fs.mkdirSync(serverDir, { recursive: true });
  }
  fs.writeFileSync(previewPropsFile, JSON.stringify(previewPropsContent, null, 2));
  console.log('[InternalServer] Created preview-props.json');
} catch (e) {
  console.error('[InternalServer] Could not create preview-props.json:', e.message);
}

// Keep the process alive and handle graceful shutdown
let serverReady = false;

nextStart({
  port: port,
  hostname: hostname,
  keepAliveTimeout: 5000
}, projectRoot)
.then(() => {
  serverReady = true;
  console.log('[InternalServer] Server started successfully');
})
.catch((err) => {
  if (err.code === 'EADDRINUSE' || err.message?.includes('EADDRINUSE')) {
    console.log('[InternalServer] Port already in use, another server may be running');
    // Exit gracefully - don't kill the existing server
    process.exit(0);
  }
  console.error('[InternalServer] Server error:', err);
  process.exit(1);
});

// Keep the process alive by listening to stdin (doesn't require input)
process.stdin.setEncoding('utf8');
process.stdin.on('data', () => {});
process.stdin.resume();

// Handle signals for graceful shutdown
process.on('SIGTERM', () => {
  console.log('[InternalServer] Received SIGTERM, shutting down...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('[InternalServer] Received SIGINT, shutting down...');
  process.exit(0);
});