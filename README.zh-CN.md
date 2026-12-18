# theme-sync-fast 使用说明

只支持 Shopify **未发布的草稿主题**。需要 Node.js 22 或更高版本，无需 Shopify CLI。

## 安装

```sh
npm install -g theme-sync-fast
theme-sync-fast --help
```

## 在本地运行

在项目根目录执行 `npm test` 验证离线测试，执行 `theme-sync-fast --help` 查看帮助。也可以按 [英文说明](README.md) 在独立目录安装本地 npm 包。

在 [Theme Access](https://shopify.dev/docs/storefronts/themes/tools/theme-access) 创建专用密码，用密码管理器注入环境变量 `SHOPIFY_CLI_THEME_TOKEN`。不要把密码写进项目或命令参数。以下示例使用 Bash，请替换店铺域名、草稿 ID 和目录。

```bash
target=(--store example.myshopify.com --theme 123456789 --path ../my-draft)
theme-sync-fast pull "${target[@]}"
theme-sync-fast status "${target[@]}"
theme-sync-fast push "${target[@]}" --only assets/base.css
```

- 首次拉取请使用空目录。之后只下载有变化的文件，保留本地编辑。发现冲突时，请另拉一份到空目录进行比较。
- `status` 只检查远端清单中的文件。新增本地文件需要在上传时指定。
- `push` 默认预览。确认后在原命令末尾加 `--apply` 才写入草稿。用多个 `--only` 指定多个文件，不支持通配符。工具不执行构建、Theme Check、删除或发布。
- 默认最多 8 批并发，可用 `--concurrency 4` 降低。限流时逐级减半，最低 1 批。每批最多读取 10 个文件，上传 50 个文件，按约 8 MiB 拆分。
- 在主题项目的 `.gitignore` 中加入 `.theme-sync-fast/`。该目录包含同步快照、旧文件备份和操作记录，请勿提交或分享。一个工作目录只对应一个店铺和一个草稿。
- 只有回读 SHA-256 一致才更新上传基线。上传超时不会自动重发，部分文件可能已写入，请先在空目录拉取核对，再决定如何恢复。执行期间避免他人同时编辑或发布主题。

采用 MIT 许可。真实上传前请先在独立测试草稿中验证。
