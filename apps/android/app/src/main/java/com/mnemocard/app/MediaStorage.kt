package com.mnemocard.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.util.LruCache
import android.webkit.MimeTypeMap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import com.google.firebase.storage.StorageReference
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

/**
 * Uploads card images and audio to Firebase Storage under `users/{uid}/media/slot-{0..29}`,
 * matching `storage.rules` and the web/iOS apps.
 */
object MediaStorage {
    private const val MAX_IMAGE_BYTES = 2 * 1024 * 1024
    private const val MAX_AUDIO_BYTES = 3 * 1024 * 1024
    private const val MAX_MEDIA_SLOTS = 30
    private const val MAX_IMAGE_DIMENSION = 1280
    private const val JPEG_QUALITY = 85

    private fun authenticatedUid(context: Context): String {
        if (FirebaseApp.getApps(context.applicationContext).isEmpty()) {
            throw IllegalStateException("Cloud storage isn't configured in this build.")
        }
        val user = FirebaseAuth.getInstance().currentUser
        if (user == null || user.isAnonymous) {
            throw IllegalStateException("Sign in on Profile to upload images or audio.")
        }
        return user.uid
    }

    private suspend fun nextFreeSlotRef(uid: String): StorageReference {
        val folder = FirebaseStorage.getInstance().reference.child("users/$uid/media")
        val listing = folder.listAll().await()
        val used = listing.items.mapTo(HashSet()) { it.name }
        for (i in 0 until MAX_MEDIA_SLOTS) {
            val name = "slot-$i"
            if (name !in used) return folder.child(name)
        }
        throw IllegalStateException("You've reached the 30 media file limit.")
    }

    suspend fun uploadImage(context: Context, uri: Uri): String = withContext(Dispatchers.IO) {
        val uid = authenticatedUid(context)
        val rawBytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalArgumentException("Couldn't read that image.")
        val payload = prepareJpeg(rawBytes) ?: rawBytes
        if (payload.size > MAX_IMAGE_BYTES) {
            throw IllegalArgumentException("Image must be 2 MB or smaller.")
        }

        val ref = nextFreeSlotRef(uid)
        val metadata = StorageMetadata.Builder()
            .setContentType("image/jpeg")
            .setCacheControl("public, max-age=31536000, immutable")
            .build()
        ref.putBytes(payload, metadata).await()
        ref.downloadUrl.await().toString()
    }

    suspend fun uploadAudio(context: Context, uri: Uri): String = withContext(Dispatchers.IO) {
        val uid = authenticatedUid(context)
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalArgumentException("Couldn't read that audio file.")
        if (bytes.size > MAX_AUDIO_BYTES) {
            throw IllegalArgumentException("Audio must be 3 MB or smaller.")
        }

        val mime = context.contentResolver.getType(uri)?.takeIf { it.startsWith("audio/") } ?: "audio/mp4"
        uploadAudioBytes(uid, bytes, mime)
    }

    suspend fun uploadAudioFile(
        context: Context,
        file: File,
        mimeType: String = "audio/mp4",
    ): String = withContext(Dispatchers.IO) {
        val uid = authenticatedUid(context)
        val bytes = file.readBytes()
        if (bytes.size > MAX_AUDIO_BYTES) {
            throw IllegalArgumentException("Audio must be 3 MB or smaller.")
        }
        uploadAudioBytes(uid, bytes, mimeType)
    }

    private suspend fun uploadAudioBytes(uid: String, bytes: ByteArray, mime: String): String {
        val ref = nextFreeSlotRef(uid)
        val metadata = StorageMetadata.Builder()
            .setContentType(mime)
            .setCacheControl("public, max-age=31536000, immutable")
            .build()
        ref.putBytes(bytes, metadata).await()
        return ref.downloadUrl.await().toString()
    }

    /** Best-effort deletes a Storage object uploaded during the current editing session. */
    suspend fun deleteIfOwned(context: Context, url: String) = withContext(Dispatchers.IO) {
        if (FirebaseApp.getApps(context.applicationContext).isEmpty()) return@withContext
        val user = FirebaseAuth.getInstance().currentUser ?: return@withContext
        if (user.isAnonymous || !url.contains("firebasestorage.googleapis.com")) return@withContext
        val encodedPrefix = URLEncoder.encode("users/${user.uid}/media/", "UTF-8")
        if (!url.contains(encodedPrefix)) return@withContext
        runCatching { FirebaseStorage.getInstance().getReferenceFromUrl(url).delete().await() }
    }

    private fun prepareJpeg(rawBytes: ByteArray): ByteArray? {
        val bitmap = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size) ?: return null
        val longest = max(bitmap.width, bitmap.height)
        val scaled = if (longest > MAX_IMAGE_DIMENSION) {
            val ratio = MAX_IMAGE_DIMENSION.toFloat() / longest
            val targetW = max(1, (bitmap.width * ratio).roundToInt())
            val targetH = max(1, (bitmap.height * ratio).roundToInt())
            Bitmap.createScaledBitmap(bitmap, targetW, targetH, true).also {
                if (it !== bitmap) bitmap.recycle()
            }
        } else {
            bitmap
        }
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
        scaled.recycle()
        return out.toByteArray()
    }
}

/** Records short AAC `.m4a` clips to the app cache directory. */
class VoiceRecorder(private val context: Context) {
    private var recorder: MediaRecorder? = null
    private var outputFile: File? = null

    fun start(): File {
        stop(discard = true)
        val file = File(context.cacheDir, "mnemocard-${UUID.randomUUID()}.m4a")
        val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(context)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }
        rec.setAudioSource(MediaRecorder.AudioSource.MIC)
        rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        rec.setAudioEncodingBitRate(96_000)
        rec.setAudioSamplingRate(44_100)
        rec.setOutputFile(file.absolutePath)
        rec.prepare()
        rec.start()
        recorder = rec
        outputFile = file
        return file
    }

    fun stop(discard: Boolean = false): File? {
        val rec = recorder
        recorder = null
        val file = outputFile
        outputFile = null
        if (rec != null) {
            runCatching { rec.stop() }
            runCatching { rec.release() }
        }
        if (discard) {
            file?.delete()
            return null
        }
        return file
    }
}

private object ImageMemoryCache {
    private val cache = LruCache<String, ImageBitmap>(32)
    fun get(url: String): ImageBitmap? = cache.get(url)
    fun put(url: String, bitmap: ImageBitmap) {
        cache.put(url, bitmap)
    }
}

/** Loads and caches a remote card image off the main thread. */
@Composable
fun RemoteImage(
    url: String,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Fit,
) {
    var bitmap by remember(url) { mutableStateOf(ImageMemoryCache.get(url)) }
    var loading by remember(url) { mutableStateOf(bitmap == null) }

    LaunchedEffect(url) {
        if (bitmap != null) return@LaunchedEffect
        loading = true
        val loaded = withContext(Dispatchers.IO) {
            runCatching {
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 10_000
                    readTimeout = 15_000
                    instanceFollowRedirects = true
                }
                try {
                    conn.inputStream.use { stream ->
                        BitmapFactory.decodeStream(stream)?.asImageBitmap()
                    }
                } finally {
                    conn.disconnect()
                }
            }.getOrNull()
        }
        if (loaded != null) {
            ImageMemoryCache.put(url, loaded)
            bitmap = loaded
        }
        loading = false
    }

    val loadedBitmap = bitmap
    if (loadedBitmap != null) {
        Image(
            bitmap = loadedBitmap,
            contentDescription = contentDescription,
            contentScale = contentScale,
            modifier = modifier,
        )
    } else if (loading) {
        Box(modifier, contentAlignment = Alignment.Center) {
            CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
        }
    }
}
