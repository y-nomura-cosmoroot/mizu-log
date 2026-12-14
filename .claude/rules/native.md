---
paths:
  - "src/native/**"
  - "android/**"
  - "patches/**"
  - "capacitor.config.ts"
---

# Android 版（Capacitor 8）と通知

計画と決定事項は [docs/plans/06-android-app-reminders.md](../../docs/plans/06-android-app-reminders.md)。
ここには実装中にハマった点だけを置く。

## ビルドしてエミュレーターに入れる

```powershell
npm run android:sync
cd android; .\gradlew.bat assembleDebug --console=plain; cd ..   # SDK の場所は android/local.properties
$adb="C:\Android\Sdk\platform-tools\adb.exe"   # adb は PATH に無い
& $adb install -r android\app\build\outputs\apk\debug\app-debug.apk
& $adb shell am start -n jp.ynomura.mizulog.debug/jp.ynomura.mizulog.MainActivity
```

- スクリーンショットは Bash で `adb exec-out screencap -p > file.png`。PowerShell のリダイレクトはバイナリを壊す
- `adb shell cmd notification ...` でキーに `|` を含むときは、リモートのコマンド全体を `"..."` で、キーを `'...'` で囲む（端末側のシェルで分割される）

### エミュレーターが固まったとき

- 症状: `adb devices` には出るが `adb shell echo x` が返らない、`adb emu kill` も効かない。
  PC の空きメモリ不足のときに起きた（落ちたときのクラッシュ情報に free_ram 565MB と残っていた）。
  `.\gradlew.bat --stop` で Gradle デーモンを止めると約750MB 空く（次のビルドで自動的に立ち上がる）
- 起動し直すときは `emulator -avd Pixel_8 -no-snapshot-load -no-snapshot-save`（コールドブート）。
  保存済みのスナップショット（default_boot）を読むと、端末の中身がその時点まで戻る。コールドブートならアプリの記録と通知チャンネルの設定は残る
- 起動したのに立ち上がらず、ログに `Showing crashdialog to get consent.` が出ていたら、前回のクラッシュレポートを Google に送るか尋ねるダイアログの返事待ちで止まっている。
  送らずに `%LOCALAPPDATA%\Temp\AndroidEmulator\emu-crash-*.db\reports\*.dmp` を別の場所へ移してから起動し直す
- `adb emu kill` が効かずにエミュレーターのプロセスを止めたときは、直前に入れたアプリが消えていることがある（アプリの記録は残っていた）。
  `adb shell pm list packages mizulog` で確かめて入れ直す
- **E2E（`npx playwright test`）の前にはエミュレーターを止める**（約3.8GB 空く）。動かしたままだとビルドが遅くなり、
  webServer の 300 秒タイムアウトや、終了時の `browserContext.close: Protocol error` で落ちる（2026-12 に全体で13分かかり2件落ちた）。
  ユーザがエミュレーターを使っていることがあるので、止める前に確かめる

### WebView の中を PC から調べる（値・DOM・スクロール位置）

PC の Chrome の `chrome://inspect/#devices` でも開けるが、Claude からは DevTools のプロトコルで JS を実行して値を取る。

```bash
ADB=/c/Android/Sdk/platform-tools/adb.exe
P=$($ADB shell pidof jp.ynomura.mizulog.debug | tr -d '\r')   # 入れ直すと pid が変わるので毎回取る
$ADB forward tcp:9333 localabstract:webview_devtools_remote_$P
curl -s http://localhost:9333/json        # webSocketDebuggerUrl を控える
node eval.mjs "<webSocketDebuggerUrl>" 'JSON.stringify({ y: scrollY, h: innerHeight })'
$ADB forward --remove tcp:9333            # 終わったら外す
```

`eval.mjs`（scratchpad に置く。Node 22 の標準 `WebSocket` で `Runtime.evaluate` を送るだけ）:

```js
const [url, expr] = process.argv.slice(2);
const ws = new WebSocket(url);
ws.onopen = () =>
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise: true } }));
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id === 1) { console.log(JSON.stringify(d.result)); ws.close(); }
};
```

CSS の当て方を試すだけなら、ここから `element.style.xxx = ...` を当ててスクリーンショットを撮れば、APK を作り直さずに見た目を確かめられる。

- プラグインの異常（返事をしない・エラー・決まった値）を試すときは、`window.Capacitor.nativePromise(pluginId, methodName, options)` を差し替える
  （例: `LocalNotifications` の `getAll` に終わらない Promise を返す）。起動し直すと消える
- エミュレーターの WebView は 133 なので、SystemBars の `insetsHandling: "css"` が効かない（140 以上で効く）。画面はバーの内側に収まり、`--safe-area-inset-*` は 0。
  実機（140 以上）で画面がバーの下まで広がって起きるずれ（`100vh` にバーの高さが入るなど）は、エミュレーターでは再現しない。
  CDP で `document.documentElement.style.setProperty("--safe-area-inset-top", "…px")`（`-bottom` も）を当てて確かめる
- 狭い画面は `adb shell wm density 480`（幅 360px）・`540`（320px）で試し、`adb shell wm density reset` で戻す

## リリース版（署名・配布）

配布の手順は [README の「Android 版」](../../README.md)、患者さん向けの手順書の下書きは [docs/guide/patient-guide.md](../../docs/guide/patient-guide.md)。

- アプリ ID（`jp.ynomura.mizulog`）と `capacitor.config.ts` の appId を変えない。`android.scheme` / `server.hostname` も足さない
  （localStorage の保存先が変わり、端末の記録が読めなくなる）
- 署名鍵 `android/mizulog-release.jks` と `android/keystore.properties` は git に入れない（.gitignore 済み）。無くすと更新版を入れられない
- 配布のたびに `android/app/build.gradle` の versionCode を上げてから `npm run android:apk`。
  keystore.properties が無いと Gradle が止まる（未署名の APK を作らない。`build.gradle` の `gradle.taskGraph.whenReady`）
- npm スクリプトから Gradle を呼ぶときは `.\gradlew.bat` と場所まで書く（package.json の中では JSON のエスケープで `.\\gradlew.bat`）。この PC の cmd はカレントディレクトリの `gradlew` を探さない
  （`'gradlew' is not recognized`）
- `android/local.properties`（git 管理外）に `sdk.dir` を書いてあるので、`ANDROID_HOME` を設定しなくてもビルドできる
- Web だけのルートは `*.web.ts`（例 `src/app/api/ocr/route.web.ts`）。`next.config.ts` の `pageExtensions` で Android の静的書き出しから外れる
- リリース版は WebView のデバッグ（chrome://inspect・CDP）につながらない。エミュレーターでは画面写真と座標タップで確かめる
  （手順は [emulator-check skill](../skills/emulator-check/SKILL.md)）
- `adb exec-out screencap` は操作の直後だと古い画面が返ることがある。`adb shell sleep 1.5` を挟んで撮る。
  ヘルスコネクトの画面は写らない（前の画面が返る）ので、`timeout 30 adb shell uiautomator dump` で文字を読む
  （みずログの画面を出している間は dump が終わらないことがある）
- Git Bash から `adb push … /sdcard/…` するときは `MSYS_NO_PATHCONV=1` を付ける（`C:/Program Files/Git/sdcard/…` に化ける）
- `dumpsys alarm` を `jp.ynomura.mizulog` で探すとデバッグ版（`.debug`）も混ざる。`jp.ynomura.mizulog}` で絞る
- インストール・更新のたびに Play プロテクトの確認が出る。「アプリをスキャン」は APK を Google に送るので、確認作業でも患者さん向けの案内でも
  「詳細」→「スキャンせずにインストール」を使う

## WebView でのファイルの保存・読み込み

- **Capacitor の WebView には DownloadListener が無く、`<a download>`（Blob の URL）を押しても何も起きない**。
  保存は自前プラグイン `BackupFile`（`BackupFilePlugin.java`。`ACTION_CREATE_DOCUMENT` で保存先を選ぶ画面を出し、`openOutputStream` で書く）で行う。
  JS 側の入口は `src/native/fileSave.ts` の `saveJsonFile`（Web はダウンロード、Android ビルドだけ `backupFile.ts` を動的 import）
- `<input type="file">` は Capacitor の `BridgeWebChromeClient.onShowFileChooser` がシステムのファイル選択画面を開く。
  `accept` は MIME に直して渡されるので、`.json` で絞ると機種によっては選べなくなる。絞らずに中身（`parseExport`）で確かめる
- 自前プラグインは `MainActivity` で `super.onCreate` より前に `registerPlugin(...)` する。
  画面の結果は `startActivityForResult(call, intent, "コールバック名")` と `@ActivityCallback` で受け、書き込みは別スレッドで行う（下の「1本のスレッド」節）

## 通知プラグインへのパッチ（消さない）

`patches/@capacitor+local-notifications+8.3.1.patch`（`postinstall` の patch-package で当たる）。

- **Android 16 では、同じアプリの通知が通知欄に残っていると、次の通知が自動でまとめられて音も画面上部の表示も出ない**
  （polite notifications / 通知の強制グループ化。エミュレーター API 36 で再現・確認済み）。
  `TimedNotificationPublisher.kt` で、出す直前にこのアプリの通知を全部消している（同じ ID も消す。
  プラグインが `setOnlyAlertOnce(true)` 固定なので、出ている通知を上書きしても鳴らないため）
- パッチを作り直すときは、先に `node_modules/@capacitor/local-notifications/android/build` を消してから
  `npx patch-package @capacitor/local-notifications`。消さないと Gradle の出力のせいで「Filename too long」で落ちる
- プラグインを上げたら、パッチが当たるか・まだ必要かを確かめる

## 通知プラグイン（@capacitor/local-notifications 8.3.1）のクセ

- `getPending()` には出た後の通知も入る。予約中／出た後は `getAll({ state: "SCHEDULED" | "TRIGGERED" })` で分けて取る（`extra` も返る）
- `schedule()` は、未許可だと勝手に許可ダイアログを出し、正確なアラームが拒否だと設定画面を開く。
  予約の前に必ず許可を確かめ、正確なアラームが使えなければ `isExactNotification: false` で予約する
- `removeDeliveredNotificationsById` は、プラグインが保存している予約の記録も消す
- **強制停止などで消えたアラームは、プラグインが起動のたびに入れ直す**（`LegacyNotificationMigrator.reconcileOwnStorage`。保存している予約のうちアラームが無いものを予約し直す）。
  `getAll({ state: "SCHEDULED" })` は保存領域を読むだけで、アラームがあるかは見ない
- アラームがあるかは、プラグインと同じ `PendingIntent.getBroadcast(ctx, 通知ID, Intent(ctx, TimedNotificationPublisher), FLAG_NO_CREATE | FLAG_MUTABLE)` が null かで分かる
  （自前の `NotificationSettingsPlugin.missingAlarms`）
- 通知のタップ（`localNotificationActionPerformed`）は、リスナーを付けるまでプラグインが持っていてくれる（アプリが終了していても、起動してから届く）
- 通知のボタン（`registerActionTypes` の組 + 通知の `actionTypeId`）は `PendingIntent.getActivity` なので、**押すとアプリが開く**。
  記録は WebView の中にしか無いので、開かずに記録はできない。押した通知は通知欄から消える。
  押したボタンの ID は `localNotificationActionPerformed` の `actionId` に入る（ふつうのタップは `"tap"`）
- ボタンの組はプラグインの保存領域に入り、**通知を出すときに**読まれる。ボタンの文字は通知ごとには渡せない（組の文字が出る）。
  組ごとに保存ファイル（SharedPreferences `ACTION_TYPE_STORE<組の ID>`）ができて、消す API は無い
- 通知チャンネルの設定（音・重要度など）は作った後で変えられない。変えるならアプリを入れ直すか、別の ID で作る
- 通知 ID 1 はテスト通知用（`reminderId` は 2 以上を返す）

## 通知の種類（みずログ側の決まり）

- チャンネルは2つ: `med-reminder`「おくすりの通知」と `water-reminder`「水分の通知」（[docs/plans/08](../../docs/plans/08-water-reminder.md)）。
  せっていの「通知の音を変える」「テスト通知」、音の名前の表示、チャンネルがオフの警告は `med-reminder` だけを見る
- おくすりと水分は同じ `planReminders` の一覧で ID を振る（別々に振ると ID が重なることがある）
- 水分のおしらせの予約キーは `water|<最後の飲水の時刻>`。通知欄の掃除（`deliveredToClear`）はこのキーが変わったか（あとで飲んだ）で判定する。
  時刻を過ぎて計画から外れた通知を「計画に無いから」で消すと、出た直後の同期で消えてしまう
- `dumpsys notification` で `channel=water-reminder` を探せば、水分の通知かどうか分かる
- 通知のボタン（[docs/plans/09](../../docs/plans/09-notification-actions.md)）: おくすり（時間です・まだです）は「8:00 に のんだ」「いま のんだ」、水分は「+100ml」「+150ml」「+200ml」。
  押されたものからやることを決めるのは `resolveTap`（`src/lib/reminders.ts`）。テスト通知にはボタンを付けない
- おくすりのボタンの文字に飲む時刻を入れるため、組を飲む時刻ごとに分けている（`mizu-log-med-0800`）。
  予約の直前に、その起動でまだ登録していない組だけ登録する（`reminderSync.ts` → `ensureActionTypes(reminderActionTypes(schedule))`）。
  飲む時刻は通知の extra（`dueHour`・`dueMinute`）にも入れ、「8:00 に のんだ」はそれで記録する
- 予約の指紋（`fingerprint`）に `actionTypeId` を入れている。入れないと、ボタンの組が変わる前に予約した通知が予約し直されず、古いボタン（または無し）で出る
- 通知の「のんだ」はアプリのボタン（切り替え）と違い、すでに のんだ なら何もしない（`hasCheck` で確かめてから `toggleMedCheck`）。押し直しで外れないように
- おくすり画面のチェック行も、おしらせの時刻を過ぎて未チェックなら「8:00 に のんだ！」（緑、`data-on-time`）と「いま のんだ！」の2択（`dueCheckTime`）。
  「のんだ！」で記録する時と同じ時なら出さない。2択は未チェックのときだけ出るので、切り替えで外れることはない
- 予約のたびに、1分より先の通知が Android に入ったかを確かめ（`missingAlarms`）、無ければ予約し直してもう一度確かめる（[docs/plans/10](../../docs/plans/10-reminder-check.md)）。
  確かめた通知には `${id}|${指紋}` の印を付け、アプリが動いている間は確かめ直さない。「予約を やりなおす」で印を全部外す。
  予約の処理は20秒で打ち切る（プラグインが返事をしないと、それ以降の予約が全部止まるため）。警告の文言と直し方は `reminderProblems`（`src/lib/reminderCheck.ts`）
- 通知のボタンから開いたときのトーストは、画面が見えてから（`visibilitychange` → `requestAnimationFrame` 2回）4秒出す（`reminderSync.ts` の `toastWhenVisible`）。
  ボタンを押してから WebView が見えるまで1〜2秒かかり、すぐ出すと見えないうちに消える

## ヘルスコネクト（@capgo/capacitor-health 8.14.1）のクセ

計画と決定事項は [docs/plans/07-health-connect-vitals.md](../../docs/plans/07-health-connect-vitals.md)（表示だけ。書き込まない）。
プラグインを import するのは `src/native/healthConnect.ts` だけ（画面からは `healthClient.ts` 経由）。

- **プラグインは使わない項目も含めて、ヘルスコネクトの権限を47個アプリに足す**。
  `AndroidManifest.xml` で READ の4つ（体温・血圧・心拍数・体重）以外を `tools:node="remove"` で外している。
  確かめるときはマージ後の Manifest（`android/app/build/intermediates/merged_manifest/debug/processDebugMainManifest/AndroidManifest.xml`）を見る
- 30日より前を読む `READ_HEALTH_DATA_HISTORY` はプラグインが宣言しないので、アプリ側の Manifest で宣言する
  （無いと `requestHistoryAccess: true` が効かない）。許可しないと読めるのは「許可した日の30日前から後」
- プラグインが `minSdk 26` なので、`android/variables.gradle` の `minSdkVersion = 26`
- 許可画面の「privacy policy」は、プラグインの画面（`PermissionsRationaleActivity`）が `assets/public/privacypolicy.html`
  （= `public/privacypolicy.html`。`out/` 経由で入る）を開く
- `readSamples` の `limit` は既定が100件。`limit: 0` で範囲内を全部読む
- 心拍数は1つの記録に複数のサンプルが入っていて、サンプル単位で返る（`platformId` が同じになる。id には時刻も付ける）
- すでに許可した項目があると、許可画面には未許可の分（例: 30日より前のデータ）だけが出る
- dev/E2E では localStorage `mizu-log.fakeHealth` の偽物から読ませる（`healthClient.ts`。E2E は `e2e/helpers.ts` の `setFakeHealth`）

## Capacitor のプラグイン呼び出しは1本のスレッドで順番に動く

全プラグインの呼び出しが同じスレッド（`CapacitorPlugins`）に積まれる。1つが重いと、通知の予約など他の呼び出しも全部待たされる。
重い処理は Java 側で別スレッドに出し、JS 側でも他の呼び出しと並べて始める
（例: `NotificationSettingsPlugin.getSound` の音の名前の取得はエミュレーターで約4.6秒かかる → 別スレッドにして同期全体が約1.3秒に）。
