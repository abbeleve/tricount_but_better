import { useId } from "react";
import { useI18n } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import { budgetCoinCount } from "../lib/spending";
import type { BudgetTotals } from "../lib/types";
import { Card, Money, cx } from "./ui";

// Build the pile from the bottom up, keeping the foreground coins in place.
// Each coin has a centre, rotation and foreshortening of its face.
const COINS = [
  [152, 223, -6, .36], [99, 220, 8, .39], [213, 219, -14, .44],
  [63, 209, 29, .61], [248, 205, -32, .68], [181, 210, 14, .78],
  [122, 207, -20, .87], [79, 196, -37, .82], [222, 194, 15, .84],
  [54, 177, 52, .56], [262, 170, -56, .64], [69, 150, 40, .78],
  [249, 146, -51, .65], [159, 143, 6, .84], [114, 132, -20, .79],
  [205, 132, 27, .92], [76, 125, 19, .45], [150, 115, -24, .98],
  [239, 117, -24, .81], [100, 114, 34, .65], [193, 112, -15, .41],
  [63, 101, 29, .61], [187, 99, -10, .35], [245, 93, -23, .42],
  [120, 94, 17, .44], [209, 94, 28, .96], [83, 90, -32, .81],
  [157, 82, 9, .38], [115, 78, -8, .64], [192, 75, -16, .43],
  [163, 68, 17, .71], [132, 62, -17, .39],
];

interface SummaryProps {
  totals: BudgetTotals;
  currency: string;
}

function BalanceJar({ totals, currency }: SummaryProps) {
  const { t } = useI18n();
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  const count = budgetCoinCount(totals, COINS.length);
  const label = t("Remaining overall");
  const amount = formatMoney(totals.remaining, currency);
  const body = "M68 39 H252 V51 C252 63 286 60 286 98 V211 Q286 246 252 249 Q160 256 68 249 Q34 246 34 211 V98 C34 60 68 63 68 51Z";
  const sticker = "M46 129 Q46 119 56 120 Q160 131 264 120 Q274 119 274 129 V187 Q274 196 265 197 Q160 209 55 197 Q46 196 46 187Z";

  return <svg viewBox="0 0 320 268" role="img" aria-label={`${label}: ${amount}`}
    className="col-span-2 row-start-1 w-full max-w-[18rem] justify-self-center sm:col-span-1 sm:col-start-2">
    <defs>
      <radialGradient id={`${id}-shadow`}>
        <stop stopColor="#263c52" stopOpacity=".4" />
        <stop offset="1" stopColor="#263c52" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-glass`}>
        <stop stopColor="#7297ad" stopOpacity=".66" />
        <stop offset=".04" stopColor="#edfaff" stopOpacity=".8" />
        <stop offset=".13" stopColor="#a1c6d9" stopOpacity=".42" />
        <stop offset=".36" stopColor="#f9feff" stopOpacity=".3" />
        <stop offset=".72" stopColor="#c6e8f6" stopOpacity=".3" />
        <stop offset=".92" stopColor="#75a2bf" stopOpacity=".47" />
        <stop offset=".97" stopColor="#e9fcff" stopOpacity=".8" />
        <stop offset="1" stopColor="#7398b1" stopOpacity=".75" />
      </linearGradient>
      <linearGradient id={`${id}-cap`}>
        <stop stopColor="#21384e" /><stop offset=".06" stopColor="#617d98" />
        <stop offset=".18" stopColor="#a9c5d8" /><stop offset=".32" stopColor="#65809b" />
        <stop offset=".68" stopColor="#395470" /><stop offset=".87" stopColor="#203950" />
        <stop offset=".96" stopColor="#5a7487" /><stop offset="1" stopColor="#253e54" />
      </linearGradient>
      <pattern id={`${id}-ribs`} width="5" height="32" patternUnits="userSpaceOnUse" y="12">
        <path d="M1 4V21" stroke="#152232" strokeWidth="2" opacity=".45" strokeLinecap="round" />
        <path d="M2.5 4V21" stroke="white" opacity=".5" strokeLinecap="round" />
      </pattern>
      <linearGradient id={`${id}-paper`}>
        <stop stopColor="#d0af77" /><stop offset=".06" stopColor="#f5e4bd" />
        <stop offset=".2" stopColor="#fff8e6" /><stop offset=".53" stopColor="#fffdf3" />
        <stop offset=".84" stopColor="#fff6dc" /><stop offset="1" stopColor="#ddbc82" />
      </linearGradient>
      <linearGradient id={`${id}-gold`} x2=".6" y2="1">
        <stop stopColor="#fff7a4" /><stop offset=".35" stopColor="#ffd652" />
        <stop offset=".67" stopColor="#ffba1b" /><stop offset="1" stopColor="#f08a06" />
      </linearGradient>
      <linearGradient id={`${id}-rim`}>
        <stop stopColor="#9b4706" /><stop offset=".2" stopColor="#f3a212" />
        <stop offset=".36" stopColor="#ffe06b" /><stop offset=".62" stopColor="#da7405" />
        <stop offset=".86" stopColor="#ab5206" /><stop offset="1" stopColor="#ffc32d" />
      </linearGradient>
      <clipPath id={`${id}-inside`}>
        <path d="M73 46 H247 V54 C247 68 277 67 277 98 V210 Q277 236 248 238 Q160 245 72 238 Q43 236 43 210 V98 C43 67 73 68 73 54Z" />
      </clipPath>
      <g id={`${id}-coin`}>
        <circle r="26" fill={paint("gold")} stroke="#ffdf68" strokeWidth="2" />
        <circle r="21.5" fill="none" stroke="#d4810a" strokeWidth="2" />
        <circle r="20" cy="1" fill="none" stroke="#ffef93" strokeWidth="1.5" />
        <path d="M-25 -5 A26 26 0 0 1 11 -23" fill="none" stroke="#fffacc" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M0 -15 4 -5 15 -4 7 3 9 14 0 8 -9 14 -7 3 -15 -4 -4 -5Z"
          stroke="#c8790b" strokeWidth="2" strokeLinejoin="round" fill="#ffec7c" />
      </g>
      <path id={`${id}-spark`} d="M0 -15 Q2 -2 12 0 Q2 2 0 15 Q-2 2 -12 0 Q-2 -2 0 -15" />
    </defs>

    <ellipse cx="160" cy="248" rx="151" ry="19" fill={paint("shadow")} />
    <path d={body} fill={paint("glass")} stroke="#7898ac" strokeWidth="2" />
    <ellipse cx="160" cy="227" rx="117" ry="16" fill="#6997aa" fillOpacity=".23" stroke="#f8ffff" strokeWidth="2" />
    <path d="M66 54 Q160 64 254 54" fill="none" stroke="#7696a6" strokeWidth="5" opacity=".6" />

    <g clipPath={paint("inside")}>
      {COINS.slice(0, count).reverse().map(([x, y, angle, tilt]) =>
        <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${angle})`}>
          <ellipse cy="6" rx="27" ry={27 * tilt} fill={paint("rim")} stroke="#a95706" strokeWidth="1.5" />
          <use href={`#${id}-coin`} transform={`scale(1 ${tilt})`} />
        </g>)}
    </g>

    {/* Gloss on the outside of the glass, in front of the coins. */}
    <g fill="none" strokeLinecap="round">
      <path d="M72 45 H248 V50 Q248 59 261 65 Q282 75 282 98 V209 Q282 242 252 245 Q160 253 68 245 Q38 242 38 209 V98 Q38 75 59 65 Q72 59 72 50Z"
        stroke="#f3fdff" strokeOpacity=".78" strokeWidth="3" />
      <path d="M72 72 Q52 80 52 98 V113 M52 203 V212 Q52 227 65 230" stroke="white" strokeOpacity=".86" strokeWidth="8" />
      <path d="M80 76 Q64 83 64 95 M267 87 Q271 95 270 113 M269 206 Q269 222 260 226"
        stroke="white" strokeWidth="4" strokeOpacity=".65" />
      <path d="M102 245 Q155 248 213 244" stroke="white" strokeWidth="3" />
    </g>

    {/* Ribbed screw cap and its lower lip. */}
    <rect x="59" y="12" width="202" height="35" rx="10" fill={paint("cap")} stroke="#263c53" strokeWidth="2" />
    <rect x="62" y="14" width="196" height="22" rx="6" fill={paint("ribs")} />
    <rect x="58" y="35" width="204" height="11" rx="5.5" fill={paint("cap")} stroke="#263c53" strokeWidth="1.5" />
    <path d="M68 14 H251 M64 37 H256" fill="none" stroke="#ecfbff" strokeOpacity=".68" strokeWidth="2" />

    <g transform="translate(0 4)" textAnchor="middle">
      <path d={sticker} transform="translate(0 4)" fill="#673402" opacity=".28" />
      <path d={sticker} fill={paint("paper")} stroke="#c6994e" strokeWidth="1.5" />
      <path d="M53 127 Q160 139 267 127 V190 Q160 202 53 190Z" fill="none" stroke="#bd9151" strokeWidth="1.3" />
      <text x="160" y="154" fill="#775528" fontSize="15" fontWeight="600">{label}</text>
      <text x="160" y="183" fill={totals.remaining < 0 ? "#a13314" : "#33230f"}
        fontWeight="700" fontSize={Math.min(27, 316 / amount.length)} style={{ fontVariantNumeric: "tabular-nums" }}>
        {amount}
      </text>
    </g>
    {count > 0 && <g fill="#ffbf27" stroke="#fff1a8" strokeWidth="1">
      <use href={`#${id}-spark`} transform="translate(32 54)" />
      <use href={`#${id}-spark`} transform="translate(48 33) scale(.5)" />
      <use href={`#${id}-spark`} transform="translate(293 83) scale(.9)" />
      <use href={`#${id}-spark`} transform="translate(302 59) scale(.5)" />
    </g>}
  </svg>;
}

export function BudgetSummary({ totals, currency }: SummaryProps) {
  const { t } = useI18n();
  return <Card className="min-w-0 overflow-hidden">
    <div className="grid grid-cols-2 items-center gap-y-2 px-3 pt-2 pb-5 text-center sm:grid-cols-[1fr_minmax(250px,36%)_1fr] sm:py-2">
      <BalanceJar totals={totals} currency={currency} />
      {(["income", "spent"] as const).map((field) => {
        const income = field === "income";
        return <div key={field} className={cx("min-w-0 px-1", !income && "border-l border-line sm:border-0")}>
          <div className="flex items-center justify-center gap-1.5 text-[13px] font-medium text-muted sm:text-sm">
            <svg viewBox="0 0 20 20" aria-hidden="true" className={cx("size-5", income ? "text-[var(--chart-person-3)]" : "text-chart-spending")}>
              <circle cx="10" cy="10" r="10" fill="currentColor" opacity=".14" />
              <path d={income ? "M14 6 6 14 M6 7V14H13" : "M6 14 14 6 M7 6H14V13"}
                stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
            {t(income ? "Income" : "Expenses")}
          </div>
          <Money minor={totals[field]} currency={currency}
            className="mt-1.5 block text-[15px] font-semibold [overflow-wrap:anywhere] sm:text-lg lg:text-2xl" />
        </div>;
      })}
    </div>
  </Card>;
}
