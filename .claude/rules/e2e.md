---
paths:
  - "e2e/**"
---

# E2E（Playwright）の書き方

ポート・ビルドの分け方は CLAUDE.md、視覚回帰の決まりは [styling.md](styling.md) の「視覚回帰」を参照。ここは書き方の落とし穴。

## 時計（page.clock）

- `openApp` は `page.clock.install` で時刻を入れるだけで、**時計は実時間で進む**。タイマーで変わる表示を確かめるときは止めてから `page.clock.runFor(ms)` で進める
- `page.clock.pauseAt(t)` は**今より前の時刻だと失敗する**（`Cannot fast-forward to the past`）。止めるときは [helpers.ts](../../e2e/helpers.ts) の `pauseClock`（ページの今の時刻の1秒先で止める）を使う。
  止めると setTimeout / setInterval / requestAnimationFrame も止まる（トーストや猫の動きが消えなくなる）。CSS アニメと React の描画は止まらない
- **ホームの猫の吹き出しは、2つあると5秒ごとに入れ替わる**（「飲み忘れ」→「水分を」。PetRow）。ホームを開いてすぐ吹き出しを見るテストや撮影は **`pauseOnHome`** を使う。
  時計を止めてから ほかのタブ → ホームと開き直すので、かならず「飲み忘れ」から始まる。
  `pauseClock` だけだと、開くのに5秒以上かかったとき（並列で重いと9秒かかった例がある）止める前に入れ替わっている。
  ホーム以外のタブで開いて止めてから、ホームへ移るテストは `pauseClock` でよい（ホームを開いた時点から数えるため）

## 位置・大きさを測る

- **フォントを読み込んでから測る**。`openSeeded` は `document.fonts.ready` を待つが、`openApp` は待たない。
  ホームのパネルの中身は縦の中央寄せなので、代わりのフォントで測ると数px ずれる（シードなしで待つなら `openSeeded(page, "/", null, time)`）
- 2つの要素の距離を比べるときは、スクロールに左右されないよう**同じ基準からの差**で比べる（例: 猫の段の上端から「今日の合計」まで）
