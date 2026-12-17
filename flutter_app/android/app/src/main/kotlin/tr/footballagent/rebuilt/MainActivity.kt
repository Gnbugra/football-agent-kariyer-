package tr.footballagent.rebuilt

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.res.AssetManager
import android.graphics.Color
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        flutterEngine.platformViewsController.registry.registerViewFactory(
            "football_agent/game",
            GameViewFactory(this, flutterEngine.dartExecutor.binaryMessenger)
        )
    }
}

private class GameViewFactory(
    private val activity: Activity,
    private val messenger: BinaryMessenger
) : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    override fun create(context: Context, viewId: Int, args: Any?): PlatformView =
        FootballGameView(context, activity, messenger, viewId)
}

private const val GAME_HOST = "appassets.androidplatform.net"
private const val GAME_ORIGIN = "https://appassets.androidplatform.net"
private const val START_PAGE = "$GAME_ORIGIN/index.html"

private class FootballGameView(
    context: Context,
    private val activity: Activity,
    messenger: BinaryMessenger,
    id: Int
) : PlatformView {
    private val webView = WebView(context)
    private val channel = MethodChannel(messenger, "football_agent/game/$id")
    private var state = "loading"

    init {
        webView.setBackgroundColor(Color.rgb(17, 26, 23))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.scheme != "https" || request.url.host != GAME_HOST || request.url.port != -1

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val url = request.url
                if (url.scheme != "https" || url.host != GAME_HOST || url.port != -1 || request.method != "GET") {
                    return errorResponse(403, "Forbidden")
                }
                val entries = url.pathSegments
                if (entries.any { it == "." || it == ".." || !it.matches(assetPart) }) {
                    return errorResponse(404, "Not Found")
                }
                val asset = entries.joinToString("/").ifEmpty { "index.html" }
                return bundledResponse(activity.assets, asset)
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (state == "loading") loadState("ready")
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) loadState("failed")
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame) loadState("failed")
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
                if (!url.startsWith("$GAME_ORIGIN/") || activity.isFinishing) {
                    result.cancel()
                    return true
                }
                AlertDialog.Builder(activity)
                    .setMessage(message)
                    .setPositiveButton("Onayla") { _, _ -> result.confirm() }
                    .setNegativeButton("İptal") { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }
        }
        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "loadState" -> result.success(state)
                "reload" -> {
                    loadState("loading")
                    webView.loadUrl(START_PAGE)
                    result.success(null)
                }
                "goBack" -> {
                    val available = webView.canGoBack()
                    if (available) webView.goBack()
                    result.success(available)
                }
                else -> result.notImplemented()
            }
        }
        webView.loadUrl(START_PAGE)
    }

    private fun loadState(next: String) {
        state = next
        channel.invokeMethod("loadState", next)
    }

    override fun getView(): WebView = webView

    override fun dispose() {
        channel.setMethodCallHandler(null)
        webView.stopLoading()
        webView.destroy()
    }
}

private val assetPart = Regex("[A-Za-z0-9._-]+")

private fun bundledResponse(assets: AssetManager, path: String): WebResourceResponse {
    val mime = when (path.substringAfterLast('.', "")) {
        "html" -> "text/html"
        "css" -> "text/css"
        "mjs", "js" -> "text/javascript"
        "json" -> "application/json"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "gif" -> "image/gif"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        else -> "application/octet-stream"
    }
    return try {
        val content = assets.open(path)
        val charset = if (mime.startsWith("text/") || mime == "application/json") "UTF-8" else null
        WebResourceResponse(mime, charset, content)
    } catch (error: FileNotFoundException) {
        errorResponse(404, "Not Found")
    }
}

private fun errorResponse(status: Int, reason: String) = WebResourceResponse(
    "text/plain", "UTF-8", status, reason, emptyMap(),
    ByteArrayInputStream(reason.toByteArray(Charsets.UTF_8))
)
