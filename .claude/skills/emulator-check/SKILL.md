---
name: emulator-check
description: Android エミュレーター（Pixel 8・Android 16）で みずログ のデバッグ版・リリース版を動かして確かめる手順。起動、APK を患者さんと同じ手順で入れる・更新する、画面写真とタップ、通知とアラームの予約、ヘルスコネクトなどシステムの許可画面、端末の言語の切り替え、手順書用の写真の縮小。Android 版の目視確認・通知の確認・配布前の確認・手順書の写真撮りのときに使う。
---

# エミュレーターで確かめる

ハマりどころと、デバッグ版のビルド・CDP での値の取り方は [.claude/rules/native.md](../../rules/native.md)。
ここには、毎回組み立て直していた操作の順番だけを置く。操作の関数は [adb.sh](adb.sh)（Git Bash から `source` する）。

```bash
source .claude/skills/emulator-check/adb.sh
```

## 起動する

1. PowerShell をバックグラウンドで実行する（コールドブート。スナップショットを読むと端末の中身が昔に戻る）

   ```powershell
   & "C:\Android\Sdk\emulator\emulator.exe" -avd Pixel_8 -no-snapshot-load -no-snapshot-save
   ```

2. `waitBoot` で起動を待つ
3. E2E（`npx playwright test`）の前は止める。ユーザが使っていることがあるので、止める前に確かめる

## 入れる

- デバッグ版（`jp.ynomura.mizulog.debug`「みずログ(開発)」）: native.md の「ビルドしてエミュレーターに入れる」
- リリース版（`jp.ynomura.mizulog`）を患者さんと同じ手順で入れる:

  ```bash
  npm run android:apk   # PowerShell で。keystore.properties が無いと止まる（中身は読まない・表示しない）
  $ADB push android/app/build/outputs/apk/release/app-release.apk /sdcard/Download/mizulog-1.0.apk
  $ADB shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/mizulog-1.0.apk
  $ADB shell am start -a android.intent.action.VIEW_DOWNLOADS   # 一覧が古ければ documentsui を force-stop して開き直す
  ```

  ファイルを押す →（初回だけ）「設定」→「この提供元のアプリを許可」をオン（Android 16 は自動で次へ進む）→「インストール」→
  Play プロテクトは「詳細」→「スキャンせずにインストール」（`tap 540 1598`）。**「アプリをスキャン」は押さない**（APK が Google に送られる）
- 更新の確認: `android/app/build.gradle` の versionCode を一時的に上げて作り、同じ手順で開くと「このアプリを更新しますか？」→「更新」。
  記録・おしらせの予約（`alarms jp.ynomura.mizulog`）が残ることを見る。**終わったら versionCode を戻し、APK も作り直す**。
  エミュレーターには上げた版が残るので、元の版を入れ直すにはアンインストールが要る（エミュレーターの記録は消える）

## 見る・押す

- `shot a.png` → `small a.png a-s.png` → 縮小版を Read で見る。座標は縮小版の ×3 を `tap` に渡す。タブは `nav settings` など
- 写真が前の画面のままなら、もう一度 `shot`。ヘルスコネクトの画面は写らないので `texts` で文字を読む
- 写真が真っ黒・何度撮っても古いままなら、`$ADB shell input keyevent KEYCODE_WAKEUP` → `KEYCODE_HOME` → アプリを開き直す
- WebView の中（みずログの画面）は座標で押す。システムの画面（許可・設定・ファイル）は `texts` / `tapText 許可`
- デバッグ版なら CDP で値や localStorage を取れる（native.md）。リリース版はつながらない

## 通知

- テスト通知: `nav settings` →「テスト通知（5秒後）」→ 6秒待って `shade` → `shot` → `unshade`
- 本物のおしらせ: おくすり →「マスタを編集」で、数分後の時刻（5分きざみ）に「時刻」のおしらせを入れる →
  `alarms jp.ynomura.mizulog` で予約を確かめる → `waitUntil HHMMSS`（Bash の timeout を長めに）→ `shade` → `shot`。
  通知を押すと おくすり画面が開く。30分後に「…がまだです」が出る
- 水分のおしらせ: バックアップを書き出し、水の記録の `recordedAt` を2時間56分前に書き換えて復元すると、4分後に出る（デバッグ版でなくても使える。
  夜 22〜7時に当たる時刻は予約されない）。通知を押すと「飲水量/尿量」が開く
- 水分のおしらせ（昼）: 「飲水量/尿量」で時を3時間以内の前の時に戻して水を記録すると、その時の0分から3時間後に出る
  （例: 11:28 に 9時で記録すると 12:00）。バックアップを書き換えるより手早い
- 夜（22〜7時）に水分の通知のボタンを試すとき（デバッグ版だけ）: CDP で `Capacitor.Plugins.LocalNotifications.schedule` を呼び、
  `channelId: "water-reminder"`・`actionTypeId: "mizu-log-water"`・`readExtra` が通る extra（`kind: "water"`）で数秒後に出す
- 通知のボタン（8:00 に のんだ・いま のんだ・+◯ml）は、通知を開いた形でだけ出る。ロック画面ではたたまれているので、右の ⌄ を押して開く
- 画面ロック中の動きを見るとき: エミュレーターは画面ロックが「なし」なので、`$ADB shell locksettings set-pin 1234` で一時的に PIN を入れ、
  終わったら `$ADB shell locksettings clear --old 1234` で外す。PIN の画面は写真が真っ黒になるので `texts` で読む
- 試しに変えたおしらせの時刻は、確認が終わったら戻すか、ユーザに伝える

## 端末の言語を日本語にする

1. `$ADB shell am start -a android.settings.LOCALE_SETTINGS` →「Add a language」→ 検索（`locale_search_menu`）で `Japan` →「日本語」
2. 2番目に入るので一番上へドラッグ: `$ADB shell input draganddrop 990 1580 990 1150 1500` →「Change」
3. 直後に「設定」が応答なしになることがある（「待機」か「アプリを閉じる」）。`$ADB shell getprop persist.sys.locale` が `ja-JP` なら変わっている

## 手順書（docs/guide）に写真を入れる

- 幅 540px に縮め、256色に減らして保存する（1枚 20〜70KB）。余白が多い画面（通知・せってい）は要るところだけ切り出す

  ```python
  im = Image.open(src).convert("RGB")          # 必要なら .crop((0, y0, 1080, y1))
  im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
  im.quantize(colors=256, dither=Image.Dither.NONE).save(dst, optimize=True)
  ```

- 個人の情報（実名・メール・通知欄のほかのアプリ）が写っていないか見てから入れる
