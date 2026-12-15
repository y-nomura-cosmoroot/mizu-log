# 11 アイコンの猫（飲水・内服のはげみ）

## Context

ユーザ要望（2026-12-15）: このアプリの大きな目的は、患者さんが**自分から水を飲むこと**と**くすりの飲み忘れを防ぐこと**。
そのやる気につながる仕組みとして、アプリのアイコンの猫をホームに住まわせ、今ある吹き出しを猫にしゃべらせる。
使い捨ての試作（scratchpad の `pet-proto/index.html`）で形を詰め、ユーザが「いいね」と確認済み。

試作の途中で決めたこと（ユーザ確認済み）:

- 猫は**アイコン（[src/app/icon.svg](../../src/app/icon.svg)）の絵そのまま**。器の水を飲む青い猫。ドット絵・色違い・首輪・育成・図鑑・バイタルの反応は**作らない**
- 控えめに: しゃべるのは**今ある吹き出しの文言だけ**（[intakeAdvice.ts](../../src/lib/intakeAdvice.ts) の `ADVICE_MESSAGES`）と「飲み忘れあり！」
- **ぐったり**するのは、**おしらせの時刻から30分たっても のんだ がないとき**だけ（アプリの再通知と同じ基準）。
  時刻前のおくすりと、**おしらせを設定していないおくすりは数えない**（Web 版は おしらせが無いので ぐったりしない）。のんだら すぐ戻る
- 日をまたぐ「げんき」の持ち越しは**作らない**（猫は いまの様子だけで変わる）
- 「飲み忘れあり！」は帯をやめて**猫がしゃべる**。出る条件は**今の帯のまま**（時刻に関係なく、今日まだのおくすりがあれば）。
  水分の吹き出しもあるときは **5秒ごとに交互**。**ホームの高さが変わらない**ように、猫と吹き出しの段は高さ固定
- 記録したときの動き:
  - 飲水（ホームの＋ボタン・＋記録）: ごくごく飲んで しぶき → 顔を上げて キラキラ。**2000ml を超えたら キラキラは出さない**（飲みすぎを ほめない）
  - おくすり「のんだ！」: 画面の下から**器なしの猫**のカードが出て、カリカリ**3粒**が落ちてきて もぐもぐ食べる → ぴょん、キラキラ → 消える（約3.4秒）

> 承認後の最初の作業: この計画を `docs/plans/11-icon-cat.md` にコピーする（CLAUDE.md の Plan モード運用）。
> あわせて試作を `design/icon-cat-prototype.html` に残す（動きの正。scratchpad は消えることがあるため。design/ は lint 対象外・git 管理外なので、この PC にだけ残る）。

## 猫の様子（試作どおり）

| 状態 | 姿勢 | しるし |
| --- | --- | --- |
| ふだん（吹き出しなし） | 器の水を ぺろぺろ（頭を上下）。6秒に1回 顔を上げて見回す。口から しずく＋波紋 | — |
| いいペース（praise） | 顔を上げる・しっぽを速く振る | キラキラ |
| そろそろ水分を（urge） | 顔を上げる | 「…」（順に点く） |
| 飲みすぎ（caution） | 顔を上げる・おなかが少し ふくらむ | 「〜」 |
| 飲み忘れの吹き出しだけ | 顔を上げる | — |
| ぐったり（30分すぎて まだ） | 頭を垂らす・しっぽが下がる・色が少し くすむ | 汗 |

顔を上げる = 首の付け根 (35.5, 31) を軸に頭を −20°。頭は白いふち（stroke）で からだと分ける。顔を上げている間は しずくを消し、器のふちの切り欠きを埋める。

## 実装方針

### 1. 純粋関数（src/lib）

- [reminders.ts](../../src/lib/reminders.ts) に `overdueTimings(timings, medChecks, medCheckMinutes, date, now): string[]`
  - 今日の曜日に飲む（`isTimingActiveOn`）・おしらせあり（`t.reminder`）・未チェック（`hasCheck`）で、
    `dueAt(...)` が決まり、`now >= due + REMINDER_OVERDUE_MINUTES` のもの。`planReminders` の overdue と同じ考え方
- 新規 `src/lib/petMood.ts`
  - `petMood({ advice, overdue, hasUnchecked }): PetMood`
    （`"limp" | "full" | "thirsty" | "happy" | "remind" | "drink"`。優先: limp → advice の caution/urge/praise → remind → drink）
  - `homeBubbles(hasUnchecked, advice): ("meds" | "advice")[]`（meds が先）
- 新規 `src/lib/iconCatPaths.ts`: icon.svg の1本の path を部品に分けた d 文字列（bowl / head / body / tail / drop / eyeL / eyeR）と、
  軸の座標（首 35.5,31・頭の中心 40.5,25.6・しっぽ 17.2,33.8）・ふちを埋める path。目は頭の穴なので、頭と同じ path で描く

### 2. 猫の部品（新規 src/components/pet/）

- `IconCat.tsx` + `IconCat.module.css`
  - props: `mood: PetMood`、`event: "drink" | "med" | null`、`reward`（drink のあと キラキラ）、`noBowl`（「のんだ！」の猫）
  - `data-testid="icon-cat"`、`data-mood`、`data-event`（E2E が見る）。`aria-hidden`
  - 動きは**すべて CSS Modules の keyframes**（同じ module に置く。styling.md の事故歴）。軸は `transform-box: view-box` + `transform-origin`（SVG 座標）
  - 試作で `style` に入れていた値は、クラスと data 属性に置きかえる（inline style 禁止のため）:
    しぶきの向き → `.spl1〜3`、カリカリ・キラキラの遅れ → `.kb1〜3`・`.pop1〜4`、ごくごくの終わりの角度 → `[data-end]` で CSS 変数を設定
  - **アニメを止めても姿勢が正しく見えるように**、各ポーズのクラスに静止時の transform/opacity を書く（keyframes の 0% と同じ）。
    視覚回帰は `animations: "disabled"`（無限アニメは最初の状態に戻る）で撮るため
  - 色は TS に置く（styling.md「SVG の fill/stroke 色は TS」）: 青 `#2b8fd6`、くすみ、カリカリ、キラキラ
- `PetRow.tsx` + `PetRow.module.css`（ホームの いちばん上・**高さ固定**）
  - 左に猫（水のタンク側）、右に吹き出し。`homeBubbles` が2つなら 5秒ごとに交互（`setInterval`、マウントで meds から）
  - ぐったりの判定: `overdueTimings` を**今日のときだけ**。`showAndroidUi()` が false（Web）なら数えない（TimingCheckRow と同じ出し分け）。
    分単位で変わるので、PetRow の中で1分ごと＋表示復帰で `now` を取り直す（`nowHour` は時単位でしか変わらないため）
  - 飲水の動き: `useUiStore` の `petDrinkSeq` が増えたら `event="drink"` で約2.3秒（`key` で動きを頭から）
- 吹き出し
  - [IntakeAdviceBubble](../../src/components/home/IntakeAdviceBubble.tsx): しっぽを**下向き → 左向き**（猫の方）に。色・`data-testid`・`data-state`・文言の選び方は そのまま
  - [MedsAlertBanner](../../src/components/home/MedsAlertBanner.tsx) → 猫の吹き出しの形に作り替える（赤系の色・「飲み忘れあり！」「◯・◯ がまだです」「›」・押すと おくすりタブ）。
    **`data-testid="med-alert-banner"` と文言は変えない**（meds.spec.ts が多く参照）
- `MedCelebration.tsx`（[AppShell](../../src/components/AppShell.tsx) の `<Toast />` の隣）: `petMedSeq` が増えたら、器なしの猫のカードを ボトムナビとトーストより上に 約3.4秒 出す（`pointer-events: none`）

### 3. つなぐ

- [useUiStore.ts](../../src/stores/useUiStore.ts)（非永続）: `petDrinkSeq` / `petMedSeq` と `bumpPetDrink()` / `bumpPetMed()`
- [HomeTab.tsx](../../src/components/home/HomeTab.tsx): 帯と吹き出しを外して `<PetRow />` に。`add("water", …)` で `bumpPetDrink()`（尿量では動かない）
- [TimingCheckRow.tsx](../../src/components/meds/TimingCheckRow.tsx): 未チェック → チェックのとき（「のんだ！」・「8:00 に のんだ！」・左の丸）に `bumpPetMed()`。解除では出さない
- [reminderSync.ts](../../src/native/reminderSync.ts): 通知のボタンで記録したとき（`checkMedFromNotification` で実際に記録した場合・add-water）も、トーストと同じく `whenVisible` で bump

### 4. テスト（目視 OK の後に回す）

- Vitest
  - `overdueTimings`: 時刻の30分前後（ちょうど30分を含む）・after 型（基準が未チェックなら数えない）・のまない曜日・チェック済み・おしらせなし
  - `petMood` / `homeBubbles` の優先順
  - `iconCatPaths`: 部品をつなぐと icon.svg の d と一致する（アイコンを変えたら気づけるように）
- E2E
  - [animations.spec.ts](../../e2e/animations.spec.ts): ホームの猫の待機アニメが動いている・＋100 で drink のアニメが始まる・「のんだ！」でカードが出て消える（styling.md の決まり）
  - home: 吹き出しが2つのとき 5秒で入れ替わる（`page.clock.pauseAt` → `runFor(5000)`）／吹き出しが 無い・1つ・2つ で**下のパネルの位置が同じ**（`boundingBox().y`）
  - Android UI（`enableAndroidUi`）: おしらせ 8:00 の朝が 8:29 は ぐったりしない → 8:31 は `data-mood="limp"` → のんだ で戻る。おしらせなしは ぐったりしない
  - [meds.spec.ts](../../e2e/meds.spec.ts) の帯のテスト: 吹き出しが交互に変わって揺れないよう、帯を見るテストは `page.clock.pauseAt` で止めてから確かめる
- 視覚回帰: ホームの5ショット（home-seeded / -empty / -hour-dropdown / -calendar / -toast）が変わる。目視 OK の後に `--update-snapshots`。
  ぐったりのショット（Android UI）を1つ足す

### 5. ドキュメント

- [docs/plans/02](../../docs/plans/02-mizu-log-implementation.md) の「意図的差分」表に、ホームの帯と吹き出し → 猫（モックは更新しない）
- [README.md](../../README.md) のホームの説明
- 手順書 [patient-guide.md](../../docs/guide/patient-guide.md): ホームの写真と、猫の説明（ぐったりは おしらせの30分後・のんだら戻る）。PDF とリリース APK は最後に、ユーザに確認してから作り直す（versionName を上げるかも その時に確認）
- 学び（keyframes を止めても姿勢が正しい書き方 など）は、終わったときに rules への追記を提案する

## 検証

1. dev サーバー（ユーザのポート3000）で、ホームの猫・吹き出しの交互・＋ボタンの動き・「のんだ！」のカード・高さが変わらないことを**ユーザが目視** → OK
   （Android 専用のぐったりは `mizu-log.forceAndroidUi=1` で確認）
2. `npm run lint` / `npm run test`（大文字ドライブ `C:\skillup\mizu-log` から）
3. `npx playwright test`（ポート3100）→ 視覚回帰の差分がホームだけかを確かめてから `--update-snapshots`
4. エミュレーター（emulator-check skill）で、通知の「のんだ」「+150ml」から開いたときも猫が動くこと（エミュレーターを起動してよいか先に確認）
5. 手順書の写真 → PDF → `npm run android:apk`（ユーザに確認してから）
