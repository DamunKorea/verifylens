// CI 명령: 틀린 브랜치에서는 근거 줄에 표시를 남기고 실패로 끝나고, 맞는 브랜치에서는 통과한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSampleRepo } from '../../src/demo.ts';
import { parseFailOn, runCi } from '../../src/ci.ts';
import type { CiIO } from '../../src/ci.ts';
import { setLang } from '../../src/i18n.ts';

const env = buildSampleRepo();

function capture(fn: () => number): { code: number; out: string } {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => void lines.push(a.join(' '));
  try {
    return { code: fn(), out: lines.join('\n') };
  } finally {
    console.log = log;
  }
}

test('ci: a Different requirement marks its line and fails; the right branch passes', () => {
  setLang('en');
  const dir = mkdtempSync(join(tmpdir(), 'vl-ci-'));
  const summary = join(dir, 'summary.md');
  const keep = { ...process.env };
  Object.assign(process.env, { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: env.repo, GITHUB_STEP_SUMMARY: summary });
  try {
    const b = capture(() => runCi({ repo: env.repo, base: 'main', head: 'feature/lockout-b', requirements: env.reqFile, junit: env.junitB }));
    assert.equal(b.code, 1);
    assert.match(b.out, /::error file=src\/auth\.ts,line=\d+,title=VerifyLens R2 · Different::/);
    assert.match(b.out, /acts on attempt 6 \(requirement: 5\)/);
    assert.match(readFileSync(summary, 'utf8'), /## VerifyLens verification summary/);
    // 실패한 검사를 읽고 고치는 사람 · AI 도구(/ship 처럼)를 위한 안내: 표시에 코드 줄 사슬, 로그 · 작업 요약에 「고칠 것」 (0.27.0 다음)
    assert.match(b.out, /::error [^\n]*code: src\/auth\.ts:\d+ [^\n]*→ acts: attempt 6 \(required 5\) ✗/);
    assert.match(b.out, /Values to test at the boundary: 4th time → does not act yet · 5th time → acts/);
    assert.match(b.out, /ask the user instead of changing the requirements file or the check/);
    assert.match(readFileSync(summary, 'utf8'), /### What to fix\n\n```text\nVerifyLens: the code does not match 1 requirement/);
    const a = capture(() => runCi({ repo: env.repo, base: 'main', head: 'feature/lockout-a', requirements: env.reqFile, junit: env.junitA }));
    assert.equal(a.code, 0);
    assert.doesNotMatch(a.out, /::error/);
    assert.doesNotMatch(a.out, /Fix the code so it does what each requirement says/);
  } finally {
    process.env = keep;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci: missing requirements file is a usage error, and fail-on values are checked', () => {
  setLang('en');
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(runCi({ repo: env.repo, base: 'main', head: 'feature/lockout-a', requirements: 'nope.md' }), 2);
  } finally {
    console.error = err;
  }
  assert.deepEqual([...parseFailOn('different, unverified')], ['다름', '미확인']);
  assert.throws(() => parseFailOn('wrong'), /Unknown --fail-on value/);
});

// 커밋 전 변경(작업 폴더)과 에이전트 훅. 다른 시험이 쓰는 저장소를 건드리지 않게 따로 만든다.
const wt = buildSampleRepo();
const g = (...a: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', '-C', wt.repo, ...a], { stdio: 'pipe', encoding: 'utf8' });

function run(opts: Record<string, string>, input?: unknown): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const io: CiIO = { out: (s) => void out.push(s), err: (s) => void err.push(s) };
  // 이 시험을 Claude Code · Cursor 안에서 돌려도 그 프로젝트 폴더를 보지 않게 한다
  const keep = { ...process.env };
  delete process.env.CLAUDE_PROJECT_DIR;
  delete process.env.CURSOR_PROJECT_DIR;
  delete process.env.GITHUB_ACTIONS;
  delete process.env.GITHUB_STEP_SUMMARY;
  try {
    const code = runCi(opts, input === undefined ? undefined : JSON.stringify(input), io);
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    process.env = keep;
  }
}

/** main 위에서, 결과 A 나 B 의 코드를 커밋하지 않은 채로 둔다 (AI 가 방금 고친 상태). */
function uncommitted(v: 'a' | 'b' | null) {
  g('checkout', '-q', '-f', 'main');
  g('clean', '-q', '-fd');
  if (v) g('checkout', `feature/lockout-${v}`, '--', '.');
}

test('ci --worktree: checks uncommitted code against the base', () => {
  setLang('en');
  uncommitted('b');
  const b = run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile });
  assert.equal(b.code, 1);
  assert.match(b.out, /R2 · Different/);
  // 테스트 결과가 지금 코드보다 오래됐으면 쓰지 않는다
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(wt.junitB, old, old);
  const stale = run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile, junit: wt.junitB });
  assert.match(stale.out, /older than the code/);
  uncommitted('a');
  const a = run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile });
  assert.equal(a.code, 0);
  assert.doesNotMatch(a.out, /R\d · Different/);
  // 커밋만 보는 기본 방식은 커밋 전 변경을 보지 않는다
  const committed = run({ repo: wt.repo, base: 'main', head: 'HEAD', requirements: wt.reqFile });
  assert.match(committed.out, /No TypeScript or JavaScript files changed in HEAD/);
});

test('ci --hook claude: asks once to fix a Different requirement, then only tells the user', () => {
  setLang('en');
  uncommitted('b');
  // 기준을 주지 않으면 origin/main 이 없으니 main 과 비교한다. 폴더는 훅 입력의 cwd 를 쓴다.
  const first = run({ hook: 'claude', requirements: wt.reqFile }, { hook_event_name: 'Stop', stop_hook_active: false, cwd: wt.repo });
  assert.equal(first.code, 0);
  const json = JSON.parse(first.out);
  assert.equal(json.decision, 'block');
  assert.match(json.reason, /R2 · Different/);
  assert.match(json.reason, /src\/auth\.ts:\d+/);
  assert.match(json.reason, /ask the user instead of changing the requirements file/);
  // 테스트도 같은 착각으로 쓰지 않게 경계값을 함께 준다
  assert.match(json.reason, /Values to test at the boundary: 4th time → does not act yet · 5th time → acts/);
  // 근거 사슬 한 줄: 어느 칸이 어긋났는지
  assert.match(json.reason, /code: src\/auth\.ts:21 user\.failures > 5 ✓ → tests: [^→]+→ acts: attempt 6 \(required 5\) ✗ 1 late/);
  assert.equal(first.err, ''); // 훅에서는 요구사항별 줄을 쓰지 않는다
  // 한 번 돌려보낸 뒤에는 막지 않고, 오류(종료 코드 1 → 「hook error」)가 아니라 사람에게 보이는 경고(systemMessage)로 알린다
  const again = run({ hook: 'claude', requirements: wt.reqFile }, { stop_hook_active: true, cwd: wt.repo });
  assert.equal(again.code, 0);
  const warn = JSON.parse(again.out);
  assert.equal(warn.decision, undefined);
  assert.match(warn.systemMessage, /still not matching after one fix/);
  assert.match(warn.systemMessage, /R2 · Different/);
  assert.equal(again.err, '');
  uncommitted('a');
  const fixed = run({ hook: 'claude', requirements: wt.reqFile }, { stop_hook_active: true, cwd: wt.repo });
  assert.equal(fixed.code, 0);
  assert.equal(fixed.out, '');
});

test('ci --hook cursor: follow-up message once; stays quiet without code changes or requirements', () => {
  setLang('en');
  uncommitted('b');
  const first = run({ hook: 'cursor', requirements: wt.reqFile }, { status: 'completed', loop_count: 0, workspace_roots: [wt.repo] });
  assert.equal(first.code, 0);
  assert.match(JSON.parse(first.out).followup_message, /R2 · Different/);
  const again = run({ hook: 'cursor', requirements: wt.reqFile }, { status: 'completed', loop_count: 1, workspace_roots: [wt.repo] });
  assert.deepEqual([again.code, again.out], [1, '{}']);
  const aborted = run({ hook: 'cursor', requirements: wt.reqFile }, { status: 'aborted', loop_count: 0, workspace_roots: [wt.repo] });
  assert.deepEqual([aborted.code, aborted.out], [0, '{}']);
  const noReq = run({ hook: 'cursor', repo: wt.repo }, { status: 'completed', loop_count: 0 });
  assert.deepEqual([noReq.code, noReq.out], [0, '{}']);
  // 에이전트가 코드를 건드리지 않은 차례에는 검사하지 않는다
  uncommitted(null);
  const clean = run({ hook: 'cursor', requirements: wt.reqFile }, { status: 'completed', loop_count: 0, workspace_roots: [wt.repo] });
  assert.deepEqual([clean.code, clean.out], [0, '{}']);
});

test('ci: tests that failed before must be run again after the code changes (hook asks once)', () => {
  // X 의견: 「고쳤다고 하면 원래 실패하던 단계를 그대로 다시 돌리게 한다」
  setLang('en');
  uncommitted('b');
  const dir = mkdtempSync(join(tmpdir(), 'vl-rerun-'));
  const report = join(dir, 'junit.xml');
  const lockName = 'locks the account after 5 consecutive failures';
  const xml = (cases: string) => `<?xml version="1.0"?>\n<testsuites><testsuite name="t">${cases}</testsuite></testsuites>\n`;
  const pass = (n: string) => `<testcase name="${n}" classname="t"/>`;
  const fail = (n: string) => `<testcase name="${n}" classname="t"><failure message="expected locked"/></testcase>`;
  const state = join(wt.repo, '.git', 'verifylens-failed-tests.json');
  rmSync(state, { force: true });
  try {
    // 1) 새 결과에 실패한 검사가 있으면 적어 둔다
    writeFileSync(report, xml(pass('login succeeds with the right password') + fail(lockName)));
    run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile, junit: report });
    assert.deepEqual(JSON.parse(readFileSync(state, 'utf8')).tests, [lockName]);
    // 실패한 요구사항이면 훅이 실패한 검사 이름을 짚어 다시 돌리라고 한다
    const failedHook = run({ hook: 'claude', requirements: wt.reqFile, junit: report }, { stop_hook_active: false, cwd: wt.repo });
    assert.match(JSON.parse(failedHook.out).reason, /Failed tests \(run them again after the fix\): "locks the account after 5 consecutive failures"/);
    // 2) 코드가 바뀐 뒤 그 결과가 오래됐으면 훅이 한 번 「그 검사를 다시 돌려라」고 돌려보낸다
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(report, old, old);
    const hook = run({ hook: 'claude', requirements: wt.reqFile, junit: report }, { stop_hook_active: false, cwd: wt.repo });
    const reason = JSON.parse(hook.out).reason as string;
    assert.match(reason, /tests that failed before were not run again after the code changed: "locks the account after 5 consecutive failures"/);
    // 3) 새 결과가 다른 검사만 돌렸으면 아직 다시 돌리지 않은 것이다
    writeFileSync(report, xml(pass('login succeeds with the right password')));
    const partial = run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile, junit: report });
    assert.match(partial.out, /were not run again/);
    // 4) 그 검사가 통과하면 알리고 목록에서 지운다
    writeFileSync(report, xml(pass('login succeeds with the right password') + pass(lockName)));
    const passed = run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile, junit: report });
    assert.match(passed.out, /Tests that failed before pass now: "locks the account after 5 consecutive failures"/);
    assert.equal(existsSync(state), false);
    // 테스트 결과 파일을 주지 않으면 아무것도 적지 않는다
    run({ repo: wt.repo, base: 'main', worktree: 'true', requirements: wt.reqFile });
    assert.equal(existsSync(state), false);
  } finally {
    rmSync(state, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci: usage errors are 2 in CI and 1 in a hook (2 would tell Claude Code to keep going)', () => {
  setLang('en');
  uncommitted('b');
  const badBase = run({ repo: wt.repo, base: 'nope', worktree: 'true', requirements: wt.reqFile });
  assert.equal(badBase.code, 2);
  assert.match(badBase.err, /The base was not found: nope/);
  assert.equal(run({ hook: 'vim' }).code, 2);
  const hookBadBase = run({ hook: 'claude', base: 'nope', requirements: wt.reqFile }, { cwd: wt.repo });
  assert.equal(hookBadBase.code, 1);
  assert.equal(hookBadBase.out, '');
  uncommitted(null);
});


// ci --pr: 비공개 PR 도 번호 한 줄로 (0.29.0). 우리가 만든 작은 저장소와 가짜 gh 로 시험한다(남의 코드를 돌리지 않는다).
test('ci --pr: requirements from the PR text, code from local git, tests run here, weak tests listed', () => {
  setLang('en');
  const dir = mkdtempSync(join(tmpdir(), 'vl-pr-'));
  const g = (...a: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const keep = process.env.VL_FAKE_PR;
  const fake = join(import.meta.dirname, 'fakegh.mjs');
  try {
    g('init', '-q', '-b', 'main');
    g('config', 'user.email', 'test@example.com');
    g('config', 'user.name', 'test');
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n');
    writeFileSync(join(dir, 'lock.mjs'), 'export function onFailedLogin(user) {\n  user.failures += 1;\n}\n');
    g('add', '.');
    g('commit', '-q', '-m', 'base');
    g('checkout', '-q', '-b', 'feat');
    writeFileSync(join(dir, 'lock.mjs'), 'export function onFailedLogin(user) {\n  user.failures += 1;\n  if (user.failures >= 5) user.locked = true;\n}\n');
    mkdirSync(join(dir, 'test'));
    const lines = [
      "import { test } from 'node:test';",
      "import assert from 'node:assert';",
      "import { onFailedLogin } from '../lock.mjs';",
      '',
      "test('locks the account after 5 consecutive failures', () => {",
      '  const user = { failures: 0, locked: false };',
      '  for (let i = 0; i < 5; i++) onFailedLogin(user);',
      '  assert.equal(user.locked, true);',
      '});',
      '',
      "test('counts a failed login', () => {",
      '  onFailedLogin({ failures: 0 });',
      '  assert.ok(true);',
      '});',
      '',
    ];
    writeFileSync(join(dir, 'test', 'lock.test.mjs'), lines.join('\n'));
    g('add', '.');
    g('commit', '-q', '-m', 'lock after 5');
    process.env.VL_FAKE_PR = JSON.stringify({
      number: 7,
      title: 'Lock accounts',
      url: 'https://example.test/pr/7',
      baseRefName: 'main',
      headRefOid: g('rev-parse', 'HEAD'),
      body: '## Requirements\n- Lock the account after 5 consecutive failures\n',
      closingIssuesReferences: [],
    });
    const out: string[] = [];
    const sink: CiIO = { out: (s) => void out.push(s), err: (s) => void out.push(s) };
    const code = runCi({ repo: dir, pr: '7', gh: fake, 'run-tests': 'true', 'test-command': 'node --test --test-reporter=junit --test-reporter-destination=${report}' }, undefined, sink);
    const text = out.join('\n');
    assert.equal(code, 0, text);
    assert.match(text, /PR #7 · Lock accounts/);
    assert.match(text, /1 requirement\(s\) taken from PR #7/);
    assert.match(text, /R1 · Verified — Lock the account after 5 consecutive failures/);
    assert.match(text, /Weak tests in this change: 1/);
    assert.match(text, /lock\.test\.mjs:13 "counts a failed login" — checks a constant/);
    // PR 의 커밋은 있지만 다른 브랜치를 꺼내 둔 때: --run-tests 는 사용법 오류, 테스트 없이는 판단한다
    g('checkout', '-q', 'main');
    assert.equal(runCi({ repo: dir, pr: '7', gh: fake, 'run-tests': 'true' }, undefined, { out: () => {}, err: () => {} }), 2);
    const out2: string[] = [];
    assert.equal(runCi({ repo: dir, pr: '7', gh: fake }, undefined, { out: (s) => void out2.push(s), err: () => {} }), 0);
    assert.match(out2.join('\n'), /R1 · Not verified/);
  } finally {
    if (keep === undefined) delete process.env.VL_FAKE_PR;
    else process.env.VL_FAKE_PR = keep;
    rmSync(dir, { recursive: true, force: true });
  }
});

// 설정 없이 바로: 요구사항 파일 없이 약한 검사만 (0.30.0) — weak 명령 · 요구사항 파일 없는 ci · 에이전트 훅
test('weak tests only: no requirements file needed, in the terminal and in the agent hook', () => {
  setLang('en');
  const dir = mkdtempSync(join(tmpdir(), 'vl-weak-'));
  const g = (...a: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const run = (opts: Record<string, string>, input?: string) => {
    const out: string[] = [];
    const code = runCi({ repo: dir, ...opts }, input, { out: (s) => void out.push(s), err: (s) => void out.push(s) });
    return { code, text: out.join('\n') };
  };
  try {
    g('init', '-q', '-b', 'main');
    g('config', 'user.email', 'test@example.com');
    g('config', 'user.name', 'test');
    writeFileSync(join(dir, 'lock.mjs'), 'export function onFailedLogin(user) {\n  user.failures += 1;\n}\n');
    g('add', '.');
    g('commit', '-q', '-m', 'base');
    // 아무 변경도 없으면 약한 검사도 없다
    const none = run({ 'weak-only': 'true' });
    assert.equal(none.code, 0, none.text);
    assert.match(none.text, /No weak tests in this change/);
    // 에이전트가 막 만든(커밋 전 · git 이 모르는) 검사 파일: 결과를 확인하지 않는다
    writeFileSync(join(dir, 'lock.mjs'), 'export function onFailedLogin(user) {\n  user.failures += 1;\n  if (user.failures >= 5) user.locked = true;\n}\n');
    mkdirSync(join(dir, 'test'));
    writeFileSync(join(dir, 'test', 'lock.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { onFailedLogin } from '../lock.mjs';\n\ntest('locks the account', () => {\n  onFailedLogin({ failures: 4 });\n  assert.ok(true);\n});\n");
    const weak = run({ 'weak-only': 'true' });
    assert.equal(weak.code, 1, weak.text);
    assert.match(weak.text, /Weak tests in this change: 1, 1 check no result/);
    assert.match(weak.text, /test\/lock\.test\.mjs:7 "locks the account" — checks a constant/);
    // 요구사항 파일이 없는 ci 도 같은 것을 본다 (정해 준 파일이 없으면 전처럼 사용법 오류)
    const ci = run({});
    assert.equal(ci.code, 1);
    assert.match(ci.text, /No requirements file, so only weak tests are checked/);
    assert.equal(run({ requirements: 'nope.md' }).code, 2);
    // 훅: 요구사항 파일이 없어도 결과를 확인하지 않는 검사면 에이전트를 한 번 돌려보낸다
    const hook = run({ hook: 'claude' }, JSON.stringify({ cwd: dir, stop_hook_active: false }));
    const decision = JSON.parse(hook.text.split('\n').find((l) => l.startsWith('{')) ?? '{}');
    assert.equal(decision.decision, 'block');
    assert.match(decision.reason, /check no result, or were weakened/);
    // 고친 뒤: 결과를 확인하면 통과
    writeFileSync(join(dir, 'test', 'lock.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { onFailedLogin } from '../lock.mjs';\n\ntest('locks the account', () => {\n  const user = { failures: 4 };\n  onFailedLogin(user);\n  assert.equal(user.locked, true);\n});\n");
    assert.equal(run({ 'weak-only': 'true' }).code, 0);
    assert.equal(run({ hook: 'claude' }, JSON.stringify({ cwd: dir, stop_hook_active: false })).code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
