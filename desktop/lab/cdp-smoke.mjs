#!/usr/bin/env node
// GUI 冒烟：壳用 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=N 起来后，连到
// WebView2 的应用页面（CDP），收集浏览器网络层失败（net::ERR_*，这是人工看 DevTools 才能看到的
// 那一层）与 console error，等 /health 到 200，再在页面里同源打一次业务接口。
//
// 为什么要有它：CI 的服务端冒烟用 Invoke-WebRequest 打后端，绕过了 WebView2；2026-12-01 用户真机
// 出现「页面能出、碰后端全 Failed to fetch」，而 CI 全绿——真窗口这条路径此前零覆盖。
//
// 用法：node cdp-smoke.mjs [debugPort=9333] [waitSeconds=240] [apiPath=/api/feeds]
// 需要 Node >= 22（全局 WebSocket）。退出码：0 通过；1 有网络层失败或超时；2 连不上调试口。

const port = Number(process.argv[2] ?? 9333);
const waitSec = Number(process.argv[3] ?? 240);
const apiPath = process.argv[4] ?? '/api/feeds';
const base = `http://127.0.0.1:${port}`;
const deadline = Date.now() + waitSec * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (...args) => console.log('[gui]', ...args);

async function findAppPage() {
  // 调试口随窗口创建才开；页面要等壳收到 listening 并导航。60s 内至少要看到调试口。
  const openDeadline = Date.now() + 60_000;
  let sawPort = false;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`${base}/json`)).json();
      sawPort = true;
      const page = targets.find(
        (t) => t.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\//.test(t.url ?? ''),
      );
      if (page) return page;
    } catch {
      if (Date.now() > openDeadline) break;
    }
    await sleep(1000);
  }
  if (!sawPort) {
    throw new Error('60s 内调试口没开：WebView2 没起来（窗口创建失败或 runner 没有桌面会话）');
  }
  throw new Error(`等到 ${waitSec}s 没有导航到 127.0.0.1 的应用页面（壳还停在占位页或启动失败页）`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.requestUrls = new Map();
    this.failed = [];
    this.consoleErrors = [];
    this.healthStatuses = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (!pending) return;
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
        else pending.resolve(message.result);
        return;
      }
      this.onEvent(message);
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  onEvent({ method, params }) {
    switch (method) {
      case 'Network.requestWillBeSent':
        this.requestUrls.set(params.requestId, params.request.url);
        break;
      case 'Network.loadingFailed':
        this.failed.push({
          url: this.requestUrls.get(params.requestId) ?? `#${params.requestId}`,
          error: params.errorText,
          blocked: params.blockedReason ?? '',
          type: params.type,
        });
        break;
      case 'Network.responseReceived':
        if (/\/health$/.test(params.response.url)) this.healthStatuses.push(params.response.status);
        break;
      case 'Runtime.consoleAPICalled':
        if (params.type === 'error') {
          this.consoleErrors.push(
            params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300),
          );
        }
        break;
      case 'Runtime.exceptionThrown':
        this.consoleErrors.push(
          (params.exceptionDetails.exception?.description ?? params.exceptionDetails.text).slice(0, 300),
        );
        break;
      case 'Log.entryAdded':
        // 浏览器自己记的 "Failed to load resource: net::ERR_..." 在这里，比 JS 侧的 TypeError 多出原因
        if (params.entry.level === 'error') {
          this.consoleErrors.push(`${params.entry.text} ${params.entry.url ?? ''}`.slice(0, 300));
        }
        break;
      default:
    }
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
      );
    }
    return result.result.value;
  }
}

// 在页面里同源打一个请求：成功回 "状态码 content-type"，网络层失败回 "ERR <浏览器给的 message>"
const probe = (path) =>
  `fetch(${JSON.stringify(path)}).then(r => r.status + ' ' + (r.headers.get('content-type') || ''))`
  + `.catch(e => 'ERR ' + e.message)`;

async function main() {
  const page = await findAppPage();
  say('应用页面', page.url, page.title ? `(${page.title})` : '');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  const cdp = new Cdp(ws);
  await Promise.all([cdp.send('Network.enable'), cdp.send('Runtime.enable'), cdp.send('Log.enable')]);
  say('location =', await cdp.evaluate('location.href'));

  let ready = false;
  while (Date.now() < deadline) {
    const status = await cdp.evaluate(probe('/health'));
    if (status.startsWith('200')) {
      ready = true;
      say('health =', status);
      break;
    }
    await sleep(3000);
  }
  if (!ready) say('health 未就绪，最后一次 =', await cdp.evaluate(probe('/health')).catch((e) => `EVAL ${e.message}`));

  const api = ready ? await cdp.evaluate(probe(apiPath)) : 'skipped（未就绪）';
  say(`api ${apiPath} =`, api);
  // 页面自己会在就绪后拉数据，留 3s 让它的请求也进失败清单
  await sleep(3000);

  if (cdp.healthStatuses.length) say('页面自己的 /health 轮询看到的状态码 =', [...new Set(cdp.healthStatuses)].join(','));
  if (cdp.failed.length) {
    say('网络层失败（浏览器视角，最多 12 条）:');
    for (const f of cdp.failed.slice(0, 12)) say(`  ${f.error}${f.blocked ? `[${f.blocked}]` : ''} <${f.type}> ${f.url}`);
  } else {
    say('网络层失败：无');
  }
  const errors = [...new Set(cdp.consoleErrors)];
  if (errors.length) {
    say('console error（最多 8 条）:');
    for (const e of errors.slice(0, 8)) say('  ', e);
  }
  ws.close();

  const ok = ready && typeof api === 'string' && /^\d{3} /.test(api) && cdp.failed.length === 0;
  say(ok ? '通过：页面同源 fetch 正常' : '失败');
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  say('错误：', error.message);
  process.exit(2);
});
