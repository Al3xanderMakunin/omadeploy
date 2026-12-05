import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const configFile = new URL('./instance.json', import.meta.url);
const maxResponse = 16 * 1024 * 1024;
const kinds = [
  ['applications', 'application'], ['compose', 'compose'],
  ['postgres', 'postgres'], ['mysql', 'mysql'], ['mariadb', 'mariadb'],
  ['mongo', 'mongo'], ['redis', 'redis'],
] as const;

const serviceId = /^[\w-]{1,128}$/;
const appName = /^[a-zA-Z0-9._-]{1,63}$/;
const actions = new Set(['deploy', 'start', 'stop', 'restart']);

type RecordData = Record<string, unknown>;

function records(value: unknown): RecordData[] {
  return Array.isArray(value)
    ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    : [];
}

function label(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 120)
    : '';
}

export function originOf(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('url');
  return url.origin;
}

export function inventory(data: unknown) {
  if (!Array.isArray(data)) throw new Error('response');
  const projects = records(data);
  const services = projects.flatMap((project) =>
    (Array.isArray(project.environments) ? records(project.environments) : [project])
      .flatMap((environment) => kinds.flatMap(([key, kind]) =>
        records(environment[key]).map((service) => {
          const rawId = service[kind + 'Id'];
          const id = typeof rawId === 'string' && serviceId.test(rawId) ? rawId : '';
          const rawStatus = service[kind + 'Status'] ?? service.applicationStatus;
          const status = typeof rawStatus === 'string' &&
            ['idle', 'running', 'done', 'error'].includes(rawStatus) ? rawStatus : 'unknown';
          return {
            id, kind, status,
            appName: typeof service.appName === 'string' && appName.test(service.appName) ? service.appName : '',
            projectId: label(project.projectId), name: label(service.name ?? service.appName),
            project: label(project.name),
            environment: environment === project ? '' : label(environment.name),
            deployable: Boolean(id) && (kind === 'application' || kind === 'compose'),
          };
        }))));
  return {
    projects: projects.length,
    total: services.length,
    done: services.filter((service) => service.status === 'done').length,
    running: services.filter((service) => service.status === 'running').length,
    failed: services.filter((service) => service.status === 'error').length,
    services: services.slice(0, 2000),
  };
}

function request(origin: string, token: string, endpoint: string, body?: object) {
  return fetchJson(origin + '/api/' + endpoint, { 'x-api-key': token }, body);
}

async function fetchJson(url: string, credentials: Record<string, string>, body?: object) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { accept: 'application/json', ...credentials, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
  });
  if (response.status === 401 || response.status === 403) throw new Error('denied');
  if (!response.ok) throw new Error('http');
  if (body) {
    await response.body?.cancel().catch(() => {});
    return;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (!response.body) throw new Error('response');
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxResponse) throw new Error('response');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function actionRequest(action: string, kind: string, id: string, name = '') {
  if (!actions.has(action) || (kind !== 'application' && kind !== 'compose') || !id || !serviceId.test(id))
    throw new Error('target');
  const body = { [kind + 'Id']: id };
  if (action === 'restart') {
    if (kind !== 'application' || !appName.test(name)) throw new Error('target');
    return { endpoint: 'application.reload', body: { ...body, appName: name } };
  }
  return { endpoint: kind + '.' + action, body };
}

export function safeLogs(data: unknown): string {
  if (typeof data !== 'string') throw new Error('response');
  return data.replace(/[^\P{Cc}\n\t]|\p{Cf}/gu, '').slice(-128 * 1024);
}

export function appendedLogs(previous: string, current: string): string {
  if (!previous || !current) return current;
  const before = previous.split('\n');
  const after = current.split('\n');
  if (before.at(-1) === '') before.pop();
  if (after.at(-1) === '') after.pop();
  for (let overlap = Math.min(before.length, after.length); overlap > 0; overlap--) {
    if (before.slice(-overlap).every((line, index) => line === after[index]))
      return after.slice(overlap).join('\n');
  }
  return current;
}

type Inventory = ReturnType<typeof inventory>;

export function resolveService(services: Inventory['services'], target: string) {
  if (!target) throw new Error('target');
  const exact = services.filter((service) => service.id === target || service.appName === target);
  const matches = exact.length ? exact : services.filter((service) => service.name === target);
  if (matches.length > 1) throw new Error('ambiguous');
  if (!matches[0]?.id) throw new Error('target');
  return matches[0];
}

type MetricSource = { server: string; origin: string };
type Instance = { origin: string; alerts?: boolean; metrics?: MetricSource[] };

export function configuredInstances(data: { origin?: string; instances?: Instance[] }): Instance[] {
  const entries = Array.isArray(data.instances) ? data.instances : data.origin ? [{ origin: data.origin }] : [];
  const unique = new Map<string, Instance>();
  for (const entry of entries.slice(0, 20)) {
    const origin = originOf(entry.origin);
    unique.set(origin, { ...entry, origin });
  }
  return [...unique.values()];
}

function loadInstances() {
  try {
    return configuredInstances(JSON.parse(readFileSync(configFile, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new Error('config');
  }
}

function saveInstances(instances: Instance[]) {
  const temporary = new URL('./instance.' + process.pid + '.tmp', import.meta.url);
  writeFileSync(temporary, JSON.stringify({ instances }, null, 2) + '\n', { mode: 0o600 });
  renameSync(temporary, configFile);
}

function lookupKey(service: string, origin: string) {
  try {
    const key = execFileSync('secret-tool', ['lookup', 'service', service, 'origin', origin], {
      encoding: 'utf8', timeout: 5_000, maxBuffer: 8192, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (key) return key;
  } catch {
    // Secret Service may be locked or the entry may be missing.
  }
  throw new Error('key');
}

function storeKey(service: string, origin: string) {
  const result = spawnSync('secret-tool', ['store', '--label=OmaDeploy', 'service', service, 'origin', origin], {
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('key');
}

function isoDate(value: unknown) {
  if (typeof value !== 'string' || value.length > 40) return '';
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

export function deploymentHistory(data: unknown) {
  if (!Array.isArray(data)) throw new Error('response');
  return records(data).map((row) => ({
    id: label(row.deploymentId),
    status: ['done', 'error', 'running', 'queued', 'idle'].includes(String(row.status)) ? String(row.status) : 'unknown',
    service: label((row.application as RecordData)?.name ?? (row.compose as RecordData)?.name),
    title: label(row.title),
    createdAt: isoDate(row.createdAt),
    finishedAt: isoDate(row.finishedAt),
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

type Deployment = ReturnType<typeof deploymentHistory>[number];

async function notifyDeployments(origin: string, history: Deployment[]) {
  const completed = history.filter((row) => row.finishedAt && ['done', 'error'].includes(row.status));
  const latest = completed.reduce((value, row) => row.finishedAt > value ? row.finishedAt : value, '');
  const { DatabaseSync } = await import('node:sqlite');
  const state = join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'omadeploy');
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(state, 'notifications.sqlite'));
  let previous: string | undefined;
  try {
    db.exec('PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS cursors (origin TEXT PRIMARY KEY, finished TEXT NOT NULL); BEGIN IMMEDIATE');
    previous = db.prepare('SELECT finished FROM cursors WHERE origin = ?').get(origin)?.finished as string | undefined;
    db.prepare('INSERT INTO cursors VALUES (?, ?) ON CONFLICT(origin) DO UPDATE SET finished = max(finished, excluded.finished)')
      .run(origin, latest);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  if (previous === undefined) return;
  const fresh = completed.filter((row) => row.finishedAt > previous);
  if (fresh.length === 0) return;
  const failed = fresh.filter((row) => row.status === 'error').length;
  // A fixed-format body keeps remote content out of the notification markup.
  spawnSync('notify-send', ['--app-name=OmaDeploy', 'OmaDeploy',
    'Deployments: ' + (fresh.length - failed) + ' succeeded, ' + failed + ' failed.'],
    { stdio: 'ignore', timeout: 2000 });
}

export function metricSample(data: unknown) {
  if (!Array.isArray(data)) throw new Error('response');
  const row = records(data)[0];
  if (!row) throw new Error('response');
  function percent(value: unknown) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?%?$/.test(value))) return null;
    const number = Number.parseFloat(String(value));
    return number >= 0 && number <= 100 ? number : null;
  }
  return {
    cpu: percent(row.cpu), memory: percent(row.memUsed), disk: percent(row.diskUsed),
    receive: label(row.networkIn).slice(0, 32), transmit: label(row.networkOut).slice(0, 32),
    timestamp: isoDate(row.timestamp),
  };
}

const errorCodes = new Set(['config', 'key', 'url', 'denied', 'http', 'response', 'usage', 'target',
  'ambiguous', 'unsupported']);

async function main([action, target, ...args]: string[], widget: boolean, selectedOrigin: string | undefined) {
  const instances = loadInstances();
  if (action === 'configure') {
    const origin = originOf(target);
    if (!instances.some((entry) => entry.origin === origin) && instances.length >= 20) throw new Error('config');
    storeKey('omadeploy', origin);
    if (!instances.some((entry) => entry.origin === origin)) instances.push({ origin });
    saveInstances(instances);
    return { ok: true };
  }
  const origins = instances.map((entry) => entry.origin);
  if (action === 'instances') return widget ? { ok: true, instances: origins } : origins;
  const instance = selectedOrigin ? instances.find((entry) => entry.origin === selectedOrigin) : instances[0];
  if (!instance) throw new Error('config');
  const { origin } = instance;
  if (action === 'alerts') {
    if (target !== 'on' && target !== 'off') throw new Error('usage');
    instance.alerts = target === 'on';
    saveInstances(instances);
    return { ok: true, alerts: instance.alerts };
  }
  if (action === 'configure-metrics') {
    const metricOrigin = originOf(args[0]);
    if (!serviceId.test(target ?? '')) throw new Error('target');
    storeKey('omadeploy-metrics', metricOrigin);
    instance.metrics = [...(instance.metrics ?? []).filter((source) => source.server !== target), { server: target, origin: metricOrigin }];
    saveInstances(instances);
    return { ok: true };
  }
  if (action === 'metrics') {
    const source = instance.metrics?.find((entry) => entry.server === target);
    if (!source) throw new Error('config');
    const metricOrigin = originOf(source.origin);
    const data = await fetchJson(metricOrigin + '/metrics?limit=1', {
      Authorization: 'Bearer ' + lookupKey('omadeploy-metrics', metricOrigin),
    });
    return { ok: true, metrics: metricSample(data) };
  }

  if (!['status', 'projects', 'apps', 'servers', 'logs', 'history'].includes(action) && !actions.has(action))
    throw new Error('usage');
  const token = lookupKey('omadeploy', origin);
  const history = async () => deploymentHistory(await request(origin, token, 'deployment.allCentralized'));
  if (action === 'history') {
    const deployments = (await history()).slice(0, 50);
    return widget ? { ok: true, deployments } : deployments;
  }

  const getProjects = () => request(origin, token, 'project.all');
  if (action === 'status') {
    const data = inventory(await getProjects());
    if (widget && instance.alerts) {
      await history().then((rows) => notifyDeployments(origin, rows)).catch(() => {});
    }
    return { ok: true, origin, instances: origins, ...data };
  }
  if (action === 'apps') return inventory(await getProjects()).services;
  if (action === 'projects' || action === 'servers') {
    const data = action === 'projects' ? await getProjects() : await request(origin, token, 'server.all');
    if (!Array.isArray(data)) throw new Error('response');
    const resources = records(data).map((resource) => ({
      id: label(resource[action === 'projects' ? 'projectId' : 'serverId']),
      name: label(resource.name),
      ...(action === 'servers' ? {
        status: label(resource.serverStatus),
        monitored: (instance.metrics ?? []).some((source) => source.server === resource.serverId),
      } : {}),
    }));
    return widget ? { ok: true, servers: resources } : resources;
  }

  const direct = widget || (action === 'deploy' && ['application', 'compose'].includes(target) && args.length === 1);
  if (!target) throw new Error('target');
  const service = direct ? { kind: target, id: args[0], appName: args[1] }
    : resolveService(inventory(await getProjects()).services, target);
  if (actions.has(action)) {
    const { endpoint, body } = actionRequest(action, service.kind, service.id, service.appName);
    await request(origin, token, endpoint, body);
    return { ok: true };
  }

  if (!serviceId.test(service.id ?? '')) throw new Error('target');
  const query = new URLSearchParams({ [service.kind + 'Id']: service.id, tail: '150' });
  if (service.kind === 'compose') {
    const container = args.find((arg) => arg.startsWith('--container='))?.slice(12);
    if (!container || !/^[a-f0-9]{12,64}$/.test(container)) throw new Error('unsupported');
    query.set('containerId', container);
  } else if (service.kind !== 'application') throw new Error('unsupported');

  const readLogs = async () => safeLogs(await request(origin, token, service.kind + '.readLogs?' + query));
  let previous = await readLogs();
  if (!widget && args.includes('-f')) {
    if (previous) console.log(previous.trimEnd());
    for (;;) {
      await delay(3000);
      const current = await readLogs();
      const next = appendedLogs(previous, current);
      if (next) console.log(next.trimEnd());
      previous = current;
    }
  }
  return widget ? { ok: true, logs: previous } : previous;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const widget = args[0] === '--widget';
  if (widget) args.shift();
  const originIndex = args.findIndex((arg) => arg.startsWith('--instance='));
  const selectedOrigin = originIndex >= 0 ? args.splice(originIndex, 1)[0].slice(11) : undefined;
  if (!args.length || args[0] === '--help') {
    console.log('Usage: omadeploy status|servers|projects|apps|instances|history [--instance=<https-origin>]\n' +
      '       omadeploy configure <https-origin>\n' +
      '       omadeploy configure-metrics <server-id> <https-origin>\n' +
      '       omadeploy metrics <server-id> | alerts on|off\n' +
      '       omadeploy deploy|start|stop|restart <name-or-id>\n' +
      '       omadeploy logs <name-or-id> [-f] [--container=<id>]');
  } else {
    try {
      const result = await main(args, widget, selectedOrigin);
      console.log(typeof result === 'string' ? result : JSON.stringify(result));
    } catch (error) {
      const code = error instanceof Error && errorCodes.has(error.message) ? error.message : 'network';
      if (widget || args[0] === 'status') console.log(JSON.stringify({ ok: false, error: code }));
      else console.error('omadeploy: ' + code);
      process.exitCode = 1;
    }
  }
}
