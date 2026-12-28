/**
 * Script to copy Next.js build output to the Electron app directory
 * This runs as part of the electron-builder build process
 */

const fs = require('fs');
const path = require('path');

const electronDir = __dirname; // This script is in website-desktop-app/scripts/
const projectRoot = path.dirname(path.dirname(electronDir)); // Go up two levels to reach project root

// Source paths (Next.js build output)
const nextSourceDir = path.join(projectRoot, '.next');
const publicSourceDir = path.join(projectRoot, 'public');

// Destination paths (will be bundled with Electron) - inside the electronDir
const nextDestDir = path.join(electronDir, '..', '.next');
const publicDestDir = path.join(electronDir, '..', 'public');

// Directories to skip during copy
const skipDirs = ['cache', 'build', 'node_modules'];
// File extensions to skip during copy
const skipFilePatterns = ['.ts', '.map', '.md', '.sst', '.smap'];

function copyDirectory(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }

  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    // Skip certain directories
    if (entry.isDirectory()) {
      if (skipDirs.some(dir => entry.name === dir)) {
        console.log(`[copy-nextjs-build] Skipping directory: ${entry.name}`);
        continue;
      }
      copyDirectory(srcPath, destPath);
    } else if (entry.isFile()) {
      // Skip TypeScript files, source maps, markdown, and cache files
      if (skipFilePatterns.some(ext => entry.name.endsWith(ext))) {
        continue;
      }
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

try {
  console.log('[copy-nextjs-build] Copying Next.js build output...');
  console.log('[copy-nextjs-build] Project root:', projectRoot);
  console.log('[copy-nextjs-build] Electron dir:', electronDir);

  // Copy .next folder
  if (fs.existsSync(nextSourceDir)) {
    copyDirectory(nextSourceDir, nextDestDir);
    console.log('[copy-nextjs-build] Copied .next folder successfully');
  } else {
    console.warn('[copy-nextjs-build] Warning: .next folder not found. Run "npm run build" in the Next.js project first.');
  }

  // Copy public folder
  if (fs.existsSync(publicSourceDir)) {
    copyDirectory(publicSourceDir, publicDestDir);
    console.log('[copy-nextjs-build] Copied public folder successfully');
  } else {
    console.warn('[copy-nextjs-build] Warning: public folder not found.');
  }

  // Create preview-props.json for Next.js 16.5+ compatibility
  // Next.js 16.5+ expects .next/server/preview-props.json
  // We extract this from prerender-manifest.json which contains the same data
  try {
    const prerenderManifestPath = path.join(nextDestDir, 'prerender-manifest.json');
    const previewPropsPath = path.join(nextDestDir, 'server', 'preview-props.json');

    if (fs.existsSync(prerenderManifestPath)) {
      const prerenderManifest = JSON.parse(fs.readFileSync(prerenderManifestPath, 'utf-8'));
      if (prerenderManifest.preview) {
        fs.mkdirSync(path.dirname(previewPropsPath), { recursive: true });
        fs.writeFileSync(previewPropsPath, JSON.stringify(prerenderManifest.preview, null, 2));
        console.log('[copy-nextjs-build] Generated .next/server/preview-props.json from prerender-manifest.json');
      } else {
        console.log('[copy-nextjs-build] No preview data found in prerender-manifest.json');
      }
    } else {
      console.warn('[copy-nextjs-build] prerender-manifest.json not found, skipping preview-props.json generation');
    }
  } catch (e) {
    console.warn('[copy-nextjs-build] Could not create preview-props.json:', e.message);
  }

  // Copy next.config.ts if it exists (for runtime configuration)
  const nextConfigSource = path.join(projectRoot, 'next.config.ts');
  const nextConfigDest = path.join(electronDir, '..', 'next.config.ts');
  if (fs.existsSync(nextConfigSource)) {
    fs.copyFileSync(nextConfigSource, nextConfigDest);
    console.log('[copy-nextjs-build] Copied next.config.ts');
  }

  // Update package.json for the bundled app - keep existing config
  const packageJsonDest = path.join(electronDir, '..', 'package.json');

  // Don't overwrite - the package.json already has the correct config
  if (fs.existsSync(packageJsonDest)) {
    console.log('[copy-nextjs-build] package.json already exists, preserving complete configuration');
  } else {
    // Create minimal package.json if it doesn't exist
    const electronPackageJson = {
      name: 'flowpos-desktop',
      version: '3.0.0',
      private: true,
      main: 'main.js',
      scripts: {
        "build:installer": "npx electron-builder",
        "build:dir": "npx electron-builder --dir"
      },
      build: {
        appId: 'com.flowpos.posdesktop',
        productName: 'FlowPOS',
        compression: 'maximum',
        asar: true,
        asarUnpack: ['node_modules/**', '!node_modules/.bin/*'],
        directories: { output: 'dist' },
        files: [
          'main.js', 'sqlite-manager.js', 'sqlite-worker.js', 'preload.js',
          'shell-preload.js', 'topbar.html', 'loading.html', 'icon.png',
          'app-update.yml', 'internal-server.js', 'scripts/**',
          'next.config.ts', 'package.json', 'node_modules', '.next', 'public'
        ],
        win: { target: [{ target: 'nsis', arch: ['x64'] }], requestedExecutionLevel: 'asInvoker' }
      }
    };
    fs.writeFileSync(packageJsonDest, JSON.stringify(electronPackageJson, null, 2));
    console.log('[copy-nextjs-build] Created package.json for bundled app');
  }

  console.log('[copy-nextjs-build] Done!');
} catch (error) {
  console.error('[copy-nextjs-build] Error copying Next.js build:', error);
  process.exit(1);
}