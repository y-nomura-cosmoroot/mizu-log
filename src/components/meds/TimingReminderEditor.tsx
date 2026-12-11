"use client";

import {
  REMINDER_AFTER_HOURS_MAX,
  REMINDER_AFTER_HOURS_MIN,
  REMINDER_MINUTE_STEP,
} from "@/lib/constants";
import { afterBaseCandidates, defaultReminder } from "@/lib/reminders";
import { HOURS, pad2 } from "@/lib/time";
import { requestNotificationPermissionOnce } from "@/native/notifClient";
import { useAppStore } from "@/stores/useAppStore";
import type { Timing, TimingReminder } from "@/types/records";
import styles from "./TimingReminderEditor.module.css";

type Kind = "none" | TimingReminder["kind"];

const KINDS: ReadonlyArray<{ kind: Kind; label: string }> = [
  { kind: "none", label: "なし" },
  { kind: "time", label: "時刻" },
  { kind: "after", label: "◯時間後" },
];

const STEP_MINUTES = Array.from(
  { length: Math.ceil(60 / REMINDER_MINUTE_STEP) },
  (_, i) => i * REMINDER_MINUTE_STEP
);

const AFTER_HOURS = Array.from(
  { length: REMINDER_AFTER_HOURS_MAX - REMINDER_AFTER_HOURS_MIN + 1 },
  (_, i) => REMINDER_AFTER_HOURS_MIN + i
);

/** 選択肢は5分刻み。読み込んだデータが刻みから外れた分（8:03 等）を持っていたら、それも選択肢に残す */
function minuteOptions(current: number | undefined): number[] {
  if (current == null || STEP_MINUTES.includes(current)) return STEP_MINUTES;
  return [...STEP_MINUTES, current].sort((a, b) => a - b);
}

/**
 * タイミング1件の通知設定（Android 版だけ。マスタ編集の曜日チップの下に出す）。
 * 「なし / 時刻 / ◯をのんでから N 時間後」を切り替え、時刻か基準・時間を選ぶ。
 * 基準に選べるのは自分以外のタイミング。ほかに無ければ「◯時間後」は選べない
 */
export default function TimingReminderEditor({ timing }: { timing: Timing }) {
  const timings = useAppStore((s) => s.timings);
  const setTimingReminder = useAppStore((s) => s.setTimingReminder);

  const name = timing.name;
  const reminder = timing.reminder;
  const current: Kind = reminder?.kind ?? "none";
  const bases = afterBaseCandidates(timings, name);

  const selectKind = (kind: Kind) => {
    if (kind === current) return;
    if (kind === "none") {
      setTimingReminder(name, null);
      return;
    }
    const next = defaultReminder(kind, timings, name);
    if (!next) return;
    setTimingReminder(name, next);
    // 初めて通知を「なし」以外にしたときだけ許可ダイアログを出す（Android 版だけ。Web では何もしない）
    if (current === "none") void requestNotificationPermissionOnce();
  };

  return (
    <div data-testid={`timing-reminder-${name}`} className={styles.root}>
      <div className={styles.kindLine}>
        <span className={styles.label}>🔔 おしらせ</span>
        <div className={styles.kindGroup} role="group" aria-label={`${name}のおしらせ`}>
          {KINDS.map(({ kind, label }) => {
            const on = kind === current;
            return (
              <button
                key={kind}
                type="button"
                data-testid={`timing-reminder-kind-${name}-${kind}`}
                data-on={on}
                aria-pressed={on}
                disabled={kind === "after" && bases.length === 0}
                onClick={() => selectKind(kind)}
                className={styles.kindChip}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {reminder?.kind === "time" && (
        <div className={styles.detail}>
          <select
            data-testid={`timing-reminder-hour-${name}`}
            aria-label={`${name}のおしらせの時`}
            value={reminder.hour}
            onChange={(e) =>
              setTimingReminder(name, { ...reminder, hour: Number(e.target.value) })
            }
            className={`input ${styles.select}`}
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
          <span className={styles.colon}>:</span>
          <select
            data-testid={`timing-reminder-minute-${name}`}
            aria-label={`${name}のおしらせの分`}
            value={reminder.minute}
            onChange={(e) =>
              setTimingReminder(name, { ...reminder, minute: Number(e.target.value) })
            }
            className={`input ${styles.select}`}
          >
            {minuteOptions(reminder.minute).map((m) => (
              <option key={m} value={m}>
                {pad2(m)}
              </option>
            ))}
          </select>
          <span>に おしらせ</span>
        </div>
      )}

      {reminder?.kind === "after" && (
        <div className={styles.detail}>
          <select
            data-testid={`timing-reminder-base-${name}`}
            aria-label={`${name}のおしらせの基準`}
            value={reminder.base}
            onChange={(e) => setTimingReminder(name, { ...reminder, base: e.target.value })}
            className={`input ${styles.select} ${styles.baseSelect}`}
          >
            {bases.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <span>を のんでから</span>
          <select
            data-testid={`timing-reminder-hours-${name}`}
            aria-label={`${name}のおしらせまでの時間`}
            value={reminder.hours}
            onChange={(e) =>
              setTimingReminder(name, { ...reminder, hours: Number(e.target.value) })
            }
            className={`input ${styles.select}`}
          >
            {AFTER_HOURS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
          <span>時間後</span>
        </div>
      )}
    </div>
  );
}
