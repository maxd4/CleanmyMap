import assert from 'node:assert/strict';
import test from 'node:test';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

import {
  analyzeCacheLog,
  getGitHubCacheStats,
  main,
  classifyJobStepPhase,
  classifyRunFailure,
  detectRedundantRuns,
  escapeTableCell,
  markdownTable,
  separateQueueAndExecutionTimings,
  summarizeCicdReliability,
} from './cicd-metrics-report.mjs';

test('CI metrics markdown escapes table content', () => {
const escaped = escapeTableCell('a\\b|c`d\nnext');
assert.ok(escaped.includes('\\\\'));
assert.ok(escaped.includes('\\|'));
assert.ok(escaped.includes('\\`'));
assert.ok(escaped.includes('next'));

const rendered = markdownTable(['col|1', 'col`2'], [['x\\y', 'z|w']]);
assert.ok(rendered.includes('col\\|1'));
assert.ok(rendered.includes('col\\`2'));
assert.ok(rendered.includes('x\\\\y'));
assert.ok(rendered.includes('z\\|w'));
});

test('CI reliability classifies failures, pending runs, retries, workflow/OS separation, and API completeness', () => {
  assert.equal(classifyRunFailure('cancelled', 1, []), 'CANCELLED');
  assert.equal(classifyRunFailure('timed_out', 1, []), 'INFRA_OR_TIMEOUT');
  assert.equal(classifyRunFailure('failure', 2, ['failure']), 'FLAKY_OR_INDETERMINATE');
  assert.equal(classifyRunFailure('failure', 1, ['failure']), 'REGRESSION_OR_PERSISTENT_FAIL');
  assert.equal(classifyRunFailure(null, 1, []), 'INCOMPLETE_OR_PENDING');
  assert.equal(classifyRunFailure(undefined, 1, []), 'INCOMPLETE_OR_PENDING');

  const summary = summarizeCicdReliability([
    {
      workflowName: 'CI',
      headSha: 'abc',
      attempt: 2,
      conclusion: 'failure',
      jobs: [{ name: 'build', labels: ['ubuntu-latest'], conclusion: 'failure', started_at: '2026-11-26T00:00:00Z', completed_at: '2026-11-26T00:05:00Z' }],
    },
    {
      workflowName: 'CodeQL',
      headSha: 'abc',
      attempt: 1,
      conclusion: 'success',
      jobs: [{ name: 'build', labels: ['macos-latest'], conclusion: 'success', started_at: '2026-11-26T00:00:00Z', completed_at: '2026-11-26T00:10:00Z' }],
    },
    {
      workflowName: 'CI',
      headSha: 'def',
      attempt: 1,
      conclusion: 'cancelled',
      jobs: [{ name: 'mobile-quality', labels: ['ubuntu-latest'], conclusion: 'cancelled', started_at: '2026-11-26T00:00:00Z', completed_at: '2026-11-26T00:01:00Z' }],
    },
    {
      workflowName: 'CI',
      headSha: 'ghi',
      attempt: 1,
      conclusion: null,
      jobs: [],
    },
  ], { githubLimit: 4 });
  assert.equal(summary.retriedRuns, 1);
  assert.equal(summary.incompleteRuns, 1);
  assert.equal(summary.failureBreakdown.FLAKY_OR_INDETERMINATE, 1);
  assert.equal(summary.failureBreakdown.CANCELLED, 1);
  assert.equal(summary.failureBreakdown.INCOMPLETE_OR_PENDING, 1);
  assert.equal(summary.apiCompleteness.truncated, true);
  assert.equal(summary.apiCompleteness.jobsUnavailableRuns, 1);
  assert.equal(summary.slowestJobs.length, 3);
  assert.equal(summary.slowestJobs[0].workflow, 'CodeQL');
  assert.equal(summary.slowestJobs[0].runnerOs, 'macos-latest');
  assert.equal(summary.slowestJobs[0].avgDurationMs, 600000);
  assert.equal(summary.slowestJobs[1].workflow, 'CI');
  assert.equal(summary.slowestJobs[1].runnerOs, 'ubuntu-latest');
  assert.equal(summary.slowestJobs[1].avgDurationMs, 300000);
  assert.equal(summary.recurringFailures[0].failures, 1);
});

test('separateQueueAndExecutionTimings separates concurrency wait, runner queue, execution, phases, and cancelled jobs', () => {
  const run = {
    createdAt: '2026-12-17T14:25:52Z',
  };
  const jobs = [
    {
      name: 'Plan proportionate SQL proof',
      created_at: '2026-12-17T14:30:01Z',
      started_at: '2026-12-17T14:30:02Z',
      completed_at: '2026-12-17T14:30:21Z',
      conclusion: 'success',
      steps: [
        { name: 'Checkout exact candidate', started_at: '2026-12-17T14:30:02Z', completed_at: '2026-12-17T14:30:05Z' },
        { name: 'Select proportionate SQL proof plan', started_at: '2026-12-17T14:30:05Z', completed_at: '2026-12-17T14:30:21Z' },
      ],
    },
    {
      name: 'Replay and attest ephemeral SQL proof',
      created_at: '2026-12-17T14:30:21Z',
      started_at: '2026-12-17T14:30:24Z',
      completed_at: '2026-12-17T14:34:14Z',
      conclusion: 'cancelled',
      steps: [
        { name: 'Start ephemeral Supabase', started_at: '2026-12-17T14:30:24Z', completed_at: '2026-12-17T14:32:11Z' },
        { name: 'Apply canonical migrations and seed', started_at: '2026-12-17T14:32:11Z', completed_at: '2026-12-17T14:32:48Z' },
        { name: 'Upload complete SQL proof evidence', started_at: '2026-12-17T14:32:48Z', completed_at: '2026-12-17T14:33:12Z' },
      ],
    },
  ];

  const timings = separateQueueAndExecutionTimings(run, jobs);
  assert.equal(timings.workflowToFirstJobMs, 249000);
  assert.equal(timings.concurrencyWaitMs, null);
  assert.equal(timings.executionWallMs, 252000);
  assert.equal(timings.runnerQueueMs, 4000);
  assert.equal(timings.executionMs, 19000 + 230000);
  assert.equal(timings.cancelledJobs, 1);
  assert.equal(timings.phaseBreakdownMs.preparation, 3000 + 107000);
  assert.equal(timings.phaseBreakdownMs.validation, 16000 + 37000);
  assert.equal(timings.phaseBreakdownMs.closure, 24000);
  assert.equal(classifyJobStepPhase('Restore Node modules cache'), 'preparation');
  assert.equal(classifyJobStepPhase('Run PostgreSQL and concurrency proof'), 'validation');
  assert.equal(classifyJobStepPhase('Finalize SQL stage evidence'), 'closure');
});

test('detectRedundantRuns requires matching declared obligations on the same headSha', () => {
  const obligationKey = 'c'.repeat(64);
  const redundant = detectRedundantRuns([
    { workflowName: 'supabase-sql-proof-ephemeral', headSha: 'a'.repeat(40), obligationKey, databaseId: 1, event: 'push', conclusion: 'failure', createdAt: '2026-12-17T14:25:52Z', startedAt: '2026-12-17T14:25:52Z', updatedAt: '2026-12-17T14:34:14Z' },
    { workflowName: 'supabase-sql-proof-ephemeral', headSha: 'a'.repeat(40), obligationKey, databaseId: 2, event: 'workflow_dispatch', conclusion: 'failure', createdAt: '2026-12-17T14:35:40Z', startedAt: '2026-12-17T14:35:40Z', updatedAt: '2026-12-17T14:44:25Z' },
    { workflowName: 'ci', headSha: 'b'.repeat(40), databaseId: 3, event: 'push', conclusion: 'success', createdAt: '2026-12-17T14:00:00Z', startedAt: '2026-12-17T14:00:00Z', updatedAt: '2026-12-17T14:05:00Z' },
  ]);

  assert.deepEqual(detectRedundantRuns([{ headSha: 'abc' }, { headSha: 'abc' }]), []);
  assert.equal(redundant.length, 1);
  assert.equal(redundant[0].count, 2);
  assert.deepEqual(redundant[0].events, ['push', 'workflow_dispatch']);
  assert.equal(redundant[0].duplicateDurationMs, 525000);
});

test('timings preserve missing data and distinguish overlapping jobs from wall time', () => {
  const missing = separateQueueAndExecutionTimings({}, []);
  assert.equal(missing.phaseBreakdownMs, null);
  assert.equal(missing.cancelledJobs, null);
  const partial = separateQueueAndExecutionTimings({}, [{ created_at: 'bad', steps: [] }]);
  assert.equal(partial.executionMs, null);
  assert.equal(partial.runnerQueueMs, null);
  const job = { created_at: '2026-01-01T00:00:00Z', started_at: '2026-01-01T00:00:01Z', completed_at: '2026-01-01T00:00:11Z' };
  const parallel = separateQueueAndExecutionTimings({ createdAt: job.created_at }, [job, job]);
  assert.equal(parallel.executionMs, 20000);
  assert.equal(parallel.executionWallMs, 10000);
  assert.equal(parallel.workflowToFirstJobMs, 0);
  assert.deepEqual(detectRedundantRuns([
    { headSha: 'a', obligationKey: 'one' }, { headSha: 'a', obligationKey: 'two' },
  ]), []);
});

test('cache collection distinguishes unavailable logs and reports installation and fetch signals', () => {
  const log = 'Cache hit\nCache not found\nadded 20 packages in 2s\n--unshallow';
  assert.deepEqual(analyzeCacheLog(log), { hitCount: 1, missCount: 1, npmInstallCount: 1, fullGitFetchCount: 1 });
  const unavailable = getGitHubCacheStats('owner/repo', [{ databaseId: 1 }], () => null);
  assert.equal(unavailable.totalHits, null);
  assert.equal(unavailable.measuredRuns, 0);
  const collected = getGitHubCacheStats('owner/repo', [{ databaseId: 2 }], () => log);
  assert.deepEqual(collected.rows[0].slice(2), ['1', '1', '1', '1', 'mixed']);
});

test('the report entry point exposes SQL timings and cache observations in JSON and Markdown', async (t) => {
  const now = new Date().toISOString();
  const key = 'd'.repeat(64);
  const workflowNames = ['ci.yml', 'codeql.yml', 'supabase-sql-proof.yml', 'supabase-convergence.yml'];
  const commands = [];
  let unavailable = false;
  t.mock.method(childProcess, 'execFileSync', (command, args) => {
    commands.push([command, ...args]);
    if (command === 'git') return 'https://github.com/example/project.git';
    if (args[0] === 'run' && args[1] === 'list') {
      const workflow = args[args.indexOf('--workflow') + 1];
      return JSON.stringify([{ databaseId: workflowNames.indexOf(workflow) + 1, workflowName: workflow,
        headSha: 'a'.repeat(40), displayTitle: 'SQL proof [' + key + ']', createdAt: now,
        startedAt: now, updatedAt: now, conclusion: 'success' }]);
    }
    if (args[0] === 'api' && args[1].endsWith('/jobs')) {
      if (unavailable) return '{';
      return JSON.stringify([{ jobs: [{
      name: 'validation', conclusion: 'cancelled', created_at: now, started_at: now, completed_at: now,
      steps: [{ name: 'Run SQL proof', started_at: now, completed_at: now }],
      }, ...(args[1].includes('/3/jobs') ? [{ id: 33, name: 'Plan proportionate SQL proof', conclusion: 'success' }] : [])] }]);
    }
    if (args[0] === 'api' && args[1].endsWith('/33/logs')) return 'SQL_PROOF_OBLIGATION: ' + key;
    if (args[0] === 'api' && args[1].endsWith('/artifacts')) return '{"count":1,"bytes":1024}';
    if (args[0] === 'run' && args[1] === 'view') return 'Cache hit\nadded 20 packages in 2s\n--unshallow';
    throw new Error('Unexpected command');
  });
  syncBuiltinESMExports();
  t.after(() => syncBuiltinESMExports());
  const oldToken = process.env.VERCEL_TOKEN;
  delete process.env.VERCEL_TOKEN;
  t.after(() => { if (oldToken === undefined) delete process.env.VERCEL_TOKEN; else process.env.VERCEL_TOKEN = oldToken; });
  let output;
  const options = { projectInfo: () => ({ projectId: 'project', teamId: 'team' }), write: (value) => { output = value; } };
  await main({ ...options, argv: ['--json'] });
  const report = JSON.parse(output);
  assert.equal(report.github.runDetails.length, 4);
  assert.equal(report.github.runDetails[2].timings.cancelledJobs, 1);
  assert.equal(report.github.runDetails[2].obligationKey, key);
  assert.deepEqual(report.github.runDetails[2].timings.phaseBreakdownMs, { preparation: 0, validation: 0, closure: 0 });
  assert.equal(report.github.cache.totalNpmInstalls, 4);
  assert.equal(report.github.cache.totalFullGitFetches, 4);
  assert.ok(commands.some((args) => args.includes('--paginate')));
  await main({ ...options, argv: [] });
  assert.match(output, /preparation \(sum\)/);
  assert.match(output, /cancelled jobs/);
  assert.match(output, /supabase-convergence.yml/);
  assert.match(output, /full git fetch signals/);
  process.env.VERCEL_TOKEN = 'fixture';
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => ({
    ok: true, json: async () => ({
      deployments: [
        { createdAt: 1000, buildingAt: 1100, ready: 3100, meta: { githubCommitBranch: 'main', githubCommitRef: 'abc' }, url: 'example.test' },
        { createdAt: 2000, state: 'ERROR', gitBranch: 'preview' },
      ], pagination: {},
    }),
  }));
  await main({ ...options, argv: ['--json'] });
  const withDeployments = JSON.parse(output);
  assert.equal(withDeployments.vercel.deployments[0][3], 'main');
  assert.equal(withDeployments.vercel.deployments[0][4], 'abc');
  assert.equal(withDeployments.vercel.deployments[1][2], 'n/a');
  assert.equal(withDeployments.vercel.error, null);
  fetchMock.mock.mockImplementation(async () => ({ ok: false, status: 503, statusText: 'Unavailable' }));
  await main({ ...options, argv: ['--json'] });
  assert.match(JSON.parse(output).vercel.error, /503/);
  unavailable = true;
  await main({ ...options, argv: ['--json'] });
  const incomplete = JSON.parse(output);
  assert.equal(incomplete.github.runDetails[0].jobsAvailable, false);
  assert.equal(incomplete.github.runDetails[0].timings.cancelledJobs, null);
  assert.equal(incomplete.github.reliability.apiCompleteness.jobsUnavailableRuns, 4);
});

test('local report configuration loads quoted and commented values without overriding the environment', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cmm-metrics-config-'));
  const cwd = process.cwd();
  const keys = ['CMM_METRICS_QUOTED', 'CMM_METRICS_SINGLE', 'CMM_METRICS_COMMENT', 'CMM_METRICS_EXISTING'];
  const previous = keys.map((key) => process.env[key]);
  t.after(() => {
    process.chdir(cwd);
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index];
    });
    fs.rmSync(directory, { recursive: true, force: true });
  });
  keys.slice(0, 3).forEach((key) => delete process.env[key]);
  process.env.CMM_METRICS_EXISTING = 'original';
  fs.writeFileSync(path.join(directory, '.env'), 'export CMM_METRICS_QUOTED="a\\nb"\nCMM_METRICS_SINGLE=\'literal\'\nCMM_METRICS_COMMENT=value # comment\nCMM_METRICS_EXISTING=changed\n# ignored\ninvalid\n');
  process.chdir(directory);
  await import('./cicd-metrics-report.mjs?configuration-test');
  assert.equal(process.env.CMM_METRICS_QUOTED, 'a\nb');
  assert.equal(process.env.CMM_METRICS_SINGLE, 'literal');
  assert.equal(process.env.CMM_METRICS_COMMENT, 'value');
  assert.equal(process.env.CMM_METRICS_EXISTING, 'original');
});
