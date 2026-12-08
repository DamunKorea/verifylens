# VerifyLens

테스트가 통과해도 요구사항과 다를 수 있습니다. VerifyLens는 어긋난 코드 줄과 결과를 확인하지 않는 검사를 짚습니다.

VerifyLens는 LLM 없이 규칙으로 판정합니다. 같은 입력이면 같은 판정이 나옵니다. [`/ship` 같은 AI 리뷰·고침 도구와 함께 쓰는 법](#ai-리뷰--고침-도구와-함께)

**[브라우저에서 바로 해 보기 →](https://damun-studio.github.io/verifylens/?lang=ko)** · [틀린 판정 공개 기록](docs/known-mistakes.md#한국어)

![통과한 검사와 늦은 잠금, 확인 줄 없는 테스트, 판정 규칙과 공개 기록](docs/first-look.ko.png)

[English README](README.md) · 새 소식과 틀린 판정 이야기는 X 에: [@the_100_9](https://x.com/the_100_9)

설치하지 않아도 됩니다. 요구사항과 코드를 넣어 보세요. 넣은 내용은 페이지 밖으로 나가지 않습니다. 공개 GitHub PR 주소를 붙여 넣어도 됩니다. 브라우저가 GitHub 에서 PR 설명 · PR 이 닫는 이슈 · 바뀐 파일을 읽어 확인합니다(테스트는 거기서 돌리지 않습니다). 「미확인」으로 남는 요구사항에는 그 PR 이 바꾼 줄과 더한 검사를 보여 주어 직접 확인할 수 있습니다.

![실제 PR 을 넣은 체험 페이지: 창이 「Different(다름)」 판정으로 확대돼 들어가, 요구는 5번째인데 코드는 6번째에 동작함을 보이고 그 줄로 감](docs/intro-zoom.gif)

<sub>37초 소개 영상의 한 장면입니다(나레이션 판은 [X](https://x.com/the_100_9/status/2127579574943047713)). PR 은 우리가 만든 데모입니다.</sub>

**요구사항 파일이 아직 없다면, 약한 검사부터.** AI 가 테스트를 고친 저장소 어디서나:

```bash
npx -y github:damun-studio/verifylens weak
```

이번 변경이 더하거나 바꾼 검사 가운데 결과를 확인하지 않는 것(확인 줄 없음 · `expect(true).toBe(true)` · `()` 없는 확인 · 방금 정한 가짜 값을 그대로 확인 · `await` 없는 비동기 확인)과 약하게 만든 것을 보여 줍니다. 결과를 확인하지 않는 검사가 있으면 종료 코드 1. 요구사항 파일이 없을 때는 GitHub Action 과 에이전트 훅도 같은 것을 합니다.

파이썬도 봅니다 (pytest · unittest, 0.31.0 부터): `assert True`, `()` 없는 `m.assert_called_once`, `assert m.called_once_with(1)`(없는 확인 이름이라 늘 통과), `assert` 없이 견주기만 한 줄, 그리고 위와 같은 꼴들. 요구사항 판정 자체는 TypeScript · JavaScript 만 합니다.

AI가 「요구사항 전부 반영, 완료」라고 답하고, **테스트도 전부 통과했습니다.** 그래도 요구사항대로가 아닐 수 있습니다.

![체험 페이지의 「다름」 카드: 요구사항은 5번째, 코드는 6번째에 동작하고 검사는 통과. 사슬에 요구사항과 거기서 읽은 것(「5회」, 「찾는 낱말: account · lock · fail · consecutive」), 코드 줄 src/auth.ts:10 user.failures > 5, 통과한 검사, 「6번째 시도 (요구 5) 1번 늦음」이 이어지고, 점 두 줄이 각각 동작하는 자리를 보여 줍니다.](docs/chain-card.ko.png)

<sub>[체험 페이지](https://damun-studio.github.io/verifylens/?lang=ko)의 카드를 엔진이 그린 그대로 찍었습니다. 요구사항(과 LLM 없이 거기서 읽은 것) → 코드 줄 → 검사 → 동작에서 마지막 칸만 어긋나고, 검사는 통과합니다.</sub>

```text
요구사항      연속 5회 실패하면 계정을 잠근다
AI가 쓴 코드   if (user.failures > 5) { user.locked = true }
AI가 쓴 테스트  'locks the account after 5 consecutive failures'  → 통과 ✓
VerifyLens    ← R2 · 다름 · 6번째 시도에 동작 (요구사항 5회) · 검사는 통과
```

AI가 코드와 테스트를 같은 오해로 썼습니다. 테스트 이름은 「5회」지만 실제로는 여섯 번 틀린 뒤에 확인합니다. 그래서 **테스트는 전부 통과하는데 요구사항과는 다릅니다.** 테스트만 돌려서는 보이지 않고, 조건식에서 동작 시점을 직접 계산해야 보입니다.

VerifyLens는 요구사항마다 **확인됨 · 다름 · 미확인**을 보여 주고, 근거가 된 코드 줄과 실제로 돌린 검사로 바로 이어 줍니다. 테스트가 실패하는 경우는 물론이고, 위처럼 테스트가 통과해도 숫자 조건이 요구사항과 다르면 알려 줍니다.

![VS Code에서의 VerifyLens: AI는 완료라고 했지만 3개 중 1개만 확인됨, 마우스를 올리면 근거, 나란히 비교, 고치면 스스로 갱신, PR 요약](docs/demo.ko.gif)

<sub>실제 VS Code 확장 화면을 찍은 것입니다 (25초).</sub>

> **상태: v0 프로토타입.** TypeScript · JavaScript 저장소에서 처음부터 끝까지 돌아가지만 아직 초기 버전입니다. 이번 공개의 목적은 **의견을 듣는 것**입니다. 아래 [의견 주기](#의견-주기)를 봐 주세요.

## 무엇이 다른가

- **「버그 전반」이 아니라 내가 쓴 요구사항 하나하나.** 「5번 실패하면 잠근다」를 그것을 정하는 코드 줄과 맞대어 봅니다. 이 예에서는 코드가 6번째에 잠급니다.
- **같은 입력이면 같은 판정.** 모델이 매번 새로 읽는 것이 아니라 규칙이라, 다시 돌려도 같은 답이고 비용이 들지 않습니다.
- **AI 의견을 하나 더 얹지 않고 근거를 묶습니다.** v0는 **LLM을 쓰지 않습니다.** 정적 분석(TypeScript 컴파일러 API), git 변경 내용, 실제로 돌린 테스트 결과(JUnit XML)만 씁니다. 모든 표시는 코드나 검사 기록으로 이어집니다.
- **모르는 것은 「미확인」으로 남깁니다.** 검사가 없거나 해석할 수 없는 호출이 있으면 「문제없음」이라고 하지 않습니다.
- **PR을 올리기 전에, 에디터에서.** 커밋하지 않은 변경까지 작업 폴더를 그대로 보고, 파일을 저장하면 다시 확인합니다. AI 리뷰 봇은 PR이 올라온 뒤에 판정하지만, 이 도구는 AI가 방금 고친 코드가 눈앞에 있을 때 알려 줍니다.
- **코드는 내 PC 밖으로 나가지 않습니다.** 분석은 네트워크를 쓰지 않고, 계정이나 API 키도 필요 없습니다. 리포트는 외부 자원을 불러오지 않는 HTML 파일 하나입니다. (에디터 확장에서 요구사항을 채울 때 원하면 내 `gh`로 PR · 이슈의 *글*만 읽어 올 수 있습니다. 코드는 보내지 않습니다.)
- **판단은 사람이 합니다.** 사용 · 수정 · 추가 검증 판단을 근거 옆에 기록합니다.

## AI 리뷰 · 고침 도구와 함께

AI 리뷰 · 고침 도구가 PR 마무리를 잘하게 됐습니다. 예를 들어 Claude Code 의 새 `/ship` 이 하는 일은 이렇습니다.
- AI 코드 리뷰로 버그로 보이는 것을 고칩니다.
- 그 뒤 실패한 검사 · 리뷰 댓글 · 충돌을 지켜보며 고칩니다.

VerifyLens 는 다른 일을 하고, 둘은 함께 쓸 수 있습니다.

![AI 리뷰는 살펴볼 곳을 제안합니다. VerifyLens는 TS·JS 요구사항을 근거에 연결하고 근거가 부족하면 미확인으로 표시합니다. 별도 실행한 JUnit 검사는 통과했지만 잠금은 요구한 5번째보다 늦은 6번째에 일어납니다. 직접 만든 파이썬 약한 검사 예에서는 assert True를 짚습니다.](docs/vs-ai-review.ko.png)

**함께 쓰는 법.** VerifyLens 를 PR 검사([GitHub Action](#ci-에서-쓰기-github-actions))로 둡니다. 「다름」인 요구사항이 있으면 검사가 실패합니다. 그때 검사 로그와 작업 요약에 **고칠 것(What to fix)** 이 나옵니다.

```text
VerifyLens: the code does not match 1 requirement(s) in .verifylens/requirements.md.
- R1 · Different: Lock the account after 5 consecutive failed logins
  acts on attempt 6 (requirement: 5) — examples/pr-demo/src/login.ts:7
  code: examples/pr-demo/src/login.ts:7 account.failures > 5 ✓ → tests: no test results ? → acts: attempt 6 (required 5) ✗ 1 late
  Values to test at the boundary: 4th time → does not act yet · 5th time → acts
Fix the code so it does what each requirement says. If a requirement itself looks wrong, ask the user instead of changing the requirements file or the check.
```

<sub>우리 [데모 PR](https://github.com/damun-studio/verifylens/pull/1)에 실제로 돌린 출력입니다(영어 판). 에이전트 훅이 돌려주는 글과 같습니다.</sub>

실패한 검사를 고치는 쪽이 사람이든, 에이전트든, `/ship` 같은 도구든 같은 것을 받습니다.
- 그 줄
- 경계에서 시험할 값
- 「요구사항이나 검사를 바꿔서 통과시키지 말라」는 규칙

![고치기 전: 데모 PR 에서 검사는 통과하지만 요구는 5번째인데 코드는 6번째에 잠급니다(다름). 로컬에서 잠금 조건과 경계 검사를 고치고 JUnit 으로 다시 실행한 뒤, VerifyLens 가 확인됨(요구 5 · 코드 5)을 표시합니다. 오른쪽: 확인 줄이 없는 TypeScript 데모 검사와 assert True 를 쓴 파이썬 만든 예.](docs/with-ai-fixer.ko.png)

`/ship` 과 함께 쓰는 것은 아직 우리가 직접 해 보지 않았습니다. 우리가 만들고 시험한 것은 검사와 그 「고칠 것」 글까지입니다.

## 빠르게 해 보기

**Node.js 22.18 이상**(TypeScript를 바로 실행)과 git이 필요합니다.

```bash
git clone <이 저장소>
cd verifylens
npm install
npm run demo        # 샘플 저장소를 만들고 테스트를 돌린 뒤 컨셉 시연을 엽니다
```

Windows에서는 `demo-windows.cmd`를 더블클릭해도 됩니다. PowerShell에서 「이 시스템에서 스크립트를 실행할 수 없으므로」 오류가 나면 `npm.cmd install`, `npm.cmd run demo`로 실행하세요.

데모는 임시 git 저장소에 같은 작업(「로그인 5회 연속 실패하면 계정 잠금」)의 AI 결과 두 개를 만듭니다. 결과 A는 `failures >= 5`, 결과 B는 `failures > 5`이고 B에는 AI가 같이 쓴 테스트가 들어 있습니다. 둘 다 완료라고 하고 **테스트도 둘 다 전부 통과**합니다. VerifyLens는 조건식을 계산해서 B가 **6번째** 시도에서야 잠근다는 것, 그런데도 B의 검사가 통과했다는 것을 보여 줍니다.

결과는 `out/`에 생깁니다.

| 파일 | 내용 |
|---|---|
| `out/concept.html` | 에디터 같은 화면 안에서 단계별로 보는 컨셉 시연 (→ / Space 로 다음) |
| `out/report.html` | 전체 리포트: 요구사항별 상태, 근거 사슬, 코드 비교, 시도 횟수별 동작 시점, 흐름 지도 |
| `out/summary.md` | 같은 내용을 글로만 정리한 요약 |

## Release 현황

마지막 확인: 2026-12-08

| 채널 | 버전 | 상태 |
|---|---|---|
| [GitHub Release](https://github.com/damun-studio/verifylens/releases/tag/v0.32.1) | 0.32.1 | 공개 |
| [VS Code 장터](https://marketplace.visualstudio.com/items?itemName=damun.verifylens) | 0.32.1 | 공개 |
| [Open VSX](https://open-vsx.org/extension/damun/verifylens) | 0.32.1 | 공개 |
| [GitHub 마켓플레이스 (Action)](https://github.com/marketplace/actions/verifylens) | 0.32.1 | 공개 |
| Cursor 확장 검색 | 0.21.0 | Open VSX에서 복사 대기 |
| [JetBrains 미리 보기 (GitHub)](https://github.com/damun-studio/verifylens/releases/tag/jetbrains-v0.23.1) | 0.23.1 | zip으로 설치 가능 |
| [JetBrains 장터](https://plugins.jetbrains.com/plugin/36281-verifylens) | 0.23.0 | 공개 |

판마다 같은 방법으로 잰 결과: [docs/benchmark.md](docs/benchmark.md)

## VS Code · Cursor 확장 (미리 보기)

같은 엔진이 에디터 안에서, 원래 있던 기능처럼 돌아갑니다. 왼쪽에 요구사항 목록이 열리고, 근거가 된 줄 끝에 설명이 붙습니다(예: `← R2 · 다름 · 6번째 시도에 동작 (요구사항 5회) · 검사는 통과`). 마우스를 올리면 근거 표가 나오고, A ↔ B는 VS Code 기본 비교 화면으로 나란히 봅니다. 확인이 필요한 줄은 문제(Problems) 목록에 올라가고, 커밋하면 스스로 다시 분석합니다. VS Code와 Cursor 3.29에서 확인했습니다(같은 `.vsix`). Cursor에서는 에디터 창에서 쓰세요. 에이전트 창에서는 확장이 읽히지 않습니다. 다른 VS Code 기반 에디터에도 같은 파일이 설치되는 조건이지만 직접 확인하지는 못했습니다.

**설치**

- **VS Code:** 확장 검색에서 **VerifyLens**를 찾아 **설치**를 누릅니다([장터 페이지](https://marketplace.visualstudio.com/items?itemName=damun.verifylens)).
- **Cursor:** 확장 검색에서 **VerifyLens**를 찾아 **설치**를 누릅니다. [Open VSX](https://open-vsx.org/extension/damun/verifylens)에서 받아 옵니다. Open VSX를 쓰는 다른 에디터(VSCodium, Windsurf)에서도 같은 방법으로 찾을 수 있을 것으로 보지만, 직접 확인하지는 않았습니다.
- **파일로 넣기:** [최신 Release](https://github.com/damun-studio/verifylens/releases/latest)에서 `.vsix`를 받아 **확장 → ⋯ → VSIX에서 설치…**로 넣습니다.

왼쪽 VerifyLens 아이콘을 누르고 **샘플로 해 보기**를 누르세요. 화면 글은 VS Code 화면 언어를 따릅니다. VS Code를 영어로 쓰면 영어(**Try the sample**)로 나오고, 설정 `verifylens.language`를 `ko`로 두면 언제나 한국어로 나옵니다. `.vsix`를 직접 만들려면:

```bash
cd vscode
npm install
npm run package     # verifylens-<버전>.vsix 를 만듭니다
```

자세한 내용은 [vscode/README.md](vscode/README.md)에 있습니다.

## JetBrains IDE 플러그인 (미리 보기)

IntelliJ IDEA · WebStorm 같은 JetBrains IDE용입니다. VS Code 확장과 같은 엔진을 그대로 돌리므로 판정이 같습니다. 왼쪽 **VerifyLens** 도구 창에 한 줄 요약과 요구사항별 상태 · 근거 줄이 나오고(누르면 그 줄로 이동), 근거 줄에는 줄 번호 옆 아이콘과 줄 끝 설명이 붙습니다. **내 변경 확인**은 커밋 전 변경까지 기준 브랜치와 비교하고, 파일이 저장되면 스스로 다시 확인합니다. **샘플로 해 보기**도 있습니다. 화면 글은 IDE 화면 언어를 따라 한국어 · 영어로 나옵니다.

- **필요한 것:** 2026.1 이상의 JetBrains IDE, 이 PC의 **Node.js 18 이상**(엔진을 Node로 돌립니다. 없으면 무엇을 설치할지 알려 줍니다), git.
- **설치:** IDE의 **Settings → Plugins → Marketplace**에서 **VerifyLens**를 찾아 **Install**을 누릅니다([장터 페이지](https://plugins.jetbrains.com/plugin/36281-verifylens), 장터 판은 0.23.0 — IDE 안 약한 검사 · 파이썬 검사 파일도). 가장 새 미리 보기 0.23.1(VS Code 0.32.1 엔진 — 요구사항 네 가지를 더 잘 읽음)은 GitHub 에 먼저 올라갑니다: [JetBrains 미리 보기 Release](https://github.com/damun-studio/verifylens/releases/tag/jetbrains-v0.23.1)에서 `verifylens-jetbrains-0.23.1.zip`을 받아(압축을 풀지 말고) IDE의 **Settings → Plugins → ⚙ → Install Plugin from Disk…**에서 골라도 됩니다. 직접 만들려면 아래처럼 합니다.
- **한계:** 테스트 실행 단추, 요구사항 가져오기, PR 요약 복사, 리포트 화면, 두 브랜치 비교는 아직 없습니다. IntelliJ IDEA 2026.3과 Android Studio 2026.1(같은 IntelliJ 플랫폼)에서 자동 시험과 실제 창(IntelliJ IDEA, 영어 · 한국어)으로 확인했고, WebStorm에서는 아직 직접 돌려 보지 못했습니다.

```bash
cd jetbrains
./gradlew buildPlugin     # build/distributions/verifylens-jetbrains-0.23.1.zip 을 만듭니다
```

빌드에 필요한 것과 확인한 범위는 [jetbrains/README.md](jetbrains/README.md)에 있습니다.

## 내 저장소에 쓰기

설치 없이 한 줄로 됩니다(Node.js 22.18+ 와 git 필요). 저장소의 `.verifylens/requirements.md` 에 요구사항을 적고(`- R1: 연속 5회 실패하면 계정을 잠근다`) 이렇게 돌립니다.

```bash
npx -y github:damun-studio/verifylens ci --worktree
```

작업 폴더(커밋 전 파일 포함)를 `origin/main`(없으면 `main`)과 비교해 요구사항마다 한 줄씩 보여 주고, 「다름」 · 「실패」가 있으면 종료 코드 1 로 끝납니다. 처음 한 번은 GitHub 에서 VerifyLens 를, 코드를 읽는 데 쓰는 TypeScript 와 함께 내려받고, 그 뒤로는 내려받은 것을 다시 씁니다.

**PR 하나를 번호로 (비공개 저장소도).** PR 을 꺼낸 뒤 번호를 줍니다:

```bash
gh pr checkout 123
npx -y github:damun-studio/verifylens ci --pr 123 --run-tests
```

요구사항은 PR 글과 그 PR 이 닫는 이슈에서 뽑습니다. 글만 내 `gh` 로 읽으므로 요구사항 파일이 없어도 됩니다. 코드는 이 PC 의 git 에서 읽고, `--run-tests` 는 여기서 테스트를 돌려(Vitest · Jest · node:test, 또는 `--test-command "…"`) 그 결과를 씁니다. 코드는 PC 밖으로 나가지 않습니다.

**통과한 검사가 정말 그 줄을 지키나? (`--nudge`, 0.32.0 부터, 켤 때만).** `--run-tests` 에 `--nudge` 를 더하면, 요구사항마다 근거 줄을 일부러 한 칸 틀리게 바꾸고(`5` → `6`, `>=` → `>`, 조건 뒤집기, 부르는 문장 하나 지우기) 그 검사를 다시 돌린 뒤 파일을 되돌립니다. 실패하는 검사가 있으면 그 검사가 이 줄을 지키고, 모두 그대로 통과하면 지키는 검사가 없으니 「확인됨」이라 하지 않습니다. 이번 PR 이 바꾼 줄만 바꿔 봅니다(많아야 12번). 소스 파일로 이 PC 에서 돌아가는 검사가 있어야 하며, 해 보지 못하면 그 까닭을 말합니다. 어떻게 쟀는지, 무엇을 틀리는지는 [CHANGELOG](vscode/CHANGELOG.md) 와 [알려진 오판](docs/known-mistakes.md) 에 있습니다.

**약한 검사도 보여 줍니다.** 이번 변경이 더하거나 바꾼 검사 가운데 결과를 확인하지 않는 것(확인 줄 없음 · `expect(true).toBe(true)` · `()` 없는 확인 · 방금 정한 가짜 값을 그대로 확인 · `await` 없는 비동기 확인 · `catch` 안에서만 확인)과 이번 변경이 약하게 만든 것(느슨하게 · 반대로 바꾼 확인, 건너뛰거나 지운 검사)입니다. 아무것도 확인하지 않는 검사로만 이어진 요구사항은 「확인됨」이 되지 않습니다. 규칙으로 찾으며, 변경 전부터 약했던 줄은 적지 않습니다. 파이썬 검사 파일(`test_*.py` · `*_test.py`)도 약한 검사를 봅니다.

이 저장소를 받아 두었으면 같은 명령을 `node src/cli.ts …` 로 돌립니다.

```bash
# 1) PR 설명에서 요구사항 초안을 뽑고 직접 고칩니다
node src/cli.ts extract --pr-body pr.md > requirements.md
#    형식: - R2: 연속 5회 실패하면 계정을 잠근다

# 2) 브랜치 하나, 또는 두 결과를 비교하는 리포트를 만듭니다
node src/cli.ts report --repo ../내저장소 --base main --a feature/x [--b feature/y] \
     --requirements requirements.md [--junit-a a.xml --junit-b b.xml] --out out --open
```

- 요구사항은 한국어나 영어 문장만 적으면 코드와 자동으로 이어집니다(영어는 문장의 낱말로, 한국어는 자주 쓰는 말의 고정 용어집으로, LLM 없음). 엉뚱한 코드에 이어지면 뒤에 `| keywords: 코드에, 나오는, 단어`를 붙여 직접 정하세요(한국어 키워드도 같은 용어집으로 읽습니다). 자동 연결은 검사를 일부러 좁게 잇습니다. 검사 이름이 요구사항의 대부분을 담아야만 인정해서, 검사가 없으면 「미확인」으로 남습니다.
- 검사 결과는 JUnit XML을 읽습니다. 예: `node --test --test-reporter=junit --test-reporter-destination=a.xml`. 검사 결과가 없으면 「미실행」으로 표시합니다.

## CI 에서 쓰기 (GitHub Actions)

PR 이 많아 하나씩 볼 수 없을 때, PR 마다 VerifyLens 를 돌릴 수 있습니다. 「다름」인 요구사항의 근거 줄에 표시를 남기고, 작업 페이지에 요약을 쓰고, 검사를 실패로 끝냅니다. 이 Action 은 [GitHub 마켓플레이스](https://github.com/marketplace/actions/verifylens)에도 올라 있습니다.

```yaml
# .github/workflows/verifylens.yml
name: VerifyLens
on: pull_request
jobs:
  verifylens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0          # 기준 브랜치와 비교하려면 필요합니다
      # 선택: 테스트를 JUnit 결과로 남기면 검사까지 함께 봅니다. 예:
      # - run: npx vitest run --reporter=junit --outputFile=junit.xml
      - uses: damun-studio/verifylens@v0.32.1
        with:
          requirements: .verifylens/requirements.md
          junit: junit.xml        # 결과 파일이 없으면 지웁니다
          fail-on: different,failed   # 엄격하게 하려면 unverified 도 넣습니다
          lang: ko
```

코드는 러너 안에서만 분석하고 밖으로 보내지 않습니다. 같은 검사를 PC 에서는 `npx -y github:damun-studio/verifylens ci --repo . --base origin/main --requirements .verifylens/requirements.md` 로 돌립니다.

## AI 에이전트가 「끝났다」고 하기 전에 검사하기 (훅)

`ci --hook` 은 에이전트가 방금 고친 코드를 커밋하기 전에 검사합니다. 작업 폴더(커밋한 것, 커밋 전 수정, 새 파일)를 `origin/main`과 비교하고, 없으면 `main` · `origin/master` · `master` 중 있는 것과 비교합니다. `--base` 로 정할 수도 있습니다. 커밋 전 코드 변경이 있을 때만 돌기 때문에, 에이전트가 질문에 답만 한 차례는 검사하지 않습니다.

- 요구사항이 **「다름」** 이나 **「실패」** 면 에이전트에게 한 번 고치라고 돌려보냅니다. 요구사항, 이유, 근거 줄과 경계에서 시험할 값(요구사항의 숫자에서 뽑음, 예: 4번째 · 5번째 실패)을 알려 주고, 요구사항 파일을 고치지 말고 사용자에게 물으라고 합니다.
- 한 번 고친 뒤에도 그대로면 에이전트를 다시 막지 않고, 사용자에게 알림만 남깁니다(Claude Code 에서는 훅 오류가 아니라 `systemMessage` 경고로 보입니다).
- **「미확인」** 은 `--fail-on different,failed,unverified` 를 넣을 때만 막습니다.
- 요구사항 파일은 프로젝트의 `.verifylens/requirements.md` 입니다(`--requirements` 로 바꿈). 이 파일이 없는 프로젝트는 건너뛰므로, 훅을 사용자 설정에 넣어도 됩니다.
- `--junit report.xml` 로 테스트 결과를 함께 봅니다. 코드보다 오래된 결과는 쓰지 않습니다.
- **실패했던 검사를 다시 돌렸는지 봅니다.** 실패한 검사 이름을 git 폴더 안(`.git/verifylens-failed-tests.json`, 커밋되지 않음)에 적어 두고, 코드가 바뀐 뒤 새 결과에 그 검사가 없거나 결과가 코드보다 오래됐으면 「다시 돌리지 않음」으로 알립니다. 훅은 그 검사 이름을 짚어 한 번 다시 돌리라고 돌려보내고, 「실패」 요구사항에는 실패한 검사 이름도 함께 적습니다. 통과하면 목록에서 지웁니다. (X 댓글에서 받은 생각: 버그를 고쳤다고 하기 전에 원래 실패하던 단계를 그대로 다시 돌린다)
- **통과하려고 바꾼 검사를 봅니다.** 검사 파일을 기준과 검사 단위로 견줍니다. 요구사항에 이어진 검사의 숫자가 바뀌었거나(`i < 5` → `i < 6`), 기대값이 바뀌었거나, 확인을 느슨하게 · 거꾸로 바꿨거나(`toBe(0)` → `toBeGreaterThanOrEqual(0)`), 확인 줄을 지웠거나, 검사를 지우거나 건너뛰게 했으면, 요구사항이 「확인됨」이어도 훅이 한 번 검사를 요구사항대로 되돌리라고 돌려보냅니다. PR 요약과 검사 줄의 주석에도 같은 말이 나옵니다. (X 에서 여러 사람이 말한 「에이전트가 검사를 고쳐서 초록을 만든다」)

아래 명령에는 Node.js 22.18+ 와 git 만 있으면 됩니다. `npx` 가 처음 한 번 GitHub 에서 VerifyLens 를 내려받고(첫 실행은 1분쯤 걸릴 수 있음) 그 뒤로는 다시 씁니다. 받아 둔 저장소를 쓰려면 `npx -y github:damun-studio/verifylens` 를 `node --no-warnings /path/to/verifylens/src/cli.ts` 로 바꿉니다.

**Claude Code** — 프로젝트의 `.claude/settings.json`. Claude 는 이 말을 「멈추지 말고 계속할 이유」로 받습니다(`"decision": "block"`).

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          { "type": "command", "command": "npx -y github:damun-studio/verifylens ci --hook claude", "timeout": 120 }
        ]
      }
    ]
  }
}
```

**Cursor** — 프로젝트의 `.cursor/hooks.json`. Cursor 는 이 말을 에이전트에게 다음 메시지로 보냅니다(`followup_message`).

```json
{
  "version": 1,
  "hooks": {
    "stop": [
      { "command": "npx -y github:damun-studio/verifylens ci --hook cursor" }
    ]
  }
}
```

**git pre-commit** — `.git/hooks/pre-commit` (실행 권한을 줍니다). 「다름」 · 「실패」가 있으면 커밋을 멈춥니다. `--worktree` 는 스테이징하지 않은 변경도 봅니다. `git commit --no-verify` 로 건너뜁니다.

```sh
#!/bin/sh
npx -y github:damun-studio/verifylens ci --worktree
```

Windows 에서 각 도구가 주는 훅 입력을 명령에 그대로 넣어 시험했습니다(`vscode/test/ci.test.ts`). 공개된 `npx` 명령도 Claude Code 가 Stop 훅을 돌리는 방식 그대로 돌려 봤습니다. npm 캐시가 빈 첫 실행은 30초(위 제한은 120초), 그 뒤로는 8~9초였습니다. 에이전트가 직접 짜고 → 막히고 → 고치는 실제 세션 기록은 아직 없습니다.

## 리포트 읽는 법

| 표시 | 뜻 |
|---|---|
| ✅ 확인됨 | 모든 결과에서 구현 근거를 찾았고 연결된 검사가 모두 통과 |
| ⚠️ 다름 | 결과 간 조건이 다르거나, 요구사항의 숫자와 코드의 경계가 맞지 않거나, 한쪽만 검사가 실패 |
| ❌ 실패 | 연결된 검사가 실패 |
| ❔ 미확인 | 구현 근거가 약하거나 연결된 검사가 없음 |

화면은 위에서 아래로 읽습니다. 요구사항별 상태 표 → 한 줄 결론 → 근거 사슬 → 코드 비교 · 검사 결과 → 시도 횟수별 동작 시점 · 흐름 지도 순입니다. 주소 끝에 `#R2`를 붙이면 해당 요구사항이 바로 열립니다.

## 한계

[![틀린 경고 발견 → 규칙 수정 → 공개 기록](docs/feedback-loop.ko.png)](docs/known-mistakes.md#한국어)

지금까지 찾은 틀린 판정과 고친 판, 아직 못 읽는 것: [docs/known-mistakes.md](docs/known-mistakes.md#한국어).


- **TypeScript · JavaScript만** 분석합니다.
- 요구사항 ↔ 코드 연결은 단어 · 숫자 겹침, 거부 문장 ↔ `throw/return` 같은 **규칙**입니다. 틀릴 수 있으니 리포트의 「이 코드를 고른 이유」를 보고 확인해 주세요.
- 숫자 규칙은 문장(`8자 이상`, `14세 미만`, `최대 20개`, `50,000원`, `5만 원`, `30분`)에서 읽어, 비교식 · 상수(다른 파일에서 가져온 것 포함) · 반복 횟수 · `.min(8)` 같은 스키마 · `windowMs` 같은 설정값과 맞춰 봅니다. 문장이나 코드만으로 경계가 정해지지 않으면(`7일이 지나면`과 `days >= 7`, `process.env`에서 읽는 한도) 「미확인」으로 남깁니다. 그 조건이 실제 실행 경로에 있는지까지 증명하지는 않으며, 다른 논리 오류는 연결된 검사가 실패해야 보입니다.
- 에디터에서는 코드보다 오래된 테스트 결과를 믿지 않고 버립니다. 테스트를 다시 돌리면 반영됩니다.
- 흐름 지도는 함수 안의 `if` 중심으로 단순화했고, 반복문 · `switch` · `try`는 한 단계로 묶습니다.
- `hooks[event]()` 같은 동적 호출은 따라가지 않고 「해석하지 못한 호출」로 알려 줍니다.
- PR 은 GitHub Action 으로, AI 에이전트는 훅으로 검사합니다. 계정이나 서비스 서버는 없고, 모두 내 PC 나 CI 러너에서 돕니다.

## 구성

```
src/cli.ts          명령줄 (demo · extract · report · ci · check)
src/analyze.ts      TypeScript AST 분석: 조건, 경계값, 동적 호출, 흐름 그래프
src/engine.ts       요구사항 ↔ 근거 연결, 검사 연결, 결과 비교, 상태 판정
src/requirements.ts 요구사항 읽기, PR 설명에서 초안 추출
src/tests.ts        JUnit XML 읽기
src/git.ts          git diff · git show (로컬 git만 사용)
src/output.ts       report.html · summary.md 생성
src/concept.ts      concept.html 생성 (demo에서만)
src/demo.ts         샘플 저장소 만들기 + 테스트 실행
samples/            데모에 쓰는 로그인 잠금 가상 사례
```

## 의견 주기

이번 공개는 개발자가 AI 결과물을 실제로 어떻게 검증하는지 배우려고 합니다. 특히 듣고 싶은 것은 다음과 같습니다.

- 이 화면이 작업 흐름 중 어디에 있으면 좋겠나요? (에디터, PR, 터미널, AI 에이전트)
- 리포트에서 무엇을 제일 먼저 봤고, 무엇이 빠졌나요?
- 요구사항을 엉뚱한 코드에 연결했나요? 무엇에 연결됐고 무엇에 연결됐어야 했는지 알려 주세요.

이슈를 열 때 **Feedback** 템플릿을 골라 주세요. 회사 코드는 붙이지 말고, 설명이나 작은 예시면 충분합니다.

새 소식과 우리가 찾은 틀린 판정 이야기는 X 에 올립니다: [@the_100_9](https://x.com/the_100_9).

## 라이선스

[MIT](LICENSE) © 2026 DAMUN
