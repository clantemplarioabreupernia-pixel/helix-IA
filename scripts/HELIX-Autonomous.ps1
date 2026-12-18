<#
.SYNOPSIS
    HELIX Autonomous Offline & PowerShell Continuation Runner (Zero Cloud Credits Required).
.DESCRIPTION
    Permite continuar desarrollando, verificando, compilando y ejecutando el sistema HELIX
    directamente desde Windows PowerShell sin depender de créditos en la nube:
      1. Verifica TypeScript y las 70 pruebas deterministas (Q16.16, Ω_TOTAL, Cube6F±, Transformer Int32, Cinema 6D, Anatomía SDF y Nano 3 Capas).
      2. Exporta el runtime nativo Go 1.22+ (Zero-GC) y obligaciones formales SMT-LIBv2 (.smt2).
      3. Arranca el servidor local HELIX (:3000) con persistencia SQLite WAL y antena aislada HELIX_OLLAMA_URL.
      4. Habilita un bucle interactivo con /api/helix/architect-chat y corroboración real GCC/Python/SMT.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\HELIX-Autonomous.ps1
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\HELIX-Autonomous.ps1 -StartServer -OpenBrowser -OllamaModel "qwen2.5:7b"
#>

[CmdletBinding()]
param(
    [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path,
    [int]$Port = 3000,
    [string]$OllamaUrl = "http://127.0.0.1:11434",
    [string]$OllamaModel = "qwen2.5:7b",
    [string]$GoExportDir = "dist-helix-go",
    [switch]$SkipChecks,
    [switch]$ExportGoRuntime,
    [switch]$StartServer,
    [switch]$OpenBrowser,
    [switch]$InteractiveLoop
)

$ErrorActionPreference = "Stop"
Set-Location $ProjectRoot

function Write-Section {
    param([string]$Title)
    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host "  $Title" -ForegroundColor Cyan
    Write-Host "============================================================" -ForegroundColor Cyan
}

function Test-CommandExists {
    param([string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function Invoke-HelixPrompt {
    param(
        [Parameter(Mandatory = $true)][string]$Prompt,
        [string]$Profile = "SEED_MASTER",
        [string]$ServerBase = "http://127.0.0.1:$Port"
    )
    $payload = @{
        message       = $Prompt
        activeProfile = $Profile
    } | ConvertTo-Json -Depth 5

    $response = Invoke-RestMethod -Uri "$ServerBase/api/helix/architect-chat" `
        -Method Post `
        -ContentType "application/json; charset=utf-8" `
        -Body ([System.Text.Encoding]::UTF8.GetBytes($payload))

    return $response
}

Write-Section "HELIX-Ω_TOTAL · Continuación Autónoma en PowerShell"
Write-Host "Directorio del proyecto : $ProjectRoot"
Write-Host "Endpoint servidor local : http://127.0.0.1:$Port"
Write-Host "Aduana Ollama local     : $OllamaUrl (modelo: $OllamaModel)"

if (-not (Test-CommandExists "node") -or -not (Test-CommandExists "npm")) {
    throw "Node.js 22+ y npm son obligatorios en el PATH para ejecutar HELIX localmente."
}

$nodeVersion = & node -v
Write-Host "Node.js detectado       : $nodeVersion" -ForegroundColor Green

if (-not (Test-Path (Join-Path $ProjectRoot "node_modules"))) {
    Write-Section "1. Instalando dependencias locales (npm ci / install)"
    & npm install
}

if (-not $SkipChecks) {
    Write-Section "2. Verificación Estática TypeScript + Suite Completa (70 Pruebas Deterministas)"
    & npm run lint
    if ($LASTEXITCODE -ne 0) { throw "Fallo de tipos TypeScript (npm run lint)." }

    & npm test
    if ($LASTEXITCODE -ne 0) { throw "Fallo en la suite determinista HELIX (npm test)." }
}

if ($ExportGoRuntime) {
    $goOut = Join-Path $ProjectRoot $GoExportDir
    Write-Section "3. Exportación Runtime Nativo Go 1.22+ (Zero-GC) y Contrato SMT-LIBv2"
    & npx tsx scripts/verify-ci.ts --export-go $goOut
    if ($LASTEXITCODE -ne 0) { throw "Fallo exportando Go + SMT2." }

    if (Test-CommandExists "z3") {
        Write-Host "Verificando contrato formal con Z3..." -ForegroundColor Yellow
        & z3 (Join-Path $goOut "formal_check.smt2")
    }
    if (Test-CommandExists "go") {
        Write-Host "Ejecutando pruebas y benchmark Zero-Alloc en Go..." -ForegroundColor Yellow
        Push-Location $goOut
        try {
            & go test -v ./...
        } finally {
            Pop-Location
        }
    }
}

# Comprobar disponibilidad de Ollama local (opcional, 100% sin créditos)
$ollamaOnline = $false
try {
    $tags = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -Method Get -TimeoutSec 2
    $ollamaOnline = $true
    $modelNames = ($tags.models | ForEach-Object { $_.name }) -join ", "
    Write-Host "Ollama local activo     : Sí ($modelNames)" -ForegroundColor Green
} catch {
    Write-Host "Ollama local activo     : No detectado (el motor autónomo SMT seguirá funcionando offline)." -ForegroundColor Yellow
}

$serverProcess = $null
$serverBase = "http://127.0.0.1:$Port"

if ($StartServer -or $InteractiveLoop) {
    $alreadyRunning = $false
    try {
        $probe = Invoke-RestMethod -Uri "$serverBase/api/helix/cube-ring" -Method Get -TimeoutSec 2
        if ($probe.ok) { $alreadyRunning = $true }
    } catch { }

    if (-not $alreadyRunning) {
        Write-Section "4. Iniciando Servidor Local HELIX en puerto $Port"
        $env:PORT = "$Port"
        if ($ollamaOnline) {
            $env:HELIX_OLLAMA_URL = $OllamaUrl
        }
        $serverProcess = Start-Process -FilePath "npx" `
            -ArgumentList "tsx", "server.ts" `
            -WorkingDirectory $ProjectRoot `
            -PassThru `
            -NoNewWindow

        $ready = $false
        for ($i = 0; $i -lt 30; $i++) {
            Start-Sleep -Milliseconds 500
            try {
                $ring = Invoke-RestMethod -Uri "$serverBase/api/helix/cube-ring" -Method Get -TimeoutSec 2
                if ($ring.ok) {
                    $ready = $true
                    Write-Host "Servidor HELIX listo    : $($ring.totalNodes) celdas Cube6F (±) cargadas en anillo SQLite." -ForegroundColor Green
                    break
                }
            } catch { }
        }
        if (-not $ready) {
            throw "El servidor local no respondió a tiempo en $serverBase."
        }
    } else {
        Write-Host "Servidor HELIX ya estaba activo en $serverBase." -ForegroundColor Green
    }

    if ($OpenBrowser) {
        Start-Process $serverBase | Out-Null
    }
}

if ($InteractiveLoop) {
    Write-Section "5. Consola Interactiva HELIX (Escribe 'salir' para terminar)"
    Write-Host "Perfiles disponibles: SEED_MASTER | AUDIO_DSP | GAME_RENDER_3D | EMBEDDED_CONTROL" -ForegroundColor Gray
    Write-Host "Tip: '/perfil AUDIO_DSP' cambia el perfil, '/export' genera Go+SMT2, '/corroborar <texto>' ejecuta GCC+Python+SMT." -ForegroundColor Gray

    $activeProfile = "SEED_MASTER"
    while ($true) {
        $userLine = Read-Host "`nHELIX [$activeProfile]>"
        if ([string]::IsNullOrWhiteSpace($userLine)) { continue }
        if ($userLine -in @("salir", "exit", "quit")) { break }

        if ($userLine.StartsWith("/perfil ")) {
            $activeProfile = $userLine.Substring(8).Trim().ToUpperInvariant()
            Write-Host "Perfil actualizado a: $activeProfile" -ForegroundColor Cyan
            continue
        }
        if ($userLine -eq "/export") {
            $goOut = Join-Path $ProjectRoot $GoExportDir
            & npx tsx scripts/verify-ci.ts --export-go $goOut
            continue
        }
        if ($userLine.StartsWith("/corroborar ")) {
            $desc = $userLine.Substring(12).Trim()
            $cPayload = @{ message = $desc; activeProfile = $activeProfile } | ConvertTo-Json
            $cRes = Invoke-RestMethod -Uri "$serverBase/api/helix/corroborate" -Method Post -ContentType "application/json; charset=utf-8" -Body ([System.Text.Encoding]::UTF8.GetBytes($cPayload))
            Write-Host "SMT=$($cRes.smtProofStatus) | GCC=$($cRes.c99ParityOk) | Python=$($cRes.pythonParityOk) | Digest=$($cRes.certificationDigestHex)" -ForegroundColor Green
            continue
        }

        try {
            $res = Invoke-HelixPrompt -Prompt $userLine -Profile $activeProfile -ServerBase $serverBase
            Write-Host "`n--- Respuesta ($($res.sourceEngine)) | SMT: $($res.smtStatus) | Tipo: $($res.intent) ---" -ForegroundColor Cyan
            Write-Host $res.replyText
            if ($res.recommendedProfile) {
                Write-Host "Perfil recomendado : $($res.recommendedProfile)" -ForegroundColor Green
            }
            if ($res.pedagogicalFormula) {
                Write-Host "Fórmula Ω_TOTAL    : $($res.pedagogicalFormula)" -ForegroundColor Yellow
            }
            if ($res.extractedPrimes) {
                Write-Host "Primos P₃₃ activos : [$($res.extractedPrimes -join ', ')]" -ForegroundColor Magenta
            }
        } catch {
            Write-Host "Error consultando $serverBase : $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

Write-Host "`nListo. Comandos útiles para continuar en cualquier momento sin créditos:" -ForegroundColor Cyan
Write-Host "  1) Modo estudio completo (Web + Consola + Ollama): powershell -ExecutionPolicy Bypass -File .\scripts\HELIX-Autonomous.ps1 -StartServer -OpenBrowser -InteractiveLoop"
Write-Host "  2) Solo compilar y exportar runtime nativo Go + Z3: powershell -ExecutionPolicy Bypass -File .\scripts\HELIX-Autonomous.ps1 -ExportGoRuntime"
Write-Host "  3) Compilar bundle web de producción             : npm run build"
