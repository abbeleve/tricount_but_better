import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "../lib/api";
import { avatarBadges, type TeamAwards } from "../lib/awards";
import { todayLocal } from "../lib/dates";
import { keys, useScanJobs } from "./queries";

export function useTeamAwards(teamId: string) {
  const today = todayLocal();
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [collector, setCollector] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);

  // The app header already polls scans. Observe its cache without a second poll.
  const scans = useScanJobs(false);
  const ready = scans.data?.filter((s) => s.team_id === teamId && s.kind === "receipt" && s.status === "done")
    .map((s) => s.id) ?? [];
  const query = useQuery({
    queryKey: [...keys.team(teamId), "awards", month, today, ready],
    queryFn: ({ signal }) => api<TeamAwards>(`/teams/${teamId}/awards?month=${month}&today=${today}`, { signal }),
    staleTime: 0,
  });

  function openCollection(id: string) {
    setCollector(id);
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "start" });
  }

  return { month, setMonth, currentMonth, collector, setCollector, panel, openCollection, query, badges: avatarBadges(query.data) };
}
