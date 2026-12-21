# theme-sync-fast 使用说明

正式主题和草稿主题都支持拉取、检查差异、预览和上传。0.3.0 支持在每个目录独立配置拉取和上传。工具不会发布或删除主题，无需安装 Shopify CLI。

## 1. 获取密码、店铺域名和主题 ID

1. 安装 [Node.js](https://nodejs.org/) 22 或更高版本，执行 `node -v` 确认版本。
2. 在目标店铺后台安装或打开 [Theme Access](https://apps.shopify.com/theme-access)，点 **Create theme password**，填写开发者姓名和邮箱，点 **Create password**。在 7 天内打开邮件链接，密码只能查看一次，请存入密码管理器。[官方说明](https://shopify.dev/docs/storefronts/themes/tools/theme-access)
3. 到 **设置 → 域名**，复制店铺原始的 `*.myshopify.com` 域名，不带协议和路径。不要填自定义商城域名。
4. 到 **在线商店 → 主题**，在当前主题或主题库中找到目标主题，打开主题编辑器。地址如 `admin.shopify.com/store/example/themes/123456789/editor`，其中 `123456789` 是主题 ID。

## 2. 安装和拉取

在一个可信的工作目录里逐条执行。请替换域名和主题 ID，示例中 `123456789` 代表正式主题，`987654321` 代表草稿。只需一个主题时跳过另一条拉取命令。首次使用空目录，两个主题分别保存在 `live` 和 `draft` 文件夹。看到密码提示时粘贴 Theme Access 密码，输入不会显示。

### Mac 终端（zsh）

```zsh
npm install -g theme-sync-fast@0.3.0
theme-sync-fast --help
read -rs 'SHOPIFY_CLI_THEME_TOKEN?Theme Access password: '
echo
export SHOPIFY_CLI_THEME_TOKEN
theme-sync-fast pull --store example.myshopify.com --theme 123456789 --path ./live
theme-sync-fast pull --store example.myshopify.com --theme 987654321 --path ./draft
theme-sync-fast status --store example.myshopify.com --theme 123456789 --path ./live
```

### Windows（PowerShell）

```powershell
npm.cmd install -g theme-sync-fast@0.3.0
theme-sync-fast.cmd --help
$secret = Read-Host 'Theme Access password' -AsSecureString
$env:SHOPIFY_CLI_THEME_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
$secret.Dispose()
theme-sync-fast.cmd pull --store example.myshopify.com --theme 123456789 --path ./live
theme-sync-fast.cmd pull --store example.myshopify.com --theme 987654321 --path ./draft
theme-sync-fast.cmd status --store example.myshopify.com --theme 123456789 --path ./live
```

查看输出中的 `role`，`MAIN` 是正式主题，`UNPUBLISHED` 是草稿。命令按 ID 选择主题，如更换正式主题，请重新获取 ID 并换一个目录。当前终端的子进程可读取密码，用完后 Mac 执行 `unset SHOPIFY_CLI_THEME_TOKEN`，PowerShell 执行 `Remove-Item Env:SHOPIFY_CLI_THEME_TOKEN`。

## 3. 分别配置拉取和上传

未配置时，正式和草稿都能拉取，只有草稿能预览和上传。命令行和 Node.js 库都会读取 `--path` 或 `directory` 指定目录下的 `theme-sync-fast.json`。例如在 `./live/theme-sync-fast.json` 中开启正式主题上传。不要把密码写入配置。

```json
{
  "store": "example.myshopify.com",
  "theme": "123456789",
  "role": "MAIN",
  "pull": true,
  "push": true
}
```

五个字段都要填写。店铺、主题 ID 字符串和 Shopify 返回的角色必须匹配。草稿请填自己的 ID 和 `UNPUBLISHED`。关闭 `push` 会禁止预览和上传。关闭 `pull` 会禁止拉取到本地，仍可执行 `status` 和上传所需的远程校验。配置只在该目录内对本工具生效，不会修改 Shopify 账号权限。

**正式主题上传后会直接影响店铺。** 先拉取再编辑，执行第一条预览，核对角色和文件清单后再执行第二条。

```sh
theme-sync-fast push --store example.myshopify.com --theme 123456789 --path ./live --only assets/base.css
theme-sync-fast push --store example.myshopify.com --theme 123456789 --path ./live --only assets/base.css --apply
```

## 4. 单文件拉取和草稿上传

第一条只拉取正式主题的指定文件。修改草稿目录中的文件后，执行第二条预览，确认后才执行第三条上传。请用实际文件路径替换 `assets/base.css`。Windows 可将命令名替换为 `theme-sync-fast.cmd`。

```sh
theme-sync-fast pull --store example.myshopify.com --theme 123456789 --path ./live --only assets/base.css
theme-sync-fast push --store example.myshopify.com --theme 987654321 --path ./draft --only assets/base.css
theme-sync-fast push --store example.myshopify.com --theme 987654321 --path ./draft --only assets/base.css --apply
```

## 测速记录

同一台电脑、同一份草稿的对比中，Shopify CLI 两次都在 150/441 个文件时连接中断，分别耗时 189.44 秒和 212.96 秒。最初的直连脚本用 13.68 秒拉完 441 个文件。这个结果只代表当次环境，无法据此计算完整下载的提速倍数。

## 使用注意事项

- 首次拉取请使用空目录。之后只下载有变化的文件，保留本地编辑。发现冲突时，请另拉一份到空目录进行比较。
- `status` 只检查远端清单中的文件。新增本地文件需要在上传时指定。
- `push` 默认预览。确认后在原命令末尾加 `--apply` 才写入所选主题。用多个 `--only` 指定多个文件，不支持通配符。工具不执行构建、Theme Check、删除或发布。
- 默认最多 8 批并发，可用 `--concurrency 4` 降低。限流时逐级减半，最低 1 批。每批最多读取 10 个文件，上传 50 个文件，按约 8 MiB 拆分。
- 在主题项目的 `.gitignore` 中加入 `.theme-sync-fast/`。该目录包含同步快照、旧文件备份和操作记录，请勿提交或分享。一个工作目录只对应一个店铺和一个主题。
- 只有回读 SHA-256 一致才更新上传基线。上传超时不会自动重发，部分文件可能已写入，请先在空目录拉取核对，再决定如何恢复。执行期间避免他人同时编辑或发布主题。

采用 MIT 许可。真实上传前请先在独立测试草稿中验证。
