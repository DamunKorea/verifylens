// CI(GitHub Actions)에서 돌리는 검사. PR 이 많아 사람이 하나씩 볼 수 없을 때를 위한 것이다
// (OKKY 댓글: 「PR 이 수천 개씩 배포되는 곳에서 눈으로 확인은 쉽지 않다」).
// 요구사항마다 한 줄을 출력하고, GitHub 에서는 근거 줄에 표시(annotation)를 남기고 요약을 작업 요약에 쓴다.
// 「다름」 · 「실패」(기본값)가 있으면 종료 코드 1 로 PR 검사를 실패시킨다.
//
// --worktree: 커밋 전 변경까지 본다 (커밋한 것 + 커밋 전 수정 + 새 파일). pre-commit 같은 git 훅에서 쓴다.
// --hook claude|cursor: AI 에이전트가 「끝났다」고 멈출 때 도는 훅 (X 의견: 에이전트가 끝내기 전에 돌리고 싶다).
//   표준 입력의 JSON 을 읽고, 커밋 전 코드 변경이 있을 때만 검사한다. 「다름」 · 「실패」가 있으면 에이전트에게
//   고치라는 말을 돌려준다 (Claude Code: {"decision":"block"}, Cursor: {"followup_message"}).
//   한 번 돌려보낸 뒤에도 그대로면 더 막지 않고 사람에게만 알린다 (종료 코드 1). 끝없이 돌지 않게 하려는 것이다.
//   훅에서는 표준 출력을 에이전트에게 주는 JSON 에만 쓰고, 알림은 표준 오류로 보낸다. 요구사항별 줄은 쓰지 않는다.
// 실패했던 검사를 다시 돌렸는가 (X 의견: 「고쳤다고 하면 원래 실패하던 단계를 그대로 다시 돌리게 한다」):
//   작업 폴더를 볼 때 --junit 을 주면, 실패한 검사 이름을 git 폴더 안(.git/verifylens-failed-tests.json)에 적어 둔다.
//   코드가 바뀐 뒤 새 결과에 그 검사가 없거나(일부만 돌림) 결과가 코드보다 오래됐으면 「다시 돌리지 않음」으로 알리고,
//   훅에서는 에이전트에게 한 번 그 검사를 다시 돌리라고 돌려보낸다. 통과하면 목록에서 지운다.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { analyzeResult, evaluate, resummarize } from './engine.ts';
import { nudgeLine, nudgeSummary, runNudges, type NudgePlan } from './nudge.ts';
import { git, mergeBase, topLevel as gitTopLevel, uncommittedFiles, worktreeChangedFiles } from './git.ts';
import { parseRequirements } from './requirements.ts';
import { parseTestReport } from './tests.ts';
import { testPointsLine } from './testpoints.ts';
import { undecidedReasons } from './summary.ts';
import { undecidedLabel } from './numeric.ts';
import { L, getLang, wOverall } from './i18n.ts';
import { CANT_FAIL, weakLine } from './weaktests.ts';
import { PY_TEST_FILE } from './weakpy.ts';
import type { Overall, Report, ReqSummary, Requirement, ResultSet, TestCase, TestEdit, WeakTest } from './types.ts';
import { allLenses, chainSteps, chainText, changedTestLine, changedTests, detectTestPlan, fetchPr, ghError, ghRunner, prSummary, requirementsFrom, summaryLine } from '../vscode/src/model.ts';
import type { GhRun, Lens, SourceText } from '../vscode/src/model.ts';

const FAIL_WORDS: Record<string, Overall> = { different: '다름', failed: '실패', unverified: '미확인' };
const CODE_EXT = /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/;

// GitHub 작업 명령의 글은 %, 줄바꿈을, 속성 값은 : 와 , 도 바꿔 써야 한다
const escData = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s: string) => escData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** 사용법이 틀렸을 때. CI 에서는 종료 코드 2, 훅에서는 1 (Claude Code 에서 2 는 「멈추지 말라」는 뜻이라 쓰지 않는다). */
export class UsageError extends Error {}

export type Hook = 'claude' | 'cursor';
export type CiIO = { out: (s: string) => void; err: (s: string) => void };
const consoleIO: CiIO = { out: (s) => console.log(s), err: (s) => console.error(s) };

export function parseFailOn(value: string | undefined): Set<Overall> {
  const words = (value ?? 'different,failed').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const unknown = words.filter((w) => !FAIL_WORDS[w]);
  if (unknown.length) throw new UsageError(L(`--fail-on 에 모르는 값이 있습니다: ${unknown.join(', ')} (different · failed · unverified)`, `Unknown --fail-on value: ${unknown.join(', ')} (use different, failed, unverified)`));
  return new Set(words.map((w) => FAIL_WORDS[w]));
}

function hookKind(v: string | undefined): Hook | undefined {
  if (v === undefined) return undefined;
  if (v === 'claude' || v === 'cursor') return v;
  throw new UsageError(L(`--hook 은 claude 또는 cursor 입니다: ${v}`, `--hook must be claude or cursor: ${v}`));
}

function parseHookInput(text: string | undefined): Record<string, unknown> {
  if (!text?.trim()) return {};
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** 훅이 알려 준 프로젝트 폴더. --repo 가 있으면 그쪽이 먼저다. */
function hookDir(hook: Hook | undefined, input: Record<string, unknown>): string | undefined {
  if (hook === 'claude') return str(process.env.CLAUDE_PROJECT_DIR) ?? str(input.cwd);
  if (hook === 'cursor') return str(process.env.CURSOR_PROJECT_DIR) ?? (Array.isArray(input.workspace_roots) ? str(input.workspace_roots[0]) : undefined);
  return undefined;
}

function topLevel(dir: string): string {
  try {
    return resolve(gitTopLevel(dir));
  } catch {
    throw new UsageError(L(`git 저장소가 아닙니다: ${dir}`, `Not a git repository: ${dir}`));
  }
}

function refExists(repo: string, ref: string): boolean {
  try {
    git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** 비교 기준. 주지 않으면 CI 는 origin/main, 작업 폴더 검사는 origin/main · main · origin/master · master 중 있는 것. */
function pickBase(repo: string, given: string | undefined, worktree: boolean): string {
  if (given) {
    if (!refExists(repo, given)) throw new UsageError(L(`비교 기준을 찾지 못했습니다: ${given} (--base 에 있는 브랜치나 커밋을 주세요)`, `The base was not found: ${given} (give --base an existing branch or commit)`));
    return given;
  }
  const tries = worktree ? ['origin/main', 'main', 'origin/master', 'master'] : ['origin/main'];
  const found = tries.find((r) => refExists(repo, r));
  if (!found) throw new UsageError(L(`비교 기준을 찾지 못했습니다 (${tries.join(', ')}). --base 로 정해 주세요.`, `No base was found (${tries.join(', ')}). Set one with --base.`));
  return found;
}

const mtime = (p: string) => {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
};

const slash = (p: string) => p.split('\\').join('/');

const quoteList = (names: string[]) => names.map((n) => `"${n}"`).join(', ');

/** 에이전트에게 돌려줄 말: 어긋난 요구사항, 이유, 근거 줄, 실패한 검사 이름. */
function agentMessage(blocking: ReqSummary[], why: (s: ReqSummary) => string, lenses: Lens[], reqPath: string, report: Report): string {
  const lines = [
    L(`VerifyLens: 코드가 ${reqPath} 의 요구사항 ${blocking.length}개와 맞지 않습니다.`, `VerifyLens: the code does not match ${blocking.length} requirement(s) in ${reqPath}.`),
  ];
  for (const s of blocking) {
    const lens = lenses.find((l) => l.reqId === s.req.id);
    lines.push(`- ${s.req.id} · ${wOverall(s.overall)}: ${s.req.text}`);
    const detail = [why(s), lens ? `${lens.file}:${lens.line}` : ''].filter(Boolean).join(' — ');
    if (detail) lines.push(`  ${detail}`);
    // 근거 사슬 한 줄: 어느 칸이 어긋나거나 비었는지 (✗ 어긋남 · ? 비어 있음)
    lines.push(`  ${chainText(chainSteps(report, s.req.id))}`);
    // 실패한 검사는 이름으로 짚는다. 고친 뒤 바로 그 검사를 다시 돌려야 고쳤다고 할 수 있다
    const failed = (report.sets[0]?.perReq[s.req.id]?.tests ?? []).filter((t) => t.status === 'fail').map((t) => t.name);
    if (failed.length) lines.push(`  ${L('실패한 검사(고친 뒤 다시 돌릴 것)', 'Failed tests (run them again after the fix)')}: ${quoteList(failed)}`);
    // 테스트도 같은 착각으로 쓰지 않게, 요구사항의 숫자에서 뽑은 경계값을 함께 준다
    const points = testPointsLine(s.req);
    if (points) lines.push(`  ${L('경계에서 시험할 값', 'Values to test at the boundary')}: ${points}`);
  }
  lines.push(
    L(
      '요구사항이 말하는 대로 코드를 고쳐 주세요. 요구사항 자체가 틀려 보이면 요구사항 파일이나 검사를 바꾸지 말고 사용자에게 물어보세요.',
      'Fix the code so it does what each requirement says. If a requirement itself looks wrong, ask the user instead of changing the requirements file or the check.',
    ),
  );
  return lines.join('\n');
}

/** 요구사항의 검사를 이번 변경에서 바꾸거나 지웠을 때 에이전트에게 돌려줄 말 */
function editedMessage(items: { s: ReqSummary; e: TestEdit }[]): string {
  return [
    L(
      'VerifyLens: 이번 변경에서 요구사항에 이어진 검사를 바꾸거나 지웠습니다. 검사가 통과하는 것이 이 변경 덕일 수 있습니다.',
      'VerifyLens: tests linked to requirements were changed or removed in this change. They may pass only because of that change.',
    ),
    ...items.map(({ s, e }) => `- ${s.req.id} · ${s.req.text}: ${changedTestLine(e)}`),
    L(
      '검사가 코드가 하는 일이 아니라 요구사항이 말하는 것을 확인하도록 되돌려 주세요. 요구사항이 바뀐 것이라면 검사를 고치기 전에 사용자에게 물어보세요.',
      'Make each test check what the requirement says, not what the code does. If the requirement itself changed, ask the user before changing the test.',
    ),
  ].join('\n');
}

/** 에이전트를 돌려보낼 약한 검사: 결과를 확인하지 않는 것 · catch 안에서만 확인 · 느슨하게 · 뒤집음 · 건너뜀 (지운 검사 · 가짜로 바꾼 파일은 사람이 볼 곳으로만) */
const AGENT_WEAK = (w: WeakTest) => CANT_FAIL.has(w.kind) || w.kind === 'catch-only' || w.kind === 'loosened' || w.kind === 'flipped' || w.kind === 'skipped';
function weakMessage(items: WeakTest[]): string {
  return [
    L('VerifyLens: 이번 변경의 검사 가운데 결과를 확인하지 않거나 약해진 것이 있습니다. 통과해도 요구사항을 확인했다는 뜻이 아닙니다.', 'VerifyLens: some tests in this change check no result, or were weakened. Passing them does not show the requirements are met.'),
    ...items.slice(0, 10).map((w) => `- ${weakLine(w, getLang())}${w.code ? `\n    ${w.code}` : ''}`),
    L(
      `각 검사가 요구사항이 말하는 결과를 기대값으로 확인하게 고쳐 주세요(${fixHints(items, 'ko')}). 요구사항이 바뀐 것이라면 검사를 약하게 하기 전에 사용자에게 물어보세요.`,
      `Make each test check the result the requirement states as its expected value (${fixHints(items, 'en')}). If the requirement itself changed, ask the user before weakening a test.`,
    ),
  ].join('\n');
}
/** 고칠 방법: 나온 꼴에 맞는 것만 (파이썬 검사에 await 를 말하지 않게, 0.31.0) */
function fixHints(items: WeakTest[], lang: 'ko' | 'en'): string {
  const has = (k: WeakTest['kind']) => items.some((w) => w.kind === k);
  const ko = lang === 'ko';
  const out: string[] = [];
  if (has('not-awaited')) out.push(ko ? 'await 를 붙이고' : 'await async checks');
  if (has('matcher-not-called')) out.push(ko ? '확인 뒤에 () 를 붙이고' : 'call the check with ()');
  if (has('mock-typo')) out.push(ko ? '있는 mock 확인(assert_called_once_with 등)을 쓰고' : 'use a real mock check such as assert_called_once_with');
  out.push(ko ? '고정 값이나 방금 정한 가짜 값이 아니라 실제 코드의 결과를' : 'check the real code’s result, not a fixed value or the value just given to a mock');
  return out.join(ko ? ', ' : ', and ');
}

/** 전에 실패한 검사를 적어 두는 파일 (git 폴더 안이라 커밋되지 않는다) */
function failedStatePath(repo: string): string {
  return resolve(repo, git(repo, ['rev-parse', '--git-path', 'verifylens-failed-tests.json']).trim());
}
function readFailedState(file: string): string[] {
  try {
    const v: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const tests = v && typeof v === 'object' ? (v as { tests?: unknown }).tests : undefined;
    return Array.isArray(tests) ? tests.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export type RerunCheck = { notRun: string[]; passedNow: string[] };

/**
 * 전에 실패한 검사를 다시 돌렸는가.
 * fresh: 지금 코드보다 새 테스트 결과(없으면 null). staleFailed: 코드보다 오래된 결과에서 실패한 검사.
 * 다시 돌리지 않은 것 · 아직 실패하는 것은 다음 번을 위해 남기고, 통과한 것은 지운다.
 */
export function checkRerun(stateFile: string, fresh: TestCase[] | null, staleFailed: string[]): RerunCheck {
  const before = readFailedState(stateFile);
  let notRun: string[];
  let passedNow: string[] = [];
  let failingNow: string[] = [];
  if (!fresh) {
    notRun = [...new Set([...before, ...staleFailed])];
  } else {
    const status = new Map(fresh.map((t) => [t.name, t.status]));
    notRun = before.filter((n) => !status.has(n));
    passedNow = before.filter((n) => status.get(n) === 'pass');
    failingNow = fresh.filter((t) => t.status === 'fail').map((t) => t.name);
  }
  const keep = [...new Set([...failingNow, ...notRun])];
  try {
    if (keep.length) writeFileSync(stateFile, JSON.stringify({ tests: keep, at: new Date().toISOString() }, null, 2) + '\n');
    else rmSync(stateFile, { force: true });
  } catch {
    // 적어 두지 못해도 이번 검사는 그대로 한다
  }
  return { notRun, passedNow };
}

function rerunMessage(notRun: string[]): string {
  return L(
    `VerifyLens: 전에 실패한 검사를 코드가 바뀐 뒤 다시 돌리지 않았습니다: ${quoteList(notRun)}. 그 검사를 다시 돌려 결과를 본 뒤에 끝내세요 (테스트 결과 파일도 새로 써야 합니다).`,
    `VerifyLens: tests that failed before were not run again after the code changed: ${quoteList(notRun)}. Run them again and look at the result before you finish (the test report must be written again too).`,
  );
}

/**
 * ci 명령. hookInput 은 --hook 일 때 표준 입력으로 받은 JSON 글.
 * 종료 코드: 0 통과(훅은 늘 0, 막을 때도 JSON 으로 알린다) · 1 실패 · 2 사용법 오류(CI).
 */
export function runCi(opts: Record<string, string>, hookInput?: string, io: CiIO = consoleIO): number {
  let hook: Hook | undefined;
  try {
    hook = hookKind(opts.hook);
    return check(opts, hook, parseHookInput(hookInput), io);
  } catch (e) {
    if (!(e instanceof UsageError) && !hook) throw e;
    io.err(e instanceof Error ? e.message : String(e));
    return hook ? 1 : 2;
  }
}

function check(opts: Record<string, string>, hook: Hook | undefined, input: Record<string, unknown>, io: CiIO): number {
  const worktree = !!hook || opts.worktree === 'true';
  // 훅에서는 표준 출력을 에이전트에게 주는 JSON 에만 쓴다
  const say = hook ? io.err : io.out;
  const pass = () => {
    if (hook === 'cursor') io.out('{}');
    return 0;
  };
  // Cursor 는 멈춘 이유를 알려 준다. 사용자가 멈췄거나 오류로 끝났으면 검사하지 않는다.
  if (hook === 'cursor' && str(input.status) && input.status !== 'completed') return pass();

  const dir = resolve(opts.repo ?? hookDir(hook, input) ?? '.');
  const reqFile = resolve(dir, opts.requirements ?? '.verifylens/requirements.md');
  const failOn = parseFailOn(opts['fail-on']);
  if (opts.pr !== undefined) {
    if (hook) throw new UsageError(L('--pr 은 --hook 과 함께 쓸 수 없습니다.', '--pr cannot be used with --hook.'));
    if (opts.pr === 'true') throw new UsageError(L('--pr 에 PR 번호나 주소를 주세요. 예: --pr 123', 'Give --pr a pull request number or URL, for example --pr 123.'));
    return checkPr(opts, dir, failOn, io);
  }
  if (opts['weak-only'] === 'true') return checkWeak(opts, hook, input, io, dir);
  if (!existsSync(reqFile)) {
    // 요구사항 파일이 없으면(정해 주지 않은 기본 위치일 때) 약한 검사만 본다 — 설정 없이 바로 쓰는 입구 (0.30.0).
    // 훅을 사용자 설정에 넣으면 요구사항 파일이 없는 프로젝트에서도 돈다: 전에는 조용히 지나갔고, 이제는 결과를 확인하지 않는 검사만 본다.
    if (hook || opts.requirements === undefined) {
      say(L(`요구사항 파일이 없어 약한 검사만 봅니다: ${reqFile}`, `No requirements file, so only weak tests are checked: ${reqFile}`));
      return checkWeak(opts, hook, input, io, dir);
    }
    throw new UsageError(L(`요구사항 파일이 없습니다: ${reqFile}`, `The requirements file does not exist: ${reqFile}`));
  }
  const reqs = parseRequirements(readFileSync(reqFile, 'utf8'));
  if (!reqs.length) throw new UsageError(L('요구사항을 읽지 못했습니다. 「- R1: 문장」 형식인지 확인하세요.', 'No requirements could be read. Each line must look like "- R1: sentence".'));

  const repo = topLevel(dir);
  // 에이전트가 코드를 건드리지 않은 차례(질문에 답만 한 경우)에는 검사하지 않는다
  if (hook && !uncommittedFiles(repo).some((f) => CODE_EXT.test(f))) return pass();
  const base = pickBase(repo, opts.base, worktree);
  const head = opts.head ?? 'HEAD';

  let junit = opts.junit ? resolve(dir, opts.junit) : undefined;
  if (junit && !existsSync(junit)) {
    say(L(`테스트 결과 파일이 없어 검사 없이 판단합니다: ${junit}`, `The test report was not found, so tests are not used: ${junit}`));
    junit = undefined;
  }
  // 작업 폴더를 볼 때, 테스트 결과가 코드보다 오래됐으면 쓰지 않는다 (고치기 전의 「통과」는 지금 코드의 근거가 아니다)
  // 그 오래된 결과에서 실패한 검사는 「다시 돌려야 할 검사」로 남긴다
  let staleFailed: string[] = [];
  if (junit && worktree) {
    const newest = Math.max(0, ...worktreeChangedFiles(repo, mergeBase(repo, base)).filter((f) => CODE_EXT.test(f)).map((f) => mtime(join(repo, f))));
    if (mtime(junit) + 1500 < newest) {
      say(L(`테스트 결과가 코드보다 오래돼 쓰지 않습니다: ${junit} (테스트를 다시 돌리세요)`, `The test report is older than the code, so it is not used: ${junit} (run the tests again)`));
      try {
        staleFailed = parseTestReport(readFileSync(junit, 'utf8')).filter((t) => t.status === 'fail').map((t) => t.name);
      } catch {
        staleFailed = [];
      }
      junit = undefined;
    }
  }
  const set = analyzeResult({ key: 'A', repo, base, ref: worktree ? 'HEAD' : head, junit, worktree });
  const report = evaluate([set], reqs, repo, base);
  // 실패했던 검사를 다시 돌렸는가 (작업 폴더 · 훅에서 테스트 결과 파일을 줄 때만)
  const rerun = worktree && opts.junit ? checkRerun(failedStatePath(repo), junit ? set.tests : null, staleFailed) : { notRun: [], passedNow: [] };
  return finish({ opts, hook, input, io, say, pass, dir, repo, base, head, worktree, failOn, set, report, rerun, reqPath: slash(relative(dir, reqFile)) });
}

/**
 * 약한 검사만 본다 — 요구사항 파일 없이 바로 쓰는 입구 (0.30.0). 이 변경이 더하거나 바꾼 검사 가운데
 * 결과를 확인하지 않는 것(확인 줄 없음 · 상수 · 괄호 없음 · 가짜 값 그대로 · 기다리지 않음)과 약해진 것을 보인다.
 * 기본은 작업 폴더(커밋 전 · 새 파일 포함)를 기준 브랜치와 견주고, --head 를 주면 그 커밋을 본다.
 * 결과를 확인하지 않는 검사가 있으면 종료 코드 1 (나머지 — 느슨하게 · 지움 등 — 은 알리기만). 훅에서는 에이전트를 한 번 돌려보낸다.
 */
function checkWeak(opts: Record<string, string>, hook: Hook | undefined, input: Record<string, unknown>, io: CiIO, dir: string): number {
  const say = hook ? io.err : io.out;
  const pass = () => {
    if (hook === 'cursor') io.out('{}');
    return 0;
  };
  const repo = topLevel(dir);
  // (파이썬 검사 파일도 — 0.31.0)
  if (hook && !uncommittedFiles(repo).some((f) => CODE_EXT.test(f) || PY_TEST_FILE.test(f))) return pass();
  const worktree = !!hook || opts.head === undefined;
  const base = pickBase(repo, opts.base, worktree);
  const set = analyzeResult({ key: 'A', repo, base, ref: worktree ? 'HEAD' : opts.head, worktree });
  const weak = set.weakTests ?? [];
  const nothing = weak.filter((w) => CANT_FAIL.has(w.kind));
  if (!hook) {
    const where = worktree ? L(`작업 폴더 ↔ ${base}`, `working folder vs ${base}`) : `${opts.head} ↔ ${base}`;
    if (!weak.length) say(L(`이번 변경에 약한 검사가 없습니다 (${where}).`, `No weak tests in this change (${where}).`));
    else {
      say(L(`이번 변경의 약한 검사 ${weak.length}개 — 결과를 확인하지 않음 ${nothing.length}개 (${where}, 규칙으로 찾음)`, `Weak tests in this change: ${weak.length}, ${nothing.length} check no result (${where}, found by rules)`));
      for (const w of weak.slice(0, 30)) say(`  ⚠ ${weakLine(w, getLang())}${w.code ? `\n      ${w.code}` : ''}`);
      if (weak.length > 30) say(`  … ${weak.length - 30}`);
    }
    const github = !!process.env.GITHUB_ACTIONS || opts.github === 'true';
    const workspace = process.env.GITHUB_WORKSPACE ? resolve(process.env.GITHUB_WORKSPACE) : repo;
    if (github) {
      for (const w of weak) {
        const at = w.kind === 'removed' ? '' : `file=${escProp(slash(relative(workspace, join(repo, w.file))))},line=${w.line},`;
        io.out(`::${CANT_FAIL.has(w.kind) ? 'error' : 'warning'} ${at}title=${escProp(`VerifyLens · ${L('약한 검사', 'weak test')}`)}::${escData(weakLine(w, getLang()))}`);
      }
    }
    const summaryFile = process.env.GITHUB_STEP_SUMMARY;
    if (summaryFile) {
      const lines = weak.map((w) => `- \`${w.file}:${w.line}\`${w.full ? ` \`${w.full.replace(/`/g, "'")}\`` : ''} — ${weakLine(w, getLang()).split(' — ').slice(1).join(' — ')}`);
      appendFileSync(
        summaryFile,
        [`## ${L('VerifyLens 약한 검사', 'VerifyLens weak tests')}`, '', weak.length ? L(`${weak.length}개 · 결과를 확인하지 않음 ${nothing.length}개`, `${weak.length} found · ${nothing.length} check no result`) : L('없음', 'None found'), '', ...lines, '', `<sub>${L('규칙으로 찾은 것이고 코드에 대한 판정은 아닙니다. 요구사항 파일(.verifylens/requirements.md)을 두면 요구사항마다 판정도 합니다.', 'Found by rules; not a verdict on the code. Add .verifylens/requirements.md to also check each requirement.')}</sub>`, ''].join('\n'),
      );
    }
    if (nothing.length) say(L(`\n결과를 확인하지 않는 검사가 ${nothing.length}개 있어 실패로 끝냅니다.`, `\n${nothing.length} test(s) check no result, so this check fails.`));
    return nothing.length ? 1 : 0;
  }
  const forAgent = weak.filter(AGENT_WEAK);
  if (!forAgent.length) return pass();
  const message = weakMessage(forAgent);
  const retried = hook === 'claude' ? input.stop_hook_active === true : Number(input.loop_count ?? 0) >= 1;
  if (retried) {
    if (hook === 'claude') {
      io.out(JSON.stringify({ systemMessage: `${L('VerifyLens: 한 번 고친 뒤에도 남아 더 막지 않습니다. 직접 확인해 주세요.', 'VerifyLens: still there after one fix, so the agent is not stopped again. Please check it yourself.')}\n\n${message}` }));
      return 0;
    }
    io.err(message);
    io.out('{}');
    return 1;
  }
  io.out(JSON.stringify(hook === 'claude' ? { decision: 'block', reason: message } : { followup_message: message }));
  return 0;
}

/**
 * 비공개 저장소의 PR 도 번호 한 줄로 (0.29.0, X 의견 「다음 Claude Code PR 에 써 보겠다」 — 체험 페이지는 공개 PR 만 읽는다).
 * PR 글과 PR 이 닫는 이슈의 글은 사용자 자신의 gh 로 읽고(요구사항만), 코드는 이 PC 의 git 에서 읽는다. 코드는 밖으로 나가지 않는다.
 * PR 의 마지막 커밋이 이 PC 에 있어야 한다(gh pr checkout). --run-tests 면 그 PR 을 꺼내 둔 작업 폴더에서 테스트를 돌려 결과를 쓴다.
 */
function checkPr(opts: Record<string, string>, dir: string, failOn: Set<Overall>, io: CiIO): number {
  const say = io.out;
  const repo = topLevel(dir);
  // --gh 에 .mjs · .js 파일을 주면 node 로 돌린다 (시험에서 가짜 gh 를 쓰려고)
  const run: GhRun = opts.gh && /\.m?js$/.test(opts.gh) ? (args) => execFileSync(process.execPath, [opts.gh, ...args], { cwd: repo, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) : ghRunner(repo, opts.gh ?? 'gh');
  const ref = opts.pr;
  type Meta = { number: number; title: string; url: string; baseRefName: string; headRefOid: string };
  let meta: Meta;
  let sources: SourceText[];
  try {
    meta = JSON.parse(run(['pr', 'view', ref, '--json', 'number,title,url,baseRefName,headRefOid'])) as Meta;
    sources = fetchPr(run, ref);
  } catch (e) {
    throw new UsageError(ghError(e));
  }
  // 요구사항: --requirements 를 주면 그 파일, 아니면 PR 글과 PR 이 닫는 이슈에서 뽑는다 (체험 페이지 · VS Code 의 PR 가져오기와 같은 규칙)
  let reqs: Requirement[];
  let reqPath: string;
  if (opts.requirements) {
    const file = resolve(dir, opts.requirements);
    if (!existsSync(file)) throw new UsageError(L(`요구사항 파일이 없습니다: ${file}`, `The requirements file does not exist: ${file}`));
    reqs = parseRequirements(readFileSync(file, 'utf8'));
    reqPath = slash(relative(dir, file));
  } else {
    const found = requirementsFrom(sources);
    reqs = parseRequirements(found.requirements.map((r, i) => `- R${i + 1}: ${r}`).join('\n'));
    reqPath = `PR #${meta.number}`;
    say(L(`PR #${meta.number} · ${meta.title}`, `PR #${meta.number} · ${meta.title}`));
    say(
      L(
        `요구사항 ${reqs.length}개를 ${found.sources.join(' · ') || 'PR 글'}에서 뽑았습니다 (gh 로 글만 읽음, 코드는 이 PC 밖으로 나가지 않음).`,
        `${reqs.length} requirement(s) taken from ${found.sources.join(', ') || 'the PR text'} (only the text is read with your gh; your code does not leave this machine).`,
      ),
    );
  }
  if (!reqs.length)
    throw new UsageError(
      L(
        `PR #${meta.number} 의 글과 그 PR 이 닫는 이슈에서 요구사항을 찾지 못했습니다. .verifylens/requirements.md 에 적고 --requirements 로 주세요.`,
        `No requirements were found in the text of PR #${meta.number} or the issues it closes. Write them in .verifylens/requirements.md and pass --requirements.`,
      ),
    );
  // 비교 기준: PR 의 기준 브랜치 (origin/… 이 먼저)
  const base = opts.base ?? [`origin/${meta.baseRefName}`, meta.baseRefName].find((r) => refExists(repo, r));
  if (!base || !refExists(repo, base))
    throw new UsageError(L(`PR 의 기준 브랜치를 이 PC 에서 찾지 못했습니다: ${meta.baseRefName}. 먼저 git fetch origin ${meta.baseRefName} 을 해 주세요.`, `The pull request’s base branch was not found here: ${meta.baseRefName}. Run git fetch origin ${meta.baseRefName} first.`));
  // PR 의 마지막 커밋이 이 PC 에 있어야 그 코드를 읽는다
  const head = meta.headRefOid;
  if (!refExists(repo, head)) throw new UsageError(L(`PR 의 마지막 커밋이 이 PC 에 없습니다. 먼저 gh pr checkout ${meta.number} 을 해 주세요.`, `The pull request’s latest commit is not on this machine. Run gh pr checkout ${meta.number} first.`));
  const onHead = git(repo, ['rev-parse', 'HEAD']).trim() === head;
  let junit = opts.junit ? resolve(dir, opts.junit) : undefined;
  const nudge = opts.nudge === 'true';
  if (nudge && opts['run-tests'] !== 'true') throw new UsageError(L('--nudge 는 테스트를 돌려야 해서 --run-tests 와 함께 씁니다.', '--nudge runs your tests, so use it with --run-tests.'));
  let plan: NudgePlan | null = null;
  if (opts['run-tests'] === 'true') {
    if (!onHead) throw new UsageError(L(`--run-tests 는 꺼내 둔 코드에서 테스트를 돌립니다. 먼저 gh pr checkout ${meta.number} 을 해 주세요.`, `--run-tests runs your tests on the checked-out code. Run gh pr checkout ${meta.number} first.`));
    plan = detectTestPlan(repo, opts['test-command'] ?? '');
    if (!plan) throw new UsageError(L('테스트를 돌리는 방법을 알아내지 못했습니다 (Vitest · Jest · node:test 를 찾습니다). --test-command 로 정해 주세요. ${report} 는 결과 파일 경로로 바뀝니다.', 'Could not tell how to run your tests (it looks for Vitest, Jest and node:test). Set one with --test-command; ${report} is replaced with the report path.'));
    say(L(`테스트를 돌립니다 (${plan.framework}): ${plan.command}`, `Running your tests (${plan.framework}): ${plan.command}`));
    // 테스트가 실패해도(종료 코드 1) 결과 파일은 읽는다. 테스트의 출력은 사람이 보게 표준 오류로.
    // 결과 파일의 폴더를 먼저 만들고, 지난 결과는 지운다(이번에 돌린 것만 쓰게). node:test 안에서 부를 때의 표시(NODE_TEST_CONTEXT)는 넘기지 않는다
    mkdirSync(dirname(plan.report), { recursive: true });
    rmSync(plan.report, { force: true });
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    spawnSync(plan.command, { cwd: repo, shell: true, stdio: ['ignore', 2, 2], windowsHide: true, env });
    junit = plan.report;
  } else if (junit && !onHead) say(L(`지금 꺼내 둔 코드가 PR 의 마지막 커밋이 아닙니다. 테스트 결과가 PR 의 코드와 다를 수 있습니다.`, 'The checked-out code is not the pull request’s latest commit, so the test report may not match its code.'));
  if (junit && !existsSync(junit)) {
    say(L(`테스트 결과 파일이 없어 검사 없이 판단합니다: ${junit}`, `The test report was not found, so tests are not used: ${junit}`));
    junit = undefined;
  }
  if (!junit) say(L('테스트 결과 없이 판단합니다. --run-tests 를 붙이면 이 PC 에서 테스트를 돌려 결과를 씁니다.', 'Judging without test results. Add --run-tests to run your tests on this machine and use the results.'));
  const set = analyzeResult({ key: 'A', repo, base, ref: head, junit, prScope: true });
  const report = evaluate([set], reqs, repo, base);
  // 「한 칸 틀려 보기」(0.32.0): 근거 줄을 한 칸 틀리게 바꾸고 관련 검사만 다시 돌린다. 바꾼 파일은 늘 되돌린다
  if (nudge && plan && junit) {
    const maxRuns = Number(opts['nudge-max'] ?? '') || 12;
    say(L(`한 칸 틀려 봅니다: 요구사항의 근거 줄을 일부러 한 칸 틀리게 바꾸고 관련 검사를 다시 돌립니다 (많아야 ${maxRuns}번, 바꾼 파일은 끝나면 되돌림).`, `Nudging: each requirement’s evidence line is changed by one step and its tests are run again (at most ${maxRuns} runs; files are restored afterwards).`));
    runNudges({ repo, base, head, report, set, plan, maxRuns, say });
    resummarize(report);
  }
  return finish({ opts, hook: undefined, input: {}, io, say, pass: () => 0, dir, repo, base, head: `PR #${meta.number}`, worktree: false, failOn, set, report, rerun: { notRun: [], passedNow: [] }, reqPath });
}

type Finish = {
  opts: Record<string, string>;
  hook: Hook | undefined;
  input: Record<string, unknown>;
  io: CiIO;
  say: (s: string) => void;
  pass: () => number;
  dir: string;
  repo: string;
  base: string;
  head: string;
  worktree: boolean;
  failOn: Set<Overall>;
  set: ResultSet;
  report: Report;
  rerun: RerunCheck;
  reqPath: string;
};

/** 결과를 알리고 종료 코드를 정한다 (CI · 작업 폴더 · 훅 · --pr 이 같이 쓴다) */
function finish(f: Finish): number {
  const { opts, hook, input, io, say, pass, dir, repo, base, head, worktree, failOn, set, report, rerun } = f;
  if (rerun.notRun.length) say(rerunMessage(rerun.notRun));
  if (rerun.passedNow.length) say(L(`전에 실패한 검사가 이제 통과합니다: ${quoteList(rerun.passedNow)}`, `Tests that failed before pass now: ${quoteList(rerun.passedNow)}`));
  if (!set.analyses.length) {
    say(
      worktree
        ? L(`${base}와 비교해 바뀐 TypeScript · JavaScript 파일이 없습니다 (커밋 전 변경 포함).`, `No TypeScript or JavaScript files changed compared to ${base} (uncommitted changes included).`)
        : L(`${base}와 비교해 ${head}에서 바뀐 TypeScript · JavaScript 파일이 없습니다.`, `No TypeScript or JavaScript files changed in ${head} compared to ${base}.`),
    );
  }

  const github = !hook && (!!process.env.GITHUB_ACTIONS || opts.github === 'true');
  // 표시는 작업 폴더 기준 경로로 남긴다 (저장소가 하위 폴더일 수 있다)
  const workspace = process.env.GITHUB_WORKSPACE ? resolve(process.env.GITHUB_WORKSPACE) : repo;
  const lenses = allLenses(report);
  const why = (s: ReqSummary) => summaryLine(report, s);
  for (const s of report.summaries) {
    // 훅에서는 요구사항별 줄을 쓰지 않는다. 사람에게 보일 때(종료 코드 1) 짧은 알림만 남게 한다.
    if (hook) continue;
    const reasons = undecidedReasons(report, s).map((k) => undecidedLabel(k));
    say(`${s.req.id} · ${wOverall(s.overall)}${reasons.length ? ` (${reasons.join(', ')})` : ''} — ${s.req.text}${why(s) ? `\n    ${why(s)}` : ''}`);
    // 「한 칸 틀려 보기」 결과 (--nudge, 0.32.0)
    const nudged = set.perReq[s.req.id]?.nudge;
    if (nudged) say(`    ${nudgeLine(nudged, getLang())}`);
    // 이번 변경에서 이 요구사항의 검사를 바꾸거나 지웠으면 (판정과 상관없이 알린다)
    const changed = changedTests(report, s.req.id);
    for (const { e } of changed) say(`    ⚠ ${changedTestLine(e)}`);
    if (github) {
      for (const { e } of changed) {
        const at = e.kind === 'removed' ? '' : `file=${escProp(slash(relative(workspace, join(repo, e.file))))},line=${e.line},`;
        io.out(`::warning ${at}title=${escProp(`VerifyLens ${s.req.id} · ${L('검사 바뀜', 'test changed')}`)}::${escData(`${s.req.text} — ${changedTestLine(e)}`)}`);
      }
    }
    if (!github || s.overall === '확인됨') continue;
    const level = s.overall === '미확인' ? 'warning' : 'error';
    const lens = lenses.find((l) => l.reqId === s.req.id);
    const where = lens ? `file=${escProp(slash(relative(workspace, join(repo, lens.file))))},line=${lens.line},` : '';
    const title = `VerifyLens ${s.req.id} · ${wOverall(s.overall)}`;
    // 어긋난 요구사항은 근거 사슬(코드 줄 글 · 어느 칸이 어긋났는지)도 남긴다: 실패한 검사를 읽고 고치는 사람 · 도구가 그 줄에서 바로 볼 수 있게
    const chain = level === 'error' ? chainText(chainSteps(report, s.req.id)) : '';
    const message = [s.req.text, why(s), reasons.join(', '), chain].filter(Boolean).join(' — ');
    io.out(`::${level} ${where}title=${escProp(title)}::${escData(message)}`);
  }
  // 이번 변경의 약한 검사 (요구사항에 이어졌든 아니든, 0.29.0)
  const weak = set.weakTests ?? [];
  if (!hook && weak.length) {
    say(`\n${L(`이번 변경의 약한 검사 ${weak.length}개 (규칙으로 찾음, 판정 아님)`, `Weak tests in this change: ${weak.length} (found by rules, not a verdict)`)}`);
    for (const w of weak.slice(0, 20)) say(`  ⚠ ${weakLine(w, getLang())}${w.code ? `\n      ${w.code}` : ''}`);
    if (weak.length > 20) say(`  … ${weak.length - 20}`);
    if (github) {
      for (const w of weak) {
        const at = w.kind === 'removed' ? '' : `file=${escProp(slash(relative(workspace, join(repo, w.file))))},line=${w.line},`;
        io.out(`::warning ${at}title=${escProp(`VerifyLens · ${L('약한 검사', 'weak test')}`)}::${escData(weakLine(w, getLang()))}`);
      }
    }
  }
  const blocking = report.summaries.filter((s) => failOn.has(s.overall));
  // 검사가 실패하면, 에이전트 훅이 돌려주는 것과 같은 「고칠 것」을 로그와 작업 요약에도 남긴다.
  // 실패한 PR 검사를 읽고 고치는 사람 · AI 도구(Claude Code 의 /ship 처럼)가 같은 안내를 받게 (0.27.0 다음)
  const fixGuide = blocking.length && !hook ? agentMessage(blocking, why, lenses, f.reqPath, report) : '';
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile && !hook) {
    const guide = fixGuide ? `\n### ${L('고칠 것', 'What to fix')}\n\n\`\`\`text\n${fixGuide.replace(/```/g, "'''")}\n\`\`\`\n` : '';
    // 「한 칸 틀려 보기」를 했으면 그 칸도 (바꾼 줄의 전후 · 잡은 검사)
    const nudged = nudgeSummary(report, getLang());
    appendFileSync(summaryFile, prSummary({ kind: 'repo', repo, report, notes: [] }) + '\n' + (nudged ? `${nudged}\n` : '') + guide);
  }

  const names = [...failOn].map((o) => wOverall(o)).join(L(' · ', ' or '));
  if (!hook) {
    say(
      blocking.length
        ? L(`\n${names} 인 요구사항이 ${blocking.length}개 있어 실패로 끝냅니다: ${blocking.map((s) => s.req.id).join(', ')}`, `\n${blocking.length} requirement(s) are ${names}, so this check fails: ${blocking.map((s) => s.req.id).join(', ')}`)
        : L(`\n${names} 인 요구사항이 없습니다.`, `\nNo requirement is ${names}.`),
    );
    if (fixGuide) say(`\n${fixGuide}`);
    return blocking.length ? 1 : 0;
  }
  // 이번 변경에서 요구사항의 검사를 바꾸거나 지운 것 (막는 요구사항에 든 것은 그 사슬 줄에 이미 나온다)
  const edited = report.summaries.filter((s) => !blocking.includes(s)).flatMap((s) => changedTests(report, s.req.id).map(({ e }) => ({ s, e })));
  // 어긋난 요구사항도, 다시 돌리지 않은 실패 검사도, 바뀐 검사도, 약한 검사도 없으면 통과
  const weakForAgent = weak.filter(AGENT_WEAK);
  if (!blocking.length && !rerun.notRun.length && !edited.length && !weakForAgent.length) return pass();
  const message = [
    blocking.length ? agentMessage(blocking, why, lenses, f.reqPath, report) : '',
    rerun.notRun.length ? rerunMessage(rerun.notRun) : '',
    edited.length ? editedMessage(edited) : '',
    weakForAgent.length ? weakMessage(weakForAgent) : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  // 이미 한 번 돌려보낸 뒤라면 더 막지 않고 사람에게만 알린다
  const retried = hook === 'claude' ? input.stop_hook_active === true : Number(input.loop_count ?? 0) >= 1;
  if (retried) {
    // Claude Code: 종료 코드 1 은 대화 기록에 「hook error」로 보여 VerifyLens 가 고장 난 것처럼 읽힌다.
    // 막지 않고 사람에게만 보이는 경고는 종료 코드 0 + systemMessage 다 (공식 hooks 문서, 실제 훅 시험에서 찾음 11/25)
    if (hook === 'claude') {
      io.out(JSON.stringify({ systemMessage: `${L('VerifyLens: 한 번 고친 뒤에도 요구사항과 맞지 않아 더 막지 않습니다. 직접 확인해 주세요.', 'VerifyLens: still not matching after one fix, so the agent is not stopped again. Please check it yourself.')}\n\n${message}` }));
      return 0;
    }
    io.err(message);
    io.out('{}');
    return 1;
  }
  io.out(JSON.stringify(hook === 'claude' ? { decision: 'block', reason: message } : { followup_message: message }));
  return 0;
}
