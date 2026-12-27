import type { useTeamAwards } from "../hooks/useTeamAwards";
import { awardKinds, nominations, rarity, type AwardKind, type TeamAwards as Results, type Wins } from "../lib/awards";
import { useI18n } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import type { Member, TeamDetail } from "../lib/types";
import { Segmented } from "./Segmented";
import { Avatar, Card, ErrorState, Input, PRESS, Select, Skeleton, cx } from "./ui";

type Board = ReturnType<typeof useTeamAwards>;

export function AwardAvatar({ member, board }: { member: Member; board: Board }) {
  const { t } = useI18n();
  const badge = board.badges.get(member.user_id);
  const title = t("View {name}’s collection", { name: member.display_name });
  return <button type="button" className={cx("relative grid size-11 shrink-0 place-items-center rounded-full hover:bg-surface-2", PRESS)}
    title={title} aria-label={badge ? `${title}. ${t(nominations[badge].name)}` : title}
    onClick={() => board.openCollection(member.user_id)}>
    <Avatar name={member.display_name} size={36} />
    {badge && <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 grid size-[22px] place-items-center rounded-full border border-line bg-raised text-[14px] shadow-raised">
      {nominations[badge].icon}
    </span>}
  </button>;
}

function AwardTitle({ kind, locked = false }: { kind: AwardKind; locked?: boolean }) {
  const { t } = useI18n();
  const { icon, name, rule } = nominations[kind];
  return <div className="flex items-start gap-3">
    <span aria-hidden="true" className={cx("grid size-10 shrink-0 place-items-center rounded-full bg-raised text-[22px] shadow-raised", locked && "opacity-60 grayscale")}>
      {icon}
    </span>
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-body">{t(name)}</h3>
      <p className="mt-0.5 text-[12px] text-muted">{t(rule)}</p>
    </div>
  </div>;
}

function Winners({ team, data, onCollect }: { team: TeamDetail; data: Results; onCollect: (id: string) => void }) {
  const { t } = useI18n();
  if (!data.awards.length) return <p className="py-2 text-sm text-muted">{t("No team awards this month.")}</p>;
  const names = new Map(team.members.map((member) => [member.user_id, member.display_name]));
  function score(kind: AwardKind, value: number) {
    switch (kind) {
      case "ninja": return t("Days in a row · {count}", { count: value });
      case "paparazzi": return t("Scans completed · {count}", { count: value });
      case "wizard": return t("Paybacks sent · {count}", { count: value });
      default: return formatMoney(value, team.currency);
    }
  }

  return <ul className="grid gap-2 sm:grid-cols-2">
    {data.awards.map(({ kind, value, user_ids }) => (
      <li key={kind} className="flex min-w-0 flex-col justify-between gap-3 rounded-control bg-surface-2 p-3">
        <AwardTitle kind={kind} />
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line pt-1 text-[13px] font-medium text-body">
          <div className="flex min-w-0 flex-wrap gap-x-3">
            {user_ids.map((id) => {
              const name = names.get(id);
              return name ? <button type="button" key={id} onClick={() => onCollect(id)}
                aria-label={t("View {name}’s collection", { name })}
                className={cx("min-h-8 max-w-full cursor-pointer text-left underline decoration-dotted underline-offset-4 [overflow-wrap:anywhere] hover:decoration-solid pointer-coarse:min-h-10", PRESS)}>
                {name}
              </button> : <span key={id}>{t("left the team")}</span>;
            })}
          </div>
          <span className="tabular [overflow-wrap:anywhere]">{score(kind, value)}</span>
        </div>
      </li>
    ))}
  </ul>;
}

const tiers = { Locked: 0, Common: 1, Rare: 2, Epic: 3, Legendary: 4 };

function Collection({ wins }: { wins: Wins }) {
  const { t } = useI18n();
  const collected = awardKinds.filter((kind) => wins[kind]).length;
  return <>
    <p className="text-[13px] text-muted">
      <strong className="font-semibold text-body">{t("Collected {count} of {total}", { count: collected, total: awardKinds.length })}</strong>
      {" · "}{t("Includes wins through the selected month. Badges level up at 3, 6 and 12 wins.")}
    </p>
    <ul className="grid gap-2 sm:grid-cols-2">
      {awardKinds.map((kind) => {
        const count = wins[kind] ?? 0;
        const tier = rarity(count);
        return <li key={kind} className="flex flex-col justify-between gap-3 rounded-control bg-surface-2 p-3">
          <AwardTitle kind={kind} locked={!count} />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
            <span aria-hidden="true" className="flex gap-0.5">
              {[1, 2, 3, 4].map((level) => <span key={level} className={cx("size-2 rounded-full border",
                level <= tiers[tier] ? "border-body bg-body" : "border-line-strong")} />)}
            </span>
            {t(tier)}
            {count > 0 && <span className="ml-auto font-medium text-body">{t("Wins · {count}", { count })}</span>}
          </div>
        </li>;
      })}
    </ul>
  </>;
}

export function TeamAwards({ team, board, userId }: { team: TeamDetail; board: Board; userId?: string }) {
  const { t } = useI18n();
  const { month, setMonth, currentMonth, collector, setCollector, query } = board;
  const member = team.members.find((m) => m.user_id === collector);
  const wins = query.data?.collection.find((c) => c.user_id === member?.user_id)?.wins;
  const label = t("Monthly awards");

  return <section ref={board.panel} aria-label={label} tabIndex={-1}
    className="min-w-0 scroll-mt-[calc(var(--header-h)+env(safe-area-inset-top)+3.5rem)] rounded-card">
    <Card className="grid min-w-0 gap-3 p-4 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-body">{label}</h2>
          {month === currentMonth && <p className="mt-0.5 text-[12px] text-muted">{t("This month’s results can still change.")}</p>}
        </div>
        <div className="min-w-0">
          <Input type="month" aria-label={t("Month")} min="0001-01" max={currentMonth} value={month}
            onChange={(e) => {
              if (e.target.validity.valid && /^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value);
            }} />
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <Segmented label={label} value={member ? "collection" : "winners"}
          options={[{ value: "winners", label: t("Winners") }, { value: "collection", label: t("Collection") }]}
          onChange={(view) => setCollector(view === "collection" ? member?.user_id ?? userId ?? team.members[0]?.user_id ?? null : null)} />
        {member && <div className="min-w-0 max-w-full sm:max-w-64">
          <Select aria-label={t("Whose collection")} value={member.user_id} onChange={(e) => setCollector(e.target.value)}>
            {team.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
          </Select>
        </div>}
      </div>
      {query.isError ? <ErrorState message="Could not load awards." onRetry={() => query.refetch()} />
        : !query.data ? <Skeleton className="h-36 w-full" />
        : member ? <Collection wins={wins ?? {}} />
        : <Winners team={team} data={query.data} onCollect={board.openCollection} />}
      <details className="text-[13px] text-muted">
        <summary className="cursor-pointer py-1 font-medium hover:text-body">{t("How awards work")}</summary>
        <p className="mt-1">{t("Only shared activity counts. Purchases go to the payer. Everyone tied for first gets the badge.")}</p>
        <p className="mt-2">{t("Paparazzi counts successful receipt scans since awards launched, even if the purchase was never saved.")}</p>
      </details>
    </Card>
  </section>;
}
