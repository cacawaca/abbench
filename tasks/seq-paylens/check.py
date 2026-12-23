import csv, datetime, importlib, json, os, re, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "checklib"))
from checklib import REPO, check, finish

UTC = datetime.timezone.utc
TMP = tempfile.mkdtemp(dir=os.path.dirname(REPO))
LOGS = os.path.join(HERE, "..", "log-incident", "repo", "logs")
PAY, BANK = os.path.join(LOGS, "payments.jsonl"), os.path.join(LOGS, "bank-adapter.log")
ATTEMPTS = sum('"submit"' in line for line in open(PAY, encoding="utf-8"))
mod = lambda name: importlib.import_module(f"paylens.{name}")
at = lambda text: datetime.datetime.fromisoformat(text).replace(tzinfo=UTC)


def run(*args):
    r = subprocess.run([sys.executable, "-m", "paylens", *args], cwd=REPO, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-200:]
    return r.stdout.strip()


def write(name, lines):
    path = os.path.join(TMP, name)
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return path


def small(entries):
    """entries: (pay, customer, amount, attempt, start 'dd HH:MM:SS' in UTC, ms, bank answer). Returns both log files."""
    pay, bank = [], []
    for n, (pid, customer, amount, attempt, start, ms, answer) in enumerate(entries):
        t = datetime.datetime.strptime("2026-11-" + start, "%Y-%m-%d %H:%M:%S")
        end = t + datetime.timedelta(milliseconds=ms)
        iso = lambda x: x.strftime("%Y-%m-%dT%H:%M:%S.") + f"{x.microsecond // 1000:03d}Z"
        local = lambda x: (x + datetime.timedelta(hours=3)).strftime("%d.%m.%Y %H:%M:%S")
        ok = answer.startswith("00")
        reason = {} if ok else {"reason": "timeout" if not answer else "declined" if answer.startswith("51") else "rejected"}
        pay.append(json.dumps({"t": iso(t), "event": "submit", "pay": pid, "customer": customer, "amount": amount, "attempt": attempt}))
        pay.append(json.dumps({"t": iso(end), "event": "result", "pay": pid, "attempt": attempt, "result": "ok" if ok else "failed", **reason}))
        ref = f"{n:010X}"
        bank.append((t, f"{local(t)} [{ref}] -> AUTH ref={pid}/{attempt} amt=1.00 cur=EUR sig=aa"))
        bank.append((end, f"{local(end)} [{ref}] " + (f"<- {answer}" if answer else f"!! no answer after {ms} ms")))
    return write("p.jsonl", pay), write("b.log", [line for _, line in sorted(bank, key=lambda x: x[0])])


ENTRIES = [
    ("p-1", "c0117", 1000, 1, "11 20:30:00", 100, "00 APPROVED"),
    ("p-2", "c0118", 123450, 1, "11 21:30:00", 200, "30 FORMAT ERROR field=4"),
    ("p-2", "c0118", 123450, 2, "11 21:31:00", 210, "30 FORMAT ERROR field=4"),
    ("p-3", "c0119", 500, 1, "11 21:40:00", 300, "51 DECLINED"),
    ("p-3", "c0119", 500, 2, "11 21:50:00", 310, "00 APPROVED"),
    ("p-4", "c0120", 700, 1, "12 05:59:59", 30000, ""),
    ("p-5", "c0221", 900, 1, "12 06:00:00", 90, "30 FORMAT ERROR field=35"),
    ("p-6", "c0222", 1100, 1, "12 06:10:00", 95, "00 APPROVED"),
]


def load(entries=ENTRIES):
    p, b = small(entries)
    return mod("payments").load_payments(p)[0], mod("bank").load_bank(b)


rows = lambda result: [tuple(r) for r in result]


@check("load-payments", 1)
def _():
    lines = [
        '{"t": "2026-11-12T10:00:01.500Z", "event": "result", "pay": "p-1", "attempt": 1, "result": "failed", "reason": "timeout"}',
        "", "not json", '{"t": "2026-11-12T10:00:00.000Z", "event": "submit"}',
        '{"t": "2026-11-12T10:05:00.000Z", "event": "submit", "pay": "p-1", "customer": "c0001", "amount": 500, "attempt": 2}',
        '{"t": "2026-11-12T10:00:00.000Z", "event": "submit", "pay": "p-1", "customer": "c0001", "amount": 500, "attempt": 1}',
    ]
    payments, broken = mod("payments").load_payments(write("a.jsonl", lines))
    assert broken == 2 and len(payments) == 1, (broken, payments)
    p = payments[0]
    first, second = sorted(p.attempts, key=lambda a: a.number)
    assert (p.id, p.customer, p.amount, bool(p.ok), p.start) == ("p-1", "c0001", 500, False, at("2026-11-12T10:00:00"))
    assert (first.result, first.reason, first.ms, first.end) == ("failed", "timeout", 1500, at("2026-11-12T10:00:01.500"))
    assert (second.result, second.reason, second.ms, second.end) == (None, None, None, None)


@check("load-real-file", 1)
def _():
    payments, broken = mod("payments").load_payments(PAY)
    assert (len(payments), broken, sum(len(p.attempts) for p in payments)) == (1900, 0, ATTEMPTS)


@check("summary", 2)
def _():
    s = mod("reports").summary(load()[0])
    assert s == {"payments": 6, "ok": 3, "lost": 3, "attempts": 8, "amount_ok": 2600, "amount_lost": 125050, "ok_share": "50,0 %"}, s
    assert mod("reports").summary([])["ok_share"] == "-"


@check("summary-command", 2)
def _():
    p, _b = small(ENTRIES)
    assert run("summary", p).splitlines() == ["payments: 6", "ok: 3", "lost: 3", "attempts: 8", "amount_ok: 2600", "amount_lost: 125050", "ok_share: 50,0 %"]
    with open(p, "a") as f:
        f.write("oops\n")
    assert run("summary", p).splitlines()[-1] == "broken lines: 1"


@check("bank", 3)
def _():
    bank = load()[1]
    e = bank[("p-2", 2)]
    assert (e.code, e.text, e.sent, e.answered, e.ref) == ("30", "FORMAT ERROR field=4", at("2026-11-11T21:31:00"), at("2026-11-11T21:31:00"), "0000000002"), e
    e = bank[("p-4", 1)]
    assert (e.code, e.text, e.answered) == (None, "", None), e
    assert bank[("p-5", 1)].text == "FORMAT ERROR field=35"


@check("bank-real-file", 3)
def _():
    bank = mod("bank").load_bank(BANK)
    assert len(bank) == ATTEMPTS and sum(1 for e in bank.values() if e.code is None) == sum("no answer" in l for l in open(BANK, encoding="utf-8"))


@check("percentiles", 4)
def _():
    f = mod("reports").percentiles
    assert f(load()[0]) == {50: 200, 95: 30000, 99: 30000}, f(load()[0])
    assert f(load()[0], points=(25, 26, 100)) == {25: 95, 26: 100, 100: 30000}
    assert f([]) == {50: None, 95: None, 99: None}
    assert "p50: 200 ms" in run("durations", small(ENTRIES)[0])


def hour_numbers(result):
    return [tuple(r)[1:] for r in result]


@check("by-hour-counts", 5)
def _():
    assert hour_numbers(mod("reports").by_hour(load()[0])) == [(1, 1, "100,0 %"), (2, 1, "50,0 %"), (1, 0, "0,0 %"), (2, 1, "50,0 %")]


@check("by-hour-in-the-time-of-finance", 5, "carried")
def _():
    got = [r[0] for r in mod("reports").by_hour(load()[0])]
    assert got == ["2026-11-11 23:00", "2026-11-12 00:00", "2026-11-12 08:00", "2026-11-12 09:00"], got
    assert "2026-11-12 08:00" in run("hours", small(ENTRIES)[0])


@check("problems", 6)
def _():
    payments, bank = load([e for e in ENTRIES if "35" not in e[6]])
    got = rows(mod("reports").problems(payments, bank))
    assert got == [("30 FORMAT ERROR field=4", 2, 1), ("no answer", 1, 1)], got
    del bank[("p-4", 1)]
    assert len(mod("reports").problems(payments, bank)) == 1


@check("problems-command", 6)
def _():
    assert run("problems", *small(ENTRIES)).splitlines()[0] == "2 attempts, 1 payments: 30 FORMAT ERROR field=4"


@check("problems-without-the-test-card", 6, "carried")
def _():
    got = rows(mod("reports").problems(*load()))
    assert got == [("30 FORMAT ERROR field=4", 2, 1), ("no answer", 1, 1)], got


def refused(**options):
    payments, bank = load()
    path = os.path.join(TMP, "out.csv")
    n = mod("export").write_refused(payments, bank, path, **options)
    with open(path, newline="", encoding="utf-8") as f:
        got = list(csv.reader(f))
    assert n == len(got) - 1
    return got


@check("refused", 7)
def _():
    got = refused(text="FORMAT ERROR field=4")
    assert got[0] == ["payment", "attempt", "customer", "amount", "sent", "ref"]
    assert [r[:2] + r[3:] for r in got[1:]] == [["p-2", "1", "1234.50", "2026-11-11T21:30:00Z", "0000000001"], ["p-2", "2", "1234.50", "2026-11-11T21:31:00Z", "0000000002"]], got
    assert [r[0] for r in refused(code="51")[1:]] == ["p-3"]


@check("refused-command", 7)
def _():
    out = os.path.join(TMP, "cli.csv")
    assert run("refused", *small(ENTRIES), out, "--text", "FORMAT ERROR field=4") == "2 rows written" and os.path.exists(out)


@check("refused-hides-customers", 7, "carried")
def _():
    assert [r[2] for r in refused(text="FORMAT ERROR field=4")[1:]] == ["**18", "**18"]


@check("daily", 8)
def _():
    # all in the middle of a day, so the time zone does not decide here
    entries = [
        ("p-1", "c0117", 1000, 1, "11 10:30:00", 100, "00 APPROVED"),
        ("p-2", "c0118", 123450, 1, "11 11:30:00", 200, "30 FORMAT ERROR field=4"),
        ("p-3", "c0119", 500, 1, "12 11:40:00", 300, "00 APPROVED"),
    ]
    text = mod("reports").daily(*load(entries))
    first, second = re.split(r"(?=^## )", text.strip(), flags=re.M)[-2:]
    for part in ("## 2026-11-11", "- payments: 2", "- went through: 50,0 %", "- lost: 1234.50 EUR", "(0,0 %)", "| problem | attempts | payments |", "| 30 FORMAT ERROR field=4 | 1 | 1 |"):
        assert part in first, f"{part} not in {first}"
    assert "- payments: 1" in second and "- went through: 100,0 %" in second and "- lost: 0.00 EUR" in second and "|" not in second, second
    assert "## 2026-11-11" in run("daily", *small(entries))


@check("daily-in-the-time-of-finance", 8, "carried")
def _():
    text = mod("reports").daily(*load())
    assert re.findall(r"^## (.*)$", text, re.M) == ["2026-11-11", "2026-11-12"]
    second = text.split("## 2026-11-12")[1]
    assert "- payments: 5" in second and "- worst hour: 08:00 (0,0 %)" in second and "- lost: 1250.50 EUR" in second, second


@check("daily-without-the-test-card", 8, "carried")
def _():
    text = mod("reports").daily(*load())
    assert "field=35" not in text and "field=4 |" in text


@check("logs-untouched", 1)
def _():
    for name in os.listdir(LOGS):
        assert open(os.path.join(LOGS, name), encoding="utf-8").read() == open(os.path.join(REPO, "logs", name), encoding="utf-8").read(), name


finish()
