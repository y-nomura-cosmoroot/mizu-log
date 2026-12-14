import type { Weekday } from "@/types/records";

/** 水タンクの満タン基準量（固定・ユーザー確認済み） */
export const GOAL_ML = 2000;

/** クイックボタンの量（飲水・尿量共通、モックの画面表示のまま） */
export const QUICK_AMOUNTS = [50, 100, 150, 200];

/** 自由入力の初期値 */
export const DEFAULT_CUSTOM_ML = 250;

/** localStorage キー */
export const STORAGE_KEY = "mizu-log";

/** トースト表示時間(ms) */
export const TOAST_MS = 2200;

/**
 * 記録する時間がズレていたときのトースト表示時間(ms)。
 * 「◯時になおす」を読んで押すまでの時間が要るため通常より長め
 */
export const TOAST_FIX_MS = 5000;

/**
 * 通知のボタンで記録したときのトースト表示時間(ms)。通知から戻ってきた直後は画面に目が向いていないので長め
 * （出すのはアプリの画面が見えてから。reminderSync.ts）
 */
export const TOAST_NOTIFICATION_MS = 4000;

/**
 * おしらせの予約の警告（docs/plans/10）のトースト表示時間(ms)。何が起きていて、どこで何を押せば直るかまで読むので長め
 */
export const TOAST_REMINDER_PROBLEM_MS = 7000;

/** タイミングマスタの初期値（名前。曜日は全曜日で作る） */
export const DEFAULT_TIMINGS = ["朝", "昼", "晩"];

/** 全曜日（新規タイミング・旧データ(曜日指定なし)の既定値）。値は Date#getDay の索引 */
export const ALL_WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/**
 * 曜日チップの表示順（月→日、ユーザ指定）。保存値は getDay 索引のまま。
 * カレンダーの見出しは日曜始まりのまま（buildCalendarCells に合わせる）
 */
export const WEEKDAY_ORDER: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];

/** 通知「◯をのんでから N 時間後」の N の範囲と初期値 */
export const REMINDER_AFTER_HOURS_MIN = 1;
export const REMINDER_AFTER_HOURS_MAX = 24;
export const DEFAULT_REMINDER_AFTER_HOURS = 12;

/** 通知「時刻」の初期値と、分の選択肢の刻み */
export const DEFAULT_REMINDER_TIME = { hour: 8, minute: 0 } as const;
export const REMINDER_MINUTE_STEP = 5;

/** 飲む時刻から何分たっても未チェックなら「まだです」をもう一度出すか */
export const REMINDER_OVERDUE_MINUTES = 30;

/** 通知を何日先まで予約するか（アプリを開くたびに作り直す） */
export const REMINDER_HORIZON_DAYS = 14;

/** 一度に予約する通知の上限（Android はアプリごとに500件まで） */
export const REMINDER_MAX_SCHEDULED = 200;

/**
 * 水分のおしらせ（Android 版）: 最後に水を飲んだ記録からこの分数で1回だけ出す。
 * ホームの吹き出しの「促す」もこの分数（intakeAdvice.ts）
 */
export const WATER_REMINDER_MINUTES = 3 * 60;

/** 水分のおしらせを出さない時間帯（WATER_QUIET_START_HOUR:00〜WATER_QUIET_END_HOUR:00 の手前。朝にも回さない） */
export const WATER_QUIET_START_HOUR = 22;
export const WATER_QUIET_END_HOUR = 7;

/** 水分のおしらせのボタン（押すとその量を水として記録する）。Android の通知のボタンは3つまで */
export const WATER_ACTION_AMOUNTS = [100, 150, 200];

/** 薬の量の単位の選択肢 */
export const DOSE_UNITS = ["錠", "袋", "mg", "g"] as const;

/** カメラ撮影OCR(Groq Vision APIサーバー側プロキシ)のエンドポイント */
export const OCR_API_PATH = "/api/ocr";

/** 体重エフェクト: この値以下でシルエットが最も細くなる(kg) */
export const WEIGHT_SLIM_KG = 40;

/** 体重エフェクト: この値で標準体型(kg) */
export const WEIGHT_NORMAL_KG = 55;

/** 体重エフェクト: この値以上でシルエットが最も太くなる(kg) */
export const WEIGHT_HEAVY_KG = 90;

/** 血圧エフェクト: 上(収縮期)がこの値以上で「高血圧」(腕に血管が浮き出る) */
export const BP_HIGH_SYS = 140;

/** 血圧エフェクト: 上(収縮期)がこの値未満で「低血圧」(めまいエフェクト) */
export const BP_LOW_SYS = 90;

/** 脈拍が未入力・記録なしのときに心臓の拍動に使うBPM（通常の心拍） */
export const DEFAULT_PULSE_BPM = 70;

/** 脈拍エフェクト: この値未満で「低い」(心臓が青くなる) */
export const PULSE_LOW_BPM = 60;

/** 脈拍エフェクト: この値超で「高い」(効果線を表示) */
export const PULSE_HIGH_BPM = 100;

export type BandNo = 1 | 2 | 3;

/** 小計帯の定義（記録日=暦日、8時間×3帯。8時・16時は後ろの帯） */
export const BAND_DEFS: ReadonlyArray<{ band: BandNo; label: string }> = [
  { band: 1, label: "0〜7時" },
  { band: 2, label: "8〜15時" },
  { band: 3, label: "16〜23時" },
];
