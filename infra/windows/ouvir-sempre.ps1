<#
Abre o ASTRO sozinho quando o Windows arranca, minimizado e à espera da palavra "ASTRO".
Não precisa de administrador e não instala nada: cria um atalho na pasta de Arranque.

  .\ouvir-sempre.ps1 -Endereco https://astro.exemplo.ts.net/astro/
  .\ouvir-sempre.ps1 -Remover
#>
[CmdletBinding(DefaultParameterSetName = 'Criar')]
param(
  [Parameter(Mandatory, ParameterSetName = 'Criar')][string]$Endereco,
  [Parameter(Mandatory, ParameterSetName = 'Remover')][switch]$Remover,
  [string]$Pasta = [Environment]::GetFolderPath('Startup'),
  [Parameter(ParameterSetName = 'Criar')][switch]$NaoAbrir
)
$ErrorActionPreference = 'Stop'
$atalho = Join-Path $Pasta 'ASTRO.lnk'

if ($Remover) {
  if (Test-Path -LiteralPath $atalho) { Remove-Item -LiteralPath $atalho }
  Write-Host 'Pronto: o ASTRO já não abre com o Windows.'
  return
}

$url = $null
if (-not [Uri]::TryCreate($Endereco, 'Absolute', [ref]$url) -or $url.Scheme -ne 'https' -or $Endereco -match '["\s]' -or $url.AbsolutePath -ne '/astro/') {
  throw 'O endereço tem de ser o que aparece em "sudo astro estado", parecido com https://astro.exemplo.ts.net/astro/'
}

$navegador = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $navegador) { throw 'Não encontrei o Microsoft Edge nem o Google Chrome.' }

# Um perfil só para o ASTRO: sem ele, um navegador já aberto ignorava a opção que deixa ouvir sem um clique.
$perfil = Join-Path $env:LOCALAPPDATA 'ASTRO\navegador'
$argumentos = "--app=$Endereco --user-data-dir=`"$perfil`" --autoplay-policy=no-user-gesture-required --no-first-run --no-default-browser-check"

$link = (New-Object -ComObject WScript.Shell).CreateShortcut($atalho)
$link.TargetPath = $navegador
$link.Arguments = $argumentos
$link.WindowStyle = 7 # minimizado
$link.Description = 'ASTRO, à espera da palavra "ASTRO"'
$link.Save()
Write-Host "Pronto: o ASTRO passa a abrir com o Windows ($atalho)."

if (-not $NaoAbrir) {
  Start-Process -FilePath $navegador -ArgumentList $argumentos
  Write-Host 'Abri-o agora para o ligares: pede o código, aprova-o na VM e carrega no microfone, em cima.'
}
