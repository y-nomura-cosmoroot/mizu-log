# エミュレーター（Pixel 8・1080x2400）を Git Bash から操作する関数。
# 使い方: source .claude/skills/emulator-check/adb.sh
ADB=/c/Android/Sdk/platform-tools/adb.exe
# Git Bash が /sdcard/... を C:/Program Files/Git/sdcard/... に書き換えないようにする
export MSYS_NO_PATHCONV=1

# 起動を待つ（最大5分）
waitBoot() {
  timeout 300 $ADB wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 2; done; echo booted'
}

# 画面写真。操作の直後は古い画面が返ることがあるので、待ってから撮る（既定 1.5 秒）
# shot <file.png> [待つ秒]
shot() { $ADB shell sleep "${2:-1.5}"; $ADB exec-out screencap -p > "$1"; }

# 確認用の縮小版（1080x2400 → 360x800）。縮小版で見た座標は ×3 でタップ位置に戻す
# small <in.png> <out.png>
small() {
  python -I -c "import sys; from PIL import Image; Image.open(sys.argv[1]).resize((360, 800)).save(sys.argv[2])" "$1" "$2"
}

# tap <x> <y>
tap() { $ADB shell input tap "$1" "$2"; }

# ボトムナビ: nav home|vital|meds|history|settings
nav() {
  case "$1" in
    home) tap 108 2250 ;;
    vital) tap 324 2250 ;;
    meds) tap 540 2250 ;;
    history) tap 757 2250 ;;
    settings) tap 973 2250 ;;
    *) echo "nav: home|vital|meds|history|settings" ;;
  esac
}

# システムの画面（許可ダイアログ・設定・ファイル）の文字を読む。
# みずログの画面を出している間は dump が終わらないことがあるので timeout を付けてある
texts() {
  timeout 30 $ADB shell "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml" | grep -o 'text="[^"]\+"'
}

# 文字が完全一致するノードの中心をタップ（システムの画面向け。WebView の中は座標で押す）
# tapText <文字>
tapText() {
  local b
  b=$(timeout 30 $ADB shell "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml" |
    grep -o "text=\"$1\"[^>]*bounds=\"\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]\"" | head -1 |
    grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]')
  [ -z "$b" ] && { echo "not found: $1"; return 1; }
  set -- $(echo "$b" | grep -o '[0-9]*')
  tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 ))
}

# 予約中のアラームの時刻。パッケージ名は完全一致させる（.debug が混ざらないよう "}" まで付けて探す）
# alarms jp.ynomura.mizulog | jp.ynomura.mizulog.debug
alarms() {
  $ADB shell dumpsys alarm | grep -A3 "$1}" | grep -o "origWhen=[0-9-]* [0-9:]*" | sort
}

# 通知欄を開く / 閉じる
shade() { $ADB shell cmd statusbar expand-notifications; }
unshade() { $ADB shell cmd statusbar collapse; }

# 端末の時刻が HHMMSS を過ぎるまで待つ（例: waitUntil 170510）。Bash のツールの timeout も長めにする
waitUntil() { $ADB shell "while [ \$(date +%H%M%S) -lt $1 ]; do sleep 2; done; date"; }
