import datetime

_fixed = None


def today():
    return _fixed or datetime.date.today()


def set_today(day):
    """Fix the current day (tests, or `--today` on the command line). None goes back to the real one."""
    global _fixed
    _fixed = day


def parse_date(text):
    from .errors import InvalidInput

    try:
        return datetime.date.fromisoformat(text)
    except ValueError:
        raise InvalidInput(f"not a date (YYYY-MM-DD): {text}") from None
