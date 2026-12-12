# 06 みずログを Android アプリにする（飲み忘れ通知・12時間アラーム付き、APK 直接配布）

## Context

みずログは今、Vercel で公開する予定の Web アプリで、データは端末の localStorage にだけ持っている。
ユーザから「Android アプリにして、アラームと飲み忘れの通知を付けたい」と要望があった（2026-12）。
Web ではアプリを閉じている間に決まった時刻で通知する手段がなく（サーバーからの Web Push が要る）、
Android アプリにすれば端末だけで通知を予約できる。

ゴール:

- 同じコードから **Web 版（今のまま）** と **Android 版** の両方を作る
- Android 版では、タイミングごとに決めた時刻（または「朝をのんでから12時間後」）に通知し、
  チェックがないままなら30分後にもう一度知らせる
- 記録を **JSON ファイルにバックアップ・復元**できるようにする（Web 版・Android 版の両方。Web → アプリの引っ越しにも使う）
  - 当初は Web → アプリの一方向の「引っ越し」だけの予定だった。2026-12-11 に「せってい」タブのバックアップ・復元へ変更（P6）
- 署名した **APK ファイルを個人に直接渡して**入れてもらう（Google Play は使わない）

> 承認後の最初の作業: この計画を `docs/plans/06-android-app-reminders.md` にコピーする（CLAUDE.md の Plan モード運用）。

## 決定事項（ユーザ確認済み 2026-12-10）

| 項目 | 決定 |
| --- | --- |
| 配布 | 署名済み APK を個人に直接渡す。Google Play は使わない |
| Google のデベロッパー確認（2027年1月から世界で順次、本格適用は3月ごろ） | 登録しない。適用後のインストール手順は「配布」節を参照 |
| アプリ化の方法 | Capacitor 8（Next.js を静的書き出しして WebView で動かす。Node 22 で動く現行安定版） |
| 12時間アラーム | アプリ内のローカル通知。時計アプリのアラームは使わない（音はマナーモード・おやすみモードに従う） |
| 飲み忘れ通知 | 飲む時刻に「◯のおくすりの時間です」。30分たってもチェックがなければ「◯のおくすりがまだです」。チェックしたら、まだ出ていない通知は取り消し、出ている通知も消す |
| 通知時刻の決め方 | タイミングごとに「なし / 時刻（例 8:00）/ ◯をのんでから N 時間後」から選ぶ。晩を「朝から12時間後」にすれば、晩の通知が12時間アラームを兼ねる |
| Android 専用の画面（タイミングごとの通知設定・通知の状態パネル） | Android 版だけに出す。dev サーバーと E2E では localStorage のフラグで Web ビルドにも出して確かめる |
| Web 版 | 残す。変わるのは「せってい」タブ（きろくのバックアップ・復元）が増えることだけ |
| データの引き継ぎ（2026-12-11 変更） | 「せってい」タブの**バックアップ・復元**（JSON ファイル。Web 版・Android 版の両方に出す）。復元は**全データの上書き**（マージしない。今のきろくは全て消える）。Web → アプリの引っ越しも機種変更も、この2つのボタンで行う。自動バックアップ・定期バックアップ・クラウド同期は作らない |
| カメラで薬名を読む機能（OCR） | Android 版では出さない（サーバー API を呼ばない） |

## 問題になる点と対処

### アプリ化（技術面）

| 問題 | 対処 |
| --- | --- |
| Capacitor は静的ファイルしか載せられない。今は OCR 用のサーバー API（`src/app/api/ocr/route.ts`、Groq を呼ぶ）がある | Android ビルドでは API ルートを書き出しから外し、カメラ追加ボタンとシートも出さない |
| E2E は `next start`（サーバー起動）前提で、静的書き出しのビルドでは動かない | `BUILD_TARGET` で切り替える。Web/E2E 用のビルドは今のまま、Android 用だけ `output: "export"` |
| Android 15 以降は画面の端まで描画が強制され、ヘッダーがステータスバーに、ボトムナビ・シート・トーストがジェスチャーバーに重なる | Capacitor 8 の SystemBars（`insetsHandling: "css"`）が渡す余白を CSS 変数で受ける。Web では 0 なので見た目は変わらない |
| Android の戻るボタンを押すと、すぐアプリが閉じる（タブ切り替えは履歴に積んでいないため） | 自前で処理する（シート → ポップアップ → マスタ編集 → ホームタブ → アプリを背面へ） |
| アプリ ID・scheme・hostname を変えると、localStorage の保存先が変わり記録が読めなくなる | 実装前にアプリ ID を決め、以後変えない（rules に明記） |
| デバッグ版とリリース版は署名が違うので上書きできない。入れ替えると端末の記録が消える | デバッグ版はアプリ ID に `.debug` を付けた別アプリ（名前「みずログ(開発)」）にして、両方を並べて入れられるようにする |

### 通知・アラーム

| 問題 | 対処 |
| --- | --- |
| Android 13 以降は通知を出すのに利用者の許可が要る | 起動時には聞かない。初めて通知を「なし」以外にしたとき、または「通知を許可する」ボタンで求める |
| 通知プラグイン 8.3 以降は、許可がないまま予約しようとすると勝手に許可ダイアログを出す | 予約の前に必ず許可状態を確かめ、未許可なら予約しない |
| Android 14 以降、正確な時刻の予約は通常「アラームとリマインダー」の許可（最初はオフ）が要る | Play を通さないので `USE_EXACT_ALARM`（インストール時に自動で許可される）を使える。Android 12 用に `SCHEDULE_EXACT_ALARM`（maxSdkVersion=32）も宣言する。利用者の設定操作は要らない。将来 Play に出すなら `USE_EXACT_ALARM` は外す |
| 省電力（Doze）や一部メーカーの電池最適化で通知が遅れる・消える。「強制停止」すると予約が全部消える | 実機（使う機種）で確認する。強制停止しないよう案内する。アプリを開けば予約は戻る |
| 音はマナーモード・おやすみモードに従う | ユーザ判断済み（受け入れる）。病室で音を出してよいかは運用で確認 |
| 今は飲んだ「時」しか保存していない。「朝から12時間後」を分単位で出せない | チェックした「分」を別の表（`medCheckMinutes`）に保存する |
| 端末を再起動すると予約が消える | 通知プラグインが再起動時に戻す。加えて、アプリを開く・戻るたびに作り直す |
| アプリを長く開かないと予約の先がなくなる | 14日先まで予約し、開くたびに作り直す（Android の上限 500件に対し最大200件） |

### データ

| 問題 | 対処 |
| --- | --- |
| Web 版とアプリは保存場所（オリジン）が別で、記録を自動では共有できない | バックアップ・復元（ファイル経由）を作る。下の P6 |
| バックアップのファイルには健康情報が入る | 手順書に「人に渡さない。いらなくなったら消す」と書く |
| アプリを消したり「データを削除」したりすると記録が消える | 自動では守らない（方針どおり）。消す前・機種変更の前にバックアップしてもらうよう、手順書と利用開始時の案内に書く |
| Android 標準の自動バックアップが、記録（健康情報）を Google ドライブにコピーする | **推奨: 自動バックアップを止める**（`allowBackup="false"`）。P0 で確認 |
| タイミングに通知の項目を足すと、今の読み込み時の正規化で消えてしまう | `normalizeTiming` を直して残す。項目を足すだけなので保存形式の version は 3 のまま |

### 配布（APK を直接渡す）

| 問題 | 対処 |
| --- | --- |
| **署名鍵をなくすと更新版を入れられない**。入れ直すしかなくなり、患者さんの記録が消える | 鍵ファイルとパスワードを社内の安全な場所2か所に控える。git には入れない |
| 自動更新がない | 新しい APK を同じ方法で渡し、上書きインストールしてもらう（versionCode を上げ、同じ鍵で署名すれば記録は残る）。どの版かは端末の 設定 ＞ アプリ ＞ みずログ のバージョンで確かめる（アプリ内には出さない。2026-12-10 ユーザ判断） |
| 患者さんの端末で「不明なアプリのインストール」の許可が要る。Play プロテクトが警告や確認を出すことがある | 画面つきの手順書（紙または PDF）を作る |
| **2027年1月から Google のデベロッパー確認が世界で順次始まる（本格適用は3月ごろ）。未登録の開発者の APK は、開発者向けオプションで「未確認のデベロッパーのアプリ」を許可 → 再起動 → 1回だけ24時間待つ、をしないと入れられなくなる見込み**（更新のインストールにも影響する見込み） | 登録しない方針（ユーザ判断）。対応は3つ: ① 適用前（〜2027年2月）に配る、② 適用後はスタッフが PC と USB でつないで ADB でインストールする（制限の対象外）、③ 運用が厳しければ、あとから組織として登録に切り替える（同じ署名鍵で登録できる）。画面の細部は対応 OS の端末で確かめて手順書に反映する |
| 渡し方（メール・LINE など）によって APK を受け取れないことがある | Google ドライブの共有リンクなど、確実にダウンロードできる方法で渡す |

### 法規・運用

| 問題 | 対処 |
| --- | --- |
| 薬機法の「プログラム医療機器」に当たらないか（ストアを通さなくても「提供」に当たる）。体温・血圧で人体の絵が変わる表示もある | 記録と服薬リマインダーが目的で、診断はしないという立て付けにする。手順書や説明に診断・治療をうたう表現を書かない。必要なら厚労省のガイドラインで確認する |
| 病院内でのスマホ利用・通知音のルール | 配布前に病棟の運用を確認する |

## 実装方針

各フェーズとも、実行前に内容を説明して同意を取る。見た目の変更はユーザの目視 OK の後にテストする。コミットはユーザの検証完了の合図と指示があってから。

### P0 着手前の確認と前提作業

- 前回保留の2点を先に片づける。E2E のトースト期待値3か所（「15:00 に …」）と、視覚回帰ベースライン21枚の更新。以降の「既存の視覚回帰に差分 0」の基準にするため
- 決定済み（2026-12-10）
  - アプリ ID: **`jp.ynomura.mizulog`**（デバッグ版は `jp.ynomura.mizulog.debug`）
  - 自動バックアップ: **止める**（`allowBackup="false"`）
  - 通知をタップして開いたとき、時刻セレクタを**今の時にそろえる**
  - 既定値: 「N時間後」の初期値12時間、分の選択は5分刻み、予約は14日先まで
  - 前提作業（トースト期待値・ベースライン21枚の更新）は完了。E2E 70件すべて通過
- 開発環境: Android Studio（Otter 2025.2.1 以降）、SDK 36、エミュレーター（API 34/36）

### P1 ビルドの切り替え（見た目の変更なし）

- [next.config.ts](../../next.config.ts): `BUILD_TARGET=android` のときだけ `output: "export"`（distDir は既定の `.next`、書き出し先は `out/`）。Web のときは今の `distDir` に加えて `pageExtensions: ["web.tsx","web.ts","tsx","ts","jsx","js"]`。両方で `env.NEXT_PUBLIC_BUILD_TARGET` を埋め込む
- `git mv src/app/api/ocr/route.ts src/app/api/ocr/route.web.ts`。`*.web.ts` は Web ビルドだけのルートという決まりにする
- 新規 `src/native/buildTarget.ts`（Capacitor を import しない）: `IS_ANDROID_BUILD`、`SHOW_CAMERA_OCR`、`showAndroidUi()`。`showAndroidUi()` は Android ビルドなら true、Web ビルドでは開発時または `NEXT_PUBLIC_E2E=1` のときだけ localStorage `mizu-log.forceAndroidUi = "1"` で true。本番の Web ビルドではフラグを読まないので Android 専用の画面は出ない（画面のコード自体は Web 版にも含まれる。数 KB で実害なし）。逆に `SHOW_CAMERA_OCR` で囲んだ OCR は、Android ビルドではコードごと消える
- OCR を隠す: [MedicineMasterCard.tsx](../../src/components/meds/MedicineMasterCard.tsx) のカメラボタンと [AppShell.tsx](../../src/components/AppShell.tsx) の `CameraAddMedicineSheet` を `SHOW_CAMERA_OCR` で囲む
- [playwright.config.ts](../../playwright.config.ts) の webServer.env に `NEXT_PUBLIC_E2E: "1"` を足す
- package.json: `cross-env` を足し、`build:android` / `android:sync` / `android:open` / `android:run` / `android:apk` / `android:assets` を用意する（実施: P1 では `build:android` だけ。Capacitor を使う残りは P4 で入れてから足す）
- （実施時に追加）[robots.ts](../../src/app/robots.ts) に `export const dynamic = "force-static"`。静的書き出しでは明示しないとビルドが止まる。Web では元から静的生成なので挙動は同じ
- 新規 `e2e/build-target.spec.ts`: Web ビルドに `/api/ocr` があり、カメラボタンが出ていて、フラグなしでは Android 専用の画面が出ないこと

### P2 データとロジック（見た目の変更なし）

- [src/types/records.ts](../../src/types/records.ts):
  `TimingReminder = {kind:"time"; hour; minute} | {kind:"after"; base: string; hours: number}`、
  `Timing.reminder?`（なし = キーなし）、`MedCheckMinutes`、`AppData.medCheckMinutes`
- [src/lib/migrate.ts](../../src/lib/migrate.ts):
  - `normalizeReminder(v, selfName)`: 不正値は undefined。throw しない
  - `normalizeTiming` は reminder があるときだけキーを付ける。既存の `{name, weekdays}` 完全一致テストはそのまま通る
  - `normalizeTimings` は基準のタイミングがない「after」を外す
  - `healAppData`、`normalizeAppData`、`initialAppData` に `medCheckMinutes` を足す
- [src/stores/useAppStore.ts](../../src/stores/useAppStore.ts):
  - `toggleMedCheck(date, timing, hour, minute = 0)` で分も保存・削除する
  - 新しく `setTimingReminder(name, reminder | null)` と、引っ越し用の `replaceAll(data: AppData)` を足す
  - `removeTiming` は、消したタイミングを基準にしていた通知を「なし」に戻す
  - `partialize` に `medCheckMinutes` を足す
- [TimingCheckRow.tsx](../../src/components/meds/TimingCheckRow.tsx): 既存の `targetMinute(viewDate, selHour, now)` で分を渡す（表示は変えない）
- 新規 `src/lib/reminders.ts`（React・Capacitor に依存しない純粋関数）
  - `planReminders({timings, medChecks, medCheckMinutes, medicines, now})` が予約一覧を返す。各予約は `{id, at, atLocal, kind:"due"|"overdue", recordDate, timing, title, body}`
  - 対象は「昨日〜13日後」の各記録日と、通知設定があって曜日が有効で未チェックのタイミング
  - 時刻指定ならその日のその時刻。「after」なら、同じ記録日の基準タイミングの実際のチェック時刻（時＋分）に N 時間足す。0時を越えても元の記録日の扱い
  - 過去の時刻は入れない。due と overdue（30分後）を出す。早い順に最大200件
  - そのほかの関数: `reminderId`（FNV-1a → 2〜2^31-1。1はテスト通知用）、`reminderText`、`defaultReminder`、`clearRemindersBasedOn`、`diffSchedule`（予約済みとの差分。ほかの通知は触らない）、`deliveredToClear`
  - 自分自身を基準にはできない。連鎖や循環は許す。実際のチェック時刻から計算するので定まる
- 新規 `src/lib/transfer.ts`（引っ越し用の純粋関数）
  - `buildExport(state, now)`: `{app:"mizu-log", kind:"export", exportedAt, version: PERSIST_VERSION, state}` の JSON 文字列。ファイル名は `mizu-log-YYYYMMDD-HHmm.json`
  - `parseExport(text)`: `{ok:true, data: AppData, summary} | {ok:false, reason}`。中身は既存の `migratePersisted(state, version)` に通す（古い版のファイルも読めて、throw しない）
  - `summary` は記録の期間・日数、飲水/尿量・バイタル・便/食事の件数、タイミング数、薬の数
- Vitest:
  - 新規 `reminders.test.ts`: 時刻指定、due と overdue の境目、曜日オフ、14日の窓、after（8:15＋12h → 20:15/20:45）、0時越え、0時のチェック、基準なし・自己参照、ID の範囲と衝突、上限、差分計算など
  - 新規 `transfer.test.ts`: 書き出し → 読み込みで元に戻る、別アプリの JSON・壊れた JSON・空ファイルは失敗、v2 の中身も移行される、`medCheckMinutes` がなくても読める
  - `migrate.test.ts` に追加: `normalizeReminder`、基準が消えた after、`medCheckMinutes`、冪等性
- 実施時に計画から変えた点
  - `clearRemindersBasedOn` は作らず、[meds.ts](../../src/lib/meds.ts) の `clearDanglingReminders`（基準が一覧に無い after を外す。読み込み時の正規化と `removeTiming` で共用）で兼ねた
  - 予約一覧の各項目は `extra`（`src` / `key` / `fp` / 記録日 / タイミング / 種類）も持つ。予約済み・表示済みの通知を読み戻して、差分計算（`diffSchedule`）と通知欄の掃除（`deliveredToClear`）に使う
  - ID の衝突は `assignIds` で次の空き番号へずらす（テストで衝突を起こせるようにハッシュ関数を差し替え可能にした）
  - `parseExport` は version で分ける: 1・2 は `migratePersisted`（暦日への移行を含む）、3 は `normalizeAppData`（型不正なレコードを除く）、それより新しいファイルは `newer-version` で断る（アプリを新しくしてもらう）。失敗理由は `empty` / `not-json` / `not-mizu-log` / `newer-version` / `broken`
  - 引っ越し前の警告に使う関数は `hasAnyData`。記録・内服チェックに加えて、薬の登録も「消えるデータ」に含める（P6 で復元の確認欄に常に警告を出すことにしたため、画面では使っていない）
  - `pickAppData`（AppData のキーだけを取り出す）を [migrate.ts](../../src/lib/migrate.ts) に置き、persist の `partialize`・引っ越し前の退避・書き出しで共用する
  - 「まだです」通知の本文は「のんだら「のんだ！」をおしてください（くすり名）」。P5 で実機を見て調整してよい
  - Vitest は大文字ドライブ `C:\skillup\mizu-log` から実行する（小文字 `c:` だと全ファイルが落ちる。CLAUDE.md に記載）

### P3 通知設定の UI（見た目の変更あり → 目視 OK 後にテスト）

- 新規 `src/components/meds/TimingReminderEditor.tsx` と `.module.css`。[TimingMasterCard.tsx](../../src/components/meds/TimingMasterCard.tsx) の各行で、曜日チップの下に出す（`showAndroidUi()` のときだけ）
  - 「通知」の切り替え: `timing-reminder-kind-<name>-<none|time|after>`。`data-on` を持たせる
  - 時刻: `[時▼]:[分▼] に おしらせ`（`timing-reminder-hour-<name>` / `-minute-<name>`。分は5分刻み）
  - after: `[基準▼] を のんでから [N▼] 時間後`（`timing-reminder-base-<name>` は自分以外 / `-hours-<name>` は1〜24）
  - 初期値: 時刻は 8:00。after は一つ上のタイミング＋12時間
- スタイルは CSS Modules と `[data-on]` の記述順ルールに従う。select はグローバルの `.input` を使う（[.claude/rules/styling.md](../../.claude/rules/styling.md)）
- 目視確認: ユーザの dev サーバー（:3000）で、localStorage に `mizu-log.forceAndroidUi = "1"` を入れて表示する
- OK 後に新規 `e2e/meds-reminders.spec.ts` を足す
  - 設定して再読み込みしても残る
  - 晩 = 朝＋12h。基準の一覧に自分は出ない。朝を消すと晩は「なし」に戻る
  - 曜日を変えても、並べ替えても残る
  - 15:23 に朝をチェックすると分 23 が保存され、解除すると消える
  - 不正な値は読み込み時に外れる
- 視覚回帰に `meds-master-reminders` を1枚足す
- 実施時に追加・変更した点（ユーザ確認済み）
  - 種類の切り替えボタンは、すぐ上の曜日チップ（青の塗り）と見分けるため、選択中を淡い青の塗り＋青い枠にした。「◯時間後」は、ほかにタイミングが無いと押せない
  - ~~ヘッダーの「みずログ」の右に「アプリ版」バッジを出す（`app-badge`）~~ → P5 の確認のときに削除した（2026-12-10 ユーザ判断）
  - フラグ（`mizu-log.forceAndroidUi`）が立っているときは、カメラから薬を追加するボタンも隠す。dev サーバーでの見た目を Android 版にそろえるため（[MedicineMasterCard.tsx](../../src/components/meds/MedicineMasterCard.tsx)。条件は `SHOW_CAMERA_OCR && !androidUi` の順で書き、Android ビルドでのコード削除を保つ）
  - E2E のフラグ立ては [e2e/helpers.ts](../../e2e/helpers.ts) の `enableAndroidUi` に共通化。[build-target.spec.ts](../../e2e/build-target.spec.ts) に「フラグが無ければ通知設定は出ない」を追加
  - 結果: Vitest 323件、Playwright 81件すべて通過（視覚回帰は22枚。既存21枚は差分 0）

### P4 Android の殻（Capacitor）

- `npx cap init` と `npx cap add android`
- `capacitor.config.ts`: appId、`appName: "みずログ"`、`webDir: "out"`、`SystemBars: {insetsHandling: "css"}`、LocalNotifications の小アイコンと色
- `android/app/build.gradle`
  - debug は `applicationIdSuffix ".debug"`、アプリ名「みずログ(開発)」
  - release は `android/keystore.properties`（git 管理外）から署名情報を読む
  - versionCode / versionName を管理する
- 余白（edge-to-edge）
  - [globals.css](../../src/app/globals.css) の `:root` に `--inset-top` / `--inset-bottom` を置く（`var(--safe-area-inset-*, env(...))`）
  - 使う場所: Header 上、BottomNav（今の `env()` を置き換え）、`.shell` 下、`.sheet` 下、Toast の bottom
  - [layout.tsx](../../src/app/layout.tsx) の viewport に、Android ビルドのときだけ `viewportFit: "cover"` を付ける
- AndroidManifest に足す権限: `POST_NOTIFICATIONS`、`USE_EXACT_ALARM`、`SCHEDULE_EXACT_ALARM`（maxSdkVersion=32）、`RECEIVE_BOOT_COMPLETED`
  - `CAMERA` は入れない
  - P0 で決めたバックアップ設定もここで入れる
- 戻るボタン
  - [useUiStore.ts](../../src/stores/useUiStore.ts) に `handleBack(): boolean` を足す
  - `src/native/backButton.ts` で `@capacitor/app` の backButton につなぐ。false が返ったら `minimizeApp()`
- アイコン: `src/app/icon.svg` から `assets/*.png` を作り、`@capacitor/assets` で生成する。通知用の白抜きアイコン `ic_stat_mizulog` は Android Studio で作る
- git
  - `android/` はコミットする
  - `*.jks` `*.keystore` `keystore.properties` `*.aab` `*.apk` は ignore する
  - eslint の除外に `android/**` を足す
- 目視確認: エミュレーターで、ステータスバー・ジェスチャーバー・3ボタンナビとの重なり、シート、トースト、キーボード、戻るボタンを見る → OK 後に Web の視覚回帰が差分 0 であることを確かめる

### P5 通知の予約と同期（Android ビルドだけで読み込む）

- `src/native/notifications.ts`: `@capacitor/local-notifications` の薄い包み
  - `ensureChannel()`: id `med-reminder`、名前「おくすりの通知」、重要度 高。チャンネルの設定は後から変えられないので最初に決める
  - `getStatus()`: 通知の許可、正確なアラームの可否（確認用）
  - `requestDisplayPermission()`、`sendTest()`（5秒後）
  - `getOurPending()` / `getOurDelivered()`（`extra.src` で自分の分だけ）、`cancel`、`removeDelivered`、`schedule`（`allowWhileIdle: true`）、`onTap`
- `src/native/reminderSync.ts`: 同期は同時に1つしか走らせない
  1. 状態を `useUiStore.notif` に書く
  2. 未許可なら予約しない
  3. `planReminders` と `diffSchedule` で差分を出し、取り消しと予約をする
  4. チェック済みになった通知を通知欄から消す
  5. 例外は全部ここで受け止める
- 新規 `src/components/NativeBridge.tsx`（描画なし）
  - AppShell のハイドレーション後に `{IS_ANDROID_BUILD && <NativeBridge/>}` で置く
  - 中で native のモジュールを動的 import する
  - 同期するとき
    - 起動直後
    - `useAppStore.subscribe`（timings / medChecks / medCheckMinutes / medicines が変わったら、500ms 待ってから）
    - `todayKey` が変わったとき
    - `App` の resume（このとき `syncDay` も呼ぶ）
  - 通知のタップ: `useUiStore.openMedsFromNotification(date, now)` でおくすりタブを開き、ポップアップを閉じる
  - 戻るボタンの登録もここでする
- 新規 `src/components/meds/ReminderStatusPanel.tsx`
  - マスタ編集の先頭に出す（P6 で `src/components/settings/` へ移し、「せってい」タブの先頭に出すよう変更）
  - 表示するもの: 通知の許可（`notif-permission`）、許可ボタン（`notif-request`）、いま鳴る通知の音の名前（`notif-sound-name`）、テスト通知（`notif-test`）、通知の音を変える（`notif-sound`。チャンネルの設定画面を開く）
  - 予約件数とアプリのバージョンは出さない（使う人が意識しなくてよいもの。2026-12-10 ユーザ判断）
  - 拒否されているときは「設定 > アプリ > みずログ > 通知」の案内文を出す
- 目視確認（エミュレーター/実機）→ OK 後に Vitest / E2E → 下の手動チェックリスト

### P6 「せってい」タブ: 通知パネルの移動と、きろくのバックアップ・復元（見た目の変更あり → 目視 OK 後にテスト）

当初は「Web 版からの引っ越し」（Web は書き出しだけ、アプリは読み込みだけ。りれきタブの一番下）の予定だった。
2026-12-11 のユーザ判断で、新しい「せってい」タブに、両方の版で使えるバックアップ・復元として作り直した。

- 「せってい」タブ（`nav-settings`、`?tab=settings`）。ボトムナビの右端（りれきの右）
  - ヘッダーは日付ナビ・時間ナビ・「今日に戻る」を出さない（ロゴの行だけ）
  - 中身: 通知の状態パネル（`notif-panel`。Android 版だけ。マスタ編集から移した）→ バックアップのパネル（`backup-panel`。両方の版）
  - タイミングごとの「🔔 おしらせ」の設定はマスタ編集に残す
- 「きろくをバックアップ」（`backup-export`）。説明「きろくをファイル（json）にバックアップします。」
  - Web: Blob を `<a download>` でダウンロード（`mizu-log-YYYYMMDD-HHmm.json`）。トースト「バックアップを ダウンロードしました」
  - Android: Capacitor の WebView は `<a download>` を処理しない（DownloadListener が無い）ので、自前プラグイン `BackupFile`（`BackupFilePlugin.java`、`ACTION_CREATE_DOCUMENT`）で保存先を選ぶ画面を出して書き込む。トースト「バックアップを 保存しました」。キャンセルなら何も出さない
  - 入口は `src/native/fileSave.ts` の `saveJsonFile`（Android ビルドだけ `backupFile.ts` を動的 import）
- 「きろくをバックアップから復元」（`backup-import`）。説明「きろくをバックアップしたファイル（json）から復元します。／きろくは全て上書きされます。」
  - `<input type="file">`（`backup-file`）。`accept` で絞らない（機種によってはファイルが選べなくなるため。中身で確かめる）。Android では WebView がシステムのファイル選択画面を開く
  - 読めたら確認欄（`backup-confirm`）: バックアップした日時・きろくの期間（日数）・件数（飲水量・尿量／バイタル／便・食事／のんだチェック／のむタイミング・おくすり）と、「今のきろくは 全て消えて、このファイルの内容に 置き換わります」
  - 「復元する」（`backup-restore`）で `replaceAll`（全データの置き換え。マージしない）。置き換える前のデータは `mizu-log.bak.import` に1回分だけ退避する。トースト「きろくを 復元しました」。「やめる」（`backup-cancel`）で閉じる
  - 読めなければ理由（`backup-error`、`data-reason`）: 空 / みずログのファイルではない / 新しい版のファイル / 壊れている / 読み込み失敗
  - 確認欄のボタンがボトムナビに隠れるときは、確認欄の下端まで自動でスクロールする。`scrollIntoView({block:"nearest"})` は Chrome が `scroll-margin` を数えず動かないので、隠れるかを自分で判定して `block:"end"` で送る
- 復元の後は通知の同期が自動で走る（P5 の subscribe）
- テスト
  - 新規 `e2e/settings.spec.ts`: ナビの順番・URL・ヘッダーのナビが消える・Web では通知パネルが出ない・Android の画面ではせっていタブに出てマスタ編集には出ない
  - 新規 `e2e/backup.spec.ts`: ダウンロードの中身、バックアップ → 記録を足す → 復元で元に戻る（退避も確認）、空のデータへの復元、やめる、読めないファイル5種、確認欄の自動スクロール
  - `e2e/helpers.ts` の `openApp` は、せっていタブに日付が出ないので、ボトムナビ（`nav-home`）で描画完了を待つように変えた
  - 視覚回帰: ボトムナビが5つになったので全ショットを更新。`settings-web` / `settings-android` / `settings-restore-confirm` を追加

### P7 配布の準備

- アップロード鍵（リリース署名鍵）を作る（`keytool`）。控えを社内の2か所に置く
- `npm run android:apk` で署名済みリリース APK（`android/app/build/outputs/apk/release/app-release.apk`）を作る
- 患者さん向けの手順書（PDF/紙）を作る
  - 内容: 受け取り方、インストール、通知の許可、バックアップと復元（Web 版からの移行・機種変更・アプリを消す前）、バックアップのファイルは人に渡さない、更新のしかた、強制停止しない、記録は端末内だけで、アプリを消すと消える
  - ヘルスコネクトの許可（使う人だけ。[docs/plans/07](07-health-connect-vitals.md)）: せっていの「ヘルスコネクトの値も見る」をオン → 許可画面で読む項目を許可 → 続く画面で「過去のデータ」を許可。値は見るだけで みずログには保存しない。やめるときはオフにし、許可は せっていの「ヘルスコネクトの設定をひらく」→ アプリの権限 → みずログ で取り消す
  - 2027年3月以降の未登録開発者の手順は、対応 OS の端末で確かめてから追記する
- 実施状況（2026-12-11）
  - 署名鍵と `keystore.properties` はユーザが作成。`npm run android:apk` で v1.0（versionCode 1）の署名済み APK ができることを確認（v2 署名・デバッグ鍵ではない）
  - エミュレーター（Pixel 8・Android 16・日本語）で患者さんと同じ手順を確認: ファイルから開く → 提供元の許可 → インストール → Play プロテクト（「詳細」→「スキャンせずにインストール」）、デバッグ版と並んで入る、通知の許可・おしらせ（「朝のおくすりの時間です」）・通知から おくすり画面、バックアップ・復元の確認、ヘルスコネクトの許可（2画面）と 🔗、versionCode 2 の APK で上書き更新しても記録・おしらせの予約が残る
  - 手順書の下書き [docs/guide/patient-guide.md](../guide/patient-guide.md)（写真15枚）。PDF・紙にするのは配布の前
  - Play プロテクトの確認では「詳細」→「スキャンせずにインストール」を案内する（ユーザ決定 2026-12-11。APK を Google に送らない）
- ドキュメント
  - README（Android 版の作り方・コマンド・配布）
  - [docs/plans/02](02-mizu-log-implementation.md) の意図的差分表に、通知設定と「せってい」タブ（モックは4タブ）を追加（済）
  - CLAUDE.md の「バックアップ機能は作らない（確定）」を、「せってい」タブのファイルへのバックアップ・復元だけ作る、に書き換える（済）
  - 書き残しの提案（`*.web.ts` の決まり、appId と署名鍵を変えない、Android のコマンド、通知の確認手順を `.claude/rules/native.md` に書くなど）

## 配布の手順

1. versionCode を上げ、`npm run android:apk` で署名済み APK を作る
2. Google ドライブの共有リンクなどで渡す
3. 患者さんの端末で入れる
   - ファイルを開く →（初回だけ）「設定」→「この提供元のアプリを許可」をオン → インストール。Play プロテクトの確認が出たら手順書どおりに進める
   - 2027年3月ごろ以降（デベロッパー確認の本格適用後）: 開発者向けオプションで「未確認のデベロッパーのアプリ」を許可 → 再起動 → 24時間待つ（1回だけ）。または、スタッフが PC と USB でつなぎ、`adb install -r mizu-log.apk` で入れる
4. 初回: 通知を許可する。Web 版を使っていた人は、Web 版の「せってい」でバックアップし、アプリの「せってい」で復元する
5. 更新: 新しい APK を同じ手順で上書きインストールする（同じ署名鍵・versionCode を上げる。記録は残る）

## ローカルでのテスト手順

### Web 側（今までどおり）

1. `npm run dev`（ポート3000、ユーザ専用）で目視する
2. Android 専用の画面を Web で見るとき: ブラウザの DevTools の Console で `localStorage.setItem("mizu-log.forceAndroidUi","1")` を実行して再読み込みする。戻すときは `removeItem`
3. 自動テスト: `npm run lint` / `npm run test` / `npx playwright test`（ポート3100。Claude が実行する）

### Android エミュレーター

1. 初回だけ: Android Studio を入れ、Device Manager で仮想端末を作る（Pixel 系、API 36 と 34）
2. `npm run android:run`: Android 用に書き出し → android/ へ反映 → エミュレーターにデバッグ版を入れて起動する。Android Studio で開いて ▶ で動かしてもよい（`npm run android:open`）
3. 画面の中を調べる: PC の Chrome で `chrome://inspect/#devices` を開き、アプリの WebView の「inspect」を押す。Console・localStorage・要素を見られる
4. 通知の確認
   - マスタ編集の状態パネルで「テスト通知」（5秒後に出る）
   - 2分後の時刻を通知に設定して待つ。チェックせずに30分待つと再通知が出る（エミュレーターの時刻を進めてもよい）
   - 予約の中身: `adb shell dumpsys alarm` の出力でアプリ ID を探す
   - 省電力（Doze）: `adb shell dumpsys deviceidle force-idle`（戻すときは `unforce`）
   - 再起動後も出るか: `adb reboot` してアプリを開かずに待つ
5. バックアップ・復元の確認: エミュレーターの Chrome で `http://10.0.2.2:3000`（PC の dev サーバー）を開いて記録を入れ、「せってい」の「きろくをバックアップ」でダウンロードする → アプリの「せってい」の「きろくをバックアップから復元」でそのファイルを選ぶ。アプリ側の「きろくをバックアップ」は保存先を選ぶ画面が出る

### 実機

1. 端末の「設定 > デバイス情報 > ビルド番号」を7回タップして開発者向けオプションを出し、「USB デバッグ」をオンにする
2. PC と USB でつなぎ、端末に出る「USB デバッグを許可」を承認する。`adb devices` に端末が出れば OK（機種によっては Windows に USB ドライバが要る）
3. `npm run android:run` でデバッグ版を入れる（エミュレーターと実機の両方があるときは、表示される一覧から選ぶ）
4. 患者さんと同じ入れ方の確認: `npm run android:apk` で作ったリリース版 APK を Google ドライブ経由で端末に送り、ファイルを開いてインストールする。デバッグ版とは別アプリなので並べて入れられる
5. 更新の確認: versionCode を上げた APK を上書きインストールし、記録と通知の予約が残ることを確かめる

## 検証

- 自動テスト（各フェーズで）
  - `npm run lint`、`npm run test`（Vitest。reminders・transfer・migrate を追加）
  - `npm run build`: ビルド結果に `ƒ /api/ocr` が出る
  - `npm run build:android`: `out/` ができて `out/api` がなく、`out/_next` を検索しても `api/ocr` が出てこない
  - `npx playwright test`（ポート3100）
    - 既存の機能 E2E がすべて通る
    - 既存の視覚回帰が差分 0（P6 でボトムナビが5つになったときに全ショットを更新済み）
    - 新規の `build-target.spec`、`meds-reminders.spec`、`settings.spec`、`backup.spec` が通る
- 手動（エミュレーター API 34/36 と実機1台。上の「ローカルでのテスト手順」で）
  1. インストール直後: 再起動しても記録が残る。機内モードでも動く（フォントも出る）
  2. 許可のダイアログは、初めて通知を設定したときか「通知を許可する」でだけ出る。拒否するとパネルに出て、予約されず、ダイアログも繰り返さない
  3. 2分後に設定した通知が時刻どおりに出る（`USE_EXACT_ALARM` で設定操作なし）。タップすると今日のおくすりタブが開く。未チェックなら30分後にもう一度出る
  4. 時刻の前にチェックすると通知は出ない。出た後にチェックすると通知欄から消える
  5. 晩 = 朝＋1時間で、朝をチェックすると、チェックした時刻（分まで）の1時間後に晩の通知が出る。朝を解除すると取り消される
  6. 曜日オフの日は出ない。基準のタイミングを消すと、それを基準にした通知も取り消される
  7. 端末を再起動して、アプリを開かなくても通知が出る
  8. Doze 中の遅れ方を見る。強制停止すると予約は消えるが、アプリを開くと戻る
  9. 端末の時刻を変えたとき、アプリを開いたまま0時を越えたとき
  10. マナーモード・おやすみモード（ユーザ判断済みの動き）
  11. 戻るボタン: 各状態で確認する。Android 16 の「予測型戻る」も
  12. ヘッダー・ナビ・シート・トーストがシステムバーに隠れない。端末のダークモードでも状態バーのアイコンが見える
  13. キーボードが入力欄を隠さない（隠れる場合は `@capacitor/keyboard` を検討）
  14. カメラ追加ボタンが出ない
  15. 通知チャンネル「おくすりの通知」が設定画面に出て、重要度が高い
  16. バックアップ・復元: Web 版でバックアップしたファイルをアプリで復元すると、記録・タイミング・薬が一致する（今のきろくは全て消える）。復元後に通知が予約される。アプリでのバックアップは保存先を選べ、キャンセルしても何も起きない
  17. リリース版 APK をファイルから入れられる。versionCode を上げた APK で上書きしても記録と予約が残る
