// 「한 칸 틀려 보기」(--nudge, 0.32.0): 근거 줄을 한 칸 틀리게 바꾸고 관련 검사만 다시 돌린다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCi } from '../../src/ci.ts';
import type { CiIO } from '../../src/ci.ts';
import { codeNames, findSites, isGenerated, makeReach, memberFns, restoreLeftover } from '../../src/nudge.ts';
import { setLang } from '../../src/i18n.ts';

test('nudge: sites come boundary first, only on changed lines, never an index', () => {
  const code = ['export function f(u, arr) {', '  u.n += 1;', '  if (u.n > 5 && u.ok === true) return 0x7fffffff;', '  return arr[0];', '}', ''].join('\n');
  const all = findSites('a.ts', code, { startLine: 1, endLine: 5 }, null, { numbers: [5], constraints: [] });
  assert.deepEqual(
    all.map((s) => [s.from, s.to, s.rank]),
    [
      ['5', '6', 0],
      ['>', '>=', 1],
      ['1', '2', 2],
      ['0x7fffffff', '0x80000000', 2],
      ['===', '!==', 3],
      ['true', 'false', 4],
      ['u.n > 5 && u.ok === true', '!(u.n > 5 && u.ok === true)', 5],
    ],
  );
  // 바뀐 줄만: 2번 줄의 1 하나. 4번 줄은 목록의 번호(arr[0])뿐이라 바꿔 볼 곳이 없다
  assert.deepEqual(findSites('a.ts', code, { startLine: 1, endLine: 5 }, new Set([2]), { numbers: [5], constraints: [] }).map((s) => s.from), ['1']);
  assert.deepEqual(findSites('a.ts', code, { startLine: 1, endLine: 5 }, new Set([4]), { numbers: [5], constraints: [] }), []);
  // 바꾼 글의 자리: 앞에 BOM 이 있어도 같은 글을 가리킨다
  const bom = '﻿' + code;
  const s = findSites('a.ts', bom, { startLine: 1, endLine: 5 }, null, { numbers: [5], constraints: [] })[0];
  assert.equal(bom.slice(s.start, s.end), '5');
});

test('nudge: a call with no condition or number can be removed instead (rank 6), never super()', () => {
  const code = ['class A extends B {', '  constructor() { super(); }', '  orPeek(f) {', '    try {', '      f(this.error);', '    } catch (e) {}', '    return this;', '  }', '}', ''].join('\n');
  const s = findSites('a.ts', code, { startLine: 1, endLine: 9 }, null, { numbers: [], constraints: [] });
  assert.deepEqual(
    s.map((x) => [x.from, x.to, x.rank]),
    [['f(this.error)', 'void 0', 6]],
  );
});

test('nudge: names a requirement gives for code, and built files', () => {
  assert.deepEqual(codeNames('Keys: `readKey` uses an `indexOf` loop. `quoteKey` and `checkKey` have fast paths'), ['readKey', 'quoteKey', 'checkKey']);
  assert.deepEqual(codeNames('Add early-return guards in proto.zone and d.zone so that invalid Foo.js values do not throw'), ['proto', 'zone', 'Foo']);
  assert.deepEqual(codeNames('avoid exponential notation in Span#toText'), ['Span', 'toText']);
  assert.deepEqual(codeNames('Add orPeek method to peek at the error track'), ['orPeek']);
  assert.deepEqual(codeNames('Anything outside the strict `YYYY-MM-DDTHH:mm:ss.sssZ` shape, and `-0`'), []);
  assert.deepEqual(codeNames('Lock the account after 5 consecutive failures'), []);
  // 검사 이름과 견줄 때는 끝 이름만 (Span 만 같은 검사까지 묶지 않게)
  assert.deepEqual(codeNames('avoid exponential notation in Span#toText', true), ['toText']);
  assert.deepEqual(codeNames('Add early-return guards in proto.zone and d.zone', true), ['zone']);
  const plugin = ['export default (o, c, d) => {', '  const proto = c.prototype', '  proto.zone = function (timezone) {', '    if (!this.isValid()) return this', '    return timezone', '  }', '  d.zone = (input) => input', '  const api = { keep: function () { return 1 }, short() { return 2 } }', '  function named() {}', '}', ''].join('\n');
  assert.deepEqual(memberFns('index.js', plugin), [
    { fn: 'proto.zone', startLine: 3, endLine: 6 },
    { fn: 'd.zone', startLine: 7, endLine: 7 },
    { fn: 'keep', startLine: 8, endLine: 8 },
    { fn: 'short', startLine: 8, endLine: 8 },
  ]);
  assert.equal(isGenerated('dist/pkg.basic.cjs'), true);
  assert.equal(isGenerated('packages/a/build/index.js'), true);
  assert.equal(isGenerated('lib/pkg.min.mjs'), true);
  assert.equal(isGenerated('src/one-line.js', 'var a=1;'.repeat(400)), true);
  assert.equal(isGenerated('lib/helpers/joinParts.js', 'const x = 1;\n'), false);
});

test('nudge: a test reaches a file only through imports it really follows (relative, .js → .ts, own package name)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vl-reach-'));
  try {
    const put = (f: string, t: string) => {
      mkdirSync(join(dir, f, '..'), { recursive: true });
      writeFileSync(join(dir, f), t);
    };
    put('package.json', JSON.stringify({ name: 'pkg', exports: { '.': { import: './dist/pkg.mjs' } } }));
    put('src/index.ts', "export * from './plainer.js';\n");
    put('src/plainer.ts', 'export const a = 1;\n');
    put('dist/pkg.mjs', 'export const a = 1;\n');
    put('test/src.test.ts', "import { a } from '../src/index';\n");
    put('test/dist.test.js', "import Pkg from '../dist/pkg.mjs';\n");
    put('test/self.test.js', "const p = require('pkg');\n");
    const reach = makeReach(dir, ['package.json', 'src/index.ts', 'src/plainer.ts', 'dist/pkg.mjs', 'test/src.test.ts', 'test/dist.test.js', 'test/self.test.js']);
    assert.equal(reach('test/src.test.ts', 'src/plainer.ts'), true);
    assert.equal(reach('test/dist.test.js', 'src/plainer.ts'), false);
    assert.equal(reach('test/dist.test.js', 'dist/pkg.mjs'), true);
    assert.equal(reach('test/self.test.js', 'dist/pkg.mjs'), true);
    assert.equal(reach('test/self.test.js', 'src/plainer.ts'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function prRepo(testLines: string[], o: { from?: string; built?: boolean; baseTests?: string[] } = {}): { dir: string; g: (...a: string[]) => string } {
  const dir = mkdtempSync(join(tmpdir(), 'vl-nudge-'));
  const g = (...a: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'test@example.com');
  g('config', 'user.name', 'test');
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n');
  writeFileSync(join(dir, 'lock.mjs'), 'export function onFailedLogin(user) {\n  user.failures += 1;\n}\n');
  const testHead = ["import { test } from 'node:test';", "import assert from 'node:assert';", `import { onFailedLogin } from '${o.from ?? '../lock.mjs'}';`, ''];
  if (o.baseTests) {
    mkdirSync(join(dir, 'test'));
    writeFileSync(join(dir, 'test', 'lock.test.mjs'), [...testHead, ...o.baseTests, ''].join('\n'));
  }
  g('add', '.');
  g('commit', '-q', '-m', 'base');
  g('checkout', '-q', '-b', 'feat');
  const locked = 'export function onFailedLogin(user) {\n  user.failures += 1;\n  if (user.failures >= 5) user.locked = true;\n}\n';
  writeFileSync(join(dir, 'lock.mjs'), locked);
  if (o.built) {
    mkdirSync(join(dir, 'dist'));
    writeFileSync(join(dir, 'dist', 'lock.mjs'), locked);
  }
  mkdirSync(join(dir, 'test'), { recursive: true });
  writeFileSync(join(dir, 'test', 'lock.test.mjs'), [...testHead, ...(o.baseTests ?? []), ...testLines, ''].join('\n'));
  g('add', '.');
  g('commit', '-q', '-m', 'lock after 5');
  return { dir, g };
}

function runPr(dir: string, g: (...a: string[]) => string): { code: number; text: string } {
  const keep = process.env.VL_FAKE_PR;
  process.env.VL_FAKE_PR = JSON.stringify({
    number: 7,
    title: 'Lock accounts',
    url: 'https://example.test/pr/7',
    baseRefName: 'main',
    headRefOid: g('rev-parse', 'HEAD'),
    body: '## Requirements\n- Lock the account after 5 consecutive failures\n',
    closingIssuesReferences: [],
  });
  try {
    const out: string[] = [];
    const sink: CiIO = { out: (s) => void out.push(s), err: (s) => void out.push(s) };
    // 테스트 명령은 정하지 않는다: node:test 를 알아내고, 한 칸 틀려 볼 때는 짝인 검사 파일만 돌린다
    const code = runCi({ repo: dir, pr: '7', gh: join(import.meta.dirname, 'fakegh.mjs'), 'run-tests': 'true', nudge: 'true' }, undefined, sink);
    return { code, text: out.join('\n') };
  } finally {
    if (keep === undefined) delete process.env.VL_FAKE_PR;
    else process.env.VL_FAKE_PR = keep;
  }
}

test('ci --pr --nudge: a test that hits the edge guards the line; the file is put back', () => {
  setLang('en');
  const { dir, g } = prRepo([
    "test('locks the account after 5 consecutive failures', () => {",
    '  const user = { failures: 0, locked: false };',
    '  for (let i = 0; i < 5; i++) onFailedLogin(user);',
    '  assert.equal(user.locked, true);',
    '});',
  ]);
  try {
    const before = readFileSync(join(dir, 'lock.mjs'), 'utf8');
    // GitHub 작업 요약에도 「한 칸 틀려 보기」 칸이 붙는다 (바꾼 줄의 전 → 뒤)
    const summary = join(dir, '.git', 'step-summary.md');
    const keep = process.env.GITHUB_STEP_SUMMARY;
    process.env.GITHUB_STEP_SUMMARY = summary;
    let res: { code: number; text: string };
    try {
      res = runPr(dir, g);
    } finally {
      if (keep === undefined) delete process.env.GITHUB_STEP_SUMMARY;
      else process.env.GITHUB_STEP_SUMMARY = keep;
    }
    const { code, text } = res;
    assert.equal(code, 0, text);
    assert.match(text, /R1 · Verified — Lock the account after 5 consecutive failures/);
    assert.match(text, /✓ Nudged one step: lock\.mjs:3 5 → 6 made 1 test\(s\) fail — they guard this line: "locks the account after 5 consecutive failures"/);
    const md = readFileSync(summary, 'utf8');
    assert.match(md, /### Nudged one step/);
    assert.match(md, /\| \*\*R1\*\* \| ✓ \| `lock\.mjs:3`<br>`if \(user\.failures >= 5\) user\.locked = true;` →<br>`if \(user\.failures >= 6\) user\.locked = true;` \|/);
    assert.equal(readFileSync(join(dir, 'lock.mjs'), 'utf8'), before);
    assert.equal(g('status', '--porcelain', '--', 'lock.mjs'), '');
    assert.equal(existsSync(join(dir, '.git', 'verifylens-nudge.json')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci --pr --nudge: tests that pass either way do not guard the line, so it is not Verified', () => {
  setLang('en');
  // 10번 실패시켜 잠김만 본다: 6번째에 잠가도, > 로 바꿔도 통과한다
  const { dir, g } = prRepo([
    "test('locks the account after 5 consecutive failures', () => {",
    '  const user = { failures: 0, locked: false };',
    '  for (let i = 0; i < 10; i++) onFailedLogin(user);',
    '  assert.equal(user.locked, true);',
    '});',
  ]);
  try {
    const { text } = runPr(dir, g);
    assert.match(text, /R1 · Not verified \(tests still pass when this line is off by one step\) — Lock the account after 5 consecutive failures/);
    assert.match(text, /⚠ Nudged one step: lock\.mjs:3 5 → 6 · lock\.mjs:3 >= → > — all 1 test\(s\) for this requirement still pass \(no test guards this line\)/);
    assert.equal(g('status', '--porcelain', '--', 'lock.mjs'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci --pr --nudge: tests that read a built copy cannot see the source, so it never says "no test guards this line"', () => {
  setLang('en');
  const { dir, g } = prRepo(
    [
      "test('locks the account after 5 consecutive failures', () => {",
      '  const user = { failures: 0, locked: false };',
      '  for (let i = 0; i < 10; i++) onFailedLogin(user);',
      '  assert.equal(user.locked, true);',
      '});',
    ],
    { from: '../dist/lock.mjs', built: true },
  );
  try {
    const { text } = runPr(dir, g);
    assert.doesNotMatch(text, /no test guards this line/);
    assert.match(text, /Could not nudge: (this requirement’s tests don’t load that file|the evidence is in a built file)/);
    assert.equal(g('status', '--porcelain', '--untracked-files=no'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci --pr --nudge: when the PR wrote a test for the requirement, only that test failing counts', () => {
  setLang('en');
  // 원래 있던 검사(5번)는 실패하지만, PR 이 쓴 검사(10번)는 그대로 통과한다
  const { dir, g } = prRepo(
    [
      "test('locks the account after 5 consecutive failures, ten tries', () => {",
      '  const user = { failures: 0, locked: false };',
      '  for (let i = 0; i < 10; i++) onFailedLogin(user);',
      '  assert.equal(user.locked, true);',
      '});',
    ],
    {
      baseTests: [
        "test('account lock after 5 consecutive failures', () => {",
        '  const user = { failures: 0, locked: false };',
        '  for (let i = 0; i < 5; i++) onFailedLogin(user);',
        '  assert.equal(user.locked, true);',
        '});',
      ],
    },
  );
  try {
    const { text } = runPr(dir, g);
    assert.match(text, /✓ Nudged one step: lock\.mjs:3 5 → 6 made 1 test\(s\) fail — they guard this line: "account lock after 5 consecutive failures" \(the tests this PR wrote for this requirement still pass, so the verdict does not use them\)/);
    assert.equal(g('status', '--porcelain', '--untracked-files=no'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nudge: a file left changed by a stopped run is put back next time', () => {
  const { dir, g } = prRepo(["test('x', () => {});"]);
  try {
    const original = readFileSync(join(dir, 'lock.mjs'), 'utf8');
    writeFileSync(join(dir, 'lock.mjs'), original.replace('>= 5', '>= 6'));
    writeFileSync(join(dir, '.git', 'verifylens-nudge.json'), JSON.stringify({ file: 'lock.mjs', text: original }));
    assert.equal(restoreLeftover(dir), 'lock.mjs');
    assert.equal(readFileSync(join(dir, 'lock.mjs'), 'utf8'), original);
    assert.equal(existsSync(join(dir, '.git', 'verifylens-nudge.json')), false);
    assert.equal(restoreLeftover(dir), null);
    assert.equal(g('status', '--porcelain'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
