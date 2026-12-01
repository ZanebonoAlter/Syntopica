#!/usr/bin/env bash
# 解析 pi-harness 包目录（consume-harness-package）。
# 优先级：$PI_HARNESS_PKG → ~/.pi/agent/settings.json 的 packages 条目 → ~/software/pi-harness。
# repo 内的 scripts/harness/<name>.sh 只是转发桩（实现全在包里），文档里的命令因此仍然可用。
pi_harness_pkg() {
  if [ -n "${PI_HARNESS_PKG:-}" ] && [ -d "${PI_HARNESS_PKG:-}" ]; then printf '%s' "$PI_HARNESS_PKG"; return 0; fi
  local p=""
  if [ -f "$HOME/.pi/agent/settings.json" ] && command -v node >/dev/null 2>&1; then
    p=$(node -e '
const fs=require("fs"),path=require("path");
const base=process.env.HOME+"/.pi/agent", f=base+"/settings.json";
let d={}; try { d=JSON.parse(fs.readFileSync(f,"utf8")); } catch {}
for (const x of (d.packages||[])) {
  const s = typeof x === "string" ? x : x && x.source;
  if (typeof s !== "string") continue;
  if (!/pi-harness\/?$/.test(s.replace(/\/+$/,""))) continue;
  const abs = path.isAbsolute(s) ? s : path.resolve(base, s);
  try { if (fs.statSync(abs).isDirectory()) { console.log(abs); break; } } catch {}
}' 2>/dev/null)
  fi
  [ -n "$p" ] && [ -d "$p" ] || p="$HOME/software/pi-harness"
  printf '%s' "$p"
}
