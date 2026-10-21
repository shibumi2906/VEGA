$ErrorActionPreference = 'Stop'
$vegaRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$vegaWord = New-Object -ComObject Word.Application
$vegaWord.Visible = $false
$vegaWord.DisplayAlerts = 0
try {
  foreach ($vegaName in @('sample', 'production')) {
    $vegaDocx = Join-Path $vegaRoot "artifacts/stage-71/$vegaName.docx"
    $vegaPdf = Join-Path $vegaRoot "artifacts/stage-71/$vegaName-word.pdf"
    $vegaDocument = $vegaWord.Documents.Open($vegaDocx, $false, $true, $false)
    try { $vegaDocument.ExportAsFixedFormat([string]$vegaPdf, 17) } finally { $vegaDocument.Close(0) }
    & pdftoppm -scale-to 1000 -png $vegaPdf (Join-Path $vegaRoot "artifacts/stage-71/$vegaName-final")
    if ($LASTEXITCODE -ne 0) { throw "Poppler render failed: $vegaName" }
  }
} finally { $vegaWord.Quit() }
& pdftoppm -scale-to 1000 -png (Join-Path $vegaRoot 'artifacts/stage-73/sample.pdf') (Join-Path $vegaRoot 'artifacts/stage-73/export-final')
if ($LASTEXITCODE -ne 0) { throw 'PDF render failed' }
