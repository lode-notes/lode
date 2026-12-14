[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $PackagePath,
    [Parameter(Mandatory)] [ValidatePattern('^[A-Za-z0-9]+$')] [string] $ProductId
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$package = Get-Item -LiteralPath $PackagePath
$archive = [IO.Compression.ZipFile]::OpenRead($package.FullName)
try {
    $reader = [IO.StreamReader]::new($archive.GetEntry('AppxManifest.xml').Open())
    try {
        [xml] $manifest = $reader.ReadToEnd()
    } finally {
        $reader.Dispose()
    }
} finally {
    $archive.Dispose()
}
$identity = $manifest.Package.Identity

$app = msstore apps get $ProductId | ConvertFrom-Json
if ($app.packageIdentityName -cne $identity.Name -or $app.publisherName -cne $identity.Publisher) {
    throw 'The MSIX identity does not match the configured Partner Center product.'
}
if (-not $app.lastPublishedApplicationSubmission.id) {
    throw 'Publish the first Lode submission manually in Partner Center before enabling automation.'
}
# The Store CLI can delete an existing pending submission when it publishes.
if ($app.pendingApplicationSubmission.id) {
    throw 'Partner Center already has a pending submission. Check it there, then rerun this job once it is resolved.'
}

$submission = msstore submission get $ProductId | ConvertFrom-Json
if ($submission.id -ne $app.lastPublishedApplicationSubmission.id) {
    throw 'The Partner Center submission changed during the preflight. Rerun this job after checking its status.'
}
$publishedVersions = @($submission.applicationPackages |
    Where-Object { $_.architecture -eq $identity.ProcessorArchitecture -and $_.version } |
    ForEach-Object { [version] $_.version })
if ($publishedVersions.Count -eq 0) {
    throw 'No published x64 package version was found. Check the listing in Partner Center.'
}
$incomingVersion = [version] $identity.Version
if ($publishedVersions | Where-Object { $_ -ge $incomingVersion }) {
    Write-Output "The Store already has version $incomingVersion or newer. Skipping submission."
    return
}
if ($submission.targetPublishMode -ne 'Immediate') {
    throw 'Set the Partner Center listing to publish as soon as it passes certification before using this workflow.'
}

msstore publish $package.FullName --appId $ProductId
