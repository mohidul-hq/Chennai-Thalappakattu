const fs = require('fs');
const path = require('path');

const prerenderManifestPath = '.next/prerender-manifest.json';
const previewPropsPath = '.next/server/preview-props.json';

if (fs.existsSync(prerenderManifestPath)) {
  const prerenderManifest = JSON.parse(fs.readFileSync(prerenderManifestPath, 'utf-8'));
  if (prerenderManifest.preview) {
    fs.mkdirSync(path.dirname(previewPropsPath), { recursive: true });
    fs.writeFileSync(previewPropsPath, JSON.stringify(prerenderManifest.preview, null, 2));
    console.log('Created .next/server/preview-props.json');
  } else {
    console.log('No preview data found');
  }
} else {
  console.log('prerender-manifest.json not found');
}