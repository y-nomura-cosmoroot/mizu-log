# 08 水分のおしらせ（Android 版）と、おくすりの再通知の文言

## Context

ユーザ要望（2026-12-11）:

- ホームの吹き出し「最後に水分を取ってから少し時間が空いています。ひとくちどうぞ」を、通知でも出したい。せっていタブで出すかどうかを選べるようにする
- おくすりの「30分後」の通知（再通知）の本文を変えたい

今の作り:

- 吹き出しは画面を開いているときだけ出る。最後の飲水（水の記録）から3時間（[intakeAdvice.ts](../../src/lib/intakeAdvice.ts) の `URGE_THRESHOLD_MIN`）で「促す」。夜中でも出る
- 通知はおくすりだけ。[reminders.ts](../../src/lib/reminders.ts) の `planReminders` で「これから出す通知」を毎回まるごと計算し、
  [reminderSync.ts](../../src/native/reminderSync.ts) が予約中との差分（`diffSchedule`）だけ取り消し・予約する。チャンネルは `med-reminder`「おくすりの通知」

> 承認後の最初の作業: この計画を `docs/plans/08-water-reminder.md` にコピーする（CLAUDE.md の Plan モード運用）。

## 決定事項（ユーザ確認済み 2026-12-11）

| 項目 | 決定 |
| --- | --- |
| 水分のおしらせを出す時刻 | 最後に水を飲んだ記録から **3時間後に1回だけ**（飲まないままでも、次は出さない） |
| 夜 | **22:00〜6:59 に当たる分は出さない**（朝にも回さない） |
| せってい | 通知パネルに「水分のおしらせ」のスイッチ。**初期値はオン** |
| おくすりの再通知（30分後） | タイトルはそのまま「◯のおくすりがまだです」。**本文を「おくすりは忘れずにのみましょう」** に変える |
| おくすりの時間の通知 | 変えない（「◯のおくすりの時間です」「のんだら「のんだ！」をおしてください」） |

## 計画で決めたこと（既定値。目視のときに変えてよい）

- 基準は**水の記録（kind water）の中でいちばん新しい時刻**。尿は数えない。記録が1件も無ければ出さない（吹き出しは 0:00 起点だが、通知は飲み始めてから）
- 記録を足す・直す・消すたびに予約し直す。あとで飲んだら、出ている水分の通知は通知欄から消す
- 1日の目標（2000ml）に達していても出す（吹き出しと同じ判定）
- 文言: タイトルは吹き出しの「促す」文言（`ADVICE_MESSAGES.urge`）から1つ（改行は除く。同期のたびに変わらないよう、予約のキーから決める）。
  本文は「のんだら 飲水量に 記録しましょう」
- 通知のチャンネルを分ける: 「水分の通知」（id `water-reminder`、重要度はおくすりと同じ）。スマホの設定で、おくすりとは別に音・オフを変えられる。
  せっていの「通知の音を変える」「テスト通知」は、おくすりの通知のまま
- 通知を押すと「飲水量/尿量」タブを、今日・今の時間で開く
- オン/オフは端末ごとの設定（localStorage `mizu-log.waterReminder`。`"0"` でオフ、無ければオン）。バックアップ・復元には含めない（ヘルスコネクトのスイッチと同じ）
- 通知の許可: オンで、まだ一度も許可を聞いていなければ、**水を記録したときに1回だけ**聞く（今の `requestPermissionOnce`。おくすりの通知を「なし」以外にしたときと同じ仕組みで、聞くのは全体で1回）
- 30分後の通知の本文を変えると、予約済みの分は次の同期（起動・前面に戻る・記録の変更）で中身の指紋が変わり、自動で予約し直される
- Web 版は変えない（通知は無い。吹き出しはそのまま）

## 実装方針

### 1. 純粋関数（src/lib）

- [constants.ts](../../src/lib/constants.ts): `WATER_REMINDER_MINUTES = 180`、`WATER_QUIET_START_HOUR = 22`、`WATER_QUIET_END_HOUR = 7`。
  [intakeAdvice.ts](../../src/lib/intakeAdvice.ts) の `URGE_THRESHOLD_MIN` は `WATER_REMINDER_MINUTES` を使う（値は同じ）
- [reminders.ts](../../src/lib/reminders.ts):
  - `REMINDER_OVERDUE_BODY = "おくすりは忘れずにのみましょう"`。`reminderText("overdue", …)` の本文を差し替える
  - `ReminderKind` に `"water"` を足す。`planReminders` の入力に `water?: { enabled: boolean; intakes: IntakeRecord[] }`
  - `planWaterReminder`: 最後の水の記録 + 3時間 が今より後で、夜（22〜7時）でなければ1件。key は `water|<最後の recordedAt>`、
    recordDate は出す日、timing は `""`。おくすりの分と合わせて `assignIds` する（ID が重ならない）
  - `readExtra` が kind `"water"` を読めるように。`deliveredToClear` に水分の分を足す（今の計画の水分の key と違う＝あとで飲んだ、オフ、古い、を消す）
  - `waterReminderText(key)`（タイトル・本文）
- 既存の `diffSchedule` はそのまま使える（指紋で比べる）

### 2. Android（src/native）

- [notifications.ts](../../src/native/notifications.ts): `ensureChannel` で「水分の通知」も作る。`schedule` で kind が water なら `WATER_CHANNEL_ID`
- [reminderSync.ts](../../src/native/reminderSync.ts):
  - `planReminders` に `water: { enabled: useUiStore.waterReminder, intakes: useAppStore.intakes }` を渡す
  - 購読を足す: `intakes` が変わったら同期（DEBOUNCE）。水の記録が増えてオンなら `requestPermissionOnce`。`waterReminder` が変わったら同期
  - タップ: kind が water なら `openHomeFromNotification(now)`、それ以外は今までどおり おくすりタブ

### 3. 状態（src/stores/useUiStore.ts）

- `waterReminder: boolean`（`init` で localStorage から読む。無ければ true）
- `setWaterReminder(on)`（localStorage に保存）
- `openHomeFromNotification(now)`（`openMedsFromNotification` と同じ形で、tab を home・今日・今の時間に）

### 4. 画面（見た目の変更あり → 目視 OK 後にテスト）

- [ReminderStatusPanel.tsx](../../src/components/settings/ReminderStatusPanel.tsx): 通知パネルにスイッチ「水分のおしらせ」
  （`data-testid="water-reminder-toggle"`、`role="switch"`、`data-on`）と説明
  「最後に水分を とってから 3時間たったら おしらせします（22時〜7時は 出しません）」を足す。
  スイッチの見た目は [HealthConnectPanel](../../src/components/settings/HealthConnectPanel.module.css) のスイッチと同じ作り
  （2か所で同じなら `settings/settings.module.css` へ移す）。インライン style は使わない
- Web のフラグ表示（`forceAndroidUi` / E2E）でも押せる（保存だけ。通知は出ない）

### 5. テスト

- Vitest [reminders.test.ts](../../src/lib/__tests__/reminders.test.ts):
  - 30分後の本文が「おくすりは忘れずにのみましょう」、時間の通知は変わらない
  - 水分: 最後の記録 + 3時間に1件。21:59 は出す / 22:00・6:59 は出さない / 7:00 は出す（日をまたぐ例: 20:30 → 23:30 は出さない、4:30 → 7:30 は出す）
  - オフ・記録なし・時刻が過ぎた分は出さない。尿は数えない。おくすりと ID が重ならない
  - `readExtra` / `diffSchedule` / `deliveredToClear`（あとで飲んだら消す・オフで消す）
- E2E [settings.spec.ts](../../e2e/settings.spec.ts): Android の画面で「水分のおしらせ」が初期オン → オフ → 再読み込みでもオフ。Web（フラグなし）では出ない
- 視覚回帰: `settings-android` を更新（通知パネルが伸びる）
- エミュレーター（[emulator-check skill](../../.claude/skills/emulator-check/SKILL.md)。デバッグ版）:
  水を記録 → `alarms` で3時間後の予約、夜に当たる時刻なら予約なし、オフで消える。
  CDP で記録の時刻を2時間57分前にして、数分後に出る通知を撮る → 押すと飲水量タブ。
  おくすりの30分後の通知の本文

### 6. ドキュメント

- 手順書 [docs/guide/patient-guide.md](../../docs/guide/patient-guide.md) の 3章に「水分のおしらせ」（写真: せっていのスイッチ・通知）
- README の機能（通知）、[docs/plans/02](02-mizu-log-implementation.md) の意図的差分に #12、
  [.claude/rules/native.md](../../.claude/rules/native.md)（チャンネルが2つ・水分の通知の決まり）
- リリース APK を作り直す（P7 で直した privacypolicy.html の文言も入る）

## 検証

1. `npm run lint` / `npm run test`（大文字ドライブ `C:\skillup\mizu-log` から）
2. 目視: dev サーバー（3000、ユーザ）の `forceAndroidUi` でせっていのスイッチ → ユーザ OK
3. `npx playwright test`（ポート3100。前にエミュレーターを止めてよいか確認）
4. エミュレーターで通知（上の 5 の手動分）→ ユーザの目視
5. `npm run android:apk`
