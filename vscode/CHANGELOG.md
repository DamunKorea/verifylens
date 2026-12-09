# Changelog

## 0.32.2

Three readings fixed from a user's report on their own pull request: five rules for a queue screen, written in Korean, where only two were found. No verdict changes on our earlier cases (80 files).

- **「입장」 (being let in) also means `admit`.** "입장한다" was looked up only as `join` / `enter`, so `isAdmitted` was not found. The fixed word list now also has 응답 → `response`, `status`, 혼잡 → `busy`, 매진 → `sold`, and 다시 줄 서기 (queue again) → `retry`.
- **`status === 503` is read as the 503 in the requirement.** "응답이 503이면 혼잡" (show busy on 503) pointed at the line `if (status === 503)` yet said the number 503 was not found, because 응답 (response) did not link to `status`.
- **A function that returns a comparison of words is a deciding line.** `return result === 'noPass' || result === 'busy'` (in `canRetry`) was not read as a check, because only comparisons with numbers were; the requirement stayed "name only". Such a returned comparison is now read as the line that decides.
- **Keywords copied from the code.** `| keywords: canRetry` was split into two words (can, retry) and a test had to name both; one name in the keyword list now counts as one keyword. A keyword that is exactly a function's name in code form (`isAdmitted`, `can_retry`) points at the deciding lines inside that function (not at a function with no check in it, such as `return true`).
- **Korean requirement not linked to the code.** When a requirement written in Korean, without keywords, does not link to the code, the reason now says so (「한국어 낱말이 코드와 안 이어짐」) and the next step shows an example: `- R1: … | keywords: password, attempts, lock`.
- On that pull request: 4 of 5 requirements are now Verified without keywords (2 before), and the fifth with `| keywords: isAdmitted`. With the code broken on purpose, those requirements become Different or Not verified, not Verified. This case was looked at while fixing, so it is not evidence of accuracy. 148 tests, VS Code integration test.

## 0.32.1

Four reading mistakes found on a made-up medical-device example (an infusion pump's settings, with requirements written in Korean). No verdict changes on our earlier cases (80 files).

- **Two comparisons on the same value.** For "reject a rate below 0.1 mL/h", the code has `rate > 500` and `rate < 0.1`. Both matched the value's name and a number, and the first one was taken as evidence. Now, when the scores are equal, the comparison whose number is the requirement's own number wins.
- **Decimal numbers in test names.** "0.1" in a test name was split into "0" and "1", so the test "rate below 0.1 mL/h is rejected" was not linked. A decimal number in a test name that matches the requirement now counts as one shared word.
- **「막힘」 (a blockage) is not "block".** "막힘 압력이 5초 이상이면 경보" (alarm when an occlusion lasts 5 seconds) was read as a rule that rejects something, so a test that checks the alarm was not linked. 막힘 · 막혀 · 막히면 no longer mean reject; 막는다 still does.
- **A count of what was already given.** "At most 4 per hour" against `givenThisHour >= 4` was Different ("allows fewer than 4"). Whether the count already includes the current one is not visible in the code, so it is now Not verified with that reason, as `count`, `used` and `sent` already were. Names with `given`, `taken`, `issued`, `so_far` and `already` are read the same way. Also, 「한 번의 양」 (the amount of one dose) is no longer read as a count of one.
- This example was looked at while fixing, so its result after the fix is not evidence of accuracy. 143 tests, VS Code integration test.

## 0.32.0

Does a passing test really guard the line? A new opt-in check for one pull request. No verdict changes on our earlier cases (it is off unless you ask for it).

- **`ci --pr 123 --run-tests --nudge`: nudge each evidence line by one step.** For each requirement, VerifyLens changes its evidence line on purpose by one step (`5` → `6`, `>=` → `>`, `===` → `!==`, `true` → `false`, a condition turned around, or one call removed), runs that requirement's tests again, and puts the file back. Only lines this pull request changed are nudged, at most 3 per requirement and 12 runs in all (`--nudge-max` to change).
  - A test that passed before and fails now **guards that line**. A requirement that was Not verified only because no test was linked becomes Verified when that test is the requirement's own: its name shares the requirement's words or names the function the requirement names. If the pull request wrote tests for the requirement, one of those must be the one that fails.
  - If every test for the requirement still passes, **no test guards that line**, and a Verified requirement becomes Not verified. It says so only when those tests import that file and the line is in the code the requirement names; otherwise it says it could not nudge, and why.
  - It does not nudge built files (`dist/`, `build/`, `out/`, minified or one-line files). When the evidence function has nothing to nudge, it tries the function this pull request changed that the requirement names (`proto.tz = function …` too). Tests run with `CI=true`, so snapshot files are not written.
  - Output: one line per requirement in the command line, and a "Nudged one step" table in the job summary (`GITHUB_STEP_SUMMARY`) with each changed line before and after and the test that caught it. The GitHub Action does not run your tests, so it does not nudge.
- **Measured** (our own reading of every changed verdict; each was checked by hand by changing the same line and running the whole test suite). Public pull requests in repositories we had not looked at:
  - First run, 20 pull requests: 9 of 47 Not verified requirements correctly became Verified, and 5 verdicts went wrong (the line nudged was in a built file, the tests read the built file, or the line was not the code the requirement named). Not released; the rules above were added.
  - Second run, rules written down before the run, 20 new pull requests from 5 more repositories (one that does not install on Windows was replaced, as the rules said). Tests ran on our machine in 16; in the other 4 the tests read a built file that needs a build first. 7 of 25 Not verified requirements correctly became Verified, each one caught by a test the pull request itself added that checks the requirement's point. None went wrong.
  - The margin is small: one fewer would have missed the bar we set (a quarter). Counting the repository whose tests need a build, it is 7 of 33. A nudge is sometimes coarse (it turns a whole condition around, or removes a call); then "this test guards this line" is true, and whether it guards the requirement's point is decided only from the test's name and from the tests the pull request added.
- 139 tests, VS Code integration test, earlier cases unchanged (80 files).

## 0.31.0

Weak tests in Python too (pytest and unittest). No verdict changes on our earlier cases.

- **Python weak tests.** `weak`, the GitHub Action, the agent hook, the pull request summary and the browser page also read Python test files (`test_*.py`, `*_test.py`). The same shapes as for TypeScript and JavaScript:
  - no check: no `assert` at all; also a comparison written without `assert` (`style.get("bold") == Style(bold=True)`) and an exception made but never raised (`AssertionError("…")` without `raise`). The flag points at that line;
  - `m.assert_called_once` without `()`;
  - **new:** a mock check name that does not exist, such as `assert m.called_once_with(1)`. A Mock returns a new Mock for any unknown name, so this always passes ("not a real mock check");
  - `assert True`, `assert "message"`, `assert (x, "message")` (a tuple is always true);
  - checking the value just given to a mock (`m.return_value = 5`, then `assert m() == 5`);
  - a check that runs only inside `except` (not when the `try` always raises, such as `1 / 0`, or when the `except` only fails the test);
  - a check loosened (`==` → `in` or `>=`, `assertEqual` → `assertIn`, `assert_called_once_with` → `assert_called`, `pytest.raises(X, match=…)` → `pytest.raises(Exception)`, `is None` → `is not None`) or flipped (`==` → `!=`, `assert x` → `assert not x`, `assertTrue` → `assertFalse`), a test skipped (`@pytest.mark.skip`, `pytest.skip()`; `skipif` is not counted), or removed. A test moved to another file, split into `test_x_…` tests, or renamed with almost the same body is not counted as removed.
  These count as checks: `assert`, `raise`, `pytest.raises` / `warns` / `fail`, `self.assert…`, `mock.assert_…()`, helpers that check (in the same file, in `conftest.py`, or in a helper file under `tests/` that pytest does not collect), helpers named `assert_…`, `check_…`, `verify_…`, `expect_…` or `ensure_…`, calling a test function imported from another test module, and turning warnings into errors (a test that shows nothing warns). Fixtures and functions in `conftest.py` are not tests.
  Not listed as "no check": a test whose docstring or name says it must not raise ("Nothing happens if …", "does not raise", `test_…_does_not_raise`), since in pytest just calling the code is the usual way to write that. It is still listed if it makes a result and never uses it (`result = f()` and nothing after). `assert x == x` is not "checks a constant" (it calls `__eq__`, which a test may be checking); `assert x is x` is.
- **The agent hook says what to change.** When it stops on weak tests, the message ends with a hint for each kind found (add `await`, add `()`, use a real mock check), plus "check the real code's result". Requirement checking (evidence and verdicts) is still TypeScript and JavaScript only; on the browser page a pull request with only Python test files shows the weak-test box alone.
- **Browser page: a requirement's tests step names a linked test that checks nothing.** Tests are not run on the page, so the step said only "not run" while the box above said "checks no result". It now reads, for example, "not run · locks the account after 5 consecutive failures · no check".
- **Browser page: weak tests in two groups**, "⊘ Cannot fail" and "△ Weakened", each with its count and a link to it at the top. A group with nothing in it is not shown. The box also says how it decides ("Local rules · No LLM · Same input, same verdict") and links to the public record of mistakes.
- **README pictures redone:** a first look (a passing test with a late lock, and a test that cannot fail), next to AI review, next to an AI fixer (Different 5 → 6, fixed locally, then Verified 5 → 5), and how a wrong flag becomes a rule fix and a public record. Test results in the pictures say where they came from (JUnit run outside the browser); the Python one is marked as a constructed example.
- **Measured** (our own reading of each flag; a regression check, not a benchmark). Three Python repositories we had not looked at, the latest 10 merged pull requests that touched Python tests in each, first run:
  - What the tool shows per pull request: 5 flags in 3 of 30 pull requests, all list-only (none fails the check). 4 were right (an `==` loosened to `in` on purpose, and three removed tests). 1 was wrong: a test renamed with a wider check was counted as removed. Fixed after the run.
  - Every test in the touched test files read as if new (1,408 tests): 6 "no check". 1 is a weak test (named for a call it never checks). 4 are tests meant to show that something runs without an error or a warning; the rule's statement ("it fails only if something throws") is true for them, and the two that turn warnings into errors are no longer listed. 1 was wrong: the `assert` was inside an `exec("…")` string. Fixed after the run.
  - In the three repositories we built the rules on, reading every test (939) found three weak tests: two comparisons without `assert`, and an `AssertionError(…)` that is made but never raised.
  - After that, to look for wrong warnings (development data, not a score): every test in four more Python repositories (2,666 tests). The first run listed 74. 7 were wrong: three tests that call a test function imported from another test module, and four `assert x == x` lines that check `__eq__`. 21 were tests whose docstring says nothing should be raised. Both are fixed above; the same run now lists 46. Among them are real weak tests: two checks that run only inside `except` (the test passes if the request does not time out), an `assert "message"` that is always true, an `x is x`, and an empty test.

## 0.30.1

- **GitHub Action: a requirements file given by an absolute path is found again.** In 0.30.0 the Action looked for the file only relative to the repository folder, so an absolute path was taken as "no requirements file" and only weak tests were checked. Our own Action test caught it: the sample branch that acts on attempt 6 passed. A requirements file you name that does not exist is reported again instead of being skipped. The extension and the command line did not change.

## 0.30.0

Weak tests with no setup. No verdict changes on our earlier cases.

- **`weak`: no requirements file needed.** `npx -y github:DamunKorea/verifylens weak` lists the tests your change added or changed that check no result, or that it weakened (the checks added in 0.29.0). It compares the working folder, uncommitted and new files included, with the base branch, or a commit with `--head`. It exits with 1 when a test checks no result; a loosened, skipped or removed test is reported without failing.
- **The same without a requirements file elsewhere:** `ci` with no `.verifylens/requirements.md` (and no `--requirements` given) checks weak tests only. The GitHub Action does too, so it can be added to a repository with no setup; the job summary lists them. The agent hook, which used to skip a project with no requirements file, now asks the agent once to fix tests that check no result.
- **VS Code: weak tests in the Problems list.** A test that checks no result is a warning; a weakened one is information.
- **Readme:** a short clip of the browser page zooming into a verdict, and the `weak` command near the top. The marketplace keywords include weak tests and test quality.

## 0.29.1

- **The evidence chain agrees with the verdict when the linked test checks nothing.** In 0.29.0 such a requirement became Not verified, but the tests step of its chain still showed a green "passes". The step is now shown as missing (grey) and names why, for example "passes · locks the account after 5 consecutive failures · checks a constant". Found while preparing the JetBrains preview. No verdict changes.

## 0.29.0

Weak tests in a change are now pointed out, and a private pull request can be checked with one line.

- **Weak tests.** Tests a change added or changed are checked by rules for shapes that pass without checking anything. These are the shapes people kept raising about AI-written tests:
  - no check at all (the test calls the code and checks no result, so it fails only if something throws);
  - a matcher that is never called (`expect(x).toBe;`);
  - a fixed value checked against a fixed value (`expect(true).toBe(true)`, `assert.ok(true)`);
  - checking the value just given to a mock (`m.mockReturnValue(5); expect(m()).toBe(5)`);
  - an async check that is not awaited (`expect(p).rejects.toThrow()` without `await` or `return`);
  - a check that runs only inside `catch`, so the test passes when nothing throws;
  - the file under test mocked as a whole (`vi.mock('../src/login')` in `login.test.ts`);
  - a check loosened (`toBe(0)` → `toBeGreaterThanOrEqual(0)`), flipped (`toThrow()` → `not.toThrow()`), skipped, or removed in this change. A test moved to another file is not counted as removed.
  Lines that were already weak before the change are not listed. The list appears in the terminal, as warnings on the pull request, in the pull request summary, on the browser page (click a line to open it), and in the agent hook, which asks the agent once to fix tests that check nothing or were weakened.
- **A requirement linked only to tests that check nothing is not Verified.** It stays Not verified with the reason "the linked test checks no result". Verdicts on all our earlier cases did not change.
- **`ci --pr 123`: one pull request, private ones too.** The requirements come from the pull request text and the issues it closes, read with your own `gh` (only the text). The code is read from this machine's git, so check the pull request out first (`gh pr checkout 123`). `--run-tests` runs your tests here (Vitest, Jest or node:test, or `--test-command`) and uses the results. Your code does not leave this machine.
- **New test files count in the terminal and the agent hook too.** Before, only test files that already existed were compared; a test file the agent had just created was not read for weak tests.
- **Measured** (our own reading of each flag; a regression check, not a benchmark):
  - Three repositories we had not looked at, using three different test tools (vitest, ava, mocha with supertest), the first 10 merged pull requests that touched tests in each, first run: 10 flags in 4 of 30 pull requests. 7 were tests removed in that pull request (true; the pull requests changed behavior, so removing them may be right). 3 were "checks only in catch" and all 3 were wrong: one was a `try` inside a handler function, two were set-up code whose `catch` rethrows while the real checks come later. That rule now looks only at the test's own `try` and only when every check is inside the `catch`; the 3 are gone.
  - Eight repositories seen before (76 pull requests): one test with no check (true: it checks that overlapping calls settle without throwing) and four removed tests. Three wrong "fixed value" flags on a helper (`fetchLang('en')`) were fixed before the first run above.
  - None of these merged pull requests had a test that checks a fixed value, an uncalled matcher, a mock's own value or an unawaited check, so how well those are caught is shown only on our made-up examples in the tests.
- The marketplace page links to our X account, [@the_100_9](https://x.com/the_100_9).

## 0.28.0

Better results on pull requests checked on the browser page: fewer lines that are not requirements, evidence on the lines the pull request changed, and, for requirements that stay Not verified, where to look yourself. Verdicts on all our earlier cases did not change.

- **Fewer lines that are not requirements.** These are now left out when requirements are taken from a pull request or an issue:
  - questions ("Should `0` be treated as OK …?"), offers to help ("Happy to open a PR"), and first-person remarks ("I think …", "I came across this when …"); "I expect …" in an issue is kept;
  - sentence fragments (ending in a comma, or starting with a closing bracket or "and"), table rows, "Fixes #857" lines, notes on test files, "All tests pass", "Updated CHANGELOG.md";
  - the "Alternatives considered", "Out of scope" and "AI model" sections;
  - in an issue, sentences that describe the bug as it is now ("… never fires", "It throws …"). Only sentences that say what should happen are taken. In a bug report, list items that describe the bug are left out too;
  - the title of an issue that names a bug ("… ignore abortOnUnmount") or asks a question, even without a bug template.
- **With a pull request, evidence is looked for in the change first.** If a line the pull request changed matches the requirement well enough, it is the evidence, even when an unchanged line matches a little better. A requirement is then linked only to tests this pull request added: old tests whose names share words with the sentence are not enough.
- **Lines that were only reformatted or moved do not count as changed.** A comment change (`// @ts-ignore` to `// @ts-expect-error`), a brace, or a reordered import is not a change in behavior. One pull request reformatted a whole file, and the evidence landed on a function that only had its formatting changed.
- **Where to look yourself.** When a requirement stays Not verified on a pull request, its card shows the line this pull request changed and the tests this pull request added whose names share a word with the requirement. It is not a verdict; it is the shortest way to check it yourself.
- **Measured** (our own reading of each line; a regression check, not a benchmark):
  - Two repositories we had not looked at, 20 merged pull requests, first run: lines taken as requirements 85 → 72, of which real requirements 36 → 41 (one real one was lost: "I think the query parameters should be untouched" is now read as a first-person remark). Verified 0 → 1 (right), wrong Verified 0 → 0. Of the 40 real requirements still Not verified, 34 now point to the right changed line and 21 show a test that checks them.
  - Six repositories seen while fixing (80 pull requests): right Verified 19 → 29, wrong Verified 12 → 12.

## 0.27.2

From the first check of the agent hook the way Claude Code runs it. No verdict changes.

- **Claude Code hook: the "not stopping again" notice is a warning, not a hook error.** When the code is still wrong after the one fix the hook asks for, the agent is not stopped again. That notice used to exit with code 1, which Claude Code shows as a hook error, so it read as if VerifyLens had failed. It is now a warning message to you (`systemMessage`), as the Claude Code hooks documentation describes.
- **Measured:** the published `npx` command, run the way Claude Code runs a Stop hook, took 30 seconds on the first run with an empty npm cache (the hook limit in the README is 120 seconds) and about 8 to 9 seconds after that. A full agent session (the agent writes, is stopped, fixes) has not been recorded yet.
- **Where we post updates:** the README and the browser page link to our X account, [@the_100_9](https://x.com/the_100_9).

## 0.27.1

A failing check now says what to fix. This is for using VerifyLens next to AI review and fix tools, such as Claude Code's new `/ship`, which work on failing pull request checks. No verdict changes.

- **"What to fix" in the check.** When the GitHub Action (or `ci`) fails, it writes a "What to fix" block to the log and to the job summary:
  - each requirement that is Different or Failed, and its line;
  - the evidence chain with the condition itself (`account.failures > 5`);
  - the values to test at the boundary;
  - a rule not to change the requirements file or the check to make it pass.

  It is the same text the agent hooks already returned. The error mark on the code line now carries the chain too.
- **Lines that are not judged** (process steps, type-level requirements) say "not looked for" in the row under each requirement, instead of "no evidence" and "no test". Found by our JetBrains build.
- **README and store page:** how VerifyLens differs from AI review, and how to use the two together. We have not tried it with `/ship` ourselves yet.

## 0.27.0

Fewer wrong Verified verdicts when you check a pull request on the browser page. In 0.26.0, about half of the Verified verdicts on real pull requests stood on the wrong line. Looking at them, almost all of the wrong ones had an evidence line far from anything the pull request changed. Verdicts on all our earlier cases did not change.

- **With a pull request, the evidence must be in the change.** When the browser page checks a pull request address, it knows which lines the pull request changed. If the evidence line is outside them, the requirement is not called Verified. Its reason is "evidence line is outside this change", so you know to look yourself. Different and Failed are still reported.
  - This applies only to pull request addresses. A requirements file describes the whole feature, so in VS Code, JetBrains and CI a rule that the change did not touch can still be Verified.
- **A settings line or a loop header is not the evidence for a requirement without a number.** A line such as `timeout: options.timeout ?? 10_000` carries every word of its statement, so "Add an init hook" landed on it. A `for` loop header carried every word of the loop body. Both are still used for requirements that have a number.
- **Fewer lines that are not requirements.** These are now left out when requirements are taken from a pull request or an issue:
  - the category names of review-bot summaries ("Bug Fixes", "New Features"), and the lines under their Documentation, Tests and Chores categories;
  - test result lines ("75 passed", "`pnpm build`: passed", "36 failures on main");
  - observed results that end in a mark ("Response status: 500 ✓") and code location notes ("Error handler (`src/handle.ts:728-734`)");
  - the title of an issue that is a bug report: it names the bug, not what the code must do.
- **Clearer words for lines that are not judged, and for a passing test that stays Not verified.** Found by our JetBrains build.
  - A process line or a type-level requirement no longer reads "no evidence found" or "looks for: …", as if VerifyLens had looked. It says "not looked for" and gives the reason.
  - When a test passes but the requirement stays Not verified, the note on the code line now gives the reason too, for example "tests pass · linked only by this change's new tests".

Our own reading of each Verified line (tests counted as passing because CI passed before merge; not a benchmark):

| | 0.26.0 | 0.27.0 |
|---|---|---|
| New: two repositories, 16 pull requests, first run | right 2, wrong 4 | right 2, wrong 3 |
| Seen while fixing: four repositories, 64 pull requests | right 15, wrong 22 | right 17, wrong 9 |

The first run on one of the four, with an earlier draft of this version, went from 9 wrong to 10, which is how the change rule was found. On the new repositories the change is small: the wrong Verified verdicts left have the right line but a sentence that describes the bug, such as an issue title "… ignores abortOnUnmount" or a sentence cut off at a comma.

## 0.26.0

A first test on real pull requests, and what it changed. We ran 17 merged pull requests of a public TypeScript repository and read every line VerifyLens took as a requirement. Half were not requirements, and three of those were Verified. This version fixes that, and an older bug that let lines in test files become evidence. Then we measured on two public repositories we had not looked at. Verdicts on all our earlier cases did not change.

- **Fewer lines that are not requirements.** When requirements are taken from a pull request or an issue, these are now left out:
  - the author's to-do list in pull request templates ("The author should do the following": add tests, run tests, format and lint commands, TSDoc), and lines such as "Add tests for …", "Apply it to …" or "The new tests check …";
  - reasons and quotes ("According to RFC …", "RFC 9110 allows …", "The docs state that …", "This matters for …", "#12 covers …");
  - descriptions of the old behavior ("… was accepted as a valid code", "… made the request throw, so the response was 500", "… already returns 404");
  - the reproduction, environment and "what do you see instead" sections of issue templates, and short list lines that end in a colon.
- **Process lines and type-level requirements are never Verified.** A line such as "Add tests for …" is not linked to code or tests. Its reason is "not a code behavior (a process step)". A line such as "A type error when …" says "type-level requirement, not readable": VerifyLens reads runtime conditions, not TypeScript types.
- **A change's own new tests are linked when their names differ from the sentence.** Only new tests in the test file paired with the evidence file (`coupon.test.ts` and `coupon.ts`) that share a word with the requirement and with the evidence line. They count toward Verified only when the requirement's number was matched in the code. Otherwise the requirement stays Not verified with the reason "linked only by this change's new tests", and the tests are listed so you can check them. On the first run on a new repository, letting them count fully added four wrong Verified verdicts, so we did not.
- **A `test/` or `tests/` folder at the top of the repository is a test folder.** Before, the engine needed a folder above it, so lines in `test/hooks.ts` could become evidence. In one repository, 12 of 16 Verified verdicts stood on such lines. The browser page already read these folders as tests.

Our own reading of each line (tests counted as passing because CI passed before merge; three repositories, not a benchmark):

| | A: 17 PRs (seen while fixing) | B: 17 PRs (new) | C: 15 PRs (new) |
|---|---|---|---|
| Lines taken as requirements | 82 → 54 | 177 → 168 | 66 → 59 |
| Real requirements dropped | 0 | 0 | 0 |
| Verified on the right line | 1 → 3 | 2 → 3 | 2 → 6 |
| Verified but wrong | 5 → 2 | 4 → 4 | 14 → 7 |
| Different | 0 → 0 | 0 → 0 | 0 → 0 |

First runs: on B, the first version of the new-test rule went from 6 Verified to 14 (right 2 → 6, wrong 4 → 8), so the rule was changed before release. On C, the first run changed no verdict and the 13 lines it dropped were all non-requirements; reading its results found the `test/` folder bug. The B and C numbers above are after those fixes.

Still: 13 of the 25 Verified verdicts on these pull requests are on the wrong line, mostly a neighbouring condition or a default value. On real pull requests, open the evidence line before you trust Verified. Summary headings from review bots ("Bug Fixes"), test result lines and design notes are still taken as requirements.

## 0.25.2

A fix to 0.25.1's wording: it said "no test" where tests exist. Our JetBrains build found it, where the notes are seen most, after every save. No verdict changes.

- **"Tests out of date" and "no test results" are not "no test".** 0.25.1 said "no test" whenever no test was linked. That also covered two other cases:
  - test results older than the code, which are set aside;
  - no test results at all, for example no JUnit report was produced.

  In both cases the tests may well exist. The note under the code line, the hover, the Problems list, the report and the reasons now say:
  - "tests out of date" when the results were older than the code;
  - "no test results" when there are no results at all, as on the browser page with no tests typed;
  - "no test" only when results exist but none is linked to the requirement;
  - "test not run" when a test is linked but has no result.
- The evidence chain and the pill next to the attempt numbers use the same words.
- A smoke test had been checking an old word against an old build. It now checks the message itself and runs against a fresh build.

## 0.25.1

The same words for tests everywhere. Our own promotion session found this while recording a GIF on the browser page. No verdict changes.

- **"No test" and "test not run" in every place.** 0.23.0 split the two reasons, but some places still said "no test run" for both: the note under the code line, the hover, the Problems list, the report and the text summary. All of them now say one of four things:
  - "tests pass";
  - "a test fails";
  - "test not run": a test is linked but has no result;
  - "no test": no test is linked.

  The pill next to the attempt numbers says "No linked test" in Korean too.
- **"5회 실패하면" reads as "on the 5th time".** A Korean count such as "연속 5회 실패하면 계정을 잠근다" showed as a bare "5회" among the read-as tags. It now reads "5회째에" in Korean and "on the 5th time" in English. Our JetBrains build pointed this out.

## 0.25.0

The result now shows what VerifyLens read from each requirement sentence. "How do you turn a written requirement into a check without an LLM?" was the question we got most on X: three people asked it separately. The answer is now in the picture. No verdict changes.

- **"Read as" under every requirement.** The requirement step of the evidence chain lists what was read from the sentence, as small tags:
  - the numbers and their direction: "after 5 times", "at most 100", "at least 90 days", "within 15 minutes";
  - an HTTP status: "HTTP 404";
  - the kind of rule: "must block", "only once", "only rule", "needs a check";
  - the state the rule is about: "state: banned";
  - the words it looks for in the code: your keywords, or the sentence's words in the form you wrote them. Glossary words are shown in full ("unique", not "uniqu").

  The browser page and the extension's report show the tags. For example, "Lock the account after 5 consecutive failures" reads as "after 5 times" and looks for lock, account, consecutive and failures. That is why `user.failures > 5` is the line it compares.
- The picture at the top of the README shows the tags.

## 0.24.0

Correct code is called Not verified less often. On a kind of rule VerifyLens had not seen, about half of correct code used to stay Not verified. Someone on X said that is the number they would watch. We wrote new cases of rules that pull requests often carry, and fixed what kept correct code unverified. All of these are our own cases; none is a user report.

- **Tests link more easily, and only where the code agrees.**
  - A test is linked when its name covers at least half of the requirement's ideas and shares a word with the evidence line. Before, it had to cover two thirds. For example, "writes an audit entry when a role changes" now links to "Every role change is written to the audit log".
  - With keywords, a test can also be linked through the requirement sentence. It no longer needs two of the keywords.
  - Korean test names are read through the glossary, so `관리자가 아니면 공지를 올릴 수 없다` links to the keywords `admin, notice`.
  - When the requirement has numbers that VerifyLens could not judge, the wider linking is not used. Otherwise wrong code would be Verified on words alone.
- **"Return 404 when …" is read as a check.** The status code is matched in the code (`res.status(404)`). "When … does not exist / is not found" asks for a condition that handles the missing case.
- **"No activity for 90 days" means at least 90 days.** It used to be read as a value with no direction, so it stayed Not verified.
- **Sending and recording must actually happen.** For "A welcome email is sent after signup" or "… is written to the audit log", a function counts only if it calls something that sends or records. Before, a `mailer` or `audit` parameter that the function never called was enough for Verified.
- **How far to trust it.** Same with and without keywords unless noted.

  | Cases | 0.23.0 | 0.24.0 |
  |---|---|---|
  | 22 cases (37 verdicts) written before the fix: correct code Verified | 16 and 13 of 22 | 19 and 19 of 22 (seen while fixing) |
  | 16 cases (29 verdicts) written after the fix: correct code Verified | 14 and 12 of 16 | **first run 15 and 14 of 16** |
  | the same 16 cases: wrong code called Verified | 4 and 3 | **first run 2 and 2** |

  - The pairs are "with keywords" and "without keywords".
  - On all earlier cases, 10 verdicts changed. All 10 were correct code that is now Verified, and no other verdict changed.
- **Still wrong or not read:**
  - Two wrong Verified remain in the last batch, and 0.23.0 made both too:
    - "Archived projects are hidden from the project list" with no filter, because the function name matches.
    - "The audit log keeps the id of the user who changed a setting" when the log entry leaves the user out.
  - A duration added to a date (`signedUpAt + 14 * DAY_MS`) is not read.
  - An allow-list kept in a constant (`ALLOWED_TYPES.includes(file.type)`) is not read as the check.
  - "Stored in lowercase" and "sorted by relevance" can stay Not verified.

## 0.23.0

The first run on the browser page says more, and a wrong verdict can be reported in two clicks. All of it comes from reading back every reaction we got in Korea and on X: everyone asked how far to trust the verdicts, and nobody has run VerifyLens on their own code yet. No new rule is added, and no verdict changes.

- **A test that was not run is not "no test".** The browser page cannot run tests, so a public pull request used to come back almost all Not verified with "no test", even when its tests were right there. Now:
  - The tests in the pull request are listed under 3 as "not run". Set the ones that passed for you to "passed".
  - A requirement whose linked test was not run says "test not run", and the card lists the test with ○. "No test" now means that no test is linked at all.
  - The same reason shows in the editor, the pull request summary and the command line when a linked test was skipped.
- **"Wrong verdict? Report it"** under every result on the browser page. It copies the requirement, the verdict, the evidence line and a few lines around it, then opens a GitHub issue form. Nothing leaves the page until you post the issue yourself, and the code is not put in the address.
- **A clearer reason for the 0.22.0 state rule.** When the code names the state but no condition reads it, the reason is now "nothing reads that state". It used to say "no deciding check", with advice that only the function name had matched.
- The browser page's JetBrains link points at the JetBrains guide, which always names the latest preview. Before, it pointed at 0.4.1.

## 0.22.0

The evidence-line limits left in 0.21.0 are fixed, and so is a path problem for projects opened through a mapped drive or a link. We found all of it ourselves: the engine limits on cases we wrote after 0.21.0, and the path problem on our JetBrains build. None of it comes from a user report.

- **A state that the code names must be read by the check.** Take "A banned user cannot post comments". When the code has a field, constant or enum value for that state (`banned`, `SUSPENDED`, `CardState.Frozen`), the evidence must be a condition that reads it. Before, two kinds of code with no check at all could be Verified:
  - a block that sets the state another way than `=`, such as `user.ban()`, `sub.state = SubState.Cancelled` or `driver.status = SUSPENDED`;
  - a guard that names the state only in its error message, such as `if (!canEdit) throw new Error('NO_PERMISSION_OR_ARCHIVED')`.

  Now the evidence moves to the condition that reads the state. If there is none, the requirement stays Not verified. This reads English sentences of the form "A <state> <thing> cannot …" and "… who are <state> cannot …".
- **A check in a helper that nothing calls does not count.** A function that is not exported, and whose name appears nowhere else in the file, never runs. Its checks are no longer evidence.
- **Helpers called through other helpers.** `listProduct → checkSeller → assertNotSuspended` is now traced back, up to four steps. Before, the check was put down to a different function and stayed Not verified.
- **A method the checking function calls belongs to the same feature.** `login` calling `account.lock()` no longer makes `lock()` look like a different feature, so the real check `if (account.locked)` stays the evidence. This was a known limit in 0.21.0, where the result was Not verified.
- **Projects opened through a mapped drive or a link.** This covers a `subst` drive such as `V:`, a junction and a symbolic link. git reports the repository's real path. So the editor showed no line notes, the Problems list pointed at the real path, and opening a result opened a second copy of the file. The repository root now keeps the path you opened. Our JetBrains build found this and fixed it in its own 0.14.1; the VS Code extension had the same problem. We checked it in VS Code on a folder opened through a junction, and on a `subst` drive.
- **How far to trust it.** Keywords made no difference.

  | Cases | 0.21.0 | 0.22.0 |
  |---|---|---|
  | 4 known limits from 0.21.0 | 3 Verified with no check, 1 Not verified with the check | all 4 right |
  | 12 cases (25 verdicts) written before this fix | 5 Verified with no check | 0 (seen while fixing, not a score) |
  | 16 cases (32 verdicts) written after this fix | 5 Verified with no check, 25 of 32 right | **first run: none, 31 of 32 right** |

  The verdicts on all other earlier cases are the same as 0.21.0.
- **Still not read:**
  - A helper called through a list, such as `for (const check of [ensureNotExpired]) check(invite)`. It stays Not verified.
  - Uncalled class methods and exported helpers are not recognised as uncalled. In our cases they came out right only because the function name pointed elsewhere.
  - The state rule reads English sentences only. For Korean sentences, use keywords.
  - When the code names the state (`disabled`) but the check reads another word (`!key.enabled`), the requirement stays Not verified.

## 0.21.0

A block that only sets a state is no longer taken as the check for it, and requirements import more cleanly from pull requests. We found all of this ourselves. The engine fix came from our own demo pull request, and the import fixes came from trying a real public pull request on the browser page. None of it comes from a user report.

- **A block that sets a state is not the check for it.** Take "A locked account cannot log in". Before, a block like `if (!matches(password, account.passwordHash)) { … account.locked = true; throw … }` counted as evidence for it, because the block mentions "locked" and throws. Code with no `if (account.locked)` check anywhere was then Verified, which is the worst mistake we can make. When the check was there, the evidence line often pointed at this block instead. Now:
  - Words in the condition count fully, and words that are only inside the block count half.
  - Words the block only sets (`= true`, `= 'closed'`) do not count at all.
  - A block that sets the requirement's state without checking it is not the check for it.
  - For a rejection rule, a plain assignment such as `account.failures = 0;` is not evidence either.
- **Importing requirements from a pull request** (the extension's "Import requirements", and the browser page):
  - Process sections of PR templates (Task Checklist, Related Issue, Testing) and lines such as "I have created a task" are skipped.
  - Prose under a requirement heading such as "Expected behavior" is read even without "must".
  - Ticket prefixes such as "BACK-801 - " are taken off titles.
- **Also since 0.20.0, already on the browser page and the command line:**
  - The browser page can check a public GitHub pull request by its address.
  - `npx -y github:DamunKorea/verifylens ci --worktree` runs the check without installing anything.
  - The command line speaks the computer's language when `--lang` is not given (it was always Korean).
- **How far to trust it.** We counted how often each version called code with the check missing Verified. Keywords made no difference.

  | Cases | 0.20.0 | 0.21.0 |
  |---|---|---|
  | 6 written before the fix | 6 times | 0 |
  | 7 written after a first fix | 6 times | first run 2, after a second fix 1 |
  | 6 written after the second fix | 6 times | **first run 2** |

  On the last batch, the expected verdict went from 6 to 10 of 12. The verdicts on all earlier cases are the same as 0.20.0, with and without keywords.
- **Still not read:**
  - A state set another way than `=`: through a method (`account.lock()`) or an enum value (`SubState.Cancelled`).
  - A rejection whose state word is only in its error message (`throw new Error('DOOR_LOCKED_NO_KEY')`).
  - A check in a helper function that nothing calls.

## 0.20.0

Korean keywords, and two display fixes. All three were found by us. Our JetBrains build found the two display fixes while testing; we found the keyword gap while writing changed-test cases. None are user reports.

- **Korean keywords are read.** `| keywords: 실패, 잠금` is now linked to `failures` and `locked` in the code through the glossary that already links Korean sentences. Before, keywords were taken only as words that appear in the code. Korean keywords therefore matched nothing, and almost every such requirement was Not verified. English keywords work as before.
- **The one-line summary agrees with the evidence line.** Sometimes a linked test passes but something else keeps the requirement Not verified. The summary now names that reason, for example "the test passes, but no deciding check" or "the test passes, but no time window". Before, it said "no linked test", while the evidence line below it said the test passed.
- **Korean units on an English screen.** A Korean requirement on an English screen used to show "allows up to 3번" and a boundary value of "50,000원". It now shows "allows up to 3 times" and "50,000 won". The same goes for people, items, characters, days, hours and minutes. The Korean screen is unchanged.
- **How far to trust it.**
  - On 10 cases written before the keyword fix (20 verdicts, 8 of them for wrong code), 0.19.0 gave the expected verdict for 3, none of them for wrong code. 0.20.0 gives 18, including all 8 for wrong code.
  - On 5 cases written after the fix (10 verdicts), 0.19.0 gave 1. The first run of 0.20.0 gave 7: 3 of the 5 wrong versions were Different, with no wrong Verified and no false alarm. The three it missed are listed under "Still not read" below.
  - The changed-test case with a Korean test name, which 0.19.0 missed, is now shown.
  - All other verdicts are the same as 0.19.0 on all 845 earlier cases.
- **Still not read.**
  - "5점 이하" (at most 5 points) reads 점 as a count, so a rating check is not used as evidence: `rating > 10` is Not verified rather than Different.
  - Keywords that do not cover the variable in the condition (`예약, 취소` against `hoursLeft < 24`) leave the number unfound, with English or Korean keywords. Leaving the keywords out works.
  - Two correct cases with Korean keywords stay Not verified: free shipping from ₩50,000 with `배송비, 무료`, and a single-use coupon with `쿠폰, 사용`.

## 0.19.0

The same picture wherever you look, and tests that were changed to pass. The picture work follows our own review ("make the gap visible in seconds"); the changed-test check came from several people on X describing agents that make a suite green by editing the test. They are not VerifyLens users, and none of this comes from user reports.

- **The evidence chain everywhere.** Requirement → code line → tests → when it acts, with the step that disagrees marked and empty steps shown as grey dashed boxes. It is on every card of the browser page, at the top of the VS Code report, in the GitHub PR summary as a Mermaid diagram (for requirements that are not Verified), and as one line in the agent hook message.
- **Attempt dots.** When the requirement and the code count attempts, two rows of dots show where each acts: "required 5 · code 6 · 1 late".
- **One set of verdict colours and marks.** ✅ Verified green, ⚠️ Different amber, ❌ Failed red, ❔ Not verified grey, the same on the browser page, the report and the PR summary. Before, Different was red on the page and amber in the report.
- **The browser page shows the result first.** The first Different card and its chain are on screen without scrolling, also on a phone. Clicking the file and line in a card selects that condition in the code box; after an edit, the parts that changed are highlighted for a moment.
- **The VS Code report opens on the requirement that needs a look.** Its verdict, "required n → code m" and the evidence chain come first, and the table of all requirements is right below; choosing another requirement in the table changes the chain and the code evidence with it. The task timer, used when timing how long a reader takes, is now behind a "Task timer" button.
- **Tests that were changed in this change.** Each test file is compared with the merge base, test by test, and changed tests are linked to requirements by the same name rules as test results. VerifyLens reports a changed number (5 → 6, 429 → 200), a changed expected value on an assertion line ('LOCKED' → 'BAD_LOGIN'), a weaker or flipped assertion (`toBe(0)` → `toBeGreaterThanOrEqual(0)`, `toThrow(…)` → `not.toThrow()`), fewer assertions, a removed, skipped or todo test, and a changed number in a test helper file that the test imports. It appears in the tests step of the chain (amber, not the red of a failing test), in the PR summary under "Tests changed in this change", in CLI lines, as a GitHub annotation on the test line, in the sidebar, and in the agent hook, which asks once even when the requirement is Verified. Verdict words do not change.
- **How far to trust the changed-test check.** 0.18.0 showed none of these changes. On 11 cases written after building it, the first run was right for 6 (5 of 9 changed tests shown, 1 false alarm); we fixed what it missed. On 8 more cases written after that, the first run was right for 7: all 5 changed tests were shown, with 1 false alarm (an assertion moved into a helper function reads as "1 fewer check"). A test with a Korean name that is not linked to its requirement is not shown. Verdicts are unchanged on all 845 verdict cases.

## 0.18.0

Re-run the tests that failed, and checks on the wrong state. The re-run idea came from a comment on X; the verdict fixes were found by writing cases in areas we had not covered (order states, roles, reminders, single-use codes, bookings). None are user reports.

- **Tests that failed must be run again.** With `--junit`, `ci --worktree` and the agent hooks keep the names of failed tests inside the git folder (`.git/verifylens-failed-tests.json`, never committed). After the code changes, if a new report does not include them, or the report is older than the code, they are named as not run again, and the hook asks the agent once to run them. A Failed requirement lists its failed tests by name. A test that passes is removed from the list.
- **A check on another state is not evidence.** "Orders that have started shipping cannot be cancelled" with code that blocks only `'delivered'` is no longer Verified. The same goes for roles (`'viewer'` against "only the owner"). Korean state words are read: 배송 시작 (shipped) and 배송 완료 (delivered) are told apart; 취소, 승인 and 결제 완료 (paid) are known.
- **A reminder N days before or after is that day.** "A reminder 3 days before the trial ends" is `daysLeft === 3`, not "at least 3 days". Deadlines ("2시간 전까지") and expiry after sending are unchanged.
- **"두 번 예약할 수 없다" is a duplicate rule**, not a limit of two.
- **"Only once" needs a check that looks at whether it was already used** (`usedAt`, `redeemedAt`, `includes`, `some`, an error named `ALREADY_…`). `if (!card) throw new Error('NOT_FOUND')` is not one.
- **How often it says Not verified** is now in [docs/benchmark.md](https://github.com/DamunKorea/verifylens/blob/main/docs/benchmark.md), as asked on X: not an accuracy number, the split of the three verdicts.
- **How far to trust it.** On 20 cases in new areas written before the changes, 0.17.0 gave the expected verdict for 9 with keywords and 10 without, calling wrong code Verified once each and correct code Different once each. On the 20 cases written after the changes, 0.17.0 gave 10 and 9 with 3 wrong Verified each and one false alarm without keywords; the first run of 0.18.0 gave 12 and 15 with 1 wrong Verified each (a gift card check named `NOT_FOUND`), fixed before release. On the way, widening which tests are linked with keywords made a lockout test verify "a locked account cannot log in"; that change was taken back. All 845 cases run with the tests and none gets a wrong verdict. In the older sets 3 verdicts got better and none got worse. The fixed open-source set is unchanged.
- Still not read: rounding, times of day ("밤 10시"), and an overlap check for bookings. A check on another state is Not verified rather than Different.

## 0.17.0

Whose check it is, decorators, time windows and count limits. One wrong Verified in 0.16.0 was found by our own promotion team on the try page; the rest were "not read yet" items in 0.16.0, found by writing new cases ourselves. None are user reports.

- **A check in another feature's function is not evidence, even in a file named for the requirement.** In `signup.ts`, the email check in `subscribe` made "sign-up rejects an invalid email" Verified while `signup` checks nothing. A function name now counts twice as much as a file name. A check belongs to the functions that call it (`register` → `assertValidEmail`) or that use its setting (`MAX_VIDEO_BYTES`), and two classes with a method of the same name (`CartService.add`, `WishlistService.add`) are told apart.
- **"~할 수 없다" is read as a rejection rule**, like "cannot". Before, "만료된 쿠폰은 선물할 수 없다" was not, so a function without the check could be Verified.
- **class-validator decorators are checks.** `@IsEmail()`, `@IsUrl()`, `@IsUUID()` and `@Matches(/^\d{6}$/)` count for "an invalid X is rejected". `@Length(11, 11)` is exactly 11 characters and `@Length(2, 50)` is 2 to 50, so `@Length(2, 100)` against "2 to 50 characters" is Different. `@Min` / `@Max` on a field named `age` are read for "Age must be between 14 and 120". A field with only `@IsString()` is reported as accepted unchecked.
- **A limit per day, hour, week or month needs a time window.** "At most 3 invites per day" with `if (sent.length >= 3)` counts every invite ever sent, so it is Not verified with the reason "no time window". A filter by time (`now - t < 24 * 60 * 60 * 1000`), `isSameDay`, `getMonth() === now.getMonth()`, a database count from `startOfDay(…)`, or a name such as `sentToday` is the window. "한 달에 두 번" is met by a list filtered to the same calendar month.
- **A count kept in a variable is the current count.** `const owned = await db.workspace.count(…)` or `const n = log.filter(…).length` checked before `create` or `push` is read like `list.length`, so `owned >= 3` allows 3 and `owned > 3` allows 4 (Different). Before, correct code like this could be Different.
- **Tests for a count limit.** A test that names the next ordinal and a rejection ("a fourth invite on the same day is rejected", "세 번째 출금은 거부한다", "the 6th upload") is linked to "at most 3 / 2 / 5". A test that does it once ("sends a reset mail") is no longer linked to "at most 3 an hour". "할 수 없다" is read as a rejection in test names.
- **"at most twice" and "thrice"** are read as 2 and 3. Scope words such as "per order" or "per account" are not required in the test name.
- **"between 14 and 120" with `@Min(13)` is Different.** It is wrong whether 14 counts or not. It stays Not verified only when the code matches the other reading of the edge.
- **How far to trust it.** Checks in another function: on 20 cases written after the first fix (not seen while fixing), 0.16.0 gave the expected verdict for 10 with keywords and 11 without, calling wrong code Verified 5 times each; the fixed code gave 17 and 17 with 3 wrong Verified each. After fixing those, the last 20 cases were 11 and 11 on 0.16.0 with 4 and 6 wrong Verified, and 16 and 15 on the first run of 0.17.0, with 1 and 2 wrong Verified (two classes with a method named `add`, a setting used by another function). Both were fixed before release. Time windows and count limits: on the last 20 cases, 0.16.0 gave 10 and 9 with 4 and 2 wrong Verified and 1 and 3 false alarms; 0.17.0 gave 18 and 18 with no wrong verdict on the first run. On the way, a test that sends a mail once was linked to an hourly limit, a person's age was matched to "30 days" again, and a first time-window rule made false alarms in older sets; all fixed before release. All 805 cases run with the tests and none gets a wrong verdict. In the 23 older sets 10 verdicts got better and none got worse. The fixed open-source set is unchanged.
- Still not read: a formula outside a fixed-amount branch, some duplicate checks without keywords, and "once a day" written as a filtered list. With keywords, a check in the right function stays Not verified when the keywords do not cover the test name. See [docs/known-mistakes.md](https://github.com/DamunKorea/verifylens/blob/main/docs/known-mistakes.md).

## 0.16.0

Formulas and schema checks. This follows the third bug shared on X (a flat coupon applied wrongly), which 0.15.0 could only mark Not verified.

- **A fixed amount computed as a percentage is Different.** In a branch for `fixed`, `flat` or `amount` (an `if`, a ternary, a `switch` case, or a function in an object), `total * (1 - v / 100)` is reported as "computes the fixed amount as a percentage (÷100)". Subtracting the amount is the evidence. This holds even when a test passes, because the test can share the same mistake.
- **A format check in a schema is evidence.** `z.string().uuid()`, `.email()`, `.url()`, yup and Joi `.email()` count as checks for "invalid X is rejected". `regex(/^\d{11}$/)` is read as exactly 11 characters, so `\d{10}` against "11 digits" is Different.
- **A check in a function for another action is not evidence.** If `deleteFile` checks nothing, the id check in `getFile` does not verify "deleting a file with an invalid id is rejected".
- **Duplicate checks by key.** `if (prev) return prev` and `findFirst` results count as duplicate checks, and "retried with the same key" counts as a test of doing it twice.
- **With keywords, a rejection rule links only tests that say reject**, as it already did without keywords.
- **How far to trust it.** On the last 20 cases, written after all these changes, 0.15.0 gave the expected verdict for 12 with keywords and 10 without, calling wrong code Verified 2 times each. 0.16.0 gave 18 and 16, with no wrong verdict with keywords and one without. That one (a fixed discount written as a function in an object) was fixed before release. On the 20 cases written before the changes, 0.15.0 gave 13 and 13 with 1 wrong Verified each; 0.16.0 gives 20 and 18. All 685 cases run with the tests and none gets a wrong verdict. Two expected verdicts in earlier sets were corrected from Not verified to Different: they are wrong formulas, which 0.15.0 could not judge. The fixed open-source set is unchanged.
- Not read yet: class-validator decorators such as `@IsEmail()`, and formulas outside a fixed-amount branch.

## 0.15.0

Three real bugs someone shared on X, after testing a verification agent at a hackathon: an invalid email got through, paying twice made two orders, and a flat coupon was applied wrongly. In each case the tests never went there: they used valid emails only, paid once, and used percent coupons. We turned them into requirements and cases.

- **A check in a function for another feature is no longer evidence.** With no email check in sign-up, the newsletter's email check made "sign-up rejects an invalid email" Verified. When a function named for the requirement's subject exists, the check must be there.
- **A schema that takes the field without a check keeps a rejection rule unverified.** `email: z.string()` without `.email()` is reported as "accepted unchecked elsewhere", with the line.
- **"Only once" needs a test that does it twice.** A test that refunds or pays once is not linked to "only once" or "twice still makes one". Test names are read through the same glossary as requirements ("only one" means no duplicates).
- **"두 번 눌러도"** (even if pressed twice) is a scene, not a limit of two. A duplicate check inside the function (`if (existing) return existing`) is the evidence.
- **Coupon amounts** (`FLAT_COUPON = 5000`) are read as settings and as money. "Checked out" and "checkout" are the same word.
- **How far to trust it.** On 20 new cases written after these changes (not seen while fixing), 0.14.0 gave the expected verdict for 11 with keywords and 12 without, calling wrong code Verified 5 times. 0.15.0 gave 18 and 18 with no wrong verdict. On the 20 cases written from the X bugs before the changes (seen while fixing), 0.14.0 gave 15 and 15 with 2 wrong Verified, and 0.15.0 gives 19 and 20. All 625 cases run with the tests and none gets a wrong verdict. The other 18 case sets give the same output as 0.14.0, and the fixed open-source set is unchanged.
- Still not judged: whether a formula is right (a flat coupon computed as a percentage). It stays Not verified unless a linked test fails. See [docs/known-mistakes.md](https://github.com/DamunKorea/verifylens/blob/main/docs/known-mistakes.md).

## 0.14.0

Less to read, more to act on. A reader on OKKY wrote that even with a review service, checking its results was what slowed them down.

- **The PR summary opens only what needs a fix.** Different and Failed requirements are on top, with when the code acts, failed tests and the values to test. The rest is folded:
  - **Worth a look**: Not verified because the code or the wording needs a check (an unclear edge, another condition, no evidence), and unresolved calls.
  - **The other requirements**: Verified ones, and the ones Not verified only because no test ran.
  - With nothing Different or Failed, the body is one line. The GitHub Action writes the same summary to the job page.
- **The requirements panel does the same.** Different and Failed first, then the ones worth a look. Verified and test-only ones are folded under "Other".
- **Values to test at the boundary**, taken from the numbers in the requirement without an LLM. "Lock after 5 failures" gives the 4th and 5th time, "at least 8 characters" gives 7 and 8, "3만 원 이상" gives 29,999 and 30,000, and "3 to 20 characters" gives 2, 3, 20 and 21. They appear in the PR summary, the hover and the agent hook's message, so a test written for the fix checks the right attempt. A rate on its own ("1%") and a counting window ("per minute") give none.
- **Agent hooks** are in a release for the first time: `ci --hook claude|cursor` asks the agent once to fix a Different or Failed requirement before it says it is done, and `ci --worktree` is for git pre-commit. See the README.
- **Known mistakes in one place.** [docs/known-mistakes.md](https://github.com/DamunKorea/verifylens/blob/main/docs/known-mistakes.md) lists every wrong verdict found so far, with the version that fixed it, and what is not read yet.
- **Verdicts are unchanged.** All 18 case sets, with and without keywords, give the same output as 0.13.0. The fixed open-source set is unchanged: 11 of 11 read, 10 of 11 changes caught, 0 changed code called Verified.

## 0.13.0

Fewer wrong verdicts caused by other lines and other files. Found by trying VerifyLens the way a developer would — three usability trials by our promo session on the try page and on two multi-file repositories, not user reports — and then by new cases.

- **A line that only shares a number or a unit with the requirement is no longer evidence.**
  - A string's length is not a count, and a list's length is not a number of characters. "Password reset mail can be sent at most 3 times a day" was matched to `pw.length < 8` in the same file and called correct code Different.
  - A name that shares only a time unit or "age" is evidence only when the code around it names the same thing. Before, `LOCK_MINUTES = 15` in another file made "login tokens expire after 15 minutes" Verified, and a sign-up form's `age.min(14)` made "the free trial lasts 14 days" Verified while `TRIAL_DAYS = 7`.
  - "Only one per person" (하나만) needs a duplicate check; a condition that compares another count (`items.length > 100` in another file) is not one.
  - When the names do not overlap at all, the value must be exactly the same: `items.length > 100` is no longer read as "at most 99".
- **A whole-number tolerance no longer applies to fractions.** `POINT_RATE = 0.02`, and even `0.5`, was Verified against "1%". Now they are Different.
- **Settings with a generic name** (`maxAge`) are linked through the statement that sets them, so `session({ cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 } })` is Verified for "Sessions expire after 7 days".
- **Counting first, then rejecting** (`count++; if (count > 3) throw`) allows 3. 0.12.0 said "runs at most 4 times".
- **"30일에 한 번만" and "once every 24 hours"** mean that much time must pass since the last time.
- **A test that names the first rejected attempt** ("a sixth attempt is rejected") is linked to "at most 5 times".
- **More words without keywords:** 재설정, 보낼, 하루, 입력, 바꾸, 문자 (SMS), 체험, 끝나, 하나만, tried. A function or a non-rejecting condition that covers less than half of what the requirement talks about is no longer enough evidence.
- **Wording:** `POINT_RATE = 0.01` reads "1%" instead of "0.01%". A duration string such as `'1h'` is converted from seconds instead of being shown as "2.5 days". Korean particles follow the last sound (15분으로). A rate limiter's 1-minute window is no longer described as "2 minutes".
- **Try page:** when your requirements or code no longer share a line with the example, the example's tests are removed and a note says so. On a narrow screen, a bar at the bottom shows the result and jumps to it.
- **CLI summary:** the "prototype v0" label is gone. The section listing tests not run and evidence not found is now named that, so it does not read like the Unverified count.
- **How far to trust it.** On 20 new multi-file cases written after all the changes, 0.12.0 gave the expected verdict for 19 with keywords and 13 without, calling wrong code Verified once. 0.13.0 gave 19 and 18, with no wrong verdict. The numbers for the other batches and for the trial repositories are in the release notes. They are our own cases, so read them as a regression check, not a benchmark. All 585 cases run with the tests and none gets a wrong verdict. The fixed open-source set is unchanged.

## 0.12.0

More rules read correctly. As before, found by writing new cases ourselves.

- **"Orders under 10,000 won are not accepted"** is read as a refusal. Before, correct code (`total < 10000` throws) was called Different.
- **"Once per person", "only once", "상품마다 한 번만"** mean the code must check for a duplicate. A function that never checks is no longer Verified. "마다" is a time window only after a time word (하루마다), not after 상품.
- **Rates stored as fractions in settings.** `VAT_RATE = 0.1` is compared with "10%", so `0.08` is Different. Fee, tax, commission and discount names count as settings.
- **Timer values.** `setInterval(refresh, 60000)` against "every 30 seconds" is Different.
- **A setting named for another thing is not used.** `RETURN_FEE = 3000` is not evidence for "the shipping fee is 3,000 won", and `TAX_RATE = 0.05` is not evidence for a 5% point rate. Both stay Unverified instead of Verified.
- **How far to trust it.** On 15 new cases written after all the changes, 0.11.0 gave the expected verdict for 9 and 0.12.0 for 14, both without a wrong verdict. On an earlier new batch of 17, the changes made one wrong Verified (the RETURN_FEE case). That is fixed, and those 17 now count as seen. The fixed open-source set is unchanged.

## 0.11.0

Time rules are read better. Found by writing new cases ourselves while waiting for more reader feedback.

- **A time difference with no name is judged.** `Date.now() - sentAt > 12 * HOUR` against "expires after 24 hours" is now Different. Before, a comparison like this was only accepted when the number already matched, so a wrong number stayed Unverified.
- **More time wording:** "14 days after signup", "1 hour before the start" (at least 1 hour ahead), and "5 times per minute", where the minute is a counting window, not a limit.
- **"Blocked when the stock is 0"** needs the condition to cover 0. `stock < 0` does not block 0, so it is Different now. 0.10.0 called it Verified.
- **Counting a filtered list.** `recent = attempts.filter(...)` followed by `attempts.push(...)` counts as checking before adding. 0.10.0 read it as one short and called correct code Different.
- **Percent caps written as fractions.** `Math.min(rate, 0.7)` against "at most 50%" is compared instead of skipped.
- **How far to trust it.** On 19 new cases written after these changes, 0.10.0 gave the expected verdict for 8 of 19, called wrong code Verified once, and called correct code Different once. 0.11.0 gave 14 with keywords and 15 without, with no wrong verdicts. On the 21 cases written before the changes (seen while fixing), 0.10.0 gave 11 and 10, and 0.11.0 gives 20 and 17. The fixed open-source set is unchanged.
- Still not read: "once per product" (it reads 마다 as a time window), and a 10% rate stored as `0.1` in a setting.

## 0.10.0

Changes from more reader feedback.

- **Use it in CI.** "With thousands of pull requests you cannot check by eye" (OKKY). A GitHub Action, `DamunKorea/verifylens@v0.10.0`, runs on every pull request, marks the deciding line of a requirement that is Different, writes a summary to the job page and fails the check. `fail-on` decides which results fail it. The same check runs locally with `node src/cli.ts ci`. See the README.
- **Sign-up rules are read better.** "I always click through the sign-up flow first" (X). A requirement that needs a check ("must accept the terms", "can only sign up once") is no longer Verified when only the function name matches; it is Unverified with the reason "no deciding check". "Only once" without a time window means no duplicates, not a count of 1. "6 digits" and "exactly 4" mean exactly that value. More Korean words are in the glossary (숫자, 약관, 올바르지 않으면 …).
- **How far to trust it.** On 21 new account cases written after these changes, 0.9.0 gave the expected verdict for 15 and called wrong code Verified 1–2 times; 0.10.0 gave 18 and 0 times. On the 20 sign-up cases written before the changes (seen while fixing), 0.9.0 gave 14 and 12 (with and without keywords), 0.10.0 gives 18 and 18. The fixed open-source set is unchanged: 11 of 11 read, 0 changed code called Verified.

## 0.9.0

Changes from reader feedback on OKKY.

- **"Unverified" now says why, by kind, and what to do next.** The kinds are: wording has no direction, edge value unclear, execution order not visible, value not readable, number not found, conflicting values, no evidence, extra condition, no test, and tests out of date. They appear in the requirements panel, the hover, the summary and the [try page](https://damunkorea.github.io/verifylens/).
- **A second setting with the same name and a different value keeps the result Unverified.** In nanoid the default length 21 is written in two functions. Changing one of them to 45 used to stay Verified, because the other 21 was still there.
- **Every version is measured on the same fixed set.** It has 11 documented rules from 6 open-source projects, pinned to commits ([docs/benchmark.md](https://github.com/DamunKorea/verifylens/blob/main/docs/benchmark.md)). Changed code that was still called Verified went from 1 in 0.8.0 to 0 in 0.9.0. Verdicts on the 378 test cases are the same as in 0.8.0.
- **Try it in your browser.** A page that runs the same engine without installing anything: https://damunkorea.github.io/verifylens/

## 0.8.0

Range wording is read correctly, and many more requirements can be judged without keywords.

- **Range wording in English and Korean.** `up to and including`, `up to but not including`, `no more than`, `not less than`, `must not exceed`, `3 to 20`, `between 1 and 10 inclusive`, `from 1 to 10`, `1~10`, `1부터 10까지`, `positive`, `non-negative`, `양수`. In 0.7.0 several of these were misread, so a wrong boundary could be marked Verified. `between 1 and 10` without "inclusive" is not called Different when the code leaves out the edges, because the sentence does not settle them. That case stays Unverified.
- **Keywords are needed less often.** Forms of a word now meet (`retry` / `retried` / `retries`, `reserve` / `reserved`), the Korean glossary covers more everyday nouns, and a test is linked when the number in the code was confirmed and the test name gives the same number and the same subject.
- **A limit is judged where it is used.** `MAX_SIZE = 8 MB` alone no longer settles "up to 8 MB" when the code says `size >= MAX_SIZE`. Constants imported through path aliases (`@/...`, `@services/...`) and re-exports are followed. Unit constants such as `HOUR` are not treated as settings.
- **Narrow checks are caught.** `count === 1` against "any positive count" is Different, and limits in bytes and percent compare `>` and `>=` strictly.
- **Still Unverified on purpose:** wording that leaves the edge open ("every 90 days"), and "after 5 failed logins" when the code that counts the failures is not visible.
- 378 cases now run with the tests. On 33 new cases written after these changes, without keywords, 0.7.0 gave the expected verdict for 23 and 0.8.0 for 32. Wrong code marked Verified went from 1 to 0. We wrote these cases ourselves, so read them as a regression check rather than a benchmark.

## 0.7.0

Numeric rules are now actually checked, not only "after N failures".

Trying VerifyLens on other kinds of code showed a serious gap: in a made-up shop it marked `total > 50000` as verified for "50000 or more". Any number that was not a retry counter was effectively ignored.

- **Amounts, ages, lengths, limits, durations and percentages are compared with the code.** `total > 50000` against "50000 or more" is now `Different`, and so is `age <= 14` against "under 14", or `cart.length > 20` before a `push` against "at most 20".
- **"Verified" is no longer given when the number could not be confirmed.** If the code reads the limit from `process.env`, no matching comparison exists, or the sentence leaves the boundary open ("after 7 days" with `days >= 7`), the requirement stays `Not verified` and says why.
- **More ways of writing the rule are understood.** In the sentence: `50,000`, `5만 원`, `다섯 번`, `at least`, `no more than`, `under`, `must not exceed`, `10MB`. In the code: constants (also imported or in objects and readonly fields), `5 * 60 * 1000`, `return x >= 8`, arrow functions, `!(x >= 8)`, `for` / `while` loop counts, countdowns, `.min(8)` / `.max(20)`, `@MaxLength(15)`, `Math.min`, `slice(0, 50)`, and settings such as `windowMs`, `expiresIn: '1h'`, `options.retries ??= 10`, `setTimeout(fn, 30000)`.
- **"Only admins" with an extra condition** (`role !== 'admin' && amount >= 100000`) is no longer verified.
- 178 cases now run with the tests, and the rules were tried on real code from validator.js, express-rate-limit, p-retry, ky, helmet and nanoid.

## 0.6.1

- **On Open VSX.** Cursor (and other editors that use Open VSX) can now install VerifyLens by searching for it in the Extensions view. The install section says so instead of "Not on Open VSX yet".
- No change to the extension itself.

## 0.6.0

English UI.

- **The whole UI is available in English.** The requirements panel, the note at the end of each evidence line, the hover, the Problems entries, the report, messages and the PR summary follow VS Code's display language: Korean when VS Code is in Korean, English otherwise. The line note now reads `← R2 · Different · acts on attempt 6 (requirement: 5) · but the test passes`.
- **`verifylens.language`** (`auto` / `ko` / `en`) overrides it. If you use VS Code in English and want the Korean text back, set it to `ko`.
- **The sample comes in English too.** "Try the sample" uses the same case with the requirements written in English.
- `verifylens.summaryLanguage` now defaults to `auto` (same language as the panel). Decisions you recorded earlier are kept and shown in the current language.
- The command line takes `--lang en` (`npm run demo:en`).
- No change to what is detected or how.

## 0.5.2

Lead with what running the tests cannot show.

- **The demo now passes every test.** Result B comes with a test the AI wrote with the same misunderstanding as the code (named "after 5 failures", but it checks after six). All tests are green, and R2 is still `다름`: the condition fires on the 6th attempt.
- **A passing test that disagrees with the computed behavior is called out.** The line note reads `검사는 통과` instead of `검사 통과`, and the hover, the report and the PR summary say that the test passes while the computed attempt differs, and ask you to check that the test exercises the same count as the requirement.
- Nothing changes for failing tests or for requirements without a test.

## 0.5.1

- Checked on **Cursor 3.29** with the same `.vsix` (use the editor window; extensions are not loaded in Cursor's agent window).
- Listing details for the VS Code Marketplace and Open VSX (preview flag, banner, keywords). No change in behaviour.

## 0.5.0

Check the change while it is still in front of you: before the commit, before the PR.

- **Uncommitted changes are checked.** "Check my changes" reads your working tree (committed + uncommitted + new files) and re-checks when you save a file or when something outside the editor, such as an AI agent, writes one. `verifylens.includeUncommitted` turns this off.
- **Run tests from the editor.** The beaker icon detects Vitest, Jest or `node --test` from `package.json`, runs them, reads the report (JUnit XML or Jest/Vitest JSON) and re-checks. `verifylens.testCommand` covers other runners.
- **Outdated test results are not trusted.** If the report is older than the code, its passes and failures are ignored and the requirements show `미확인 · 검사 오래됨` until the tests are run again.
- **A numeric condition far from the requirement is still caught.** "after 5 failures" against `failures > 3` used to be linked to the surrounding block; it is now linked to the condition and reported as acting on the 4th attempt.
- **Fewer questions.** The base branch is taken from the remote default, or `main` / `master` / `develop`, without asking.
- Decisions are tied to the exact content: editing an uncommitted file drops a decision recorded before the edit.

## 0.4.1

Fixes found by recording the extension in a real VS Code window.

- Checking a single branch no longer calls it "결과 A": the list shows `auth.ts:21`, and the hover drops the result column.
- The hover leads with the attempt strip, so the computed behaviour is visible without scrolling; the rows of the strip now line up (Korean labels are padded with full-width spaces).
- The status icon in the gutter appears on the first line of a multi-line condition only, and the Problems squiggle covers that line only.

## 0.4.0

- **Import requirements** instead of typing them: from the current branch's GitHub PR and the issues it closes, from an issue number or URL (both through your own `gh`; only the text is read, code is not sent), or from text you copied from Jira, Linear or chat. Extraction is rule-based: a section named "Acceptance criteria" / "요구사항" first, then checklists, then "must / ~해야 한다" sentences, then the title. Existing requirements can be kept and appended to.
- **No keywords needed.** A requirement written as a plain sentence is linked to code automatically: English by its own words, Korean through a fixed glossary of common terms. `| keywords:` still pins a link by hand.
- **Automatic links cannot create false reassurance.** For them a test counts only when its name covers at least two thirds of the requirement's concepts, and a "must not / 않는다" requirement needs a test that talks about rejection or failure. Otherwise the requirement stays "not verified". Hover and PR summary say when a link was automatic.
- When scores tie, the evidence is now the inner condition with the matching number rather than its enclosing block.

## 0.3.0

- **What makes it different is now up front:** the list, the status bar and the report lead with "N of M requirements verified by evidence and tests"; the demo says what the AI claimed next to what was actually verified; the hover and the PR summary draw when the code acts, attempt by attempt (`1 2 3 4 5 [6]  ✗ 1회 늦음`); every fact is labelled with where it came from (code analysis, computed, executed test) and "no AI inference"; a requirement that is not verified says why (`미확인 · 검사 없음`).
- **Copy verification summary for a PR:** one click (clipboard icon in the Requirements panel, the button in the report, or the command palette) copies a GitHub-markdown table with each requirement's status, evidence line, behavior, test result and your recorded decision, plus failed tests and what is still not verified. Paste it into the PR description or a comment so the reviewer does not have to redo the check. `verifylens.summaryLanguage` switches it to English.

## 0.2.0

Editor-native redesign.

- **In the code:** a short note at the end of each evidence line (`← R2 · 다름 · 6번째 시도에 동작 (요구사항 5회) · 검사 실패`), a status icon next to the line number, and a hover with the evidence table (result, condition, attempt, test) and the failing test's message.
- **Side-by-side diff:** `A ↔ B 비교` opens VS Code's own diff editor at the deciding line. With one branch it compares against the base.
- **Problems panel:** lines that need attention are listed there, so F8 walks through them.
- **Stays up to date:** re-runs by itself when you commit, switch branches, edit the requirements file or produce a new JUnit report.
- **Your decision, in the list:** record use / fix / verify more / hold from the list, the lens or the report. It shows next to the requirement and is dropped when the code changes.
- **Requirements panel:** shorter rows that fit a narrow side bar, a badge with the number of requirements that need attention, and a line saying what was compared.
- **Report panel:** follows the editor's dark theme colors and fonts, with a side-by-side button per requirement.
- New settings: `verifylens.autoRerun`, `verifylens.inlineNotes`, `verifylens.problems`.

## 0.1.1

- Works in Restricted Mode (untrusted folders): the VerifyLens view and the demo are available; checking or comparing branches asks you to trust the folder first. Previously the whole extension was disabled there, so its icon did not appear.

## 0.1.0

- First preview: requirements side panel, report panel, highlighted evidence lines with code lens, demo with a sample repo, check current branch, compare two branches.
