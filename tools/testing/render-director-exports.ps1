$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path 'artifacts/stage87').Path
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$document = $null
try {
    $document = $word.Documents.Open((Join-Path $taskRoot 'director.docx'), $false, $true)
    $document.ExportAsFixedFormat((Join-Path $taskRoot 'director-word.pdf'), 17)
} finally {
    if ($null -ne $document) { $document.Close(0) }
    $word.Quit()
}
pdftoppm -scale-to 1300 -png (Join-Path $taskRoot 'director-word.pdf') (Join-Path $taskRoot 'word-page')
if ($LASTEXITCODE -ne 0) { throw 'Word PDF rendering failed' }
pdftoppm -scale-to 1300 -png (Join-Path $taskRoot 'director.pdf') (Join-Path $taskRoot 'pdf-page')
if ($LASTEXITCODE -ne 0) { throw 'Chrome PDF rendering failed' }
