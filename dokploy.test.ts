import assert from 'node:assert/strict';
import test from 'node:test';
import { actionRequest, appendedLogs, configuredInstances, deploymentHistory, inventory, metricSample, originOf, resolveService, safeLogs } from './makunin.omadeploy/dokploy.ts';

test('accepts only HTTPS origins for API credentials', () => {
  assert.equal(originOf('https://example.com/'), 'https://example.com');
  for (const url of ['http://example.com', 'https://a:b@example.com',
    'https://example.com/api', 'https://example.com/?foo', 'https://example.com/#foo']) {
    assert.throws(() => originOf(url));
  }
});

test('counts services across projects and environments without exposing API secrets', () => {
  const data = inventory([
    { name: 'Infrastructure', environments: [
      { name: 'production', applications: [
        { name: '<img src="https://example.com/tracker">\n', applicationId: 'test-1',
          applicationStatus: 'done', env: 'SECRET=private' },
      ], compose: [{ composeId: 'test-2', composeStatus: 'running' }] },
      { name: 'staging', postgres: [{ postgresId: 'test-3', applicationStatus: 'error' }] },
    ] },
    { name: 'Legacy', applications: [{ applicationId: '../../bad', applicationStatus: 'bad' }] },
  ]);
  assert.deepEqual([data.projects, data.total, data.done, data.running, data.failed], [2, 4, 1, 1, 1]);
  assert.equal(data.services[0].name, '<img src="https://example.com/tracker"> ');
  assert.equal(data.services[0].deployable, true);
  assert.equal(data.services[2].deployable, false);
  assert.equal(data.services[3].deployable, false);
  assert.equal(data.services[3].status, 'unknown');
  assert.doesNotMatch(JSON.stringify(data), /SECRET/);
  assert.throws(() => inventory({ error: 'unexpected response' }));
});

test('maps lifecycle actions to documented endpoints and rejects unsupported targets', () => {
  assert.deepEqual(actionRequest('restart', 'application', 'app-1', 'backend-prod'), {
    endpoint: 'application.reload', body: { applicationId: 'app-1', appName: 'backend-prod' },
  });
  assert.deepEqual(actionRequest('stop', 'compose', 'stack-2'), {
    endpoint: 'compose.stop', body: { composeId: 'stack-2' },
  });
  assert.throws(() => actionRequest('restart', 'compose', 'stack-2'));
  assert.throws(() => actionRequest('stop', 'application', '../app'));
  assert.throws(() => actionRequest('restart', 'application', 'app', 'invalid name'));
});

test('requires an unambiguous target and gives IDs priority over display names', () => {
  const { services } = inventory([{ applications: [
    { applicationId: 'one', appName: 'backend-1', name: 'Backend' },
    { applicationId: 'two', appName: 'backend-2', name: 'Backend' },
    { applicationId: 'three', name: 'one' },
  ] }]);
  assert.equal(resolveService(services, 'one').id, 'one');
  assert.equal(resolveService(services, 'backend-2').id, 'two');
  assert.throws(() => resolveService(services, 'Backend'), /ambiguous/);
  assert.throws(() => resolveService(services, ''), /target/);
});

test('strips terminal controls and follows a rolling log window without replaying overlap', () => {
  assert.equal(safeLogs('line\u001b[2J\r\n<img src="https://example.com">'), 'line[2J\n<img src="https://example.com">');
  assert.equal(appendedLogs('a\nb\nc\n', 'b\nc\nd\n'), 'd');
  assert.equal(appendedLogs('a\nb\n', 'a\nb\n'), '');
  assert.equal(appendedLogs('before', 'after'), 'after');
});

test('accepts the old instance configuration and keeps independent settings per origin', () => {
  assert.deepEqual(configuredInstances({ origin: 'https://first.test/' }), [{ origin: 'https://first.test' }]);
  assert.deepEqual(configuredInstances({ instances: [
    { origin: 'https://first.test', alerts: true },
    { origin: 'https://second.test/', metrics: [{ server: 's1', origin: 'https://metrics.test' }] },
  ] }), [
    { origin: 'https://first.test', alerts: true },
    { origin: 'https://second.test', metrics: [{ server: 's1', origin: 'https://metrics.test' }] },
  ]);
});

test('sorts and projects deployment history without exposing logs or environment values', () => {
  const rows = deploymentHistory([
    { deploymentId: 'a', status: 'done', createdAt: '2026-01-01T00:00:00Z',
      application: { name: 'Backend', env: 'SECRET' }, logPath: '/secret/path' },
    { deploymentId: 'b', status: 'error', createdAt: '2026-01-02T00:00:00Z',
      finishedAt: '2026-01-02T00:01:00Z', compose: { name: 'Compose' } },
  ]);
  assert.deepEqual(rows.map((row) => [row.id, row.service, row.status]),
    [['b', 'Compose', 'error'], ['a', 'Backend', 'done']]);
  assert.equal(rows[0].finishedAt, '2026-01-02T00:01:00.000Z');
  assert.doesNotMatch(JSON.stringify(rows), /SECRET|secret\/path/);
});

test('validates monitoring samples and omits missing percentages', () => {
  assert.deepEqual(metricSample([{ cpu: '23.5%', memUsed: '42', diskUsed: '102%',
    networkIn: '2 MB/s', networkOut: '0 MB/s', timestamp: 'invalid' }]), {
    cpu: 23.5, memory: 42, disk: null, receive: '2 MB/s', transmit: '0 MB/s', timestamp: '',
  });
  assert.throws(() => metricSample([]), /response/);
});
