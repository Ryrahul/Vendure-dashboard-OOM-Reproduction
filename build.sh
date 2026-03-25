#!/usr/bin/env sh

echo ">> Cleaning old build files"
rm -rf dist

set -e
echo ">> Compiling project"
npx tsc

echo '>> Compiling react dashboard'
NODE_OPTIONS="--max-old-space-size=4096" npx vite build
set +e
