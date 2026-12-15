import { create } from "zustand";
import type { IntakeKind, Medicine, RecordDate, RecordKind } from "@/types/records";
import { backAction } from "@/lib/back";
import { addMonthsFirst, ymKey } from "@/lib/calendar";
import { DEFAULT_CUSTOM_ML, TOAST_FIX_MS, TOAST_MS } from "@/lib/constants";
import type { HealthKind, HealthVital } from "@/lib/health";
import { addDays, getRecordDate } from "@/lib/time";
import type { VitalInput } from "./useAppStore";

/** settings = せってい（通知の状態・きろくのバックアップと復元）。ボトムナビの右端 */
export type Tab = "home" | "input" | "meds" | "history" | "settings";
export type HistSub = "water" | "vital" | "meds";

export type SheetState =
  | { type: "ml"; id: string; kind: IntakeKind; ml: number }
  | ({ type: "vital"; id: string } & VitalInput)
  | null;

/**
 * 記録トーストに添える「◯時になおす」導線。
 * 記録する時間が現在時とズレたまま記録したときだけ付く（hour/minute は押したときに入れ直す時刻）
 */
export type ToastFix = { kind: RecordKind; id: string; hour: number; minute: number };

/**
 * おしらせの予約の警告（docs/plans/10）。msg に「何が起きているか」、2行目に「直し方」を出し、
 * 「せっていを ひらく」を付ける（直すボタンは せっていタブの通知の欄にある）。
 * 直し方は せっていタブを開いているときが fix、ほかのタブのときが fixFromOtherTabs（「せっていタブで」が付く）
 */
export type ToastWarn = { fix: string; fixFromOtherTabs: string };

export type ToastState = { msg: string; fix?: ToastFix; warn?: ToastWarn } | null;

/** おくすりマスタの下書き行(まだstoreには追加していない、確定前の1件分) */
export type MedicineDraft = Pick<Medicine, "name" | "doseAmount" | "doseUnit">;

/**
 * 「📷 カメラからおくすりを追加」シートの状態。
 * 1枚の写真から複数の薬が読み取れることがあるため、draftsは配列(「これでOK」を押すまでstoreには反映しない)
 */
export type CameraSheetState = {
  status: "camera" | "recognizing" | "done" | "error";
  /** status==="camera"のときのライブカメラ起動状況 */
  cameraPhase: "starting" | "live" | "unavailable";
  imageUrl: string | null;
  drafts: MedicineDraft[];
  errorMsg?: string;
} | null;

/**
 * 通知の状態（Android 版の reminderSync が書き、マスタ編集の状態パネルが表示する）。
 * Web では初期値のまま
 */
export type NotifStatus = {
  /** 通知の許可。prompt = まだ聞ける / denied = 拒否（設定画面からしか戻せない）/ unknown = 未確認 */
  permission: "granted" | "prompt" | "denied" | "unknown";
  /** 正確な時刻で予約できるか（できないと数分ずれることがある） */
  exactAlarm: "granted" | "denied" | "unknown";
  /** 「おくすりの通知」チャンネルが端末の設定でオフにされている */
  channelOff: boolean;
  /** 「水分の通知」チャンネルが端末の設定でオフにされている */
  waterChannelOff: boolean;
  /** 「おくすりの通知」でいま鳴る音。未確認は null */
  sound: NotifSound | null;
  /** 最後の同期で起きたエラー（なければ null） */
  lastError: string | null;
  /** 予約し直しても Android に予約が入らなかった通知の数（docs/plans/10 の確かめ） */
  missingAlarms: number;
  /** 最後の同期が時間内に終わらなかった */
  timedOut: boolean;
};

/**
 * 通知の音（端末の設定画面で利用者が変えられる）。
 * silent = 鳴らない / isDefault = 端末の標準の通知音 / title = 実際に鳴る音の名前（読めなければ null）
 */
export type NotifSound = { silent: boolean; isDefault: boolean; title: string | null };

/**
 * ヘルスコネクトの状態（Android 版。src/native/healthClient.ts が書く）。
 * - off = オフ / checking = 確かめ中 / ok = 読める / denied = 4項目とも許可なし /
 *   unavailable = ヘルスコネクトが無い・古い / error = 確かめられなかった
 * - オフに戻したあとも、直前にオンにしようとして駄目だった理由（denied 等）は status に残る
 */
export type HealthStatus = "off" | "checking" | "ok" | "denied" | "unavailable" | "error";

/** 読んだ値と、読んだ時刻（Date.now()。0 = 読み直しが要る） */
export type HealthCache = { vitals: HealthVital[]; at: number };

export type HealthState = {
  /** せっていの「ヘルスコネクトの値も見る」（端末ごと。localStorage mizu-log.healthConnect） */
  enabled: boolean;
  status: HealthStatus;
  /** 読む許可がある項目 */
  granted: HealthKind[];
  /** 30日より前も読めるか（unavailable = 端末のヘルスコネクトが古い） */
  history: "granted" | "denied" | "unavailable" | "unknown";
  /** 体温・血圧・体重（'YYYY-MM' ごと） */
  byMonth: Record<string, HealthCache>;
  /** 心拍数（記録日ごと） */
  heartByDate: Record<RecordDate, HealthCache>;
  /** 最後の読み取りの失敗（読めたら null に戻す） */
  lastError: string | null;
  /** 読み直しの合図（invalidateHealth で増える。useHealthVitals の effect が見る） */
  epoch: number;
};

const initialHealth: HealthState = {
  enabled: false,
  status: "off",
  granted: [],
  history: "unknown",
  byMonth: {},
  heartByDate: {},
  lastError: null,
  epoch: 0,
};

const initialNotif: NotifStatus = {
  permission: "unknown",
  exactAlarm: "unknown",
  channelOff: false,
  waterChannelOff: false,
  sound: null,
  lastError: null,
  missingAlarms: 0,
  timedOut: false,
};

const TABS: Tab[] = ["home", "input", "meds", "history", "settings"];
const SUBS: HistSub[] = ["water", "vital", "meds"];

/**
 * せっていの「水分のおしらせ」（Android 版。端末ごと）。"0" でオフ、無ければオン。
 * 許可と同じく端末ごとの設定なので、バックアップ・復元には含めない
 */
const WATER_REMINDER_KEY = "mizu-log.waterReminder";

function loadWaterReminder(): boolean {
  try {
    return window.localStorage.getItem(WATER_REMINDER_KEY) !== "0";
  } catch {
    return true;
  }
}

function saveWaterReminder(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(WATER_REMINDER_KEY);
    else window.localStorage.setItem(WATER_REMINDER_KEY, "0");
  } catch {
    // 保存できなくても今回の切り替えは効く
  }
}

function writeUrl(tab: Tab, histSub: HistSub) {
  if (typeof window === "undefined") return;
  const url = tab === "history" ? `?tab=${tab}&sub=${histSub}` : `?tab=${tab}`;
  window.history.replaceState(null, "", url);
}

interface UiStore {
  ready: boolean;
  tab: Tab;
  histSub: HistSub;
  /** りれきタブの「月ごとに見る」トグル */
  histMonthly: boolean;
  viewDate: RecordDate;
  /** 起動時(または最後の syncDay)に計算した「今日」の記録日。日付跨ぎの検知に使う */
  todayKey: RecordDate;
  selHour: number;
  /**
   * 現在時刻の「時」(0〜23)。AppShellの毎分tick(と表示復帰)で更新する。
   * 開いたまま時間が過ぎても再レンダリングが起きるようにするための値で、
   * 「記録する時間」が現在時とズレていることの表示にだけ使う（selHourは動かさない）
   */
  nowHour: number;
  hourDropOpen: boolean;
  calOpen: boolean;
  /** カレンダー表示中の年月（year*12+month0）。nullなら表示日の月 */
  calYM: number | null;
  toast: ToastState;
  sheet: SheetState;
  cameraSheet: CameraSheetState;
  medsMasterMode: boolean;
  customWater: number;
  customUrine: number;
  vitalInput: VitalInput;
  newTiming: string;
  /** rowpopアニメーション対象 */
  movedTiming: string | null;
  movedMedId: string | null;
  notif: NotifStatus;
  /** せっていの「水分のおしらせ」（端末ごと。localStorage mizu-log.waterReminder） */
  waterReminder: boolean;
  health: HealthState;
  /**
   * ホームの猫の「ごくごく飲む」動きの最中なら、始めた時刻（ms）。動き終わると null。
   * ホームの＋ボタンと、通知の「+◯ml」で始める（key に使うので、続けて押すと頭から）
   */
  petDrinkAt: number | null;
  /** 「のんだ！」の猫のカード（カリカリを食べる）を出している間なら、始めた時刻（ms）。消えると null */
  petMedAt: number | null;

  /** 初回マウント時: URL・現在時刻・端末ごとの設定からUI状態を初期化 */
  init: (now: Date) => void;
  /**
   * 「今日」と「いま何時か」を現在時刻に合わせる（表示復帰時・1分ごとに呼ぶ）。
   * 日付が変わっていて旧「今日」を表示中なら表示日と時刻も新しい今日へ追従させる
   * （開いたまま0時を跨いだ端末が前日に記録し続けないため）。過去日を見ているときは表示を動かさない。
   * 日付が変わっていない場合は nowHour だけ更新する（selHourは触らない）
   */
  syncDay: (now: Date) => void;
  setTab: (tab: Tab) => void;
  setHistSub: (sub: HistSub) => void;
  setHistMonthly: (v: boolean) => void;
  goPrevDay: () => void;
  goNextDay: (now: Date) => void;
  goPrevMonth: () => void;
  goNextMonth: (now: Date) => void;
  setViewDate: (date: RecordDate) => void;
  setSelHour: (h: number) => void;
  stepSelHour: (delta: 1 | -1) => void;
  setHourDropOpen: (v: boolean) => void;
  setCalOpen: (v: boolean) => void;
  setCalYM: (ym: number | null) => void;
  /** fix を渡すと「◯時になおす」つきになり、押す時間を見込んで表示も長くなる。ms で表示時間を指定できる */
  showToast: (msg: string, fix?: ToastFix, ms?: number) => void;
  /** おしらせの予約の警告のトースト（title = 何が起きているか、warn = 直し方） */
  showWarnToast: (title: string, warn: ToastWarn, ms: number) => void;
  /** トーストをすぐ消す（警告のトーストの「せっていを ひらく」を押したとき） */
  hideToast: () => void;
  openSheet: (sheet: Exclude<SheetState, null>) => void;
  patchSheet: (patch: Partial<Exclude<SheetState, null>>) => void;
  closeSheet: () => void;
  openCameraSheet: () => void;
  patchCameraSheet: (patch: Partial<Exclude<CameraSheetState, null>>) => void;
  closeCameraSheet: () => void;
  setMedsMasterMode: (v: boolean) => void;
  setCustomWater: (v: number) => void;
  setCustomUrine: (v: number) => void;
  setVitalField: (key: keyof VitalInput, value: string) => void;
  clearVitalInput: () => void;
  setNewTiming: (v: string) => void;
  markMovedTiming: (name: string) => void;
  markMovedMed: (id: string) => void;
  /**
   * Android の戻るボタン。上にあるものを1つ閉じて true を返す。
   * 閉じるものが無ければ何もせず false（呼び出し側がアプリを背面へ送る）。順番は lib/back.ts
   */
  handleBack: () => boolean;
  setNotif: (patch: Partial<NotifStatus>) => void;
  /** 「水分のおしらせ」の切り替え（localStorage にも残す） */
  setWaterReminder: (on: boolean) => void;
  setHealth: (patch: Partial<HealthState>) => void;
  /** 読んだ値を入れる（scope: month = 体温・血圧・体重の月 / day = 心拍数の日） */
  putHealthCache: (scope: "month" | "day", key: string, vitals: HealthVital[], at: number) => void;
  /** 読み直させる（値は読み直すまで出したまま。前面に戻ったときなど） */
  invalidateHealth: () => void;
  /** オフにしたとき: 状態と読んだ値を捨てる */
  resetHealth: () => void;
  /**
   * 通知をタップして開いたとき: その通知の記録日のおくすりタブを開き、記録する時間を今の時にそろえる。
   * 開いていたシート・ポップアップ・マスタ編集は閉じる（すぐ「のんだ！」を押せるように）
   */
  openMedsFromNotification: (date: RecordDate, now: Date) => void;
  /** 水分のおしらせをタップして開いたとき: 今日の「飲水量/尿量」タブを今の時で開く（閉じるものは上と同じ） */
  openHomeFromNotification: (now: Date) => void;
  /** 飲水を記録したとき: ホームの猫が ごくごく飲む */
  startPetDrink: () => void;
  /** 「のんだ！」で記録したとき: 器なしの猫のカードを出す */
  startPetMed: () => void;
}

const emptyVitalInput: VitalInput = { temp: "", bpSys: "", bpDia: "", pulse: "", weight: "" };

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let movedTimingTimer: ReturnType<typeof setTimeout> | undefined;
let movedMedTimer: ReturnType<typeof setTimeout> | undefined;
let petDrinkTimer: ReturnType<typeof setTimeout> | undefined;
let petMedTimer: ReturnType<typeof setTimeout> | undefined;

/** 猫の動きの長さ（IconCat.module.css の hg-gulp 2.2s・MedCelebration の k-card 3.4s より少し長く） */
const PET_DRINK_MS = 2300;
const PET_MED_MS = 3500;

export const useUiStore = create<UiStore>()((set, get) => ({
  ready: false,
  tab: "home",
  histSub: "water",
  histMonthly: false,
  viewDate: "",
  todayKey: "",
  selHour: 0,
  nowHour: 0,
  hourDropOpen: false,
  calOpen: false,
  calYM: null,
  toast: null,
  sheet: null,
  cameraSheet: null,
  medsMasterMode: false,
  customWater: DEFAULT_CUSTOM_ML,
  customUrine: DEFAULT_CUSTOM_ML,
  vitalInput: { ...emptyVitalInput },
  newTiming: "",
  movedTiming: null,
  movedMedId: null,
  notif: initialNotif,
  waterReminder: true,
  health: initialHealth,
  petDrinkAt: null,
  petMedAt: null,

  init: (now) => {
    let tab: Tab = "home";
    let histSub: HistSub = "water";
    let waterReminder = true;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const t = params.get("tab");
      const s = params.get("sub");
      if (t && (TABS as string[]).includes(t)) tab = t as Tab;
      if (s && (SUBS as string[]).includes(s)) histSub = s as HistSub;
      waterReminder = loadWaterReminder();
    }
    set({
      ready: true,
      tab,
      histSub,
      waterReminder,
      viewDate: getRecordDate(now),
      todayKey: getRecordDate(now),
      selHour: now.getHours(),
      nowHour: now.getHours(),
    });
  },
  syncDay: (now) =>
    set((s) => {
      const today = getRecordDate(now);
      const nowHour = now.getHours();
      // 日付が変わっていなければ「いま何時か」だけ追従させる（同じ時なら再レンダリングさせない）
      if (today === s.todayKey) return nowHour === s.nowHour ? s : { nowHour };
      return s.viewDate === s.todayKey
        ? { todayKey: today, viewDate: today, selHour: nowHour, nowHour, calYM: null }
        : { todayKey: today, nowHour };
    }),
  setTab: (tab) => {
    set({ tab, medsMasterMode: false, hourDropOpen: false, calOpen: false });
    writeUrl(tab, get().histSub);
  },
  setHistSub: (sub) => {
    set({ histSub: sub });
    writeUrl(get().tab, sub);
  },
  setHistMonthly: (v) => set({ histMonthly: v, calOpen: false }),
  goPrevDay: () => set((s) => ({ viewDate: addDays(s.viewDate, -1), calYM: null })),
  goNextDay: (now) =>
    set((s) => {
      const today = getRecordDate(now);
      if (s.viewDate >= today) return s;
      return { viewDate: addDays(s.viewDate, 1), calYM: null };
    }),
  goPrevMonth: () => set((s) => ({ viewDate: addMonthsFirst(s.viewDate, -1), calYM: null })),
  goNextMonth: (now) =>
    set((s) => {
      const today = getRecordDate(now);
      if (ymKey(s.viewDate) >= ymKey(today)) return s;
      const next = addMonthsFirst(s.viewDate, 1);
      // 今月へ戻ってきたら1日ではなく今日に合わせる（日ごと表示に戻ったとき自然）
      return { viewDate: ymKey(next) === ymKey(today) ? today : next, calYM: null };
    }),
  setViewDate: (date) => set({ viewDate: date, calOpen: false, calYM: null }),
  setSelHour: (h) => set({ selHour: h, hourDropOpen: false }),
  stepSelHour: (delta) => set((s) => ({ selHour: (s.selHour + delta + 24) % 24 })),
  setHourDropOpen: (v) => set({ hourDropOpen: v }),
  setCalOpen: (v) => set({ calOpen: v, calYM: null }),
  setCalYM: (ym) => set({ calYM: ym }),
  showToast: (msg, fix, ms) => {
    clearTimeout(toastTimer);
    set({ toast: { msg, fix } });
    toastTimer = setTimeout(() => set({ toast: null }), ms ?? (fix ? TOAST_FIX_MS : TOAST_MS));
  },
  showWarnToast: (title, warn, ms) => {
    clearTimeout(toastTimer);
    set({ toast: { msg: title, warn } });
    toastTimer = setTimeout(() => set({ toast: null }), ms);
  },
  hideToast: () => {
    clearTimeout(toastTimer);
    set({ toast: null });
  },
  openSheet: (sheet) => set({ sheet }),
  patchSheet: (patch) =>
    set((s) => (s.sheet ? { sheet: { ...s.sheet, ...patch } as SheetState } : s)),
  closeSheet: () => set({ sheet: null }),
  openCameraSheet: () =>
    set({
      sheet: null,
      cameraSheet: { status: "camera", cameraPhase: "starting", imageUrl: null, drafts: [] },
    }),
  patchCameraSheet: (patch) =>
    set((s) => (s.cameraSheet ? { cameraSheet: { ...s.cameraSheet, ...patch } } : s)),
  closeCameraSheet: () => set({ cameraSheet: null }),
  setMedsMasterMode: (v) => set({ medsMasterMode: v }),
  setCustomWater: (v) => set({ customWater: v }),
  setCustomUrine: (v) => set({ customUrine: v }),
  setVitalField: (key, value) =>
    set((s) => ({ vitalInput: { ...s.vitalInput, [key]: value } })),
  clearVitalInput: () => set({ vitalInput: { ...emptyVitalInput } }),
  setNewTiming: (v) => set({ newTiming: v }),
  markMovedTiming: (name) => {
    clearTimeout(movedTimingTimer);
    set({ movedTiming: name });
    movedTimingTimer = setTimeout(() => set({ movedTiming: null }), 700);
  },
  markMovedMed: (id) => {
    clearTimeout(movedMedTimer);
    set({ movedMedId: id });
    movedMedTimer = setTimeout(() => set({ movedMedId: null }), 700);
  },
  handleBack: () => {
    const s = get();
    const action = backAction({
      cameraSheetOpen: s.cameraSheet != null,
      sheetOpen: s.sheet != null,
      calOpen: s.calOpen,
      hourDropOpen: s.hourDropOpen,
      medsMasterMode: s.medsMasterMode,
      tab: s.tab,
    });
    switch (action) {
      case "closeCameraSheet":
        s.closeCameraSheet();
        return true;
      case "closeSheet":
        s.closeSheet();
        return true;
      case "closeCalendar":
        s.setCalOpen(false);
        return true;
      case "closeHourDrop":
        s.setHourDropOpen(false);
        return true;
      case "exitMasterMode":
        s.setMedsMasterMode(false);
        return true;
      case "goHome":
        s.setTab("home");
        return true;
      case "minimize":
        return false;
    }
  },
  setNotif: (patch) => set((s) => ({ notif: { ...s.notif, ...patch } })),
  setWaterReminder: (on) => {
    saveWaterReminder(on);
    set({ waterReminder: on });
  },
  setHealth: (patch) => set((s) => ({ health: { ...s.health, ...patch } })),
  putHealthCache: (scope, key, vitals, at) =>
    set((s) =>
      scope === "month"
        ? { health: { ...s.health, byMonth: { ...s.health.byMonth, [key]: { vitals, at } } } }
        : { health: { ...s.health, heartByDate: { ...s.health.heartByDate, [key]: { vitals, at } } } }
    ),
  invalidateHealth: () =>
    set((s) => {
      const stale = (m: Record<string, HealthCache>) =>
        Object.fromEntries(Object.entries(m).map(([k, c]) => [k, { ...c, at: 0 }]));
      return {
        health: {
          ...s.health,
          byMonth: stale(s.health.byMonth),
          heartByDate: stale(s.health.heartByDate),
          epoch: s.health.epoch + 1,
        },
      };
    }),
  resetHealth: () => set((s) => ({ health: { ...initialHealth, epoch: s.health.epoch + 1 } })),
  openMedsFromNotification: (date, now) => {
    const today = getRecordDate(now);
    // 未来の記録日は開けない（通知は飲む時刻以降に出るので通常は起きない）
    const viewDate = date && date <= today ? date : today;
    set({ ...fromNotification(now, viewDate), tab: "meds" });
    writeUrl("meds", get().histSub);
  },
  openHomeFromNotification: (now) => {
    set({ ...fromNotification(now, getRecordDate(now)), tab: "home" });
    writeUrl("home", get().histSub);
  },
  startPetDrink: () => {
    clearTimeout(petDrinkTimer);
    set({ petDrinkAt: Date.now() });
    petDrinkTimer = setTimeout(() => set({ petDrinkAt: null }), PET_DRINK_MS);
  },
  startPetMed: () => {
    clearTimeout(petMedTimer);
    set({ petMedAt: Date.now() });
    petMedTimer = setTimeout(() => set({ petMedAt: null }), PET_MED_MS);
  },
}));

/** 通知をタップして開いたときの共通: 表示日・記録する時間をそろえ、開いていたものを閉じる */
function fromNotification(now: Date, viewDate: RecordDate) {
  return {
    viewDate,
    todayKey: getRecordDate(now),
    selHour: now.getHours(),
    nowHour: now.getHours(),
    medsMasterMode: false,
    sheet: null,
    cameraSheet: null,
    calOpen: false,
    calYM: null,
    hourDropOpen: false,
  } satisfies Partial<UiStore>;
}
