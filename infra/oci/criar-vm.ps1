<#
Tenta criar a VM "astro" na OCI até haver vaga e para assim que ela existir.
Corre no Windows PowerShell 5.1. As instruções estão em infra/oci/criar-vm-automatico.md.

Os valores da máquina são fixos: 2 OCPU, 12 GB e 50 GB, dentro do Always Free.
#>
[CmdletBinding()]
param(
    # A Oracle não publica um limite de pedidos por minuto. Menos de um minuto não é aceite.
    [ValidateRange(60, 3600)][int]$IntervaloSegundos = 180
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$Perfil = 'ASTRO'
$NomeVm = 'astro'
$NomeRede = 'astro-vcn'
$NomeSubRede = 'public subnet-astro-vcn'
$Shape = 'VM.Standard.A1.Flex'
$EsperaMaxima = 1800

$Casa = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
$ChavePublica = Join-Path (Join-Path $Casa '.ssh') 'astro_oci.pub'
$ConfigOci = Join-Path (Join-Path $Casa '.oci') 'config'
$Registo = Join-Path $Casa 'astro-criar-vm.log'

function Write-Linha([string]$Texto, [string]$Cor = 'Gray') {
    $linha = '[{0:HH:mm:ss}] {1}' -f (Get-Date), $Texto
    Write-Host $linha -ForegroundColor $Cor
    Add-Content -LiteralPath $Registo -Value ('{0:yyyy-MM-dd} {1}' -f (Get-Date), $linha) -Encoding UTF8
}

function Stop-Script([string]$Mensagem) {
    throw (New-Object System.OperationCanceledException $Mensagem)
}

function ConvertTo-Argumento([string]$Valor) {
    if ($Valor -notmatch '[\s"]') { return $Valor }
    '"' + ($Valor -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}

# Corre o OCI CLI sem o PowerShell 5.1 alterar as aspas nem a saída de erro.
function Invoke-Oci([string[]]$Argumentos, [int]$LimiteSegundos = 180) {
    $todos = @('--profile', $Perfil, '--no-retry', '--read-timeout', '120') + $Argumentos
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $script:Oci
    $info.Arguments = ($todos | ForEach-Object { ConvertTo-Argumento $_ }) -join ' '
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $processo = [System.Diagnostics.Process]::Start($info)
    try {
        $saida = $processo.StandardOutput.ReadToEndAsync()
        $erro = $processo.StandardError.ReadToEndAsync()
        if (-not $processo.WaitForExit($LimiteSegundos * 1000)) {
            $processo.Kill()
            return @{ Ok = $false; Dados = $null; Estado = 0; Codigo = 'SemResposta'; Mensagem = 'O comando não respondeu a tempo.' }
        }
        $processo.WaitForExit()
        $texto = $saida.Result
        $textoErro = $erro.Result
        if ($processo.ExitCode -eq 0) {
            $dados = $null
            # O CLI não escreve nada quando a lista está vazia.
            if ($texto.Trim()) { $dados = ($texto | ConvertFrom-Json).data }
            return @{ Ok = $true; Dados = $dados; Estado = 200; Codigo = ''; Mensagem = '' }
        }
        $estado = 0; $codigo = ''; $mensagem = $textoErro.Trim()
        if ($textoErro -match '"status":\s*(\d+)') { $estado = [int]$Matches[1] }
        if ($textoErro -match '"code":\s*"([^"]+)"') { $codigo = $Matches[1] }
        if ($textoErro -match '"message":\s*"((?:[^"\\]|\\.)*)"') { $mensagem = $Matches[1] }
        return @{ Ok = $false; Dados = $null; Estado = $estado; Codigo = $codigo; Mensagem = $mensagem }
    } finally {
        $processo.Dispose()
    }
}

# SemVaga, Limite (demasiados pedidos), Passageiro (rede ou serviço) ou Definitivo.
function Get-TipoErro($Resposta) {
    if ($Resposta.Mensagem -match 'out of (host )?capacity') { return 'SemVaga' }
    if ($Resposta.Estado -eq 429 -or $Resposta.Codigo -eq 'TooManyRequests') { return 'Limite' }
    if ($Resposta.Estado -ge 500 -or $Resposta.Codigo -eq 'SemResposta') { return 'Passageiro' }
    if ($Resposta.Estado -eq 0 -and $Resposta.Mensagem -match 'timed? ?out|connection|resolve|getaddrinfo|RequestException|EndpointConnection|SSL') { return 'Passageiro' }
    'Definitivo'
}

function Get-Explicacao($Resposta) {
    $detalhe = "Resposta da Oracle: $($Resposta.Estado) $($Resposta.Codigo) $($Resposta.Mensagem)"
    if ($Resposta.Estado -eq 401) { return "A Oracle não aceitou a ligação à conta. Confirma que a hora do PC está certa e repete o passo 2 das instruções. $detalhe" }
    if ($Resposta.Codigo -match 'LimitExceeded|QuotaExceeded') { return "A conta atingiu o limite de máquinas. Não faças Upgrade. $detalhe" }
    "Não vale a pena repetir este erro. $detalhe"
}

# Para as leituras do arranque: ou há resposta, ou o script para com a explicação.
function Get-Oci([string[]]$Argumentos) {
    $resposta = Invoke-Oci $Argumentos
    if (-not $resposta.Ok) {
        if ((Get-TipoErro $resposta) -eq 'Definitivo') { Stop-Script (Get-Explicacao $resposta) }
        Stop-Script "Não consegui falar com a Oracle. Verifica a Internet e corre o script outra vez. $($resposta.Mensagem)"
    }
    @($resposta.Dados | Where-Object { $null -ne $_ })
}

function Select-VmExistente($Instancias) {
    @($Instancias | Where-Object {
        $null -ne $_ -and
        $_.'lifecycle-state' -notin @('TERMINATED', 'TERMINATING') -and
        ($_.'display-name' -eq $NomeVm -or $_.shape -like '*.A1.*')
    }) | Select-Object -First 1
}

function Show-Vm($Vm) {
    $limite = (Get-Date).AddMinutes(10)
    $estado = $Vm.'lifecycle-state'
    while ($estado -in @('PROVISIONING', 'STARTING') -and (Get-Date) -lt $limite) {
        Start-Sleep -Seconds 15
        $resposta = Invoke-Oci @('compute', 'instance', 'get', '--instance-id', $Vm.id)
        if ($resposta.Ok) { $estado = $resposta.Dados.'lifecycle-state' }
    }
    if ($estado -in @('TERMINATED', 'TERMINATING')) { return $false }

    $ip = $null
    $resposta = Invoke-Oci @('compute', 'instance', 'list-vnics', '--instance-id', $Vm.id)
    if ($resposta.Ok) {
        $ip = @($resposta.Dados | Where-Object { $null -ne $_ } | ForEach-Object { $_.'public-ip' } | Where-Object { $_ }) | Select-Object -First 1
    }
    Write-Linha "A VM '$($Vm.'display-name')' existe. Estado: $estado. Não vou criar outra." 'Green'
    if ($ip) { Write-Linha "IP público: $ip" 'Green' }
    else { Write-Linha 'O IP público ainda não aparece. Vê-o na consola da Oracle, em Compute > Instances.' 'Yellow' }
    Write-Linha 'Volta às instruções e segue o passo 5.' 'Green'
    $true
}

function Wait-Proxima([int]$Segundos, [string]$Motivo) {
    $total = $Segundos + (Get-Random -Minimum 0 -Maximum 31)
    Write-Linha ('{0} Próxima tentativa às {1:HH:mm:ss}.' -f $Motivo, (Get-Date).AddSeconds($total))
    Start-Sleep -Seconds $total
}

# Impede a suspensão automática enquanto o script corre. Fechar a tampa ainda suspende.
function Set-PcAcordado([bool]$Ativo) {
    if ($env:OS -ne 'Windows_NT') { return }
    if (-not ('Astro.Energia' -as [type])) {
        Add-Type -Namespace Astro -Name Energia -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
    }
    $valor = if ($Ativo) { [uint32]2147483649 } else { [uint32]2147483648 }
    [void][Astro.Energia]::SetThreadExecutionState($valor)
}

$mutex = New-Object System.Threading.Mutex($false, 'AstroCriarVm')
$temMutex = $false
$codigoSaida = 1
try {
    try { $temMutex = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $temMutex = $true }
    if (-not $temMutex) { Stop-Script 'O script já está a correr noutra janela. Usa só uma.' }

    $comando = Get-Command oci -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $comando) { Stop-Script 'O programa da Oracle (oci) não foi encontrado. Faz o passo 1, fecha o PowerShell e abre-o de novo.' }
    $script:Oci = $comando.Path

    if (-not (Test-Path -LiteralPath $ChavePublica)) { Stop-Script "Falta a chave pública: $ChavePublica" }
    if ((Get-Content -LiteralPath $ChavePublica -Raw) -notmatch '^(ssh-ed25519|ssh-rsa) \S+') { Stop-Script "O ficheiro $ChavePublica não é uma chave pública SSH." }

    $conta = @{}
    if (Test-Path -LiteralPath $ConfigOci) {
        $seccao = ''
        foreach ($linha in Get-Content -LiteralPath $ConfigOci) {
            if ($linha -match '^\s*\[(.+)\]\s*$') { $seccao = $Matches[1] }
            elseif ($seccao -eq $Perfil -and $linha -match '^\s*(tenancy|region)\s*=\s*(\S+)') { $conta[$Matches[1]] = $Matches[2] }
        }
    }
    if (-not ($conta.ContainsKey('tenancy') -and $conta.ContainsKey('region'))) { Stop-Script 'A ligação à conta da Oracle ainda não está feita. Faz o passo 2 das instruções.' }
    $compartimento = $conta['tenancy']

    Set-PcAcordado $true
    Write-Linha 'A verificar a conta, a rede e a imagem...'

    $principal = Get-Oci @('iam', 'region-subscription', 'list') | Where-Object { $_.'is-home-region' } | Select-Object -First 1
    if (-not $principal) { Stop-Script 'Não consegui confirmar a região principal da conta.' }
    if ($principal.'region-name' -ne $conta['region']) {
        Stop-Script "A região configurada ($($conta['region'])) não é a principal ($($principal.'region-name')). Fora dela a máquina é paga."
    }

    $rede = @(Get-Oci @('network', 'vcn', 'list', '--compartment-id', $compartimento, '--display-name', $NomeRede, '--lifecycle-state', 'AVAILABLE', '--all'))
    if ($rede.Count -ne 1) { Stop-Script "Esperava uma rede '$NomeRede' e encontrei $($rede.Count)." }
    $subRede = @(Get-Oci @('network', 'subnet', 'list', '--compartment-id', $compartimento, '--vcn-id', $rede[0].id, '--display-name', $NomeSubRede, '--lifecycle-state', 'AVAILABLE', '--all'))
    if ($subRede.Count -ne 1) { Stop-Script "Esperava uma sub-rede '$NomeSubRede' e encontrei $($subRede.Count)." }
    if ($subRede[0].'prohibit-public-ip-on-vnic') { Stop-Script "A sub-rede '$NomeSubRede' não permite IP público." }

    $imagem = Get-Oci @('compute', 'image', 'list', '--compartment-id', $compartimento, '--operating-system', 'Canonical Ubuntu',
        '--operating-system-version', '24.04', '--shape', $Shape, '--lifecycle-state', 'AVAILABLE', '--sort-by', 'TIMECREATED', '--sort-order', 'DESC', '--all') |
        Where-Object { $_.'display-name' -like 'Canonical-Ubuntu-24.04-aarch64-*' } | Select-Object -First 1
    if (-not $imagem) { Stop-Script 'Não encontrei a imagem Ubuntu 24.04 para ARM (aarch64).' }

    $zonas = @(Get-Oci @('iam', 'availability-domain', 'list', '--compartment-id', $compartimento) | ForEach-Object { $_.name } | Sort-Object)
    if ($zonas.Count -eq 0) { Stop-Script 'Não encontrei Availability Domains.' }

    Write-Linha "Tudo certo: $($conta['region']), $($imagem.'display-name'), 2 OCPU, 12 GB, 50 GB."
    Write-Linha 'Deixa esta janela aberta. Para parar, carrega em Ctrl+C.'

    $tentativa = 0
    $esperaLimite = 0
    while ($true) {
        # Confirmar sempre antes de criar: uma resposta perdida pode ter criado a VM.
        $lista = Invoke-Oci @('compute', 'instance', 'list', '--compartment-id', $compartimento, '--all')
        if ($lista.Ok) {
            $vm = Select-VmExistente $lista.Dados
            if ($vm -and (Show-Vm $vm)) { $codigoSaida = 0; break }
            if ($vm) { Wait-Proxima $IntervaloSegundos 'A Oracle anulou a VM que estava a criar.'; continue }

            $zona = $zonas[$tentativa % $zonas.Count]
            $tentativa++
            $nomeZona = if ($zona -match 'AD-\d+$') { $Matches[0] } else { $zona }
            $resposta = Invoke-Oci @('compute', 'instance', 'launch', '--compartment-id', $compartimento, '--availability-domain', $zona,
                '--display-name', $NomeVm, '--shape', $Shape, '--shape-config', '{"ocpus":2,"memoryInGBs":12}',
                '--image-id', $imagem.id, '--boot-volume-size-in-gbs', '50', '--subnet-id', $subRede[0].id,
                '--assign-public-ip', 'true', '--ssh-authorized-keys-file', $ChavePublica)
            if ($resposta.Ok) {
                Write-Linha "Tentativa $tentativa, ${nomeZona}: a Oracle aceitou. A VM está a arrancar." 'Green'
                # Seguir a VM pelo identificador devolvido: a lista pode demorar a mostrá-la.
                if (Show-Vm $resposta.Dados) { $codigoSaida = 0; break }
                Wait-Proxima $IntervaloSegundos 'A Oracle anulou a VM que estava a criar.'
                continue
            }
            $motivo = "Tentativa $tentativa, ${nomeZona}:"
        } else {
            $resposta = $lista
            $motivo = 'Verificação das máquinas existentes:'
        }

        switch (Get-TipoErro $resposta) {
            'SemVaga' { $esperaLimite = 0; Wait-Proxima $IntervaloSegundos "$motivo sem vaga." }
            'Limite' {
                $esperaLimite = [Math]::Min([Math]::Max($esperaLimite * 2, 600), $EsperaMaxima)
                Wait-Proxima ([Math]::Max($esperaLimite, $IntervaloSegundos)) "$motivo a Oracle pediu para abrandar."
            }
            'Passageiro' { Wait-Proxima $IntervaloSegundos "$motivo falha passageira da rede ou da Oracle." }
            default { Stop-Script (Get-Explicacao $resposta) }
        }
    }
} catch [System.OperationCanceledException] {
    Write-Linha "PAROU: $($_.Exception.Message)" 'Red'
} catch {
    Write-Linha "PAROU por um erro inesperado: $($_.Exception.Message)" 'Red'
} finally {
    Set-PcAcordado $false
    if ($temMutex) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
exit $codigoSaida
