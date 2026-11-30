package com.mnemocard.app.ui

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.viewinterop.AndroidView
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

/** A run of a card's text: plain, or LaTeX to render. */
class MathSegment(val text: String, val isMath: Boolean, val display: Boolean = false)

// `$$...$$` first, so its dollars aren't read as two empty inline pieces.
private val MathPattern = Regex("\\$\\$([^$]+)\\$\\$|\\$([^$\\n]+)\\$")

/** The pieces of [text], or null when it has no math. */
fun mathSegments(text: String, isLatex: Boolean): List<MathSegment>? {
    if (isLatex) {
        val latex = text.trim()
        return if (latex.isEmpty()) null else listOf(MathSegment(latex, isMath = true, display = true))
    }
    if ('$' !in text) return null
    val segments = mutableListOf<MathSegment>()
    var last = 0
    for (match in MathPattern.findAll(text)) {
        if (match.range.first > last) segments += MathSegment(text.substring(last, match.range.first), isMath = false)
        val display = match.groups[1]
        segments += if (display != null) {
            MathSegment(display.value, isMath = true, display = true)
        } else {
            MathSegment(match.groupValues[2], isMath = true)
        }
        last = match.range.last + 1
    }
    if (segments.none { it.isMath }) return null
    if (last < text.length) segments += MathSegment(text.substring(last), isMath = false)
    return segments
}

/**
 * Card text that can hold math, rendered like `MathText` in the web app: a field labelled
 * "latex" is one display expression, and other text renders math between `$...$` (inline) or
 * `$$...$$` (display) with the bundled KaTeX (assets/katex). Text without math stays a plain
 * [Text], so it costs nothing extra.
 */
@Composable
fun MathText(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    color: Color = Color.Unspecified,
    fontWeight: FontWeight? = null,
    textAlign: TextAlign = TextAlign.Start,
    isLatex: Boolean = false,
) {
    val segments = remember(text, isLatex) { mathSegments(text, isLatex) }
    if (segments == null) {
        Text(text, style = style, color = color, fontWeight = fontWeight, textAlign = textAlign, modifier = modifier)
        return
    }

    val density = LocalDensity.current
    val cssColor = color.takeOrElse { style.color.takeOrElse { LocalContentColor.current } }.css()
    // CSS pixels in a WebView are dp; font scale is already in the sp-to-px conversion.
    val fontSize = with(density) { style.fontSize.toPx() } / density.density
    val weight = (fontWeight ?: style.fontWeight ?: FontWeight.Normal).weight
    val html = remember(segments, cssColor, fontSize, weight, textAlign) {
        mathHtml(segments, cssColor, fontSize, weight, textAlign)
    }
    var heightPx by remember { mutableIntStateOf(0) }
    val height = with(density) { if (heightPx > 0) heightPx.toDp() else (style.fontSize.toPx() * 1.6f).toDp() }

    AndroidView(
        factory = { context -> MathWebView(context) { heightPx = it } },
        update = { it.show(html) },
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .semantics { contentDescription = text },
    )
}

private fun mathHtml(
    segments: List<MathSegment>,
    color: String,
    fontSize: Float,
    weight: Int,
    textAlign: TextAlign,
): String {
    val pieces = JSONArray(
        segments.map { JSONObject().put("t", it.text).put("m", it.isMath).put("d", it.display) },
    ).toString().replace("</", "<\\/")
    val align = when (textAlign) {
        TextAlign.Center -> "center"
        TextAlign.End, TextAlign.Right -> "right"
        else -> "left"
    }
    return """<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
html,body{margin:0;padding:0;background:transparent}
#c{color:$color;font:$weight ${fontSize}px sans-serif;text-align:$align;overflow-wrap:anywhere;white-space:pre-wrap}
math{font-size:1.15em;white-space:normal}
math[display=block]{margin:0.2em 0}
</style></head><body><div id="c"></div>
<script src="katex/katex.min.js"></script>
<script>
var c=document.getElementById('c');
var pieces=$pieces;
function esc(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
c.innerHTML=pieces.map(function(p){
  if(!p.m||!window.katex)return esc(p.t);
  // WebView draws MathML itself, so KaTeX's fonts and CSS aren't needed. Bad LaTeX stays plain.
  return katex.renderToString(p.t,{throwOnError:false,displayMode:p.d,output:'mathml',errorColor:'$color'});
}).join('');
function post(){MathSize.report(c.getBoundingClientRect().height);}
if(window.ResizeObserver){new ResizeObserver(post).observe(c);}
window.addEventListener('load',post);
post();
</script></body></html>"""
}

/** Shows rendered math and reports its height. It ignores touches, so gestures reach the views around it. */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor", "ClickableViewAccessibility")
private class MathWebView(context: Context, onHeight: (Int) -> Unit) : WebView(context) {
    private var html: String? = null

    init {
        setBackgroundColor(android.graphics.Color.TRANSPARENT)
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        overScrollMode = OVER_SCROLL_NEVER
        settings.javaScriptEnabled = true
        settings.allowFileAccess = false
        settings.blockNetworkLoads = true
        addJavascriptInterface(
            SizeBridge { cssHeight -> post { onHeight((cssHeight * resources.displayMetrics.density).roundToInt()) } },
            "MathSize",
        )
    }

    fun show(html: String) {
        if (html == this.html) return
        this.html = html
        loadDataWithBaseURL("file:///android_asset/", html, "text/html", "utf-8", null)
    }

    override fun dispatchTouchEvent(event: MotionEvent?): Boolean = false

    override fun onTouchEvent(event: MotionEvent?): Boolean = false
}

private class SizeBridge(private val onSize: (Float) -> Unit) {
    @JavascriptInterface
    fun report(height: Float) = onSize(height)
}

private fun Color.css(): String =
    "rgba(${(red * 255).roundToInt()},${(green * 255).roundToInt()},${(blue * 255).roundToInt()},$alpha)"
