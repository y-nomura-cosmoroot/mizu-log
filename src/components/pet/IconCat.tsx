import {
  HEAD_CENTER,
  ICON_CAT_PATHS as P,
  RIM_FILL_PATH,
} from "@/lib/iconCatPaths";
import type { PetMood } from "@/lib/petMood";
import styles from "./IconCat.module.css";

/** 猫と器の色（アイコンの青）。ぐったりは少し灰色に寄せる */
const BLUE = "#2b8fd6";
const LIMP = "#4697d1";
const STAR = "#f5c242";
const SWEAT = "#cfeafc";
const SPLASH = "#5bb4ee";
const KIBBLE = "#d89b58";
const KIBBLE_DARK = "#c98543";
const KIBBLE_LINE = "#a5662c";
/** 器なしのとき、猫の下に敷く床の影 */
const FLOOR = "#e1edf7";

/** ぐったりのしっぽ: 付け根で短く縮めて、少し外へ倒す */
const TAIL_LIMP = "rotate(-14 17.2 34.4) translate(0 34.4) scale(1 0.55) translate(0 -34.4)";
/** ぐったりの頭: 頭の中心で前へ傾けて少し下げる */
const HEAD_LIMP = `translate(0 0.6) rotate(14 ${HEAD_CENTER.x} ${HEAD_CENTER.y})`;

export type PetEvent = "drink" | "med";

/** 4つのとがりのキラキラ */
function Star({ x, y, r, className }: { x: number; y: number; r: number; className: string }) {
  const d = `M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z`;
  return <path className={className} d={d} fill={STAR} />;
}

/** しずくの形（汗）。(x, y) がとがった先、s が大きさ */
function sweatPath(x: number, y: number, s: number): string {
  const p = (dx: number, dy: number) => `${x + dx * s} ${y + dy * s}`;
  return `M${x} ${y} C${p(0.9, 1.6)},${p(1.8, 2.4)},${p(1.8, 3.5)} C${p(1.8, 4.6)},${p(1, 5.2)},${p(0, 5.2)} C${p(-1, 5.2)},${p(-1.8, 4.6)},${p(-1.8, 3.5)} C${p(-1.8, 2.4)},${p(-0.9, 1.6)},${x} ${y} Z`;
}

/** カリカリ1粒。round は丸にくぼみ、そうでなければだ円 */
function Kibble({ x, y, round, rot }: { x: number; y: number; round: boolean; rot: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(1.3)`}>
      {round ? (
        <>
          <circle r="0.95" fill={KIBBLE} stroke={KIBBLE_LINE} strokeWidth="0.28" />
          <circle r="0.3" fill={KIBBLE_LINE} />
        </>
      ) : (
        <ellipse rx="1.15" ry="0.75" fill={KIBBLE_DARK} stroke={KIBBLE_LINE} strokeWidth="0.28" />
      )}
    </g>
  );
}

/** 床に落ちる3粒（落ちる順・食べられる順は CSS の kb1〜3 / kbe1〜3） */
const KIBBLES = [
  { x: 41.4, y: 33.35, round: true, rot: 0 },
  { x: 43.5, y: 33.5, round: false, rot: -10 },
  { x: 42.5, y: 32.05, round: true, rot: 0 },
] as const;

/**
 * アプリのアイコンの猫。動きは IconCat.module.css の keyframes（アニメを止めても各ポーズの形で見えるように、
 * 静止時の transform をクラスに書いてある）。
 * - event="drink": ＋ボタンで飲水を記録したとき（ごくごく → 顔を上げる。reward ならキラキラ）
 * - event="med": 「のんだ！」のとき（noBowl で床のカリカリを もぐもぐ → ぴょん）
 */
export default function IconCat({
  mood,
  event = null,
  reward = true,
  noBowl = false,
  size,
}: {
  mood: PetMood;
  event?: PetEvent | null;
  reward?: boolean;
  noBowl?: boolean;
  size: number;
}) {
  const limp = mood === "limp";
  const pose = limp ? "limp" : mood === "drink" ? "drink" : "up";
  const color = limp ? LIMP : BLUE;
  // ぐったりの姿勢（しっぽ・頭）は、記録の動きの間はやめる
  const tailDown = limp && !event;
  const belly = mood === "full" && event !== "med" ? 1.07 : 1;

  const headClass =
    event === "drink"
      ? styles.hgGulp
      : event === "med"
        ? styles.hgMed
        : pose === "drink"
          ? styles.hgIdle
          : pose === "up"
            ? `${styles.hgUp} ${mood === "happy" ? styles.isFast : ""}`
            : styles.hgLimp;
  const tailClass = tailDown ? "" : event || mood === "happy" ? styles.tlWag : styles.tlSway;
  const bodyClass = `${styles.bdBreath} ${tailDown ? styles.isSlow : ""}`;
  // 口から しずく: 飲んでいるときだけ。顔を上げているときは消して、器のふちの切り欠きを埋める
  const dropClass =
    event === "drink" ? styles.drGulp : !event && pose === "drink" ? styles.drIdle : null;
  const rimClass =
    event === "drink" ? styles.rimGulp : !event && pose === "drink" ? styles.rimIdle : "";

  const viewBox = noBowl ? "11 6 44 31" : "10 8 44 44";
  const height = noBowl ? Math.round((size * 31) / 44) : size;

  return (
    <svg
      data-testid="icon-cat"
      data-mood={mood}
      data-event={event ?? "none"}
      className={styles.cat}
      viewBox={viewBox}
      width={size}
      height={height}
      aria-hidden="true"
    >
      {noBowl && <ellipse cx="31" cy="34.1" rx="19.5" ry="1.5" fill={FLOOR} />}

      <g className={event === "med" ? styles.hop : undefined}>
        {/* からだ＋しっぽ。飲みすぎで おなかが少しふくらむ（頭の側を止めて左へ） */}
        <g transform={`translate(36 34) scale(${belly} 1) translate(-36 -34)`}>
          <g transform={tailDown ? TAIL_LIMP : undefined}>
            <g className={`${styles.tail} ${tailClass}`}>
              <path d={P.tail} fill={color} />
            </g>
          </g>
          <g className={`${styles.body} ${bodyClass}`}>
            <path d={P.body} fill={color} />
          </g>
        </g>
        {/* 頭。目は頭の穴なので同じ path に入れる。白いふちで からだと分ける */}
        <g transform={!event && limp ? HEAD_LIMP : undefined}>
          <g className={`${styles.head} ${headClass}`} data-end={pose}>
            <path
              d={`${P.head} ${P.eyeL} ${P.eyeR}`}
              fill={color}
              stroke="#fff"
              strokeWidth="0.9"
              paintOrder="stroke"
              strokeLinejoin="round"
            />
            {tailDown && (
              <g className={styles.sweat}>
                <path d={sweatPath(48.6, 18.4, 0.85)} fill={SWEAT} stroke={BLUE} strokeWidth="0.5" />
              </g>
            )}
          </g>
        </g>
      </g>

      {event === "med" &&
        KIBBLES.map((k, i) => (
          <g key={i} className={`${styles.kb} ${styles[`kb${i + 1}`]}`}>
            <g className={`${styles.kbe} ${styles[`kbe${i + 1}`]}`}>
              <Kibble {...k} />
            </g>
          </g>
        ))}

      {!noBowl && (
        <>
          <path d={P.bowl} fill={BLUE} />
          {dropClass && (
            <g className={dropClass}>
              <path d={P.drop} fill={BLUE} />
              <ellipse
                className={styles.ripple}
                cx="38.7"
                cy="37.25"
                rx="2.4"
                ry="0.3"
                fill="none"
                stroke={BLUE}
                strokeWidth="0.3"
              />
            </g>
          )}
          <path className={rimClass} d={RIM_FILL_PATH} fill={BLUE} />
        </>
      )}

      {/* その場の様子のしるし（記録の動きの間と ぐったりの間は出さない） */}
      {!event && mood === "happy" && (
        <>
          <Star x={48.5} y={13.5} r={1.5} className={styles.twinkle} />
          <Star x={51.5} y={19} r={1} className={`${styles.twinkle} ${styles.isLate}`} />
        </>
      )}
      {!event && mood === "thirsty" &&
        [0, 1, 2].map((i) => (
          <circle
            key={i}
            className={`${styles.dot} ${styles[`dot${i + 1}`]}`}
            cx={47.4 + i * 1.8}
            cy="28.5"
            r="0.6"
            fill={BLUE}
          />
        ))}
      {!event && mood === "full" && (
        <g className={styles.float} fill="none" stroke={BLUE} strokeWidth="0.55" strokeLinecap="round">
          <path d="M20 19.2 q1 -1 2 0 t2 0" />
          <path d="M21.4 16.8 q1 -1 2 0 t2 0" />
        </g>
      )}

      {event === "drink" && (
        <>
          {[0.75, 0.65, 0.6].map((r, i) => (
            <circle
              key={i}
              className={`${styles.spl} ${styles[`spl${i + 1}`]}`}
              cx="38.7"
              cy="33"
              r={r}
              fill={SPLASH}
              stroke="#fff"
              strokeWidth="0.3"
            />
          ))}
          {reward && (
            <>
              <Star x={48} y={14.5} r={1.6} className={`${styles.pop} ${styles.popA}`} />
              <Star x={51.5} y={20.5} r={1.1} className={`${styles.pop} ${styles.popB}`} />
            </>
          )}
        </>
      )}
      {event === "med" && (
        <>
          <Star x={48.5} y={12.5} r={1.7} className={`${styles.pop} ${styles.pop1}`} />
          <Star x={30.5} y={13.5} r={1.3} className={`${styles.pop} ${styles.pop2}`} />
          <Star x={52.3} y={22} r={1.2} className={`${styles.pop} ${styles.pop3}`} />
          <Star x={26.5} y={19.5} r={1.1} className={`${styles.pop} ${styles.pop4}`} />
        </>
      )}
    </svg>
  );
}
