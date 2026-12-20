package app.lode.mobile

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.Keep
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

class SyncJob : JobService() {
  companion object {
    private const val jobId = 0x4c4f4445
    private val requested = AtomicLong()

    fun schedule(context: Context) {
      val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
      requested.incrementAndGet()
      if (scheduler.getPendingJob(jobId) != null) return
      scheduler.schedule(JobInfo.Builder(jobId, ComponentName(context, SyncJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setMinimumLatency(15_000)
        .setBackoffCriteria(15 * 60_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
        .setPersisted(true)
        .build())
    }
  }

  private var current: SyncRun? = null
  private val main = Handler(Looper.getMainLooper())

  override fun onStartJob(params: JobParameters): Boolean {
    val run = SyncRun(applicationContext)
    current = run
    val startRequest = requested.get()
    thread(name = "lode-sync-job") {
      val retry = try {
        System.loadLibrary("lode_lib")
        run.runNative()
      } catch (_: LinkageError) { false }
      main.post {
        if (current === run) {
          current = null
          jobFinished(params, retry || startRequest != requested.get())
        }
      }
    }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    current?.running?.set(false)
    current = null
    return true
  }
}

@Keep
class SyncRun(private val context: Context) {
  val running = AtomicBoolean(true)

  fun active() = running.get()
  fun directory(): String = context.noBackupFilesDir.absolutePath
  fun read(name: String): String? = CredentialStorage.read(context, name)
  fun write(name: String, value: String?) = CredentialStorage.write(context, name, value)
  external fun runNative(): Boolean
}
