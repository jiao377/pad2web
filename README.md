# Pad2Web — 手柄刷抖音（Chrome / Edge，Manifest V3）

零依赖，扩展运行时只需两个文件：`manifest.json` / `content.js`（仓库里另有本 README、`LICENSE` 与 `.gitignore`）。所有按键都翻译成抖音网页版自己的快捷键，所以只要抖音这个标签页保持在前台就能一直用，不会因为切标签而失效。

## 安装

### 第一步：拿到 `pad2web` 文件夹（任选一种）

**A. 下载安装包（推荐）**：打开 [Releases](https://github.com/jiao377/pad2web/releases/latest)，在 Assets 里点 `pad2web-v2.2.0.zip` 下载；解压到任意目录（比如 `D:\Extensions\`），会得到一个名为 `pad2web` 的文件夹，里面直接是 `manifest.json`、`content.js`。

**B. 网页下载源码**：在本仓库页面点绿色 **Code → Download ZIP**，下载后得到 `pad2web-main.zip`；解压后如果文件夹叫 `pad2web-main`，把它改名为 `pad2web` 即可（Chrome 只要求选中的目录里直接有 `manifest.json`，名字本身无所谓）。

**C. git clone**：

```bash
git clone https://github.com/jiao377/pad2web.git
```

用其中任一方式之后，请确认选中的那个文件夹**里面**有 `manifest.json` 和 `content.js` 两个文件——如果还套了一层 `pad2web / pad2web / manifest.json`，要选里层那个；如果是点进文件夹只看到 `.zip` 压缩包，说明还没解压。

### 第二步：加载到浏览器

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），右上角打开「开发者模式」。
2. 点「加载已解压的扩展程序」，选择上面那个 `pad2web` 文件夹（不是文件，是文件夹）。
3. 连接 Xbox 手柄（USB 或蓝牙），打开/刷新抖音页面，**先按一下手柄任意键**——Chrome 规定页面必须在前台且收到一次手柄按键后才把 `navigator.getGamepads()` 暴露给页面，第一次按键会被吞掉当作"激活"。
4. 更新扩展后记得刷新抖音页面（扩展重载后旧页面里的旧脚本会失效）。

### 第三步：确认生效

正常加载后，扩展卡片上应显示版本 `2.2.0`；进入抖音页面并按下手柄任意键，右下角会弹出胶囊 HUD，显示手柄名与 `v2.2.0`。

## 键位（Xbox 标准映射）

| 手柄 | 抖音 / TikTok 网页 | 说明 |
| --- | --- | --- |
| 左摇杆 下 / 右 | 下一条视频 | 两个方向都发 ↓，一推一切；斜推时取推动量大的轴；`discreteHoldRepeat: true` 可改成按住连切 |
| 左摇杆 上 / 左 | 上一条视频 | 两个方向都发 ↑ |
| 十字键 下 / 上 | 下一条 / 上一条视频 | 同左摇杆 |
| 十字键 左 / 右 | 快退 / 快进 5 秒 | 发 ← / → |
| A | 暂停 / 播放 | 空格 |
| B | 点赞 / 取消点赞 | 发 `Z`（抖音网页版原生：Z 点赞） |
| X | 收藏 / 取消收藏 | 发 `C`（抖音网页版原生：C 收藏） |
| Y | 全屏 / 退出全屏 | 发 `H`（播放器全屏；部分版本为 F，见下） |
| LB / RB | 点按：快退 / 快进 5 秒；按住 ≥0.3 秒：2 倍速快退 / 快进（保留原声，不暂停） | 抖音的 ←/→ 一次硬跳 5 秒，连发只是"连着点箭头"。**快进（RB）**把 `playbackRate` 设为 `CONFIG.seekRate`（2×），顺序解码不 seek，画面连续，**不静音**（Chrome 默认 `preservesPitch`，2× 只是变快不变调）；**快退（LB）**同理按 `seekRate` 倍速：因 Chrome 不支持负 `playbackRate`，只能在播放中每 `scrubFrameMs`(33ms) 把 `currentTime` 回退 `rate × dt`（不停播、不暂停），松手即停。两个方向共用同一套 `seekRate` / `scrubDelayMs` / `scrubFrameMs`；`forwardRateBoost: false` 可让快进也走逐帧 seek，`smoothSeek: false` 则退回最初的连发模式 |
| LT / RT | 音量 - / 音量 + | 发 Shift+- / Shift+=；部分版本可能不响应 |
| Back（⧉）/ Menu（☰）/ L3 / R3 | 不绑定 | 留空，按了不发任何键、也不弹 HUD（v2.2.0 起；分享功能已整体移除）。序号 8 / 9 / 10 / 11 |

其他普通网站：保留摇杆平滑滚动（按住按推动量滚动，1500px/s）、十字键上/下连发滚动，A=空格、X=M、Y=F、B=后退。不需要的话忽略即可。

右下角有胶囊 HUD，按下时显示触发的动作；没说"已生效"之类，只显示按了什么，方便对照抖音的反应。
焦点在输入框 / 评论文本框里时，所有手柄动作静默忽略，不会往输入框里打字。

## 改键 / 适配改版

抖音页面的快捷键定义都集中在 `content.js` 顶部的 `KEY` 表和 `pressButton()` 的 `switch (n)` 里，每行注释标了 Xbox 按键序号（0=A 1=B 2=X 3=Y 4=LB 5=RB 6=LT 7=RT 8=Back 9=Menu 10=L3 11=R3 12~15=十字键）。

## 排查"长按还在跳 5 秒"

长按 LB/RB 时看右下角 HUD 文字和连接时的版本号（`v2.2.0`）：

1. **连接提示没有显示 v2.2.0** → 页面里跑的还是旧脚本。扩展页点"重新加载"后**必须刷新抖音标签页**，再按一下手柄键。
2. **显示"没找到 video，退回按键快进"** → 扩展在整个文档（含 open shadow DOM、同源 iframe）里都没摸到 `<video>`（直播，或播放器在跨域 iframe 里）。这时只能连发按键。按 F12 把 Console 里 `[Pad2Web]` 开头的日志发我。
3. **显示"快进中（2×）"（RB）/ "快退中（2×）"（LB）** → 走的是新逻辑：RB 靠 `playbackRate` 顺序加速且保留原声，LB 在播放中直接按同样 2× 的节奏回退 `currentTime`（不暂停）。若仍有卡顿：RB 卡说明倍速被播放器拉回，LB 卡说明倒放 seek 命中未缓冲区间，把 `CONFIG.debug` 改为 `true` 看 Console 里的 `rate:` / `seek t:` 日志。
4. **HUD 是"快进中（逐帧 2×）"** → 此时视频本身处于暂停态，走的是逐帧前进。

## 已知限制

- **需要页面在前台并已激活**：Chrome 只向当前聚焦标签页投递手柄数据，每个新页面或刷新后都要再按一次手柄键激活。
- **合成事件 `isTrusted = false`**：抖音对键盘快捷键的监听通常不校验来源，Z / C / 空格这些能直接生效；如果某个功能按了没反应，多半是该版本换键或改了校验，改 `KEY` 表即可。校验 `isTrusted` 的话扩展层无解，改用 AntiMicroX 把摇杆映射成键盘 Z / C 是真实输入。
- 扩展无法作用于 `chrome://` 页面和 Chrome 应用商店；`file://` 需在扩展详情里打开"允许访问文件网址"。
