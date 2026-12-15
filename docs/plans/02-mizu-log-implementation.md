# mizu-log 実装計画（デザイン確定後）

## Context

要件定義（[01-mizu-log-requirements.md](01-mizu-log-requirements.md)）とデザインブリーフを経て、Claude Designで作成したデザインモックが [design/mizu-log App.dc.html](../../design/mizu-log%20App.dc.html) に確定した。**このモックが実装すべきUI・挙動の正**。本計画はモックをNext.jsアプリとして実装し、Vercelにデプロイ可能な状態にするもの。最終フェーズはPlaywrightによるE2Eテストで、**全テストがパスすることがプロジェクトの完了条件**。

### モックの構造（読解・検証済み）

ボトムナビ5タブのモバイルSPA（モックは4タブ。5つ目の「せってい」は差分表 #9）（max-width:430px、Noto Sans JP、水色基調）:

1. **home（飲水量/尿量）**: 日付ナビ+カレンダー（未来日不可）、⏰時刻セレクタ（0〜23時の1ブロック。モックは14時→翌13時の2ブロックだが実装は差分表 #7）、画面全体が左右2分割の水タンク（左=飲水/青、右=尿量/黄、日合計/2000mlで水位）、クイックボタン＋50/＋100/＋150/＋200+自由入力、今日の合計、飲み忘れアラートバナー、帯小計バー（0〜7時/8〜15時/16〜23時/合計）
2. **input（バイタル）**: バイタルカード（体温select 34.0〜41.0、血圧上下、脈拍、体重、人体SVGが体温で色変化: 平熱=青/37℃〜=オレンジ微熱/38℃〜=赤高熱）、1保存=1レコード（全項目空は拒否）、便・食事のワンタップカード（回数表示）
3. **meds（おくすり）**: きょうの分 X/Y、チェックモード（タイミング行、未=黄+「のんだ!」/済=✓）⇔マスタ編集モード（タイミング↑↓/削除/追加、薬の名前・量・タイミングタグ）
4. **history（りれき）**: サブタブ3つ（飲水量/尿量・バイタル・おくすり）。帯カード→時間ごとの折りたたみ行→個別記録（なおす/けす）。1日の合計。おくすりは飲み忘れ結果カード（⚠️/🎉）

共通: ボトムシート編集（ml=±10ステッパー、バイタル=全項目フォーム）、トースト（2.2秒）、rowpopアニメーション。

**時間ロジック**（2026-09 に暦日化）: 記録日=暦日（0:00〜23:59。`getRecordDate(now)` は現在時刻の暦日そのまま）。band(h)= 0〜7時→帯1、8〜15時→帯2、16〜23時→帯3（8時間×3）。時刻の並び順は数値昇順（`HOURS=[0..23]`、ソートは `(a,b)=>a-b`）。分は「今の記録日かつ選択時刻=現在時なら現在分、他は0分」。

### スコープ決定（ユーザー確認済み）

- **バックアップ（エクスポート/インポート）機能は作らない**（今後も追加予定なし）
- **タンク満タン基準 = 2000ml 固定**（定数）
- **クイックボタン = ＋50/＋100/＋150/＋200**（飲水・尿量共通。モックの画面表示のまま）
- 初期データ: タイミングマスタ「朝・昼・晩」のみ。記録・薬は空（モックのサンプルデータは投入しない）

## 技術スタック・方針

- **Next.js (App Router) + TypeScript**、`src/` ディレクトリ構成
- **Tailwindは使わない**。モックは100%インラインstyleのため、`React.CSSProperties` オブジェクトへ1対1で忠実に移植（動的スタイルはモック同様JS生成）。グローバルは `globals.css` に body+`@keyframes spinwave/toastin/rowpop` のみ。頻出チップ系は `src/lib/styles.ts` に定数化
- フォントは `next/font/google` の `Noto_Sans_JP`（400/500/700/900）
- 状態管理: **Zustand**。永続データは `persist` ミドルウェアで localStorage 単一キー `mizu-log`（`{state, version}` エンベロープ+`migrate`+`partialize`）。UI状態（タブ/表示日/選択時刻/トースト/シート）は非永続の別ストア
- SSR対策: `onRehydrateStorage` で `hasHydrated` フラグ、`AppShell` はハイドレーション完了までシェルのみ描画
- **検索除け**: `app/layout.tsx` の Metadata API で `robots: { index: false, follow: false }` → **`<meta name="robots" content="noindex, nofollow">` を出力** + `app/robots.ts` で `Disallow: /`
- テスト: **Vitest**（lib/のユニット）+ **Playwright**（E2E、chromium）
- **コミットはユーザー検証完了の合図まで一切しない**（CLAUDE.md規約。git init のみ行う）

## セットアップ（Windows / PowerShell）

リポジトリ直下が非空（CLAUDE.md/docs/design）のため `create-next-app` は一時フォルダ経由:

```powershell
npx create-next-app@latest _scaffold --ts --app --src-dir --eslint --no-tailwind --import-alias "@/*" --use-npm --yes
Get-ChildItem _scaffold -Force | Where-Object { $_.Name -ne '.gitignore' } | Move-Item -Destination . -Force
# _scaffold\.gitignore の内容(node_modules/.next等)を既存 .gitignore に手動マージ + playwright-report/ test-results/ を追記
Remove-Item _scaffold -Recurse -Force
npm i zustand
npm i -D vitest @playwright/test
npx playwright install chromium
git init
```

scripts: `dev` / `build` / `start` / `lint` / `test`(vitest run) / `test:watch` / `e2e`(playwright test) / `e2e:ui`

## データモデル（src/types/records.ts）

```typescript
export type RecordDate = string;   // 'YYYY-MM-DD' 暦日の記録日（0:00〜23:59。v3 以降）
export type IntakeKind = 'water' | 'urine';

export interface IntakeRecord {    // 飲水・尿量: 個別記録を全保持、集計は表示時
  id: string;
  kind: IntakeKind;
  recordedAt: string;      // 'YYYY-MM-DDTHH:mm' ローカルnaive ISO（正）。暦日部分は recordDate と常に一致（v3 の不変条件）
  recordDate: RecordDate;  // 派生キャッシュ（集計キー）
  ml: number;
}

export interface VitalRecord {     // バイタル: 1保存=1レコード、空文字=未入力
  id: string; recordedAt: string; recordDate: RecordDate;
  temp: string; bpSys: string; bpDia: string; pulse: string; weight: string;
}

export type FlagKind = 'stool' | 'meal';
export interface FlagRecord { id: string; kind: FlagKind; recordedAt: string; recordDate: RecordDate; }

export type MedChecks = Record<RecordDate, Record<string, number>>; // 記録日(暦日)×タイミング名→チェック時の時(0-23。0 は正当な値)

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;          // Date#getDay と同じ（0=日 … 6=土）
export interface Timing {                                  // v3: タイミングは {name, weekdays} オブジェクト
  name: string;            // 結合キー（medChecks のキー・Medicine.timings・testid）。書き換えない
  weekdays: Weekday[];     // 飲む曜日（昇順・重複なし・空にしない。旧データ/新規は全曜日）
}

export type DoseUnit = '錠' | '袋' | 'mg' | 'g';
export interface Medicine { id: string; name: string; doseAmount: string; doseUnit: DoseUnit; timings: string[]; } // v2: dose→doseAmount+doseUnit

export interface AppData {
  intakes: IntakeRecord[]; vitals: VitalRecord[]; flags: FlagRecord[];
  medChecks: MedChecks; timings: Timing[]; medicines: Medicine[];
}
```

### モックとの意図的な差分（この通り実装する）

| # | モック | 実装 | 理由 |
|---|---|---|---|
| 1 | メモリ内サンプルデータ | 空データ+タイミング「朝/昼/晩」 | 実運用開始状態 |
| 2 | バイタル空判定に血圧下(d)を含めない | 5項目全空のときのみ「どれか1つ入れてね」 | 血圧下のみ入力の記録消失防止 |
| 3 | 便・食事の削除は「日+時の最初の1件」 | id指定で削除 | 正確性 |
| 4 | バイタル編集は参照同一性で特定 | idで特定 | 永続化と両立 |
| 5 | 履歴アコーディオン開閉がサブタブ間で共有 | サブタブローカルstate | 簡素化 |
| 6 | タイミングに曜日の概念なし | マスタは月〜日チップ（`timing-weekday-<name>-<wd>`）で編集、チェック画面には全行に一文（`timing-day-label-<name>`、`data-on`）を出し（毎日は「まいにちのむ」、曜日指定ありは「きょうは◯よう日だからのむ日」。強調は共通）、曜日指定ありの行にだけ表示専用チップ（`timing-row-weekday-<name>-<wd>`、表示中の日は `data-today` でリング）を並べる。対象外の日は薄色・「のんだ！」なし、最低1曜日 | 週数回の薬に対応。いつ飲む設定かをチェック画面でも分かるように（ユーザ要望 2026-09） |
| 7 | 時刻セレクタ14時→翌13時の2ブロック、帯ラベル14〜21時/22〜翌5時/翌6〜13時 | 0〜23時の1ブロック（4列×6行）、帯ラベル 0〜7時/8〜15時/16〜23時 | 記録日を暦日に変更（ユーザ要望 2026-09） |
| 8 | チェック済みの行は ✓ のみで、飲んだ時はおくすりタブに出ない | 「のんだ！」の位置に、チェック時に選んでいた時を1行で大きく表示（`timing-taken-<name>`、「17時にのんだ」。数値だけ大、単位「時」と「にのんだ」は小）。表示のみで解除は左の ✓。曜日対象外の日でもチェック済みなら出す（数値はグレー） | 飲んだ時間をチェック画面でも確認できるように（ユーザ要望 2026-11） |
| 9 | ボトムナビ4タブ（飲水量/尿量・バイタル・おくすり・りれき） | 右端に「せってい」タブ（`nav-settings`、`?tab=settings`）を追加。中身は通知の状態パネル（Android 版だけ）と、きろくのバックアップ・復元（JSON ファイル。Web 版・Android 版の両方。復元は全上書き）。せっていタブではヘッダーの日付ナビ・時間ナビ・「今日に戻る」を出さない | Android アプリ化（docs/plans/06）。Web 版とアプリの間の移行・機種変更に使う（ユーザ要望 2026-12） |
| 10 | タイミングに通知の概念なし | Android 版だけ、マスタ編集の各タイミングに「🔔 おしらせ」（なし / 時刻 / ◯をのんでから N 時間後）を出す（`timing-reminder-<name>`） | 飲み忘れ通知・12時間アラーム（docs/plans/06、ユーザ要望 2026-12） |
| 11 | バイタルは みずログの記録だけ | Android 版だけ、せっていの「ヘルスコネクトの値も見る」（`health-toggle`、初期はオフ）をオンにすると、ヘルスコネクトの体温・血圧・脈拍（心拍数）・体重を 🔗 付きで出す。入力画面の「◯時の記録」（`vital-last-<temp\|bp\|pulse\|weight>`、`data-source`）は表示中の日の みずログとヘルスコネクトの新しい方（同じ時刻なら みずログ）で、体の絵もその値。りれき（バイタル）は時間の行に並べる（`health-item`、なおす・けすなし、心拍数は1時間に1つ）。表示だけで、記録・バックアップには入らない | 血圧計・体重計・スマートウォッチの値も並べて見たい（docs/plans/07、ユーザ要望 2026-12） |
| 12 | 飲水の吹き出しは画面を開いているときだけ | Android 版だけ、最後に水を飲んだ記録から3時間後に「促す」文言で1回だけ通知する（22:00〜6:59 は出さない。通知を押すと今日の飲水量/尿量タブ）。せっていの通知パネルに「水分のおしらせ」のスイッチ（`water-reminder-toggle`、初期はオン、端末ごと） | 開いていなくても水分をとるきっかけにしたい（docs/plans/08、ユーザ要望 2026-12） |
| 13 | ホームの上に飲み忘れの帯（`med-alert-banner`）と、パネルの上に水分の吹き出し（`intake-advice-bubble`） | ホームのいちばん上に、アプリのアイコンの猫（`pet-row` の `icon-cat`、`data-mood`・`data-event`）が住んでいて、「飲み忘れあり！」と水分の声かけを猫の吹き出しとして話す（testid・文言・出る条件は同じ。2つあるときは飲み忘れから5秒ごとに交互。段の高さは固定で、吹き出しの有無でパネルが動かない）。ふだんは器の水を ぺろぺろ、水分の吹き出しに合わせて キラキラ（ほめる）・「…」（促す）・「〜」（飲みすぎ）。飲水を記録すると ごくごく飲む（飲みすぎのときは キラキラなし）。「のんだ！」で画面の下から器なしの猫のカード（`med-celebration`）が出て カリカリを食べる。Android 版だけ、おしらせの時刻から30分たっても のんでいないと ぐったりする（おしらせなしのタイミングは数えない。のんだら戻る） | 患者さんが自分から水を飲む・くすりを飲み忘れないための はげみ（docs/plans/11、ユーザ要望 2026-12） |

## ディレクトリ構成とモック→コンポーネント対応

```text
src/
  app/        layout.tsx(robotsメタ+フォント) / page.tsx / robots.ts / globals.css
  components/ AppShell.tsx(タブ+?tab=同期+ハイドレーションゲート) / Header.tsx / CalendarPopup.tsx
              TimeSelector.tsx(3画面共通) / BottomNav.tsx / Toast.tsx
    home/     HomeTab / TankBackground / PetRow(猫+吹き出し) / MedsAlertBubble / IntakeAdviceBubble / IntakePanel(kind='water'|'urine') / SubtotalBar
    pet/      IconCat(アイコンの猫SVG・動き) / MedCelebration(「のんだ！」のカード)
    input/    InputTab / VitalsCard / BodyFigure(人体SVG, data-fever属性) / StoolMealCard
    meds/     MedsTab / TimingCheckRow / TimingMasterCard / MedicineMasterCard
    history/  HistoryTab / WaterUrineHistory / VitalHistory / MedsHistory / HourAccordionRow
    sheets/   BottomSheet / MlEditSheet / VitalEditSheet
  lib/        constants.ts(GOAL_ML=2000, QUICK_AMOUNTS=[50,100,150,200], 帯定義, ALL_WEEKDAYS/WEEKDAY_ORDER)
              time.ts / aggregate.ts / meds.ts / migrate.ts(persist の移行・正規化) / calendar.ts / styles.ts / id.ts
  stores/     useAppStore.ts(persist v3。migrate は lib/migrate.ts) / useUiStore.ts
  types/      records.ts
e2e/          Playwrightテスト
src/lib/__tests__/  Vitestユニットテスト
```

モックの行対応: L23-62→Header+CalendarPopup、L66-91(+L272-297,L369-394の複製)→TimeSelector共通化、L94-150→homeタブ各部、L157-265→history3サブタブ、L299-363→inputタブ、L397-451→medsタブ、L455-492→シート+トースト、L494-498→BottomNav。

E2E安定化のため主要素に `data-testid` を設計段階から付与（`water-hour-ml`, `water-day-total`, `subtotal-w1`, `quick-water-150`, `nav-meds`, `hour-row-15`, `med-alert-banner`, `body-figure`(+`data-fever`), `toast` 等）。

## タブ/ルーティング: 単一ルート `/` + `?tab=` クエリ同期

- `?tab=home|input|meds|history|settings`、履歴サブタブは `&sub=water|vital|meds`
- タブはZustand UIストアで即時切替し、`window.history.replaceState` でURL反映・初期表示時にURLから復元（`router.replace`は使わない: サーバー往復とSuspense境界が不要）
- E2Eで `page.goto('/?tab=meds')` のdeep-linkとリロード後のタブ維持が可能になる
- `viewDate`（表示中の記録日）と `selHour` はメモリのみ（リロードで「今」に戻る=モック挙動と一致）

## コアロジック（lib/、全関数 now を引数で受けて決定的に）

- `time.ts`: `getRecordDate(now)`（暦日 'YYYY-MM-DD'）/ `band(h)`（0〜7→1 / 8〜15→2 / 16〜23→3）/ `HOURS=[0..23]` / `toRecordedAt(date,h,m)`（記録日と同一暦日。日付を跨がない）/ `weekdayIndexOf(date)`（0=日…6=土）/ `parseRecordedAt` / `WEEKDAY_LABELS` / `targetMinute(viewDate,selHour,now)` / `addDays` / `formatDateLabel`（'8/14(金)'）
- `aggregate.ts`: `sumForHour` / `sumForBand` / `sumForDay` / `groupIntakesByBandHour`（帯→時→個別、分昇順）/ `groupVitalEntriesByBandHour`（時間行サマリ=最新バイタル+💩🍴件数）/ `countFlags`
- `meds.ts`: `makeTiming` / `timingNames` / `isTimingActiveOn` / `activeTimings`（その記録日の曜日に飲む対象）/ `uncheckedTimings`（現行マスタ基準・その日の曜日で有効なタイミングのみ）/ `groupMedChecksByBandHour`（履歴。曜日に関係なく全実績）/ `medsForTiming`（'グラセプター 1mg ・ プレドニン 2錠' or '（くすりの登録なし）'）/ `sortMedicines`（最小タイミングindex順、タグ無し最後）
- `migrate.ts`: `PERSIST_VERSION=3` / `healAppData`（冪等・形状のみ。`merge` で毎回）/ `normalizeAppData`（recordDate 再導出+不正レコード除去）/ `rebucketLegacyMedChecks`（0〜13時→翌暦日、衝突は据え置き）/ `migratePersisted`（絶対に throw しない。未知 version は正規化のみ）
- `calendar.ts`: `buildCalendarCells`（未来disabled/今日/選択中）

**Vitestケース**: 記録日=暦日（0:00・13:59・14:00・23:59 が当日、月初/元日の未明も当日）、`toRecordedAt` が日付を跨がない（月末・年末含む）、band境界（7/8, 15/16, 23/0）、`HOURS` の昇順、`weekdayIndexOf` 7日分、`targetMinute` 3分岐、同一時間内複数件の合算、帯別小計、未チェック抽出（曜日対象外は含めない）、マスタ削除後の判定、薬ソート、カレンダー未来日、persistのmigrate（`migrate.test.ts`: v1/v2→v3 ディスパッチ・recordDate 再導出・medChecks 再配置と衝突時の据え置き・timings の曜日付与・未知 version の非初期化・毒入り形状でも throw しない）。

## E2Eテスト計画（Playwright）

設定: `viewport: 430×940`、`locale: 'ja-JP'`、`timezoneId: 'Asia/Tokyo'`（必須）、`webServer` で dev server 自動起動（`E2E_PROD=1` で build+start に切替）。各テストは新規コンテキスト=localStorage空。時刻は `page.clock.install({time})` で固定し決定的にする。

| spec | シナリオ |
|---|---|
| `home-record` | (a)クイック記録→この時間/日合計/帯小計/トースト反映、飲水・尿量の独立集計 (b)同一時間の複数回入力→合算表示、履歴に個別2件 |
| `time-navigation` | (c)過去時刻への記録（‹›+ドロップダウン0〜23時の1ブロック、3時→帯1・14時→帯2・23時→帯3、0時で‹→23時）、過去日付への記録（‹で前日、›で今日より先に進めない）、カレンダー未来日disabled (d)0時境界: 23:30→記録日=当日、00:05にclock進めてreload→記録日切替（翌日）・合計リセット、前日に100ml残存 (e)日付跨ぎ追従: reloadせず1分後に表示日が今日へ追従（`syncDay`） |
| `history-edit` | (e)なおす→±10シート→全集計更新、けす→再計算、やめる→変更なし |
| `meds` | (f)マスタ編集（薬追加・タグON・タイミング追加・並び替え）→チェックモード反映、全チェック→バナー消灯→履歴に実績+🎉カード、チェック解除→再点灯、タイミング削除→薬タグからも除去、曜日OFF→その日は薄色・「きょうは◯よう日だからのまない日」と表示専用チップ・分母から除外・月ごと⚠️なし、全タイミング対象外の日は「のむおくすりが ありません」、最後の曜日は外せずトースト |
| `persistence` | (g)記録→reload→全値保持、localStorageエンベロープ形式検証（`version` 3、timings が `{name, weekdays}`）、`?tab=history&sub=vital` deep-link維持 |
| `migration` | 旧エンベロープ（v2: 14時起点・timings 文字列）を注入→暦日で合計・小計が並ぶ、medChecks の0〜13時が翌暦日へ（衝突分は元の日に据え置き）、`version` 3 で書き戻し・timings オブジェクト化・`mizu-log.bak.v2` に元データ退避、v1（dose 文字列）→量/単位分割、未知 version（99）は記録保持・再配置なし、version なしでも白画面にならない |
| `input-vitals` | (i)全項目空→拒否トースト、体温36.5/37.2/38.5→`data-fever` と平熱/微熱/高熱チップ、保存→直近表示+入力クリア+履歴反映、なおすシート (h)便2回・食事1回→回数表示・履歴の💩🍴・1件だけ削除 |
| `seo` | `meta[name="robots"]`=noindex,nofollow、`/robots.txt` に `Disallow: /` |

## 実装フェーズ

| フェーズ | 内容 | 完了条件 |
|---|---|---|
| P0 セットアップ | scaffold移設、フォント、globals.css、robots(メタ+robots.ts)、AppShell+ナビ骨格、vitest/playwright設定 | dev起動・build成功・robotsメタ出力 |
| P1 型+ロジック | types、lib一式、ユニットテスト | `npm run test` 全パス |
| P2 ストア+永続化 | useAppStore(persist v1)+useUiStore+ハイドレーションゲート | リロードで保持、エンベロープ形式 |
| P3 共通UI | Header+CalendarPopup、TimeSelector、Toast、`?tab=`同期 | 日付/時刻移動・deep-link動作 |
| P4 homeタブ | タンク・IntakePanel・SubtotalBar・バナー | 記録→即時反映 |
| P5 inputタブ | VitalsCard+BodyFigure+StoolMealCard | 保存/体温色/件数動作 |
| P6 medsタブ | チェック+マスタ編集+バナー結線 | チェック→進捗→バナー消灯 |
| P7 historyタブ | 3サブタブ+アコーディオン+シート編集/削除 | 追加→表示→編集→再計算 |
| P8 仕上げ | モックと並べて目視照合、lint+build | 警告ゼロ・見た目差異なし |
| **P9 E2E（最終）** | e2e/全spec実装→修正ループ | **`npx playwright test` 全パス + `E2E_PROD=1` でも全パス = 完了** |

## ドキュメント更新（実装と併せて行う）

- `01-mizu-log-requirements.md` の未確定事項を更新: バックアップ機能=作らない（決定）、クイックボタン=＋50/＋100/＋150/＋200（決定）
- CLAUDE.md の「計画後に記載」欄（プロジェクト要点/主要ディレクトリ/よく使うコマンド/ハマりどころ）は、実装完了後に内容を提案してユーザー確認のうえ記入

## 検証方法

```powershell
npm run dev                                # 各フェーズ: 430px幅で目視、モックHTMLと並べて比較
npm run test                               # P1以降: ユニットテスト
npm run build; npm run start               # 本番ビルド+ http://localhost:3000/robots.txt 確認
npx playwright test                        # P9: E2E全実行
$env:E2E_PROD='1'; npx playwright test     # 最終ゲート: 本番ビルド相手に全パス
```

リスク対策: SSRハイドレーション不整合→`hasHydrated`ゲート+`new Date()`依存はクライアント評価のみ / E2E時刻フレーク→全テスト`page.clock`固定+`timezoneId`指定 / 非空ディレクトリ→`_scaffold`経由。

完了後、Vercelデプロイとコミット/pushは**ユーザーの検証完了の合図を待ってから**行う。
