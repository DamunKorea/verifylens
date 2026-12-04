// 파이썬(pytest · unittest) 약한 검사 (0.31.0). 아래 예는 모두 우리가 만든 예다(실제 사례 아님).
// 실제 병합 PR 에서 틀린 경고가 얼마나 나는지는 따로 잰다(실제PR시험_261123/data_pytest).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weakTests } from '../../src/weaktests.ts';
import { logicalLines, pyTests } from '../../src/weakpy.ts';
import { analyzeFiles } from '../../src/engine.ts';

const kinds = (after: string, before: string | null = null, file = 'tests/test_login.py') => weakTests([{ file, before, after }]).map((w) => w.kind);
const wrap = (body: string, head = 'from unittest.mock import Mock, MagicMock, patch\nimport pytest\nfrom app.login import login\n') => `${head}\n\ndef test_locks_after_5_failures():\n${body}\n`;

test('python weak tests: the parser joins logical lines and finds test functions', () => {
  const src = 'import pytest\n\nclass TestLogin:\n    def setup_method(self):\n        self.x = 1\n\n    @pytest.mark.parametrize("n", [\n        1,\n        2,\n    ])\n    def test_a(self, n):\n        """Doc\n        string with def test_fake(): inside"""\n        assert login(\n            "a",\n            n,\n        ) == {"ok": False}  # comment\n\n    def test_b(self):\n        def inner():\n            pass\n        assert inner() is None\n\n\nasync def test_c():\n    s = \'\'\'\n    assert True\n    \'\'\'\n    x = 1 + \\\n        2\n';
  const lines = logicalLines(src);
  const { tests } = pyTests(lines);
  assert.deepEqual(tests.map((t) => t.full), ['TestLogin::test_a', 'TestLogin::test_b', 'test_c']);
  assert.equal(tests[0].decorators.length, 1);
  assert.match(tests[0].body.map((b) => b.code).join('|'), /assert login\( "s", n, \) == \{"s": False\}/);
  // 문자열 속의 「assert True」 는 확인이 아니다
  assert.deepEqual(kinds(src.replace('async def test_c', 'async def test_c_new')).filter((k) => k !== 'removed'), ['no-check']);
});

test('python weak tests: each made-up AI pattern is caught in a new test', () => {
  assert.deepEqual(kinds(wrap('    login("a", "b")')), ['no-check']);
  assert.deepEqual(kinds(wrap('    pass')), ['no-check']);
  assert.deepEqual(kinds(wrap('    """Locks the account."""\n    ...')), ['no-check']);
  assert.deepEqual(kinds(wrap('    send = Mock()\n    login("a", "b", send)\n    send.assert_called_once')), ['matcher-not-called']);
  assert.deepEqual(kinds(wrap('    send = Mock()\n    login("a", "b", send)\n    assert send.called_once_with("locked")')), ['mock-typo']);
  assert.deepEqual(kinds(wrap('    send = MagicMock()\n    login("a", "b", send)\n    assert send.has_calls([])')), ['mock-typo']);
  assert.deepEqual(kinds(wrap('    login("a", "b")\n    assert True')), ['constant']);
  assert.deepEqual(kinds(wrap('    r = login("a", "b")\n    assert (r.locked, "should lock")')), ['constant']);
  assert.deepEqual(kinds(wrap('    login("a", "b")\n    assert "locked"')), ['constant']);
  assert.deepEqual(kinds(wrap('    check = Mock(return_value=5)\n    assert check() == 5')), ['mock-echo']);
  assert.deepEqual(kinds(wrap('    api = MagicMock()\n    api.get.return_value = {"locked": True}\n    assert api.get() == {"locked": True}')), ['mock-echo']);
  assert.deepEqual(kinds(wrap('    try:\n        login("a", "b")\n    except LockedError as e:\n        assert "locked" in str(e)')), ['catch-only']);
});

test('python weak tests: ordinary checks in other test styles are not flagged', () => {
  const ok = [
    wrap('    assert login("a", "b") == {"locked": True}'),
    wrap('    with pytest.raises(LockedError, match="locked"):\n        login("a", "b")'),
    wrap('    with pytest.warns(UserWarning):\n        login("a", "b")'),
    wrap('    send = Mock()\n    login("a", "b", send)\n    send.assert_called_once_with("locked")'),
    wrap('    send = Mock()\n    login("a", "b", send)\n    assert send.call_count == 1'),
    wrap('    send = Mock(return_value=5)\n    login("a", "b", send)\n    assert send.called'),
    wrap('    try:\n        login("a", "b")\n        pytest.fail("should raise")\n    except LockedError as e:\n        assert "locked" in str(e)'),
    wrap('    try:\n        port = listen()\n    except OSError:\n        pytest.skip("no ipv6")\n    assert get(port) == "ok"'),
    wrap('    r = login("a", "b")\n    if not r.locked:\n        raise AssertionError("not locked")'),
    wrap('    r = login("a", "b")\n    assert r.locked, "should lock"'),
    wrap('    r = login("a", "b")\n    assert (r.locked and r.failures == 5)'),
    // 도우미 함수 안의 확인 (같은 파일 · self.)
    'def check_locked(r):\n    assert r.locked\n\n\ndef test_locks():\n    check_locked(login("a", "b"))\n',
    'def _assert_locked(r):\n    assert r.locked\n\n\ndef test_locks():\n    _assert_locked(login("a", "b"))\n',
    // 다른 모듈의 도우미 (이름에 assert)
    'from tests.helpers import assert_locked\n\n\ndef test_locks():\n    assert_locked(login("a", "b"))\n',
    // unittest
    'import unittest\n\n\nclass LoginTest(unittest.TestCase):\n    def test_locks(self):\n        self.assertTrue(login("a", "b").locked)\n\n    def test_raises(self):\n        with self.assertRaises(LockedError):\n            login("a", "b")\n\n    def _check(self, r):\n        self.assertEqual(r, 1)\n\n    def test_helper(self):\n        self._check(login("a", "b"))\n',
    // 검사가 아닌 함수 · 픽스처
    'import pytest\n\n\n@pytest.fixture\ndef user():\n    return make_user()\n\n\ndef helper():\n    pass\n',
    // 처음부터 건너뛰는 새 검사는 적지 않는다
    'import pytest\n\n\n@pytest.mark.skip(reason="later")\ndef test_later():\n    pass\n',
  ];
  for (const t of ok) assert.deepEqual(kinds(t), [], t);
});

test('python weak tests: patterns met in the repositories the rules were built on, rewritten as our own examples', () => {
  // 오류를 일부러 내고 except 에서 확인 (1 / 0 · raise) — 약하지 않다
  assert.deepEqual(kinds(wrap('    try:\n        1 / 0\n    except ZeroDivisionError:\n        tb = capture()\n        assert tb.kind == "ZeroDivisionError"')), []);
  assert.deepEqual(kinds(wrap('    try:\n        raise ValueError("x")\n    except ValueError:\n        assert capture().kind == "ValueError"')), []);
  // 오류가 나지 않아야 하는 검사 (except 에서 assert False) — 약하지 않다
  assert.deepEqual(kinds(wrap('    try:\n        login("a", "b")\n    except Exception as e:\n        assert False, f"should not raise {e}"')), []);
  // 오류가 안 나면 else 에서 실패
  assert.deepEqual(kinds(wrap('    try:\n        login("a", "b")\n    except LockedError as e:\n        assert "locked" in str(e)\n    else:\n        pytest.fail("no error")')), []);
  // 픽스처는 이름이 test_ 로 시작해도 검사가 아니다 · conftest.py 와 도우미 파일은 검사를 모으지 않는다
  assert.deepEqual(kinds('import pytest\n\n\n@pytest.fixture\ndef test_app(tmp_path):\n    return make_app(tmp_path)\n'), []);
  assert.deepEqual(kinds('def test_apps(monkeypatch):\n    monkeypatch.chdir("x")\n', null, 'tests/conftest.py'), []);
  assert.deepEqual(kinds('def test_render(x):\n    render(x)\n', null, 'tests/render.py'), []);
  // assert 없이 견주기만 한 줄 · raise 없이 만든 예외: 확인 줄 없음을 그 줄에 짚는다
  const cmp = weakTests([{ file: 'tests/test_style.py', before: null, after: 'def test_get_style():\n    c = Console()\n    c.get_style("bold") == Style(bold=True)\n' }]);
  assert.deepEqual(cmp.map((w) => [w.kind, w.line, w.code]), [['no-check', 3, 'c.get_style("bold") == Style(bold=True)']]);
  const exc = weakTests([{ file: 'tests/test_imp.py', before: null, after: 'def test_import_error():\n    try:\n        load("x")\n    except NotImplementedError:\n        AssertionError("should not import")\n' }]);
  assert.deepEqual(exc.map((w) => [w.kind, w.line]), [['no-check', 5]]);
  // raise 로 실패시키는 확인 · except 에서 다시 던지기만 하는 것은 catch-only 가 아니다
  assert.deepEqual(kinds(wrap('    r = login("a", "b")\n    if not r.locked:\n        raise AssertionError("not locked")')), []);
});

test('python weak tests: fixes after the first scored run (our own examples)', () => {
  // 경고를 오류로 바꿔 「경고 없음」을 보는 검사
  assert.deepEqual(kinds(wrap('    with warnings.catch_warnings(action="error", category=DeprecationWarning):\n        login("a", "b")')), []);
  assert.deepEqual(kinds(wrap('    with warnings.catch_warnings():\n        warnings.simplefilter("error")\n        login("a", "b")')), []);
  assert.deepEqual(kinds('import pytest\n\n\n@pytest.mark.filterwarnings("error")\ndef test_quiet():\n    login("a", "b")\n'), []);
  // exec 글 안의 확인
  assert.deepEqual(kinds('def test_alias():\n    exec(\n        """\ntype A = int\nassert fmt(A) == "A"\n"""\n    )\n'), []);
  // 경고를 그냥 끄기만 하면 확인이 아니다
  assert.deepEqual(kinds(wrap('    with warnings.catch_warnings():\n        warnings.simplefilter("ignore")\n        login("a", "b")')), ['no-check']);
  // 이름만 바꾸고 몸이 거의 같은 검사는 지운 것이 아니다 · 몸이 다르면 지운 것이다
  const old = 'def test_usage_keeps_options():\n    f = Formatter(width=40)\n    f.write_usage("cli", "[OPTIONS]")\n    out = f.getvalue()\n    assert out == "Usage: cli [OPTIONS]\\n"\n';
  const renamed = 'def test_usage_keeps_arguments():\n    f = Formatter(width=40)\n    f.write_usage("cli", "[OPTIONS] CITY")\n    out = f.getvalue()\n    assert out == "Usage: cli [OPTIONS] CITY\\n"\n';
  assert.deepEqual(kinds(renamed, old), []);
  assert.deepEqual(kinds('def test_other():\n    assert parse("x") == 1\n', old), ['removed']);
});

test('python weak tests: a changed test is flagged only for lines this change added', () => {
  const before = wrap('    r = login("a", "b")\n    assert r.locked is True');
  // 확인 줄을 지워 확인이 없어짐
  assert.deepEqual(kinds(wrap('    r = login("a", "b")'), before), ['no-check']);
  // 전부터 상수 확인이 있던 검사에서 다른 줄만 바뀌면 적지 않는다
  const oldConst = wrap('    login("a", "b")\n    assert True');
  assert.deepEqual(kinds(wrap('    login("a", "c")\n    assert True'), oldConst), []);
  // 느슨하게 · 뒤집음 · 건너뜀 · 지움
  const n = wrap('    r = login("a", "b")\n    assert r.failures == 5');
  assert.deepEqual(kinds(wrap('    r = login("a", "b")\n    assert r.failures >= 5'), n), ['loosened']);
  assert.deepEqual(kinds(wrap('    r = login("a", "b")\n    assert r.failures != 5'), n), ['flipped']);
  assert.deepEqual(kinds(wrap('    r = login("a", "b")\n    assert not r.locked is True'), before), ['flipped']);
  assert.deepEqual(kinds(before.replace('def test_locks', '@pytest.mark.skip\ndef test_locks'), before), ['skipped']);
  assert.deepEqual(kinds(before.replace('    r = login', '    pytest.skip("flaky")\n    r = login'), before), ['skipped']);
  // skipif 는 환경에 따라 건너뛰는 것이라 적지 않는다
  assert.deepEqual(kinds(before.replace('def test_locks', '@pytest.mark.skipif(sys.platform == "win32", reason="posix")\ndef test_locks'), before), []);
  assert.deepEqual(kinds('import pytest\n', before), ['removed']);
  // 값만 바뀐 확인은 약해진 것이 아니다
  assert.deepEqual(kinds(wrap('    r = login("a", "b")\n    assert r.failures == 6'), n), []);
});

test('python weak tests: helpers that check in conftest.py or a helper file count as checks', () => {
  const t = 'def test_locks():\n    compare_state(login("a", "b"), locked=True)\n';
  const helper = 'def compare_state(r, **want):\n    for k, v in want.items():\n        assert getattr(r, k) == v\n';
  // 도우미를 모르면 확인 줄 없음
  assert.deepEqual(kinds(t), ['no-check']);
  // 바뀌지 않은 conftest.py (엔진이 저장소에서 읽어 준다)
  assert.deepEqual(weakTests([{ file: 'tests/test_login.py', before: null, after: t }], [{ file: 'tests/conftest.py', text: helper }]).map((w) => w.kind), []);
  // 같은 변경에서 더한 도우미 파일
  assert.deepEqual(weakTests([{ file: 'tests/test_login.py', before: null, after: t }, { file: 'tests/helpers.py', before: null, after: helper }]).map((w) => w.kind), []);
  // 확인하지 않는 도우미는 그대로 확인 줄 없음
  assert.deepEqual(weakTests([{ file: 'tests/test_login.py', before: null, after: t }], [{ file: 'conftest.py', text: 'def compare_state(r, **want):\n    print(r)\n' }]).map((w) => w.kind), ['no-check']);
});

test('python weak tests: more repositories checked after the score (our own examples)', () => {
  const one = (name: string, body: string, head = 'from app.login import login, client\n') => kinds(`${head}\n\ndef ${name}():\n${body}\n`);
  // 「오류 없이 끝나면 된다」고 적어 둔 검사는 그냥 불러도 확인이다 (pytest 의 보통 꼴)
  assert.deepEqual(one('test_valid_password', '    """Nothing happens if the password is long enough."""\n    check_len = make_rule(8)\n    check_len("abcdefgh")'), []);
  assert.deepEqual(one('test_unicode_name', '    """Unicode names don\'t raise."""\n    login("é", "b")'), []);
  assert.deepEqual(one('test_does_not_raise_on_empty_name', '    login("", "b")'), []);
  assert.deepEqual(one('test_empty_list_accepted', '    login([], "b")'), []);
  // 결과를 만들고 버리면 그 말이 있어도 확인 줄 없음 (AI 가 자주 쓰는 꼴)
  assert.deepEqual(one('test_login_does_not_fail', '    """Login does not fail."""\n    result = login("a", "b")'), ['no-check']);
  assert.deepEqual(one('test_login_success', '    """Test that login succeeds."""\n    response = client.post("/login")'), ['no-check']);
  // 「잘 된다」만으로는 빼지 않는다
  assert.deepEqual(one('test_login_works', '    """Login works."""\n    login("a", "b")'), ['no-check']);
  // 검사 모듈에서 가져온 검사 함수를 부르면 그 검사의 확인을 쓴다
  assert.deepEqual(one('test_docs_example', '    test_app()', 'from docs.example.test_main import test_app\n'), []);
  assert.deepEqual(one('test_docs_example', '    test_app()', 'from docs.example.main import test_app\n'), ['no-check']);
  assert.deepEqual(one('test_docs_example', '    test_mod.test_app()', ''), []);
  // x == x 는 __eq__ 를 시험할 수 있고, x is x 는 늘 참이다
  assert.deepEqual(one('test_eq_reflexive', '    u = login("a", "b")\n    assert u == u'), []);
  assert.deepEqual(one('test_same', '    u = login("a", "b")\n    assert u is u'), ['constant']);
});

test('python weak tests: loosened or flipped unittest, mock and error checks', () => {
  const w = (before: string, after: string) => weakTests([{ file: 'tests/test_login.py', before: wrap(before), after: wrap(after) }]).map((x) => `${x.kind} ${x.detail}`);
  const ut = (body: string) => `import unittest\n\n\nclass LoginTest(unittest.TestCase):\n    def test_locks(self):\n        r = login("a", "b")\n${body}\n`;
  const u = (before: string, after: string) => weakTests([{ file: 'tests/test_login.py', before: ut(before), after: ut(after) }]).map((x) => `${x.kind} ${x.detail}`);
  // unittest
  assert.deepEqual(u('        self.assertEqual(r.failures, 5)', '        self.assertGreaterEqual(r.failures, 5)'), ['loosened assertEqual → assertGreaterEqual']);
  assert.deepEqual(u('        self.assertEqual(r.failures, 5)', '        self.assertTrue(r.failures)'), ['loosened assertEqual → assertTrue']);
  assert.deepEqual(u('        self.assertTrue(r.locked)', '        self.assertFalse(r.locked)'), ['flipped assertTrue → assertFalse']);
  assert.deepEqual(u('        self.assertIsNone(r.error)', '        self.assertIsNotNone(r.error)'), ['flipped assertIsNone → assertIsNotNone']);
  assert.deepEqual(u('        self.assertEqual(r.failures, 5)', '        self.assertEqual(r.failures, 6)'), []);
  // assert 문과 unittest 를 같은 무리로: x == 5 → x is not None
  assert.deepEqual(w('    r = login("a", "b")\n    assert r.error == "locked"', '    r = login("a", "b")\n    assert r.error is not None'), ['loosened == → is not None']);
  assert.deepEqual(w('    r = login("a", "b")\n    assert r.locked == True', '    r = login("a", "b")\n    assert isinstance(r.locked, bool)'), ['loosened == → isinstance']);
  // mock 확인
  assert.deepEqual(w('    send = Mock()\n    login("a", "b", send)\n    send.assert_called_once_with("locked")', '    send = Mock()\n    login("a", "b", send)\n    send.assert_called()'), ['loosened assert_called_once_with → assert_called']);
  assert.deepEqual(w('    send = Mock()\n    login("a", "b", send)\n    send.assert_called_once_with("locked")', '    send = Mock()\n    login("a", "b", send)\n    send.assert_not_called()'), ['flipped assert_called_once_with → assert_not_called']);
  assert.deepEqual(w('    send = Mock()\n    login("a", "b", send)\n    send.assert_called_once_with("locked")', '    send = Mock()\n    login("a", "b", send)\n    send.assert_called_once_with("blocked")'), []);
  // 오류 확인: match 를 뺌 · Exception 으로 넓힘
  assert.deepEqual(w('    with pytest.raises(LockedError, match="5 failures"):\n        login("a", "b")', '    with pytest.raises(LockedError):\n        login("a", "b")'), ['loosened pytest.raises(LockedError, match) → pytest.raises(LockedError)']);
  assert.deepEqual(w('    with pytest.raises(LockedError):\n        login("a", "b")', '    with pytest.raises(Exception):\n        login("a", "b")'), ['loosened pytest.raises(LockedError) → pytest.raises(Exception)']);
  assert.deepEqual(u('        with self.assertRaisesRegex(LockedError, "5"):\n            login("a", "b")', '        with self.assertRaises(LockedError):\n            login("a", "b")'), ['loosened self.assertRaisesRegex(LockedError, match) → self.assertRaises(LockedError)']);
  assert.deepEqual(w('    with pytest.raises(LockedError):\n        login("a", "b")', '    with pytest.raises(LockedError, match="5"):\n        login("a", "b")'), []);
});

test('python weak tests: a test moved to another file is not counted as removed', () => {
  const t = wrap('    assert login("a", "b").locked');
  const w = weakTests([
    { file: 'tests/test_login.py', before: t, after: 'import pytest\n' },
    { file: 'tests/auth/test_login.py', before: null, after: t },
  ]);
  assert.deepEqual(w, []);
  // 이름 뒤를 붙여 둘로 나눈 검사도 지운 것이 아니다
  const one = 'def test_options_attr():\n    assert make().options == 1\n';
  const two = 'def test_options_attr_enable():\n    assert make(True).options == 1\n\n\ndef test_options_attr_disable():\n    assert make(False).options == 0\n';
  assert.deepEqual(kinds(two, one), []);
});

test('python weak tests: the engine reads python test files for weak tests only', () => {
  const set = analyzeFiles({
    key: 'A',
    ref: 'x',
    sha: 'x',
    files: { 'app/login.py': 'def login(a, b):\n    return {}\n', 'tests/test_login.py': wrap('    login("a", "b")') },
    baseFiles: {},
  });
  assert.deepEqual(set.weakTests?.map((w) => `${w.file}:${w.line} ${w.full} ${w.kind}`), ['tests/test_login.py:6 test_locks_after_5_failures no-check']);
  // 파이썬 파일은 요구사항 판정의 코드로 읽지 않는다
  assert.deepEqual(set.analyses.map((a) => a.file), []);
});
