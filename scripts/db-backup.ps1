param(
  [string]$BackupDir = ".\backups",
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$ContainerName = "rfapp-postgres"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$outFile = Join-Path $BackupDir "rfapp-$stamp.dump"

if (Get-Command pg_dump -ErrorAction SilentlyContinue) {
  if (-not $DatabaseUrl) { throw "Set DATABASE_URL or pass -DatabaseUrl" }
  pg_dump --format=custom --no-owner --no-acl --dbname="$DatabaseUrl" --file="$outFile"
} else {
  docker exec $ContainerName pg_dump -U rfapp -d rfapp --format=custom --no-owner --no-acl | Set-Content -AsByteStream -Path $outFile
}

$hash = (Get-FileHash -Path $outFile -Algorithm SHA256).Hash.ToLower()
"$hash  $(Split-Path -Leaf $outFile)" | Out-File -Encoding ascii "$outFile.sha256"
Write-Output "Backup written and hashed: $outFile ($hash)"
