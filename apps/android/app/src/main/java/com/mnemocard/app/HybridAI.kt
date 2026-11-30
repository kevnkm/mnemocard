@file:OptIn(PublicPreviewAPI::class)

package com.mnemocard.app

import android.content.Context
import android.os.SystemClock
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceModelOption
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.auth.auth
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow

data class HybridResponse(
    val text: String,
    val source: InferenceSource?,
    val runtimeLabel: String,
    val latencyMs: Long,
)

class FirebaseNotConfiguredException :
    Exception("AI features need Firebase. Add app/google-services.json and rebuild.")

/**
 * Runs prompts through Firebase AI Logic in PREFER_ON_DEVICE mode: Gemini Nano through
 * ML Kit / AICore when the device supports it, otherwise Gemini in the cloud.
 *
 * It asks AICore for the preview model (Gemini Nano 4) first. Devices that don't offer it,
 * such as ones not enrolled in the AICore Developer Preview, use the stable Gemini Nano.
 */
object HybridAI {
    /** A stable model, not a preview, so it isn't shut down without notice. Matches the web default. */
    const val DEFAULT_CLOUD_MODEL = "gemini-3.8-flash"

    /** Overridden by Remote Config (`android_cloud_model`). */
    @Volatile var cloudModelName = DEFAULT_CLOUD_MODEL

    /** The on-device model category, chosen once by [onDeviceOption]. */
    @Volatile private var chosenOption: OnDeviceModelOption? = null

    fun isConfigured(context: Context): Boolean = FirebaseApp.getApps(context).isNotEmpty()

    private fun isSignedIn(): Boolean {
        val user = runCatching { Firebase.auth.currentUser }.getOrNull()
        return user != null && !user.isAnonymous
    }

    private fun inferenceMode(): InferenceMode =
        if (isSignedIn()) InferenceMode.PREFER_ON_DEVICE else InferenceMode.ONLY_ON_DEVICE

    private fun model(option: OnDeviceModelOption, modelName: String = cloudModelName): GenerativeModel =
        Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
            modelName = modelName,
            onDeviceConfig = OnDeviceConfig(mode = inferenceMode(), modelOption = option),
        )

    private suspend fun status(option: OnDeviceModelOption): OnDeviceModelStatus =
        runCatching { model(option).onDeviceExtension?.checkStatus() }.getOrNull()
            ?: OnDeviceModelStatus.UNAVAILABLE

    /** Gemini Nano 4 (`PREVIEW`) when AICore offers it, otherwise the stable model. */
    private suspend fun onDeviceOption(): OnDeviceModelOption {
        chosenOption?.let { return it }
        val option = if (status(OnDeviceModelOption.PREVIEW) != OnDeviceModelStatus.UNAVAILABLE) {
            OnDeviceModelOption.PREVIEW
        } else {
            OnDeviceModelOption.STABLE
        }
        return option.also { chosenOption = it }
    }

    suspend fun onDeviceStatus(context: Context): OnDeviceModelStatus {
        if (!isConfigured(context)) return OnDeviceModelStatus.UNAVAILABLE
        return status(onDeviceOption())
    }

    /** The on-device model isn't downloaded automatically. */
    fun downloadOnDeviceModel(): Flow<DownloadStatus> = flow {
        model(onDeviceOption()).onDeviceExtension?.let { emitAll(it.download()) }
    }

    suspend fun generate(context: Context, prompt: String, instructions: String): HybridResponse {
        if (!isConfigured(context)) throw FirebaseNotConfiguredException()
        val modelName = cloudModelName
        val model = model(onDeviceOption(), modelName)
        val start = SystemClock.elapsedRealtime()
        // Instructions go in the prompt so the on-device and cloud paths get the same input.
        val response = model.generateContent("$instructions\n\n$prompt")
        val latencyMs = SystemClock.elapsedRealtime() - start
        val source = response.inferenceSource
        return HybridResponse(
            text = response.text ?: throw DeckPrompt.ParseException(),
            source = source,
            runtimeLabel = when (source) {
                InferenceSource.ON_DEVICE -> {
                    // For example nano-v4-full, so the label shows which Gemini Nano ran.
                    val name = runCatching { model.onDeviceExtension?.getModelName() }.getOrNull()
                    if (name.isNullOrBlank()) "Gemini Nano (on-device)" else "Gemini Nano $name (on-device)"
                }
                else -> "Firebase AI Logic ($modelName)"
            },
            latencyMs = latencyMs,
        )
    }
}
