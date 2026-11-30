package ai.eva.companion

/**
 * Interface to the on-device llama.cpp engine (GGUF, arm64-v8a, ~6 GB devices).
 *
 * STATUS: interface only. No native library is bundled in this build, so
 * [isAvailable] returns false and the UI reports local inference as
 * unavailable. Nothing here is simulated — EVA keeps using the configured
 * runtime until a real engine is linked into the APK.
 *
 * To complete the integration:
 *  1. Add the llama.cpp sources (or a prebuilt libeva-llama.so) under app/src/main/cpp.
 *  2. Implement the three native methods below with JNI.
 *  3. Ship Q4_K_M GGUF models in app-private storage and call [loadModel].
 */
object LocalInference {

    private var loaded = false

    fun isAvailable(): Boolean = loaded

    fun loadModel(path: String, contextSize: Int = 2048): Boolean {
        if (!loaded) return false
        return nativeLoadModel(path, contextSize)
    }

    fun generate(prompt: String, maxTokens: Int = 256): String {
        if (!loaded) return ""
        return nativeGenerate(prompt, maxTokens)
    }

    fun unload() {
        if (loaded) nativeUnload()
    }

    private external fun nativeLoadModel(path: String, contextSize: Int): Boolean
    private external fun nativeGenerate(prompt: String, maxTokens: Int): String
    private external fun nativeUnload()

    init {
        loaded = runCatching { System.loadLibrary("eva-llama") }.isSuccess
    }
}
