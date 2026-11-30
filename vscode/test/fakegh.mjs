// 시험용 가짜 gh: 환경 변수 VL_FAKE_PR 의 JSON 으로 「gh pr view <번호> --json 칸,칸」에 답한다 (ci --pr 시험, 0.29.0)
const pr = JSON.parse(process.env.VL_FAKE_PR ?? '{}');
const args = process.argv.slice(2);
if (args[0] !== 'pr' || args[1] !== 'view') {
  console.error('fakegh: only "pr view" is supported');
  process.exit(1);
}
const fields = (args[args.indexOf('--json') + 1] ?? '').split(',');
console.log(JSON.stringify(Object.fromEntries(fields.filter((f) => f in pr).map((f) => [f, pr[f]]))));
