#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$BaseUrl = 'https://datosform.bagnerlg.workers.dev',
    [string]$From = '2026-12-07',
    [string]$To = '2026-12-11',
    [string]$CompareFrom = '2026-12-02',
    [string]$CompareTo = '2026-12-06',
    [string]$OutputPath = '.\CREDIZAS_ZASCONTROL_V2320_VERIFICACION.json',
    [switch]$CheckSeparateEndpoints
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$base = [Uri]$BaseUrl
if (-not $base.IsAbsoluteUri -or $base.Scheme -ne 'https' -or $base.UserInfo -or $base.Query -or $base.Fragment -or $base.AbsolutePath.TrimEnd('/') -notin @('', '/api/v1')) {
    throw 'BaseUrl debe ser HTTPS y contener solo el host o /api/v1.'
}
$root = $base.GetLeftPart([UriPartial]::Authority) + '/api/v1'
$token = $env:CREDIZAS_API_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
    $secure = Read-Host 'Token Bearer de CrediZas (ZASCONTROL)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
}
if ($token -notmatch '^[a-fA-F0-9]{64}$') { throw 'Token invalido: se esperan 64 caracteres hexadecimales.' }
$headers = @{ Authorization = 'Bearer ' + $token; Accept = 'application/json' }
$script:partial = $false
function Assert-Equal($Actual, $Expected, [string]$Label) {
    if ($Actual -ne $Expected) { throw ('Conciliacion fallida: {0} (observado={1}, esperado={2})' -f $Label,$Actual,$Expected) }
}
function Get-Report([string]$Path, [hashtable]$Query) {
    $parts = @($Query.Keys | Sort-Object | ForEach-Object { [Uri]::EscapeDataString([string]$_) + '=' + [Uri]::EscapeDataString([string]$Query[$_]) })
    $url = $root + $Path
    if ($parts.Count -gt 0) { $url += '?' + ($parts -join '&') }
    # No automatic retries; caller can retry once later, observing Cloudflare quotas.
    Invoke-RestMethod -Uri $url -Method Get -Headers $headers -TimeoutSec 120 -MaximumRedirection 0 -ErrorAction Stop
}
function Get-SameSnapshot([string]$Path, [hashtable]$Query, [string]$SnapshotId) {
    $copy = @{}; foreach ($k in $Query.Keys) { $copy[$k] = $Query[$k] }
    if ($SnapshotId) { $copy['snapshot_id'] = $SnapshotId }
    try { return Get-Report $Path $copy }
    catch {
        # A different Worker instance may not own the in-memory snapshot. Do not pretend it is the same capture.
        $response = $_.Exception.Response
        if ($null -eq $response -or [int]$response.StatusCode -ne 409) { throw }
        Write-Warning 'Snapshot no disponible en esta instancia. Se realizara una captura independiente; no es conciliable como la misma fotografia.'
        return Get-Report $Path $Query
    }
}
function Test-Amounts($Block, [bool]$Partial, [string]$Label) {
    $mapping = @{ monto_solicitado='ingresadas'; monto_rechazado='rechazadas_total'; monto_autorizado='banco_registrado'; monto_autorizado_finalizado='finalizados' }
    foreach ($k in $mapping.Keys) {
        $v = $Block.amounts.PSObject.Properties[$k].Value
        $n = $Block.counts.PSObject.Properties[$mapping[$k]].Value
        Assert-Equal ([long]$v.known_count + [long]$v.unknown_count) ([long]$n) "$Label / $k cobertura"
        if ($Partial -or $v.unknown_count -gt 0) { if ($null -ne $v.value) { throw "$Label / $k debe ser null cuando el total es desconocido." } }
        elseif ($null -eq $v.value -or [decimal]$v.value -ne [decimal]$v.known_sum) { throw "$Label / $k monto inconsistente." }
    }
}
function Test-GroupTotals($Totals, $Rows, [string]$Label) {
    foreach ($prop in $Totals.counts.PSObject.Properties) {
        [long]$sum = 0
        foreach ($row in @($Rows)) { $sum += [long]$row.counts.PSObject.Properties[$prop.Name].Value }
        Assert-Equal $sum ([long]$prop.Value) "$Label / $($prop.Name)"
    }
}
function Test-Cohorts($Block, [bool]$Partial, [string]$Label) {
    Test-GroupTotals $Block.totals $Block.rows "$Label cohortes"
    Test-Amounts $Block.totals $Partial "$Label cohortes"
    $n = [long]$Block.totals.counts.ingresadas
    Assert-Equal ([long]$Block.totals.rates.denominator) $n "$Label denominador"
    if ($Block.totals.counts.rechazadas_total -gt $n) { throw "$Label rechazadas exceden ingresos de cohorte." }
    $actual = $Block.totals.rates.rejection_current_pct
    if ($Partial -or $n -eq 0) { if ($null -ne $actual) { throw "$Label tasa debe ser null." } }
    else {
        $expected = [Math]::Round(100.0 * $Block.totals.counts.rechazadas_total / $n, 2, [MidpointRounding]::AwayFromZero)
        Assert-Equal ([decimal]$actual) ([decimal]$expected) "$Label tasa rechazo"
    }
}
function Test-Daily($Report, [string]$Label) {
    Assert-Equal $Report.ok $true "$Label ok"
    Assert-Equal $Report.timezone 'America/Guatemala' "$Label zona horaria"
    Assert-Equal $Report.basis 'event_date' "$Label base actividad"
    $p = [bool]$Report.quality.partial
    if ($p) { $script:partial = $true; Write-Warning "$Label PARCIAL: $($Report.quality.scan_reason). No usar como total definitivo." }
    Test-GroupTotals $Report.totals $Report.range_rows "$Label actividad (unicos de rango)"
    Test-Amounts $Report.totals $p "$Label actividad"
    Test-Cohorts $Report.cohorts $p $Label
    $r = $Report.reconciliation
    Assert-Equal $r.activity_rejected $Report.totals.counts.rechazadas_total "$Label actividad rechazada"
    Assert-Equal $r.cohort_current_rejected $Report.cohorts.totals.counts.rechazadas_total "$Label cohorte rechazada"
    Assert-Equal ($r.both + $r.activity_only) $r.activity_rejected "$Label interseccion actividad"
    Assert-Equal ($r.both + $r.cohort_only) $r.cohort_current_rejected "$Label interseccion cohorte"
    Assert-Equal ($r.activity_only - $r.cohort_only) $r.difference "$Label diferencia"
    Assert-Equal ($r.activity_only_other_ingress + $r.activity_only_unknown_ingress + $r.activity_only_not_currently_rejected) $r.activity_only "$Label causas actividad"
    [long]$ra = 0; [long]$rc = 0
    foreach ($row in @($r.rows)) { $ra += [long]$row.activity_rejected; $rc += [long]$row.cohort_current_rejected }
    Assert-Equal $ra $r.activity_rejected "$Label departamentos/asesores actividad"
    Assert-Equal $rc $r.cohort_current_rejected "$Label departamentos/asesores cohorte"
    $jsonText = $Report | ConvertTo-Json -Depth 100 -Compress
    if ($jsonText -match '"(numero_dpi|dpi|nit|telefono|numero_celular|pin_hash|authorization_number|ocr_text|datos_basicos|stage3_documents|case_id|bank_approval_image|sha256)"\s*:') { throw "$Label contiene un campo privado no permitido." }
    Write-Host ("{0}: actividad={1}; cohorte vigente={2}; ambos={3}; solo actividad={4}; solo cohorte={5}; diferencia={6}" -f $Label,$r.activity_rejected,$r.cohort_current_rejected,$r.both,$r.activity_only,$r.cohort_only,$r.difference)
}
try {
    $qa = @{from=$From;to=$To}; $qb = @{from=$CompareFrom;to=$CompareTo}
    $a = Get-Report '/zascontrol/daily-results' $qa
    Test-Daily $a "A $From a $To"
    $b = Get-SameSnapshot '/zascontrol/daily-results' $qb $a.snapshot.id
    Test-Daily $b "B $CompareFrom a $CompareTo"
    if ($a.snapshot.id -ne $b.snapshot.id) { Write-Warning 'A y B tienen capturas distintas. Ver as_of; la comparacion no es una fotografia atomica.' }
    $catalog = $null; $cohorts = $null
    if ($CheckSeparateEndpoints) {
        $catalog = Get-SameSnapshot '/zascontrol/catalogs' @{} $a.snapshot.id
        if (-not $catalog.quality.catalog_complete) { Write-Warning 'Directorio gerencial incompleto.'; $script:partial = $true }
        $cohorts = Get-SameSnapshot '/zascontrol/cohorts' $qa $a.snapshot.id
        Assert-Equal $cohorts.basis 'first_submission_date_current_snapshot' 'base cohortes'
        Test-Cohorts $cohorts ([bool]$cohorts.quality.partial) 'Recurso cohorts'
        if ($cohorts.quality.partial -or $catalog.quality.partial) { $script:partial = $true }
        if ($cohorts.snapshot.id -eq $a.snapshot.id) {
            foreach ($prop in $a.cohorts.totals.counts.PSObject.Properties) { Assert-Equal $cohorts.totals.counts.PSObject.Properties[$prop.Name].Value $prop.Value "cohorts misma captura / $($prop.Name)" }
        }
    }
    if ($From -eq '2026-12-07' -and $To -eq '2026-12-11' -and $CompareFrom -eq '2026-12-02' -and $CompareTo -eq '2026-12-06') {
        Write-Host 'Referencia reportada originalmente: A 16/7; B 7/13. Puede cambiar por nuevas acciones, correcciones o calidad historica; no se fuerza igualdad.'
    }
    $result = [ordered]@{ verified_at = [DateTime]::UtcNow.ToString('o'); partial = $script:partial; period_a = $a; period_b = $b; catalogs = $catalog; cohorts = $cohorts }
    $result | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $OutputPath -Encoding UTF8
    Write-Host ('JSON agregado guardado en: ' + (Resolve-Path -LiteralPath $OutputPath).Path)
    if ($script:partial) { Write-Warning 'Validacion estructural correcta, pero resultados parciales.'; exit 2 }
    Write-Host 'Validacion estructural y conciliacion interna correctas. Revisar alertas de fechas y montos desconocidos.'
}
finally { $headers.Clear(); $token = $null }
