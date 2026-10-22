$ErrorActionPreference = 'Stop'
$vegaEducationRoot = (Resolve-Path 'artifacts/stage111').Path
$vegaEducationWord = New-Object -ComObject Word.Application
$vegaEducationWord.Visible = $false
$vegaEducationWord.DisplayAlerts = 0
try {
    foreach ($vegaEducationAudience in @('learner', 'teacher')) {
        $vegaEducationDocument = $vegaEducationWord.Documents.Open((Join-Path $vegaEducationRoot "$vegaEducationAudience.docx"), $false, $true)
        try { $vegaEducationDocument.ExportAsFixedFormat((Join-Path $vegaEducationRoot "$vegaEducationAudience-word.pdf"), 17) } finally { $vegaEducationDocument.Close(0) }
    }
} finally { $vegaEducationWord.Quit() }
foreach ($vegaEducationAudience in @('learner', 'teacher')) {
    foreach ($vegaEducationVariant in @($vegaEducationAudience, "$vegaEducationAudience-word")) {
        pdftoppm -scale-to 1100 -png (Join-Path $vegaEducationRoot "$vegaEducationVariant.pdf") (Join-Path $vegaEducationRoot $vegaEducationVariant)
        if ($LASTEXITCODE -ne 0) { throw 'Education PDF raster failed' }
    }
}
