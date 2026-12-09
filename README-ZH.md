<p align="center">
  <img src="./marca/logo.svg" alt="YouTube2MD" width="320">
</p>

<p align="center">
  <b>你的视频和短片，随时可用于 RAG。</b><br>
  <i>将 YouTube、Instagram、TikTok 和 Facebook 导出为 Markdown、CSV 或 Excel，全程在你的电脑上处理。</i><br>
  <sub>版本 1.0.0 · <a href="https://github.com/eyvercn/YouTube2MD/releases/latest">下载</a></sub>
</p>

<p align="center">
  <a href="#功能">功能</a> ·
  <a href="#品牌">品牌</a> ·
  <a href="#技术栈">技术栈</a> ·
  <a href="#安装">安装</a>
</p>

<p align="center"><sub><a href="README.md">English</a> · <a href="README-ES.md">Español</a> · 中文</sub></p>

<p align="center">
  <img src="./docs/imagenes/portada-zh.png" alt="YouTube2MD：iPhone 上的浅色和深色弹窗" width="900">
</p>

## 功能

YouTube2MD 是一个 Chrome 扩展，可对 **YouTube、Instagram、TikTok 和 Facebook** 的帖子进行排序、筛选和导出。它会生成带 YAML front matter 的整洁 `.md` 文件，用于本地 RAG（Ollama 上的 Gemma、LM Studio、AnythingLLM 或 Obsidian），也支持导出为 **CSV** 和 **Excel**。它完全在你的浏览器中运行，无需服务器、账号或订阅。

<p align="center">
  <img src="./docs/imagenes/pantallas-zh.png" alt="浅色弹窗、深色弹窗和设置" width="900">
</p>

### 使用

- **YouTube**：在视频页（`/watch?v=…`），「点赞」旁会出现 **Export .MD** 按钮；在播放列表中（`&list=…`）还会有 **Export batch .MD**。在频道或播放列表页（`/@channel`、`/@channel/videos`、`/@channel/streams`、`/playlist?list=…`），**Export batch .MD** 会打开面板。
- **Instagram、TikTok 和 Facebook**：登录后打开个人主页、短视频、探索、搜索或你的收藏。页面加载出帖子后，左下角会出现 **Sort · N**；打开它并用 **Load** 让扩展替你滚动页面。
- **`Alt+Shift+M` 快捷键**（可在 `chrome://extensions/shortcuts` 修改）：导出当前视频或打开页面面板。在 YouTube 视频链接上 **右键** →「Transcribe to .md」；在页面上 →「Export this page to .md」。
- **弹窗**：「This tab」给出当前标签页对应的操作，可搜索的历史记录带 **Show**（打开文件所在文件夹），可编辑的每周目标和折叠的设置。
- **索引**：「Create indexes」为每个作者文件夹保存一个 `_index.md`，链接到其笔记。每段转录都有块 ID（`^id-N`），可引用确切段落。
- **导出 / 导入** 历史记录为 JSON（导入会校验并合并，日期较新者优先）。
- 如果 YouTube 的转录面板无法加载，则使用播放器字幕。

#### 面板

- **排序**：最新、最早、播放量、点赞、评论、分享、收藏、**outlier**（超过作者中位数的倍数）和时长。网站不提供的数据（例如 YouTube 的点赞）会被禁用。
- **类型**（Instagram、TikTok、Facebook）：视频、照片或轮播。**搜索** 按文本筛选，忽略重音和大小写。
- **Load**：最近 25 / 50 / 100 / 200 / 1000 / 自定义数量，或一个时间段（1 周、1 个月、3 个月、6 个月、1 年、全部）。**Stop** 可提前停止。YouTube 的日期是近似值（「2 年前」）。
- **Export .md**：每个帖子一个文件，或整批一个文件，按所选顺序包含已勾选的帖子；可只导出新帖子、暂停并重试失败项。Instagram、TikTok 和 Facebook 的笔记包含文案和数据；TikTok 有字幕时也会包含。YouTube 的笔记包含转录。
- **CSV** 和 **Excel**：已勾选帖子的表格（平台、作者、日期、类型、文本、数据、outlier、时长、链接）。
- **下载媒体**（Instagram、TikTok、Facebook）：把已勾选帖子的视频和照片下载到 `YouTube2MD/<author>/media/`。即使目标是其他文件夹，也总是保存到「下载」。
- **在页面中查看**：按当前顺序和筛选显示的缩略图网格，带所选指标和 outlier；单击即可打开帖子。**Copy links** 复制已勾选的链接。

每个 `.md` 的文件名为 `YYYY-MM-DD - 标题 [ID].md`。历史记录（`chrome.storage.local → exportedVideos`）避免重复，可在弹窗中查看和清除。

### 工作原理

- **YouTube**：转录来自 **显示转录** 面板，在隐藏的同源 iframe 中打开（内部 API 现在需要页面令牌）。文本会被清理（`[Music]`、`>>`），并按句末切分成 150-300 词的块。视频之间等待 0.6-1.5 秒。
- **Instagram、TikTok 和 Facebook**：`hook.js`（页面环境）复制页面本身向其 API 请求的 JSON 响应，`social.js` 通过 `platforms.js` 把它们转换为统一的帖子模型。除 TikTok 字幕外，不发出自己的请求。加载 = 像真人一样滚动页面。
- TikTok 下载带有 `Referer: https://www.tiktok.com/`（`rules.json` 中的规则），这是其 CDN 的要求。
- 如果其他扩展重命名下载文件，`background.js` 会通过 `onDeterminingFilename` 重新指定文件名；所有下载（包括媒体）都经过这一修正。
- 本地文件夹使用 File System Access。如果 Chrome 撤销权限，文件会保存到「下载」，弹窗会提供 **Authorize**。

### 限制

- Instagram、TikTok 和 Facebook 会不经通知更改其 API；Facebook 和 TikTok 按已知结构实现，应对照真实主页检查。如果某个网络不返回某个值（隐藏的点赞、收藏、Instagram 网格中的播放量），该列会留空。
- 你需要登录这些网络。

### 文件

| 文件 | 作用 |
| --- | --- |
| `manifest.json` | 权限、各网站脚本和请求头规则 |
| `parser.js` | YouTube 纯函数：JSON、播放量和相对日期、WebVTT、清理、分块、YAML、文件名 |
| `sort.js` | 纯函数：帖子模型、筛选、排序、outlier、CSV 和社交 `.md` |
| `platforms.js` | 纯函数：把 Instagram、TikTok 和 Facebook 响应转为统一模型 |
| `panel.js` | 共享面板（列表、加载、操作、页面内查看） |
| `content.js` | YouTube：随路由变化的按钮（SPA）、视频读取和面板数据源 |
| `hook.js` | 复制 Instagram、TikTok 和 Facebook 的网络响应（页面环境） |
| `social.js` | Instagram、TikTok 和 Facebook：收集帖子、「Sort」按钮、滚动加载 |
| `background.js` | 保存（文件夹或「下载」）、下载媒体并记录历史 |
| `offscreen.html/js` | 写入所选文件夹，生成 Blob 和 Excel 工作簿 |
| `lib/xlsx.full.min.js` | SheetJS 社区版（Apache-2.0），见 `lib/SHEETJS-LICENSE.txt` |
| `rules.json` | TikTok 下载所需的 `Referer` |
| `popup.html/css/js` | 小组件（每周目标、连续天数、资料库、outlier、平台）、设置和历史；也是选项页 |
| `stats.js` | 纯函数：根据历史计算弹窗数据 |

## 品牌

**YouTube2MD** 说明了它的用途：从视频到 Markdown。标志是一块海军蓝渐变的方形图块，上面有三条逐渐变短的文本线，就像一条正在被概括的笔记。界面统一使用直角和半透明玻璃面板。

<p align="center">
  <img src="./docs/imagenes/paleta-zh.png" alt="天空色调调色板：从 #00131F 到 #F1F8FC 的七种蓝色" width="760">
</p>

- **天空色调调色板**，单色蓝。Logo 和标志见 [`marca/`](marca/)。
- **浅色：** 背景 `#F1F8FC`，文字 `#00131F`，强调色 `#003D63`，数字 `#1D6390`（6.0:1）。主按钮 `#A6D7F0`，黑色文字。
- **深色：** 背景 `#00131F`，文字 `#F1F8FC`，强调色 `#A6D7F0`。所有文字对比度至少 4.5:1。
- **字体：** 标题用衬线体（Tiempos Headline，备用 Georgia）；正文用 Helvetica Neue、Inter 或 Arial。

## 技术栈

| 层 | 选择 |
| --- | --- |
| 扩展 | Chrome Manifest V3，原生 JavaScript，无框架、无构建 |
| 保存 | Chrome 下载或 File System Access（所选文件夹） |
| 数据 | `chrome.storage.local`（历史）和 IndexedDB（文件夹句柄） |
| Excel | SheetJS 社区版（Apache-2.0），打包在 `lib/` 中 |
| 测试 | `node test.mjs`，无依赖 |

## 安装

1. 从 [Releases](https://github.com/eyvercn/YouTube2MD/releases/latest) 下载 `YouTube2MD-1.0.0.zip` 并解压（或克隆本仓库）。
2. 打开 `chrome://extensions` 并开启 **开发者模式**。
3. **加载已解压的扩展程序** → 选择解压后的文件夹。
4. 在弹窗中，**Save to Downloads**（默认）保存到 `Downloads/YouTube2MD/<author>/`，无需任何权限。**Another folder** 保存到 `<所选文件夹>/YouTube2MD/<author>/`，不存在时会自动创建。Chrome 不允许直接选择「下载」「桌面」或「文档」本身，但它们里面的任何文件夹都可以。

纯函数测试：`node test.mjs`（测试数据在 `test/fixtures/`）。

本仓库中没有任何密钥或账号：扩展没有自己的服务器。

## 致谢与许可

由 **Eyver Gomez**（[@eyvercn](https://github.com/eyvercn)）制作。SheetJS 依其 Apache-2.0 许可分发（`lib/SHEETJS-LICENSE.txt`）。截图使用示例数据；iPhone 外框来自 Apple 样机。
