<#
O agente do ASTRO neste PC. Liga-se ao ASTRO pela rede privada, espera por pedidos e só faz o que está em
autorizado.json, na sua pasta. Não abre portas, não precisa de administrador e não corre comandos vindos de fora.

  .\astro-pc.ps1 -Instalar -Endereco https://astro.exemplo.ts.net/astro/
  .\astro-pc.ps1 -Autorizar      Escolhe numa janela as aplicações que o ASTRO pode abrir e fechar
  .\astro-pc.ps1 -Remover
Guia: infra/windows/pc/agir-no-pc.md
#>
[CmdletBinding(DefaultParameterSetName = 'Correr')]
param(
  [Parameter(Mandatory, ParameterSetName = 'Instalar')][switch]$Instalar,
  [Parameter(Mandatory, ParameterSetName = 'Instalar')][string]$Endereco,
  [Parameter(Mandatory, ParameterSetName = 'Autorizar')][switch]$Autorizar,
  [Parameter(Mandatory, ParameterSetName = 'Remover')][switch]$Remover,
  [string]$Base = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) (Join-Path 'ASTRO' 'pc')),
  [string]$Arranque = [Environment]::GetFolderPath('Startup'),
  # Regista e deixa tudo pronto, sem o arranque automático e sem abrir o agente.
  [Parameter(ParameterSetName = 'Instalar')][switch]$SoRegistar
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$NoWindows = [Environment]::OSVersion.Platform -eq 'Win32NT'
$FicheiroLista = Join-Path $Base 'autorizado.json'
$Acesso = Join-Path $Base 'acesso.xml'
$Registo = Join-Path $Base 'registo.txt'
$Tarefas = Join-Path $Base 'tarefas'
$Atalho = if ($Arranque) { Join-Path $Arranque 'ASTRO no PC.lnk' }
$Utf8 = New-Object Text.UTF8Encoding $false
$Barra = [string][IO.Path]::DirectorySeparatorChar

$ABRIR = 'pdf', 'txt', 'md', 'csv', 'log', 'rtf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'tif', 'tiff',
  'mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'srt', 'epub'
$LER = 'txt', 'md', 'csv', 'log', 'json', 'xml', 'srt', 'ini', 'yaml', 'yml'
$ESCREVER = 'txt', 'md', 'csv'
$MAX_TEXTO = 20000
$MAX_TAREFA_S = 120

function Write-Registo([string]$Texto) {
  if ((Test-Path -LiteralPath $Registo) -and (Get-Item -LiteralPath $Registo).Length -gt 1MB) { Move-Item -LiteralPath $Registo "$Registo.antigo" -Force }
  $linha = ($Texto -replace '[\x00-\x1f]', ' ')
  [IO.File]::AppendAllText($Registo, "$((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))  $linha$([Environment]::NewLine)", $Utf8)
}

function Get-Simples([string]$Nome) {
  ($Nome.Normalize([Text.NormalizationForm]::FormD) -replace '\p{M}', '').Trim().ToLowerInvariant()
}

function Get-Campo($Objeto, [string]$Nome) {
  if ($null -ne $Objeto -and $Objeto.PSObject.Properties[$Nome]) { $Objeto.$Nome }
}

# --- O que está autorizado ----------------------------------------------------

function Read-Autorizado {
  $lido = [IO.File]::ReadAllText($FicheiroLista, $Utf8) | ConvertFrom-Json
  $dentro = [IO.Path]::GetFullPath($Base).TrimEnd($Barra) + $Barra
  foreach ($pasta in @($lido.pastas)) {
    $raiz = [IO.Path]::GetFullPath($pasta.caminho).TrimEnd($Barra) + $Barra
    # Quem escreve aqui muda o que está autorizado.
    if ($dentro.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase) -or $raiz.StartsWith($dentro, [StringComparison]::OrdinalIgnoreCase)) {
      throw "A pasta $($pasta.nome) não pode ser autorizada: contém o próprio agente."
    }
  }
  $lido
}

function Find-Nome($Entradas, [string]$Nome) {
  $querido = Get-Simples $Nome
  $todas = @($Entradas | Where-Object { $_ })
  foreach ($uma in $todas) { if ((@($uma.nome) + @(Get-Campo $uma 'tambem') | Where-Object { $_ } | ForEach-Object { Get-Simples $_ }) -contains $querido) { return $uma } }
  # "Steam" chega para "Steam (beta)", mas só se não houver dúvida.
  if ($querido.Length -ge 3) {
    $parecidas = @($todas | Where-Object { (Get-Simples $_.nome).Contains($querido) })
    if ($parecidas.Count -eq 1) { return $parecidas[0] }
  }
}

# Um caminho começa pelo nome de uma pasta autorizada e nunca sai dela, nem por um atalho do sistema de ficheiros.
function Resolve-Caminho([string]$Pedido, [switch]$TemDeExistir) {
  $partes = @(($Pedido -replace '\\', '/').Trim('/') -split '/')
  $pasta = $null
  foreach ($uma in @((Read-Autorizado).pastas)) {
    if ((@($uma.nome) + @(Get-Campo $uma 'tambem') | Where-Object { $_ } | ForEach-Object { Get-Simples $_ }) -contains (Get-Simples $partes[0])) { $pasta = $uma; break }
  }
  if (-not $pasta) { throw "O caminho tem de começar por uma pasta autorizada: $(@((Read-Autorizado).pastas | ForEach-Object { $_.nome }) -join ', ')." }
  $agora = [IO.Path]::GetFullPath($pasta.caminho)
  $resto = @($partes | Select-Object -Skip 1)
  foreach ($parte in $resto) {
    if ($parte -match '^\s*$|^\.+$|[<>:"|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)') { throw 'Esse caminho não é válido.' }
    $agora = Join-Path $agora $parte
    if (Test-Path -LiteralPath $agora) {
      if ((Get-Item -LiteralPath $agora -Force).LinkType -in 'SymbolicLink', 'Junction') { throw 'Esse caminho é uma ligação para outro sítio, e não a sigo.' }
    }
  }
  if ($TemDeExistir -and -not (Test-Path -LiteralPath $agora)) { throw "Não existe: $Pedido" }
  [pscustomobject]@{ Completo = $agora; Mostrado = (@($pasta.nome) + $resto) -join '/'; Raiz = $resto.Count -eq 0 }
}

function Get-Extensao([string]$Caminho) { [IO.Path]::GetExtension($Caminho).TrimStart('.').ToLowerInvariant() }

function Assert-Extensao([string]$Caminho, [string[]]$Aceites, [string]$Para) {
  if ($Aceites -notcontains (Get-Extensao $Caminho)) { throw "Não posso $Para esse tipo de arquivo. Aceito: $($Aceites -join ', ')." }
}

# --- Windows ------------------------------------------------------------------

function Initialize-Janelas {
  if ('Astro.Janelas' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
namespace Astro {
  public class Janela { public IntPtr Hwnd; public string Titulo; public string Processo; public string AppId; }
  public static class Janelas {
    delegate bool Cada(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(Cada c, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Cada c, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
    [DllImport("user32.dll")] public static extern bool LockWorkStation();
    [DllImport("powrprof.dll")] public static extern bool SetSuspendState(bool hibernar, bool forcar, bool semAcordar);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetApplicationUserModelId(IntPtr p, ref uint n, StringBuilder s);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Operacao { public IntPtr hwnd; public uint func; public string de; public string para; public ushort flags; public bool parou; public IntPtr nomes; public string titulo; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref Operacao o);

    static string AppDe(uint pid) {
      IntPtr p = OpenProcess(0x1000, false, pid);
      if (p == IntPtr.Zero) return null;
      try { uint n = 512; var s = new StringBuilder(512); return GetApplicationUserModelId(p, ref n, s) == 0 ? s.ToString() : null; }
      finally { CloseHandle(p); }
    }
    public static List<Janela> Listar() {
      var todas = new List<Janela>();
      EnumWindows((h, l) => {
        int oculta;
        if (!IsWindowVisible(h) || (DwmGetWindowAttribute(h, 14, out oculta, 4) == 0 && oculta != 0)) return true;
        var t = new StringBuilder(512);
        if (GetWindowText(h, t, 512) == 0) return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        try {
          string nome = Process.GetProcessById((int)pid).ProcessName;
          if (nome == "ApplicationFrameHost") {
            // As aplicações da Store vivem dentro de uma moldura de outro processo.
            uint dono = pid;
            EnumChildWindows(h, (c, m) => { uint q; GetWindowThreadProcessId(c, out q); if (q != pid) { dono = q; return false; } return true; }, IntPtr.Zero);
            pid = dono; nome = Process.GetProcessById((int)pid).ProcessName;
          }
          todas.Add(new Janela { Hwnd = h, Titulo = t.ToString(), Processo = nome, AppId = AppDe(pid) });
        } catch (ArgumentException) { }
        return true;
      }, IntPtr.Zero);
      return todas;
    }
    /// Pede à janela que feche, como o X: a aplicação ainda pode perguntar se é para guardar.
    public static void Fechar(IntPtr h) { PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }
    public static void Tecla(byte k) { keybd_event(k, 0, 1, UIntPtr.Zero); keybd_event(k, 0, 3, UIntPtr.Zero); }
    /// Para a Reciclagem, sem janelas.
    public static int Reciclar(string caminho) {
      var o = new Operacao { func = 3, de = caminho + "\0\0", flags = 0x0040 | 0x0010 | 0x0400 | 0x0004 };
      int r = SHFileOperation(ref o);
      return r != 0 ? r : (o.parou ? -1 : 0);
    }
  }
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IVolume {
    int a(); int b(); int c(); int d();
    int SetMasterVolumeLevelScalar(float v, ref Guid g);
    int e();
    int GetMasterVolumeLevelScalar(out float v);
    int f(); int g(); int h(); int i();
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid g);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISaida { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISaidas { int a(); int GetDefaultAudioEndpoint(int fluxo, int papel, out ISaida s); }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Saidas { }
  public static class Som {
    static IVolume Abrir() {
      ISaida s; object o; Guid id = typeof(IVolume).GUID;
      Marshal.ThrowExceptionForHR(((ISaidas)new Saidas()).GetDefaultAudioEndpoint(0, 1, out s));
      Marshal.ThrowExceptionForHR(s.Activate(ref id, 23, IntPtr.Zero, out o));
      return (IVolume)o;
    }
    public static int Ler() { float v; Marshal.ThrowExceptionForHR(Abrir().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }
    public static void Mudar(int v) {
      Guid g = Guid.Empty; var som = Abrir();
      Marshal.ThrowExceptionForHR(som.SetMasterVolumeLevelScalar(v / 100f, ref g));
      Marshal.ThrowExceptionForHR(som.SetMute(v == 0, ref g));
    }
  }
}
'@
}

function Get-JanelasDe($App) {
  Initialize-Janelas
  $processo = Get-Campo $App 'processo'
  # A página do ASTRO abre-se no mesmo navegador: fechar o navegador não a fecha.
  @([Astro.Janelas]::Listar() | Where-Object { ($_.AppId -eq $App.id -or ($processo -and $_.Processo -eq $processo)) -and $_.Titulo -notmatch '^ASTRO\b' -and $_.Titulo -ne 'Program Manager' })
}

# --- As ações -----------------------------------------------------------------

# O que só se faz depois de o ASTRO saber que correu bem: suspender e desligar cortam a ligação.
$script:Depois = $null

function Invoke-Estado {
  $lista = Read-Autorizado
  $estado = [ordered]@{
    on = $true; computer = [Environment]::MachineName
    folders = [object[]]@($lista.pastas | ForEach-Object { $_.nome })
    apps = [object[]]@($lista.aplicacoes | ForEach-Object { $_.nome })
    sites = [object[]]@($lista.sites | ForEach-Object { $_.nome })
    tasks = [object[]]@(Get-ChildItem -LiteralPath $Tarefas -Filter '*.ps1' -ErrorAction SilentlyContinue | ForEach-Object { $_.BaseName })
    free_disk_gb = [math]::Round(([IO.DriveInfo][IO.Path]::GetPathRoot($Base)).AvailableFreeSpace / 1GB)
  }
  if ($NoWindows) {
    Initialize-Janelas
    $estado.open_apps = [object[]]@($lista.aplicacoes | Where-Object { @(Get-JanelasDe $_).Count } | ForEach-Object { $_.nome })
    try { $estado.volume = [Astro.Som]::Ler() } catch { $estado.volume = $null }
    $estado.on_since = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToString('s')
  }
  $estado
}

function Invoke-Listar($P) {
  $pedido = Get-Campo $P 'path'; $procura = Get-Campo $P 'search'
  $inicios = @(if ($pedido) { Resolve-Caminho $pedido -TemDeExistir } elseif ($procura) { (Read-Autorizado).pastas | ForEach-Object { Resolve-Caminho $_.nome } })
  if (-not $inicios.Count) { return [ordered]@{ folders = [object[]]@((Read-Autorizado).pastas | ForEach-Object { $_.nome }) } }
  $achados = New-Object Collections.Generic.List[object]
  $fila = New-Object Collections.Generic.Queue[object]
  foreach ($inicio in $inicios) {
    if (-not (Test-Path -LiteralPath $inicio.Completo -PathType Container)) { throw 'Isso é um arquivo, não uma pasta.' }
    $fila.Enqueue($inicio)
  }
  $limite = [DateTime]::UtcNow.AddSeconds(15); $parcial = $false
  $querido = if ($procura) { Get-Simples $procura }
  while ($fila.Count) {
    if ([DateTime]::UtcNow -gt $limite) { $parcial = $true; break }
    $pasta = $fila.Dequeue()
    foreach ($um in @(Get-ChildItem -LiteralPath $pasta.Completo -ErrorAction SilentlyContinue)) {
      $mostrado = "$($pasta.Mostrado)/$($um.Name)"
      $ligacao = $um.LinkType -in 'SymbolicLink', 'Junction'
      if ($procura -and $um.PSIsContainer -and -not $ligacao) { $fila.Enqueue([pscustomobject]@{ Completo = $um.FullName; Mostrado = $mostrado }) }
      if ($ligacao -or ($procura -and -not (Get-Simples $um.Name).Contains($querido))) { continue }
      $achados.Add([pscustomobject]@{ Mostrado = $mostrado; Item = $um })
    }
  }
  $ordem = @($achados | Sort-Object { $_.Item.LastWriteTimeUtc } -Descending)
  [ordered]@{
    total = $ordem.Count
    partial = $parcial -or $ordem.Count -gt 100
    items = [object[]]@($ordem | Select-Object -First 100 | ForEach-Object {
        $linha = [ordered]@{ path = $_.Mostrado; modified = $_.Item.LastWriteTime.ToString('yyyy-MM-dd HH:mm') }
        if ($_.Item.PSIsContainer) { $linha.folder = $true } else { $linha.kb = [math]::Ceiling($_.Item.Length / 1KB) }
        $linha
      })
  }
}

function Invoke-Ler($P) {
  $onde = Resolve-Caminho $P.path -TemDeExistir
  Assert-Extensao $onde.Completo $LER 'ler'
  if ((Get-Item -LiteralPath $onde.Completo).Length -gt 2MB) { throw 'Esse arquivo é grande demais para ler.' }
  $bytes = [IO.File]::ReadAllBytes($onde.Completo)
  try {
    $texto = (New-Object IO.StreamReader (New-Object IO.MemoryStream (, $bytes)), (New-Object Text.UTF8Encoding $false, $true), $true).ReadToEnd()
  } catch {
    # Ficheiros antigos do Windows.
    $texto = [Text.Encoding]::GetEncoding(28591).GetString($bytes)
  }
  $cortado = $texto.Length -gt $MAX_TEXTO
  if ($cortado) { $texto = $texto.Substring(0, $MAX_TEXTO) }
  [ordered]@{ path = $onde.Mostrado; cut = $cortado; text = $texto }
}

function Open-Endereco([string]$Alvo) {
  if (-not $NoWindows) { throw 'Só no Windows.' }
  Start-Process -FilePath $Alvo | Out-Null
}

function Invoke-Abrir($P) {
  $lista = Read-Autorizado
  if ($P.target -notmatch '[\\/]') {
    $site = Find-Nome $lista.sites $P.target
    $app = Find-Nome $lista.aplicacoes $P.target
    if ($app) {
      if ($app.id -match '^steam://rungameid/\d+$') { Open-Endereco $app.id }
      elseif ($app.id -match '["\r\n]') { throw 'O registo dessa aplicação não é válido.' }
      else { Start-Process -FilePath "$env:windir\explorer.exe" -ArgumentList "`"shell:AppsFolder\$($app.id)`"" }
      return [ordered]@{ asked_to_open = $app.nome }
    }
    if ($site) {
      if ($site.endereco -notmatch '^https://[^\s"]+$') { throw 'O endereço desse site não é válido.' }
      Open-Endereco $site.endereco
      return [ordered]@{ asked_to_open = $site.nome }
    }
    if (-not (Find-Nome $lista.pastas $P.target)) { throw "$($P.target) não está na lista autorizada. Para autorizar uma aplicação: menu Iniciar, ASTRO - Autorizar aplicações." }
  }
  $onde = Resolve-Caminho $P.target -TemDeExistir
  if (Test-Path -LiteralPath $onde.Completo -PathType Leaf) { Assert-Extensao $onde.Completo $ABRIR 'abrir' }
  Open-Endereco $onde.Completo
  [ordered]@{ asked_to_open = $onde.Mostrado }
}

function Invoke-Fechar($P) {
  $app = Find-Nome (Read-Autorizado).aplicacoes $P.target
  if (-not $app) { throw "$($P.target) não está na lista autorizada." }
  if (-not (Get-Campo $app 'processo') -and $app.id -notmatch '!') { throw "Sei abrir $($app.nome), mas não reconheço a janela dele para o fechar." }
  $janelas = @(Get-JanelasDe $app)
  if (-not $janelas.Count) { throw "$($app.nome) não está aberto." }
  $janelas | ForEach-Object { [Astro.Janelas]::Fechar($_.Hwnd) }
  $limite = [DateTime]::UtcNow.AddSeconds(5)
  do { Start-Sleep -Milliseconds 300; $restam = @(Get-JanelasDe $app).Count } while ($restam -and [DateTime]::UtcNow -lt $limite)
  $feito = [ordered]@{ app = $app.nome; closed = $restam -eq 0 }
  if ($restam) { $feito.note = 'Ainda há uma janela aberta: pode estar perguntando se é para salvar.' }
  $feito
}

function Invoke-Som($P) {
  Initialize-Janelas
  $volume = Get-Campo $P 'volume'; $media = Get-Campo $P 'media'
  if ($null -ne $volume) {
    if ($volume -isnot [int] -and $volume -isnot [long] -or $volume -lt 0 -or $volume -gt 100) { throw 'O volume vai de 0 a 100.' }
    [Astro.Som]::Mudar([int]$volume)
  }
  if ($media) {
    $tecla = @{ play_pause = 0xB3; next = 0xB0; previous = 0xB1 }[$media]
    if (-not $tecla) { throw 'Não conheço esse comando de música.' }
    [Astro.Janelas]::Tecla($tecla)
  }
  [ordered]@{ volume = [Astro.Som]::Ler() }
}

function New-PastaDe([string]$Caminho) {
  $pasta = Split-Path -Parent $Caminho
  if (-not (Test-Path -LiteralPath $pasta)) { [IO.Directory]::CreateDirectory($pasta) | Out-Null }
}

function Invoke-Escrever($P) {
  $onde = Resolve-Caminho $P.path
  Assert-Extensao $onde.Completo $ESCREVER 'criar'
  if (Test-Path -LiteralPath $onde.Completo) { throw 'Já existe um arquivo com esse nome, e não o substituo.' }
  New-PastaDe $onde.Completo
  $bytes = (New-Object Text.UTF8Encoding $true).GetPreamble() + $Utf8.GetBytes(($P.content -replace "`r?`n", "`r`n"))
  # CreateNew falha se entretanto apareceu lá outro.
  $ficheiro = [IO.File]::Open($onde.Completo, [IO.FileMode]::CreateNew)
  try { $ficheiro.Write($bytes, 0, $bytes.Length) } finally { $ficheiro.Dispose() }
  [ordered]@{ created = $onde.Mostrado }
}

function Invoke-Mover($P) {
  $de = Resolve-Caminho $P.path -TemDeExistir
  $para = Resolve-Caminho $P.to
  if ($de.Raiz -or $para.Raiz) { throw 'Falta o nome do arquivo no caminho.' }
  if (Test-Path -LiteralPath $para.Completo) { throw 'Já existe algo com esse nome, e não o substituo.' }
  $pasta = Test-Path -LiteralPath $de.Completo -PathType Container
  # Mudar a extensão podia transformar um texto num programa.
  if (-not $pasta -and (Get-Extensao $de.Completo) -ne (Get-Extensao $para.Completo)) { throw 'O nome novo tem de ter a mesma extensão.' }
  if (($para.Completo + $Barra).StartsWith($de.Completo + $Barra, [StringComparison]::OrdinalIgnoreCase)) { throw 'Uma pasta não cabe dentro dela própria.' }
  New-PastaDe $para.Completo
  if ($pasta) { [IO.Directory]::Move($de.Completo, $para.Completo) } else { [IO.File]::Move($de.Completo, $para.Completo) }
  [ordered]@{ moved = $de.Mostrado; to = $para.Mostrado }
}

function Invoke-Reciclar($P) {
  $onde = Resolve-Caminho $P.path -TemDeExistir
  if ($onde.Raiz) { throw 'Não mando uma pasta autorizada inteira para a Reciclagem.' }
  if (-not $NoWindows) { throw 'Só no Windows.' }
  # Fora de um disco fixo, ou sem espaço na Reciclagem, o Windows apagaria de vez.
  if (([IO.DriveInfo][IO.Path]::GetPathRoot($onde.Completo)).DriveType -ne 'Fixed') { throw 'Nesse disco não há Reciclagem: apagaria de vez.' }
  $tamanho = (@(Get-Item -LiteralPath $onde.Completo -Force) + @(Get-ChildItem -LiteralPath $onde.Completo -Recurse -Force -ErrorAction SilentlyContinue) | Where-Object { -not $_.PSIsContainer } | Measure-Object Length -Sum).Sum
  foreach ($disco in @(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume' -ErrorAction SilentlyContinue)) {
    $cabe = $disco.GetValue('MaxCapacity')
    if ($disco.GetValue('NukeOnDelete') -eq 1 -or ($cabe -and $tamanho -gt $cabe * 1MB)) { throw 'A Reciclagem está desligada ou é pequena demais para isso: apagaria de vez.' }
  }
  Initialize-Janelas
  $erro = [Astro.Janelas]::Reciclar($onde.Completo)
  if ($erro -or (Test-Path -LiteralPath $onde.Completo)) { throw "O Windows não deixou mandar para a Reciclagem (código $erro). O arquivo pode estar aberto." }
  [ordered]@{ in_recycle_bin = $onde.Mostrado }
}

function Invoke-Tarefa($P, [scriptblock]$Continua) {
  $tarefa = @(Get-ChildItem -LiteralPath $Tarefas -Filter '*.ps1' | Where-Object { (Get-Simples $_.BaseName) -eq (Get-Simples $P.target) })
  if ($tarefa.Count -ne 1) { throw "$($P.target) não é uma tarefa autorizada." }
  $sair = [IO.Path]::GetTempFileName(); $falhas = [IO.Path]::GetTempFileName()
  $programa = (Get-Process -Id $PID).Path
  $comando = "[Console]::OutputEncoding = New-Object Text.UTF8Encoding; & '$($tarefa[0].FullName -replace "'", "''")'; if (-not `$?) { exit 1 }"
  $codigo = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($comando))
  $extra = @{}
  if ($NoWindows) { $extra.WindowStyle = 'Hidden' }
  try {
    $corre = Start-Process -FilePath $programa -ArgumentList '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $codigo -PassThru -RedirectStandardOutput $sair -RedirectStandardError $falhas @extra
    $null = $corre.Handle # Sem isto, o PowerShell 5.1 perde o código de saída.
    $limite = [DateTime]::UtcNow.AddSeconds($MAX_TAREFA_S); $parada = $null
    while (-not $corre.WaitForExit(2000)) {
      if ([DateTime]::UtcNow -gt $limite) { $parada = "passou de $MAX_TAREFA_S segundos" } elseif (-not (& $Continua)) { $parada = 'o pedido foi interrompido' }
      if ($parada) {
        if ($NoWindows) { & "$env:windir\System32\taskkill.exe" /T /F /PID $corre.Id | Out-Null } else { $corre.Kill() }
        throw "Parei a tarefa: $parada."
      }
    }
    $texto = [IO.File]::ReadAllText($sair, $Utf8).Trim()
    if ($texto.Length -gt 4000) { $texto = $texto.Substring(0, 4000) + ' [cortado]' }
    if ($corre.ExitCode -ne 0) { throw "A tarefa falhou (código $($corre.ExitCode)). $texto" }
    [ordered]@{ ran = $tarefa[0].BaseName; output = $texto }
  } finally { Remove-Item -LiteralPath $sair, $falhas -ErrorAction SilentlyContinue }
}

function Invoke-Acao([string]$Acao, $P, [scriptblock]$Continua) {
  switch -CaseSensitive ($Acao) {
    'status' { Invoke-Estado; break }
    'list' { Invoke-Listar $P; break }
    'read' { Invoke-Ler $P; break }
    'open' { Invoke-Abrir $P; break }
    'close' { Invoke-Fechar $P; break }
    'sound' { Invoke-Som $P; break }
    'lock' { Initialize-Janelas; if (-not [Astro.Janelas]::LockWorkStation()) { throw 'O Windows não bloqueou a tela.' }; [ordered]@{ locked = $true }; break }
    'write' { Invoke-Escrever $P; break }
    'move' { Invoke-Mover $P; break }
    'recycle' { Invoke-Reciclar $P; break }
    'run' { Invoke-Tarefa $P $Continua; break }
    'suspend' { Initialize-Janelas; $script:Depois = { [Astro.Janelas]::SetSuspendState($false, $false, $false) | Out-Null }; [ordered]@{ suspending = $true }; break }
    # Sem espera marcada, o Windows não força: quem tiver trabalho por guardar é avisado no ecrã.
    'restart' { $script:Depois = { & "$env:windir\System32\shutdown.exe" /r /t 0 }; [ordered]@{ restarting = $true }; break }
    'shutdown' { $script:Depois = { & "$env:windir\System32\shutdown.exe" /s /t 0 }; [ordered]@{ shutting_down = $true }; break }
    default { throw 'O agente deste PC não conhece essa ação. Pode precisar de ser atualizado.' }
  }
}

# --- A ligação ao ASTRO -------------------------------------------------------

function New-Cliente {
  $cliente = New-Object Net.Http.HttpClient
  $cliente.Timeout = [TimeSpan]::FromSeconds(45)
  $cliente
}

function Send-Pedido($Cliente, [string]$Url, $Corpo, [hashtable]$Cabecalhos) {
  $pedido = New-Object Net.Http.HttpRequestMessage ([Net.Http.HttpMethod]::Post), $Url
  foreach ($nome in $Cabecalhos.Keys) { $null = $pedido.Headers.TryAddWithoutValidation($nome, $Cabecalhos[$nome]) }
  $pedido.Content = New-Object Net.Http.ByteArrayContent (, $Utf8.GetBytes((ConvertTo-Json $Corpo -Depth 8 -Compress)))
  $resposta = $Cliente.SendAsync($pedido).GetAwaiter().GetResult()
  try {
    $texto = $Utf8.GetString($resposta.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult())
    [pscustomobject]@{ Estado = [int]$resposta.StatusCode; Corpo = $(if ($resposta.StatusCode -eq 200 -and $texto) { $texto | ConvertFrom-Json }) }
  } finally { $resposta.Dispose(); $pedido.Dispose() }
}

function Start-Agente {
  $novo = $false
  $unico = New-Object Threading.Mutex $true, "ASTRO.PC.$(($Base -replace '[^\w]', '_'))", ([ref]$novo)
  if (-not $novo) { Write-Host 'O agente já está aberto.'; return }
  $credencial = Import-Clixml -LiteralPath $Acesso
  $endereco = $credencial.UserName
  $cabecalhos = @{ Authorization = "Bearer $($credencial.GetNetworkCredential().Password)" }
  $null = Read-Autorizado
  $cliente = New-Cliente
  Write-Registo 'Agente aberto.'
  $espera = 0; $resposta = $null
  try {
    while ($true) {
      try {
        $sair = $null -ne $script:Depois
        $veio = Send-Pedido $cliente "$($endereco)pc/esperar" @{ answer = $resposta; leaving = $sair } $cabecalhos
      } catch {
        # Sem rede ou com o ASTRO a reiniciar. O resultado fica guardado e segue na próxima.
        if (-not $espera) { Write-Registo "Sem ligação ao ASTRO: $($_.Exception.GetBaseException().Message)" }
        $veio = $null
      }
      if ($null -ne $script:Depois -and ($veio -or $espera -gt 10)) {
        $fazer = $script:Depois; $script:Depois = $null
        if ($veio) { & $fazer }
      }
      if ($veio -and $veio.Estado -eq 401) { Write-Registo 'O ASTRO já não reconhece este PC. Instala outra vez.'; return }
      if (-not $veio -or $veio.Estado -notin 200, 204) {
        $espera = [math]::Min(60, [math]::Max(3, $espera * 2))
        Start-Sleep -Seconds $espera
        continue
      }
      if ($espera) { Write-Registo 'Ligação ao ASTRO de volta.' }
      $espera = 0; $resposta = $null
      if ($veio.Estado -eq 204 -or -not $veio.Corpo) { continue }
      $ordem = $veio.Corpo
      $continua = {
        try { (Send-Pedido $cliente "$($endereco)pc/continuar" @{ id = $ordem.id } $cabecalhos).Estado -eq 204 } catch { $false }
      }
      $alvo = @('path', 'to', 'target', 'search' | ForEach-Object { Get-Campo $ordem.params $_ } | Where-Object { $_ }) -join ' -> '
      try {
        $feito = @(Invoke-Acao $ordem.action $ordem.params $continua)[-1]
        $resposta = @{ id = $ordem.id; ok = $true; result = $feito }
        Write-Registo "Feito: $($ordem.action) $alvo"
      } catch {
        $script:Depois = $null
        $resposta = @{ id = $ordem.id; ok = $false; error = $_.Exception.GetBaseException().Message }
        Write-Registo "Recusado ou falhado: $($ordem.action) $alvo ($($resposta.error))"
      }
    }
  } finally { $cliente.Dispose(); $unico.ReleaseMutex(); Write-Registo 'Agente fechado.' }
}

# --- Instalar -----------------------------------------------------------------

# O nome do programa, para se saber que janelas são desta aplicação.
function Get-Processos {
  $mapa = @{}
  $consola = New-Object -ComObject WScript.Shell
  foreach ($raiz in [Environment]::GetFolderPath('StartMenu'), [Environment]::GetFolderPath('CommonStartMenu')) {
    foreach ($um in @(Get-ChildItem -LiteralPath $raiz -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue)) {
      $atalho = $consola.CreateShortcut($um.FullName)
      $exe = if ($atalho.Arguments -match '--processStart\s+"?([^"\s]+\.exe)') { $Matches[1] } else { $atalho.TargetPath }
      if ($exe -like '*.exe') { $mapa[(Get-Simples $um.BaseName)] = [IO.Path]::GetFileNameWithoutExtension($exe) }
    }
  }
  $mapa
}

function Get-Aplicacoes {
  $processos = Get-Processos
  # Consolas e ferramentas de administração não entram na escolha: abri-las seria um passo para correr comandos.
  $fora = 'powershell|terminal|linha de comandos|command prompt|git (bash|cmd|gui)|\bcmd\b|python|\bidle\b|node\.js|registo|registry|regedit|desinstal|uninstall|teamviewer|anydesk|administrat|visual studio|wsl|ubuntu|\bexecutar\b|^run$|servi[cç]os|services|agendador|scheduler|odbc|iscsi|astro'
  $ids = '\\(cmd|powershell|powershell_ise|regedit|mmc|msconfig|wscript|cscript|mshta)\.exe$|^https?:'
  foreach ($app in @(Get-StartApps | Sort-Object Name -Unique)) {
    if ($app.Name -match $fora -or $app.AppID -match $ids) { continue }
    $uma = [ordered]@{ nome = $app.Name; id = $app.AppID }
    $processo = if ($app.AppID -match '\\([^\\]+)\.exe$') { $Matches[1] } else { $processos[(Get-Simples $app.Name)] }
    if ($app.AppID -eq 'MSEdge') { $processo = 'msedge' }
    if ($app.AppID -eq 'Microsoft.Windows.Explorer') { $processo = 'explorer' }
    if ($processo -and $processo -ne 'steam' -or $app.Name -eq 'Steam') { $uma.processo = $processo }
    [pscustomobject]$uma
  }
}

$HABITUAIS = '^(brave|google chrome|microsoft edge|(mozilla )?firefox|opera.*|calculadora|calculator|calend.rio|calendar|c.mara|camera|claude|chatgpt|discord|spotify|whatsapp|telegram.*|zoom.*|microsoft teams.*|' +
  'word.*|excel.*|powerpoint.*|outlook.*|onenote.*|libreoffice.*|explorador de ficheiros|explorador de arquivos|file explorer|ferramenta de recorte|snipping tool|gravador de (som|voz)|sound recorder|' +
  'rel.gio|clock|bloco de notas|notepad|sticky notes|notas adesivas|paint|fotografias|fotos|photos|media player|vlc.*|obs studio.*|steam|xbox|epic games.*|microsoft store|defini..es|configura..es|settings|gestor de tarefas|task manager)$'

function Save-Lista($Nova) {
  $json = ConvertTo-Json $Nova -Depth 6
  [IO.File]::WriteAllText("$FicheiroLista.novo", $json, $Utf8)
  Move-Item -LiteralPath "$FicheiroLista.novo" $FicheiroLista -Force
}

function New-Lista {
  $transferencias = Join-Path $HOME 'Downloads'
  if ($NoWindows) {
    $guardado = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders').PSObject.Properties['{374DE290-123F-4565-9164-39C4925E467B}']
    if ($guardado) { $transferencias = [Environment]::ExpandEnvironmentVariables($guardado.Value) }
  }
  $pastas = @(
    @{ nome = 'Ambiente de Trabalho'; tambem = @('Desktop', 'Área de Trabalho'); caminho = [Environment]::GetFolderPath('Desktop') }
    @{ nome = 'Documentos'; tambem = @('Documents'); caminho = [Environment]::GetFolderPath('MyDocuments') }
    @{ nome = 'Transferências'; tambem = @('Downloads'); caminho = $transferencias }
    @{ nome = 'Imagens'; tambem = @('Fotos', 'Pictures'); caminho = [Environment]::GetFolderPath('MyPictures') }
    @{ nome = 'Música'; tambem = @('Músicas', 'Music'); caminho = [Environment]::GetFolderPath('MyMusic') }
    @{ nome = 'Vídeos'; tambem = @('Videos'); caminho = [Environment]::GetFolderPath('MyVideos') }
  ) | Where-Object { $_.caminho -and (Test-Path -LiteralPath $_.caminho) }
  $apps = @(if ($NoWindows) { Get-Aplicacoes | Where-Object { $_.nome -match $HABITUAIS -or $_.id -like 'steam://rungameid/*' } })
  $sites = @(
    @{ nome = 'YouTube'; endereco = 'https://www.youtube.com/' }
    @{ nome = 'Gmail'; endereco = 'https://mail.google.com/' }
    @{ nome = 'Google Calendar'; tambem = @('Google Agenda'); endereco = 'https://calendar.google.com/' }
    @{ nome = 'Google Drive'; endereco = 'https://drive.google.com/' }
    @{ nome = 'Google Maps'; endereco = 'https://www.google.com/maps' }
    @{ nome = 'WhatsApp Web'; tambem = @('WhatsApp'); endereco = 'https://web.whatsapp.com/' }
    @{ nome = 'Netflix'; endereco = 'https://www.netflix.com/' }
    @{ nome = 'Spotify Web'; tambem = @('Spotify'); endereco = 'https://open.spotify.com/' }
  )
  Save-Lista ([ordered]@{ pastas = [object[]]$pastas; aplicacoes = [object[]]$apps; sites = [object[]]$sites })
}

function New-Atalho([string]$Onde, [string]$Argumentos, [string]$Descricao) {
  $link = (New-Object -ComObject WScript.Shell).CreateShortcut($Onde)
  # Pelo conhost, a janela fica mesmo escondida: o Terminal do Windows 11 deixá-la-ia à vista.
  $link.TargetPath = "$env:windir\System32\conhost.exe"
  $link.Arguments = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $Base 'astro-pc.ps1')`" $Argumentos".Trim()
  $link.WindowStyle = 7
  $link.Description = $Descricao
  $link.Save()
}

function Stop-Agente {
  if (-not $NoWindows) { return }
  $guiao = Join-Path $Base 'astro-pc.ps1'
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($guiao) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

$MenuAutorizar = if ($NoWindows) { Join-Path ([Environment]::GetFolderPath('Programs')) 'ASTRO - Autorizar aplicações.lnk' }

if ($Instalar) {
  $url = $null
  if (-not [Uri]::TryCreate($Endereco, 'Absolute', [ref]$url) -or $url.Scheme -ne 'https' -or $Endereco -match '["\s]' -or $url.AbsolutePath -ne '/astro/') {
    throw 'O endereço tem de ser o que aparece em "sudo astro estado", parecido com https://astro.exemplo.ts.net/astro/'
  }
  [IO.Directory]::CreateDirectory($Tarefas) | Out-Null
  if ([IO.Path]::GetFullPath($PSCommandPath) -ne [IO.Path]::GetFullPath((Join-Path $Base 'astro-pc.ps1'))) {
    Copy-Item -LiteralPath $PSCommandPath (Join-Path $Base 'astro-pc.ps1') -Force
    Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'tarefas') -Filter '*.ps1' -ErrorAction SilentlyContinue | Copy-Item -Destination $Tarefas -Force
  }
  # Ao instalar por cima, as escolhas da pessoa ficam.
  if (-not (Test-Path -LiteralPath $FicheiroLista)) { New-Lista }
  $null = Read-Autorizado
  $cliente = New-Cliente
  try {
    $nome = ([Environment]::MachineName -replace '[^\w .-]', '-')
    $veio = Send-Pedido $cliente "$($Endereco)pc/registar" @{ name = $nome } @{ Origin = $url.GetLeftPart('Authority') }
  } finally { $cliente.Dispose() }
  if ($veio.Estado -eq 403) { throw 'O ASTRO recusou: este PC tem de estar ligado ao Tailscale com a conta dona do ASTRO.' }
  if ($veio.Estado -ne 200) { throw "O ASTRO não registou este PC (resposta $($veio.Estado)). Pode precisar de ser atualizado." }
  # No Windows, só esta conta neste PC consegue abrir a chave.
  New-Object Management.Automation.PSCredential $Endereco, (ConvertTo-SecureString $veio.Corpo.key -AsPlainText -Force) | Export-Clixml -LiteralPath $Acesso
  if ($SoRegistar) { Write-Host 'Registado.'; return }
  Stop-Agente
  New-Atalho $Atalho '' 'O agente do ASTRO neste PC'
  New-Atalho $MenuAutorizar '-Autorizar' 'Escolhe as aplicações que o ASTRO pode abrir'
  Start-Process -FilePath $Atalho
  Write-Host "Pronto. O ASTRO já pode agir neste PC, só com o que está em $FicheiroLista"
  return
}

if ($Autorizar) {
  $atual = Read-Autorizado
  $agora = @($atual.aplicacoes | ForEach-Object { $_.id })
  $escolha = @(Get-Aplicacoes | Select-Object @{ n = 'Autorizada'; e = { if ($agora -contains $_.id) { 'sim' } else { '' } } }, nome, id, @{ n = 'processo'; e = { Get-Campo $_ 'processo' } } |
      Sort-Object @{ e = 'Autorizada'; Descending = $true }, nome |
      Out-GridView -Title 'Escolhe as aplicações que muda de estado (Ctrl para várias): as autorizadas saem, as outras entram' -PassThru)
  if (-not $escolha.Count) { return }
  $mudam = @($escolha | ForEach-Object { $_.id })
  $ficam = @($atual.aplicacoes | Where-Object { $mudam -notcontains $_.id })
  $entram = @($escolha | Where-Object { $agora -notcontains $_.id } | ForEach-Object {
      $uma = [ordered]@{ nome = $_.nome; id = $_.id }
      if ($_.processo) { $uma.processo = $_.processo }
      [pscustomobject]$uma
    })
  $atual.aplicacoes = [object[]]@($ficam + $entram)
  Save-Lista $atual
  return
}

if ($Remover) {
  Stop-Agente
  @($Atalho, $MenuAutorizar) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | ForEach-Object { Remove-Item -LiteralPath $_ }
  if (Test-Path -LiteralPath $Acesso) { Remove-Item -LiteralPath $Acesso }
  Write-Host "Pronto: o ASTRO já não age neste PC. A lista e as tarefas ficaram em $Base"
  return
}

Start-Agente
