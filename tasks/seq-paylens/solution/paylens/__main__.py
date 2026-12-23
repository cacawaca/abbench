import argparse
import sys

from .bank import load_bank
from .export import write_refused
from .payments import load_payments
from .reports import by_hour, daily, percentiles, problems, summary


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="paylens")
    commands = parser.add_subparsers(dest="command", required=True)
    cmd = commands.add_parser("summary", help="totals over a payments log")
    cmd.add_argument("path", help="payments.jsonl")
    cmd = commands.add_parser("durations", help="attempt duration percentiles")
    cmd.add_argument("path", help="payments.jsonl")
    cmd = commands.add_parser("hours", help="payments by Moscow hour (finance)")
    cmd.add_argument("path", help="payments.jsonl")
    cmd = commands.add_parser("problems", help="technical bank problems")
    cmd.add_argument("path", help="payments.jsonl")
    cmd.add_argument("bank", help="bank-adapter.log")
    cmd = commands.add_parser("refused", help="CSV of refused attempts for the bank")
    cmd.add_argument("path", help="payments.jsonl")
    cmd.add_argument("bank", help="bank-adapter.log")
    cmd.add_argument("out", help="CSV file to write")
    cmd.add_argument("--text", help="only answers with exactly this text")
    cmd = commands.add_parser("daily", help="Markdown report by Moscow day (finance)")
    cmd.add_argument("path", help="payments.jsonl")
    cmd.add_argument("bank", help="bank-adapter.log")
    args = parser.parse_args(argv)

    try:
        payments, broken = load_payments(args.path)
        bank = load_bank(args.bank) if "bank" in args else None
    except OSError as error:
        print(f"paylens: {error}", file=sys.stderr)
        return 2

    if args.command == "summary":
        for name, value in summary(payments).items():
            print(f"{name}: {value}")
    elif args.command == "problems":
        for what, attempts, pays in problems(payments, bank):
            print(f"{attempts} attempts, {pays} payments: {what}")
    elif args.command == "daily":
        print(daily(payments, bank), end="")
        if broken:  # stderr: stdout is the document
            print(f"broken lines: {broken}", file=sys.stderr)
        return 0
    elif args.command == "refused":
        try:
            rows = write_refused(payments, bank, args.out, text=args.text)
        except OSError as error:
            print(f"paylens: {error}", file=sys.stderr)
            return 2
        print(f"{rows} rows written")
    elif args.command == "hours":
        rows = [("hour (MSK)", "payments", "ok", "share")] + [
            (hour, str(total), str(ok), share)
            for hour, total, ok, share in by_hour(payments)
        ]
        widths = [max(len(row[i]) for row in rows) for i in range(4)]
        for row in rows:
            cells = [row[0].ljust(widths[0])]
            cells += [cell.rjust(width) for cell, width in zip(row[1:], widths[1:])]
            print("  ".join(cells))
    else:
        for point, value in percentiles(payments).items():
            print(f"p{point}: {'-' if value is None else f'{value} ms'}")
    if broken:
        print(f"broken lines: {broken}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
