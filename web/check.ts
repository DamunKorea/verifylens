// 설치 없이 해 보는 페이지의 판정 부분. 브라우저 안에서 확장과 같은 엔진을 돌린다.
// git · 파일 시스템 · 네트워크를 쓰지 않는다. 입력한 글과 코드만 본다.
import { analyzeFiles, evaluate } from '../src/engine.ts';
import { parseRequirements } from '../src/requirements.ts';
import { undecidedReasons } from '../src/summary.ts';
import { undecidedAction, undecidedLabel } from '../src/numeric.ts';
import { CANT_FAIL, weakLabel, weakWhy } from '../src/weaktests.ts';
import type { Overall } from '../src/types.ts';
import { allLenses, attemptDots, attemptLines, chainSteps, setLang, treeModel, verifiedLine, wOverall, type ChainStep, type Lang } from '../vscode/src/model.ts';

/** notrun: PR 에 있는 테스트지만 이 페이지에서는 돌리지 않음 (엔진에는 건너뛴 검사로 넘긴다) */
export type TryTest = { name: string; status: 'pass' | 'fail' | 'notrun' };
export type TryInput = {
  requirements: string;
  fileName: string;
  code: string;
  tests: TryTest[];
  lang: Lang;
  /** GitHub PR 을 읽었을 때: 바뀐 코드 파일들 (있으면 fileName · code 대신 쓴다) */
  files?: Record<string, string>;
  /** 갈라진 지점의 검사 파일 (바뀐 검사를 보려고) */
  baseFiles?: Record<string, string>;
  /** 파일마다 PR 이 바꾼 줄 */
  changed?: Record<string, number[] | null>;
};
export type TryRow = {
  id: string;
  text: string;
  overall: Overall;
  verdict: string;
  reason: string;
  summary: string;
  /** 근거 줄이 있는 파일 (파일이 여럿일 때 그 파일을 연다) */
  file: string | null;
  line: number | null;
  where: string;
  detail: string;
  strip: string[];
  tests: string[];
  /** 「미확인」일 때 까닭과 할 일 */
  todo: { label: string; action: string }[];
  /** 근거 사슬: 요구사항 → 코드 줄 → 검사 → 동작 (확장 · PR 요약과 같은 모델) */
  chain: ChainStep[];
  /** 시도 횟수 점 그림 (요구사항과 코드가 몇 번째에 동작하는가) */
  dots: { max: number; required: number; at: number } | null;
  /**
   * PR 주소로 볼 때 「미확인」 줄에서 사람이 직접 볼 곳 (판정이 아니다).
   * inChange: 근거 줄이 이 PR 이 바꾼 줄인가. tests: 이 PR 이 새로 더한 검사 가운데 이 요구사항 쪽 것 (많아야 셋), more: 나머지 수
   */
  look: { inChange: boolean; tests: string[]; more: number } | null;
};
export type TryNote = { file: string; line: number; endLine: number; reqId: string; overall: Overall; severity: 'ok' | 'warn' | 'info'; head: string; note: string };
/**
 * 이번 변경에서 더하거나 바꾼 검사 가운데 약한 것 (0.29.0, PR 주소로 볼 때).
 * checksNothing: 통과해도 결과를 확인하지 못하는 꼴 (확인 줄 없음 · 상수 · 괄호 없음 · 가짜 값 그대로 · 기다리지 않음)
 */
export type TryWeak = { file: string; line: number; test: string; kind: string; label: string; why: string; code: string; detail: string; checksNothing: boolean; removed: boolean };
export type TryResult = { headline: string; rows: TryRow[]; notes: TryNote[]; requirementLines: string[]; weak: TryWeak[] };

/**
 * 「- R1: 문장」 형식이 아닌 줄도 받는다. 빈 줄과 # 으로 시작하는 줄은 건너뛰고,
 * 나머지 줄에는 차례대로 R 번호를 붙인다. 이미 R 번호가 있으면 그대로 둔다.
 */
export function normalizeRequirements(text: string): string[] {
  const out: string[] = [];
  let n = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^[-*]?\s*R(\d+)\s*[:.)]\s*(.+)$/i);
    if (m) {
      n = Math.max(n, Number(m[1]));
      out.push(`- R${m[1]}: ${m[2].trim()}`);
      continue;
    }
    const body = line.replace(/^([-*•]|\d+[.)])\s*/, '').trim();
    if (body) out.push(`- R${++n}: ${body}`);
  }
  return out;
}

/** 파일 이름이 비었거나 코드 파일이 아니면 엔진이 읽지 않으므로 .ts 로 맞춘다. */
export function codeFileName(name: string): string {
  const clean = name.trim().replace(/\\/g, '/').replace(/^\/+/, '') || 'src/feature.ts';
  return /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/.test(clean) ? clean : `${clean}.ts`;
}

export function runCheck(input: TryInput): TryResult {
  setLang(input.lang);
  const requirementLines = normalizeRequirements(input.requirements);
  const reqs = parseRequirements(requirementLines.join('\n'));
  const files = input.files ?? { [codeFileName(input.fileName)]: input.code };
  const tests = input.tests.filter((t) => t.name.trim()).map((t) => ({ name: t.name.trim(), status: t.status === 'notrun' ? ('skip' as const) : t.status, message: '' }));
  const set = analyzeFiles({ key: 'A', ref: 'try', sha: 'try', files, tests, baseFiles: input.baseFiles, changed: input.changed });
  const report = evaluate([set], reqs, '.', 'try');
  const rows = treeModel(report).map((r): TryRow => {
    const child = r.children[0];
    const rr = set.perReq[r.id];
    const s = report.summaries.find((x) => x.req.id === r.id)!;
    return {
      id: r.id,
      text: r.text,
      overall: r.overall,
      verdict: wOverall(r.overall),
      reason: r.reason,
      summary: r.summary,
      file: child?.file ?? null,
      line: child?.line ?? null,
      where: child?.label ?? '',
      detail: child?.detail ?? '',
      strip: attemptLines(report, r.id, input.lang),
      tests: rr.tests.map((t) => (t.status === 'skip' ? `○ ${t.name} (${input.lang === 'ko' ? '안 돌림' : 'not run'})` : `${t.status === 'pass' ? '✓' : '✗'} ${t.name}`)),
      todo: undecidedReasons(report, s).map((k) => ({ label: undecidedLabel(k, input.lang), action: undecidedAction(k, input.lang) })),
      chain: chainSteps(report, r.id, input.lang),
      dots: (() => {
        const d = attemptDots(report, r.id);
        return d ? { max: d.max, required: d.required, at: d.rows[0].at } : null;
      })(),
      look: (() => {
        if (!input.changed || r.overall !== '미확인' || s.req.unreadable) return null;
        const inChange = !!rr.evidence.unit?.changed && !rr.outsideChange;
        const tests = rr.lookTests?.names ?? [];
        if (!inChange && !tests.length) return null;
        return { inChange, tests, more: Math.max(0, (rr.lookTests?.total ?? 0) - tests.length) };
      })(),
    };
  });
  const notes: TryNote[] = allLenses(report).map((l) => ({ file: l.file, line: l.line, endLine: l.endLine, reqId: l.reqId, overall: l.overall, severity: l.severity, head: l.head, note: l.note }));
  const weak: TryWeak[] = (set.weakTests ?? []).map((w) => ({
    file: w.file,
    line: w.line,
    test: w.full,
    kind: w.kind,
    label: weakLabel(w.kind, input.lang),
    why: weakWhy(w.kind, input.lang),
    code: w.code ?? '',
    detail: w.detail ?? '',
    checksNothing: CANT_FAIL.has(w.kind),
    removed: w.kind === 'removed',
  }));
  // 코드 칸에서 그 검사 줄을 열 수 있게, 지우지 않은 약한 검사는 줄 메모로도 둔다
  for (const w of weak) if (!w.removed && w.file in files) notes.push({ file: w.file, line: w.line, endLine: w.line, reqId: '', overall: '미확인', severity: 'warn', head: w.label, note: w.why });
  return { headline: reqs.length ? verifiedLine(report, input.lang) : '', rows, notes, requirementLines, weak };
}
