package asia.damun.verifylens

import com.intellij.ide.trustedProjects.TrustedProjects
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.io.FileUtil
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.VirtualFileManager
import com.intellij.openapi.vfs.newvfs.BulkFileListener
import com.intellij.openapi.vfs.newvfs.events.VFileEvent
import com.intellij.util.Alarm
import com.intellij.util.messages.Topic
import java.nio.file.Path
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** 결과나 진행 상태가 바뀌면 화면 스레드에서 불린다. */
interface VerifyLensListener {
    fun changed()

    companion object {
        @JvmField
        val TOPIC: Topic<VerifyLensListener> = Topic.create("VerifyLens result", VerifyLensListener::class.java)
    }
}

/** 프로젝트 하나의 VerifyLens 상태: 마지막 결과, 다시 확인, 에디터 표시. */
@Service(Service.Level.PROJECT)
class VerifyLensService(private val project: Project) : Disposable {
    enum class Job { CHECK, DEMO }

    @Volatile
    var result: EngineResult? = null
        private set

    @Volatile
    var lastJob: Job? = null
        private set

    @Volatile
    var busy = false
        private set

    /** 마지막으로 직접 실행한 확인이 실패했을 때의 까닭. 성공하면 지운다. */
    @Volatile
    var lastProblem: String? = null
        private set

    val markers = Markers(project)

    private val running = AtomicBoolean(false)
    private val pending = AtomicReference<Job?>(null)
    private val alarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, this)

    init {
        // 파일이 저장되거나(자동 저장 포함) 에디터 밖에서 바뀌면 다시 확인한다.
        ApplicationManager.getApplication().messageBus.connect(this).subscribe(VirtualFileManager.VFS_CHANGES, object : BulkFileListener {
            override fun after(events: List<VFileEvent>) = onFilesChanged(events)
        })
    }

    /** 확인을 시작한다. silent 는 저장 뒤 스스로 다시 볼 때: 알림을 띄우지 않고, 실패하면 이전 결과를 그대로 둔다. */
    fun start(job: Job, silent: Boolean = false) {
        if (project.isDisposed) return
        if (job == Job.CHECK && !silent && !TrustedProjects.isProjectTrusted(project)) {
            problem(
                I18n.t(
                    "이 프로젝트는 아직 신뢰하지 않은 상태(안전 모드)입니다. 내 변경을 확인하려면 프로젝트를 신뢰해야 합니다. 샘플은 지금도 해 볼 수 있습니다.",
                    "This project is not trusted yet (safe mode). Checking your changes needs a trusted project. The sample works as it is.",
                ),
            )
            return
        }
        val node = NodeLocator.find(project)
        if (node == null) {
            if (!silent) {
                lastProblem = noNode()
                Notify.noNode(project)
                publish()
            }
            return
        }
        if (!running.compareAndSet(false, true)) {
            pending.set(job) // 지금 도는 확인이 끝나면 한 번 더 본다
            return
        }
        busy = true
        publish()
        if (silent) {
            ApplicationManager.getApplication().executeOnPooledThread {
                val r = compute(job, node)
                ApplicationManager.getApplication().invokeLater({ finish(job, r, true) }, project.disposed)
            }
            return
        }
        val title = if (job == Job.DEMO) I18n.t("VerifyLens: 샘플(로그인 잠금 가상 사례) 분석", "VerifyLens: analyzing the sample (a made-up login-lockout case)")
        else I18n.t("VerifyLens: 내 변경 확인", "VerifyLens: checking my changes")
        object : Task.Backgroundable(project, title, false) {
            private var r: EngineResult? = null

            override fun run(indicator: ProgressIndicator) {
                indicator.isIndeterminate = true
                r = compute(job, node)
            }

            override fun onFinished() = finish(job, r ?: EngineResult.failure("engine-failed", I18n.t("분석이 중단되었습니다.", "The analysis was interrupted.")), false)
        }.queue()
    }

    /** 마지막에 한 것을 다시 한다. 아직 아무것도 안 했으면 내 변경을 확인한다. silent 는 알림 없이(화면 언어를 바꿨을 때). */
    fun rerun(silent: Boolean = false) = start(lastJob ?: Job.CHECK, silent)

    /** 결과는 그대로 두고 화면만 다시 그린다 (화면 언어를 바꿨을 때). */
    fun refreshView() = publish()

    private fun compute(job: Job, node: String): EngineResult = when (job) {
        Job.CHECK -> {
            val dir = project.basePath
            if (dir == null) EngineResult.failure("no-repo", I18n.t("열린 프로젝트의 폴더를 알 수 없습니다.", "The folder of the open project is unknown.")) else Engine.run(node, "check", "--repo", dir)
        }
        Job.DEMO -> {
            val samples = Engine.samples()
            if (samples == null) EngineResult.failure("no-engine", I18n.t("샘플 파일을 찾지 못했습니다. 플러그인을 다시 설치해 주세요.", "The sample files were not found. Please reinstall the plugin."))
            else Engine.run(node, "demo", "--samples", samples.toString())
        }
    }

    private fun finish(job: Job, r: EngineResult, silent: Boolean) {
        running.set(false)
        busy = false
        if (project.isDisposed) return
        if (r.ok) {
            result = r
            lastJob = job
            lastProblem = null
            markers.apply(r)
            if (!silent) {
                if (r.noRequirements) {
                    // 요구사항 파일이 없어 약한 검사만 봤다 (0.23.0): 알리고, 요구사항 파일을 만들 수 있게 한다
                    Notify.info(project, r.notes.joinToString(" "), I18n.t("요구사항 파일 만들기", "Create requirements file") to { createRequirements() })
                } else {
                    for (n in r.notes) Notify.warn(project, n)
                }
                r.demoHeadline?.let { Notify.info(project, it) }
            }
        } else if (silent) {
            // 저장 도중처럼 잠깐 읽을 수 없는 상태일 수 있다. 기록만 하고 이전 결과를 둔다.
            LOG.info("VerifyLens re-check failed: ${r.code} ${r.error}")
        } else if (r.code == "no-requirements") {
            lastProblem = "${r.error} " + I18n.t("이번 작업의 요구사항을 한 줄씩 적어 두면, 코드의 근거 줄과 이어서 확인합니다.", "Write the requirements of this change one per line, and each one is checked against the line of code that decides it.")
            Notify.warn(project, lastProblem!!, I18n.t("요구사항 파일 만들기", "Create requirements file") to { createRequirements() })
        } else {
            lastProblem = r.error ?: I18n.t("분석에 실패했습니다.", "The analysis failed.")
            Notify.error(project, lastProblem!!)
        }
        publish()
        pending.getAndSet(null)?.let { start(it, silent = true) }
    }

    private fun problem(text: String) {
        lastProblem = text
        Notify.warn(project, text)
        publish()
    }

    /** 요구사항 파일(.verifylens/requirements.md)을 예시와 함께 만들고 연다. 이미 있으면 열기만 한다. */
    fun createRequirements() {
        val dir = project.basePath ?: return
        val node = NodeLocator.find(project) ?: return Notify.noNode(project)
        ApplicationManager.getApplication().executeOnPooledThread {
            val r = Engine.run(node, "init-requirements", "--repo", dir)
            val file = r.requirements?.takeIf { r.ok }?.let { LocalFileSystem.getInstance().refreshAndFindFileByNioFile(Path.of(it)) }
            ApplicationManager.getApplication().invokeLater({
                if (file != null) {
                    OpenFileDescriptor(project, file).navigate(true)
                    Notify.info(project, I18n.t("요구사항을 한 줄씩 적은 뒤 「내 변경 확인」을 누르세요. 적혀 있는 두 줄은 예시입니다.", "Write the requirements one per line, then click \"Check my changes\". The two lines in the file are examples."))
                } else {
                    Notify.error(project, r.error ?: I18n.t("요구사항 파일을 만들지 못했습니다.", "Could not create the requirements file."))
                }
            }, project.disposed)
        }
    }

    /** 근거가 된 파일의 그 줄을 연다. */
    fun open(setKey: String, file: String, line: Int) {
        val r = result ?: return
        val vf = markers.fileFor(r, setKey, file) ?: return Notify.warn(project, I18n.t("파일을 찾지 못했습니다: ", "File not found: ") + file)
        OpenFileDescriptor(project, vf, maxOf(0, line - 1), 0).navigate(true)
    }

    private fun onFilesChanged(events: List<VFileEvent>) {
        val r = result ?: return
        if (lastJob != Job.CHECK || r.kind != "repo" || alarm.isDisposed) return
        val repo = FileUtil.toSystemIndependentName(r.repo).trimEnd('/')
        val watch = r.watch.map { FileUtil.toSystemIndependentName(it) }
        if (events.none { relevant(it.path, repo, watch) }) return
        alarm.cancelAllRequests()
        alarm.addRequest({ start(Job.CHECK, silent = true) }, RECHECK_DELAY_MS)
    }

    private fun relevant(path: String, repo: String, watch: List<String>): Boolean {
        if (watch.any { FileUtil.pathsEqual(it, path) }) return true
        if (!FileUtil.isAncestor(repo, path, true)) return false
        val rel = path.substring(repo.length).trimStart('/')
        // 커밋 · 브랜치 이동
        if (rel.startsWith(".git/")) return rel == ".git/HEAD" || rel.startsWith(".git/refs/heads/")
        if (rel.startsWith("node_modules/") || rel.contains("/node_modules/")) return false
        return CODE_FILE.containsMatchIn(rel)
    }

    private fun publish() {
        val app = ApplicationManager.getApplication()
        val fire = Runnable { if (!project.isDisposed) project.messageBus.syncPublisher(VerifyLensListener.TOPIC).changed() }
        if (app.isDispatchThread) fire.run() else app.invokeLater(fire, project.disposed)
    }

    override fun dispose() = markers.clear()

    companion object {
        private val LOG = Logger.getInstance(VerifyLensService::class.java)
        // 파이썬 검사 파일도 약한 검사로 읽으므로(0.23.0) 저장하면 다시 본다
        private val CODE_FILE = Regex("""\.(ts|tsx|js|jsx|mts|cts|mjs|cjs|py)$""")
        private const val RECHECK_DELAY_MS = 800
        fun noNode(): String = I18n.t(
            "Node.js 를 찾지 못했습니다. VerifyLens 는 분석 엔진을 이 PC 의 Node.js 로 돌립니다. " +
                "nodejs.org 에서 Node.js(LTS, 18 이상)를 설치한 뒤 IDE 를 다시 시작하거나, 이미 설치돼 있다면 node 실행 파일의 위치를 알려 주세요.",
            "Node.js was not found. VerifyLens runs its analysis engine with the Node.js on this machine. " +
                "Install Node.js (LTS, 18 or newer) from nodejs.org and restart the IDE, or, if it is already installed, tell VerifyLens where the node executable is.",
        )

        fun getInstance(project: Project): VerifyLensService = project.getService(VerifyLensService::class.java)
    }
}
