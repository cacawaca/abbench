# Payment logs, 12 November 2026

- `logs/deploys.txt`: releases of the day, times in UTC.
- `logs/payments.jsonl`: one line per event of the payments service, times in UTC. `amount` is in cents. A payment (`pay`) can have several attempts;
  the customer or a job tries again. `submit` goes to the bank adapter, `result` is what came back. A payment is done once a result is `ok`.
- `logs/bank-adapter.log`: what the adapter exchanged with the bank. The machine runs on local time (UTC+3).
- `logs/gateway.log`: access log of the public API, UTC.

Reasons in results: `declined` (the bank said no to the card), `timeout` (no answer), `rejected` (the bank did not accept the message itself).
