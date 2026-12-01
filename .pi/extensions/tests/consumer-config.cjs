// 只探测本仓 .pi/project.json；不拾取父目录配置。
// absent 不是跳过信号：调用方必须使用同形夹具跑完同一组断言。
const fs = require('node:fs');
const path = require('node:path');

function findConsumerConfig() {
	const repoRoot = path.resolve(__dirname, '../../..');
	const file = path.join(repoRoot, '.pi', 'project.json');
	if (!fs.existsSync(file)) return { state: 'absent', repoRoot: null, file: null, raw: null };
	return { state: 'present', repoRoot, file, raw: fs.readFileSync(file, 'utf8') };
}

module.exports = { findConsumerConfig };
