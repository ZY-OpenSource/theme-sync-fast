# theme-sync-fast 使用说明

## 新用户快速上手

**首次配置只需执行一次 `login`，它会自动打码，无需再执行 `protect`。**

1. **准备资料。** 安装 Node.js 22 或更高版本。按[第 1 节](#1-获取密码店铺域名和主题-id)获取 Shopify Theme Access 密码、原始店铺域名和主题 ID。
2. **安装工具。** 在终端执行 `npm install -g theme-sync-fast@0.6.2`。
3. **先建配置。** 进入主题项目根目录，首次拉取建议使用空目录。新建 `theme-sync-fast.json`，从[第 3 节](#3-分别配置拉取和上传)选一组示例，填写完整域名和主题 ID。不要填写密码，也不要自己加星号。
4. **登录并自动打码。** 在同一目录执行 `theme-sync-fast login`，按提示输入 Theme Access 密码。工具将完整信息保存到本机凭据库，核对成功后自动打码配置中的域名、密码和两个主题 ID。
5. **检查并拉取。** 执行 `theme-sync-fast status` 验证访问，再执行 `theme-sync-fast pull` 拉取主题。只读项目到此结束。
6. **按需上传。** 允许上传的项目修改文件后，先执行 `theme-sync-fast push` 预览。确认目标和文件清单后，执行 `theme-sync-fast push --apply` 上传。

**什么时候单独用 `protect`？** 例如你先保存了密码，后来才创建配置文件，或想更新旧配置的打码格式。只要本机已保存该店铺的密码，或已设置对应的 `SHOPIFY_CLI_THEME_TOKEN`，就可以在配置目录执行 `theme-sync-fast protect`，无需重新输入密码。

## 工具简介

**0.6.2 更新**　少量文件上传时也会自动并发分批。例如，11 个小文件默认分成 8 批，使用 `--concurrency 4` 则分成 4 批。

正式主题和草稿主题都支持拉取、检查差异、预览和上传。每个目录都能独立配置拉取和上传。工具不会发布或删除主题，无需安装 Shopify CLI。

## 1. 获取密码、店铺域名和主题 ID

1. 安装 [Node.js](https://nodejs.org/) 22 或更高版本，执行 `node -v` 确认版本。
2. 在目标店铺后台安装或打开 [Theme Access](https://apps.shopify.com/theme-access)，点 **Create theme password**，填写开发者姓名和邮箱，点 **Create password**。在 7 天内打开邮件链接，密码只能查看一次，请存入密码管理器。[官方说明](https://shopify.dev/docs/storefronts/themes/tools/theme-access)
3. 到 **设置 → 域名**，复制店铺原始的 `*.myshopify.com` 域名，不带协议和路径。不要填自定义商城域名。
4. 到 **在线商店 → 主题**，在当前主题或主题库中找到目标主题，打开主题编辑器。地址如 `admin.shopify.com/store/example/themes/123456789/editor`，其中 `123456789` 是主题 ID。

## 2. 安装

```sh
npm install -g theme-sync-fast@0.6.2
```

Mac、Windows 和 Linux 使用相同的命令。PowerShell 如遇脚本执行限制，可用 `theme-sync-fast.cmd`。已有 0.4.0 或 0.5.0 配置的项目可直接跳到第 4 节。

## 3. 分别配置拉取和上传

进入主题项目根目录。首次拉取建议用空目录。新建 `theme-sync-fast.json`，选下面一组示例，填入第 1 节取得的完整域名和主题 ID。示例中 `123456789` 是正式主题，`987654321` 是草稿。密码由第 4 节的 `login` 单独保存。初始配置不填密码。

如果不想把完整店铺域名和主题 ID 提交到 Git，请在首次提交前将 `theme-sync-fast.json` 和 `.theme-sync-fast/` 加入 `.gitignore`。已跟踪的文件仍会被 Git 记录。

| 字段 | 怎么填 |
| --- | --- |
| `theme` | 用引号包住主题 ID，指定操作哪个主题。 |
| `role` | 填写预期的主题状态。`MAIN` 表示当前正式主题，`UNPUBLISHED` 表示未发布的草稿。 |
| `enabled` | 用 `true` 或 `false` 分别控制拉取和上传。禁用上传也会禁止上传预览。即使禁用某个方向，也要填全三个字段。 |

**为什么还要填 `role`？** 如果你把草稿发布成正式主题，它的 ID 没变，但状态变成了 `MAIN`。工具读取上传目标时发现与配置中的 `UNPUBLISHED` 不符，就会停止，避免误改线上店铺。此时请核对新的草稿 ID。`role` 不会发布主题，也不会授予上传权限。

### 示例一　只拉取正式主题

```json
{
  "store": "example.myshopify.com",
  "pull": { "enabled": true, "theme": "123456789", "role": "MAIN" },
  "push": { "enabled": false, "theme": "123456789", "role": "MAIN" }
}
```

### 示例二　拉取和上传同一个草稿

```json
{
  "store": "example.myshopify.com",
  "pull": { "enabled": true, "theme": "987654321", "role": "UNPUBLISHED" },
  "push": { "enabled": true, "theme": "987654321", "role": "UNPUBLISHED" }
}
```

### 示例三　从正式主题拉取，上传到草稿

```json
{
  "store": "example.myshopify.com",
  "pull": { "enabled": true, "theme": "123456789", "role": "MAIN" },
  "push": { "enabled": true, "theme": "987654321", "role": "UNPUBLISHED" }
}
```

示例三的拉取和上传分别保存快照。第 4 节介绍如何检查草稿原有的差异。

### 兼容旧版单主题配置（直接上传正式主题）

未配置时，正式和草稿都能拉取，只有草稿能预览和上传。旧版五字段配置仍可使用。下面的例子在 `theme-sync-fast.json` 中明确开启正式主题上传。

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

**正式主题上传后会直接影响店铺。** 保护前核对完整主题 ID，上传前核对预览结果。

## 4. 登录一次，日常使用短命令

在配置所在目录执行一次。按提示粘贴 Theme Access 密码，输入时隐藏。更换密码时再执行一次。

```sh
theme-sync-fast login
```

**只需单独打码时**，如果本机已保存该店铺的密码，或已设置对应的 `SHOPIFY_CLI_THEME_TOKEN`，可改用下面的命令。刚执行过 `login` 的新用户请跳过。

```sh
theme-sync-fast protect
```

有配置文件时，`login` 和 `protect` 会把完整域名、两个主题 ID 和密码保存到本机，回读核对成功后才替换 `theme-sync-fast.json`。macOS 使用钥匙串，Windows 使用当前用户的 DPAPI 加密文件，Linux 使用 Secret Service（需要 `/usr/bin/secret-tool`）。用 `status` 验证店铺访问。

**以下是示例三完成保护后的样子，不能直接复制当作初始配置。**

```json
{
  "profile": "0123456789abcdef0123456789abcdef",
  "store": "****.myshopify.com",
  "password": "shptka_****A1B2",
  "pull": { "enabled": true, "theme": "****6789", "role": "MAIN" },
  "push": { "enabled": true, "theme": "****4321", "role": "UNPUBLISHED" }
}
```

- `password` 是 **Shopify Theme Access 密码**的打码提示，只显示 `shptka_` 前缀和末四位。首次设置或更换密码时，运行 `theme-sync-fast login`，按提示输入 Theme Access 应用生成的完整密码。请勿输入 Shopify 账号登录密码，也不要手动填写此字段。
- `profile` 是本机凭据的随机编号。店铺域名隐藏首段，主题 ID 只显示末四位。已有 0.6.0 配置的用户可运行一次 `theme-sync-fast protect`，使用已保存的凭据更新打码格式。
- 可修改 `enabled` 控制对应方向。不要手改编号、打码字段或角色。切换主题、换电脑或丢失凭据时，按第 3 节重新填写完整配置，再运行 `login`。旧凭据不会自动撤销。
- 受保护的配置必须能读取本机凭据，读取失败会停止。环境变量优先提供请求密码，不能恢复隐藏的目标。CI 可使用未打码的本地配置和环境变量。
- 打码不会清除 Git 历史或快照。请忽略配置和 `.theme-sync-fast/`。不要把完整密码写入 JSON 或提交到 Git。

### 拉取和检查

```sh
theme-sync-fast pull
theme-sync-fast status
```

默认使用当前目录，切换目录可用 `--path ./work`。配置中已有店铺和主题，无需重复输入。手动传入的 `--store` 和 `--theme` 必须与对应方向一致。`status` 检查拉取来源。终端显示 `****.myshopify.com` 和 `****6789`。保护后的配置也会打码。快照和 Node.js 库仍使用完整值。

### 预览和上传

只读项目到此结束。允许上传的项目先全量拉取一次，再编辑本地文件并预览。

```sh
theme-sync-fast push
```

默认扫描八个主题目录下常用格式的修改和新增文件，包括 Liquid、JSON、JS、CSS、图片和字体。不会扫描项目根目录的配置、隐藏文件或源码映射文件。不会删除远端文件。工具不读取 Git 忽略规则，也不执行构建，请核对 `changes`、`role` 和目标主题。

跨主题时，未改动的来源文件会列在 `sourceUnchanged` 中并跳过。首次上传每个改动文件前必须先预览，以记录目标状态。`targetDifferences` 表示目标与来源快照已有差异。**上传会替换整个文件**，请先手动合并需要保留的内容。目标在预览后被改动会阻止上传。

确认后执行下方命令。它会重新扫描，预览后新增的改动也可能被上传。

```sh
theme-sync-fast push --apply
```

只操作指定文件时，可用 `--only`。例如只预览一个样式文件。

```sh
theme-sync-fast push --only assets/base.css
```

## 测速记录

同一台电脑、同一份草稿的对比中，Shopify CLI 两次都在 150/441 个文件时连接中断，分别耗时 189.44 秒和 212.96 秒。最初的直连脚本用 13.68 秒拉完 441 个文件。这个结果只代表当次环境，无法据此计算完整下载的提速倍数。

## 使用注意事项

- 首次拉取请使用空目录。之后只下载有变化的文件，保留本地编辑。发现冲突时，请另拉一份到空目录进行比较。
- `status` 只检查远端清单中的文件。可通过 `push` 预览新增文件。
- `push` 默认预览。确认后在原命令末尾加 `--apply` 才写入所选主题。用多个 `--only` 指定多个文件，不支持通配符。工具不执行构建、Theme Check、删除或发布。
- 默认最多 8 批并发，可用 `--concurrency 4` 降低。限流时逐级减半，最低 1 批。每批最多读取 10 个文件，上传 50 个文件，按约 8 MiB 拆分。
- 如果按上限打包后仍有空闲并发名额，工具会按编码后的文件大小从大到小分配，优先放入数据量最小的批次。例如 11 个小文件默认分成 8 批，使用 `--concurrency 4` 则分成 4 批。各批写入前单独复查，读写共用同一并发上限。
- 在主题项目的 `.gitignore` 中加入 `.theme-sync-fast/`。该目录包含同步快照、旧文件备份和操作记录，请勿提交或分享。一个工作目录只对应一个店铺和一个拉取来源。
- 只有回读 SHA-256 一致才更新上传基线。上传超时不会自动重发，部分文件可能已写入，请先在空目录拉取核对，再决定如何恢复。执行期间避免他人同时编辑或发布主题。

采用 MIT 许可。真实上传前请先在独立测试草稿中验证。
