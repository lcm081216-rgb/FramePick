# 贡献指南

感谢改进 FramePick。

## 开发环境

- Windows 10/11 x64
- Node.js 22 或更高版本
- npm 10 或更高版本

```powershell
npm install
npm run check
npm start
```

## 提交前检查

```powershell
npm run check
npm run smoke
```

涉及视频播放、截图导出或退出流程的修改，应使用真实视频验证：

- 导入包含多个视频的文件夹
- 拖动时间轴和逐帧定位
- 分别导出 PNG 与 JPG
- 切换下一个视频
- 关闭窗口后确认没有残留进程

## 代码约定

- 保持渲染进程无 Node 权限，所有文件系统操作通过 preload 白名单进入主进程。
- 不提交密钥、个人设置、测试视频、安装目录或构建产物。
- 用户可见文字使用清晰、自然的简体中文。
- 提交前运行 `git diff --check`。
