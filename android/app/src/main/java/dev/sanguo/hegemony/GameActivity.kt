package dev.sanguo.hegemony

import android.app.Activity
import android.app.AlertDialog
import android.os.Build
import android.os.Bundle
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

class GameActivity : Activity() {
    private lateinit var board: WebView
    private lateinit var frame: FrameLayout
    private val workers = Executors.newFixedThreadPool(2)
    private var rendererGone = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            AlertDialog.Builder(this).setMessage(R.string.update_webview)
                .setPositiveButton(android.R.string.ok) { _, _ -> finish() }
                .setOnCancelListener { finish() }.show()
            return
        }

        frame = FrameLayout(this)
        frame.setBackgroundColor(0xff09191d.toInt())
        setContentView(frame)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, frame).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        board = WebView(this)
        frame.addView(board)
        board.setBackgroundColor(0xff09191d.toInt())
        board.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
        }
        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/",
            WebViewAssetLoader.AssetsPathHandler(this)).build()
        board.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse =
                loader.shouldInterceptRequest(request.url) ?: WebResourceResponse("text/plain", "UTF-8",
                    404, "Not Found", emptyMap(), ByteArrayInputStream(byteArrayOf()))

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                rendererGone = true
                frame.removeView(view)
                view.destroy()
                recreate()
                return true
            }
        }
        WebViewCompat.addWebMessageListener(board, "HegemonyRoom", setOf(ORIGIN)) {
            _, message, _, mainFrame, reply ->
            if (mainFrame) {
                val envelope = runCatching { JSONObject(message.data ?: "") }.getOrNull()
                if (envelope != null) {
                    workers.execute {
                        val result = try {
                            RoomTransport.request(envelope)
                        } catch (_: Exception) {
                            JSONObject().put("error", true)
                        }
                        result.put("id", envelope.optInt("id"))
                        runOnUiThread {
                            if (!isDestroyed && !rendererGone) reply.postMessage(result.toString())
                        }
                    }
                }
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                gameBack()
            }
        }
        board.loadUrl("$ORIGIN/assets/index.html")
    }

    private fun gameBack() {
        if (!::board.isInitialized || rendererGone) { finish(); return }
        board.evaluateJavascript("typeof gameBack === 'function' && gameBack()") {
            if (it != "true" && !isDestroyed) finish()
        }
    }

    @Deprecated("Used by Android 12 and earlier")
    override fun onBackPressed() = gameBack()

    override fun onPause() {
        if (::board.isInitialized && !rendererGone) {
            board.evaluateJavascript("window.dispatchEvent(new Event('gamepaused'))", null)
            board.onPause()
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (::board.isInitialized && !rendererGone) {
            board.onResume()
            board.evaluateJavascript("window.dispatchEvent(new Event('gameresumed'))", null)
        }
    }

    override fun onDestroy() {
        workers.shutdownNow()
        if (::board.isInitialized && !rendererGone) {
            frame.removeView(board)
            board.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val ORIGIN = "https://appassets.androidplatform.net"
    }
}
