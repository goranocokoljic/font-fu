# The owner's side of Windows release signing (E64.3, ADR 0035). Run it on your own PC,
# in its own window, after you push a release tag and approve the run's "release"
# environment. It follows the job installer-windows of the newest release.yml run, beeps
# when the job waits, asks for the 6-digit code from the SimplySign app on your phone,
# and puts it where the job reads it: the variable SIMPLYSIGN_CODE_<run id>_<attempt>
# of the "release" environment (scripts/release/simplysign-ci.ps1 reads and deletes it).
# A code the job does not take within 30 seconds is taken back.
#
#   pwsh scripts/release/give-code.ps1 [-Repo <owner/name>] [-RunId <id>]
#
# It needs the GitHub CLI logged in as an account that may write the environment's
# variables. Made from give-code.ps1 of the owner's trial (font-fu-signing-trial).
param([string]$Repo = '', [string]$RunId = '')
$ErrorActionPreference = 'Stop'

$Environment = 'release'
$Workflow = 'release.yml'
$JobName = 'installer-windows'
# The step simplysign-ci.ps1 -WaitAndLogin runs in; release.yml names it so.
$WaitStep = 'Waiting for your SimplySign code'

if (-not $Repo) { $Repo = gh repo view --json nameWithOwner -q .nameWithOwner }
if (-not $Repo) { throw 'Run this in the repository folder, or pass -Repo <owner/name>.' }

if ($RunId) {
    $run = gh run view $RunId -R $Repo --json databaseId,attempt,status | ConvertFrom-Json
} else {
    $run = gh run list -R $Repo --workflow $Workflow --limit 1 --json databaseId,attempt,status | ConvertFrom-Json | Select-Object -First 1
}
if (-not $run) { throw "No run of $Workflow was found in $Repo." }
if ($run.status -eq 'completed') { throw "The run $($run.databaseId) is already finished. Re-run its failed jobs first (gh run rerun $($run.databaseId) --failed -R $Repo)." }
$id = $run.databaseId
$attempt = $run.attempt
$name = "SIMPLYSIGN_CODE_${id}_${attempt}"
Write-Host "Run $id, attempt $attempt. I wait until $JobName asks for the code. Approve the '$Environment' environment in the run if you have not yet."

function Get-State {
    $jobs = gh api "repos/$Repo/actions/runs/$id/attempts/$attempt/jobs?per_page=100" | ConvertFrom-Json
    $job = $jobs.jobs | Where-Object { $_.name -eq $JobName } | Select-Object -First 1
    $step = $job.steps | Where-Object { $_.name -like "*$WaitStep*" } | Select-Object -First 1
    [pscustomobject]@{ Job = $job.status; Conclusion = $job.conclusion; Step = $step.status
        Now = ($job.steps | Where-Object { $_.status -eq 'in_progress' } | Select-Object -First 1).name }
}

function Test-Mailbox {
    gh api "repos/$Repo/environments/$Environment/variables/$name" --silent 2>$null
    return $LASTEXITCODE -eq 0
}

$last = ''
while ($true) {
    $s = Get-State
    if ($s.Job -eq 'completed') { throw "$JobName ended before it asked for the code: $($s.Conclusion). Look at the run: gh run view $id -R $Repo --log-failed" }
    if ($s.Step -eq 'in_progress') { break }
    $now = if ($s.Now) { $s.Now } elseif ($s.Job) { $s.Job } else { 'not started' }
    if ($now -ne $last) { Write-Host "  now: $now"; $last = $now }
    Start-Sleep -Seconds 5
}

$sent = $false
while (-not $sent) {
    [console]::Beep(880, 400)
    $code = (Read-Host 'The job waits. Type the 6 digits from the SimplySign app (a fresh code), then Enter') -replace '\s', ''
    if ($code -notmatch '^\d{6}$') { Write-Host 'That is not 6 digits. Try again.'; continue }
    gh variable set $name --env $Environment -R $Repo --body $code | Out-Null
    $code = $null
    $until = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $until -and (Test-Mailbox)) { Start-Sleep -Seconds 2 }
    if (Test-Mailbox) {
        gh variable delete $name --env $Environment -R $Repo | Out-Null
        Write-Host 'The job did not take the code in 30 seconds. I removed it. Give a fresh one.'
    } else { $sent = $true }
}
Write-Host 'The job took the code. It logs in, builds and signs now (about 30 minutes).'

while ($true) {
    $s = Get-State
    if ($s.Job -eq 'completed') { break }
    if ($s.Now -and $s.Now -ne $last) { Write-Host "  now: $($s.Now)"; $last = $s.Now }
    Start-Sleep -Seconds 10
}
Write-Host ''
Write-Host "RESULT of ${JobName}: $($s.Conclusion)" -ForegroundColor $(if ($s.Conclusion -eq 'success') { 'Green' } else { 'Red' })
if ($s.Conclusion -ne 'success') {
    Write-Host "A wrong or late code fails this job only. Re-run it: gh run rerun $id --failed -R $Repo, then run this script again."
}
