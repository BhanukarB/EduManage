#!/bin/sh
set -eu
test "$(uname -m)" = aarch64
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cd "$d"
for tool in soffice pdfinfo pdftotext pdfimages pdftoppm identify convert; do command -v "$tool"; done
printf 'ARM64 conversion test\n' > check.txt
soffice -env:UserInstallation=file://"$d"/profile --headless --convert-to pdf --outdir "$d" check.txt
pdfinfo check.pdf
pdftotext check.pdf - | grep -q 'ARM64 conversion test'
pdfimages -list check.pdf
pdftoppm -singlefile -scale-to 120 -png check.pdf page
convert page.png page.jpg
identify -ping page.jpg
node -e "require('/var/task/dist/lambda/ingestion-handler')"
