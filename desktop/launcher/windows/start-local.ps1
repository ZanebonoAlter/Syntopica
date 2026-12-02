<#
.SYNOPSIS
    启动 Syntopica 桌面版（本地模式）。双击 start.cmd 即可。
.DESCRIPTION
    检查包内文件并启动壳。sidecar 自行管理包内数据库，不需要输入地址；完整功能（可写、有调度器）。
    退出码：0 = 检查通过或启动脚本完成；3 = 包不完整。
    start.cmd 找不到本脚本时返回 2。
.PARAMETER Check
    只检查并打印启动计划，不启动（CI 自检用）。
.PARAMETER SkipDbProbe
    兼容旧命令行，也可写 -NoDbProbe；接受但忽略。
.PARAMETER DbHost
    与旧的 -DbPort、-DbUser、-DbPassword、-DbName 一样，接受但忽略。
#>
[CmdletBinding()]
param(
    [switch]$Check,
    [Alias('NoDbProbe')]
    [switch]$SkipDbProbe,
    [string]$DbHost,
    [int]$DbPort,
    [string]$DbUser,
    [string]$DbPassword,
    [string]$DbName
)

$root = $PSScriptRoot
$shellExe = Join-Path $root 'syntopica-shell.exe'
$serverExe = Join-Path $root 'syntopica-server.exe'

function Pause-BeforeExit {
    if (-not $Check -and $Host.Name -eq 'ConsoleHost' -and -not [Console]::IsInputRedirected) {
        Write-Host ''
        Read-Host '按回车键关闭窗口' | Out-Null
    }
}

Write-Host 'Syntopica 桌面版（本地模式）' -ForegroundColor Cyan
Write-Host ''

$needed = @(
    'syntopica-shell.exe'
    'syntopica-server.exe'
    'configs\config.yaml'
    'frontend\index.html'
    'pgsql\bin\postgres.exe'
    'pgsql\bin\initdb.exe'
    'pgsql\bin\pg_ctl.exe'
    'pgsql\share\extension\vector.control'
)
$missing = @($needed | Where-Object {
    -not (Test-Path -LiteralPath (Join-Path $root $_) -PathType Leaf)
})
if ($missing.Count -gt 0) {
    Write-Host ('包不完整，缺少：' + ($missing -join '、') + '。请完整解压到同一个目录。') -ForegroundColor Red
    Pause-BeforeExit
    exit 3
}

Write-Host '启动计划：' -ForegroundColor Cyan
Write-Host "  壳        $shellExe --local"
Write-Host "  服务端    $serverExe（工作目录 $root）"
Write-Host '  模式      完整功能（包内库，可写）'
if ($Check) {
    Write-Host '检查通过（-Check：没有启动）。'
    exit 0
}

$env:SYNTOPICA_SIDECAR_BIN = $serverExe
$env:SYNTOPICA_SIDECAR_CWD = $root
# 桌面包就是完整客户端：包内库可写、调度器照常跑。只读模式是 S0 对着线上库快照演示时的遗留，
# 这里显式清掉，免得用户环境里恰好有 DEMO_READ_ONLY=1 把桌面版变成只读。
Remove-Item Env:DEMO_READ_ONLY -ErrorAction Ignore
# 用户没显式指定就用包内库：开发机上常见的 DATABASE_DSN 不会把桌面版悄悄带到外部库去。
if (-not $env:DATABASE_MODE) { $env:DATABASE_MODE = 'embedded' }

Write-Host ''
Write-Host '启动中……首次启动会初始化本地数据库，请稍候。关掉应用窗口即可退出。' -ForegroundColor Cyan
$process = Start-Process -FilePath $shellExe -ArgumentList '--local' -NoNewWindow -PassThru -ErrorAction Stop
# Start-Process -Wait 会等整棵进程树，壳被强杀时反而不能及时清理 sidecar。
$process.WaitForExit()

# 只清理此次壳拉起的同包 sidecar；重复启动时不能误杀正在运行的实例。
$leftover = @(Get-CimInstance -ClassName Win32_Process `
    -Filter "Name = 'syntopica-server.exe' AND ParentProcessId = $($process.Id)" |
    Where-Object { $_.ExecutablePath -ieq $serverExe })
foreach ($server in $leftover) {
    Write-Warning "壳已退出，正在清理残留服务端（PID $($server.ProcessId)）。"
    Stop-Process -Id $server.ProcessId -Force
}
if ($process.ExitCode -ne 0) {
    Write-Host ("壳的退出码：" + $process.ExitCode) -ForegroundColor Yellow
    Pause-BeforeExit
}
exit 0
