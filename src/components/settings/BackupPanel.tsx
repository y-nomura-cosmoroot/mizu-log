"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { formatDateLabel } from "@/lib/time";
import {
  buildExport,
  exportFileName,
  formatExportedAt,
  parseExport,
  type ParseResult,
  type TransferFailure,
} from "@/lib/transfer";
import { saveJsonFile } from "@/native/fileSave";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import settingsStyles from "./settings.module.css";
import styles from "./BackupPanel.module.css";

type Parsed = Extract<ParseResult, { ok: true }>;
type Failure = TransferFailure | "read";

const FAILURE_TEXT: Record<Failure, string> = {
  empty: "ファイルが 空です",
  "not-json": "みずログの バックアップファイルでは ありません",
  "not-mizu-log": "みずログの バックアップファイルでは ありません",
  "newer-version": "新しい版の みずログで バックアップした ファイルです。アプリを 新しくしてください",
  broken: "ファイルが こわれていて 読めません",
  read: "ファイルを 読めませんでした",
};

/** 数値だけを太く、単位は小さく（.claude/rules/ui-number-emphasis.md） */
function Count({ n, unit }: { n: number; unit: string }) {
  return (
    <b className={styles.num}>
      {n}
      <span className={styles.unit}>{unit}</span>
    </b>
  );
}

/**
 * きろくのバックアップと復元（Web 版・Android 版の両方）。
 * - バックアップ: 全データを JSON ファイルに保存する（Web はダウンロード、Android は保存先を選ぶ画面）
 * - 復元: ファイルを選ぶ → 中身の確認欄 → 「復元する」で全データを置き換える（今のきろくは全て消える）。
 *   ファイルの種類（.json）では絞らない。機種によってはファイルが選べなくなるため、中身で確かめる
 */
export default function BackupPanel() {
  const replaceAll = useAppStore((s) => s.replaceAll);
  const showToast = useUiStore((s) => s.showToast);
  const fileRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  // 確認欄はパネルの下に出て、ボタンがボトムナビの裏に隠れることがあるので、
  // 隠れるときだけ確認欄の下端（＋ボトムナビ分の scroll-margin-bottom）まで送る。
  // block: "nearest" は Chrome が scroll-margin を数えず「見えている」と判断して動かないので使わない
  useEffect(() => {
    const el = confirmRef.current;
    if (!parsed || !el) return;
    const navSpace = parseFloat(getComputedStyle(el).scrollMarginBottom) || 0;
    if (el.getBoundingClientRect().bottom + navSpace > window.innerHeight) {
      el.scrollIntoView({ block: "end", behavior: "smooth" });
    }
  }, [parsed]);

  const backup = async () => {
    setSaving(true);
    try {
      const now = new Date();
      const result = await saveJsonFile(exportFileName(now), buildExport(useAppStore.getState(), now));
      if (result === "saved") showToast("バックアップを 保存しました");
      else if (result === "downloaded") showToast("バックアップを ダウンロードしました");
      else if (result === "failed") showToast("保存できませんでした");
    } finally {
      setSaving(false);
    }
  };

  const chooseFile = () => {
    setFailure(null);
    setParsed(null);
    fileRef.current?.click();
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 同じファイルをもう一度選んでも change が起きるように空にしておく（file はそのまま読める）
    e.target.value = "";
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      setFailure("read");
      return;
    }
    const result = parseExport(text);
    if (result.ok) setParsed(result);
    else setFailure(result.reason);
  };

  const restore = () => {
    if (!parsed) return;
    replaceAll(parsed.data);
    setParsed(null);
    showToast("きろくを 復元しました");
  };

  const s = parsed?.summary;

  return (
    <div data-testid="backup-panel" className={`panel ${styles.root}`}>
      <div className={settingsStyles.sectionLabel}>バックアップ</div>

      <div className={styles.item}>
        <button
          data-testid="backup-export"
          disabled={saving}
          onClick={() => void backup()}
          className={styles.actionBtn}
        >
          きろくをバックアップ
        </button>
        <p className={styles.desc}>きろくをファイル（json）にバックアップします。</p>
      </div>

      <div className={styles.item}>
        <button data-testid="backup-import" onClick={chooseFile} className={styles.actionBtn}>
          きろくをバックアップから復元
        </button>
        <p className={styles.desc}>
          きろくをバックアップしたファイル（json）から復元します。
          <br />
          きろくは全て上書きされます。
        </p>
        <input
          ref={fileRef}
          data-testid="backup-file"
          type="file"
          hidden
          onChange={(e) => void onFile(e)}
        />
      </div>

      {failure && (
        <p data-testid="backup-error" data-reason={failure} className={styles.warn}>
          {FAILURE_TEXT[failure]}
        </p>
      )}

      {parsed && s && (
        <div ref={confirmRef} data-testid="backup-confirm" className={styles.confirm}>
          <div className={styles.confirmTitle}>このファイルから 復元しますか？</div>
          <dl className={styles.summary}>
            <dt>バックアップした日時</dt>
            <dd data-testid="backup-exported-at">{formatExportedAt(parsed.exportedAt) || "—"}</dd>
            <dt>きろくの期間</dt>
            <dd data-testid="backup-period">
              {s.firstDate && s.lastDate ? (
                <>
                  {formatDateLabel(s.firstDate)}〜{formatDateLabel(s.lastDate)}（
                  <Count n={s.dayCount} unit="日分" />）
                </>
              ) : (
                "きろくなし"
              )}
            </dd>
            <dt>飲水量・尿量</dt>
            <dd>
              <Count n={s.water} unit="件" />・<Count n={s.urine} unit="件" />
            </dd>
            <dt>バイタル</dt>
            <dd>
              <Count n={s.vitals} unit="件" />
            </dd>
            <dt>便・食事</dt>
            <dd>
              <Count n={s.stool} unit="回" />・<Count n={s.meal} unit="回" />
            </dd>
            <dt>のんだ チェック</dt>
            <dd>
              <Count n={s.medChecks} unit="件" />
            </dd>
            <dt>のむタイミング・おくすり</dt>
            <dd>
              <Count n={s.timings} unit="つ" />・<Count n={s.medicines} unit="つ" />
            </dd>
          </dl>
          <p className={styles.warn}>今のきろくは 全て消えて、このファイルの内容に 置き換わります</p>
          <div className={styles.confirmButtons}>
            <button data-testid="backup-restore" onClick={restore} className={styles.dangerBtn}>
              復元する
            </button>
            <button
              data-testid="backup-cancel"
              onClick={() => setParsed(null)}
              className={styles.cancelBtn}
            >
              やめる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
