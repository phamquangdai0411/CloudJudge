# Read-only monitor. Closing this window stops only its local Get-Content job.
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'CloudJudge Monitor'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$repo = 'F:\cloud\CloudJudge'
$statePath = Join-Path $repo 'audit\logs\research-resume\state.json'
$logPath = Join-Path $repo 'audit\logs\research-resume\matrix.log'
$previousLogPath = Join-Path $repo 'audit\logs\research-background\20261208T075106Z-efd550cd\official-matrix.log'
$progressPath = Join-Path $repo 'audit\logs\research-matrix\progress.json'
$countsPath = Join-Path $repo 'audit\logs\research-resume\monitor-counts.json'
$countsJob = Start-Job -ArgumentList $repo -ScriptBlock {
    param($monitorRoot)
    while ($true) {
        & 'C:\Espressif\tools\python\python.exe' -X utf8 (Join-Path $monitorRoot 'audit\monitor_submission_counts.py') | Out-Null
        Start-Sleep -Seconds 15
    }
}
$tailJob = Start-Job -ArgumentList $logPath -ScriptBlock {
    param($actualLog)
    while (!(Test-Path -LiteralPath $actualLog -PathType Leaf)) { Start-Sleep -Seconds 2 }
    Get-Content -LiteralPath $actualLog -Encoding UTF8 -Tail 30 -Wait | ForEach-Object {
        try {
            $record = $_ | ConvertFrom-Json -ErrorAction Stop
            if ($record.run_id) {
                'LOG {0} | {1}/{2} repeat={3} | received={4}, terminal={5}, passed={6} | UTC {7}' -f $record.run_id,$record.mode,$record.profile,$record.repeat,$record.db_submissions,$record.db_terminal,$record.passed,$record.finished_at
            } else { $_ }
        } catch { $_ }
    }
}
$recent = @()
try {
    while ($true) {
        $incoming = @(Receive-Job -Job $tailJob -ErrorAction SilentlyContinue)
        $recent = @($recent + $incoming | Select-Object -Last 30)
        try {
            $state = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
            $progress = Get-Content -LiteralPath $progressPath -Raw -Encoding UTF8 | ConvertFrom-Json
            $existingLogs = @($previousLogPath,$logPath | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
            $receipts = @(Get-Content -LiteralPath $existingLogs -Encoding UTF8 | ForEach-Object {
                try { $r = $_ | ConvertFrom-Json -ErrorAction Stop; if ($r.run_id -and !$r.pilot -and $null -ne $r.passed) { $r } } catch {}
            })
            $complete = @($receipts | Group-Object run_id | ForEach-Object { $_.Group[-1] })
            $passed = @($complete | Where-Object passed -EQ $true)
            $received = ($complete | Measure-Object db_submissions -Sum).Sum
            $terminal = ($complete | Measure-Object db_terminal -Sum).Sum
            $runFolder = Join-Path $repo ('audit\logs\research-matrix\' + $progress.run_id)
            $conditionsPath = Join-Path $runFolder 'conditions.json'
            $conditions = $null
            if (Test-Path -LiteralPath $conditionsPath) { $conditions = Get-Content -LiteralPath $conditionsPath -Raw -Encoding UTF8 | ConvertFrom-Json }
            $repeat = if ($conditions) { $conditions.repeat } elseif ($progress.run_id -match '-(\d+)-[a-f0-9]{6}$') { $Matches[1] } else { '?' }
            $stage = 'Preparation / baseline'
            if ($progress.phase -notlike '*idle*' -and $null -ne $progress.elapsed_seconds) {
                if (!$progress.container_terminal_confirmed -and $progress.elapsed_seconds -lt 600) {
                    $stage = 'Submitting (estimated from elapsed; includes client setup)'
                } elseif (!$progress.container_terminal_confirmed -or $progress.sample.pending -gt 0 -or $progress.sample.inflight -gt 0) {
                    $stage = 'Drain / waiting for final results'
                } elseif ($progress.sample.worker_desired -gt 1 -or $progress.sample.worker_ready -gt 1) {
                    $stage = 'Scale-down'
                } else { $stage = 'Scale-down complete / required stable-window confirmation' }
            }
            if ($state.status -eq 'recovering') { $stage='Lab recovery / preflight; previous progress is stale, no new load yet' }
            $controller = if ($state.controller_pid) { Get-Process -Id $state.controller_pid -ErrorAction SilentlyContinue } else { $null }
            $wrapper = Get-Process -Id $state.pid -ErrorAction SilentlyContinue
            $matrixElapsed = [DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($state.phase_started_at)
            Clear-Host
            Write-Host 'CloudJudge Monitor -- READ ONLY' -ForegroundColor Cyan
            Write-Host ('Completed receipts: {0}/30 | passed: {1} | pipeline: {2}' -f $complete.Count,$passed.Count,$state.status)
            $liveCounts = $null
            if (Test-Path -LiteralPath $countsPath) { $liveCounts = Get-Content -LiteralPath $countsPath -Raw -Encoding UTF8 | ConvertFrom-Json }
            if ($liveCounts.available -and $liveCounts.run_id -eq $progress.run_id) {
                $age = ([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($liveCounts.observed_at)).TotalSeconds
                Write-Host ('LUOT HIEN TAI: DA NOP {0}/300 ({1:N0}%) | DA CHAM {2}/300 ({3:N0}%)' -f $liveCounts.submitted,(100*$liveCounts.submitted/300),$liveCounts.terminal,(100*$liveCounts.terminal/300)) -ForegroundColor Green
                Write-Host ('Con phai nop: {0} | Da nop nhung chua cham xong: {1} | DB queued/running: {2}/{3} | cap nhat {4:N0}s truoc' -f (300-$liveCounts.submitted),($liveCounts.submitted-$liveCounts.terminal),$liveCounts.queued,$liveCounts.running,$age)
                if ($liveCounts.terminal -eq 300) { Write-Host 'DA CHAM 300/300 -- dang cho scale-down, cua so on dinh va doi soat; chua tinh la luot dat.' -ForegroundColor Yellow }
                if ($age -gt 35) { Write-Host 'So dem dang cu; cho lan doc thanh cong tiep theo, khong suy ra pipeline dung.' -ForegroundColor Yellow }
            } else { Write-Host 'LUOT HIEN TAI: dang lay so DA NOP / DA CHAM tu DB (chi doc, moi15s)...' -ForegroundColor Green }
            Write-Host ('Wrapper PID {0} alive={1} | Controller PID {2} alive={3}' -f $state.pid,[bool]$wrapper,$state.controller_pid,[bool]$controller)
            Write-Host ('Current: {0} | mode={1}, profile={2}, repeat={3}, seed={4}' -f $progress.run_id,$progress.mode,$progress.profile,$repeat,$conditions.seed)
            Write-Host ('Stage: {0}' -f $stage)
            Write-Host ('Elapsed: matrix {0:hh\:mm\:ss} | current controller sample {1}s' -f $matrixElapsed,$progress.elapsed_seconds)
            Write-Host ('Latest sample UTC: {0}; queue={1}, inflight={2}; worker desired/Ready={3}/{4}; backend={5}/{6}' -f $progress.sample.time_utc,$progress.sample.pending,$progress.sample.inflight,$progress.sample.worker_desired,$progress.sample.worker_ready,$progress.sample.backend_desired,$progress.sample.backend_ready)
            Write-Host ('Submissions in completed receipts (both sessions): received={0}, terminal={1}.' -f $received,$terminal)
            Write-Host 'Live counts: one READ ONLY DB aggregate every15s, SQL timeout1s. No load, restart, or configuration changes.'
            Write-Host ('Following: {0}' -f $logPath)
            Write-Host 'Get-Content -Tail 30 -Wait (UTF8); summary lines below. Refresh every 5s.'
            Write-Host 'Stop this monitor: Ctrl+C or close this window. The detached pipeline is unaffected.' -ForegroundColor Yellow
            Write-Host ''
            $recent | ForEach-Object { Write-Host $_ }
        } catch { Write-Host ('Read temporarily unavailable: ' + $_.Exception.GetType().Name) -ForegroundColor Yellow }
        Start-Sleep -Seconds 5
    }
} finally {
    Stop-Job -Job $countsJob -ErrorAction SilentlyContinue
    Remove-Job -Job $countsJob -Force -ErrorAction SilentlyContinue
    Stop-Job -Job $tailJob -ErrorAction SilentlyContinue
    Remove-Job -Job $tailJob -Force -ErrorAction SilentlyContinue
}
