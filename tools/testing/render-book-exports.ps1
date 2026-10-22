$ErrorActionPreference='Stop'
$vegaBookRoot=(Resolve-Path artifacts/stage96).Path
$vegaBookWord=New-Object -ComObject Word.Application
$vegaBookWord.Visible=$false
$vegaBookWord.DisplayAlerts=0
$vegaBookDocument=$null
try {
 $vegaBookDocument=$vegaBookWord.Documents.Open((Join-Path $vegaBookRoot 'book.docx'),$false,$true)
 $vegaBookDocument.ExportAsFixedFormat((Join-Path $vegaBookRoot 'book-word.pdf'),17)
} finally {if($null -ne $vegaBookDocument){$vegaBookDocument.Close(0)};$vegaBookWord.Quit()}
pdftoppm -scale-to 1300 -png (Join-Path $vegaBookRoot 'book-word.pdf') (Join-Path $vegaBookRoot 'word-page')
if($LASTEXITCODE -ne 0){throw 'Word render failed'}
pdftoppm -scale-to 1300 -png (Join-Path $vegaBookRoot 'book.pdf') (Join-Path $vegaBookRoot 'pdf-page')
if($LASTEXITCODE -ne 0){throw 'Chrome render failed'}
