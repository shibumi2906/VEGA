$ErrorActionPreference = 'Stop'
$vegaRenderRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../artifacts/stage-14'))
$vegaDocx = Join-Path $vegaRenderRoot 'sample.docx'
$vegaPdf = Join-Path $vegaRenderRoot 'word.pdf'
$vegaWord = New-Object -ComObject Word.Application
$vegaWord.Visible = $false
$vegaWord.DisplayAlerts = 0
try {
  $vegaDocument = $vegaWord.Documents.Open($vegaDocx, $false, $true, $false)
  try { $vegaDocument.ExportAsFixedFormat([string]$vegaPdf, 17) } finally { $vegaDocument.Close(0) }
} finally { $vegaWord.Quit() }
Write-Output "Rendered generated DOCX to $vegaPdf"
