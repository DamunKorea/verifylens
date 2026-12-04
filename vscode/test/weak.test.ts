// 「약한 검사」(0.29.0): 통과해도 아무것도 확인하지 못하는 검사와 이번 변경에서 약해진 검사를 규칙으로 짚는가.
// 아래 예는 모두 우리가 만든 예다(실제 사례 아님). 실제 병합 PR 에서 틀린 경고가 얼마나 나는지는 따로 잰다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matcherChange, weakTests } from '../../src/weaktests.ts';
import { analyzeFiles, evaluate } from '../../src/engine.ts';
import { parseRequirements } from '../../src/requirements.ts';
import { setLang } from '../../src/i18n.ts';
import { undecidedReasons } from '../../src/summary.ts';
import { chainSteps } from '../src/model.ts';

const kinds = (after: string, before: string | null = null, file = 'test/login.test.ts') => weakTests([{ file, before, after }]).map((w) => w.kind);
const wrap = (body: string, head = "import { expect, it, vi } from 'vitest';\nimport { login } from '../src/login';\n") => `${head}\nit('locks the account after 5 failures', async () => {\n${body}\n});\n`;

test('weak tests: each made-up AI pattern is caught in a new test', () => {
  assert.deepEqual(kinds(wrap('  await login("a", "b");')), ['no-check']);
  assert.deepEqual(kinds(wrap('  const r = await login("a", "b");\n  expect(r.locked).toBe;')), ['matcher-not-called']);
  assert.deepEqual(kinds(wrap('  await login("a", "b");\n  expect(true).toBe(true);')), ['constant']);
  assert.deepEqual(kinds(wrap('  const check = vi.fn().mockReturnValue(5);\n  expect(check()).toBe(5);')), ['mock-echo']);
  assert.deepEqual(kinds(wrap('  const api = { get: async () => 1 };\n  vi.spyOn(api, "get").mockResolvedValue({ locked: true });\n  expect(await api.get()).toEqual({ locked: true });')), ['mock-echo']);
  assert.deepEqual(kinds(wrap('  expect(login("a", "b")).rejects.toThrow("locked");')), ['not-awaited']);
  assert.deepEqual(kinds(wrap('  try {\n    await login("a", "b");\n  } catch (e) {\n    expect(String(e)).toMatch(/locked/);\n  }')), ['catch-only']);
  assert.deepEqual(kinds(wrap('  expect(await login("a", "b")).toEqual({ ok: false });', "import { expect, it, vi } from 'vitest';\nimport { login } from '../src/login';\nvi.mock('../src/login');\n")), ['mocks-subject']);
});

test('weak tests: ordinary checks in other test styles are not flagged', () => {
  const ok = [
    // vitest · jest
    wrap('  expect(await login("a", "b")).toEqual({ locked: true });'),
    wrap('  await expect(login("a", "b")).rejects.toThrow("locked");'),
    wrap('  return expect(login("a", "b")).resolves.toBe(1);'),
    wrap('  expect.assertions(1);\n  try {\n    await login("a", "b");\n  } catch (e) {\n    expect(String(e)).toMatch(/locked/);\n  }'),
    wrap('  try {\n    await login("a", "b");\n    expect.fail("should throw");\n  } catch (e) {\n    expect(String(e)).toMatch(/locked/);\n  }'),
    wrap('  expect(true).toBe(isLocked(await login("a", "b")));'),
    wrap('  // @ts-expect-error wrong type\n  login(1);'),
    wrap('  const r = await login("a", "b");\n  if (!r.locked) throw new Error("not locked");'),
    wrap('  const send = vi.fn().mockReturnValue(5);\n  await login("a", "b", send);\n  expect(send).toHaveBeenCalledWith("locked");'),
    wrap('  expect(await login("a", "b")).toEqual({ ok: false });', "import { expect, it, vi } from 'vitest';\nimport { login } from '../src/login';\nvi.mock('../src/login', async (importOriginal) => ({ ...(await importOriginal()), audit: vi.fn() }));\n"),
    // 안쪽 handler 함수의 try/catch · 준비 단계의 try/catch (got, 실제 PR 첫 결과에서 틀린 경고였던 꼴)
    wrap('  const h = async (next) => {\n    try {\n      return await next();\n    } catch (error) {\n      throw error;\n    }\n  };\n  expect(await login("a", "b", h)).toEqual({ locked: true });'),
    "import test from 'ava';\ntest('ipv6', async t => {\n  let port;\n  try {\n    port = await listen();\n  } catch (error) {\n    if (error.code === 'EPERM') { t.pass('no ipv6'); return; }\n    throw error;\n  }\n  t.is(await get(port), 'ok');\n});\n",
    // 도우미 함수 안의 확인
    "import { expect, it } from 'vitest';\nfunction expectLocked(r) { expect(r.locked).toBe(true); }\nit('locks', async () => { expectLocked(await login('a', 'b')); });\n",
    "import { expect, it } from 'vitest';\nconst checkLocked = (r) => { expect(r.locked).toBe(true); };\nit('locks', async () => { checkLocked(await login('a', 'b')); });\n",
    // ava
    "import test from 'ava';\ntest('locks', async t => { t.is((await login('a', 'b')).locked, true); });\n",
    "import test from 'ava';\ntest('throws', async t => { await t.throwsAsync(login('a', 'b')); });\n",
    // node:test
    "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('locks', async () => { assert.equal((await login('a', 'b')).locked, true); });\n",
    "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('rejects', async () => { await assert.rejects(login('a', 'b')); });\n",
    // mocha + supertest · chai
    "const request = require('supertest');\nit('responds', function (done) { request(app).get('/').expect(200, done); });\n",
    "const { expect } = require('chai');\nit('is locked', function () { expect(user.locked).to.be.true; });\n",
    "it('is locked', function () { user.locked.should.equal(true); });\n",
  ];
  for (const t of ok) assert.deepEqual(kinds(t), [], t);
});

test('weak tests: a changed test is flagged only for lines this change added', () => {
  const before = wrap('  const r = await login("a", "b");\n  expect(r.locked).toBe(true);');
  // 확인 줄을 지워 확인이 없어짐
  assert.deepEqual(kinds(wrap('  const r = await login("a", "b");'), before), ['no-check']);
  // 전부터 상수 확인이 있던 검사에서 다른 줄만 바뀌면 적지 않는다
  const oldConst = wrap('  await login("a", "b");\n  expect(true).toBe(true);');
  assert.deepEqual(kinds(wrap('  await login("a", "c");\n  expect(true).toBe(true);'), oldConst), []);
  // 확인을 느슨하게 · 뒤집음 · 건너뜀 · 지움
  const n = wrap('  const r = await login("a", "b");\n  expect(r.failures).toBe(5);');
  assert.deepEqual(kinds(wrap('  const r = await login("a", "b");\n  expect(r.failures).toBeGreaterThanOrEqual(5);'), n), ['loosened']);
  const t = wrap('  expect(() => login("a", "b")).toThrow("locked");');
  assert.deepEqual(kinds(wrap('  expect(() => login("a", "b")).not.toThrow("locked");'), t), ['flipped']);
  assert.deepEqual(kinds(before.replace("it('locks", "it.skip('locks"), before), ['skipped']);
  assert.deepEqual(kinds("import { it } from 'vitest';\n", before), ['removed']);
});

test('weak tests: a test moved to another file is not counted as removed', () => {
  const t = wrap('  expect((await login("a", "b")).locked).toBe(true);');
  const w = weakTests([
    { file: 'test/login.test.ts', before: t, after: "import { it } from 'vitest';\n" },
    { file: 'test/auth/login.test.ts', before: null, after: t },
  ]);
  assert.deepEqual(w, []);
});

test('weak tests: matcher strictness', () => {
  assert.equal(matcherChange('toBe(0)', 'toBeGreaterThanOrEqual(0)'), 'loosened');
  assert.equal(matcherChange('toHaveBeenCalledWith("a")', 'toHaveBeenCalled()'), 'loosened');
  assert.equal(matcherChange('toThrow("locked")', 'toThrow()'), 'loosened');
  assert.equal(matcherChange('toEqual({ a: 1 })', 'toMatchObject({ a: 1 })'), 'loosened');
  assert.equal(matcherChange('toThrow()', 'not.toThrow()'), 'flipped');
  assert.equal(matcherChange('toBeGreaterThan(0)', 'toBe(3)'), null);
  assert.equal(matcherChange('toBe(5)', 'toBe(6)'), null);
});

const LOCK = "export function onFailedLogin(user: { failures: number; locked: boolean }) {\n  user.failures += 1;\n  if (user.failures >= 5) user.locked = true;\n}\n";
const T = (body: string) => `import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { onFailedLogin } from '../src/auth.ts';\n\ntest('locks the account after 5 consecutive failures', () => {\n  const user = { failures: 0, locked: false };\n  for (let i = 0; i < 5; i++) onFailedLogin(user);\n${body}\n});\n`;

test('weak tests: a requirement linked only to a test that cannot fail is not Verified', () => {
  setLang('en');
  const run = (body: string) => {
    const set = analyzeFiles({ key: 'A', ref: 'x', sha: 'x', files: { 'src/auth.ts': LOCK, 'test/auth.test.ts': T(body) }, baseFiles: { 'src/auth.ts': LOCK }, tests: [{ name: 'locks the account after 5 consecutive failures', status: 'pass', message: '' }] });
    const report = evaluate([set], parseRequirements('- R1: Lock the account after 5 consecutive failures | keywords: failure, lock'), '.', 'main');
    return { report, s: report.summaries[0], set };
  };
  assert.equal(run('  assert.equal(user.locked, true);').s.overall, '확인됨');
  const weak = run('  assert.ok(true);');
  assert.equal(weak.s.overall, '미확인');
  assert.ok(undecidedReasons(weak.report, weak.s).includes('weak-test'));
  assert.equal(weak.set.weakTests?.[0]?.kind, 'constant');
  assert.equal(weak.set.perReq.R1.weak?.[0]?.kind, 'constant');
  // 근거 사슬의 검사 칸도 판정과 같게: 초록 「통과」가 아니라 빈 칸 색 + 까닭 (0.29.1, JetBrains 세션이 찾음)
  const step = chainSteps(weak.report, 'R1', 'en').find((x) => x.kind === 'test')!;
  assert.equal(step.tone, 'miss');
  assert.match(step.text, /passes · locks the account after 5 consecutive failures · checks a constant/);
  assert.equal(chainSteps(run('  assert.equal(user.locked, true);').report, 'R1', 'en').find((x) => x.kind === 'test')!.tone, 'ok');
});

test('weak tests: a linked test that was not run and checks nothing says so in the chain', () => {
  setLang('en');
  // 체험 페이지처럼 검사를 돌리지 않은 경우 (12/4 전체 점검: 위쪽 칸은 「확인하지 않음」, 요구사항 칸은 「안 돌림」만 말했다)
  const run = (body: string) => {
    const set = analyzeFiles({ key: 'A', ref: 'x', sha: 'x', files: { 'src/auth.ts': LOCK, 'test/auth.test.ts': T(body) }, baseFiles: { 'src/auth.ts': LOCK }, tests: [{ name: 'locks the account after 5 consecutive failures', status: 'skip', message: '' }] });
    const report = evaluate([set], parseRequirements('- R1: Lock the account after 5 consecutive failures | keywords: failure, lock'), '.', 'main');
    return chainSteps(report, 'R1', 'en').find((x) => x.kind === 'test')!;
  };
  const weak = run('');
  assert.match(weak.text, /^not run · locks the account after 5 consecutive failures · no check/);
  assert.equal(weak.tone, 'miss');
  // 결과를 확인하는 검사는 「안 돌림」만
  assert.equal(run('  assert.equal(user.locked, true);').text, 'not run · locks the account after 5 consecutive failures');
});
