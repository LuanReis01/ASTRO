# Arruma a pasta Transferências: põe cada ficheiro solto numa subpasta do seu tipo. Não apaga nem substitui nada.
param([string]$Pasta)
$ErrorActionPreference = 'Stop'
if (-not $Pasta) { $Pasta = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path }
$tipos = [ordered]@{
  'Imagens'      = 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'svg'
  'Documentos'   = 'pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'txt', 'md', 'csv', 'epub'
  'Vídeos'       = 'mp4', 'mkv', 'mov', 'avi', 'webm'
  'Música'       = 'mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus'
  'Comprimidos'  = 'zip', 'rar', '7z', 'gz', 'tar', 'iso'
  'Instaladores' = 'exe', 'msi', 'msix'
}
$movidos = 0; $ficaram = 0
foreach ($ficheiro in @(Get-ChildItem -LiteralPath $Pasta -File)) {
  $extensao = $ficheiro.Extension.TrimStart('.').ToLowerInvariant()
  $tipo = $tipos.Keys | Where-Object { $tipos[$_] -contains $extensao } | Select-Object -First 1
  # O que mudou há menos de 10 minutos pode ainda estar a descarregar ou a ser usado.
  if (-not $tipo -or $ficheiro.LastWriteTime -gt (Get-Date).AddMinutes(-10)) { $ficaram++; continue }
  $destino = Join-Path (Join-Path $Pasta $tipo) $ficheiro.Name
  if (Test-Path -LiteralPath $destino) { $ficaram++; continue }
  [IO.Directory]::CreateDirectory((Split-Path -Parent $destino)) | Out-Null
  try { [IO.File]::Move($ficheiro.FullName, $destino); $movidos++ } catch { $ficaram++ }
}
"$movidos arquivos arrumados em subpastas; $ficaram ficaram onde estavam."
