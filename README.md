# Rui 的 Pi Roam 插件

按 Pi Roam 的多插件仓库布局组织。根目录的 `package.json` 通过 `chord.plugins: ["plugins/*"]` 发现插件，共用开发依赖和锁文件。每个插件目录有自己的 `plugin.json`、`plugin.ts`、所需 facet 和 `README.md`。

| 插件 | 功能 |
| --- | --- |
| [rui-theme](plugins/rui-theme/README.md) | 浅深色主题、自适应标题栏、左侧项目树和会话内的子智能体入口 |
| [rui-bots](plugins/rui-bots/README.md) | 弹窗创建 Bot，左栏管理会话，首条消息自动命名，独立会话和项目分别授权记忆 |
| [rui-learning](plugins/rui-learning/README.md) | Learning 应用：和 AI 定课、按节上课、里程碑解锁章节、进度持久化可续学 |

## 本地开发

需要 Node 26.15.1 或更新版本。本仓库使用 Pi Roam 1.12.0 验证。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

在 Pi Roam 的「插件 → 添加插件」里选择本仓库根目录。改完本地插件后，点击 Plugins 页的 **Apply** 重新加载。新增插件时在 `plugins/` 下添加一个目录，并在这个 README 中登记入口。

[Pi Roam 多插件布局](https://github.com/earendil-works/pi/blob/v1.12.0/apps/roam/docs/plugins.md)
