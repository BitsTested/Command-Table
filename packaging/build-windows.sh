#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -s dist/device/index.html
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp packaging/windows/main.go "$tmp/"
cp -R dist/device "$tmp/web"
mkdir -p dist/apps
out="$PWD/dist/apps/Command-Table-Windows-x64.exe"
(cd "$tmp" && GO111MODULE=off CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o "$out" main.go)
