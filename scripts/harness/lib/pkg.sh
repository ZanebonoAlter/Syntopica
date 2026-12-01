#!/usr/bin/env bash
# 解析 pi-harness 包目录（consume-harness-package）。
# 优先级：$PI_HARNESS_PKG → ~/.pi/agent/settings.json 的 packages 条目 → ~/software/pi-harness。
_pi_harness_error() {
	printf 'pi-harness: %s。请设置 PI_HARNESS_PKG 指向已安装包，或运行 pi install <包目录> 后重试。\n' "$1" >&2
}

_pi_harness_from_settings() {
	local settings="$HOME/.pi/agent/settings.json" base="$HOME/.pi/agent" fallback="$HOME/software/pi-harness"
	[ -f "$settings" ] || return 0
	if ! command -v node >/dev/null 2>&1; then
		printf 'pi-harness: 无法读取 %s（node 不在 PATH），将尝试本地兜底目录 %s。版本不一致请设置 PI_HARNESS_PKG。\n' "$settings" "$fallback" >&2
		return 0
	fi
	node -e '
const fs = require("node:fs");
const path = require("node:path");
const [settings, base, fallback] = process.argv.slice(1);
let data;
try {
  data = JSON.parse(fs.readFileSync(settings, "utf8"));
} catch (error) {
  console.error(`pi-harness: 无法解析 ${settings}，将尝试本地兜底目录 ${fallback}。版本不一致请设置 PI_HARNESS_PKG。`);
  process.exit(0);
}
const packages = Array.isArray(data?.packages) ? data.packages : [];
let nonLocalSource = "";
for (const entry of packages) {
  const source = typeof entry === "string" ? entry : entry && entry.source;
  if (typeof source !== "string" || source.length === 0) continue;
  if (/^(git|npm):/i.test(source)) {
    if (!nonLocalSource && /(?:[:/])pi-harness(?:\.git)?(?:[@/#]|$)/.test(source)) nonLocalSource = source;
    continue;
  }
  const abs = path.isAbsolute(source) ? source : path.resolve(base, source);
  try {
    if (!fs.statSync(abs).isDirectory()) continue;
    if (path.basename(abs) !== "pi-harness") {
      const manifest = JSON.parse(fs.readFileSync(path.join(abs, "package.json"), "utf8"));
      if (manifest?.name !== "pi-harness") continue;
    }
    console.log(abs);
    process.exit(0);
  } catch {}
}
if (nonLocalSource) {
  console.error(`pi-harness: settings.json 的 source 是 ${JSON.stringify(nonLocalSource)}，转发桩无法定位安装目录；将改用 ${fallback}。版本不一致请设置 PI_HARNESS_PKG。`);
}
' -- "$settings" "$base" "$fallback"
}

pi_harness_pkg() {
	if [ "${PI_HARNESS_PKG+x}" = x ]; then
		[ -d "$PI_HARNESS_PKG" ] || {
			_pi_harness_error "PI_HARNESS_PKG 不是目录：${PI_HARNESS_PKG:-<空>}"
			return 1
		}
		printf '%s\n' "$PI_HARNESS_PKG"
		return 0
	fi

	local p="" fallback="$HOME/software/pi-harness"
	p="$(_pi_harness_from_settings)" || return 1
	if [ -n "$p" ] && [ -d "$p" ]; then
		printf '%s\n' "$p"
		return 0
	fi
	[ -d "$fallback" ] || {
		_pi_harness_error "兜底目录不存在：$fallback"
		return 1
	}
	printf '%s\n' "$fallback"
}
