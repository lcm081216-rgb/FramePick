<p align="center">
  <img src="./build/icon.png" width="116" alt="帧取 FramePick 图标" />
</p>

<h1 align="center">帧取 FramePick</h1>

<p align="center">
  从视频中精准定位一瞬，把当前画面按原始分辨率导出为照片。
</p>

<p align="center">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows11&logoColor=white" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-22C55E" />
  <img alt="Local First" src="https://img.shields.io/badge/Processing-100%25%20Local-F59E0B" />
</p>

![帧取 FramePick 主界面](./docs/screenshots/main-ui.png)

## 这是什么

FramePick 是一个面向 Windows 的本地视频静帧导出工具。导入一个视频文件夹后，可以像浏览播放列表一样连续切换视频，停在想要的画面，然后把当前帧导出为 PNG 或 JPG。

它不依赖外部播放器，也不需要先把视频上传到云端。视频浏览、定位和截图全部在本机完成。

[查看图文使用说明](./docs/使用说明.html)

## 核心功能

| 功能 | 说明 |
| --- | --- |
| 文件夹导入 | 读取指定文件夹内的视频，可包含子文件夹 |
| 视频库 | 自然排序、搜索、缩略图、时长和文件大小 |
| 快速切换 | 单击任意视频，或使用“下一个/上一个”按钮 |
| 精准定位 | 进度条、前后 1 秒、前后 1 帧 |
| 原画质截图 | 使用视频原始分辨率，不包含播放器控件 |
| PNG / JPG | PNG 无损，JPG 支持质量调节 |
| 自定义命名 | 前缀、视频名和时间码，自动避免覆盖 |
| 快速导出目录 | 右上角随时更改截图保存位置 |
| 最近导出 | 查看并定位最近导出的照片 |
| 本地优先 | 全程离线处理，关闭窗口不留后台进程 |

## 使用流程

1. 打开 FramePick。
2. 点击“导入视频”，选择视频所在文件夹。
3. 在左侧视频库选择视频，使用进度条或逐帧按钮定位画面。
4. 在右侧选择 PNG 或 JPG，点击“截取当前帧”。
5. 点击右上角导出路径可随时切换输出文件夹。

更完整的界面说明、快捷键和常见问题：

- [HTML 图文使用说明](./docs/使用说明.html)
- [Markdown 快速说明](./docs/使用说明.md)

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 播放 / 暂停 | `Space` |
| 截取当前帧 | `C` |
| 下一个 / 上一个视频 | `N` / `P` |
| 前后 1 秒 | `←` / `→` |
| 前后 1 帧 | `Shift` + `←` / `→` |
| 上一个 / 下一个视频 | `↑` / `↓` |
| 全屏画面 | `F` |
| 导入视频文件夹 | `Ctrl` + `O` |
| 设置导出文件夹 | `Ctrl` + `E` |
| 搜索视频 | `Ctrl` + `K` |

## 视频格式

推荐使用 H.264 编码的 MP4 或 MOV。程序也能播放 Chromium 可解码的 WebM 等格式。

HEVC/H.265、ProRes 或部分特殊编码的视频可能无法预览。遇到这种情况时，界面会显示明确提示；可以先将视频转码为 H.264 MP4。

## 本地数据

程序优先将设置、缓存和默认导出目录放在 E 盘：

```text
E:\FramePickData\Profile     设置与最近导出记录
E:\FramePickData\Session     应用会话缓存
E:\FramePickData\Exports     默认截图目录
```

如果 E 盘不可用或空间不足，会自动尝试 D 盘。导出目录始终可以在程序右上角单独更改。

## 从源码运行

要求：

- Windows 10/11 x64
- Node.js 22+
- npm 10+

```powershell
npm install
npm run check
npm start
```

## 构建 Windows 程序

```powershell
npm run build
```

构建结果位于 `dist/FramePick-1.0.0-win-x64.exe`。

也可以构建未封装目录：

```powershell
npm run pack
```

将未封装目录安装到固定位置并添加开始菜单快捷方式：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-start-menu.ps1
```

## 项目结构

```text
FramePick/
├── .github/
│   ├── ISSUE_TEMPLATE/          Issue 表单
│   └── workflows/               Windows 自动构建
├── build/                       应用图标
├── docs/
│   ├── screenshots/             界面截图
│   └── 使用说明.html            独立图文手册
├── scripts/
│   ├── build-portable.ps1       便携版构建
│   ├── check-source.mjs         源码与敏感信息检查
│   └── create-icon.ps1          图标生成
├── src/
│   ├── main/                    Electron 主进程与 preload
│   └── renderer/                播放器界面与交互
├── package.json
└── README.md
```

## 设计与安全

- `contextIsolation: true`
- `nodeIntegration: false`
- 渲染进程只能通过 preload 白名单调用本地能力
- 自定义媒体协议支持 HTTP Range，保证视频可准确定位
- 不启动服务、不注册开机启动、不驻留托盘
- 关闭主窗口后同步退出

安全问题请参阅 [SECURITY.md](./SECURITY.md)。

## 已知限制

- 当前只提供 Windows x64 构建。
- 浏览器引擎无法解码的视频格式不能预览。
- 便携版未使用商业代码签名证书，Windows SmartScreen 可能提示“未知发布者”。

## 许可证

[MIT](./LICENSE)
