/**
 * ヘルスコネクトの読み取り（@capgo/capacitor-health の薄い包み）。
 * `@capgo/capacitor-health` を import するのはこのファイルだけ。Android ビルドでだけ healthClient.ts から動的 import される。
 * 読むだけ（書き込みの権限は求めない。AndroidManifest.xml でも READ の4つと READ_HEALTH_DATA_HISTORY 以外を外している）
 */
import { Health, type HealthDataType, type HealthSample } from "@capgo/capacitor-health";
import { HEALTH_KINDS, type HealthKind, type HealthSampleInput } from "@/lib/health";

const TYPE_OF: Record<HealthKind, HealthDataType> = {
  temp: "bodyTemperature",
  bp: "bloodPressure",
  pulse: "heartRate",
  weight: "weight",
};

const KIND_OF = Object.fromEntries(
  HEALTH_KINDS.map((k) => [TYPE_OF[k], k])
) as Partial<Record<HealthDataType, HealthKind>>;

/** 許可の状態。history = 30日より前も読めるか（unavailable = 端末のヘルスコネクトが古くて許可できない） */
export interface HealthAccess {
  available: boolean;
  granted: HealthKind[];
  history: "granted" | "denied" | "unavailable";
}

const READ_TYPES = HEALTH_KINDS.map((k) => TYPE_OF[k]);

function toAccess(status: {
  readAuthorized: HealthDataType[];
  historyAccessAuthorized?: boolean;
  historyAccessAvailable?: boolean;
}): HealthAccess {
  return {
    available: true,
    granted: HEALTH_KINDS.filter((k) => status.readAuthorized.includes(TYPE_OF[k])),
    history:
      status.historyAccessAvailable === false
        ? "unavailable"
        : status.historyAccessAuthorized
          ? "granted"
          : "denied",
  };
}

const NOT_AVAILABLE: HealthAccess = { available: false, granted: [], history: "unavailable" };

/** 許可を確かめる（画面は出さない） */
export async function checkAccess(): Promise<HealthAccess> {
  const { available } = await Health.isAvailable();
  if (!available) return NOT_AVAILABLE;
  return toAccess(
    await Health.checkAuthorization({ read: READ_TYPES, requestHistoryAccess: true })
  );
}

/** 許可を求める（ヘルスコネクトの許可画面を出す。30日より前を読む許可も同じ画面に出る） */
export async function requestAccess(): Promise<HealthAccess> {
  const { available } = await Health.isAvailable();
  if (!available) return NOT_AVAILABLE;
  return toAccess(
    await Health.requestAuthorization({ read: READ_TYPES, requestHistoryAccess: true })
  );
}

function toInput(kind: HealthKind, s: HealthSample): HealthSampleInput {
  return {
    kind,
    value: s.value,
    systolic: s.systolic,
    diastolic: s.diastolic,
    startDate: s.startDate,
    platformId: s.platformId,
    sourceName: s.sourceName,
  };
}

/**
 * kinds の値を [start, end) の範囲で読む。limit: 0 = 範囲内を全部（プラグインの既定は100件）。
 * 1項目ずつ順に読む（ヘルスコネクトは短い間に読みすぎると読み取りを止めるため、並べて投げない）
 */
export async function readRange(
  kinds: readonly HealthKind[],
  start: Date,
  end: Date
): Promise<HealthSampleInput[]> {
  const out: HealthSampleInput[] = [];
  for (const kind of kinds) {
    const { samples } = await Health.readSamples({
      dataType: TYPE_OF[kind],
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      limit: 0,
      ascending: true,
    });
    for (const s of samples) {
      // 念のため、頼んだ項目以外は捨てる
      if (KIND_OF[s.dataType] === kind) out.push(toInput(kind, s));
    }
  }
  return out;
}

/** ヘルスコネクトの設定画面（許可の変更。入っていなければ入れる画面）を開く */
export async function openSettings(): Promise<void> {
  await Health.openHealthConnectSettings();
}
