"use client";

import { sumForBand, sumForDay, sumForHour } from "@/lib/aggregate";
import { getIntakeAdviceState } from "@/lib/intakeAdvice";
import { uncheckedTimings } from "@/lib/meds";
import { isHourMismatched, targetMinute } from "@/lib/time";
import { intakeToastText } from "@/lib/toastText";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import type { IntakeKind } from "@/types/records";
import IntakePanel from "./IntakePanel";
import PetRow from "./PetRow";
import SubtotalBar from "./SubtotalBar";
import TankBackground from "./TankBackground";
import styles from "./HomeTab.module.css";

export default function HomeTab() {
  const intakes = useAppStore((s) => s.intakes);
  const timings = useAppStore((s) => s.timings);
  const medChecks = useAppStore((s) => s.medChecks);
  const addIntake = useAppStore((s) => s.addIntake);

  const viewDate = useUiStore((s) => s.viewDate);
  const todayKey = useUiStore((s) => s.todayKey);
  const selHour = useUiStore((s) => s.selHour);
  const nowHour = useUiStore((s) => s.nowHour);
  const customWater = useUiStore((s) => s.customWater);
  const customUrine = useUiStore((s) => s.customUrine);
  const setCustomWater = useUiStore((s) => s.setCustomWater);
  const setCustomUrine = useUiStore((s) => s.setCustomUrine);
  const showToast = useUiStore((s) => s.showToast);
  const startPetDrink = useUiStore((s) => s.startPetDrink);

  const waterTotal = sumForDay(intakes, "water", viewDate);
  const urineTotal = sumForDay(intakes, "urine", viewDate);
  const unchecked = uncheckedTimings(timings, medChecks, viewDate);
  const isToday = viewDate === todayKey;
  const adviceState = isToday
    ? getIntakeAdviceState(intakes, viewDate, waterTotal, new Date())
    : null;

  const add = (kind: IntakeKind, ml: number) => {
    const now = new Date();
    const minute = targetMinute(viewDate, selHour, now);
    const id = addIntake(kind, ml, viewDate, selHour, minute);
    // 飲水なら猫が ごくごく飲む（尿量では動かない）
    if (kind === "water") startPetDrink();
    // 記録する時間がズレたままなら、トーストから直せるようにする
    showToast(
      intakeToastText(kind, ml, selHour, minute),
      isHourMismatched(viewDate, todayKey, selHour, nowHour)
        ? { kind: "intake", id, hour: nowHour, minute: now.getMinutes() }
        : undefined
    );
  };

  return (
    <div className={styles.stage}>
      <TankBackground waterTotal={waterTotal} urineTotal={urineTotal} />

      {/* 猫が「飲み忘れあり！」と水分の声かけを話す（今日だけ）。段の高さは固定 */}
      <PetRow advice={adviceState} unchecked={isToday ? unchecked : []} isToday={isToday} />

      <div className={styles.panels}>
        <IntakePanel
          kind="water"
          hourMl={sumForHour(intakes, "water", viewDate, selHour)}
          dayTotalMl={waterTotal}
          customMl={customWater}
          onCustomChange={setCustomWater}
          onAdd={(ml) => add("water", ml)}
        />
        <IntakePanel
          kind="urine"
          hourMl={sumForHour(intakes, "urine", viewDate, selHour)}
          dayTotalMl={urineTotal}
          customMl={customUrine}
          onCustomChange={setCustomUrine}
          onAdd={(ml) => add("urine", ml)}
        />
      </div>

      <SubtotalBar
        waterBands={[
          sumForBand(intakes, "water", viewDate, 1),
          sumForBand(intakes, "water", viewDate, 2),
          sumForBand(intakes, "water", viewDate, 3),
        ]}
        urineBands={[
          sumForBand(intakes, "urine", viewDate, 1),
          sumForBand(intakes, "urine", viewDate, 2),
          sumForBand(intakes, "urine", viewDate, 3),
        ]}
        waterTotal={waterTotal}
        urineTotal={urineTotal}
      />
    </div>
  );
}
