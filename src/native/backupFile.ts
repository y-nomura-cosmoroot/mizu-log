/**
 * アプリ内のプラグイン BackupFile（android/.../BackupFilePlugin.java）の薄い包み。
 * Android ビルドでだけ fileSave.ts から動的 import される
 */
import { registerPlugin } from "@capacitor/core";

interface BackupFilePlugin {
  /** Android の「保存先を選ぶ画面」を開き、選ばれた場所に text を書く。やめたら saved: false */
  save(options: { fileName: string; text: string }): Promise<{ saved: boolean }>;
}

const BackupFile = registerPlugin<BackupFilePlugin>("BackupFile");

/** 保存したら true、保存先を選ぶ画面でやめたら false。書き込みに失敗したら throw */
export async function saveWithPicker(fileName: string, text: string): Promise<boolean> {
  const { saved } = await BackupFile.save({ fileName, text });
  return saved;
}
