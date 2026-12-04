/**
 * 파이썬(pytest · unittest) 검사 파일의 약한 검사 (0.31.0).
 * 파이썬 문법 나무 없이 들여쓰기와 「논리 줄」(괄호 · 여러 줄 문자열 · 줄 끝 \ 를 이은 한 문장)로 자른다. 새 의존성 없음.
 * TS/JS 와 같은 꼴 이름을 쓴다(weaktests.ts). 판정 엔진(요구사항 판정)은 그대로 TS/JS 만 본다.
 */
import type { WeakKind, WeakTest } from './types.ts';

/** pytest 가 모으는 검사 파일 (test_*.py · *_test.py) 과 tests/ 폴더의 .py (도우미 · conftest — 지움 · 옮김을 보려고) */
export const PY_TEST_FILE = /(^|\/)(test_[^/]*|[^/]*_test)\.py$|(^|\/)tests?\/(.*\/)?[^/]*\.py$/;

type Logical = { line: number; indent: number; code: string; raw: string };

/** 물리 줄을 논리 줄로 잇는다. code 는 문자열 속을 비운 글(비어 있지 않으면 "s", 비었으면 ""), raw 는 원래 글 */
export function logicalLines(text: string): Logical[] {
  const out: Logical[] = [];
  const src = text.replace(/\r\n?/g, '\n');
  let i = 0;
  let line = 1;
  let depth = 0;
  let code = '';
  let raw = '';
  let start = 1;
  let indent = -1;
  const flush = () => {
    // (문자열 속은 이미 비웠으므로 code 의 띄어쓰기를 하나로 줄여도 뜻이 같다)
    if (code.trim()) out.push({ line: start, indent: Math.max(indent, 0), code: code.replace(/\s+/g, ' ').trim(), raw: raw.replace(/\s*\n\s*/g, ' ').trim() });
    code = '';
    raw = '';
    indent = -1;
  };
  while (i < src.length) {
    const ch = src[i];
    if (indent < 0) {
      // 줄 머리의 들여쓰기 (탭은 4칸으로 셈)
      let w = 0;
      let j = i;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) {
        w += src[j] === '\t' ? 4 : 1;
        j++;
      }
      if (src[j] === '\n' || src[j] === '#' || j >= src.length) {
        // 빈 줄 · 주석 줄
        const nl = src.indexOf('\n', j);
        if (nl < 0) break;
        i = nl + 1;
        line++;
        continue;
      }
      indent = w;
      start = line;
      i = j;
      continue;
    }
    if (ch === '#') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    // 문자열 (앞붙이 r b u f 와 그 짝, 세 겹 따옴표 포함)
    const m = /^([rRbBuUfF]{0,2})('''|"""|'|")/.exec(src.slice(i, i + 5));
    if (m && (m[1] === '' || !/\w/.test(src[i - 1] ?? ''))) {
      const q = m[2];
      let j = i + m[0].length;
      let body = '';
      while (j < src.length) {
        if (src[j] === '\\') {
          body += src.slice(j, j + 2);
          if (src[j + 1] === '\n') line++;
          j += 2;
          continue;
        }
        if (src.startsWith(q, j)) break;
        if (src[j] === '\n') {
          if (q.length === 1) break; // 닫히지 않은 한 줄 문자열
          line++;
        }
        body += src[j];
        j++;
      }
      const end = src.startsWith(q, j) ? j + q.length : j;
      raw += src.slice(i, end);
      code += `${m[1]}${q[0]}${body.length ? 's' : ''}${q[0]}`;
      i = end;
      continue;
    }
    if (ch === '\\' && src[i + 1] === '\n') {
      i += 2;
      line++;
      code += ' ';
      raw += ' ';
      continue;
    }
    if (ch === '\n') {
      line++;
      i++;
      if (depth > 0) {
        code += ' ';
        raw += '\n';
        continue;
      }
      flush();
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    code += ch;
    raw += ch;
    i++;
  }
  flush();
  return out;
}

export type PyTest = { name: string; full: string; line: number; decorators: Logical[]; def: Logical; body: Logical[] };
type PyHelper = { name: string; body: Logical[] };

const DEF = /^(?:async\s+)?def\s+(\w+)\s*\(/;
const CLASS = /^class\s+(\w+)/;

/** 검사 함수(def test_*)와 같은 파일의 도우미 함수를 모은다. 함수 안의 함수(모으지 않는 검사)는 뺀다 */
export function pyTests(lines: Logical[]): { tests: PyTest[]; helpers: PyHelper[] } {
  const tests: PyTest[] = [];
  const helpers: PyHelper[] = [];
  const scope: { indent: number; kind: 'class' | 'def'; name: string }[] = [];
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k];
    while (scope.length && scope[scope.length - 1].indent >= l.indent) scope.pop();
    const c = CLASS.exec(l.code);
    if (c) {
      scope.push({ indent: l.indent, kind: 'class', name: c[1] });
      continue;
    }
    const d = DEF.exec(l.code);
    if (!d) continue;
    const inFn = scope.some((s) => s.kind === 'def');
    let end = k + 1;
    while (end < lines.length && lines[end].indent > l.indent) end++;
    const body = lines.slice(k + 1, end);
    // 한 줄짜리 def f(): return x
    const tail = l.code.replace(/^[^:]*\)\s*(?:->[^:]*)?:/, '').trim();
    if (tail) body.unshift({ ...l, code: tail, raw: tail });
    const decorators: Logical[] = [];
    for (let j = k - 1; j >= 0 && lines[j].indent === l.indent && lines[j].code.startsWith('@'); j--) decorators.unshift(lines[j]);
    const cls = [...scope].reverse().find((s) => s.kind === 'class');
    // 픽스처(@pytest.fixture)는 이름이 test 로 시작해도 검사가 아니다
    const fixture = decorators.some((x) => /^@(?:pytest\.)?fixture\b/.test(x.code));
    if (!inFn && !fixture && /^test/.test(d[1])) tests.push({ name: d[1], full: cls ? `${cls.name}::${d[1]}` : d[1], line: l.line, decorators, def: l, body });
    else helpers.push({ name: d[1], body });
    scope.push({ indent: l.indent, kind: 'def', name: d[1] });
  }
  return { tests, helpers };
}

// 확인으로 치는 것: assert 문 · raise (TS 의 throw 와 같게) · pytest.raises/warns/fail · self.assert*/fail · mock.assert_*() ·
// assert/check/verify/expect/ensure 로 시작하는 이름의 도우미 부르기. 대소문자를 가린다 (AssertionError(…) 를 만들기만 하는 것은 확인이 아니다 — 규칙을 만든 묶음)
// (끝의 test_mod.test_app() 는 검사 모듈의 검사 함수를 부르는 것 — 그 검사의 확인을 쓴다, 0.31.0 더 본 저장소)
const CHECK = /^assert\b|^raise\b|\bpytest\s*\.\s*(?:raises|warns|deprecated_call|fail)\s*\(|(?:^|[^\w.])raises\s*\(|\bself\s*\.\s*(?:assert\w*|fail\w*)\s*\(|\.\s*assert_\w+\s*\(|(?:^|[^\w])(?:\w+\.)*_*(?:assert|check|verify|expect|ensure)(?:_\w*|[A-Z]\w*)?\s*\(|(?:^|[^\w.])test_\w*\s*\.\s*test_\w+\s*\(/;
/** 늘 실패하는 확인 (오류가 나면 실패시키는 줄): assert False · pytest.fail · self.fail · raise AssertionError */
const ALWAYS_FAIL = /^assert\s+(?:False|0|None)\b|\b(?:pytest\.fail|self\.fail\w*)\s*\(|^raise\s+(?:\w+\.)*AssertionError\b/;
/**
 * 원래 글(raw)로만 보이는 확인: 경고를 오류로 바꿈(「경고 없음」을 보는 검사 — warnings.simplefilter("error") · catch_warnings(action="error")) ·
 * exec("…assert …") 글 안의 확인 (0.31.0 첫 결과 뒤 — 점수 묶음의 틀린 경고 하나와 「의도」 둘)
 */
const RAW_CHECK = /\b(?:simplefilter|filterwarnings)\s*\(\s*(?:action\s*=\s*)?["']error["']|\bcatch_warnings\s*\([^)]*\baction\s*=\s*["']error["']|\bexec\s*\(.*\bassert\b/;
const isCheckLine = (code: string, helpers: Set<string>, raw = '') => {
  if (CHECK.test(code) || RAW_CHECK.test(raw)) return true;
  for (const m of code.matchAll(/(?:^|[^\w.])(?:self\s*\.\s*)?(\w+)\s*\(/g)) if (helpers.has(m[1])) return true;
  return false;
};

/** 확인을 하는 도우미 (같은 파일). 도우미가 도우미를 불러도 한 번 더 넓힌다 */
function checkingHelpers(helpers: PyHelper[], seed: ReadonlySet<string> = new Set()): Set<string> {
  const set = new Set<string>(seed);
  for (let pass = 0; pass < 3; pass++)
    for (const h of helpers) if (!set.has(h.name) && h.body.some((b) => isCheckLine(b.code, set, b.raw))) set.add(h.name);
  return set;
}

type Finding = { kind: WeakKind; line: number; code: string; detail?: string };

const isDocOrPass = (code: string) => /^(?:pass|\.\.\.)$/.test(code) || /^[rRbBuUfF]{0,2}("s?"|'s?')$/.test(code);
/** assert 없이 견주기만 한 줄 (x == y) · raise 없이 예외를 만들기만 한 줄 — 확인 줄 없음을 이 줄에 짚는다 */
const KEYWORD = /^(?:for|if|elif|else|while|with|return|yield|assert|raise|del|import|from|print|async|await|lambda|try|except|finally|def|class|global|nonlocal)\b/;
const topLevel = (code: string) => {
  let s = code;
  for (let prev = ''; prev !== s; ) [prev, s] = [s, s.replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, '()')];
  return s;
};
const bareCompare = (code: string) => {
  const s = topLevel(code);
  return !KEYWORD.test(s) && !/(?<![=!<>])=(?!=)/.test(s) && /==|!=|<=|>=|\sis\s|\snot\s+in\s|\sin\s/.test(s);
};
const bareException = (code: string) => /^(?:\w+\.)*[A-Z]\w*(?:Error|Exception)\s*\(/.test(code);

/**
 * 「오류 없이 끝나면 된다」고 적어 둔 검사. 파이썬(pytest)에서는 그냥 부르는 것이 그 확인의 보통 꼴이다.
 * 설명 글이나 이름이 그 뜻을 말하고, 만든 결과를 버리지 않을 때(result = f() 뒤에 result 를 안 씀)만 「확인 줄 없음」에서 뺀다
 * (0.31.0 더 본 저장소의 「Nothing happens if types match.」 같은 검사들 — 점수 묶음 아님)
 */
const NO_RAISE_DOC =
  /\bnothing (?:happens|is raised|gets raised)\b|\bno (?:exception|error|warning)s? (?:is |are |gets |get )?(?:raised|thrown)\b|\b(?:does|do|should|must|will)(?:n't|\s+not)\s+(?:raise|throw|crash|fail|error|blow up)\b|\bwon't (?:raise|throw|crash|fail)\b|\bwithout (?:raising|throwing|crashing|errors?|exceptions?|an? (?:error|exception))\b|\bdoesn't cause an? (?:crash|error|exception)\b|\bis silent\b|\bsilent if\b|\b(?:is|are) (?:accepted|allowed|legal)\b|\bit'?s (?:possible|legal)\b/i;
const NO_RAISE_NAME = /(?:^|_)(?:does_?not|doesnt|do_?not|dont|should_?not|never|wont)_(?:raise|throw|crash|fail|error)s?(?:_|$)|(?:^|_)no_(?:raise|error|exception|crash|warning)s?(?:_|$)|(?:^|_)(?:silent|silently|accepted|accepts|allowed|allows|smoke)(?:_|$)/;
function saysNoRaise(t: PyTest): boolean {
  const first = t.body[0];
  const doc = first && /^[rRbBuUfF]{0,2}("s?"|'s?')$/.test(first.code) ? first.raw : '';
  if (!NO_RAISE_DOC.test(doc) && !NO_RAISE_NAME.test(t.name)) return false;
  const top = Math.min(...t.body.map((b) => b.indent));
  return !t.body.some((b, i) => {
    const m = b.indent === top ? /^([A-Za-z]\w*)\s*(?::[^=]+)?=(?!=).*\(/.exec(b.code) : null;
    return !!m && !t.body.slice(i + 1).some((x) => new RegExp(`\\b${m[1]}\\b`).test(x.code));
  });
}

/** 검사 모듈에서 가져온 검사 함수 (from docs.app.test_main import test_app) — 부르면 그 검사의 확인을 쓴다 (0.31.0 더 본 저장소) */
function importedTests(lines: Logical[]): Set<string> {
  const out = new Set<string>();
  for (const l of lines) {
    const m = /^from\s+([\w.]+)\s+import\s+\(?(.+?)\)?$/.exec(l.code);
    if (!m || !/(?:^|\.)(?:test_\w*|\w*_test|tests?|conftest)$/.test(m[1])) continue;
    for (const part of m[2].split(',')) {
      const n = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part);
      if (n && /^test_/.test(n[1])) out.add(n[2] ?? n[1]);
    }
  }
  return out;
}

/** 검사 하나에서 약한 꼴을 찾는다 */
function findInPyTest(t: PyTest, helpers: Set<string>): Finding[] {
  const out: Finding[] = [];
  const stmts = t.body.filter((b) => !isDocOrPass(b.code));
  const checks = stmts.filter((b) => isCheckLine(b.code, helpers, b.raw));
  // @pytest.mark.filterwarnings("error") — 경고가 나면 실패하는 검사
  const warnsFail = t.decorators.some((d) => /\bfilterwarnings\s*\(\s*["']error/.test(d.raw));
  // 괄호 없는 mock 확인: m.assert_called_once  (속성만 읽고 부르지 않음)
  for (const b of stmts) {
    if (/^(?:assert\s+)?[\w.[\]'"]+\.assert_\w+\s*$/.test(b.code)) out.push({ kind: 'matcher-not-called', line: b.line, code: b.raw });
    // 없는 확인 이름: Mock 은 모르는 이름에 새 Mock(참)을 돌려준다 — assert m.called_once_with(1) 은 늘 통과
    else if (/^assert\s+(?:not\s+)?[\w.[\]]+\.(?:called_once_with|called_with|called_once|has_calls|any_call|called_once_with_args|not_called|has_been_called\w*)\s*\(/.test(b.code)) out.push({ kind: 'mock-typo', line: b.line, code: b.raw });
  }
  // 늘 참인 assert: 상수 · 비어 있지 않은 문자열 · 괄호로 묶은 (값, 글) 튜플
  for (const b of stmts) {
    const a = /^assert\s*(.*)$/.exec(b.code);
    if (!a) continue;
    const e = a[1].trim();
    // (x is x 는 늘 참. x == x 는 __eq__ 를 부르므로 같음 비교를 시험하는 확인일 수 있다 — 0.31.0 더 본 저장소)
    if (/^(?:True|[1-9]\d*|[rRbBuUfF]{0,2}"s"|[rRbBuUfF]{0,2}'s')(?:\s*,.*)?$/.test(e) || /^\((?:[^()]|\([^()]*\))*,(?:[^()]|\([^()]*\))*\)(?:\s*,.*)?$/.test(e) || /^(\w+)\s+is\s+\1$/.test(e))
      out.push({ kind: 'constant', line: b.line, code: b.raw });
  }
  // 방금 정한 가짜 값을 그대로 확인: m.return_value = 5 … assert m() == 5
  const given = new Map<string, string>();
  for (const b of stmts) {
    const r = /^([\w.]+)\.return_value\s*=\s*(.+)$/.exec(b.code) ?? /^([\w.]+)\s*=\s*(?:\w+\.)*(?:Magic|Async)?Mock\s*\(.*\breturn_value\s*=\s*([^,)]+)/.exec(b.code);
    if (r) given.set(r[1], r[2].trim());
  }
  for (const b of stmts) {
    for (const [name, v] of given) {
      const n = name.replace(/\./g, '\\.');
      const vv = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`^assert\\s+${n}(?:\\s*\\([^)]*\\)|\\.return_value)\\s*==\\s*${vv}\\s*$|^assert\\s+${vv}\\s*==\\s*${n}(?:\\s*\\([^)]*\\)|\\.return_value)\\s*$`).test(b.code))
        out.push({ kind: 'mock-echo', line: b.line, code: b.raw });
    }
  }
  // 확인이 except 안에만: 오류가 나지 않으면 확인 없이 통과 (맨 위 try 만).
  // 빼는 것: try 가 늘 오류를 내거나(raise · 1 / 0) 오류가 안 나면 실패시킴(try · else 의 fail), except 의 확인이 「오류가 나면 실패」뿐(assert False — 오류가 나지 않아야 하는 검사),
  // except 의 raise (다시 던짐은 확인이 아니다) — 규칙을 만든 묶음
  if (checks.length && !out.length) {
    const body = t.body;
    const top = body.length ? Math.min(...body.map((b) => b.indent)) : 0;
    const inExcept = new Set<Logical>();
    let tryFails = false;
    for (let k = 0; k < body.length; k++) {
      if (body[k].indent !== top) continue;
      const block: Logical[] = [];
      for (let j = k + 1; j < body.length && body[j].indent > top; j++) block.push(body[j]);
      if (/^except\b/.test(body[k].code)) for (const b of block) inExcept.add(b);
      else if (body[k].code === 'try:' || body[k].code === 'else:') if (block.some((b) => ALWAYS_FAIL.test(b.code) || /^raise\b/.test(b.code) || /\/\s*0(?![\w.])/.test(b.code))) tryFails = true;
    }
    const real = checks.filter((c) => !(inExcept.has(c) && /^raise\b/.test(c.code)));
    if (inExcept.size && !tryFails && real.length && real.every((c) => inExcept.has(c)) && !real.every((c) => ALWAYS_FAIL.test(c.code))) out.push({ kind: 'catch-only', line: real[0].line, code: real[0].raw });
  }
  // 확인 줄 없음 (다른 꼴이 없을 때만). assert 없이 견주기만 한 줄이나 raise 없이 만든 예외가 있으면 그 줄을 짚는다
  if (!checks.length && !out.length && !warnsFail && !saysNoRaise(t)) {
    const at = stmts.find((b) => bareCompare(b.code) || bareException(b.code));
    out.push({ kind: 'no-check', line: at?.line ?? t.line, code: (at ?? t.def).raw });
  }
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const short = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}…` : s);
const bodyKey = (t: PyTest) => [...t.decorators, t.def, ...t.body].map((b) => norm(b.raw)).join('\n');

/** 건너뛰게 하는 표시 (조건 없는 skip · xfail). skipif 는 환경 따라 건너뛰는 것이라 뺀다 */
const skipMark = (t: PyTest): string | null => {
  const d = t.decorators.find((x) => /^@(?:pytest\.mark\.(?:skip|xfail)|unittest\.(?:skip|expectedFailure)|skip|xfail)\b(?!if)/.test(x.code));
  if (d) return d.raw;
  const first = t.body.find((b) => !isDocOrPass(b.code));
  return first && /^(?:pytest\.skip|self\.skipTest)\s*\(/.test(first.code) ? first.raw : null;
};

// 확인의 엄함 (클수록 엄함). 같은 대상을 보는 확인이 이번 변경에서 덜 엄해지면 「느슨하게」, 반대를 보면 「뒤집음」.
// assert 문과 unittest 의 self.assert* 는 같은 무리(값 확인)로 견준다. mock 확인 · 오류 확인(pytest.raises · assertRaises)은 따로.
type Shape = { fam: 'value' | 'mock' | 'raises'; key: string; op: string; rank: number; neg: boolean; label: string };
const OPS: [RegExp, string, number][] = [
  [/\s(==)\s/, '==', 3],
  [/\s(is not)\s/, 'is not', 3],
  [/\s(is)\s/, 'is', 3],
  [/\s(!=)\s/, '!=', 2],
  [/\s(not in)\s/, 'not in', 2],
  [/\s(in)\s/, 'in', 2],
  [/\s(>=|<=|>|<)\s/, '', 1],
];
// unittest: 이름 → [견줄 낱말, 엄함, 부정]
const UNITTEST: Record<string, [string, number, boolean]> = {
  assertEqual: ['==', 3, false],
  assertEquals: ['==', 3, false],
  assertDictEqual: ['==', 3, false],
  assertListEqual: ['==', 3, false],
  assertTupleEqual: ['==', 3, false],
  assertSetEqual: ['==', 3, false],
  assertSequenceEqual: ['==', 3, false],
  assertMultiLineEqual: ['==', 3, false],
  assertCountEqual: ['==', 3, false],
  assertAlmostEqual: ['≈', 2, false],
  assertNotEqual: ['!=', 2, false],
  assertIs: ['is', 3, false],
  assertIsNot: ['is not', 3, false],
  assertIsNone: ['is None', 3, false],
  assertIsNotNone: ['is not None', 0, false],
  assertIn: ['in', 2, false],
  assertNotIn: ['not in', 2, false],
  assertRegex: ['matches', 2, false],
  assertNotRegex: ['matches', 2, true],
  assertGreater: ['>', 1, false],
  assertGreaterEqual: ['>=', 1, false],
  assertLess: ['<', 1, false],
  assertLessEqual: ['<=', 1, false],
  assertIsInstance: ['isinstance', 1, false],
  assertNotIsInstance: ['isinstance', 1, true],
  assertTrue: ['truthy', 0, false],
  assertFalse: ['truthy', 0, true],
};
// mock 확인: 몇 번 · 무엇으로 불렸는지까지 보는 것이 가장 엄하다
const MOCK: Record<string, number> = {
  assert_called_once_with: 3,
  assert_awaited_once_with: 3,
  assert_called_with: 2,
  assert_awaited_with: 2,
  assert_has_calls: 2,
  assert_any_call: 2,
  assert_has_awaits: 2,
  assert_any_await: 2,
  assert_called_once: 2,
  assert_awaited_once: 2,
  assert_called: 1,
  assert_awaited: 1,
  assert_not_called: 1,
  assert_not_awaited: 1,
};
/** 괄호 안 맨 위 단계의 인자들 (문자열은 이미 비워져 있다) */
function topArgs(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of inner) {
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** 줄 끝까지 이어지는 첫 괄호의 안쪽 (f(a, b): 나 f(a, b) 의 a, b) */
const callInner = (code: string, at: number) => {
  let depth = 0;
  for (let i = at; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return code.slice(at + 1, i);
  }
  return null;
};
const BROAD = /^(?:builtins\.)?(?:Exception|BaseException)$/;
function checkShape(code: string): Shape | null {
  // 오류 확인: pytest.raises(X, match=…) · self.assertRaises(X) · self.assertRaisesRegex(X, r)
  const r = /(?:^|\bwith\s+)(pytest\s*\.\s*raises|self\s*\.\s*assertRaises(?:Regex)?)\s*\(/.exec(code);
  if (r) {
    const inner = callInner(code, r.index + r[0].length - 1);
    if (inner === null) return null;
    const args = topArgs(inner);
    const cls = args[0] ?? '';
    const pattern = /Regex$/.test(r[1]) || args.some((a) => /^match\s*=/.test(a));
    const rank = BROAD.test(cls) ? 1 : pattern ? 3 : 2;
    return { fam: 'raises', key: 'raises', op: 'raises', rank, neg: false, label: `${r[1].replace(/\s+/g, '')}(${cls}${pattern ? ', match' : ''})` };
  }
  // mock 확인: m.assert_called_once_with(…) · m.assert_not_called()
  const m = /^([\w.[\]]+)\.(assert_\w+)\s*\(/.exec(code);
  if (m && m[2] in MOCK) return { fam: 'mock', key: m[1], op: 'called', rank: MOCK[m[2]], neg: /_not_/.test(m[2]), label: m[2] };
  // unittest: self.assertEqual(a, b)
  const u = /^self\s*\.\s*(assert\w+)\s*\(/.exec(code);
  if (u && u[1] in UNITTEST) {
    const inner = callInner(code, u[0].length - 1);
    if (inner === null) return null;
    const [op, rank, neg] = UNITTEST[u[1]];
    return { fam: 'value', key: norm(topArgs(inner)[0] ?? ''), op, rank, neg, label: u[1] };
  }
  // assert 문
  const a = /^assert\s+(.*)$/.exec(code);
  if (!a) return null;
  let e = topArgs(a[1])[0] ?? '';
  let neg = false;
  if (/^not\s/.test(e)) {
    neg = true;
    e = e.replace(/^not\s+/, '');
  }
  const inst = /^isinstance\s*\(/.exec(e);
  if (inst) {
    const inner = callInner(e, inst[0].length - 1);
    return { fam: 'value', key: norm(topArgs(inner ?? '')[0] ?? ''), op: 'isinstance', rank: 1, neg, label: `${neg ? 'not ' : ''}isinstance` };
  }
  for (const [re, name, rank] of OPS) {
    const hit = re.exec(` ${e} `);
    if (!hit) continue;
    const left = norm(` ${e} `.slice(0, hit.index));
    const right = norm(` ${e} `.slice(hit.index + hit[0].length));
    let op = name || hit[1];
    let k = rank;
    // x is None 는 엄하고, x is not None 은 「무엇이든 있다」만 본다
    if (right === 'None' && (op === 'is' || op === 'is not')) [op, k] = op === 'is' ? ['is None', 3] : ['is not None', 0];
    return { fam: 'value', key: left, op, rank: k, neg, label: `${neg ? 'not ' : ''}${op}` };
  }
  return { fam: 'value', key: norm(e.replace(/\(.*$/, '')), op: 'truthy', rank: 0, neg, label: neg ? 'assert not x' : 'assert x' };
}
const FLIP: Record<string, string> = { '==': '!=', '!=': '==', is: 'is not', 'is not': 'is', in: 'not in', 'not in': 'in', 'is None': 'is not None', 'is not None': 'is None' };

/** 바뀐 검사에서 느슨해지거나 뒤집힌 확인 (assert · self.assert* · mock 확인 · 오류 확인) */
function assertChanges(was: PyTest, now: PyTest): { line: number; detail: string; kind: 'loosened' | 'flipped' }[] {
  const out: { line: number; detail: string; kind: 'loosened' | 'flipped' }[] = [];
  const nowText = new Set(now.body.map((b) => norm(b.code)));
  const beforeText = new Set(was.body.map((b) => norm(b.code)));
  // 이번 변경에서 없어진 확인 줄만 견줄 상대가 된다
  const before = was.body.filter((b) => !nowText.has(norm(b.code))).map((b) => checkShape(b.code)).filter((s): s is Shape => !!s);
  const used = new Set<Shape>();
  for (const b of now.body) {
    if (beforeText.has(norm(b.code))) continue;
    const s = checkShape(b.code);
    if (!s) continue;
    const o = before.find((x) => !used.has(x) && x.fam === s.fam && x.key === s.key);
    if (!o) continue;
    used.add(o);
    const detail = `${o.label} → ${s.label}`;
    if (o.op === s.op && o.neg !== s.neg) out.push({ line: b.line, detail, kind: 'flipped' });
    else if (FLIP[o.op] === s.op && o.neg === s.neg) out.push({ line: b.line, detail, kind: 'flipped' });
    else if (s.rank < o.rank && o.neg === s.neg) out.push({ line: b.line, detail, kind: 'loosened' });
  }
  return out;
}

type Changed = { file: string; before: string | null; after: string | null };
/** 두 검사의 몸이 거의 같은가: 원래 글의 줄(문서 글 · pass 뺌)이 둘 이상, 두 몸 줄 수의 반 이상 겹친다 (Dice) */
function similar(a: PyTest, b: PyTest): boolean {
  const lines = (t: PyTest) => new Set(t.body.filter((x) => !isDocOrPass(x.code)).map((x) => norm(x.raw)));
  const x = lines(a);
  const y = lines(b);
  const both = [...x].filter((l) => y.has(l)).length;
  return both >= 2 && (2 * both) / (x.size + y.size) >= 0.5;
}
/** pytest · unittest 가 검사를 모으는 파일 이름 (기본값: test*.py · *_test.py) */
const COLLECTED = /(^|\/)(test[^/]*|[^/]*_test)\.py$/;
/** 검사가 쓰는 도우미가 있을 만한 파일: conftest.py (어디든) · tests/ 폴더의 모으지 않는 .py */
export const isPySupport = (f: string) => /(^|\/)conftest\.py$/.test(f) || (PY_TEST_FILE.test(f) && !COLLECTED.test(f));

/**
 * 바뀐 파이썬 검사 파일들에서 약한 검사를 찾는다. TS/JS 의 weakTests 와 같은 규칙:
 * 새 검사는 모든 꼴을, 바뀐 검사는 이번 변경에서 생긴 줄의 꼴만 적고, 다른 파일로 옮긴 검사는 지운 것으로 치지 않는다.
 */
export function weakTestsPy(changed: Changed[], support: readonly { file: string; text: string }[] = []): WeakTest[] {
  const out: WeakTest[] = [];
  const addedNames = new Set<string>();
  const removed: { w: WeakTest; t: PyTest }[] = [];
  const addedTests: PyTest[] = [];
  // conftest.py · tests/ 의 도우미 파일에서 확인하는 함수 (바뀐 것은 바뀐 뒤 글로). 그 이름을 부르는 검사는 확인한 것으로 친다
  const supportTexts = [...support.map((s) => s.text), ...changed.filter((c) => !COLLECTED.test(c.file) && c.after !== null).map((c) => c.after as string)];
  const shared = checkingHelpers(supportTexts.flatMap((t) => pyTests(logicalLines(t)).helpers));
  for (const c of changed) {
    // 검사를 모으는 파일만 (test*.py · *_test.py). conftest.py · 도우미 파일의 test_ 함수는 검사가 아니다 (규칙을 만든 묶음)
    if (!COLLECTED.test(c.file)) continue;
    const nowLines = c.after === null ? null : logicalLines(c.after);
    const wasLines = c.before === null ? null : logicalLines(c.before);
    const now = nowLines && pyTests(nowLines);
    const was = wasLines && pyTests(wasLines);
    const old = new Map((was?.tests ?? []).map((t) => [t.full, t] as const));
    if (now && nowLines) {
      const helpers = checkingHelpers(now.helpers, new Set([...shared, ...importedTests(nowLines)]));
      const oldHelpers = was && wasLines ? checkingHelpers(was.helpers, new Set([...shared, ...importedTests(wasLines)])) : shared;
      const fresh = new Set(now.tests.map((t) => t.full));
      for (const t of now.tests) {
        const prev = old.get(t.full);
        if (!prev) {
          addedNames.add(t.full);
          addedNames.add(t.name);
          addedTests.push(t);
        }
        if (prev && bodyKey(prev) === bodyKey(t)) continue;
        const skip = skipMark(t);
        if (skip) {
          // 있던 검사를 이번에 건너뛰게 함 (새 검사가 처음부터 건너뛰는 것은 적지 않음)
          if (prev && !skipMark(prev)) out.push({ file: c.file, line: t.line, full: t.full, title: t.name, kind: 'skipped', code: short(skip) });
          continue;
        }
        const beforeLines = prev ? new Set([prev.def, ...prev.body].map((b) => norm(b.code))) : null;
        const beforeKinds = prev ? new Set(findInPyTest(prev, oldHelpers).map((f) => f.kind)) : new Set<WeakKind>();
        for (const f of findInPyTest(t, helpers)) {
          if (beforeLines && f.kind === 'no-check' && beforeKinds.has('no-check')) continue;
          if (beforeLines && f.kind !== 'no-check' && beforeLines.has(norm(t.body.find((b) => b.line === f.line)?.code ?? ''))) continue;
          out.push({ file: c.file, line: f.line, full: t.full, title: t.name, kind: f.kind, code: short(f.code), ...(f.detail ? { detail: f.detail } : {}) });
        }
        if (prev) for (const ch of assertChanges(prev, t)) out.push({ file: c.file, line: ch.line, full: t.full, title: t.name, kind: ch.kind, detail: ch.detail });
      }
      for (const t of was?.tests ?? []) if (!fresh.has(t.full)) removed.push({ w: { file: c.file, line: t.line, full: t.full, title: t.name, kind: 'removed' }, t });
    } else for (const t of was?.tests ?? []) removed.push({ w: { file: c.file, line: t.line, full: t.full, title: t.name, kind: 'removed' }, t });
  }
  // 다른 파일로 옮긴 검사 · 이름 뒤를 붙여 나눈 검사(test_x → test_x_enable · test_x_disable, 규칙을 만든 묶음) ·
  // 이름만 바꾸고 몸은 거의 같은 새 검사(0.31.0 첫 결과 뒤 — 점수 묶음의 틀린 경고 하나)는 지운 것이 아니다
  const split = (name: string) => [...addedNames].some((n) => n.startsWith(`${name}_`));
  const renamed = (t: PyTest) => addedTests.some((a) => similar(t, a));
  for (const r of removed) if (!addedNames.has(r.w.full) && !addedNames.has(r.w.title) && !split(r.w.title) && !renamed(r.t)) out.push(r.w);
  return out;
}
