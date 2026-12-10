# live2d-rigslots

A modular character rig for Live2D Cubism with swappable hair, eyes, and outfits.

角色拼装台从 Modelboard 的「PSD 原始图层（已建模）」读取分组、网格、遮罩和参数绑定，生成可独立托管的网页。打开时先显示默认搭配的预览图，再加载这套搭配所用的网格和贴图。运行网页只需要静态文件。

## 本地运行

使用 Node.js 22 或更高版本。在已导入素材的工程中运行 `npm run dev`，然后打开 [角色拼装台](http://localhost:7916/)。设置 `PORT` 环境变量可以更改端口。

- 点击「随机组装」或按 R，同时抽取各部位。每个部位先抽人物来源，再抽对应款式。
- 悬停或按住部件时会显示矩形框。点击或向左拖动换下一款，向右拖动换上一款。在组件库展开部位并点击缩略图可选指定款式，也能选中被头发遮挡的五官。头饰与发型同属一套时会随发型切换，单独混搭的头饰会保留。
- 参数面板显示全部参数。画板中成对的参数共用二维网格，可同时拖动两个轴或输入数值。单个参数可用滑块调节，换件会保留当前姿态。
- 参数面板右上角可开启呼吸和随机动作。随机动作包含转头、视线移动、眨眼、身体转动和摆臂。动作按当前搭配的绑定播放，手动调参期间会暂停。关闭预览回到手动姿态，重置会停止预览并恢复默认值。
- 半身视图将脸型底边中点对齐舞台中心。全身视图将同一点对齐横向中心、距顶部四分之一处。取景基于脸型的中立姿态，同一视图换件时保持缩放。组件库在舞台左侧，各部位可以独立展开或收起。手机上组件库和参数面板位于舞台下方。
- 页脚可切换简体中文和 English、日间和夜间模式。默认使用简体中文和夜间模式，浏览器会记住选择。

## 导入画板

`.local/`、默认生成的模型包 `public/rig/` 和构建产物 `dist/` 已加入 Git 忽略规则。新检出的工作副本需要先导入画板。将画板工程备份 ZIP 或解包后的目录放在 `.local/`，并在匹配的画板编辑器源码仓库中安装其项目依赖。解包目录应包含 `board-backup.json` 和 `assets/`。

```sh
npm run import:board -- --input .local/modelboard.zip --editor /path/to/board-editor-checkout
npm run dev
```

默认读取 `frame-1`，可用 `--frame` 指定其他模型画板。导入器识别本项目画板的部位与角色分组名，组合前发、后发和发影，保留身体套装的互斥手姿。新增命名规则可修改 `scripts/board-catalog.mjs`。导入阶段从画板编辑器编译相同的网格变形计算逻辑，并校验每张使用的源贴图。

本机组件库覆盖发型、眼睛、眉毛、嘴巴、脸型、身体、头饰、耳部和鼻子，共 72 个选项（含无头饰）。默认搭配是 Haru 连衣裙、自然垂臂，头饰为「无头饰」。款式按部位加载，前一个款式会持续显示至新款式可用。

该画板共定义 32 个参数，30 个至少绑定到一个可选部件，默认 Haru 搭配绑定其中 25 个。「脸颊」和「缎带切换」在这些部件上没有绑定，面板会置灰。Haru 和 Hibiki 的可选腮红沿用画板的默认隐藏状态。

导入 Haru 和 Hibiki 的眼睛时，上下眼睑的肤色图层会作为遮罩使用，让当前脸型的肤色透出，同时保留眨眼遮挡。嘴巴的唇线和唇色经处理后叠在当前脸型上，原有的上下唇轮廓用于遮挡口腔。

## 静态构建

```sh
npm run build
PORT=7917 npm run preview
```

`dist/` 可部署在域名根目录或带尾斜杠的子路径。刷新画板素材后重新导入、构建即可。构建只复制当前清单引用的部件、预览和贴图，历史导入留在本机的缓存文件不会进入产物。

面向公开展示时，可单独生成只含获准拆件、混搭与分发的素材包。下面的 `original` 代表画板里名为「原版」的分组，实际使用时替换成已确认授权的来源。详见[开源许可](#开源许可)。

```sh
npm run import:board -- --input .local/modelboard.zip --editor /path/to/board-editor-checkout --include original --out .local/release-rig
npm run build -- --pack .local/release-rig
```

`--include` 可从 `original`、`haru`、`hibiki`、`mao`、`model-7202`、`model-7601`、`avatar` 中选择多个来源，用逗号分隔。`model-7202` 提供眼睛。所选来源合计需要覆盖九个部位，头饰允许选「无头饰」。旧模型包若包含已移除的部件，重新导入原画板备份即可更新。

## 验证

`npm test` 检查换件、随机组合和构建文件范围。已导入素材时还会校验整个包的文件摘要、网格索引、遮罩引用和部件顺序。把匹配的解包备份放到 `.local/board/`，或设置 `RIGSLOTS_SOURCE` 指向其 `board-backup.json`，可逐顶点对照原画板的中性、眨眼转头和组合极值姿态。可用 `RIGSLOTS_PACK` 指向另一模型包。

在完整演示已运行、画板仓库有 Playwright 和 Chromium 时，可运行以下浏览器回归。

```sh
BOARD_EDITOR_ROOT=/path/to/board-editor-checkout RIGSLOTS_URL=http://localhost:7916 npm run test:browser
```

## 开源许可

本仓库的原创代码和文档采用 MIT 许可证。分发副本或主要部分时须附上版权声明和许可证。见 [LICENSE](LICENSE)。

画板备份、角色模型、PSD、贴图及生成的图集、缩略图和预览遵循各自来源的授权。Haru、Hibiki 和 Mao 等 Live2D 示例素材的使用、修改和分发遵循 Live2D 的协议及适用的角色条款。[Live2D Cubism 示例素材使用条款](https://www.live2d.com/zh-CHS/learn/sample/model-terms/)

导入器会将 `--editor` 指定的画板编辑器的网格变形代码编译进模型包的 `engine.*.js`。其中的编辑器代码及依赖遵循各自的许可证。公开发布模型包或静态站点时，请确认相关素材和运行时代码的授权覆盖实际用途，并附上所需的许可证和署名。
