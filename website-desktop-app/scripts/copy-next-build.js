#!/usr/bin/env node
/**
 * Pre-build script to copy Next.js build output to desktop app directory
 * This script copies the .next directory from the project root to the desktop app
 * so that the internal server can serve the built app.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const desktopAppDir = path.dirname(__dirname); // B:/Projects/Manus/FlowPOS/website-desktop-app
// The actual Next.js project root is one level above desktop app (the root FlowPOS repo)
const actualProjectRoot = path.dirname(desktopAppDir);
const nextBuildSrc = path.join(actualProjectRoot, '.next');
const nextBuildDest = path.join(desktopAppDir, '.next');

console.log('[PrepBuild] Copying Next.js build to desktop app directory...');

// Check if source build exists
if (!fs.existsSync(nextBuildSrc)) {
  console.error('[PrepBuild] ERROR: Next.js build not found at', nextBuildSrc);
  console.error('[PrepBuild] Run "npm run build" in the project root first.');
  process.exit(1);
}

// Remove existing destination .next directory
if (fs.existsSync(nextBuildDest)) {
  console.log('[PrepBuild] Removing existing .next directory...');
  fs.rmSync(nextBuildDest, { recursive: true, force: true });
}

// Copy the .next directory, excluding .next/cache and .next/dev (not needed at runtime)
try {
  // Use fs.cp for recursive copy (Node.js 16.7+)
  const cacheDir = path.join(nextBuildSrc, 'cache');
  const devDir = path.join(nextBuildSrc, 'dev');
  fs.cpSync(nextBuildSrc, nextBuildDest, {
    recursive: true,
    dereference: true,
    filter: (src) =>
      src !== cacheDir &&
      !src.startsWith(cacheDir + path.sep) &&
      src !== devDir &&
      !src.startsWith(devDir + path.sep)
  });
  console.log('[PrepBuild] Successfully copied .next directory (excluding cache & dev)');
} catch (err) {
  console.error('[PrepBuild] ERROR during copy:', err.message);
  process.exit(1);
}

// Verify the copy
const buildId = path.join(nextBuildDest, 'BUILD_ID');
if (!fs.existsSync(buildId)) {
  console.error('[PrepBuild] ERROR: BUILD_ID not found after copy');
  process.exit(1);
}

console.log('[PrepBuild] Next.js build ready for internal server');

// Copy public/ assets (hero-img.webp, logo.png, etc.) so bundled Next.js serves images locally
const publicSrc = path.join(actualProjectRoot, 'public');
const publicDest = path.join(desktopAppDir, 'public');
if (fs.existsSync(publicSrc)) {
  if (fs.existsSync(publicDest)) {
    fs.rmSync(publicDest, { recursive: true, force: true });
  }
  fs.cpSync(publicSrc, publicDest, { recursive: true, dereference: true });
  console.log('[PrepBuild] Copied public/ assets to desktop app directory');
}

// Copy package.json dependencies if needed
const desktopPkgJson = path.join(desktopAppDir, 'package.json');
if (fs.existsSync(desktopPkgJson)) {
  // Ensure node_modules has next installed
  const nodeModules = path.join(desktopAppDir, 'node_modules');
  if (fs.existsSync(path.join(nodeModules, 'next'))) {
    console.log('[PrepBuild] Next.js module found in node_modules');
  } else {
    console.log('[PrepBuild] Installing dependencies...');
    try {
      execSync('npm install --legacy-peer-deps', {
        cwd: desktopAppDir,
        stdio: 'inherit'
      });
    } catch (err) {
      console.error('[PrepBuild] Failed to install dependencies');
      process.exit(1);
    }
  }
}

// Security: Never copy root .env (which may contain plaintext passwords or production secrets)
// into the packaged desktop app. Runtime secrets (e.g. per-install SESSION_SECRET) are
// provisioned locally on the device.
console.log('[PrepBuild] Skipping .env copy (no plaintext secrets bundled)');

console.log('[PrepBuild] Build preparation complete');