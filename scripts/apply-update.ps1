param(
    [Parameter(Mandatory)][ValidateSet('Prepare','Apply')][string]$Mode,
    [Parameter(Mandatory)][string]$InstallRoot,
    [Parameter(Mandatory)][string]$Stage,
    [string]$Archive,
    [ValidatePattern('^[a-fA-F0-9]*$')][string]$Digest,
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [int]$OldPid,
    [string]$LogFile
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($InstallRoot)
$stagePath = [IO.Path]::GetFullPath($Stage)
$parent = [IO.Path]::GetDirectoryName($root)
if (!$parent -or [IO.Path]::GetDirectoryName($stagePath) -ne $parent -or
    [IO.Path]::GetFileName($stagePath) -notmatch '^\.congdu-stage-[a-f0-9-]{36}$' -or
    !(Test-Path -LiteralPath (Join-Path $root '聪读.exe') -PathType Leaf)) {
    throw '安装目录或更新目录无效。'
}
function Read-AppVersion([string]$Directory) {
    $package = Join-Path $Directory 'resources/app/package.json'
    return (Get-Content -LiteralPath $package -Raw -Encoding UTF8 | ConvertFrom-Json).version
}
function Move-AppDirectory([string]$From,[string]$To) {
    if ([IO.Path]::GetDirectoryName($From) -ne $parent -or [IO.Path]::GetDirectoryName($To) -ne $parent) {
        throw '更新目录只能在原程序目录的同一父目录移动。'
    }
    for ($i=0; $i -lt 10; $i++) {
        if (Test-Path -LiteralPath $To) { throw '目标更新目录已存在。' }
        try { Move-Item -LiteralPath $From -Destination $To -ErrorAction Stop; return }
        catch {
            if ($i -eq 9 -or !(Test-Path -LiteralPath $From -PathType Container)) { throw }
            Start-Sleep -Milliseconds 450
        }
    }
}
if ($Mode -eq 'Prepare') {
    if (!$Archive -or $Digest.Length -ne 64 -or (Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash -ne $Digest) {
        throw '更新包校验失败。'
    }
    if (Test-Path -LiteralPath $stagePath) { throw '更新暂存目录已存在。' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [void][IO.Directory]::CreateDirectory($stagePath)
    $boundary = $stagePath.TrimEnd('\') + '\'
    $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
    try {
        $size = 0L
        foreach ($entry in $zip.Entries) {
            $relative = $entry.FullName.Replace('/', '\')
            if ([IO.Path]::IsPathRooted($relative) -or $relative.Contains(':') -or ($relative.Split('\') -contains '..')) { throw '更新包中的文件路径无效。' }
            $item = [IO.Path]::GetFullPath([IO.Path]::Combine($stagePath, $relative))
            if (!$item.StartsWith($boundary,[StringComparison]::OrdinalIgnoreCase)) { throw '更新包存在越界文件路径。' }
            if ($relative.EndsWith('\')) { [void][IO.Directory]::CreateDirectory($item); continue }
            $size += $entry.Length
            if ($size -gt 1500MB) { throw '更新包解压大小超出限制。' }
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($item))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$item,$false)
        }
    } finally { $zip.Dispose() }
    foreach ($required in '聪读.exe','resources.pak','icudtl.dat','resources/app/dist/index.html') {
        if (!(Test-Path -LiteralPath (Join-Path $stagePath $required) -PathType Leaf)) { throw '更新包缺少运行文件。' }
    }
    if ((Read-AppVersion $stagePath) -ne $Version) { throw '更新包版本与 GitHub 公告不一致。' }
    return
}

try {
    if ($OldPid -lt 1) { throw '旧进程编号无效。' }
    $running = Get-Process -Id $OldPid -ErrorAction SilentlyContinue
    if ($running -and $running.Path -eq (Join-Path $root '聪读.exe')) { Wait-Process -Id $OldPid -Timeout 45 }
    if ((Read-AppVersion $stagePath) -ne $Version) { throw '暂存更新版本不一致。' }
    $backup = Join-Path $parent ('.congdu-backup-' + [guid]::NewGuid().ToString())
    Move-AppDirectory $root $backup
    $swapped = $false
    try {
        Move-AppDirectory $stagePath $root
        $swapped = $true
        Start-Process -FilePath (Join-Path $root '聪读.exe') -WorkingDirectory $root
    } catch {
        if ($swapped -and !(Test-Path -LiteralPath $stagePath)) { Move-AppDirectory $root $stagePath }
        if (!(Test-Path -LiteralPath $root)) { Move-AppDirectory $backup $root }
        throw
    }
} catch {
    if ($LogFile) { Add-Content -LiteralPath $LogFile -Value ("{0:o} {1}" -f (Get-Date),$_.Exception.Message) -Encoding UTF8 }
    if (Test-Path -LiteralPath (Join-Path $root '聪读.exe') -PathType Leaf) {
        Start-Process -FilePath (Join-Path $root '聪读.exe') -WorkingDirectory $root
    }
    exit 1
}
