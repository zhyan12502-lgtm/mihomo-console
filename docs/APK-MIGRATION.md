# Android v1.0 构建与验收

包名为 `local.mihomo.console`，首版 versionCode 为 1。工程使用 Capacitor 7.6.11、JDK 21、SDK 35 和 Gradle Wrapper 8.11.1。APK 自带 dist，安装后可停止 Vite。手机上的 Mihomo 需要单独运行。

## GitHub Actions

将项目放入自己的 GitHub 仓库后，在 Actions 中选择 **Build Android APK → Run workflow**。手动选择 debug 或 release，也可推送 v 开头的标签触发 release。仓库的 Actions secrets 需使用以下名称。

| 名称 | 内容 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 完整签名库文件的 Base64 |
| `ANDROID_KEYSTORE_PASSWORD` | 签名库密码 |
| `ANDROID_KEY_ALIAS` | 签名条目别名 |
| `ANDROID_KEY_PASSWORD` | 签名私钥密码 |

release 的四项齐全时生成个人签名 APK。缺任一项或选择 debug 时生成 Debug APK。配置齐全但签名失败会令工作流失败。工作流校验签名、记录文件名、字节数和 SHA-256，并保留 APK artifact 14 天。下载 artifact 后解压安装。跨云端运行的 debug 签名可能不同，覆盖升级请使用同一份个人签名库，后续发行递增 versionCode。

## Windows 11 PowerShell

安装 Node 24、Temurin 21、Android SDK Platform 35 与 Build Tools 35.0.0。设置好 JAVA_HOME 和 ANDROID_HOME，在项目根目录运行。

```powershell
npm ci
npm test -- --run
npm run test:proxy
npm run build
npx cap sync android
Push-Location android
.\gradlew.bat :app:assembleDebug
Pop-Location
```

正式版通过当前进程环境提供 `RELEASE_STORE_FILE`（绝对路径）、`RELEASE_STORE_PASSWORD`、`RELEASE_KEY_ALIAS` 和 `RELEASE_KEY_PASSWORD`，签名库放在项目外。准备好四项后运行。

```powershell
Push-Location android
.\gradlew.bat :app:assembleRelease
$apk = 'app\build\outputs\apk\release\app-release.apk'
& "$env:ANDROID_HOME\build-tools\35.0.0\apksigner.bat" verify --verbose --print-certs $apk
Get-FileHash $apk -Algorithm SHA256
Pop-Location
```

Debug 产物位于 `android/app/build/outputs/apk/debug/app-debug.apk`。安装时允许对应下载来源。请妥善备份个人签名库和密码。

## 手机验收

1. 停止开发服务，打开 APK。到设置确认控制器 origin 与 Secret。默认地址为 `http://127.0.0.1:9090`。若实际为 HTTPS，填写证书 SAN 匹配的回环地址，在 Android 安装签发该证书的可信 CA。只有 localhost 与 127.0.0.1 信任用户 CA 并允许明文。WS 如受内核 Origin 配置限制，可允许本应用的 `http://localhost` 来源。
2. 含斜杠、Emoji 的策略组应可测速和切换。确认一次回读及受影响连接清理。锁屏恢复后检查流量与连接列表，再测试软键盘、系统手势区与返回键。
3. 设置默认仅在当前会话使用 Secret。主动勾选并保存后，Android 将凭据绑定控制器并用 Keystore 加密。重启应用检查自定义场景与设置，分别验证记住和仅本次会话。设备设置中的“清除应用数据”和卸载都会清除应用存储。
4. 拒绝 WebSocket 并保持 REST 可用。两次失败后顶栏应显示估算，取得两个累计读数后显示速率。恢复 WS 后应切回实时流量。
5. 打开体检核对应用默认出口与指定节点探测。设置页或体检抽屉清除出口 IP 缓存后可保留节点测速记录。
