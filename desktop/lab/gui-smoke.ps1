<#
.SYNOPSIS
    GUI 冒烟：起壳 → 连 WebView2 远程调试口 → 等就绪 → 页面内同源打接口 → 关窗 → 断言无残留。
.DESCRIPTION
    服务端冒烟用 Invoke-WebRequest 打后端，绕过了 WebView2；这里看的是浏览器网络层。
    失败时把 node 输出与 sidecar 日志尾部写进 ::error 注解（CI 日志未登录拿不到，注解公开可读）。
    退出码：0 通过；1 冒烟失败；2 包不完整。
.PARAMETER PkgDir
    解压后的包目录（含 syntopica-shell.exe / syntopica-server.exe / frontend / pgsql）。
.PARAMETER RepoRoot
    仓库根（找 desktop/lab/cdp-smoke.mjs）。
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PkgDir,
    [Parameter(Mandatory)][string]$RepoRoot,
    [int]$Port = 9333,
    [int]$WaitSec = 240,
    [string]$ApiPath = '/api/feeds'
)
$ErrorActionPreference = 'Stop'
$pkg = (Resolve-Path -LiteralPath $PkgDir).Path
$repo = (Resolve-Path -LiteralPath $RepoRoot).Path
$shellExe = Join-Path $pkg 'syntopica-shell.exe'
$script = Join-Path $repo 'desktop\lab\cdp-smoke.mjs'
foreach ($f in @($shellExe, (Join-Path $pkg 'syntopica-server.exe'), $script)) {
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "缺少 $f" }
}

function Report([string]$msg) {
    $detail = $msg -replace "`r?`n", ' '
    if ($detail.Length -gt 1800) { $detail = $detail.Substring(0, 1800) }
    Write-Output "::error title=GUI 冒烟失败::$detail"
}

# 环境信息：WebView2 运行时是否登记、是否交互会话（窗口需要桌面会话）
$keys = @(
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
)
$rt = @(foreach ($k in $keys) { if (Test-Path $k) { (Get-ItemProperty $k).pv } }) | Select-Object -Unique
$envInfo = "WebView2=$($rt -join ',') 会话=$((Get-Process -Id $PID).SessionId) 交互=$([Environment]::UserInteractive)"
Write-Output "::notice title=GUI 冒烟环境::$envInfo"

$dataDir = Join-Path $env:RUNNER_TEMP "gui-data-$Port"
if (Test-Path -LiteralPath $dataDir) { Remove-Item -LiteralPath $dataDir -Recurse -Force }
$env:SYNTOPICA_DATA_DIR = $dataDir
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"
$nodeOut = Join-Path $env:RUNNER_TEMP "gui-node-$Port.log"

$shellOut = Join-Path $env:RUNNER_TEMP "gui-shell-$Port.out.log"
$shellErr = Join-Path $env:RUNNER_TEMP "gui-shell-$Port.err.log"
$shell = Start-Process -FilePath $shellExe -ArgumentList '--local' -WorkingDirectory $pkg -PassThru `
    -RedirectStandardOutput $shellOut -RedirectStandardError $shellErr
Push-Location $repo
try {
    & node $script $Port $WaitSec $ApiPath 2>&1 | Tee-Object -FilePath $nodeOut | ForEach-Object { Write-Output "  $_" }
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
$nodeTail = if (Test-Path -LiteralPath $nodeOut) { (Get-Content -LiteralPath $nodeOut -Tail 40) -join ' | ' } else { '(无输出)' }
$log = Get-ChildItem (Join-Path $dataDir 'logs') -Filter 'sidecar-*.log' -ErrorAction Ignore | Select-Object -First 1
$logTail = if ($log) { (Get-Content -LiteralPath $log.FullName -Tail 15) -join ' | ' } else { '(无 sidecar 日志)' }

if ($code -ne 0) {
    # 失败现场先留证再杀：WebView2 浏览器进程起没起、带不带调试口参数、端口有没有在听、服务端在不在
    $wv = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -ErrorAction Ignore)
    $wvArgs = ($wv | ForEach-Object { $_.CommandLine } | Select-Object -First 1)
    $wvInfo = if ($wv.Count -eq 0) { '无 msedgewebview2 进程' } else {
        $dbg = if ($wvArgs -match '--remote-debugging-port=(\d+)') { $Matches[1] } else { '未带调试口参数' }
        "$($wv.Count) 个 msedgewebview2，调试口参数=$dbg，父进程=$(($wv | ForEach-Object { $_.ParentProcessId } | Select-Object -Unique) -join ',')"
    }
    $listen = @(netstat -ano | Select-String ":$Port\s" | ForEach-Object { $_.Line.Trim() })
    $server = @(Get-Process -Name 'syntopica-server' -ErrorAction Ignore).Count
    $alive = -not $shell.HasExited
    if ($alive) { Stop-Process -Id $shell.Id -Force }
    $exit = if ($alive) { '被我杀(卡住)' } else { $shell.ExitCode }
    Write-Output "现场: 壳=$exit | $wvInfo | 监听=$($listen -join ';') | 服务端进程=$server"
    Report "node 退出码 $code，壳=$exit | 现场: $wvInfo | 端口监听=$($listen -join ';') | 服务端进程=$server | 壳stdout=[$outTail] | 壳stderr=[$errTail] | node尾=[$nodeTail] | sidecar尾=[$logTail]"
    exit 1
}
if ($false) {
    $errTail = if (Test-Path -LiteralPath $shellErr) { ((Get-Content -LiteralPath $shellErr -Tail 12) -join ' | ') } else { '' }
    $outTail = if (Test-Path -LiteralPath $shellOut) { ((Get-Content -LiteralPath $shellOut -Tail 8) -join ' | ') } else { '' }
    Report "node 退出码 $code，壳退出码 $exit | 壳stdout=[$outTail] | 壳stderr=[$errTail] | node尾=[$nodeTail] | sidecar尾=[$logTail]"
    exit 1
}
$outTail = ''; $errTail = 

# 优雅关窗走壳自己的关停序列（POST /admin/shutdown → 等退出）；强杀兜底
if (-not $shell.CloseMainWindow()) { Write-Output 'CloseMainWindow 返回 false（没有主窗口句柄）' }
if (-not $shell.WaitForExit(60000)) {
    Stop-Process -Id $shell.Id -Force
    Report "关窗后壳 60s 没退出 | node尾=[$nodeTail] | sidecar尾=[$logTail]"
    exit 1
}
$left = @(Get-CimInstance Win32_Process -Filter "Name='syntopica-server.exe'" -ErrorAction Ignore)
if ($left.Count -gt 0) {
    $left | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Report "关窗后残留服务端 $($left.Count) 个 | sidecar尾=[$logTail]"
    exit 1
}
Write-Output "::notice title=GUI 冒烟通过::真窗口里同源 fetch 正常、关窗无残留 | $envInfo"
exit 0
