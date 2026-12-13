param([switch]$Test, [switch]$Live, [switch]$PhotoTest)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (!(Test-Path $compiler)) { throw 'Install .NET Framework 4.8 (x64).' }
    New-Item -ItemType Directory -Force -Path build,dist,tmp\pdfs | Out-Null

    # The original photo stays with the source. Embed a JPEG for the offline reader.
    Add-Type -AssemblyName System.Drawing
    $photo = [Drawing.Image]::FromFile("$PSScriptRoot\src\assets\forest.png")
    try {
        $jpeg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
        $parameters = New-Object Drawing.Imaging.EncoderParameters(1)
        $parameters.Param[0] = New-Object Drawing.Imaging.EncoderParameter([Drawing.Imaging.Encoder]::Quality, [long]91)
        $photo.Save("$PSScriptRoot\build\forest.jpg", $jpeg, $parameters)
        $parameters.Dispose()
    } finally { $photo.Dispose() }

    $output = 'dist\ReadCraft.exe'
    $options = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
        '/win32icon:src\assets\ReadCraft.ico','/win32manifest:src\desktop\app.manifest',
        '/reference:System.Windows.Forms.dll,System.Drawing.dll,System.Web.Extensions.dll,System.Net.Http.dll',
        '/resource:build\forest.jpg,web.forest.jpg','/resource:vendor\Readability.js,web.Readability.js')
    if ($Test -or $Live -or $PhotoTest) {
        $output = 'build\ReadCraft.Tests.exe'
        $options += '/define:TEST'
        $options += '/resource:tests\integration.js,web.integration.js'
        if ($Live) { $options += '/define:LIVE' }
        if ($PhotoTest) { $options += '/define:PHOTO_TEST' }
    }
    foreach ($file in Get-ChildItem vendor -File) {
        if ($file.Name -like 'Microsoft*.dll') { $options += "/reference:$($file.FullName)" }
        if ($file.Extension -ne '.js') { $options += "/resource:$($file.FullName),$($file.Name)" }
    }
    foreach ($file in Get-ChildItem src\web -File) { $options += "/resource:$($file.FullName),web.$($file.Name)" }
    $sources = (Get-ChildItem src\desktop\*.cs).FullName
    if ($Test -or $Live -or $PhotoTest) { $sources += "$PSScriptRoot\tests\InstanceTests.cs" }
    & $compiler @options "/out:$output" @sources
    if ($LASTEXITCODE -ne 0) { throw "C# compilation failed ($LASTEXITCODE)" }
    Get-Item $output | Format-Table FullName,Length,LastWriteTime -AutoSize
    if ($Test -or $Live -or $PhotoTest) {
        $app = Start-Process -FilePath $output -WindowStyle Hidden -PassThru
        if (!$app.WaitForExit(180000)) { throw "Test timed out, PID $($app.Id)" }
        $results = Get-Content tmp\results.json -Raw -Encoding UTF8
        if ($PhotoTest) { Copy-Item -LiteralPath tmp\results.json -Destination tmp\photo-results.json -Force }
        try {
            $report = $results | ConvertFrom-Json
            $report.checks
            $report.documents | Format-Table file,count
            $report.cases | Format-List
            $report.failure
        } catch { $results }
        if ($app.ExitCode -ne 0) { throw 'Tests failed.' }
    }
} finally { Pop-Location }
