# FlowPOS Auto-Update Deployment Guide

## Architecture Overview (Updated)

The auto-update system now uses **GitHub Releases** for both the manifest (`latest.yml`) and the installer file (EXE).

This works because:
- GitHub Releases supports files up to **2GB** 
- GitHub provides **global CDN delivery** via `objects.githubusercontent.com`
- The `electron-updater` GitHub provider automatically finds releases

## Update Flow

```
App Startup → Checks GitHub Releases API for version
             ↓
             If newer version exists → Download EXE from GitHub CDN
             ↓
             Silent background install + app restart
```

## Files

| Location | Purpose |
|----------|---------|
| `/website-desktop-app/latest.yml` | Update manifest (auto-deployed to GitHub Releases) |
| GitHub Release `FlowPOS Setup 1.1.0.exe` | Installer binary (hosted on GitHub CDN) |

## Release Process

### Option 1: Manual Release (Recommended)

1. **Build the installer:**
   ```bash
   cd website-desktop-app
   npm run build:installer
   ```

2. **Create GitHub Release:**
   - Go to https://github.com/mohidul-hq/MenuCodeBase/releases/new
   - Tag version: `v1.1.0`
   - Upload `dist/FlowPOS Setup 1.1.0.exe` and `dist/latest.yml`
   - Click "Publish release"

3. **Done!** The app will auto-update on next startup

### Option 2: Automated Release (Requires GitHub Actions)

Use the workflow at `.github/workflows/desktop-release.yml`:

1. Push a tag to trigger:
   ```bash
   git tag v1.1.0
   git push origin v1.1.0
   ```

2. Or use workflow dispatch:
   - Go to Actions → Desktop Release → Run workflow
   - Enter version: `1.1.0`

## GitHub Provider Configuration

The `electron-updater` is configured to use GitHub provider in `package.json`:

```json
"build": {
  "publish": [
    {
      "provider": "github",
      "owner": "mohidul-hq",
      "repo": "MenuCodeBase",
      "releaseName": "FlowPOS Desktop v${version}"
    }
  ]
}
```

## Testing

To test the update flow:

1. **Build and run the development version**
2. **Check the Settings page shows current version**
3. **Create a test release with a higher version number**
4. **Click "Update Now"** - app should download, backup SQLite, install, and restart

## Local Development Notes

- Auto-update only works in packaged (built) app
- In development mode, update buttons are disabled with message: "Updates only available in packaged app"
- For testing, build the installer: `npm run build:installer` then run from `dist/` folder

## File Hashing

To generate SHA512 hash for testing:

```powershell
Get-FileHash -Path "dist/FlowPOS Setup 1.1.0.exe" -Algorithm SHA512
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| "Update not available" | Check version in `latest.yml` is higher than app version |
| "Download failed" | Verify file is uploaded to GitHub release |
| "Install failed" | Check antivirus/firewall isn't blocking the EXE