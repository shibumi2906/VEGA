$ErrorActionPreference = 'Stop'
$vegaEpubCheck = 'var/tools/epubcheck/epubcheck-5.3.0/epubcheck.jar'
if (-not (Test-Path -LiteralPath $vegaEpubCheck)) { throw 'EPUBCheck 5.3.0 is required; see docs/compatibility/books.md' }
& java -jar $vegaEpubCheck artifacts/stage95/book.epub
if ($LASTEXITCODE -ne 0) { throw 'EPUB 3.3 validation failed' }
@'
from pathlib import Path
from zipfile import ZipFile
root=Path('artifacts/stage95/unpacked').resolve()
with ZipFile('artifacts/stage95/book.epub') as archive:
    for name in archive.namelist():
        target=(root/name).resolve()
        if not target.is_relative_to(root):raise ValueError('EPUB extraction scope')
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(archive.read(name))
'@ | python -
if ($LASTEXITCODE -ne 0) { throw 'EPUB extraction failed' }
& .\tools\dev\pnpm.ps1 exec tsx tests/visual/books/review-epub.ts
if ($LASTEXITCODE -ne 0) { throw 'EPUB browser checks failed' }
& .\tools\testing\render-book-exports.ps1
