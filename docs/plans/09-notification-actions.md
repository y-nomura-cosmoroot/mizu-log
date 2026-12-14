# 09 通知のボタンで記録する（Android 版）

## Context

ユーザ要望（2026-12-11）: Android 版でだけできる機能として「通知のボタンで記録」を付ける。
今は通知を押してアプリを開き、タブを選んで「のんだ！」や「+100」を押している。いちばんよく使う操作を、通知のボタン1回で済ませたい。

今の作り:

- 通知は [reminders.ts](../../src/lib/reminders.ts) の `planReminders` で計画し、[reminderSync.ts](../../src/native/reminderSync.ts) が差分だけ予約する（[docs/plans/06](06-android-app-reminders.md)・[08](08-water-reminder.md)）
- 通知を押すと `N.onTap` が extra を受け、おくすりは `openMedsFromNotification`、水分は `openHomeFromNotification` で画面を開く

プラグイン（@capacitor/local-notifications 8.3.1）で確かめたこと:

- `registerActionTypes` で登録したボタンの組を、通知の `actionTypeId` で付けられる。組はプラグインの保存領域に入り、通知を出すときに読まれる
- ボタンは `PendingIntent.getActivity` なので、**押すとアプリが開く**（記録は WebView の中にしか無いので、開かずに記録はできない）。
  `localNotificationActionPerformed` に `actionId` が入る（ふつうのタップは `"tap"`）。押した通知は通知欄から消える
- イベントはリスナーを付けるまでプラグインが持っている（アプリが終了していても、起動してから届く）

> 承認後の最初の作業: この計画を `docs/plans/09-notification-actions.md` にコピーする（CLAUDE.md の Plan モード運用）。

## 決定事項（ユーザ確認済み 2026-12-11）

| 項目 | 決定 |
| --- | --- |
| おくすりの通知（時間です・まだです） | ボタン「**8:00 に のんだ**」「**いま のんだ**」の2つ（2026-12-12 に変更。下の「変更」）。「10分後」は作らない |
| 水分の通知 | ボタン「**+100ml**」「**+150ml**」「**+200ml**」 |
| 押したあと | **記録した画面のまま**（裏に戻さない）。水分は「飲水量/尿量」、おくすりはその記録日のおくすりタブを開き、トーストで知らせる |

## 変更（ユーザ確認済み 2026-12-12）: おくすりのボタンを「8:00 に のんだ」「いま のんだ」の2つに

最初は「のんだ！」1つで、押した時刻で記録していた。8:00 の通知を 9:10 に押すと 9:10 に のんだ になる。
遅れて押すのは「押し忘れ」のことが多く、看護師が見る記録が実際より遅くなるため、飲む時刻で記録するボタンを足した。

- 「8:00 に のんだ」: 飲む時刻（再通知「まだです」でも元の時刻）で記録する。「8:00」はその通知の飲む時刻（「N時間後」なら計算した時刻。例 21:15）
- 「いま のんだ」: 今までの「のんだ！」と同じ（時 = 今の時、分 = `targetMinute`）。遅れて飲んだときに使う。
  「◯をのんでから N 時間後」のおしらせはチェックの時刻から次を計算するので、遅れて飲んだのに「8:00 に のんだ」を押すと次のおしらせが早まる
- 通知の2行目（時間です）は「のんだら ボタンを おしてください」（前は「のんだら「のんだ！」をおしてください」）
- トーストは記録した時刻を出す: 「朝のおくすりを 8:00 に のんだ にしました」。すでに のんだ なら今までどおり何も変えない
- 作り: ボタンの文字は通知ごとには渡せず、登録した組から出る。そこで組を**飲む時刻ごと**に分ける（`medActionTypeId(8, 0)` = `mizu-log-med-0800`）。
  予約の直前に、その起動でまだ登録していない組だけ `registerActionTypes` する。
  プラグインは組ごとに保存ファイル（SharedPreferences）を作って消さないが、増えるのは使った時刻の数だけ
- 通知の extra に飲む時刻（`dueHour`・`dueMinute`）を入れる。無い・不正なら「8:00 に のんだ」は記録しない（おくすりタブを開くだけ）
- 組と本文が変わるので指紋も変わり、予約済みの通知は次の同期で予約し直される

## 追記（ユーザ確認済み 2026-12-14）: おくすり画面の2択

通知を見のがしてあとでアプリを開いた人も、おしらせの時刻で記録できるよう、おくすり画面のチェック行にも通知と同じ2択を出す。

- 出す条件（`dueCheckTime`。`src/lib/reminders.ts`）: Android の画面・のむ日・未チェック・その日の飲む時刻が決まっている（「◯時間後」は基準をチェックしてから）・飲む時刻を過ぎている・
  飲む時刻の「時」が「のんだ！」で記録する時（上の時の欄）と違う（同じなら、どちらを押しても同じ「◯時にのんだ」なので出さない）
- 見た目: 「のんだ！」のボタンは1つのときと同じ大きさのまま縦に2つ並べ、上に小さく「8:00 に」「いま」を添える（薬の名前の幅を今と同じに保つため。
  右に横長のボタンを縦に並べる案・下に横並びにする案は、長い薬名で名前が細切れになる／行ごとにボタンの場所が変わるため見送った）。
  小さい文字もボタンの中で、押せば記録される
- 時刻どおりの方（「8:00 に」）は、できた側の緑（`--c-ok-700`）。「いま」はふだんの「のんだ！」と同じ青
- 上の時の欄を今と違う時にしていたら、「いま」の代わりに「12時に」と出す（その時で記録されるため。`isCurrentHour`）
- 押したときの記録: 「8:00 に」は飲む時刻（時・分）、「いま」は今までの「のんだ！」と同じ（時 = 上の時の欄、分 = `targetMinute`）

## 計画で決めたこと（既定値。目視のときに変えてよい）

- 「のんだ！」の記録は、通知から開いてアプリの「のんだ！」を押したのと同じにする:
  記録日 = 通知の記録日、時 = 今の時、分 = `targetMinute(記録日, 今の時, 今)`（[time.ts](../../src/lib/time.ts)。今日なら今の分、昨日の分なら 0）。
  30分後の再通知は、次の同期で計画から外れて取り消される
- すでに のんだ になっていたら何もしない（**押し直しで外れないように**。アプリのボタンは切り替えなので `toggleMedCheck` を素のまま呼ばない）。
  タイミングがマスタから消えていたら記録しない（画面だけ開く）
- 水分のボタンは、今日・今の時刻に水として記録する（ホームの「+100」と同じ。通知が昨日の分でも、飲んだのは今なので今日）
- トースト:
  - 水分: ホームと同じ「20:05 に 飲水 +150ml をきろくしました」（文言を作る関数を lib に移して、ホームと共有する）
  - おくすり: 「朝のおくすりを のんだ にしました」。すでに のんだ なら「朝のおくすりは もう のんだ になっています」
- テスト通知にはボタンを付けない
- すでに予約してある通知にもボタンが付くよう、指紋（fingerprint）にボタンの組を入れる（次の同期で予約し直される）
- 画面ロック中に押すと、Android がロックの解除を求める（アプリを開くため）。手順書に書く

## 実装方針

### 1. 純粋関数（src/lib）

- [constants.ts](../../src/lib/constants.ts): `WATER_ACTION_AMOUNTS = [100, 150, 200]`
- [reminders.ts](../../src/lib/reminders.ts):
  - ボタンの組の ID（おくすりは飲む時刻ごとの `medActionTypeId(時, 分)`、水分は `WATER_ACTION_TYPE`）、
    ボタンの ID（`"took-due"`・`"took-now"`・`"water-100"` など）と、
    `reminderActionTypes(予約する通知)`（`registerActionTypes` に渡す一覧。タイトル「8:00 に のんだ」「いま のんだ」「+100ml」…）
  - `PlannedReminder` に `actionTypeId`、extra に飲む時刻（`dueHour`・`dueMinute`）。`fingerprint` に `actionTypeId` を入れる
  - `resolveTap(extra, actionId)`: 押されたものから、やることを1つ返す
    - `{ type: "check-med", date, timing, time }`（おくすりの通知の「8:00 に のんだ」は `time` = 飲む時刻、「いま のんだ」は `"now"`）
    - `{ type: "add-water", ml }`（水分の通知の「+◯ml」。量は `WATER_ACTION_AMOUNTS` にあるものだけ）
    - `{ type: "open-home" }`（水分の通知のタップ）
    - `{ type: "open-meds", date }`（それ以外。テスト通知・読めない通知・知らないボタンは今と同じおくすりタブ）
- トーストの文言を作る関数（例 `intakeToastText(kind, ml, hour, minute)`）を lib に置き、[HomeTab.tsx](../../src/components/home/HomeTab.tsx) もそれを使う（表示は変わらない）

### 2. Android（src/native）

- [notifications.ts](../../src/native/notifications.ts):
  - 予約の直前に `ensureActionTypes(reminderActionTypes(schedule))`（その起動でまだ登録していない組だけ `registerActionTypes`）
  - `schedule` で `actionTypeId: p.actionTypeId`
  - `onTap` のハンドラに `actionId` も渡す
- [reminderSync.ts](../../src/native/reminderSync.ts): タップの処理を `resolveTap` の結果で分ける
  - check-med: `openMedsFromNotification` → まだなら記録（`hasCheck`（[meds.ts](../../src/lib/meds.ts)）で確かめてから `toggleMedCheck`）→ トースト
  - add-water: `openHomeFromNotification` → `addIntake("water", ml, 今日, 今の時, 今の分)` → トースト
  - open-home / open-meds: 今までどおり。どれも最後に一番上へスクロール（今の処理を残す）
  - リスナーは NativeBridge（ハイドレーション後に描画）から付くので、記録を書く時点で永続データは読み込み済み

### 3. 画面

- アプリの中の見た目は、トーストの文言（おくすり）が増えるだけ。通知のボタンはエミュレーターで目視（目視 OK の後にテスト）

### 4. テスト

- Vitest [reminders.test.ts](../../src/lib/__tests__/reminders.test.ts):
  - `planReminders` が due/overdue に `MED_ACTION_TYPE`、水分に `WATER_ACTION_TYPE` を付ける
  - ボタンの組の違う古い予約（指紋が違う）は `diffSchedule` で予約し直しになる
  - `resolveTap`: tap / took / water-100・150・200 / 知らない量（water-999）/ テスト通知 / extra なし / おくすりの通知に水のボタン（とその逆）
  - `reminderActionTypes` のタイトル
  - トーストの文言（ホームと同じ「15:00 に 飲水 +150ml をきろくしました」）
- E2E: 通知は Web で出せないので足さない。ホームのトーストの既存テストで、文言の関数の移動を確かめる
- エミュレーター（[emulator-check skill](../../.claude/skills/emulator-check/SKILL.md)。デバッグ版）:
  1. 数分後のおくすりの通知 →「のんだ！」→ おくすりタブで のんだ になり、トーストが出て、30分後の予約が消える（`alarms`）
  2. 水分の通知（CDP で最後の記録を2時間56分前に）→「+150ml」→ 飲水量が +150、トースト、次の予約
  3. アプリを最近の画面から消してからボタンを押しても記録される
  4. すでに のんだ のときに「のんだ！」→ 外れない

### 5. ドキュメント

- 手順書 [patient-guide.md](../../docs/guide/patient-guide.md) の3章: ボタンの説明、写真（[notification.png](../../docs/guide/images/notification.png)・[notification-water.png](../../docs/guide/images/notification-water.png) をボタン付きで撮り直す）、ロック中は解除が要ること
- [README.md](../../README.md) の通知の説明
- [.claude/rules/native.md](../../.claude/rules/native.md) のプラグインのクセ: ボタンはアプリを開く・押した通知は消える・組は保存領域に入り、通知を出すときに読まれる・指紋にボタンの組を入れる理由
- リリース APK を作り直す（最後に、ユーザに確認してから）

## 検証

1. `npm run lint` / `npm run test`（大文字ドライブ `C:\skillup\mizu-log` から）
2. デバッグ版をエミュレーターに入れて、通知のボタンとトーストをユーザが目視 → OK
3. `npx playwright test`（ポート3100。前にエミュレーターを止めてよいか確認）
4. エミュレーターで上の 4 の 1〜4
5. 手順書の写真（リリース版で撮る）→ `npm run android:apk`
