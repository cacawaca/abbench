"""Reader for the bank adapter log (``bank-adapter.log``).

The adapter machine writes local time (UTC+3, fixed, no summer time); this
module converts it to UTC, so everything that comes out of here is UTC.

Line shapes (one per line)::

    12.11.2026 03:01:55 [007875BAC4] -> AUTH ref=p-22b8cff5/1 amt=1000.00 ...
    12.11.2026 03:01:56 [007875BAC4] <- 51 DECLINED
    12.11.2026 03:54:20 [3F25D902CC] !! no answer after 30000 ms

Requests and answers are matched by the code in brackets, never by position:
several exchanges are in flight at the same time.
"""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional, Tuple

__all__ = ["Exchange", "load_bank", "is_test_card"]

ADAPTER_TZ = timezone(timedelta(hours=3))

_LINE = re.compile(
    r"^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2}) "
    r"\[([0-9A-Za-z]+)\] (.*)$"
)
_REQUEST = re.compile(r"^-> AUTH ref=(\S+)/(\d+)(?:\s|$)")
_ANSWER = re.compile(r"^<- (\d{2})(?:\s+(.*))?$")


@dataclass(frozen=True)
class Exchange:
    ref: str                          # the code in brackets
    sent: datetime                    # UTC
    answered: Optional[datetime]      # UTC; None without an answer
    code: Optional[str]               # "00", "51", "30", ... or None
    text: str                         # after the code; "" without an answer


def _parse_time(match) -> Optional[datetime]:
    day, month, year, hour, minute, second = (int(g) for g in match.groups()[:6])
    try:
        local = datetime(year, month, day, hour, minute, second, tzinfo=ADAPTER_TZ)
    except ValueError:
        return None
    return local.astimezone(timezone.utc)


def load_bank(path) -> Dict[Tuple[str, int], Exchange]:
    """Read the adapter log into ``{(payment id, attempt number): Exchange}``.

    Lines that do not fit (including answers without a request) are ignored.
    The "no answer" notice (``!!``) is not an answer: ``answered`` and
    ``code`` stay ``None``. If the same payment attempt is sent twice, the
    first one is kept. Error answers are read like all others (see
    ``is_test_card`` for the known harmless one).
    """
    exchanges = {}
    open_requests = {}  # bracket code -> key of the request waiting for an answer

    with open(path, encoding="utf-8-sig", errors="replace") as handle:
        for raw in handle:
            match = _LINE.match(raw.strip())
            if not match:
                continue
            moment = _parse_time(match)
            if moment is None:
                continue
            ref = match.group(7)
            body = match.group(8)

            request = _REQUEST.match(body)
            if request:
                key = (request.group(1), int(request.group(2)))
                if key not in exchanges:
                    exchanges[key] = Exchange(ref, moment, None, None, "")
                    open_requests[ref] = key
                continue

            answer = _ANSWER.match(body)
            if answer and ref in open_requests:
                key = open_requests.pop(ref)
                sent = exchanges[key].sent
                exchanges[key] = Exchange(
                    ref, sent, moment, answer.group(1), (answer.group(2) or "").strip()
                )
            # "!!" notices and anything else: nothing to record; the request
            # stays an exchange without an answer.
    return exchanges


_TEST_CARD = re.compile(r"\bfield=35$")


def is_test_card(exchange: Exchange) -> bool:
    """True for the bank's known, harmless test-card error (``field=35``).

    Anything that lists problems must leave these out.
    """
    return exchange.code == "30" and bool(_TEST_CARD.search(exchange.text))
