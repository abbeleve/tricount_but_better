"""Group-only monthly challenges. Amounts use the ledger's integer minor units."""

import calendar
import re
import uuid
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from itertools import pairwise
from typing import Literal, get_args

AwardKind = Literal["hamster", "whale", "ninja", "shawarma", "oligarch", "paparazzi", "wizard"]

_GROCERIES = {"groceries", "grocery", "продукты", "продукты питания", "супермаркет"}
_FAST_FOOD = re.compile(
    r"\b(?:fast[\s-]*food|фаст[\s-]*фуд|шаурм[ауы]|шаверм[ауы]|донер|шавуха|"
    r"(?:чиз|гам)?бургер[ыа]?|хот[\s-]*дог|shawarma|kebab|"
    r"(?:cheese|ham)?burgers?|hot[\s-]*dogs?|kfc|бургер кинг|вкусно и точка)\b"
)


def local_day(today: date | None) -> date:
    """Accept the device's date only if it is currently possible in a real time zone."""
    now = datetime.now(UTC)
    earliest = (now - timedelta(hours=12)).date()
    latest = (now + timedelta(hours=14)).date()
    return today if today and earliest <= today <= latest else now.date()


def month_end(first: date) -> date:
    return first.replace(day=calendar.monthrange(first.year, first.month)[1])


def food_award(category: str | None, title: str) -> AwardKind | None:
    """Honour explicit categories. A generic dinner out needn't be fast food."""
    name = (category or "").strip().casefold()
    if name in _GROCERIES:
        return "hamster"
    if _FAST_FOOD.search(name):
        return "shawarma"
    if name in {"", "eating out", "еда вне дома", "кафе", "еда", "food"}:
        if _FAST_FOOD.search(title.casefold()):
            return "shawarma"
    return None


@dataclass
class Scores:
    points: dict[AwardKind, Counter[uuid.UUID]] = field(
        default_factory=lambda: defaultdict(Counter)
    )
    paid_days: dict[uuid.UUID, set[int]] = field(default_factory=lambda: defaultdict(set))

    def purchases(self, payer: uuid.UUID, day: int, total: int, biggest: int) -> None:
        self.points["oligarch"][payer] += total
        if biggest > 0:
            self.paid_days[payer].add(day)
            self.points["whale"][payer] = max(biggest, self.points["whale"][payer])

    def winners(
        self, members: dict[uuid.UUID, date], first: date, today: date
    ) -> Iterator[tuple[AwardKind, int, list[uuid.UUID]]]:
        # Include the gaps at both ends, but no dates before joining or after today.
        # A completely quiet month can't produce an inactivity award.
        if self.paid_days:
            end = min(month_end(first), today)
            for user, joined in members.items():
                if joined > end:
                    continue
                days = sorted(self.paid_days.get(user, ()))
                bounds = [max(first, joined).day - 1, *days, end.day + 1]
                self.points["ninja"][user] = max(b - a - 1 for a, b in pairwise(bounds))

        for kind in get_args(AwardKind):
            scores = self.points.get(kind)
            if scores and (best := max(scores.values())) > 0:
                yield kind, best, [user for user in members if scores[user] == best]
