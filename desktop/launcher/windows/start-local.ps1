<#
.SYNOPSIS
    Syntopica 桌面版（本地模式，S0 冒烟包）一键启动。
.DESCRIPTION
    检查包是否完整 → 探测数据库端口 → 设好环境变量 → 启动壳。
    双击 start.cmd 即可；第一次会问一次数据库所在机器的地址，记在脚本旁的
    local.settings.json，之后不再问。
.PARAMETER DbHost
    数据库所在机器的 IP 或主机名。优先级：本参数 > 环境变量 SYNTOPICA_DB_HOST >
    local.settings.json 里保存的值 > 首次运行时询问。
.PARAMETER Check
    只检查并打印启动计划，不启动（CI 自检用）。
.PARAMETER SkipDbProbe
    跳过数据库端口探测。
.EXAMPLE
    .\start.cmd
    双击等价；首次输入一次数据库地址。
.EXAMPLE
    .\start-local.ps1 -DbHost 192.168.1.10 -DbPort 5433
    指定地址（会记住）。
#>
[CmdletBinding()]
param(
    [string]$DbHost,
    [int]$DbPort = 5432,
    [string]$DbUser = 'postgres',
    [string]$DbPassword = 'postgres',
    [string]$DbName = 'syntopica',
    [switch]$Check,
    [switch]$SkipDbProbe
)

$root = $PSScriptRoot
$shellExe = Join-Path $root 'syntopica-shell.exe'
$serverExe = Join-Path $root 'syntopica-server.exe'
$settingsPath = Join-Path $root 'local.settings.json'

function Pause-BeforeExit {
    # 双击启动时窗口随脚本结束自动关闭，出错信息会一闪而过：先停一下让人看清。
    if (-not $Check -and $Host.Name -eq 'ConsoleHost' -and -not [Console]::IsInputRedirected) {
        Write-Host ''
        Read-Host '按回车键关闭窗口' | Out-Null
    }
}

function Stop-With([string]$Message, [int]$Code) {
    Write-Host ''
    Write-Host "启动失败：$Message" -ForegroundColor Red
    Pause-BeforeExit
    exit $Code
}

Write-Host 'Syntopica 桌面版（本地模式）' -ForegroundColor Cyan
Write-Host ''

# 1. 包要完整，且脚本和这些文件放在一起。
$needed = [ordered]@{
    'syntopica-shell.exe（壳）'       = 'syntopica-shell.exe'
    'syntopica-server.exe（服务端）'  = 'syntopica-server.exe'
    'configs\config.yaml（默认配置）' = 'configs\config.yaml'
    'frontend\index.html（页面）'     = 'frontend\index.html'
}
$missing = @()
foreach ($label in $needed.Keys) {
    if (-not (Test-Path (Join-Path $root $needed[$label]))) { $missing += $needed[$label] }
}
if ($missing.Count -gt 0) {
    Stop-With ('包不完整，缺少：' + ($missing -join '、') + '。请把压缩包完整解压到同一个目录，本脚本要和这些文件放在一起。') 3
}

# 2. 数据库地址：参数 > 环境变量 > 上次保存 > 首次询问。
if (-not $DbHost) { $DbHost = $env:SYNTOPICA_DB_HOST }
if (-not $DbHost -and (Test-Path $settingsPath)) {
    try {
        $saved = Get-Content -Raw -Encoding UTF8 $settingsPath | ConvertFrom-Json
        $DbHost = [string]$saved.DbHost
        if ($saved.DbPort) { $DbPort = [int]$saved.DbPort }
    } catch {
        Write-Warning 'local.settings.json 读不出来，忽略它。'
    }
}
if (-not $DbHost) {
    if ($Check -or [Console]::IsInputRedirected) {
        Stop-With '没有指定数据库地址：加参数 -DbHost <IP>（或设环境变量 SYNTOPICA_DB_HOST）。' 2
    }
    $DbHost = ([string](Read-Host '请输入数据库所在机器的 IP（例如运行 Syntopica 服务端的那台机器）')).Trim()
    if (-not $DbHost) { Stop-With '没有输入地址。' 2 }
}
if ($DbHost -notmatch '^[A-Za-z0-9.\-]+$') { Stop-With "数据库地址看着不对：$DbHost" 2 }

if (-not $Check) {
    try {
        @{ DbHost = $DbHost; DbPort = $DbPort } | ConvertTo-Json | Set-Content -Encoding UTF8 $settingsPath
    } catch {
        Write-Warning "地址没记住（$settingsPath 写不进去），下次还要再输一遍。"
    }
}

# 3. 数据库端口要连得上：连不上时壳只会停在失败页，不如在这里说清楚。
if (-not $SkipDbProbe) {
    Write-Host "探测数据库 ${DbHost}:$DbPort ..." -NoNewline
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $connecting = $client.ConnectAsync($DbHost, $DbPort)
        if (-not $connecting.Wait(3000)) {
            Stop-With "3 秒内没有响应。确认那台机器开着、PostgreSQL 在跑，且 $DbPort 端口没被防火墙拦。" 4
        }
    } catch {
        # 取最里层的原因（套话「One or more errors occurred」是外层包装，不是原因）。
        $reason = $_.Exception.GetBaseException()
        Stop-With ("连不上（" + $reason.Message + "）。确认那台机器开着、PostgreSQL 在跑，且 $DbPort 端口没被防火墙拦。") 4
    } finally {
        $client.Close()
    }
    Write-Host ' 通。' -ForegroundColor Green
}

# 4. 壳靠这几个环境变量找服务端；只读模式 = 不起调度器、界面里不能写，
#    这样和服务器上那个实例共用同一个库也不会两边抢着跑任务。
$env:SYNTOPICA_SIDECAR_BIN = $serverExe
$env:SYNTOPICA_SIDECAR_CWD = $root
$env:DEMO_READ_ONLY = '1'
$env:DATABASE_DSN = "host=$DbHost port=$DbPort user=$DbUser password=$DbPassword dbname=$DbName sslmode=disable"

Write-Host ''
Write-Host '启动计划：' -ForegroundColor Cyan
Write-Host "  壳        $shellExe --local"
Write-Host "  服务端    $serverExe（工作目录 $root）"
Write-Host "  数据库    ${DbHost}:$DbPort  库 $DbName  用户 $DbUser"
Write-Host '  模式      只读（不起调度器，界面里不能写）'
if ($Check) {
    Write-Host '检查通过（-Check：没有启动）。'
    exit 0
}

# 5. 启动。debug 版的壳带控制台，和服务端日志一起打在这个窗口里。
Write-Host ''
Write-Host '启动中……出窗口要几十秒（数据库在另一台机器上），请等。关掉窗口即可退出。' -ForegroundColor Cyan
$process = Start-Process -FilePath $shellExe -ArgumentList '--local' -NoNewWindow -PassThru -Wait

# 6. 收尾：正常关窗时服务端已经自己退出；壳被强杀时会留下它，这里顺手清掉。
$leftover = @(Get-Process -Name 'syntopica-server' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and ($_.Path -ieq $serverExe) })
if ($leftover.Count -gt 0) {
    Write-Warning ("窗口关了，但服务端还剩 " + $leftover.Count + " 个进程没退（壳被强制结束时的已知情况），现在替你结束它。")
    $leftover | Stop-Process -Force
}
if ($process.ExitCode -ne 0) {
    Write-Host ("壳的退出码：" + $process.ExitCode) -ForegroundColor Yellow
}
Pause-BeforeExit
exit 0
