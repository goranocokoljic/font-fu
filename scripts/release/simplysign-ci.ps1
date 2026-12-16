# Logs in to Certum SimplySign Desktop on a GitHub-hosted Windows runner with a
# one-time code the owner reads on their phone and drops into a "mailbox": the variable
# SIMPLYSIGN_CODE_<run id>_<run attempt> of the GitHub environment "release"
# (scripts/release/give-code.ps1 does that on the owner's PC). Only this job attempt
# reads or deletes its own mailbox, so a code cannot be lost to another run, and the
# mailbox disappearing tells the helper the code was picked up. Nothing that can sign
# on its own is stored in GitHub (E64.3, ADR 0035).
#
#   -Install       download the pinned SimplySign Desktop MSI, check its hash and
#                  Asseco signature, install it silently.
#   -OpenLogin     start SimplySign Desktop until its login window shows.
#   -WaitAndLogin  wait for a 6-digit code in this attempt's mailbox, type the
#                  login and code into the login window, wait for the certificate.
#   -Logout        delete this run's mailboxes, stop SimplySign Desktop.
#
# Environment: SIMPLYSIGN_LOGIN, CERTUM_THUMBPRINT, MAILBOX_TOKEN (fine-grained token
# with Environments read/write on this repository only), optionally SIGNING_ENVIRONMENT
# (default "release"), and GitHub's GITHUB_REPOSITORY, GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT.
# The code and the login are masked and never printed.
#
# Source: scripts/SimplySign-Ci.ps1 of https://github.com/kkolodziejczak/gh-release-signing
# at commit 6875951716b5b61c365b74ca14560e1bb5a7f203 (read in full for E64.3; used in the
# owner's trial run 49652584742). Changed here, and only here:
#   - the environment is SIGNING_ENVIRONMENT (default "release"), not "code-signing";
#   - the variables are SIMPLYSIGN_LOGIN and CERTUM_THUMBPRINT, not CERTUM_EMAIL and
#     SIGNING_CERT_THUMBPRINT; the messages name this repository's helper and variable;
#   - -Logout deletes the mailboxes of this run only, so a release of another tag that
#     runs at the same time keeps its code.
#
# MIT License
#
# Copyright (c) 2026 Krzysztof Kołodziejczak
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is
# furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all
# copies or substantial portions of the Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
# IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
# FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
# AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
# LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
# OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
# SOFTWARE.
param([switch]$Install, [switch]$OpenLogin, [switch]$WaitAndLogin, [switch]$Logout)
$ErrorActionPreference = "Stop"

$MsiVersion = "9.4.5.95"
$MsiSha256 = "6309E8B46F1F4E786288E777AEF515A2C30D885165B71A21191E9941BADEBD6B"
$MsiUrl = "https://files.certum.eu/software/SimplySignDesktop/Windows/$MsiVersion/SimplySignDesktop-$MsiVersion-64-bit-en.msi"
$SimplySignExe = "C:\Program Files\Certum\SimplySign Desktop\SimplySignDesktop.exe"
$SigningEnvironment = if ($env:SIGNING_ENVIRONMENT) { $env:SIGNING_ENVIRONMENT } else { "release" }
$VariablesApi = "repos/$env:GITHUB_REPOSITORY/environments/$SigningEnvironment/variables"
$MailboxApi = "$VariablesApi/SIMPLYSIGN_CODE_$($env:GITHUB_RUN_ID)_$($env:GITHUB_RUN_ATTEMPT)"
$WaitMinutes = 10

function Add-Mask([string]$Value) { if ($Value) { Write-Host "::add-mask::$Value" } }

function Install-SimplySign {
    $Msi = Join-Path $env:RUNNER_TEMP "SimplySignDesktop.msi"
    Invoke-WebRequest -Uri $MsiUrl -OutFile $Msi -UseBasicParsing
    $Hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Msi).Hash
    if ($Hash -ne $MsiSha256) { throw "SimplySign MSI hash is $Hash, expected $MsiSha256" }
    $Signature = Get-AuthenticodeSignature -LiteralPath $Msi
    if ($Signature.Status -ne "Valid" -or $Signature.SignerCertificate.Subject -notmatch "Asseco") {
        throw "SimplySign MSI is not validly signed by Asseco ($($Signature.Status))"
    }
    $Log = Join-Path $env:RUNNER_TEMP "simplysign-install.log"
    $Process = Start-Process msiexec.exe -ArgumentList "/i `"$Msi`" /qn /norestart /l* `"$Log`"" -Wait -PassThru
    if ($Process.ExitCode -notin 0, 3010) {
        Get-Content $Log -Tail 40
        throw "msiexec failed with exit code $($Process.ExitCode)"
    }
    if (-not (Test-Path $SimplySignExe)) { throw "SimplySign Desktop missing after install" }
    Write-Host "Installed SimplySign Desktop $MsiVersion."
}

function Import-Win32 {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class SsWin32 {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
}

function Get-LoginWindow {
    Get-Process -ErrorAction SilentlyContinue |
        Where-Object { $_.ProcessName -like "*SimplySign*" -and $_.MainWindowHandle -ne 0 } |
        Select-Object -First 1
}

function Write-Windows([string]$Label) {
    Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } |
        ForEach-Object { Write-Host "[$Label] window: $($_.ProcessName) '$($_.MainWindowTitle)'" }
}

function Open-Login {
    # Close the Windows first-run screen if the image shows one; it steals focus.
    Get-Process -Name WWAHost -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    (New-Object -ComObject Shell.Application).MinimizeAll()
    # The first start launches the tray service; a later start shows the login window.
    for ($Launch = 1; $Launch -le 5 -and -not (Get-LoginWindow); $Launch++) {
        Start-Process -FilePath $SimplySignExe
        $Until = [DateTime]::UtcNow.AddSeconds(20)
        while ([DateTime]::UtcNow -lt $Until -and -not (Get-LoginWindow)) { Start-Sleep -Seconds 2 }
    }
    Write-Windows "after start"
    if (-not (Get-LoginWindow)) { throw "SimplySign Desktop did not open its login window" }
    Write-Host "SimplySign login window is open."
}

function Test-LoginFocused {
    $FocusPid = [uint32]0
    [SsWin32]::GetWindowThreadProcessId([SsWin32]::GetForegroundWindow(), [ref]$FocusPid) | Out-Null
    return (Get-Process -Id $FocusPid -ErrorAction SilentlyContinue).ProcessName -like "*SimplySign*"
}

function Set-LoginFocus {
    for ($Round = 1; $Round -le 10; $Round++) {
        $Window = Get-LoginWindow
        if (-not $Window) { throw "The SimplySign login window disappeared" }
        [SsWin32]::ShowWindow($Window.MainWindowHandle, 9) | Out-Null
        # An Alt press lets this process move another window to the foreground.
        [SsWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
        [SsWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
        [SsWin32]::SetForegroundWindow($Window.MainWindowHandle) | Out-Null
        Start-Sleep -Milliseconds 500
        if (Test-LoginFocused) { return }
    }
    Write-Windows "focus failed"
    throw "SimplySign login window never got the keyboard focus"
}

function Send-Text([string]$Text) {
    [System.Windows.Forms.SendKeys]::SendWait(($Text -replace '([+^%~(){}\[\]])', '{$1}'))
}

# Calls the mailbox API with the mailbox token. Only "not found" means an empty
# mailbox. A rejected token stops the job at once; other failures (network,
# GitHub 5xx) are retried a few times before the job stops visibly.
function Invoke-Mailbox([string[]]$GhArguments) {
    $env:GH_TOKEN = $env:MAILBOX_TOKEN
    $ErrorActionPreference = 'Continue'
    for ($Attempt = 1; $true; $Attempt++) {
        $Output = & gh @GhArguments 2>&1
        $Failed = $LASTEXITCODE -ne 0
        $global:LASTEXITCODE = 0
        $Stdout = ($Output | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) -join "`n"
        $Stderr = ($Output | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" }) -join "`n"
        if (-not $Failed) { return $Stdout.Trim() }
        if ($Stderr -match 'HTTP 404') { return $null }
        if ($Stderr -match 'HTTP 40[13]' -or $Attempt -ge 4) { throw "The SIMPLYSIGN_CODE mailbox call failed: $Stderr" }
        Start-Sleep -Seconds (2 * $Attempt)
    }
}

function Read-Mailbox { return Invoke-Mailbox @('api', $MailboxApi, '--jq', '.value') }

function Clear-Mailbox([string]$Api = $MailboxApi) { Invoke-Mailbox @('api', '-X', 'DELETE', $Api, '--silent') | Out-Null }

# Removes codes sent too late for this run's attempts. Only this run's: a release of
# another tag may be waiting on its own mailbox at the same time.
function Clear-LeftoverMailboxes {
    $Names = Invoke-Mailbox @('api', "$VariablesApi`?per_page=100", '--jq', '.variables[].name')
    foreach ($Name in @("$Names" -split "`n" | Where-Object { $_.Trim() -like "SIMPLYSIGN_CODE_$($env:GITHUB_RUN_ID)_*" })) {
        Clear-Mailbox "$VariablesApi/$($Name.Trim())"
    }
}

function Find-Certificate {
    Get-ChildItem Cert:\CurrentUser\My |
        Where-Object { $_.Thumbprint -eq $env:CERTUM_THUMBPRINT -and $_.HasPrivateKey } |
        Select-Object -First 1
}

function Invoke-WaitAndLogin {
    if (-not $env:SIMPLYSIGN_LOGIN -or -not $env:MAILBOX_TOKEN -or -not $env:CERTUM_THUMBPRINT) {
        throw "SIMPLYSIGN_LOGIN, MAILBOX_TOKEN and CERTUM_THUMBPRINT are required"
    }
    Add-Mask $env:SIMPLYSIGN_LOGIN
    Import-Win32
    Set-LoginFocus

    Write-Host "::notice title=Waiting for your SimplySign code::Run scripts/release/give-code.ps1 on your PC; it asks for the code from the SimplySign app."
    $Deadline = [DateTime]::UtcNow.AddMinutes($WaitMinutes)
    $Code = $null
    while (-not $Code -and [DateTime]::UtcNow -lt $Deadline) {
        $Value = Read-Mailbox
        if ($Value) {
            Add-Mask $Value
            # Deleting the mailbox is the helper's sign that the code was picked up.
            Clear-Mailbox
            if ($Value -match '^\d{6}$') { $Code = $Value }
            else { Write-Host "The mailbox held something that is not a 6-digit code; it was deleted. Waiting again." }
        }
        else { Start-Sleep -Seconds 2 }
    }
    if (-not $Code) { throw "No code arrived within $WaitMinutes minutes" }
    Write-Host "Code received; logging in."

    Set-LoginFocus
    [System.Windows.Forms.SendKeys]::SendWait("{END}{BACKSPACE 100}")
    Send-Text $env:SIMPLYSIGN_LOGIN
    [System.Windows.Forms.SendKeys]::SendWait("{TAB}{END}{BACKSPACE 20}")
    Send-Text $Code
    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    $Code = $null

    $Until = [DateTime]::UtcNow.AddSeconds(90)
    while ([DateTime]::UtcNow -lt $Until -and -not ($Certificate = Find-Certificate)) { Start-Sleep -Seconds 3 }
    if (-not $Certificate) {
        Write-Windows "no certificate"
        $Mounted = @(Get-ChildItem Cert:\CurrentUser\My | ForEach-Object { "$($_.Thumbprint) $($_.Subject)" })
        throw "SimplySign did not mount certificate $env:CERTUM_THUMBPRINT (mounted: $(if ($Mounted) { $Mounted -join '; ' } else { 'none' })). If another certificate is listed, set the variable CERTUM_THUMBPRINT of the $SigningEnvironment environment to its thumbprint; otherwise the code was wrong or expired: re-run the job with a new code."
    }
    Write-Host "SimplySign mounted $($Certificate.Subject), valid until $($Certificate.NotAfter.ToString('u'))."
}

function Invoke-Logout {
    Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like "*SimplySign*" } |
        Stop-Process -Force -ErrorAction SilentlyContinue
    Write-Host "SimplySign Desktop stopped."
    # Leftover codes have expired, so failing to delete them must not fail a signed release.
    if ($env:MAILBOX_TOKEN) {
        try { Clear-LeftoverMailboxes; Write-Host "Mailboxes emptied." }
        catch { Write-Host "::warning title=Mailbox cleanup failed::$($_.Exception.Message) Delete any SIMPLYSIGN_CODE_* variable of the $SigningEnvironment environment by hand." }
    }
}

if ($Install) { Install-SimplySign }
if ($OpenLogin) { Open-Login }
if ($WaitAndLogin) { Invoke-WaitAndLogin }
if ($Logout) { Invoke-Logout }
