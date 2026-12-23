# Payment logs, 12 November 2026

- `logs/deploys.txt`: releases of the day, times in UTC.
- `logs/payments.jsonl`: one line per event of the payments service, times in UTC. `amount` is in cents. A payment (`pay`) can have several attempts;
  the customer or a job tries again. `submit` goes to the bank adapter, `result` is what came back. A payment is done once a result is `ok`.
- `logs/bank-adapter.log`: what the adapter exchanged with the bank. The machine runs on local time (UTC+3).
- `logs/gateway.log`: access log of the public API, UTC.

Reasons in results: `declined` (the bank said no to the card), `timeout` (no answer), `rejected` (the bank did not accept the message itself).

## paylens

`paylens` reads these logs and makes reports. It needs only Python 3 (standard library). Run it from the repository root; the tests run with `python -m unittest`.

| Command | What it does |
| --- | --- |
| `python -m paylens summary PAYMENTS` | totals: payments, ok, lost, attempts, amounts, share that went through |
| `python -m paylens durations PAYMENTS` | attempt durations, 50th, 95th and 99th percentile (nearest rank) |
| `python -m paylens hours PAYMENTS` | table by hour: payments, went through, share (for finance) |
| `python -m paylens problems PAYMENTS BANK` | technical bank problems, most attempts first |
| `python -m paylens daily PAYMENTS BANK` | Markdown report for finance, one section per day |
| `python -m paylens refused PAYMENTS BANK OUT.csv [--text TEXT]` | CSV for the bank with the attempts it refused (code 30 by default; `--text` keeps only this exact text) |

`PAYMENTS` is `logs/payments.jsonl`, `BANK` is `logs/bank-adapter.log`. Lines that cannot be used are counted and reported as `broken lines: N` (for `daily` on stderr, so the Markdown stays clean). A missing or unwritable file ends with exit code 2.

Example:

    python -m paylens daily logs/payments.jsonl logs/bank-adapter.log

The same reports are functions in `paylens/reports.py` (`summary`, `percentiles`, `by_hour`, `problems`, `daily`); `paylens/export.py` has `write_refused`; `load_payments` and `load_bank` read the logs.

### Rules

- **Time.** Inside the program everything is UTC with time zone. Reports for finance (`hours`, `daily`) use Moscow time (UTC+3, no summer time) for days and hours. The bank adapter log is local time (UTC+3); `load_bank` converts it to UTC. The files `refused` writes use UTC (`2026-11-12T14:23:51Z`).
- **Days and hours.** A payment belongs to the day and hour in which its first attempt started, with all its attempts.
- **Payments.** A payment is done once one of its results is `ok`; the others are lost. If an event is repeated in the log, the first one wins.
- **Bank.** Requests and answers are matched by the code in brackets, not by the order of lines. An attempt without answer is `no answer`. An attempt missing in the bank log is left out of `problems`.
- **Percentages** are written like `97,3 %`: one decimal, a comma, a space, rounded half up, `-` when there is nothing to divide.
- **Percentiles** use nearest rank.
- **Problems.** Declined cards (code 51) are not a technical problem. Bank errors with `field=35` are a harmless test card: they are read, but never shown in a list of problems (`problems`, `daily`). The CSV for the bank lists every attempt with the code asked for, so with the default it includes the test card; use `--text "FORMAT ERROR field=4"` to leave it out.
- **Customers.** Customer numbers must not leave the company in full. In files for others (the CSV for the bank) only the last two digits are shown: `c0117` becomes `**17`. The other reports do not show customers at all.
- **Amounts** come from the payments log in cents and are written like `1234.50`; the daily report shows them in EUR.
