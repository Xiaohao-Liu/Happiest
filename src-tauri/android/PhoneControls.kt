package dev.happiest.prototype

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import org.json.JSONObject
import kotlin.math.roundToInt

@Composable
internal fun Tool(icon: ImageVector, label: String, enabled: Boolean = true, accent: Boolean = false, click: () -> Unit) {
    val palette = MaterialTheme.colorScheme
    IconButton(onClick = click, enabled = enabled) {
        Box(Modifier.size(36.dp).background(if (accent) palette.primary.copy(.14f) else Color.Transparent,
            RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
            Icon(icon, label, Modifier.size(21.dp), tint = when {
                !enabled -> palette.onSurface.copy(.3f)
                accent -> palette.primary
                else -> palette.onSurfaceVariant
            })
        }
    }
}

@Composable
internal fun Action(label: String, enabled: Boolean = true, danger: Boolean = false, selected: Boolean = false, click: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).clickable(enabled = enabled, onClick = click)
        .padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), color = when {
            !enabled -> colors.onSurfaceVariant.copy(.5f)
            danger -> colors.error
            selected -> colors.primary
            else -> colors.onSurface
        }, fontSize = 15.sp)
        if (selected) Icon(Icons.Default.Check, null, tint = colors.primary, modifier = Modifier.size(18.dp))
    }
}

@Composable
internal fun agentColor(agent: String): Color {
    val dark = MaterialTheme.colorScheme.background.red < .5f
    return when (agent) {
        "claude" -> if (dark) Color(0xffe2b397) else Color(0xff964f38)
        "codex" -> if (dark) Color(0xffa3c9fa) else Color(0xff395f91)
        else -> if (dark) Color(0xff87cba6) else Color(0xff326c52)
    }
}

@Composable
internal fun Meter(f: Frame, meter: JSONObject, open: () -> Unit) {
    val agent = meter.getString("agent")
    val color = agentColor(agent)
    val lowest = meter.rows("lines").mapNotNull { if (it.has("five")) it.getDouble("five") else null }.minOrNull()
    val fill by animateFloatAsState((lowest ?: 0.0).toFloat() / 100f, tween(160), label = "Limit")
    Box(Modifier.size(44.dp, 40.dp).clip(RoundedCornerShape(10.dp)).clickable(onClick = open).semantics {
        contentDescription = agent + f.t(" 额度", " limits") + (lowest?.let { " " + it.roundToInt() + "%" } ?: "")
    }, contentAlignment = Alignment.Center) {
        val shape = RoundedCornerShape(3.dp)
        Box(Modifier.size(30.dp, if (lowest == null) 2.dp else 4.dp).background(color.copy(.18f), shape)) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(fill).background(color, shape))
        }
    }
}

@Composable
private fun Heading(text: String) {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Medium, fontSize = 13.sp,
        modifier = Modifier.padding(start = 14.dp, top = 14.dp, bottom = 7.dp))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Menu(f: Frame, name: String, close: () -> Unit, page: (String) -> Unit) {
    val m = f.data
    val row = if (name.startsWith("row:")) m.rows("groups").flatMap { it.rows("rows") }
        .firstOrNull { it.getString("key") == name.removePrefix("row:") } else null
    val terminal = m.optJSONObject("terminal")
    @Composable fun choice(obj: JSONObject, key: String, text: String, danger: Boolean = false) {
        if (obj.has(key)) Action(text, !f.busy, danger) { close(); f.tap(obj,key) }
    }
    ModalBottomSheet(onDismissRequest = close, containerColor = MaterialTheme.colorScheme.surface,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 6.dp).padding(bottom = 18.dp)) {
            when {
                name == "spaces" -> {
                    Heading(f.t("切换空间","Switch space"))
                    m.rows("spaces").forEach { s ->
                        Action(s.getString("name"), !f.busy, selected = s.getString("id") == m.getString("space")) { close(); f.tap(s,"select") }
                    }
                    HorizontalDivider()
                    choice(m, "editSpace", f.t("空间设置","Space settings"))
                }
                name == "limits" -> {
                    Heading(m.optString("name") + f.t(" · 剩余额度"," · Remaining limits"))
                    m.rows("limits").forEach { meter ->
                        val agent = meter.getString("agent")
                        Text(agent.replaceFirstChar { it.uppercase() }, color = agentColor(agent),
                            modifier = Modifier.padding(start = 14.dp, top = 12.dp), fontWeight = FontWeight.SemiBold)
                        meter.rows("lines").forEach { line ->
                            val labels = listOf("five" to f.t("5 小时","5h"), "week" to f.t("本周","Week"), "credit" to "Credit")
                                .mapNotNull { (key, label) -> if (line.has(key)) label + " " + line.getDouble(key).roundToInt() + "%" else null }
                            Column(Modifier.padding(horizontal = 14.dp, vertical = 9.dp)) {
                                Text(line.optString("name"), fontSize = 14.sp)
                                Text(labels.joinToString("   ").ifEmpty { f.t("暂无数据","No data") },
                                    color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                            }
                        }
                    }
                }
                row != null -> {
                    Heading(row.optString("title"))
                    choice(row,"details",f.t("会话详情","Session details"))
                    choice(row,"edit",f.t("编辑会话","Edit session"))
                    choice(row,"rotate",f.t("轮转 Agent","Switch agent"))
                    choice(row,"pin",if (row.optBoolean("pinned")) f.t("取消置顶","Unpin") else f.t("置顶","Pin"))
                    choice(row,"move",f.t("移动到其他空间","Move to space"))
                    choice(row,"archive",f.t("归档","Archive"))
                    choice(row,"end",f.t("结束并移除会话","End and remove session"),true)
                }
                terminal != null -> {
                    Heading(terminal.optString("title"))
                    choice(terminal,"details",f.t("会话详情","Session details"))
                    choice(terminal,"browse",if (terminal.optBoolean("browsing")) f.t("退出浏览","Exit browsing") else f.t("浏览历史","Browse history"))
                    choice(terminal,"files",f.t("添加文件","Add files"))
                    Action(f.t("设置","Settings")) { close(); page("settings") }
                    choice(m,"classic",f.t("完整工作台","Full workbench"))
                    choice(terminal,"end",f.t("结束会话","End session"),true)
                }
                name == "more" -> {
                    choice(m,"editSpace",f.t("空间设置","Space settings"))
                    choice(m,"shell",f.t("打开临时终端","Temporary terminal"))
                    choice(m.getJSONObject("settings"),"sessions",f.t("管理会话","Manage sessions"))
                    choice(m.getJSONObject("settings"),"plugins",f.t("插件","Plugins") + " · Very Happy")
                    choice(m.getJSONObject("settings"),"sync",f.t("局域网同步","Local sync"))
                    choice(m,"classic",f.t("完整工作台","Full workbench"))
                }
                else -> Action(f.t("关闭","Close"), click = close)
            }
        }
    }
}

@Composable
private fun Choices(f: Frame, label: String, obj: JSONObject, selected: String, options: List<Pair<String,String>>) {
    val colors = MaterialTheme.colorScheme
    Heading(label)
    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp).background(colors.onSurface.copy(.06f), RoundedCornerShape(12.dp)).padding(3.dp)) {
        options.forEach { (key, title) ->
            val active = selected == key
            Box(Modifier.weight(1f).heightIn(min = 40.dp).clip(RoundedCornerShape(9.dp))
                .background(if (active) colors.surface else Color.Transparent).semantics { this.selected = active }
                .clickable { f.tap(obj,key) }.padding(6.dp), contentAlignment = Alignment.Center) {
                Text(title, fontSize = 14.sp, color = if (active) colors.onSurface else colors.onSurfaceVariant)
            }
        }
    }
}

@Composable
internal fun Preferences(f: Frame, page: String, navigate: (String) -> Unit) {
    val m = f.data
    val settings = m.getJSONObject("settings")
    val colors = MaterialTheme.colorScheme
    val machines = page == "machines"
    Column(Modifier.fillMaxSize().background(colors.background).safeDrawingPadding().padding(horizontal = 12.dp)) {
        Row(Modifier.height(58.dp), verticalAlignment = Alignment.CenterVertically) {
            Tool(Icons.Default.KeyboardArrowLeft, f.t("返回","Back")) { navigate("") }
            Text(if (machines) f.t("机器","Machines") else f.t("设置","Settings"), Modifier.weight(1f),
                fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
            if (machines) Tool(Icons.Default.Add,f.t("新增机器","Add machine"), !f.busy, true) { f.tap(m,"add") }
        }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 20.dp)) {
            if (machines) {
                CardGroup {
                    m.rows("machines").forEach { machine ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f).clickable(enabled = !f.busy) { navigate(""); f.tap(machine,"select") }
                                .padding(15.dp)) {
                                Text(machine.optString("name"), fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(when (machine.optString("state")) {
                                    "online" -> f.t("在线","Online")
                                    "offline" -> f.t("离线","Offline")
                                    else -> f.t("点按连接","Tap to connect")
                                }, fontSize = 12.sp, color = colors.onSurfaceVariant)
                            }
                            Tool(Icons.Default.Info, f.t("机器详情","Machine details"), !f.busy) { f.tap(machine,"details") }
                        }
                    }
                    Action(f.t("新增机器","Add machine"), !f.busy) { f.tap(m,"add") }
                }
                Spacer(Modifier.height(15.dp))
                CardGroup {
                    Action("Very Happy") { f.tap(settings,"account") }
                    Action(f.t("扫码配对 Mac","Pair with Mac")) { f.tap(settings,"sync") }
                    Action(f.t("管理机器","Manage machines")) { f.tap(settings,"machines") }
                }
            } else {
                CardGroup {
                    Choices(f, f.t("主题","Theme"), settings, settings.optString("theme"),
                        listOf("system" to f.t("跟随系统","System"), "light" to f.t("浅色","Light"), "dark" to f.t("深色","Dark")))
                    Choices(f, f.t("语言","Language"), settings, m.optString("language"), listOf("zh" to "简体中文", "en" to "English"))
                    Row(Modifier.fillMaxWidth().padding(start = 15.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(f.t("终端字号","Terminal size"), Modifier.weight(1f), fontSize = 15.sp)
                        TextButton(enabled = settings.has("decrease"), onClick = { f.tap(settings,"decrease") }) { Text("−", fontSize = 20.sp) }
                        Text(settings.optString("fontSize"), fontSize = 15.sp)
                        TextButton(enabled = settings.has("increase"), onClick = { f.tap(settings,"increase") }) { Text("+", fontSize = 20.sp) }
                    }
                    Row(Modifier.fillMaxWidth().padding(horizontal = 15.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(f.t("会话完成提示","Completion notices"), Modifier.weight(1f), fontSize = 15.sp)
                        Switch(checked = settings.optBoolean("notices"), onCheckedChange = { f.tap(settings,"toggleNotices") })
                    }
                }
                Spacer(Modifier.height(15.dp))
                CardGroup {
                    Action(f.t("管理机器","Manage machines")) { f.tap(settings,"machines") }
                    Action(f.t("插件","Plugins") + " · Very Happy") { f.tap(settings,"plugins") }
                    Action(f.t("局域网同步","Local sync")) { f.tap(settings,"sync") }
                    Action(f.t("更多设置","More settings")) { f.tap(settings,"general") }
                    Action(f.t("切换到 HD 布局","Switch to HD layout")) { navigate(""); f.tap(settings,"hd") }
                    Action(f.t("关于 Happiest","About Happiest")) { f.tap(settings,"about") }
                }
            }
        }
    }
}

@Composable
private fun CardGroup(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surface),
        content = content)
}

@Composable
internal fun TerminalControls(f: Frame, term: JSONObject, menu: (String) -> Unit) {
    val palette = MaterialTheme.colorScheme
    // The center is deliberately transparent and has no pointer handler. All
    // terminal selection, pinch, fling and IME gestures go directly to xterm.
    var lastBottom by remember { mutableIntStateOf(-1) }
    Box(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().onSizeChanged { f.size("top", it.height) }.background(palette.surface)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Top)).height(56.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Tool(Icons.Default.KeyboardArrowLeft, f.t("返回会话列表","Back to sessions"), !f.busy) { f.tap(term,"back") }
            Column(Modifier.weight(1f)) {
                Text(term.optString("title"), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOf(term.optString("machine"), term.optString("status")).filter { it.isNotEmpty() }.joinToString(" · "),
                    fontSize = 12.sp, color = palette.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (term.has("reconnect")) TextButton(enabled = !f.busy, onClick = { f.tap(term,"reconnect") }) {
                Text(if (term.optBoolean("readOnly")) f.t("接管","Take control") else f.t("接回","Reconnect"))
            }
            Tool(Icons.Default.MoreVert, f.t("更多","More")) { menu("terminal") }
        }
        Row(Modifier.align(Alignment.BottomCenter).fillMaxWidth().imePadding().onGloballyPositioned {
            // WebView versions disagree about whether visualViewport includes the IME.
            // Send the actual upper edge of the key row rather than subtracting the IME twice.
            val bottom = it.positionInRoot().y.roundToInt()
            if (bottom != lastBottom) { lastBottom = bottom; f.size("bottom", bottom) }
        }.background(palette.surface)
            .navigationBarsPadding().height(52.dp).horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
            Tool(Icons.Default.Edit, f.t("打开软键盘","Open on-screen keyboard"), term.has("keyboard")) { f.tap(term,"keyboard"); f.keyboard() }
            Tool(Icons.Default.KeyboardArrowDown, f.t("返回底部","Scroll to bottom")) { f.tap(term,"bottom") }
            term.rows("keys").forEach { key ->
                Box(Modifier.padding(horizontal = 2.dp).height(40.dp).widthIn(min = 40.dp).clip(RoundedCornerShape(10.dp))
                    .background(palette.onSurface.copy(.055f)).clickable(enabled = key.has("send")) { f.tap(key,"send") }
                    .padding(horizontal = 9.dp), contentAlignment = Alignment.Center) {
                    Text(key.optString("name"), fontSize = 14.sp, color = palette.onSurface.copy(if (key.has("send")) 1f else .35f))
                }
            }
        }
    }
}

@Composable
private fun SearchRow(f: Frame, value: String, change: (String) -> Unit, close: () -> Unit) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(value = value, onValueChange = change, singleLine = true,
            shape = RoundedCornerShape(15.dp), modifier = Modifier.weight(1f).focusRequester(focus),
            placeholder = { Text(f.t("搜索当前空间", "Search this space")) },
            leadingIcon = { Icon(Icons.Default.Search,null) })
        TextButton(onClick = close) { Text(f.t("取消", "Cancel")) }
    }
}

@Composable
internal fun SessionSearch(f: Frame, close: () -> Unit, menu: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    val rows = remember(f, query) {
        val term = query.trim()
        f.data.rows("groups").flatMap { it.rows("rows") }.distinctBy { it.getString("key") }
            .filter { row -> listOf("title", "machine", "agent").any { row.optString(it).contains(term, ignoreCase = true) } }
    }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding().padding(horizontal = 14.dp)) {
        SearchRow(f, query, { query = it }, close)
        LazyColumn(Modifier.fillMaxWidth().weight(1f)) {
            items(rows, key = { it.getString("key") }) { row ->
                Session(f,row) { menu("row:" + row.getString("key")) }
            }
            if (rows.isEmpty()) item { Heading(f.t("没有匹配的会话", "No matching sessions")) }
            item { TextButton(onClick = { close(); f.tap(f.data,"search") }) {
                Text(f.t("搜索所有空间和机器", "Search all spaces and machines"))
            } }
        }
    }
}
