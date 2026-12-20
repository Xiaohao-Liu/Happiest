package dev.happiest.prototype

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.core.view.WindowInsetsCompat
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject
import org.json.JSONObject

@InvokeArg
class WorkbenchArgs {
    lateinit var model: String
    var events: Channel? = null
}

internal class Frame(val data: JSONObject, private val events: Channel, val keyboard: () -> Unit) {
    fun size(edge: String, height: Int) {
        events.send(JSObject().apply { put("edge", edge); put("height", height) })
    }
    val zh = data.optString("language") == "zh"
    val busy = data.optBoolean("busy")
    fun t(zhText: String, enText: String) = if (zh) zhText else enText
    fun tap(item: JSONObject, name: String) {
        val action = item.optInt(name, -1)
        if (action >= 0) events.send(JSObject().apply {
            put("revision", data.getInt("revision"))
            put("action", action)
        })
    }
}

internal fun JSONObject.rows(key: String): List<JSONObject> {
    val list = optJSONArray(key) ?: return emptyList()
    return List(list.length()) { list.getJSONObject(it) }
}

// Keep one Android view for this Activity. Only display metadata crosses the
// channel. The WebView owns the live terminal, authentication and complex forms.
class PhoneWorkbench(private val activity: Activity) {
    private var web: WebView? = null
    private var surface: ComposeView? = null
    private var frame by mutableStateOf<Frame?>(null)
    fun attach(view: WebView) { web = view }

    private var channel: Channel? = null

    fun update(model: JSONObject, events: Channel?) {
        if (events != null) channel = events
        val mode = model.getString("mode")
        if (mode == "hidden") {
            frame = null
            surface?.visibility = View.GONE
            web?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
            return
        }
        val view = surface ?: ComposeView(activity).also {
            it.setContent { frame?.let { f -> PhoneApp(f) } }
            activity.addContentView(it, ViewGroup.LayoutParams(-1, -1))
            surface = it
        }
        val dark = model.optBoolean("dark")
        WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        web?.importantForAccessibility = if (mode == "home") View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        frame = Frame(model, requireNotNull(channel)) {
            // Request the IME only after the existing terminal input has received focus.
            web?.let { target ->
                target.requestFocus()
                target.postDelayed({
                    val terminal = frame?.data?.optJSONObject("terminal")
                    if (terminal?.has("keyboard") == true && target.hasWindowFocus()) {
                        WindowCompat.getInsetsController(activity.window, target).show(WindowInsetsCompat.Type.ime())
                    }
                }, 80L)
            }
        }
        view.visibility = View.VISIBLE
    }

    fun dispose() {
        frame = null
        surface?.let { (it.parent as? ViewGroup)?.removeView(it); it.disposeComposition() }
        surface = null
        web?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        web = null
        channel = null
    }
}

@Composable
private fun PhoneApp(f: Frame) {
    val m = f.data
    val dark = m.optBoolean("dark")
    val colors = if (dark) darkColorScheme(
        background = Color(0xff1a1a1d), surface = Color(0xff252527), onSurface = Color(0xffefedf6),
        onSurfaceVariant = Color(0xffaaa9b3), primary = Color(0xffc7b6ff), outlineVariant = Color(0xff39393d)
    ) else lightColorScheme(
        background = Color(0xfff3f3f5), surface = Color(0xfffdfdfd), onSurface = Color(0xff272735),
        onSurfaceVariant = Color(0xff6b6b78), primary = Color(0xff5941aa), outlineVariant = Color(0xffe5e5e9)
    )
    MaterialTheme(colorScheme = colors) {
        CompositionLocalProvider(LocalContentColor provides colors.onSurface) {
            val terminal = m.optJSONObject("terminal")
            var page by remember(terminal != null) { mutableStateOf("") }
            var sheet by remember(m.optString("space"), terminal != null) { mutableStateOf("") }
            BackHandler(enabled = page.isNotEmpty()) { page = "" }
            if (page == "search") {
                SessionSearch(f, { page = "" }, { sheet = it })
            } else if (page.isNotEmpty()) {
                Preferences(f, page, { page = it })
            } else if (terminal != null) {
                TerminalControls(f, terminal) { sheet = it }
            } else {
                Home(f, { page = it }, { sheet = it })
            }
            if (sheet.isNotEmpty()) Menu(f, sheet, { sheet = "" }, { page = it })
        }
    }
}

@Composable
private fun Home(f: Frame, page: (String) -> Unit, menu: (String) -> Unit) {
    val m = f.data
    val spaces = m.rows("spaces")
    val current = spaces.indexOfFirst { it.optString("id") == m.optString("space") }.coerceAtLeast(0)
    val palette = MaterialTheme.colorScheme
    val positions = remember { mutableMapOf<String, Pair<Int, Int>>() }
    val space = m.getString("space")
    val dragTarget by rememberUpdatedState(f to spaces)
    val threshold = with(LocalDensity.current) { 62.dp.toPx() }
    var delta by remember(space) { mutableFloatStateOf(0f) }
    // Hold the selected mark until the new frame arrives. A rejected swipe must expire.
    var pending by remember(space) { mutableStateOf<String?>(null) }
    LaunchedEffect(pending) {
        if (pending != null) { kotlinx.coroutines.delay(450); pending = null }
    }
    val preview = spaces.indexOfFirst { it.optString("id") == pending }.takeIf { it >= 0 }
        ?: (current - (delta / threshold).toInt()).coerceIn(0, (spaces.size - 1).coerceAtLeast(0))
    Column(Modifier.fillMaxSize().background(palette.background).safeDrawingPadding().padding(horizontal = 14.dp)) {
        Row(Modifier.fillMaxWidth().height(58.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).clickable { menu("spaces") }
                .padding(start = 6.dp, top = 9.dp, bottom = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(spaces.getOrNull(preview)?.optString("name") ?: m.optString("name"), fontSize = 21.sp,
                    fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, false))
                Icon(Icons.Default.KeyboardArrowDown, null, tint = palette.onSurfaceVariant, modifier = Modifier.size(22.dp))
            }
            Tool(Icons.Default.Search, f.t("搜索会话","Search sessions")) { page("search") }
            Tool(Icons.Default.MoreVert, f.t("更多","More")) { menu("more") }
            Tool(Icons.Default.Add, f.t("新建会话","New session"), !f.busy, true) {
                if (m.has("create")) f.tap(m,"create") else page("machines")
            }
        }
        Row(Modifier.fillMaxWidth().height(40.dp), verticalAlignment = Alignment.CenterVertically) {
            val dots = rememberLazyListState()
            LaunchedEffect(preview, spaces.size) {
                val info = dots.layoutInfo
                if (spaces.isNotEmpty() && info.visibleItemsInfo.none {
                    it.index == preview && it.offset >= 0 && it.offset + it.size <= info.viewportEndOffset
                }) dots.scrollToItem(preview)
            }
            LazyRow(Modifier.weight(1f), state = dots) {
                itemsIndexed(spaces, key = { _, s -> s.getString("id") }) { i, s ->
                    val selected = i == preview
                    val width by animateDpAsState(if (selected) 18.dp else 6.dp, tween(120), label = "Space")
                    Box(Modifier.size(34.dp, 40.dp).clip(RoundedCornerShape(10.dp))
                        .semantics { contentDescription = s.getString("name"); this.selected = selected }
                        .clickable(enabled = !f.busy) { f.tap(s, "select") }, contentAlignment = Alignment.Center) {
                        val color = if (s.optBoolean("waiting")) Color(0xffbf883a) else palette.onSurface.copy(alpha = if (selected) .8f else .28f)
                        Box(Modifier.size(width, 6.dp).background(color, RoundedCornerShape(3.dp)))
                    }
                }
            }
            m.rows("limits").forEach { meter ->
                Meter(f, meter) { menu("limits") }
            }
        }
        if (m.optString("error").isNotEmpty()) Text(m.getString("error"), color = palette.error,
            fontSize = 13.sp, modifier = Modifier.clickable { f.tap(m, "clearError") }.padding(8.dp))
        if (f.busy) LinearProgressIndicator(Modifier.fillMaxWidth().height(2.dp))
        val groups = m.rows("groups")
        key(space) {
            val saved = positions[space]
            val scroll = rememberLazyListState(saved?.first ?: 0, saved?.second ?: 0)
            DisposableEffect(space) {
                onDispose { positions[space] = scroll.firstVisibleItemIndex to scroll.firstVisibleItemScrollOffset }
            }
            LazyColumn(state = scroll, modifier = Modifier.weight(1f).fillMaxWidth()
                .pointerInput(space, threshold, current, f.busy) {
                    if (!f.busy) detectHorizontalDragGestures(
                        onDragStart = { pending = null },
                        onDragCancel = { delta = 0f },
                        onDragEnd = {
                            val (frame, items) = dragTarget
                            val dest = (current - (delta / threshold).toInt()).coerceIn(0, (items.size - 1).coerceAtLeast(0))
                            if (current != dest) items.getOrNull(dest)?.let {
                                pending = it.getString("id")
                                frame.tap(it,"select")
                            }
                            delta = 0f
                        }
                    ) { _, dx -> delta += dx }
                }, contentPadding = PaddingValues(vertical = 6.dp)) {
                if (m.has("temp")) item { Action(f.t("临时终端","Temporary terminal")) { f.tap(m, "temp") } }
                if (groups.isEmpty()) item { Empty(f, page) }
                groups.forEach { group ->
                    val title = group.optString("name")
                    if (title.isNotEmpty()) item {
                        Row(Modifier.fillMaxWidth().clickable { f.tap(group,"toggle") }.padding(horizontal = 8.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Text(title, Modifier.weight(1f), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.onSurfaceVariant)
                            Icon(if (group.optBoolean("collapsed")) Icons.Default.KeyboardArrowRight else Icons.Default.KeyboardArrowDown,
                                null, Modifier.size(18.dp), tint = palette.onSurfaceVariant)
                        }
                    }
                    if (!group.optBoolean("collapsed")) items(group.rows("rows"),
                        key = { group.getString("key") + "/" + it.getString("key") }) { row ->
                        Session(f, row) { menu("row:" + row.getString("key")) }
                    }
                }
            }
        }
        HorizontalDivider(color = palette.outlineVariant)
        Row(Modifier.fillMaxWidth().height(58.dp), verticalAlignment = Alignment.CenterVertically) {
            Tool(Icons.Default.Refresh, f.t("刷新会话","Refresh sessions"), !f.busy) { f.tap(m,"refresh") }
            TextButton(onClick = { page("machines") }) {
                Text(f.t("机器","Machines") + "  " + m.rows("machines").size, color = palette.onSurfaceVariant)
            }
            Spacer(Modifier.weight(1f))
            if (m.optBoolean("update")) TextButton(onClick = { f.tap(m.getJSONObject("settings"),"sync") }) { Text(f.t("有更新","Update")) }
            Tool(Icons.Default.Settings, f.t("设置","Settings")) { page("settings") }
        }
    }
}

@Composable
private fun Empty(f: Frame, page: (String) -> Unit) {
    val m = f.data
    val first = m.rows("machines").isEmpty()
    Column(Modifier.fillMaxWidth().padding(vertical = 38.dp, horizontal = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Default.List, null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(14.dp))
        Text(f.t("暂无会话", "No sessions yet"), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        Text(if (first) f.t("连接机器以开始工作", "Connect a machine to get started") else f.t("在这个空间开始新会话", "Start a session in this space"),
            fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(20.dp))
        Button(enabled = !f.busy, shape = RoundedCornerShape(13.dp), onClick = {
            if (first) f.tap(m,"add") else if (m.has("create")) f.tap(m,"create") else page("machines")
        }) { Text(if (first) f.t("添加机器","Add machine") else if (m.has("create")) f.t("新建会话","New session") else f.t("连接机器","Connect machine")) }
        if (first) TextButton(onClick = { f.tap(m.getJSONObject("settings"),"account") }) { Text("Very Happy") }
    }
}

@Composable
internal fun Session(f: Frame, row: JSONObject, more: () -> Unit) {
    val palette = MaterialTheme.colorScheme
    val current = row.optBoolean("current")
    val status = row.optString("status")
    val dot = when {
        status == "waiting" -> Color(0xffc48e36)
        status == "running" || status == "background" || row.optBoolean("unread") -> Color(0xff439f79)
        else -> palette.onSurfaceVariant.copy(.4f)
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 1.dp).clip(RoundedCornerShape(13.dp))
        .background(if (current) palette.primary.copy(.10f) else Color.Transparent),
        verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).clickable(enabled = !f.busy && row.has("select")) { f.tap(row,"select") }
            .padding(start = 12.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(6.dp).background(dot, RoundedCornerShape(3.dp)))
            Spacer(Modifier.width(10.dp))
            val icon = when (row.optString("agent")) {
                "claude" -> R.drawable.agent_claude
                "codex" -> R.drawable.agent_codex
                else -> R.drawable.agent_antigravity
            }
            Image(painterResource(icon), row.optString("agent"), Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
            Column {
                Text(row.getString("title"), fontSize = 15.sp, fontWeight = FontWeight.Medium,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                val state = when (status) {
                    "waiting" -> f.t("待确认", "Needs input")
                    "exited" -> f.t("已退出", "Exited")
                    "offline" -> f.t("离线", "Offline")
                    "running", "background" -> f.t("运行中", "Running")
                    else -> if (row.optBoolean("unread")) f.t("有新进展", "New activity") else ""
                }
                Text(listOf(row.optString("machine"),state).filter { it.isNotEmpty() }.joinToString("  ·  "),
                    color = palette.onSurfaceVariant, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Tool(Icons.Default.MoreVert, f.t("会话操作","Session actions"), !f.busy, click = more)
    }
}
