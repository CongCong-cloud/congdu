param(
    [Parameter(Mandatory)][string]$PortableDirectory,
    [Parameter(Mandatory)][string]$Destination
)
$ErrorActionPreference = 'Stop'
$inputDirectory = (Resolve-Path -LiteralPath $PortableDirectory).Path
& node (Join-Path $PSScriptRoot 'verify-guide.mjs') --portable-dir $inputDirectory
if ($LASTEXITCODE -ne 0) { throw '教程版本或便携文档不同步，禁止生成发布 ZIP。' }
$outputDirectory = (New-Item -ItemType Directory -Path $Destination -Force).FullName
if ([IO.Path]::GetFullPath($outputDirectory).StartsWith($inputDirectory.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -or
    $inputDirectory -eq $outputDirectory) { throw '输出目录不能位于便携版目录内。' }
$package = Get-Content -LiteralPath (Join-Path $inputDirectory 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($package.name -ne 'congdu' -or $package.version -notmatch '^\d+\.\d+\.\d+$') { throw '便携版本号无效。' }
foreach ($required in '聪读.exe','resources.pak','icudtl.dat','resources/app/dist/index.html') {
    if (!(Test-Path -LiteralPath (Join-Path $inputDirectory $required) -PathType Leaf)) { throw "缺少 $required" }
}
$name = "Congdu-$($package.version)-win-x64.zip"
$target = Join-Path $outputDirectory $name
if (Test-Path -LiteralPath $target) { throw '此版本 ZIP 已存在。' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($inputDirectory,$target,[IO.Compression.CompressionLevel]::Optimal,$false)
$hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $name" | Set-Content -LiteralPath "$target.sha256" -Encoding ascii
Get-Item -LiteralPath $target
