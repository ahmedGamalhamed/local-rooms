#!/bin/sh
# Builds dist/LocalShare-<system>-<processor>: one program that needs no Node to run.
# Run it on Linux (Node.js 22+ on this computer only). It works for the processor it is built on.
set -e
cd "$(dirname "$0")"
mkdir -p dist
name=$(node -p '`LocalShare-${process.platform}-${process.arch}`')
node --experimental-sea-config sea-config.json
rm -f "dist/$name"
cp "$(node -p process.execPath)" "dist/$name"
chmod 755 "dist/$name"
if command -v pnpm >/dev/null; then run="pnpm dlx"; else run="npx --yes"; fi
$run postject@1.0.0-alpha.6 "dist/$name" NODE_SEA_BLOB dist/sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2
rm dist/sea-prep.blob
tar -czf "dist/$name.tar.gz" -C dist "$name" # keeps the right to run it, which a browser download loses
echo
echo "Built dist/$name, and dist/$name.tar.gz to copy to another computer"
