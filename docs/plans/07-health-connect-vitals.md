# 07 ヘルスコネクトのバイタルを みずログで見る（Android 版・表示だけ）

## Context

Android 版のみずログで、ヘルスコネクトに入っているバイタル（体温・血圧・脈拍・体重）も見られるようにしたい、
というユーザ要望（2026-12-11）。血圧計・体重計・スマートウォッチなどがヘルスコネクトに書いた値を、
みずログの記録と並べて見られるようにする。**みずログの記録には保存しない（表示だけ）**。

試作（2026-12-11、エミュレーター Android 16）で確かめたこと:

- Play を通さない APK でも、ヘルスコネクトの許可画面が出て、許可でき、値を読めた
- プラグイン `@capgo/capacitor-health` 8.14.1（Capacitor 8 用の最新。9.x は Capacitor 9 用）で、4項目とも読めた。
  時刻は ISO（UTC）で返る。血圧は上下両方が返る。何もしないと読めるのは「許可した日の30日前から後」
  （`READ_HEALTH_DATA_HISTORY` を許可すればそれより前も読める）
- プラグインは、使わない項目も含めてヘルスコネクトの権限を **47個** アプリに足す。プラグインは `minSdk 26`（アプリは 24）
- 許可画面の「privacy policy」は、プラグインの画面がアプリ同梱の `public/privacypolicy.html` を開く

> 承認後の最初の作業: この計画を `docs/plans/07-health-connect-vitals.md` にコピーする（CLAUDE.md の Plan モード運用）。

## 決定事項（ユーザ確認済み 2026-12-11）

| 項目 | 決定 |
| --- | --- |
| 取り込み方 | **表示だけ**。みずログの記録・バックアップには入らない。ヘルスコネクトへは書き込まない |
| 項目 | 体温・血圧・脈拍（ヘルスコネクトの心拍数）・体重 |
| せってい | 「ヘルスコネクトの値も見る」のオン/オフ（Android 版だけ）。初期値はオフ。オンにしたときに許可を求める |
| バイタル入力画面 | 項目ごとに、表示中の日の「みずログの最新」と「ヘルスコネクトの最新」を時刻で比べ、新しい方を「◯時の記録」に出す。ヘルスコネクトの値には 🔗 を付ける |
| 体の絵 | 画面に出している値（ヘルスコネクトの値でも）に合わせる |
| りれき（バイタル） | 時間ごとの行に、みずログの記録と並べて 🔗 付きで出す。心拍数は **1時間に1つ（その時間の最後の値）**。読むのは**表示中の日の月**（1日〜月末）の分 |
| 30日より前 | **読む権限（`READ_HEALTH_DATA_HISTORY`）も求める**。古い月のりれきでもヘルスコネクトの値が出る（端末のヘルスコネクトが古くて使えなければ30日まで） |
| 入力画面でさかのぼるか | さかのぼらない。みずログ・ヘルスコネクトとも**表示中の日だけ**（前の日の値は出さないので日付の表示も変えない） |
| アイコン | 🔗（目視確認で変えてよい） |

## 計画で決めたこと（ユーザ確認なし・妥当な既定値）

- オン/オフは端末ごとの設定（localStorage `mizu-log.healthConnect`）。許可は端末ごとなので、バックアップ・復元には含めない
- 同じ時刻（分まで同じ）ならみずログの記録を優先する（本人が入れた値）
- 月ごとの一覧は変えない（今もバイタルの値を出していない）
- 読む単位: 体温・血圧・体重は**月ごと**にまとめて読む（件数が少ない）。心拍数は**日ごと**に読む
  （スマートウォッチは1分おきなどで書くので、1か月分だと数万件になり、アプリとプラグインの間の受け渡しが重い）。
  入力画面もりれきも同じキャッシュを使う
- 値の丸め: 体温は小数1桁、体重は小数1桁まで（末尾の .0 は消す）、血圧・脈拍は整数
- 読み直す時機: 画面（バイタル入力・りれき）を開いたとき（同じ月・同じ日を60秒以内に読んでいれば読まない）、日付を変えたとき、アプリが前面に戻ったとき、オンにしたとき
- 読み取りに失敗しても記録の操作は止めない（値を出さないだけ。状態はせっていに出す）

## 実装方針

### 0. 準備

- 試作の仮パネルで、エミュレーターのヘルスコネクトにテスト値を足しておく（今日・昨日の複数の時間、心拍数を10分おき、
  40日ほど前の値（30日より前を読めるかの確認用）など）。
  本実装では書き込み権限を外すので、テスト値はこの段階で入れる
- 試作の変更を片づける: `src/components/settings/HealthSpike.tsx` を消し、`SettingsTab.tsx` の仮の行を戻す。
  プラグイン（package.json）と `minSdkVersion = 26` は本実装でそのまま使う

### 1. Android の設定

- [android/variables.gradle](../../android/variables.gradle): `minSdkVersion = 26`（Android 8.0 以上。ヘルスコネクト自体は Android 9 以上で使える）
- [AndroidManifest.xml](../../android/app/src/main/AndroidManifest.xml): `xmlns:tools` を足し、プラグインが足す 47 個のうち
  `READ_BODY_TEMPERATURE` / `READ_BLOOD_PRESSURE` / `READ_HEART_RATE` / `READ_WEIGHT` 以外を `tools:node="remove"` で外す。
  30日より前を読む `READ_HEALTH_DATA_HISTORY` はプラグインが宣言しないので、アプリ側で宣言する
- 新規 `public/privacypolicy.html`（静的。noindex）: 読む項目、表示だけで保存・送信しないこと、許可の取り消し方（ヘルスコネクトの設定）。
  `out/` 経由で `assets/public/` に入り、プラグインの `PermissionsRationaleActivity` が開く

### 2. 読み取りの窓口（src/native）

- 新規 `src/native/healthConnect.ts`（Android ビルドだけが動的 import。`@capgo/capacitor-health` を import するのはここだけ）
  - `availability()` / `checkPermission()` / `requestPermission()`（4項目の read だけ + `requestHistoryAccess: true`）/
    `readMonth(ym)` / `readHeartRateDay(date)` / `openSettings()`
  - `readMonth`: 月の1日 0:00〜翌月1日 0:00（端末のタイムゾーン）の体温・血圧・体重を、許可された項目だけ
    `readSamples({ ascending: true, limit: 1000 })` で読む。`readHeartRateDay`: 表示日の 0:00〜翌0:00 の心拍数
  - 許可の状態に「30日より前も読めるか」（`historyAccessAuthorized` / `historyAccessAvailable`）も含める
- 新規 `src/native/healthClient.ts`（画面から呼ぶ窓口。[notifClient.ts](../../src/native/notifClient.ts) と同じ形。Capacitor を静的に import しない）
  - Android ビルド → `healthConnect.ts` を動的 import
  - Web ビルドで dev/E2E のフラグ（`showAndroidUi()`）のとき → localStorage `mizu-log.fakeHealth`（`{available, granted, samples}`）を返す偽物。
    E2E と dev サーバーの目視で、表示の作りを確かめるため。本番の Web ビルドでは効かない
  - オン/オフの保存 `loadHealthEnabled()` / `saveHealthEnabled()`（localStorage `mizu-log.healthConnect`）

### 3. 純粋関数（src/lib。React・Capacitor に依存しない）

- 新規 `src/lib/health.ts`
  - `HealthVital = VitalRecord & { fromHealth: true; sourceName?: string }`。1サンプル = 1件で、その項目だけ値が入る（血圧は上下）。
    `id` は `hc-<種類>-<platformId か時刻>`。既存の `VitalParts`・比較の仕組みをそのまま使えるように VitalRecord と同じ形にする
  - `toHealthVitals(samples)`: ISO → 端末時刻の `recordedAt` と `recordDate`（[time.ts](../../src/lib/time.ts) の `formatCalendarDate` / `toRecordedAt`）、丸め、
    心拍数は1時間に最後の1つ、時刻順
  - `healthVitalsOn(monthVitals, dayHeartRates, date)`: 表示日の分だけを取り出す（入力画面・りれきの両方で使う）
  - `latestWith(appVitals, healthVitals, field)`: 項目ごとの最新。同じ時刻ならみずログ優先
- [src/lib/aggregate.ts](../../src/lib/aggregate.ts) の `groupVitalEntriesByBandHour(vitals, flags, date, health = [])`
  - 項目 `{type:"health", vital}` を足す。時間の行にヘルスコネクトだけの時間も出る。件数に含める
  - `summary` は今と同じく項目ごとの最新（ヘルスコネクトの値も比べる）。どの項目がヘルスコネクト由来かを `summary.fromHealth`（項目名の配列）で返す

### 4. 状態と読み直し

- [useUiStore.ts](../../src/stores/useUiStore.ts) に `health: { enabled, status, history, byMonth, heartByDate }` を足す（非永続）
  - `status`: `off` / `checking` / `ok` / `denied`（4項目とも許可なし）/ `unavailable`（ヘルスコネクトが無い・古い）/ `error`
  - `history`: 30日より前も読めるか（`granted` / `denied` / `unavailable`）
  - `byMonth[ym] = { vitals, at }`、`heartByDate[date] = { vitals, at }`。`init` で `loadHealthEnabled()` を読む
  - `invalidateHealth()`（読み直しのためにキャッシュを捨てる）
- 新規 `src/components/health/useHealthVitals.ts`: `useHealthVitals(date): HealthVital[]`。オンで許可があり、
  その月・その日のキャッシュが無いか60秒より古ければ読む（同じ読み取りは同時に1つ）。表示日の分だけ返す。オフ・失敗なら `[]`
- [appListeners.ts](../../src/native/appListeners.ts) の resume で `invalidateHealth()` と許可の確認（ヘルスコネクトの設定で取り消されていることがある）

### 5. 画面（見た目の変更あり → 目視 OK 後にテスト）

- 新規 `src/components/settings/HealthConnectPanel.tsx` / `.module.css`（`showAndroidUi()` のときだけ。通知パネルとバックアップの間）
  - 見出し「ヘルスコネクト」。スイッチ「ヘルスコネクトの値も見る」（`health-toggle`、`role="switch"`、`data-on`）
  - 説明「体温・血圧・脈拍・体重を ヘルスコネクトから読んで、バイタルと りれき に 🔗 付きで出します。みずログの きろくには 保存しません。」
  - 状態（`health-status`、`data-state`）: 許可されています / 許可されていません（ヘルスコネクトの設定で許可してください）/
    この端末では使えません / 読めませんでした。「ヘルスコネクトの設定を開く」（`health-open-settings`）
  - 30日より前が読めないときだけ一言出す（`health-history-note`）: 「30日より前の値は 読めません」（許可されていない・端末のヘルスコネクトが古い）
  - オンにすると許可を求める。1つも許可されなければオフに戻して理由を出す
- [VitalsCard.tsx](../../src/components/input/VitalsCard.tsx): `lastWith` を `latestWith(dayVitals, healthVitals, key)` に置き換える。
  「◯時の記録」に `data-testid="vital-last-<temp|bp|pulse|weight>"` と `data-source="app|health"`、ヘルスコネクトなら 🔗（`aria-label="ヘルスコネクトの値"`）。
  体の絵（`fever` / `build` / `pulse` / `bp`）は選ばれた値で決まる（今の式のまま）
- [VitalHistory.tsx](../../src/components/history/VitalHistory.tsx): ヘルスコネクトの項目は `data-testid="health-item"`、時刻・値・🔗 だけで「なおす」「けす」は出さない。
  見出しのまとめ（`VitalParts`）は `fromHealth` の項目の後ろに 🔗。既存の `vital-item` の数は変わらない
- 🔗 の見た目は CSS Modules（`.healthMark`）。インライン style は使わない（[.claude/rules/styling.md](../../.claude/rules/styling.md)）

### 6. テスト

- Vitest
  - 新規 `src/lib/__tests__/health.test.ts`: 時刻の変換（UTC → 端末時刻、0時をまたぐ値の記録日）、丸め、心拍数の間引き、
    月のデータから表示日の分を取り出す、`latestWith`（新しい方・同時刻はみずログ）
  - [aggregate.test.ts](../../src/lib/__tests__/aggregate.test.ts) に追加: ヘルスコネクトだけの時間、まとめの最新と `fromHealth`、件数
- E2E（Web ビルド + `enableAndroidUi` + `mizu-log.fakeHealth`）: 新規 `e2e/health-connect.spec.ts`
  - せってい: 初期はオフ、オンで「許可されています」、再読み込みしても残る。許可なしの偽物なら「許可されていません」でオフに戻る
  - 入力画面: ヘルスコネクトの方が新しい → その値と 🔗、体の絵のチップ（`temp-status-chip`）もその値。みずログの方が新しい → 🔗 なし
  - りれき: `health-item` が出て「なおす」「けす」が無い、心拍数は1時間に1つ、見出しのまとめに 🔗。
    同じ月の別の日へ移っても値が出る（月のデータを使う）。前の月へ移るとその月の値が出る
  - 30日より前を読めない偽物のとき、せっていに `health-history-note` が出る
  - オフ・フラグなし（Web）では何も出ない。既存のテストは偽物を入れないので変わらない
- 視覚回帰: `settings-android` を更新（パネルが増える）。`input-health`・`history-vital-health` を追加
- エミュレーター（手動）: 許可の流れ（30日より前の許可も同じ画面に出る）、privacy policy が開く、ヘルスコネクトの設定で取り消す → 前面に戻ると「許可されていません」、
  テスト値（今日・昨日、心拍数の間引き）の表示、`minSdk 26` で入る

### 7. ドキュメント

- CLAUDE.md のプロジェクト要点に「ヘルスコネクトの値は表示だけ（保存しない）」を一行
- [docs/plans/02](../../docs/plans/02-mizu-log-implementation.md) の意図的差分に #11（ヘルスコネクトの表示）
- [.claude/rules/native.md](../../.claude/rules/native.md) にプラグインのクセ（権限47個を外す、`minSdk 26`、プライバシーポリシーの置き場所、
  心拍数はサンプル単位で返る、30日の制限と `READ_HEALTH_DATA_HISTORY` はアプリ側で宣言）
- [docs/plans/06](../../docs/plans/06-android-app-reminders.md) の P7 手順書の項目に「ヘルスコネクトの許可（使う人だけ）」

## 検証

1. `npm run lint` / `npm run test`（大文字ドライブ `C:\skillup\mizu-log` から）
2. `npm run build:android` が通り、マージ後の Manifest のヘルスコネクト権限が READ 4つと `READ_HEALTH_DATA_HISTORY` だけ
   （`android/app/build/intermediates/merged_manifest/debug/.../AndroidManifest.xml`）
3. `npx playwright test`（ポート3100。E2E の前にエミュレーターを止めてよいかユーザに確認）
4. エミュレーターで手動確認（上の 6 の手動分）→ ユーザの目視
