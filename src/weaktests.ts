// 이번 변경에서 더하거나 바꾼 검사 가운데 약한 것을 규칙으로 찾는다 (0.29.0).
// AI 가 쓴 테스트에서 자주 보이는 꼴: 확인 줄 없음 · 괄호 없는 확인(toBe;) · 상수 확인 · 방금 정한 가짜 값을 그대로 확인 ·
// 기다리지 않는 비동기 확인 · catch 안에서만 확인 · 검사하는 파일 자체를 가짜로 바꿈 · 확인을 느슨하게 · 뒤집음 · 건너뜀 · 지움.
// 「모두 통과」가 아무것도 말해 주지 않는 검사를 사람과 에이전트가 바로 보게 한다. LLM 없이 같은 입력이면 같은 결과다.
import ts from 'typescript';
import { diffTestFile, parseTestFile, testCalls } from './testedits.ts';
import type { WeakKind, WeakTest } from './types.ts';
import { weakTestsPy } from './weakpy.ts';

/** 통과해도 아무것도 확인하지 못하는 꼴. 이것뿐인 검사는 판정 근거로 쓰지 않는다 */
export const CANT_FAIL: ReadonlySet<WeakKind> = new Set<WeakKind>(['no-check', 'matcher-not-called', 'mock-typo', 'constant', 'mock-echo', 'not-awaited']);

/** 실행 결과의 검사 이름과 파일 속 검사 이름이 같은가 (엔진의 검사 잇기 · 근거 사슬이 같은 규칙을 쓴다) */
export const sameTestName = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/\s*>\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const x = n(a);
  const y = n(b);
  if (x === y) return true;
  // 「describe 이름 + 검사 이름」 꼴: 짧은 쪽이 세 낱말 이상일 때만 (「rejects」 하나로 아무 검사나 잇지 않게)
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.split(' ').length >= 3 && long.endsWith(' ' + short);
};

/** 이 검사(이름)가 결과를 확인하지 않는 꼴인가 */
export const cantFailTest = (name: string, weak: readonly WeakTest[]) =>
  weak.some((w) => CANT_FAIL.has(w.kind) && !!w.full && (sameTestName(name, w.full) || sameTestName(name, w.title)));

type Finding = { kind: WeakKind; node: ts.Node; detail?: string };

const isFn = (n: ts.Node | undefined): n is ts.ArrowFunction | ts.FunctionExpression => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));

/** 값이 고정된 글: true · 1 · 'a' · null · undefined · -1 */
function isConstant(e: ts.Expression | undefined): boolean {
  if (!e) return false;
  if (ts.isParenthesizedExpression(e)) return isConstant(e.expression);
  if (ts.isPrefixUnaryExpression(e)) return isConstant(e.operand);
  return (
    e.kind === ts.SyntaxKind.TrueKeyword ||
    e.kind === ts.SyntaxKind.FalseKeyword ||
    e.kind === ts.SyntaxKind.NullKeyword ||
    ts.isNumericLiteral(e) ||
    ts.isStringLiteral(e) ||
    ts.isNoSubstitutionTemplateLiteral(e) ||
    (ts.isIdentifier(e) && e.text === 'undefined')
  );
}

/** expect(…) 부르기를 사슬 맨 안쪽에서 찾는다: expect(x).not.resolves.toBe(1) → expect(x) */
function expectRoot(e: ts.Expression): ts.CallExpression | null {
  let cur: ts.Expression = e;
  for (;;) {
    if (ts.isCallExpression(cur)) {
      if (ts.isIdentifier(cur.expression) && cur.expression.text === 'expect') return cur;
      cur = cur.expression;
    } else if (ts.isPropertyAccessExpression(cur)) cur = cur.expression;
    else if (ts.isNonNullExpression(cur) || ts.isParenthesizedExpression(cur)) cur = cur.expression;
    else return null;
  }
}

/** 사슬에 든 속성 이름들: expect(x).not.resolves.toBe → ['toBe','resolves','not'] */
function chainNames(e: ts.Expression): string[] {
  const out: string[] = [];
  let cur: ts.Expression = e;
  for (;;) {
    if (ts.isCallExpression(cur)) cur = cur.expression;
    else if (ts.isPropertyAccessExpression(cur)) {
      out.push(cur.name.text);
      cur = cur.expression;
    } else return out;
  }
}

const MATCHER = /^to[A-Z]\w*$/;
/** 확인하는 부르기: expect · assert · should 로 시작하거나(expectError · assertEquals), supertest 의 .expect(…), sinon.assert … */
const CHECK_CALLEE = /^(?:expect|assert|should|expectTypeOf|assertType)\b|^(?:expect|assert|verify|ensure|should)[A-Z]\w*$|\.(?:expect|should|assert)\b|^(?:sinon|chai)\.(?:assert|expect)\b/;
/** ava · tap · node:test 의 t.… 가운데 확인이 아닌 것 */
const T_NOT_CHECK = /^(?:pass|plan|log|teardown|context|timeout|skip|todo|diagnostic|test|before|beforeEach|after|afterEach|mock|title|name|signal|runOnly|fail)$/;

/** 파일 안에서 확인을 담은 도우미 함수의 이름 (function checkUser(…) { expect(…) } · const expectOk = (…) => …) */
function checkingHelpers(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  // t.… 는 넣지 않는다: 검사 도구의 짐(t.fetch)도 t 라는 이름을 쓴다 (h3, 실제 PR)
  const has = (n: ts.Node) => /\bexpect\s*\(|\bassert(?:\.\w+)?\s*\(|\.should\b|\bthrow\b/.test(n.getText(sf));
  const visit = (n: ts.Node) => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body && has(n.body)) out.add(n.name.text);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && isFn(n.initializer) && has(n.initializer.body)) out.add(n.name.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** 이 부르기가 확인인가 */
function isCheck(call: ts.CallExpression, tName: string | null, helpers: Set<string>): boolean {
  const callee = call.expression.getText();
  if (CHECK_CALLEE.test(callee)) return true;
  if (ts.isIdentifier(call.expression) && helpers.has(call.expression.text)) return true;
  if (tName && ts.isPropertyAccessExpression(call.expression)) {
    // t.is(…) · t.assert.equal(…) · t.throws(…)
    let root: ts.Expression = call.expression;
    const names: string[] = [];
    while (ts.isPropertyAccessExpression(root)) {
      names.unshift(root.name.text);
      root = root.expression;
    }
    if (ts.isIdentifier(root) && root.text === tName && names.length && !T_NOT_CHECK.test(names[0])) return true;
  }
  return false;
}

const lineOf = (sf: ts.SourceFile, n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
const lineText = (sf: ts.SourceFile, n: ts.Node) => sf.text.split('\n')[lineOf(sf, n) - 1]?.trim() ?? '';
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 검사 하나(it · test 부르기)의 약한 꼴 */
function findInTest(sf: ts.SourceFile, call: ts.CallExpression, helpers: Set<string>): Finding[] {
  const body = [...call.arguments].reverse().find(isFn);
  if (!body) return [];
  const p0 = body.parameters[0];
  const tName = p0 && ts.isIdentifier(p0.name) ? p0.name.text : null;
  const out: Finding[] = [];
  let checks = 0;
  const bodyText = body.body.getText(sf);
  // 타입 검사(@ts-expect-error)와 직접 던지는 것(throw)도 확인으로 친다
  if (/@ts-expect-error/.test(bodyText)) checks++;

  // 가짜 함수가 돌려줄 값: m.mockReturnValue(5) · vi.fn(() => 5) · vi.spyOn(api, 'get').mockResolvedValue(x)
  const mockValue = new Map<string, { value: string; async: boolean }>();
  const setMock = (key: string, value: ts.Expression, async: boolean) => mockValue.set(norm(key), { value: norm(value.getText(sf)), async });
  const mockKey = (e: ts.Expression): string | null => {
    if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) return e.getText(sf);
    // vi.spyOn(obj, 'm') → obj.m · vi.mocked(fn) → fn
    if (ts.isCallExpression(e)) {
      const c = e.expression.getText(sf);
      const [a, b] = e.arguments;
      if (/^(?:vi|jest)\.spyOn$/.test(c) && a && b && ts.isStringLiteral(b)) return `${a.getText(sf)}.${b.text}`;
      if (/^(?:vi|jest)\.mocked$/.test(c) && a) return a.getText(sf);
    }
    return null;
  };
  const RETURNS = /^mock(Resolved|Return)Value(Once)?$/;

  const visit = (n: ts.Node, nested: boolean) => {
    if (ts.isThrowStatement(n)) checks++;
    // catch 안에서만 확인: 검사 몸통의 try 만 본다(안쪽 handler 함수의 try 는 검사의 흐름이 아니다).
    // catch 의 throw 는 확인이 아니고(다시 던짐), 검사의 확인이 모두 그 catch 안에 있을 때만 (got, 실제 PR 첫 결과에서 틀린 경고 셋)
    if (ts.isTryStatement(n) && !nested && n.catchClause) {
      const tryChecks = countCalls(n.tryBlock);
      const catchChecks = countCalls(n.catchClause.block);
      const failInTry = /\b(?:fail|expect\.fail|assert\.fail)\s*\(|\bthrow\b/.test(n.tryBlock.getText(sf));
      const planned = /\bexpect\.(?:assertions|hasAssertions)\s*\(|\bt\.plan\s*\(/.test(bodyText);
      if (catchChecks > 0 && tryChecks === 0 && catchChecks === countCalls(body.body) && !failInTry && !planned) out.push({ kind: 'catch-only', node: n });
    }
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isCallExpression(n.initializer)) {
      // const m = vi.fn(() => 5) · const m = vi.fn().mockReturnValue(5)
      const init = n.initializer;
      const c = init.expression.getText(sf);
      if (/^(?:vi|jest)\.fn$/.test(c) && isFn(init.arguments[0]) && !ts.isBlock(init.arguments[0].body)) setMock(n.name.text, init.arguments[0].body as ts.Expression, false);
      if (ts.isPropertyAccessExpression(init.expression) && RETURNS.test(init.expression.name.text) && init.arguments[0] && /^(?:vi|jest)\.fn\(\)$/.test(init.expression.expression.getText(sf)))
        setMock(n.name.text, init.arguments[0], init.expression.name.text.startsWith('mockResolved'));
    }
    if (ts.isCallExpression(n)) {
      if (isCheck(n, tName, helpers) && !(ts.isPropertyAccessExpression(n.parent) && ts.isCallExpression(n.parent.parent) && n.parent.parent.expression === n.parent)) {
        checks++;
        // assert(true) · assert.equal(1, 1) · t.is('a', 'a'): 견주는 값이 모두 고정 (메시지 글은 셋째 자리)
        const head = n.expression.getText(sf);
        const vals = n.arguments.slice(0, 2);
        // 도우미 함수(fetchLang('en'))는 견주는 것이 아니다: assert … · should … · t.… 만 본다
        const api = /^(?:assert|should)\b/.test(head) || (!!tName && head.startsWith(`${tName}.`));
        if (api && !/\b(?:fail|pass)$/.test(head) && vals.length && vals.every((a) => isConstant(a)) && !(vals.length === 1 && /\b(?:equal|is|deepEqual|strictEqual|notEqual|same|not)$/.test(head)))
          out.push({ kind: 'constant', node: n });
      }
      // m.mockReturnValue(5) · vi.spyOn(a, 'b').mockResolvedValue(x)
      if (ts.isPropertyAccessExpression(n.expression) && RETURNS.test(n.expression.name.text) && n.arguments[0]) {
        const key = mockKey(n.expression.expression);
        if (key) setMock(key, n.arguments[0], n.expression.name.text.startsWith('mockResolved'));
      }
      const root = expectRoot(n);
      if (root && n !== root && ts.isPropertyAccessExpression(n.expression) && MATCHER.test(n.expression.name.text)) {
        const subject = root.arguments[0];
        // 상수 확인: expect(true).toBe(true) · expect(1).toBeTruthy() (기대값이 계산이면 보통의 확인이다: expect(true).toBe(isValid(x)))
        if (isConstant(subject) && n.arguments.every((a) => isConstant(a))) out.push({ kind: 'constant', node: n });
        // 가짜 값 그대로: m.mockReturnValue(5); expect(m()).toBe(5)
        let inner = subject;
        while (inner && (ts.isAwaitExpression(inner) || ts.isParenthesizedExpression(inner))) inner = inner.expression;
        if (inner && ts.isCallExpression(inner)) {
          const mv = mockValue.get(norm(inner.expression.getText(sf)));
          const expected = n.arguments[0];
          if (mv && expected && norm(expected.getText(sf)) === mv.value) out.push({ kind: 'mock-echo', node: n, detail: mv.value });
        }
      }
      // 기다리지 않는 비동기 확인: expect(p).resolves.toBe(1); · assert.rejects(p); · t.throwsAsync(p);
      if (ts.isExpressionStatement(n.parent) && n.parent.expression === n) {
        const names = chainNames(n.expression);
        const callee = n.expression.getText(sf);
        const asyncExpect = !!expectRoot(n) && (names.includes('resolves') || names.includes('rejects'));
        const asyncAssert = /^assert\.(?:rejects|doesNotReject)$/.test(callee) || (!!tName && new RegExp(`^${tName}\\.(?:throwsAsync|notThrowsAsync)$`).test(callee));
        // p.then(v => expect(v)…) 를 기다리지도 돌려주지도 않음 (done 을 받는 검사는 뺀다)
        const thenCheck = names[0] === 'then' && n.arguments.some((a) => isFn(a) && countChecks(a.body) > 0) && !/\bdone\b/.test(body.parameters.map((p) => p.getText(sf)).join(','));
        if (asyncExpect || asyncAssert || thenCheck) out.push({ kind: 'not-awaited', node: n });
      }
    }
    // 괄호 없는 확인: expect(x).toBe; · expect(x).toBeTruthy;
    if (ts.isPropertyAccessExpression(n) && MATCHER.test(n.name.text) && !(ts.isCallExpression(n.parent) && n.parent.expression === n) && !ts.isPropertyAccessExpression(n.parent) && expectRoot(n.expression))
      out.push({ kind: 'matcher-not-called', node: n });
    const inner = nested || ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);
    ts.forEachChild(n, (c) => visit(c, inner));
  };
  const counter = (withThrow: boolean) => (n: ts.Node): number => {
    let k = 0;
    const v = (x: ts.Node) => {
      if (withThrow && ts.isThrowStatement(x)) k++;
      if (ts.isCallExpression(x) && isCheck(x, tName, helpers)) k++;
      ts.forEachChild(x, v);
    };
    v(n);
    return k;
  };
  /** 확인 줄 수 (throw 도 셈) · 확인 부르기 수 (throw 는 빼고) */
  const countChecks = counter(true);
  const countCalls = counter(false);
  visit(body.body, false);
  if (checks === 0) out.push({ kind: 'no-check', node: call });
  return out;
}

/** 파일 · 경로의 밑 이름: src/login.ts · ./login.js · __tests__/login.test.ts → login */
const stem = (p: string) =>
  p
    .replace(/\\/g, '/')
    .replace(/\/index(?:\.\w+)?$/, '')
    .split('/')
    .pop()!
    .replace(/\.(?:m|c)?[jt]sx?$/, '')
    .replace(/\.(?:test|spec)$/, '');

/** vi.mock('./login') 처럼 검사하는 파일 자체를 통째로 가짜로 바꿈 (원래 것을 가져와 일부만 바꾸는 것은 뺀다) */
function mocksSubject(file: string, sf: ts.SourceFile): ts.CallExpression[] {
  const own = stem(file);
  const out: ts.CallExpression[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && /^(?:vi|jest)\.(?:mock|doMock)$/.test(n.expression.getText(sf))) {
      const [path, factory] = n.arguments;
      if (path && ts.isStringLiteral(path) && path.text.startsWith('.') && stem(path.text) === own) {
        const partial = factory && /\b(?:importOriginal|importActual|requireActual)\b/.test(factory.getText(sf));
        if (!partial) out.push(n);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** 확인 방법의 엄하기: 3 = 값까지 봄, 2 = 일부만 봄, 1 = 있기만 하면 됨 */
const STRICT = new Set(['toBe', 'toEqual', 'toStrictEqual', 'toHaveBeenCalledWith', 'toHaveBeenNthCalledWith', 'toHaveBeenLastCalledWith', 'toHaveBeenCalledOnceWith', 'toHaveBeenCalledTimes', 'toHaveLength', 'toBeNull', 'toBeUndefined', 'toBeNaN', 'toMatchSnapshot', 'toMatchInlineSnapshot', 'toThrowErrorMatchingSnapshot', 'toThrowErrorMatchingInlineSnapshot']);
const PARTIAL = new Set(['toMatchObject', 'toContain', 'toContainEqual', 'toMatch', 'toBeCloseTo', 'toBeInstanceOf', 'toHaveBeenCalledOnce', 'toHaveProperty', 'toThrow', 'toThrowError']);
const LOOSE = new Set(['toBeGreaterThan', 'toBeGreaterThanOrEqual', 'toBeLessThan', 'toBeLessThanOrEqual', 'toBeTruthy', 'toBeFalsy', 'toBeDefined', 'toHaveBeenCalled', 'toBeTypeOf']);

function parseMatcher(m: string): { not: boolean; name: string; args: number } | null {
  const x = m.replace(/^(?:resolves|rejects)\./, '').match(/^(not\.)?(to\w+)\s*\(([\s\S]*)\)$/);
  if (!x) return null;
  const inner = x[3].trim();
  return { not: !!x[1], name: x[2], args: inner ? inner.split(',').length : 0 };
}
function rank(m: { not: boolean; name: string; args: number }): number {
  if (m.not) return 1;
  // toThrow('message') · toHaveProperty('a', 1) 은 값까지 본다
  if ((m.name === 'toThrow' || m.name === 'toThrowError') && m.args > 0) return 3;
  if (m.name === 'toHaveProperty' && m.args > 1) return 3;
  if (STRICT.has(m.name)) return 3;
  if (PARTIAL.has(m.name)) return 2;
  if (LOOSE.has(m.name)) return 1;
  return 0;
}
/** 바뀐 확인 방법이 느슨해졌는가 · 뒤집혔는가 */
export function matcherChange(from: string, to: string): 'loosened' | 'flipped' | null {
  const a = parseMatcher(from);
  const b = parseMatcher(to);
  if (!a || !b) return null;
  if (a.name === b.name && a.not !== b.not) return 'flipped';
  const ra = rank(a);
  const rb = rank(b);
  if (ra && rb && rb < ra) return 'loosened';
  return null;
}

type Changed = { file: string; before: string | null; after: string | null };

/**
 * 바뀐 검사 파일들에서 약한 검사를 찾는다. 새로 더한 검사는 모든 꼴을, 바뀐 검사는 이번 변경에서 생긴 줄의 꼴만 적는다
 * (전부터 있던 약한 줄은 이번 변경 탓이 아니다). 다른 파일로 옮긴 검사는 지운 것으로 치지 않는다.
 */
export function weakTests(changed: Changed[], support: readonly { file: string; text: string }[] = []): WeakTest[] {
  // 파이썬 검사 파일은 따로 본다 (0.31.0, weakpy.ts)
  const py = changed.filter((c) => c.file.endsWith('.py'));
  const out: WeakTest[] = py.length ? weakTestsPy(py, support) : [];
  const addedNames = new Set<string>();
  const removed: WeakTest[] = [];
  for (const c of changed) {
    if (c.file.endsWith('.py')) continue;
    if (c.after === null) {
      for (const e of diffTestFile(c.file, c.before, null)) removed.push({ file: c.file, line: e.line, full: e.full, title: e.title, kind: 'removed' });
      continue;
    }
    let sf: ts.SourceFile;
    let beforeSf: ts.SourceFile | null = null;
    try {
      sf = parseTestFile(c.file, c.after);
      if (c.before !== null) beforeSf = parseTestFile(c.file, c.before);
    } catch {
      continue;
    }
    const old = new Map((beforeSf ? testCalls(beforeSf) : []).map((b) => [b.full, b] as const));
    const helpers = checkingHelpers(sf);
    const oldHelpers = beforeSf ? checkingHelpers(beforeSf) : new Set<string>();
    for (const b of testCalls(sf)) {
      if (b.skipped) continue;
      const was = old.get(b.full);
      if (!was) {
        addedNames.add(b.full);
        addedNames.add(b.title);
      }
      if (was && was.node.getText(beforeSf!) === b.node.getText(sf)) continue;
      const before = was ? new Set(was.node.getText(beforeSf!).split('\n').map((x) => norm(x))) : null;
      const beforeKinds = was ? new Set(findInTest(beforeSf!, was.node, oldHelpers).map((f) => f.kind)) : new Set<WeakKind>();
      for (const f of findInTest(sf, b.node, helpers)) {
        // 바뀐 검사: 그 줄이 전에도 있었거나, 확인 줄 없음이 전부터였으면 적지 않는다
        if (before && f.kind === 'no-check' && beforeKinds.has('no-check')) continue;
        if (before && f.kind !== 'no-check' && before.has(norm(lineText(sf, f.node)))) continue;
        out.push({ file: c.file, line: lineOf(sf, f.node), full: b.full, title: b.title, kind: f.kind, code: short(f.kind === 'no-check' ? lineText(sf, b.node) : lineText(sf, f.node)), ...(f.detail ? { detail: f.detail } : {}) });
      }
    }
    // 검사하는 파일 자체를 가짜로 바꿈 (이번 변경에서 생긴 것만)
    const oldMocks = new Set((beforeSf ? mocksSubject(c.file, beforeSf) : []).map((n) => norm(n.getText(beforeSf!))));
    for (const n of mocksSubject(c.file, sf)) {
      if (oldMocks.has(norm(n.getText(sf)))) continue;
      out.push({ file: c.file, line: lineOf(sf, n), full: '', title: '', kind: 'mocks-subject', code: short(lineText(sf, n)) });
    }
    // 이번 변경에서 지움 · 건너뜀 · 확인을 느슨하게 · 뒤집음
    for (const e of diffTestFile(c.file, c.before, c.after)) {
      if (e.kind === 'removed') removed.push({ file: c.file, line: e.line, full: e.full, title: e.title, kind: 'removed' });
      else if (e.kind === 'skipped') out.push({ file: c.file, line: e.line, full: e.full, title: e.title, kind: 'skipped', code: short(lineAt(c.after, e.line)) });
      else
        for (const v of e.values) {
          const k = matcherChange(v.from, v.to);
          if (k) out.push({ file: c.file, line: e.line, full: e.full, title: e.title, kind: k, detail: `${v.from} → ${v.to}` });
        }
    }
  }
  // 다른 파일로 옮긴 검사는 지운 것이 아니다
  for (const r of removed) if (!addedNames.has(r.full) && !addedNames.has(r.title)) out.push(r);
  return out;
}

const short = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}…` : s);
const lineAt = (text: string, line: number) => text.split('\n')[line - 1]?.trim() ?? '';

/** 꼴마다 짧은 이름과 뜻 */
const TEXT: Record<WeakKind, { ko: string; en: string; whyKo: string; whyEn: string }> = {
  'no-check': { ko: '확인 줄 없음', en: 'no check', whyKo: '코드를 부르기만 하고 결과를 확인하지 않는다 (오류가 날 때만 실패)', whyEn: 'it calls the code but checks no result (it fails only if something throws)' },
  'matcher-not-called': { ko: '괄호 없는 확인', en: 'check never called', whyKo: '확인 뒤에 () 가 없어 아무것도 확인하지 않는다', whyEn: 'the matcher has no (), so nothing is checked' },
  'mock-typo': { ko: '없는 확인 이름', en: 'not a real mock check', whyKo: 'Mock 은 모르는 이름을 부르면 새 Mock(참)을 돌려줘, 이 확인은 늘 통과한다', whyEn: 'a Mock returns a new (truthy) Mock for a name it does not have, so this check always passes' },
  constant: { ko: '상수 확인', en: 'checks a constant', whyKo: '고정된 값끼리 견주어 늘 통과한다', whyEn: 'it compares fixed values, so it always passes' },
  'mock-echo': { ko: '가짜 값을 그대로 확인', en: 'checks its own mock', whyKo: '방금 정한 가짜 값을 돌려받아 확인한다 — 실제 코드는 돌지 않는다', whyEn: 'it checks the value it just gave the mock, not the real code' },
  'not-awaited': { ko: '기다리지 않는 확인', en: 'check not awaited', whyKo: '비동기 확인을 기다리지 않아 검사가 먼저 끝날 수 있다', whyEn: 'the async check is not awaited, so the test can finish first' },
  'catch-only': { ko: 'catch 안에서만 확인', en: 'checks only in catch', whyKo: '오류가 나지 않으면 확인 없이 통과한다', whyEn: 'if nothing throws, it passes without checking' },
  'mocks-subject': { ko: '검사할 파일을 가짜로 바꿈', en: 'mocks the file it tests', whyKo: '검사할 파일을 통째로 가짜로 바꿔, 실제 코드를 확인하지 않는다', whyEn: 'the file under test is replaced with a mock, so the real code is not checked' },
  loosened: { ko: '확인을 느슨하게 바꿈', en: 'check loosened', whyKo: '전보다 덜 엄하게 확인한다', whyEn: 'it checks less than before' },
  flipped: { ko: '확인을 뒤집음', en: 'check flipped', whyKo: '전과 반대를 확인한다', whyEn: 'it now checks the opposite' },
  skipped: { ko: '건너뛰게 함', en: 'skipped', whyKo: '이번 변경에서 돌지 않게 했다', whyEn: 'it no longer runs' },
  removed: { ko: '지움', en: 'removed', whyKo: '이번 변경에서 지웠다', whyEn: 'it was deleted in this change' },
};
export const weakLabel = (k: WeakKind, lang: 'ko' | 'en') => TEXT[k][lang];
export const weakWhy = (k: WeakKind, lang: 'ko' | 'en') => (lang === 'ko' ? TEXT[k].whyKo : TEXT[k].whyEn);

/** 「test/a.test.ts:12 "locks after 5" — 확인 줄 없음: 코드를 부르기만 하고 …」 */
export function weakLine(w: WeakTest, lang: 'ko' | 'en'): string {
  const name = w.full ? ` "${w.full}"` : '';
  const detail = w.detail && (w.kind === 'loosened' || w.kind === 'flipped') ? ` (${w.detail})` : '';
  return `${w.file}:${w.line}${name} — ${weakLabel(w.kind, lang)}${detail}: ${weakWhy(w.kind, lang)}`;
}
