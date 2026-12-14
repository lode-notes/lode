[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $Executable,
    [Parameter(Mandatory)] [string] $OutputDirectory,
    [switch] $RequireStoreIdentity
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path $PSScriptRoot -Parent
$exe = Get-Item -LiteralPath $Executable

$version = (Get-Content "$root/package.json" -Raw | ConvertFrom-Json).version
$tauriVersion = (Get-Content "$root/src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json).version
if ($version -notmatch '^[1-9]\d{0,4}\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$' -or
    ($version.Split('.') | Where-Object { [int] $_ -gt 65535 })) {
    throw "Invalid Microsoft Store version '$version'. Expected major.minor.patch, each at most 65535, with a nonzero major."
}
if ($version -ne $tauriVersion -or $version -ne $exe.VersionInfo.ProductVersion) {
    throw "The app version ($version), Tauri version ($tauriVersion), and executable version ($($exe.VersionInfo.ProductVersion)) must match."
}
$packageVersion = "$version.0"

$reader = [IO.BinaryReader]::new($exe.OpenRead())
try {
    $reader.BaseStream.Position = 0x3c
    $reader.BaseStream.Position = $reader.ReadInt32()
    if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
        throw 'The Store package requires the x64 Windows executable.'
    }
} finally {
    $reader.Dispose()
}

[xml] $manifest = Get-Content "$root/src-tauri/windows/store/AppxManifest.xml" -Raw
$manifest.Package.Identity.Version = $packageVersion
$identity = @($env:MS_STORE_PACKAGE_NAME, $env:MS_STORE_PUBLISHER, $env:MS_STORE_PUBLISHER_DISPLAY_NAME)
$identityCount = @($identity | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }).Count
if ($identityCount -eq 3) {
    $manifest.Package.Identity.Name = $env:MS_STORE_PACKAGE_NAME
    $manifest.Package.Identity.Publisher = $env:MS_STORE_PUBLISHER
    $manifest.Package.Properties.PublisherDisplayName = $env:MS_STORE_PUBLISHER_DISPLAY_NAME
} elseif ($RequireStoreIdentity -or $identityCount -ne 0) {
    throw 'Set all three Store identity variables: MS_STORE_PACKAGE_NAME, MS_STORE_PUBLISHER, and MS_STORE_PUBLISHER_DISPLAY_NAME.'
}

$makeAppx = (Get-Command makeappx.exe -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $makeAppx) {
    $sdkBin = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    $makeAppx = Get-ChildItem -LiteralPath $sdkBin -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' } |
        Sort-Object { [version] $_.Name } -Descending |
        ForEach-Object { Join-Path $_.FullName 'x64\makeappx.exe' } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
        Select-Object -First 1
}
if (-not $makeAppx) {
    throw 'MakeAppx.exe was not found. Install the Windows SDK.'
}

$output = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$packagePath = Join-Path $output "Lode_${packageVersion}_x64.msix"
$stage = [IO.Directory]::CreateTempSubdirectory('lode-msix-').FullName
try {
    $assets = (New-Item -ItemType Directory -Path (Join-Path $stage 'Assets')).FullName
    Copy-Item -LiteralPath $exe.FullName -Destination (Join-Path $stage 'lode.exe')
    $manifest.Save((Join-Path $stage 'AppxManifest.xml'))

    Add-Type -AssemblyName System.Drawing.Common
    $source = [Drawing.Image]::FromFile("$root/src-tauri/icons/source.png")
    try {
        $logos = [ordered]@{ StoreLogo = 50; Square44x44Logo = 44; Square150x150Logo = 150 }
        foreach ($logo in $logos.GetEnumerator()) {
            $size = $logo.Value
            $image = [Drawing.Bitmap]::new($size, $size)
            $graphics = [Drawing.Graphics]::FromImage($image)
            try {
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.DrawImage($source, 0, 0, $size, $size)
                $image.Save((Join-Path $assets "$($logo.Key).png"), [Drawing.Imaging.ImageFormat]::Png)
            } finally {
                $graphics.Dispose()
                $image.Dispose()
            }
        }
    } finally {
        $source.Dispose()
    }

    & $makeAppx pack /d $stage /p $packagePath /o
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
