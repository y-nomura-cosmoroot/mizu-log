"use client";

import { useState } from "react";
import { ALL_WEEKDAYS, WEEKDAY_ORDER } from "@/lib/constants";
import { dueCheckTime, reminderSummary } from "@/lib/reminders";
import {
  WEEKDAY_LABELS,
  getRecordDate,
  isCurrentHour,
  pad2,
  targetMinute,
  weekdayIndexOf,
} from "@/lib/time";
import { showAndroidUi } from "@/native/buildTarget";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import type { Timing } from "@/types/records";
import MedDoseList from "./MedDoseList";
import medsStyles from "./meds.module.css";
import styles from "./TimingCheckRow.module.css";

/**
 * タイミング1件のチェック行。
 * 2段目に、毎日のタイミングなら「まいにちのむ」、曜日を絞っているなら
 * 「きょうは 金よう日だからのまない日」の一文を出す（曜日と判定は同じ強調）。
 * 曜日を絞っているタイミングだけ、3段目にマスタと同じ月〜日チップを表示専用で並べる
 * （表示中の日の曜日はリングで示す。毎日はすべてONで情報が無いので出さない）。
 * inactive（その日の曜日に飲まない）なら薄色にして記録はさせない。
 * ただし既にチェック済みなら ✓ を表示して解除だけできる（誤チェックを直せるようにする）
 */
export default function TimingCheckRow({
  timing,
  inactive = false,
}: {
  timing: Timing;
  inactive?: boolean;
}) {
  const medicines = useAppStore((s) => s.medicines);
  const medChecks = useAppStore((s) => s.medChecks);
  const medCheckMinutes = useAppStore((s) => s.medCheckMinutes);
  const timings = useAppStore((s) => s.timings);
  const toggleMedCheck = useAppStore((s) => s.toggleMedCheck);
  // 通知は Android 版だけなので、おしらせの時刻も Android 版だけに出す（Web では dev/E2E のフラグがあるときだけ）。
  // MedsTab はハイドレーション後にしか描画されないので、初回描画で localStorage を読んでよい
  const [androidUi] = useState(showAndroidUi);
  const viewDate = useUiStore((s) => s.viewDate);
  const selHour = useUiStore((s) => s.selHour);
  const movedTiming = useUiStore((s) => s.movedTiming);
  const startPetMed = useUiStore((s) => s.startPetMed);

  const name = timing.name;
  // チェック時に選んでいた時（0〜23）。0時も正当な値なので != null で判定する
  const takenHour = (medChecks[viewDate] ?? {})[name];
  const checked = takenHour != null;
  // 分は表示しないが「◯をのんでから N 時間後」の通知時刻に使うので保存する（記録と同じ決め方）。
  // のんだ にしたとき（解除ではないとき）は、下から猫のカードが出て カリカリを食べる
  const toggle = () => {
    toggleMedCheck(viewDate, name, selHour, targetMinute(viewDate, selHour, new Date()));
    if (!checked) startPetMed();
  };
  const canToggle = !inactive || checked;
  // 毎日飲むタイミングはチップを出さない（全部ONで情報が無く、行が長くなるだけのため）
  const everyday = timing.weekdays.length >= ALL_WEEKDAYS.length;
  const viewWeekday = weekdayIndexOf(viewDate);
  const isToday = viewDate === getRecordDate(new Date());
  // のまない曜日は通知も出ないので表示しない
  const reminder =
    androidUi && timing.reminder && !inactive
      ? reminderSummary(timing.reminder, viewDate, timings, medChecks, medCheckMinutes)
      : null;
  // おしらせの時刻を過ぎていれば「8:00 に のんだ！」も出す（通知のボタンと同じ2択にする）
  const now = new Date();
  const dueTime =
    androidUi && timing.reminder && !inactive && !checked
      ? dueCheckTime(timing.reminder, viewDate, timings, medChecks, medCheckMinutes, selHour, now)
      : null;
  const toggleDue = () => {
    if (!dueTime) return;
    toggleMedCheck(viewDate, name, dueTime.hour, dueTime.minute);
    startPetMed();
  };
  // 2択のときの「のんだ！」の上に添える言葉。上の時の欄を今と違う時にしていたら「いま」ではないので、その時を出す
  const drankWhen = isCurrentHour(viewDate, selHour, now) ? "いま" : `${selHour}時に`;

  return (
    <div
      data-testid={`timing-row-${name}`}
      data-inactive={inactive}
      className={`${styles.row} ${checked ? styles.isChecked : ""} ${
        name === movedTiming ? medsStyles.isMoved : ""
      }`}
    >
      <div className={styles.rowMain}>
        {canToggle ? (
          <button
            data-testid={`timing-check-${name}`}
            onClick={toggle}
            className={styles.checkBtn}
          >
            {checked ? "✓" : ""}
          </button>
        ) : (
          <span className={`${styles.checkBtn} ${styles.checkPlaceholder}`} aria-hidden="true" />
        )}
        <div className={styles.body}>
          <div className={styles.title}>
            {name}{" "}
            <span className={styles.status}>
              {checked ? "チェックずみ" : inactive ? "" : "まだ"}
            </span>
          </div>
          <div className={styles.meds}>
            <MedDoseList medicines={medicines} timing={name} size="sm" layout="stacked" />
          </div>
        </div>
        {!checked && !inactive && !dueTime && (
          <button
            data-testid={`drank-btn-${name}`}
            onClick={toggle}
            className={styles.drankBtn}
          >
            のんだ！
          </button>
        )}
        {/* おしらせの時刻を過ぎていれば2択。「のんだ！」は1つのときと同じ大きさのまま、上に小さく「8:00 に」「いま」を添えて縦に並べる
            （添えた文字もボタンの中なので、文字の所を押しても記録できる） */}
        {!checked && !inactive && dueTime && (
          <div className={styles.drankChoices}>
            <button
              data-testid={`drank-due-btn-${name}`}
              data-on-time="true"
              onClick={toggleDue}
              className={styles.drankChoice}
            >
              <span className={styles.drankWhen}>
                {dueTime.hour}:{pad2(dueTime.minute)} に
              </span>
              <span className={`${styles.drankBtn} ${styles.drankPill}`}>のんだ！</span>
            </button>
            <button
              data-testid={`drank-btn-${name}`}
              onClick={toggle}
              className={styles.drankChoice}
            >
              <span className={styles.drankWhen}>{drankWhen}</span>
              <span className={`${styles.drankBtn} ${styles.drankPill}`}>のんだ！</span>
            </button>
          </div>
        )}
        {/* チェック済みなら「のんだ！」の位置に飲んだ時を出す（表示のみ。解除は左の ✓ で行う） */}
        {checked && (
          <div data-testid={`timing-taken-${name}`} className={styles.taken}>
            <b className={styles.takenNum}>
              {takenHour}
              <span className={styles.takenUnit}>時</span>
            </b>
            <span className={styles.takenLabel}>にのんだ</span>
          </div>
        )}
      </div>

      <div
        data-testid={`timing-day-label-${name}`}
        data-on={!inactive}
        className={styles.dayLine}
      >
        {everyday ? (
          <b className={styles.dayEmph}>まいにちのむ</b>
        ) : (
          <>
            {isToday ? "きょうは " : ""}
            <b className={styles.dayEmph}>{WEEKDAY_LABELS[viewWeekday]}よう日</b>
            だから
            <b className={styles.dayEmph}>{inactive ? "のまない日" : "のむ日"}</b>
          </>
        )}
      </div>

      {/* 通知の設定（Android 版だけ）。時刻を数字で強調し、「◯をのんでから N 時間後」は根拠として添える */}
      {reminder && (
        <div data-testid={`timing-reminder-label-${name}`} className={styles.reminderLine}>
          <span aria-hidden="true">🔔</span>
          {reminder.time != null ? (
            <>
              <b className={styles.reminderTime}>{reminder.time}</b>
              <span>に おしらせ</span>
              {reminder.note && <span className={styles.reminderNote}>（{reminder.note}）</span>}
            </>
          ) : (
            <span>{reminder.note}に おしらせ</span>
          )}
        </div>
      )}

      {!everyday && (
        <div className={styles.weekdayChips} role="group" aria-label={`${name}をのむ曜日`}>
          {WEEKDAY_ORDER.map((wd) => (
            <span
              key={wd}
              data-testid={`timing-row-weekday-${name}-${wd}`}
              data-on={timing.weekdays.includes(wd)}
              data-today={wd === viewWeekday}
              className={styles.weekdayChip}
            >
              {WEEKDAY_LABELS[wd]}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
