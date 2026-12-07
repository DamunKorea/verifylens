// 「한 칸 틀려 보기」 (--nudge, 0.32.0)
//
// 요구사항의 근거 줄을 일부러 한 칸 틀리게 바꾸고(5 → 6, > → >=, 0x7fffffff → 0x80000000) 관련 검사만 다시 돌린다.
// 원래 코드에서 통과한 검사가 실패하면 그 검사가 이 줄을 지킨다(guarded). 관련 검사가 모두 그대로 통과하면
// 이 줄을 지키는 검사가 없다(unguarded). 이름으로 검사를 잇지 못해 「미확인」으로 남던 요구사항을, 실제로 돌려 본 결과로 판정한다.
// (실제 PR 시험 0.28.0: 「미확인」 진짜 요구사항 40 가운데 34 는 맞는 바뀐 줄을, 21 은 시험하는 검사를 이미 찾았다 — 이어 줄 증거만 없었다)
//
// 바꾼 파일은 검사가 끝나면 늘 되돌린다. 도중에 멈추면 git 폴더 안의 표시 파일(verifylens-nudge.json)로 다음 실행이 되돌린다.

import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
import type { NudgeResult, NudgeTry, Report, Requirement, ReqResult, ResultSet, TestCase, Unit } from './types.ts';
import { changedLines, git, trackedFiles } from './git.ts';
import { parseTestReport } from './tests.ts';
import { reqWordsIn, sameStem } from './engine.ts';
import { sameTestName } from './weaktests.ts';
import { L, getLang } from './i18n.ts';

/** 요구사항 하나에 바꿔 볼 곳 수 */
const MAX_TRIES = 3;
/** 검사 파일 수 */
const MAX_FILES = 5;
const TEST_CODE = /(\.test\.|\.spec\.|__tests__\/|(^|\/)tests?\/).*\.[cm]?[jt]sx?$|\.(test|spec)\.[cm]?[jt]sx?$/;

export type NudgePlan = { framework: string; command: string; report: string };
export type NudgeOptions = {
  repo: string;
  base: string;
  head: string;
  report: Report;
  set: ResultSet;
  plan: NudgePlan;
  /** 이번 실행에서 검사를 돌리는 횟수 한도 (기본 12) */
  maxRuns?: number;
  /** 한 번 돌릴 때의 시간 한도 (밀리초, 기본 5분) */
  timeoutMs?: number;
  say?: (s: string) => void;
  /** 시험용: 검사를 돌리는 대신 부른다 (바꾼 파일 글 → 결과) */
  runner?: (command: string, report: string) => void;
};

/** 바꿔 볼 곳 하나 */
export type Site = { line: number; start: number; end: number; from: string; to: string; rank: number };

const kindOf = (file: string) => (/\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : /\.[cm]?ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);

/** 숫자 글을 한 칸 올린다 (0x7fffffff → 0x80000000, 5 → 6, 1_000 → 1001) */
function bump(text: string, value: number): string {
  const m = /^0([xob])/i.exec(text);
  if (m) {
    const radix = { x: 16, o: 8, b: 2 }[m[1].toLowerCase() as 'x' | 'o' | 'b'];
    return `0${m[1]}${(value + 1).toString(radix)}`;
  }
  return String(value + 1);
}

/** 문장을 지울 때 넣는 글 */
const DROP = 'void 0';
const FLIP: Record<string, string> = { '>': '>=', '>=': '>', '<': '<=', '<=': '<', '===': '!==', '!==': '===', '==': '!=', '!=': '==' };
const RELATIONAL = new Set(['>', '>=', '<', '<=']);

/**
 * 근거 단위 안에서, 이번 변경이 바꾼 줄(changed 가 null 이면 모든 줄)의 바꿔 볼 곳을 앞에 올 것부터 돌려준다.
 * rank 0: 요구사항의 숫자와 같은 숫자 · 1: 그 숫자와 견주는 크기 비교(> · <=), 요구사항에 숫자가 없으면 조건 줄의 크기 비교 —
 * 둘은 「경계」다. 2: 다른 숫자 · 다른 크기 비교 · 3: 같음 비교 뒤집기 · 4: 참 · 거짓 · 5: 조건 전체 뒤집기 ·
 * 6: 부르는 문장 하나 지우기(f(this.error) → void 0 — 조건 · 숫자가 없는 코드, 예: 새 메서드 orPeek).
 */
export function findSites(file: string, raw: string, unit: Pick<Unit, 'startLine' | 'endLine'>, changed: Set<number> | null, req: Pick<Requirement, 'numbers' | 'constraints'>): Site[] {
  const bom = raw.startsWith('﻿') ? 1 : 0;
  const text = raw.slice(bom);
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kindOf(file));
  const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const ok = (l: number) => l >= unit.startLine && l <= unit.endLine && (!changed || changed.has(l));
  const nums = new Set([...req.numbers, ...req.constraints.map((c) => c.value)]);
  const out: Site[] = [];
  const add = (node: ts.Node, to: string, rank: number) => {
    const start = node.getStart(sf);
    const l = lineOf(start);
    if (!ok(l)) return;
    out.push({ line: l, start: start + bom, end: node.getEnd() + bom, from: node.getText(sf), to, rank });
  };
  const visit = (n: ts.Node) => {
    if (ts.isNumericLiteral(n)) {
      const value = Number(n.text);
      const index = ts.isElementAccessExpression(n.parent) && n.parent.argumentExpression === n;
      if (Number.isFinite(value) && !index) add(n, bump(n.getText(sf).replace(/_/g, ''), value), nums.has(value) ? 0 : 2);
    } else if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.getText(sf);
      const reqNum = (e: ts.Expression) => ts.isNumericLiteral(e) && nums.has(Number(e.text));
      const edge = nums.size ? reqNum(n.left) || reqNum(n.right) : lineOf(n.operatorToken.getStart(sf)) === unit.startLine;
      if (FLIP[op]) add(n.operatorToken, FLIP[op], RELATIONAL.has(op) ? (edge ? 1 : 2) : 3);
    } else if (n.kind === ts.SyntaxKind.TrueKeyword) add(n, 'false', 4);
    else if (n.kind === ts.SyntaxKind.FalseKeyword) add(n, 'true', 4);
    if (ts.isIfStatement(n) || ts.isConditionalExpression(n)) {
      const c = ts.isIfStatement(n) ? n.expression : n.condition;
      add(c, `!(${c.getText(sf)})`, 5);
    }
    if (ts.isExpressionStatement(n)) {
      const e = ts.isAwaitExpression(n.expression) ? n.expression.expression : n.expression;
      if (ts.isCallExpression(e) && e.expression.kind !== ts.SyntaxKind.SuperKeyword) add(n.expression, DROP, 6);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  const seen = new Set<string>();
  return out
    .filter((s) => {
      const k = `${s.start}:${s.end}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.rank - b.rank || Number(b.line === unit.startLine) - Number(a.line === unit.startLine) || a.start - b.start);
}

/**
 * 근거 단위와 관련된 검사 파일: 이어진 검사의 파일 · 이번 변경이 더한 검사 가운데 요구사항 낱말을 담거나 근거 파일과 짝인 것 ·
 * 근거 파일과 이름이 짝인 검사 파일 · 이번 PR 이 바꾼 검사 파일 (실제 PR 시험: 검사가 index.test.ts 에 있어 이름 짝으로는 못 찾음)
 */
export function pickTestFiles(repo: string, req: Requirement, rr: ReqResult, set: ResultSet, unit: Pick<Unit, 'file'>, tracked: string[], changedTests: string[] = []): string[] {
  const rel = (f: string) => (isAbsolute(f) ? relative(repo, f) : f).replace(/\\/g, '/');
  const out: string[] = [];
  const push = (f: string | undefined) => {
    if (!f) return;
    const r = rel(f);
    if (!out.includes(r) && existsSync(join(repo, r))) out.push(r);
  };
  for (const t of rr.tests) push(t.file);
  for (const a of set.addedTests ?? []) if (reqWordsIn(req, a.full) > 0) push(a.file);
  for (const a of set.addedTests ?? []) if (sameStem(a.file, unit.file)) push(a.file);
  for (const f of tracked) if (TEST_CODE.test(f) && sameStem(f, unit.file)) push(f);
  const withAdded = (f: string) => (set.addedTests ?? []).some((a) => rel(a.file) === f);
  for (const f of changedTests) if (withAdded(f)) push(f);
  for (const f of changedTests) push(f);
  return out.slice(0, MAX_FILES);
}

/** 빌드된 파일인가 (dist · build · out 폴더, .min.js, 한 줄이 아주 긴 압축 파일) — 검사는 보통 소스를 읽으므로 틀려 봐도 뜻이 없다 */
export function isGenerated(file: string, raw = ''): boolean {
  if (/(^|\/)(dist|build|out)\/|\.min\.[cm]?js$|\.bundle\.[cm]?js$/.test(file.replace(/\\/g, '/'))) return true;
  return raw.split('\n', 200).some((l) => l.length > 2000);
}

const NOT_NAME = new Set(['indexOf', 'length', 'toString', 'map', 'forEach', 'push', 'slice', 'includes', 'charCodeAt', 'filter', 'reduce', 'split', 'join', 'then', 'catch', 'constructor', 'prototype', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Promise', 'Date', 'JSON', 'Math', 'Symbol', 'iterator', 'console', 'undefined', 'null', 'true', 'false', 'this', 'value', 'js', 'ts', 'mjs', 'cjs', 'json', 'md', 'jsx', 'tsx']);

/**
 * 요구사항이 이름을 댄 코드: 백틱 안의 이름(`readKey`), 점 · # 으로 이은 이름(proto.zone, Span#toText), 낙타 이름(orPeek).
 * 흔한 내장 이름(indexOf · toString)과 파일 끝(js)은 뺀다.
 */
export function codeNames(text: string, lastOnly = false): string[] {
  const out = new Set<string>();
  const add = (w: string) => {
    if (w.length >= 2 && !NOT_NAME.has(w) && /^[A-Za-z_$][\w$]*$/.test(w) && !/^[A-Z]{1,4}$/.test(w)) out.add(w);
  };
  // lastOnly: 점 · # 으로 이은 이름은 끝 이름만 (Span#toText → toText — 「Span」 만 같은 검사까지 묶지 않게)
  const each = (name: string) => {
    const parts = name.split(/[.#]/);
    for (const w of lastOnly ? parts.slice(-1) : parts) add(w);
  };
  for (const m of text.matchAll(/`([^`]+)`/g)) if (/^[\w$.#]+(\(\))?$/.test(m[1])) each(m[1].replace(/\(\)$/, ''));
  const prose = text.replace(/`[^`]*`/g, ' ');
  for (const m of prose.matchAll(/[A-Za-z_$][\w$]*(?:[.#][A-Za-z_$][\w$]*)+|\b[a-z]+[A-Z][\w$]*/g)) each(m[0]);
  return [...out];
}

/**
 * 이름이 선언에 없는 함수: `proto.zone = function () {}` · `obj.f = () => {}` · `{ zone: function () {} }` · `{ zone() {} }`.
 * 단위 목록(함수 선언 · 클래스 메서드)에 없어 「PR 이 바꾼 그 함수」를 찾을 때 따로 본다 (플러그인에서 흔한 꼴).
 */
export function memberFns(file: string, raw: string): { fn: string; startLine: number; endLine: number }[] {
  const text = raw.startsWith('﻿') ? raw.slice(1) : raw;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kindOf(file));
  const lineOf = (p: number) => sf.getLineAndCharacterOfPosition(p).line + 1;
  const isFn = (n: ts.Node) => ts.isFunctionExpression(n) || ts.isArrowFunction(n);
  const out: { fn: string; startLine: number; endLine: number }[] = [];
  const visit = (n: ts.Node) => {
    let name: string | undefined;
    let fn: ts.Node | undefined;
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left) && isFn(n.right)) [name, fn] = [n.left.getText(sf), n.right];
    else if (ts.isPropertyAssignment(n) && isFn(n.initializer)) [name, fn] = [n.name.getText(sf), n.initializer];
    else if (ts.isMethodDeclaration(n) && n.body && ts.isObjectLiteralExpression(n.parent)) [name, fn] = [n.name.getText(sf), n];
    if (name && fn) out.push({ fn: name, startLine: lineOf(fn.getStart(sf)), endLine: lineOf(fn.getEnd()) });
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** 함수 이름이 요구사항이 댄 이름과 맞는가 (proto.zone ↔ zone, toTextParts ↔ toText) */
function nameMatch(fn: string, names: string[]): boolean {
  const last = fn.split('.').pop() ?? fn;
  return names.some((n) => last === n || (n.length >= 4 && last.includes(n)));
}

const EXT = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

/**
 * 검사 파일이 import · require 로 그 파일까지 닿는가 (상대 경로와 저장소 자기 이름만 따라감).
 * 닿는 것을 보이지 못하면 false — 「지키는 검사 없음」은 검사가 그 파일을 읽을 때만 말한다
 * (실제 PR 시험: 검사가 빌드된 dist/*.mjs 를 읽어 소스를 바꿔도 못 봄).
 */
export function makeReach(repo: string, tracked: string[]): (from: string, target: string) => boolean {
  const have = new Set(tracked.map((f) => f.replace(/\\/g, '/')));
  const edges = new Map<string, string[]>();
  let self: { name: string; entries: Map<string, string[]> } | null = null;
  try {
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { name?: string; main?: string; module?: string; exports?: unknown };
    const entries = new Map<string, string[]>();
    const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
    const ex = pkg.exports;
    if (typeof ex === 'string' || Array.isArray(ex)) entries.set('.', strings(ex));
    else if (ex && typeof ex === 'object') {
      const keys = Object.keys(ex);
      if (keys.every((k) => k.startsWith('.'))) for (const k of keys) entries.set(k, strings((ex as Record<string, unknown>)[k]));
      else entries.set('.', strings(ex));
    }
    entries.set('.', [...(entries.get('.') ?? []), ...strings(pkg.main), ...strings(pkg.module)]);
    if (pkg.name) self = { name: pkg.name, entries };
  } catch {
    self = null;
  }
  const norm = (p: string) => posix.normalize(p).replace(/^\.\//, '');
  const resolveRel = (base: string): string | null => {
    const tries = [base];
    const swap: Record<string, string[]> = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
    const ext = posix.extname(base);
    for (const e of swap[ext] ?? []) tries.push(base.slice(0, -ext.length) + e);
    for (const e of EXT) tries.push(base + e);
    for (const e of EXT) tries.push(`${base}/index${e}`);
    return tries.map(norm).find((t) => have.has(t)) ?? null;
  };
  const deps = (file: string): string[] => {
    const hit = edges.get(file);
    if (hit) return hit;
    const out: string[] = [];
    let text = '';
    try {
      text = readFileSync(join(repo, file), 'utf8');
    } catch {
      text = '';
    }
    if (text.length < 3_000_000) {
      for (const r of ts.preProcessFile(text, true, true).importedFiles) {
        const spec = r.fileName;
        if (spec.startsWith('.')) {
          const t = resolveRel(posix.join(posix.dirname(file), spec));
          if (t) out.push(t);
        } else if (self && (spec === self.name || spec.startsWith(`${self.name}/`))) {
          const sub = spec === self.name ? '.' : `.${spec.slice(self.name.length)}`;
          const list = self.entries.get(sub) ?? (sub === '.' ? [] : [sub]);
          for (const e of list) {
            const t = resolveRel(norm(e));
            if (t) out.push(t);
          }
        }
      }
    }
    edges.set(file, out);
    return out;
  };
  return (from: string, target: string) => {
    const goal = norm(target.replace(/\\/g, '/'));
    const seen = new Set<string>();
    const queue = [norm(from.replace(/\\/g, '/'))];
    while (queue.length && seen.size < 4000) {
      const f = queue.shift()!;
      if (f === goal) return true;
      if (seen.has(f)) continue;
      seen.add(f);
      for (const d of deps(f)) if (!seen.has(d)) queue.push(d);
    }
    return false;
  };
}

/** 검사 파일만 돌리는 명령 (틀이 정해진 것만. 직접 지정한 명령은 전체를 돌린다) */
export function fileCommand(plan: NudgePlan, files: string[], report: string): { command: string; report: string } {
  const q = files.map((f) => `"${f}"`).join(' ');
  if (plan.framework === 'Vitest') return { command: `npx vitest run ${q} --reporter=junit --outputFile=${report}`, report };
  if (plan.framework === 'Jest') return { command: `npx jest ${q} --json --outputFile=${report}`, report };
  if (plan.framework === 'node:test') {
    const node = plan.command.split(' --test')[0];
    return { command: `${node} --test --test-reporter=junit --test-reporter-destination=${report} ${q}`, report };
  }
  return { command: plan.command, report: plan.report };
}

function markerPath(repo: string): string {
  return join(git(repo, ['rev-parse', '--absolute-git-dir']).trim(), 'verifylens-nudge.json');
}

/** 지난 실행이 도중에 멈춰 바꾼 채로 남은 파일을 되돌린다 */
export function restoreLeftover(repo: string): string | null {
  const marker = markerPath(repo);
  if (!existsSync(marker)) return null;
  const { file, text } = JSON.parse(readFileSync(marker, 'utf8')) as { file: string; text: string };
  writeFileSync(join(repo, file), text, 'utf8');
  rmSync(marker, { force: true });
  return file;
}

/** 모든 「미확인」 · 「확인됨」 요구사항의 근거 줄을 한 칸 틀려 본다. 결과는 set.perReq[id].nudge 에 넣는다 (판정은 resummarize 로 다시 낸다) */
export function runNudges(o: NudgeOptions): void {
  const { repo, base, head, report, set, plan } = o;
  const say = o.say ?? (() => {});
  const maxRuns = o.maxRuns ?? 12;
  const timeoutMs = o.timeoutMs ?? 5 * 60_000;
  const left = restoreLeftover(repo);
  if (left) say(L(`지난번 「한 칸 틀려 보기」가 도중에 멈춰 바뀐 채 남은 파일을 되돌렸습니다: ${left}`, `Restored a file the last nudge run left changed: ${left}`));
  let lines: Map<string, Set<number>> | null = null;
  try {
    lines = changedLines(repo, base, head);
  } catch {
    lines = null;
  }
  let tracked: string[] = [];
  try {
    tracked = trackedFiles(repo, head);
  } catch {
    tracked = [];
  }
  const passedBefore = set.tests.filter((t) => t.status === 'pass');
  const isAdded = (name: string) => (set.addedTests ?? []).some((a) => sameTestName(name, a.full) || sameTestName(name, a.title));
  const changedTests = [...(lines?.keys() ?? [])].map(slash).filter((f) => TEST_CODE.test(f) && existsSync(join(repo, f)));
  const reach = makeReach(repo, tracked);
  const wasPass = (name: string) => passedBefore.some((t) => sameTestName(t.name, name));
  const reportFile = join(repo, '.verifylens', /json/.test(plan.report) ? 'nudge-report.json' : 'nudge-report.xml');
  const cache = new Map<string, NudgeTry>();
  let runs = 0;
  const marker = markerPath(repo);

  const runOnce = (req: Requirement, file: string, raw: string, site: Site, files: string[]): NudgeTry | null => {
    const key = `${file}:${site.start}:${site.to}|${files.join(',')}`;
    const hit = cache.get(key);
    if (hit) return recount(hit, req);
    if (runs >= maxRuns) return null;
    runs++;
    const mutated = raw.slice(0, site.start) + site.to + raw.slice(site.end);
    const { command, report: out } = fileCommand(plan, files, slash(relative(repo, reportFile)));
    const outPath = isAbsolute(out) ? out : join(repo, out);
    mkdirSync(dirname(outPath), { recursive: true });
    rmSync(outPath, { force: true });
    writeFileSync(marker, JSON.stringify({ file, text: raw }), 'utf8');
    let timedOut = false;
    try {
      writeFileSync(join(repo, file), mutated, 'utf8');
      if (o.runner) o.runner(command, outPath);
      else {
        // CI=true: Jest · Vitest 가 스냅숏 파일을 새로 쓰지 않게 (실제 PR 시험에서 줄 끝만 바뀐 .snap 이 남았다)
        const env = { ...process.env, CI: 'true' };
        delete env.NODE_TEST_CONTEXT;
        const r = spawnSync(command, { cwd: repo, shell: true, stdio: 'ignore', windowsHide: true, env, timeout: timeoutMs });
        timedOut = !!r.error && /ETIMEDOUT/.test(String((r.error as NodeJS.ErrnoException).code ?? r.error.message));
      }
    } finally {
      writeFileSync(join(repo, file), raw, 'utf8');
      rmSync(marker, { force: true });
    }
    const lineStart = raw.lastIndexOf('\n', site.start - 1) + 1;
    const lineEnd = raw.indexOf('\n', site.start) < 0 ? raw.length : raw.indexOf('\n', site.start);
    const clipLine = (x: string) => x.replace(/\r$/, '').trim().slice(0, 160);
    const blank: NudgeTry = {
      file,
      line: site.line,
      col: site.start - lineStart + 1,
      from: site.from,
      to: site.to,
      edge: site.rank <= 1,
      failed: [],
      ran: 0,
      named: 0,
      names: [],
      before: clipLine(raw.slice(lineStart, lineEnd)),
      after: clipLine(mutated.slice(lineStart, lineEnd + (site.to.length - (site.end - site.start)))),
      ...(site.rank === 6 ? { drop: true } : {}),
    };
    let t: NudgeTry = blank;
    if (timedOut) t = { ...blank, error: 'timeout' };
    else if (!existsSync(outPath)) t = { ...blank, error: 'no-report' };
    else {
      let results: TestCase[] = [];
      try {
        results = parseTestReport(readFileSync(outPath, 'utf8'));
      } catch {
        results = [];
      }
      const ran = results.filter((x) => wasPass(x.name));
      const fileOf: Record<string, string> = {};
      for (const x of ran) if (x.file) fileOf[x.name] = slash(isAbsolute(x.file) ? relative(repo, x.file) : x.file);
      const failed = ran.filter((x) => x.status === 'fail').map((x) => x.name);
      const prFailed = failed.filter(isAdded);
      t = results.length ? { ...blank, failed, ran: ran.length, names: ran.map((x) => x.name), fileOf, ...(prFailed.length ? { prFailed } : {}) } : { ...blank, error: 'no-report' };
    }
    cache.set(key, t);
    return recount(t, req);
  };
  // 같은 줄을 여러 요구사항이 쓰면 검사는 한 번만 돌리고, 「이 요구사항의 검사 수」만 요구사항마다 센다
  const recount = (t: NudgeTry, req: Requirement): NudgeTry => ({ ...t, named: t.names.filter((n) => related(req, n, t.edge)).length });

  for (const s of report.summaries) {
    if (s.overall !== '미확인' && s.overall !== '확인됨') continue;
    if (s.req.unreadable) continue;
    const rr = set.perReq[s.req.id];
    const unit = rr?.evidence.unit;
    if (!unit) continue;
    rr.nudge = nudgeOne(s.req, rr, unit);
  }

  type Cand = { unit: Pick<Unit, 'file' | 'fn' | 'startLine' | 'endLine'>; raw: string; site: Site };

  /** 이 단위에서, 이번 변경이 바꾼 줄의 바꿔 볼 곳 */
  function sitesOf(u: Pick<Unit, 'file' | 'fn' | 'startLine' | 'endLine'>, req: Requirement): Cand[] {
    const path = join(repo, u.file);
    if (!existsSync(path)) return [];
    const raw = readFileSync(path, 'utf8');
    if (isGenerated(u.file, raw)) return [];
    const changed = set.prScope ? (lines?.get(u.file) ?? new Set<number>()) : null;
    return findSites(u.file, raw, u, changed, req).map((site) => ({ unit: u, raw, site }));
  }

  /** 근거 단위에 바꿔 볼 곳이 없을 때: 요구사항이 이름을 댄 함수 가운데 이번 PR 이 바꾼 것 (실제 PR 시험: 「proto.zone 과 d.zone 에 이른 반환을 더함」) */
  function prCode(req: Requirement): Pick<Unit, 'file' | 'fn' | 'startLine' | 'endLine'>[] {
    if (!set.prScope || !lines) return [];
    const names = codeNames(req.text);
    if (!names.length) return [];
    const out: Pick<Unit, 'file' | 'fn' | 'startLine' | 'endLine'>[] = set.units.filter((u) => u.kind === 'function' && u.changed && lines!.has(u.file) && !TEST_CODE.test(u.file) && !isGenerated(u.file) && nameMatch(u.fn, names));
    // 단위 목록에 없는 `proto.zone = function` 꼴도 (그 범위 안에 이번 변경이 바꾼 줄이 있을 때만)
    for (const [file, changed] of lines) {
      if (TEST_CODE.test(file) || !EXT.some((e) => file.endsWith(e)) || !existsSync(join(repo, file))) continue;
      const raw = readFileSync(join(repo, file), 'utf8');
      if (isGenerated(file, raw)) continue;
      for (const m of memberFns(file, raw)) {
        if (!nameMatch(m.fn, names) || out.some((u) => u.file === file && u.startLine === m.startLine)) continue;
        if ([...changed].some((l) => l >= m.startLine && l <= m.endLine)) out.push({ file, ...m });
      }
    }
    return out.slice(0, 3);
  }

  function nudgeOne(req: Requirement, rr: ReqResult, unit: Unit): NudgeResult {
    const unknown = (why: NudgeResult['why'], tries: NudgeTry[] = [], extra: Partial<NudgeResult> = {}): NudgeResult => ({ verdict: 'unknown', tries, named: false, why, ...extra });
    if (!existsSync(join(repo, unit.file))) return unknown('no-site');
    if (git(repo, ['status', '--porcelain', '--', unit.file]).trim()) return unknown('dirty');
    const generated = isGenerated(unit.file, readFileSync(join(repo, unit.file), 'utf8'));
    let cands = generated ? [] : sitesOf(unit, req);
    let via: Pick<NudgeResult, 'via' | 'at'> = {};
    if (!cands.length) {
      for (const u of prCode(req)) {
        if (git(repo, ['status', '--porcelain', '--', u.file]).trim()) continue;
        const c = sitesOf(u, req);
        if (c.length && !cands.length) via = { via: 'pr-code', at: { file: u.file, fn: u.fn, line: u.startLine } };
        cands = [...cands, ...c];
      }
      cands.sort((a, b) => a.site.rank - b.site.rank);
    }
    if (!cands.length) return unknown(generated ? 'generated' : 'no-site');
    // 경계(요구사항의 숫자 · 그와 견주는 비교)가 있으면 경계만 바꿔 본다: 다른 곳(user.locked = true → false)이 실패해도
    // 끝값을 지킨다는 뜻은 아니다
    const edge = cands.filter((c) => c.site.rank <= 1);
    const picked = (edge.length ? edge : cands).slice(0, MAX_TRIES);
    const files = pickTestFiles(repo, req, rr, set, picked[0].unit, tracked, changedTests);
    if (!files.length) return unknown('no-tests', [], via);
    const tries: NudgeTry[] = [];
    for (const c of picked) {
      const t = runOnce(req, c.unit.file, c.raw, c.site, files);
      if (!t) return tries.some((x) => x.failed.length) ? decide(tries) : unknown('limit', tries, via);
      tries.push(t);
      if (t.failed.length) break;
    }
    return decide(tries);

    function decide(ts: NudgeTry[]): NudgeResult {
      const killed = ts.find((t) => t.failed.length);
      if (killed) {
        const rel = killed.failed.filter((n) => related(req, n, killed.edge));
        // 이번 PR 이 이 요구사항에 검사를 썼으면, 그 검사가 실패해야 이 요구사항을 지킨다고 본다
        // (실제 PR 시험: 「빈 구간은 양 끝 시간대를 따름」 — 다른 hasSame 검사만 실패하고 PR 의 시간대 검사는 그대로 통과)
        const own = (set.addedTests ?? []).filter((a) => related(req, a.full, killed.edge) || related(req, a.title, killed.edge));
        const isOwn = (n: string) => own.some((a) => sameTestName(n, a.full) || sameTestName(n, a.title));
        const use = own.length ? rel.filter(isOwn) : rel;
        const named = use.length > 0;
        if (named && !rr.tests.length) {
          rr.tests = use.map((n) => ({ name: n, status: 'pass' as const, message: '' }));
          rr.testStatus = '통과';
        }
        return { verdict: 'guarded', tries: ts, named, ...(rel.length && !named ? { notOwn: true } : {}), ...via };
      }
      if (ts.some((t) => t.error)) return unknown('error', ts, via);
      // 관련 검사(요구사항 낱말을 담은 것)를 돌렸고, 이어진 검사도 모두 돌렸는데 그대로 통과했을 때만 「지키는 검사 없음」
      const coveredLinked = rr.tests.filter((t) => t.status === 'pass').every((t) => ts.every((x) => x.names.some((n) => sameTestName(n, t.name))));
      if (!(ts.every((t) => t.named > 0) && coveredLinked)) return unknown('no-tests', ts, via);
      // 「지키는 검사 없음」은 강한 말이라 둘을 더 본다:
      // ① 요구사항이 코드 이름(`readKey`)을 댔는데 바꾼 단위에 그 이름이 없으면, 이 요구사항의 줄이 아니다 (실제 PR 시험)
      const names = codeNames(req.text);
      const body = (c: Cand) => c.raw.split('\n').slice(c.unit.startLine - 1, c.unit.endLine).join('\n');
      if (names.length && !picked.some((c) => names.some((n) => body(c).includes(n)))) return unknown('off-unit', ts, via);
      // ② 이 요구사항의 검사가 든 파일이 모두 바꾼 파일까지 import 로 닿아야 한다 (빌드된 dist 를 읽는 검사는 소스를 바꿔도 못 봄)
      const seen = ts.every((t) => {
        const own = t.names.filter((n) => related(req, n, t.edge));
        const from = own.some((n) => !t.fileOf?.[n]) ? files : [...new Set(own.map((n) => t.fileOf![n]))];
        return from.length > 0 && from.every((f) => reach(f, t.file));
      });
      if (!seen) return unknown('unseen', ts, via);
      return { verdict: 'unguarded', tries: ts, named: false, ...via };
    }
  }
}

const slash = (p: string) => p.replace(/\\/g, '/');

/**
 * 이 요구사항의 검사로 볼 이름인가: 요구사항 낱말 둘 이상. 경계(요구사항의 숫자 · 그와 견주는 비교)를 바꿔 실패했으면 하나로 된다.
 * (실제 PR 시험: 「바로 끊기지 않는다」 검사가 「timeout」 한 낱말로 「설정한 시간 전에는 끊기지 않는다」의 검사가 될 뻔했다)
 */
function related(req: Requirement, name: string, edge: boolean): boolean {
  if (reqWordsIn(req, name) >= (edge ? 1 : 2)) return true;
  // 요구사항이 이름을 댄 함수 · 메서드(Span#toText 의 toText, orPeek)를 검사 이름도 낱말 그대로 대면 그 요구사항의 검사다
  // (실제 PR 시험 둘에서 검사 이름이 그 이름을 그대로 댔다)
  const words = new Set(name.split(/[^\w$]+/));
  return codeNames(req.text, true).some((n) => n.length >= 4 && words.has(n));
}

const WHY: Record<NonNullable<NudgeResult['why']>, { ko: string; en: string }> = {
  'no-site': { ko: '바꿔 볼 줄이 이번 변경 안에 없음', en: 'no line in this change to nudge' },
  'no-tests': { ko: '이 요구사항의 검사를 찾지 못함', en: 'no test for this requirement was found' },
  dirty: { ko: '그 파일에 커밋 전 변경이 있음', en: 'that file has uncommitted changes' },
  error: { ko: '바꾼 코드로 검사 결과를 얻지 못함', en: 'no test results for the changed code' },
  limit: { ko: '이번 실행의 횟수 한도를 넘음', en: 'over this run’s limit' },
  generated: { ko: '근거 줄이 빌드된 파일(dist · 압축 파일)에 있음', en: 'the evidence is in a built file (dist or minified)' },
  unseen: { ko: '이 요구사항의 검사가 그 파일을 읽지 않음 (빌드된 파일을 읽는 듯) — 바꿔도 검사가 못 봄', en: 'this requirement’s tests don’t load that file (they may read a build), so a change there is invisible to them' },
  'off-unit': { ko: '바꾼 줄이 요구사항이 이름을 댄 코드가 아님 — 「지키는 검사 없음」이라 말하지 않음', en: 'the changed line is not the code the requirement names, so this does not claim the line is unguarded' },
};

/** 명령줄 · CI 로그에 쓰는 한 줄 */
export function nudgeLine(n: NudgeResult, lang = getLang()): string {
  const ko = lang === 'ko';
  // 같은 줄의 같은 글을 두 번 바꿨으면 칸 번호로 가른다 (plainer.ts:238:14 < → <= · 238:33 < → <=)
  const dup = (t: NudgeTry) => n.tries.filter((x) => x.file === t.file && x.line === t.line && x.from === t.from && x.to === t.to).length > 1;
  const where = (t: NudgeTry) => `${t.file}:${t.line}${dup(t) && t.col ? `:${t.col}` : ''}`;
  const short = (x: string) => (x.length > 60 ? `${x.slice(0, 57)}…` : x);
  const at = (t: NudgeTry) => (t.drop ? (ko ? `${where(t)} 의 「${short(t.from)}」 지움` : `${where(t)} removed ${short(t.from)}`) : `${where(t)} ${short(t.from)} → ${short(t.to)}`);
  const via = n.via === 'pr-code' && n.at ? (ko ? ` (근거 줄 대신 PR 이 바꾼 ${n.at.fn})` : ` (instead of the evidence line, in ${n.at.fn}, which this PR changed)`) : '';
  if (n.verdict === 'guarded') {
    const t = n.tries.find((x) => x.failed.length)!;
    const first = t.prFailed?.[0] ?? t.failed[0];
    const tail = n.named
      ? ''
      : n.notOwn
        ? ko
          ? ' (PR 이 이 요구사항에 쓴 검사는 그대로 통과해 판정에는 쓰지 않음)'
          : ' (the tests this PR wrote for this requirement still pass, so the verdict does not use them)'
        : ko
          ? ' (검사 이름이 요구사항과 거의 겹치지 않아 판정에는 쓰지 않음)'
          : ' (their names barely match the requirement, so the verdict does not use them)';
    const did = t.drop ? (ko ? `${where(t)} 의 「${short(t.from)}」 를 지우자` : `removing ${short(t.from)} at ${where(t)} made`) : ko ? `${at(t)} 로 바꾸자` : `${at(t)} made`;
    return ko ? `✓ 한 칸 틀려 봄${via}: ${did} 검사 ${t.failed.length}개가 실패 — 이 검사가 이 줄을 지킴: "${first}"${tail}` : `✓ Nudged one step${via}: ${did} ${t.failed.length} test(s) fail — they guard this line: "${first}"${tail}`;
  }
  if (n.verdict === 'unguarded') {
    const most = Math.max(...n.tries.map((t) => t.named));
    return ko ? `⚠ 한 칸 틀려 봄${via}: ${n.tries.map(at).join(' · ')} — 이 요구사항의 검사 ${most}개가 모두 그대로 통과 (이 줄을 지키는 검사 없음)` : `⚠ Nudged one step${via}: ${n.tries.map(at).join(' · ')} — all ${most} test(s) for this requirement still pass (no test guards this line)`;
  }
  const why = WHY[n.why ?? 'error'];
  return ko ? `· 한 칸 틀려 보지 못함: ${why.ko}` : `· Could not nudge: ${why.en}`;
}

/**
 * PR 작업 요약(GitHub Step Summary)에 붙이는 「한 칸 틀려 보기」 칸 — 바꾼 줄의 전후와 잡은 검사.
 * 모양은 Codex 디자인 요청(03)에서 다시 잡는다. 여기서는 빠진 값 없이 내보내는 것만 한다.
 */
export function nudgeSummary(report: Report, lang = getLang()): string {
  const ko = lang === 'ko';
  const rows: string[] = [];
  const code = (x: string) => '`' + x.replace(/`/g, "'").replace(/\|/g, '\\|') + '`';
  for (const s of report.summaries) {
    for (const set of report.sets) {
      const n = set.perReq[s.req.id]?.nudge;
      if (!n) continue;
      const t = n.tries.find((x) => x.failed.length) ?? n.tries[0];
      const where = t ? `${code(`${t.file}:${t.line}`)}<br>${t.before ? `${code(t.before)} →<br>${code(t.after ?? '')}` : `${code(t.from)} → ${code(t.to)}`}` : '—';
      const mark = n.verdict === 'guarded' ? (n.named ? '✓' : '·') : n.verdict === 'unguarded' ? '⚠️' : '·';
      const line = nudgeLine(n, lang).replace(/^[✓⚠·] /, '').replace(/\|/g, '\\|');
      rows.push(`| **${s.req.id}** | ${mark} | ${where} | ${line} |`);
    }
  }
  if (!rows.length) return '';
  const head = ko ? '| 요구사항 | | 바꾼 줄 (전 → 뒤) | 결과 |' : '| Requirement | | Changed line (before → after) | Result |';
  const title = ko ? '### 한 칸 틀려 보기' : '### Nudged one step';
  const lead = ko ? '근거 줄을 일부러 한 칸 틀리게 바꾸고 검사를 다시 돌렸습니다. 검사가 실패하면 그 검사가 이 줄을 지킵니다. 바꾼 파일은 되돌렸습니다.' : 'Each evidence line was changed by one step on purpose and the tests were run again. A test that fails guards that line. Files were restored.';
  return [title, '', lead, '', head, '|---|---|---|---|', ...rows, ''].join('\n');
}
