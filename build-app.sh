#!/bin/bash
#
# Fabrique « Coût Claude.app » et l'installe dans /Applications.
#
# L'app embarque la page du dashboard repliée en un seul fichier et le scanner
# TypeScript empaqueté en un seul module. Le scanner reste l'implémentation
# unique : rien n'est réécrit en Swift, donc rien ne peut diverger.
#
set -euo pipefail

cd "$(dirname "$0")"

APP_NAME="Coût Claude"
BUNDLE_ID="fr.pilmis.coutclaude"
VERSION="1.0.0"
BUILD_DIR="build"
APP="$BUILD_DIR/$APP_NAME.app"
DEST="${1:-/Applications}"

echo "▸ Dashboard web (fichier unique)"
npm run build --silent
python3 mac/inline-page.py dist "$BUILD_DIR/index.html"

echo "▸ Scanner (module unique)"
npx esbuild src/scan/cli.ts \
  --bundle --platform=node --format=esm --target=node20 \
  --outfile="$BUILD_DIR/scan.mjs" --log-level=warning

echo "▸ Icône"
rm -rf "$BUILD_DIR/icon.iconset"
swift mac/make-icon.swift "$BUILD_DIR/icon.iconset" > /dev/null
iconutil -c icns "$BUILD_DIR/icon.iconset" -o "$BUILD_DIR/CoutClaude.icns"

echo "▸ Binaire Swift"
swiftc -O mac/main.swift -o "$BUILD_DIR/CoutClaude"

echo "▸ Assemblage du bundle"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BUILD_DIR/CoutClaude" "$APP/Contents/MacOS/CoutClaude"
cp "$BUILD_DIR/index.html" "$APP/Contents/Resources/index.html"
cp "$BUILD_DIR/scan.mjs" "$APP/Contents/Resources/scan.mjs"
cp "$BUILD_DIR/CoutClaude.icns" "$APP/Contents/Resources/AppIcon.icns"

# Le chemin de Node est enregistré comme indice : une app lancée depuis le
# Finder n'hérite pas du PATH du shell, et un Node installé par nvm y serait
# invisible. La recherche à l'exécution reste prioritaire, pour survivre à un
# changement de version.
NODE_PATH_HINT="$(command -v node || true)"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>$APP_NAME</string>
    <key>CFBundleDisplayName</key><string>$APP_NAME</string>
    <key>CFBundleExecutable</key><string>CoutClaude</string>
    <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
    <key>CFBundleShortVersionString</key><string>$VERSION</string>
    <key>CFBundleVersion</key><string>$VERSION</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleIconFile</key><string>AppIcon</string>
    <key>LSMinimumSystemVersion</key><string>13.0</string>
    <key>NSHighResolutionCapable</key><true/>
    <key>NSHumanReadableCopyright</key><string>Outil local — aucune donnée ne quitte la machine.</string>
    <key>DCNodePath</key><string>$NODE_PATH_HINT</string>
</dict>
</plist>
PLIST

# Signature ad hoc : suffisante pour une app construite localement, et elle
# stabilise l'identité du bundle d'une reconstruction à l'autre.
codesign --force --deep --sign - "$APP" 2>/dev/null

echo "▸ Installation dans $DEST"
rm -rf "$DEST/$APP_NAME.app"
cp -R "$APP" "$DEST/"
# Pas de quarantaine sur une app construite localement, mais on s'en assure.
xattr -dr com.apple.quarantine "$DEST/$APP_NAME.app" 2>/dev/null || true

echo
echo "  ✓ $DEST/$APP_NAME.app"
echo "    $(du -sh "$DEST/$APP_NAME.app" | cut -f1) — Node détecté : ${NODE_PATH_HINT:-aucun}"
echo
