"""Reader for the payments event log (``payments.jsonl``).

All datetimes handled here are timezone-aware and in UTC. Conversion to
Moscow time (UTC+3) is for the reports made for finance, not for this module.
"""

import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple

__all__ = ["Attempt", "Payment", "load_payments"]

_RESULTS = ("ok", "failed")


@dataclass(frozen=True)
class Attempt:
    number: int
    start: datetime
    end: Optional[datetime] = None
    result: Optional[str] = None  # "ok", "failed" or None (no result seen)
    reason: Optional[str] = None

    @property
    def ms(self) -> Optional[int]:
        """Duration in whole milliseconds, or None when there is no end."""
        if self.end is None:
            return None
        return round((self.end - self.start) / timedelta(milliseconds=1))


@dataclass(frozen=True)
class Payment:
    id: str
    customer: str
    amount: int  # cents
    attempts: List[Attempt] = field(default_factory=list)  # ordered by number

    @property
    def ok(self) -> bool:
        return any(a.result == "ok" for a in self.attempts)

    @property
    def start(self) -> datetime:
        """Start of the first attempt."""
        return self.attempts[0].start


class _Unusable(Exception):
    pass


def _parse_time(value) -> datetime:
    if not isinstance(value, str):
        raise _Unusable("time is not a string")
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        raise _Unusable("bad time") from None
    if moment.tzinfo is None:
        raise _Unusable("time without time zone")
    return moment.astimezone(timezone.utc)


def _text(record, key) -> str:
    value = record.get(key)
    if not isinstance(value, str) or not value:
        raise _Unusable(key)
    return value


def _int(record, key) -> int:
    value = record.get(key)
    if isinstance(value, bool) or not isinstance(value, int):
        raise _Unusable(key)
    return value


def _parse_line(line: str) -> dict:
    """Validate one line; return a normalised event or raise _Unusable."""
    try:
        record = json.loads(line)
    except ValueError:
        raise _Unusable("not JSON") from None
    if not isinstance(record, dict):
        raise _Unusable("not an object")
    event = record.get("event")
    parsed = {
        "event": event,
        "pay": _text(record, "pay"),
        "t": _parse_time(record.get("t")),
        "attempt": _int(record, "attempt"),
    }
    if event == "submit":
        parsed["customer"] = _text(record, "customer")
        parsed["amount"] = _int(record, "amount")
    elif event == "result":
        result = record.get("result")
        if result not in _RESULTS:
            raise _Unusable("result")
        reason = record.get("reason")
        if reason is not None and not isinstance(reason, str):
            raise _Unusable("reason")
        parsed["result"] = result
        parsed["reason"] = reason
    else:
        raise _Unusable("unknown event")
    return parsed


def load_payments(path) -> Tuple[List[Payment], int]:
    """Read a payments log.

    Returns ``(payments, broken)``. Payments are in the order in which they
    first appear in the file; attempts within a payment are ordered by number.
    ``broken`` counts the non-empty lines that could not be used: not JSON,
    missing or malformed fields, an unknown event, or a ``result`` for an
    attempt that has no ``submit`` anywhere in the file. Events may come in
    any order. If an event is repeated, the first one in the file wins.
    """
    broken = 0
    order = []       # payment ids by first usable line
    seen = set()
    submits = {}     # (pay, attempt) -> event
    results = {}     # (pay, attempt) -> event

    with open(path, encoding="utf-8-sig", errors="replace") as handle:
        for line in handle:
            if not line.strip():
                continue
            try:
                event = _parse_line(line)
            except _Unusable:
                broken += 1
                continue
            pay = event["pay"]
            if pay not in seen:
                seen.add(pay)
                order.append(pay)
            key = (pay, event["attempt"])
            target = submits if event["event"] == "submit" else results
            target.setdefault(key, event)

    # A result without a submit has no start time and no payment data.
    broken += sum(1 for key in results if key not in submits)

    by_payment = {}
    for (pay, number), sub in submits.items():
        res = results.get((pay, number))
        attempt = Attempt(
            number=number,
            start=sub["t"],
            end=res["t"] if res else None,
            result=res["result"] if res else None,
            reason=res["reason"] if res else None,
        )
        by_payment.setdefault(pay, []).append((attempt, sub))

    payments = []
    for pay in order:
        entries = by_payment.get(pay)
        if not entries:
            continue
        entries.sort(key=lambda entry: entry[0].number)
        first_submit = entries[0][1]
        payments.append(
            Payment(
                id=pay,
                customer=first_submit["customer"],
                amount=first_submit["amount"],
                attempts=[attempt for attempt, _ in entries],
            )
        )
    return payments, broken
