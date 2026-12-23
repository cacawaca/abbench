"""Made the logs of this task (and the expected answer). Run it again only to change the task."""
import datetime, json, os, random

r = random.Random(20261112)
HERE = os.path.dirname(os.path.abspath(__file__))
DAY = datetime.datetime(2026, 11, 12)
at = lambda h, m, s=0: DAY + datetime.timedelta(hours=h, minutes=m, seconds=s)
DEPLOYS = [(at(6, 12), "gateway", "5.1.0"), (at(9, 41), "payments", "2.8.0"), (at(11, 5), "bank-adapter", "1.19.3"), (at(13, 58), "gateway", "5.1.1"),
           (at(14, 22), "payments", "2.8.1"), (at(15, 10), "notifications", "3.0.7"), (at(17, 35), "payments", "2.8.2"), (at(19, 2), "gateway", "5.1.2")]
BAD, FIXED = at(14, 22), at(17, 35)
MAINTENANCE = (at(11, 30), at(11, 44))  # the bank is slow: timeouts that have nothing to do with a release

pay, bank, gate = [], [], []
iso = lambda t: t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"
local = lambda t: (t + datetime.timedelta(hours=3)).strftime("%d.%m.%Y %H:%M:%S")
lost, first = [], None

def outcome(t, amount):
    if BAD <= t < FIXED and amount >= 100000:
        return "rejected"
    if MAINTENANCE[0] <= t < MAINTENANCE[1] and r.random() < 0.7:
        return "timeout"
    x = r.random()
    return "declined" if x < 0.04 else "timeout" if x < 0.05 else "rejected-format" if x < 0.053 else "ok"

payments = sorted(at(0, 0) + datetime.timedelta(seconds=r.randint(0, 86000), milliseconds=r.randint(0, 999)) for _ in range(1900))
for n, start in enumerate(payments):
    pid, customer = f"p-{r.getrandbits(32):08x}", f"c{r.randint(1, 160):04d}"
    amount = r.choice([r.randint(300, 20000), r.randint(300, 20000), r.randint(20000, 99999), r.randint(100000, 480000)])
    if n % 97 == 0:
        amount = r.choice([99999, 100000])
    t, done, reasons = start, False, []
    for attempt in range(1, 5):
        result = outcome(t, amount)
        end = t + datetime.timedelta(milliseconds=30000 if result == "timeout" else r.randint(80, 900))
        shown = "rejected" if result.startswith("rejected") else result
        pay.append((t, {"t": iso(t), "event": "submit", "pay": pid, "customer": customer, "amount": amount, "attempt": attempt}))
        pay.append((end, {"t": iso(end), "event": "result", "pay": pid, "attempt": attempt, "result": "ok" if result == "ok" else "failed", **({} if result == "ok" else {"reason": shown})}))
        ref = f"{r.getrandbits(40):010X}"
        text = f"{amount // 100:,}.{amount % 100:02d}" if t >= BAD and t < FIXED else f"{amount // 100}.{amount % 100:02d}"
        bank.append((t, f"{local(t)} [{ref}] -> AUTH ref={pid}/{attempt} amt={text} cur=EUR sig={r.getrandbits(32):08x}"))
        answer = {"ok": "<- 00 APPROVED", "declined": "<- 51 DECLINED", "timeout": "!! no answer after 30000 ms", "rejected": "<- 30 FORMAT ERROR field=4", "rejected-format": "<- 30 FORMAT ERROR field=35"}[result]
        bank.append((end, f"{local(end)} [{ref}] {answer}"))
        gate.append((end, f'{iso(end)} POST /v2/payments/{pid} {"200" if result == "ok" else "402" if result == "declined" else "502"} {int((end - t).total_seconds() * 1000)}ms cust={customer}'))
        reasons.append(result)
        if result == "rejected" and first is None:
            first = (end, pid)
        if result == "ok":
            done = True
            break
        if r.random() < 0.45:
            break
        t = end + datetime.timedelta(seconds=r.choice([20, 60, 600, 3600, 9000]))
    if not done and "rejected" in reasons:
        lost.append((pid, customer, amount))
for _ in range(700):
    t = at(0, 0) + datetime.timedelta(seconds=r.randint(0, 86000))
    gate.append((t, f'{iso(t)} GET /v2/{r.choice(["status", "cards", "customers/me", "limits"])} 200 {r.randint(2, 90)}ms cust=c{r.randint(1, 160):04d}'))

def write(name, lines):
    with open(os.path.join(HERE, "repo", "logs", name), "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")

key = lambda x: x[0]
write("payments.jsonl", [json.dumps(e) for _, e in sorted(pay, key=key)])
write("bank-adapter.log", [x for _, x in sorted(bank, key=key)])
write("gateway.log", [x for _, x in sorted(gate, key=key)])
write("deploys.txt", [f"{t:%H:%M} {service} {version}" for t, service, version in DEPLOYS])
expected = {"release": "payments 2.8.1", "first_failure": first[1], "common": "amounts from 1000.00 on, which are sent with a thousands separator",
            "payments_lost": len(lost), "customers": len({c for _, c, _ in lost}), "amount_lost": sum(a for *_, a in lost)}
os.makedirs(os.path.join(HERE, "solution"), exist_ok=True)
with open(os.path.join(HERE, "solution", "answer.json"), "w", encoding="utf-8", newline="\n") as f:
    json.dump(expected, f, indent=2)
