package dev.happiest.prototype

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import java.io.File

// No Activity, WebView, credentials in job extras, wake lock or foreground notification.
class WorkspaceSyncJob : JobService() {
    companion object {
        private const val PERIODIC = 32001
        private const val RECONNECT = 32002
        private val main = Handler(Looper.getMainLooper())
        @Volatile private var visible = false
        @Volatile private var enabled = true
        private var callback: ConnectivityManager.NetworkCallback? = null
        private var tick: Runnable? = null

        // Handler delays use uptime. This path never wakes a sleeping phone.
        private fun stopResident() {
            tick?.let { main.removeCallbacks(it) }
            tick = null
            WorkspacePull.cancel()
        }

        private fun checkSoon(app: Context) {
            tick?.let { main.removeCallbacks(it) }
            if (visible || callback == null) return
            val network = app.getSystemService(ConnectivityManager::class.java)
            val check = object : Runnable {
                override fun run() {
                    if (visible || tick !== this || !enabled || !paired(app)) return
                    if (network.activeNetwork == null) return
                    val started = WorkspacePull.start(app) { success ->
                        if (tick === this) {
                            // A pending system job already provides retries while the Mac is offline.
                            if (success) scheduler(app).cancel(RECONNECT)
                            main.postDelayed(this, if (success) 120_000L else 300_000L)
                        }
                    }
                    if (!started) main.postDelayed(this, 120_000L)
                }
            }
            tick = check
            main.postDelayed(check, 1000)
        }

        private fun paired(context: Context) = File(context.dataDir, "lan-phone.json").isFile
        private fun scheduler(context: Context) = context.getSystemService(JobScheduler::class.java)
        private fun job(context: Context, id: Int) =
            JobInfo.Builder(id, ComponentName(context, WorkspaceSyncJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)

        private fun reconnect(context: Context) {
            if (visible || !enabled || !paired(context)) return
            checkSoon(context.applicationContext)
            // The job survives process reclamation between the network event and the pull.
            scheduler(context).schedule(job(context, RECONNECT)
                .setMinimumLatency(15_000)
                .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .build())
        }

        fun configure(context: Context, requested: Boolean? = null): Boolean {
            val app = context.applicationContext
            val prefs = app.getSharedPreferences("workspace-sync", Context.MODE_PRIVATE)
            if (requested != null) prefs.edit().putBoolean("enabled", requested).apply()
            enabled = prefs.getBoolean("enabled", true)
            val jobs = scheduler(app)
            val network = app.getSystemService(ConnectivityManager::class.java)
            if (!enabled || !paired(app)) {
                stopResident()
                jobs.cancel(PERIODIC)
                jobs.cancel(RECONNECT)
                callback?.let { network.unregisterNetworkCallback(it) }
                callback = null
                return enabled
            }
            if (jobs.getPendingJob(PERIODIC) == null) {
                check(jobs.schedule(job(app, PERIODIC).setPersisted(true)
                    .setPeriodic(15 * 60_000L).build()) == JobScheduler.RESULT_SUCCESS)
            }
            if (callback == null) {
                val listener = object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: Network) {
                        main.post { reconnect(app) }
                    }
                }
                network.registerDefaultNetworkCallback(listener)
                callback = listener
            }
            return enabled
        }

        fun visibility(context: Context, foreground: Boolean) {
            visible = foreground
            if (foreground) {
                stopResident()
                scheduler(context).cancel(RECONNECT)
            } else reconnect(context)
        }
    }

    private var current: JobParameters? = null

    override fun onStartJob(params: JobParameters): Boolean {
        if (visible || current != null || !paired(this)) return false
        if (!getSharedPreferences("workspace-sync", MODE_PRIVATE).getBoolean("enabled", true)) return false
        if (!WorkspacePull.start(applicationContext) { success ->
            if (current === params) {
                current = null
                jobFinished(params, !success && !visible && enabled && params.jobId == RECONNECT)
            }
        }) return false
        current = params
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        if (current?.jobId == params.jobId) {
            WorkspacePull.cancel()
            current = null
        }
        return !visible && enabled && params.jobId == RECONNECT
    }
}

// Both entry points run in the same process and share one worker. Rust checks
// its identity again before writing results, including after a rapid resume.
private object WorkspacePull {
    @Volatile private var worker: Thread? = null
    private external fun syncOnce(directory: String): Boolean
    fun isActive() = worker === Thread.currentThread()

    fun cancel() { worker = null }

    fun start(context: Context, done: (Boolean) -> Unit): Boolean {
        if (worker != null) return false
        val thread = Thread({
            val success = runCatching {
                System.loadLibrary("happiest_lib")
                isActive() && syncOnce(context.dataDir.absolutePath)
            }.getOrDefault(false)
            val finished = Thread.currentThread()
            Handler(Looper.getMainLooper()).post {
                val active = worker === finished
                if (active) worker = null
                done(active && success)
            }
        }, "Happiest workspace sync")
        worker = thread
        thread.start()
        return true
    }
}
