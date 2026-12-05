package asia.damun.verifylens

// 엔진(engine/main.ts)이 내는 JSON 의 모양. rows 는 vscode/src/model.ts 의 treeModel, lenses 는 allLenses 와 같다.
// Gson 이 인자 없는 생성자로 만들고 값을 채우므로, 모든 필드에 기본값을 둔다.

class EvidenceRow {
    var setKey = "A"
    var label = ""
    var file: String? = null
    var line: Int? = null
    var detail = ""
    var tooltip = ""
}

class ReqRow {
    var id = ""
    var text = ""

    /** 확인됨 · 다름 · 실패 · 미확인 */
    var overall = ""
    var reason = ""
    var summary = ""
    var children: List<EvidenceRow> = emptyList()
}

/** 근거가 된 코드 줄 하나에 붙일 표시 */
class Lens {
    var setKey = "A"
    var file = ""
    var line = 0
    var endLine = 0
    var reqId = ""
    var reqText = ""
    var overall = ""
    var severity = ""
    var head = ""
    var note = ""
    var title = ""

    /** 약한 검사의 줄이면 true (엔진이 아니라 플러그인이 만든 표시, 0.23.0) */
    var weak = false
}

/**
 * 이번 변경의 약한 검사 하나 (0.23.0): 결과를 확인하지 않는 검사(cantFail)와 이번 변경에서 약해진 검사.
 * 요구사항에 이어졌든 아니든 온다. JS · TS 와 파이썬(pytest · unittest) 검사 파일.
 */
class WeakTest {
    var setKey = "A"
    var file = ""
    var line = 0

    /** no-check · constant · mock-typo · loosened … (src/weaktests.ts 의 WeakKind) */
    var kind = ""

    /** 결과를 확인하지 않아 실패할 수 없는 꼴인가 (아니면 이번 변경에서 약해진 것) */
    var cantFail = false
    var label = ""
    var why = ""

    /** 검사 이름 (describe 이름까지). 파일 전체에 걸린 것이면 빈 글 */
    var name = ""

    /** 지운 검사: 줄 번호는 기준 커밋의 것이라 눌러서 갈 곳이 없다 */
    var removed = false
}

class SetInfo {
    var key = ""
    var label = ""
    var ref = ""
    var sha = ""
    var wip: String? = null

    /** 지금 작업 폴더에 있는 결과인가. 아니면(샘플의 A · B) files 에 내용이 실려 온다. */
    var onDisk = false
    var files: Map<String, String> = emptyMap()
}

/** 이번 변경에서 바꾸거나 지우거나 건너뛰게 한 검사 하나 (요구사항에 이어진 것) */
class ChangedTest {
    var setKey = "A"
    var file = ""
    var line = 0

    /** 지운 검사면 줄 번호는 기준 커밋의 것이다 */
    var removed = false

    /** 「"검사 이름" (파일:줄) — 이번 변경에서 검사가 바뀜: 5 → 6」 */
    var text = ""
}

/** 근거 사슬의 한 칸: 요구사항 · 코드 · 검사 · 동작(판정) */
class ChainStep {
    /** req | code | test | act */
    var kind = ""
    var title = ""
    var text = ""

    /** ok | diff | fail | miss | plain (칸의 색. 리포트와 같은 규칙으로 엔진이 정한다) */
    var tone = "plain"

    /** 요구사항 칸에만: 문장에서 엔진이 읽은 조각 (숫자와 방향 · 규칙 종류 · 상태 · 찾는 낱말). 「읽은 것」 칩으로 그린다. */
    var pieces: List<String> = emptyList()

    /** 검사 칸: 통과했지만 이번 변경에서 바뀐 검사 */
    var changed = false
}

/** 한 코드(샘플은 A · B 둘, 내 변경 확인은 하나)의 근거 사슬 */
class ChainLane {
    var setKey = "A"
    var label = ""
    var steps: List<ChainStep> = emptyList()
}

class DotRow {
    var key = "A"
    var at = 0
}

/** 점 그림의 자료: 요구사항은 required 번째, 코드는 at 번째에 동작한다 */
class AttemptDots {
    var max = 0
    var required = 0
    var rows: List<DotRow> = emptyList()
}

class EngineResult {
    var ok = false
    var protocol = 0
    var code: String? = null
    var error: String? = null

    /** demo | repo */
    var kind = ""
    var repo = ""
    var base = ""
    var workingRef: String? = null
    var headline = ""
    var context = ""
    var status = ""
    var counts: Map<String, Int> = emptyMap()
    var attention = 0
    var notes: List<String> = emptyList()
    var demoHeadline: String? = null
    var sets: List<SetInfo> = emptyList()
    var rows: List<ReqRow> = emptyList()
    var lenses: List<Lens> = emptyList()

    /** 요구사항별 「몇 번째 시도에 동작하는가」 그림 (글자로 그린 줄들) */
    var strips: Map<String, List<String>> = emptyMap()

    /** 요구사항별로, 이번 변경에서 바뀐 검사. 판정은 그대로 두고 그 옆에 알린다 (검사를 고쳐서 통과시킨 경우를 보이려는 것). */
    var changedTests: Map<String, List<ChangedTest>> = emptyMap()

    /** 요구사항별 근거 사슬 (요구사항 → 코드 줄 → 검사 → 동작) */
    var chains: Map<String, List<ChainLane>> = emptyMap()

    /** 요구사항별 점 그림 (계산할 수 있을 때만) */
    var dots: Map<String, AttemptDots> = emptyMap()

    /** 이번 변경의 약한 검사 (0.23.0) */
    var weakTests: List<WeakTest> = emptyList()

    /** 요구사항 파일이 없어 약한 검사만 본 결과인가 (kind = weak) */
    var noRequirements = false
    var requirements: String? = null

    /** 바뀌면 다시 확인할 파일들 (요구사항 파일 · 테스트 결과 후보) */
    var watch: List<String> = emptyList()
    var created = false

    companion object {
        fun failure(code: String, message: String) = EngineResult().apply {
            this.code = code
            this.error = message
        }
    }
}
