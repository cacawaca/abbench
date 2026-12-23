# ticketbox

Support tickets in one JSON file, for a small team: agents, priorities, response deadlines in business hours, a query language, reports.
Node.js standard library only.

    node bin/ticketbox.js --db desk.json agent add ann --skills billing,refunds
    node bin/ticketbox.js --db desk.json new "Cannot pay" --priority high --tags billing --from eva@example.com
    node bin/ticketbox.js --db desk.json list "status:open priority:high"
    node bin/ticketbox.js --db desk.json due

Tests: `npm test`. Query language: `docs/query.md`. Deadlines: `docs/sla.md`.

## Commands

`ticketbox --help` lists them all. Every command takes `--db file` (default `tickets.json`); `--now <ISO time>` replaces the clock, for tests.

| command | what it does |
| --- | --- |
| `new <title> [--body t] [--from address] [--priority p] [--tags a,b] [--agent name]` | opens a ticket |
| `list [query]`, `show <id>`, `export [query]` | read tickets (`export` as CSV) |
| `reply <id> <text> --by name [--internal]` | adds a comment |
| `set <id> <status\|priority\|title> <value>`, `assign <id> <agent\|none>` | change a ticket |
| `agent add\|away\|back\|list` | agents; an agent who is away hands their open tickets to the others |
| `due`, `stats` | deadlines and statistics, see `docs/sla.md` |
| `customer add <address> [--name n] [--plan free\|pro\|vip]` | adds a customer; the plan defaults to `pro` |
| `customer list` | the customers with name and plan |
| `merge <keep> <other> [--by name]` | merges a duplicate, see below |
| `digest` | the late and soon tickets for the reception screen, see below |
| `remind` | queues reminders for tickets that wait for the customer, see below |
| `outbox` | prints the queued messages and empties the outbox, see below |

### Customers

Mail addresses are compared without regard to case and stored in lower case. A customer has an address, a name and a plan
(`free`, `pro`, `vip`). The plan changes the response deadline: vip gets half of the time, free twice as much. A sender who is
not a customer counts as `pro`. There is no command to change a plan yet; edit the file.

### Merging duplicates

`merge 3 5 --by ann` prints `#5 merged into #3`.

- The comments of #5 move to #3, in the order of their time. The body of #5 becomes a comment by its sender, unless it is empty.
- #5 is closed (the history says so), has no comments any more and carries `mergedInto: 3`. Its tags are added to those of #3.
  #3 counts as answered from the earlier of the two answers.
- If #3 was closed and #5 was not, #3 is opened again.
- It is an error to merge a ticket with itself, tickets of different customers (or without a sender), or a ticket that was merged
  already.
- A mail that names #5 in its subject goes to #3 (over several merges too, however late), if it is from the same customer.

### Digest for the reception screen

`digest` prints one line per unanswered ticket that is `late` or `soon`, in the order of `due`, or `All good.`:

    late  2026-11-05 14:00  #3  Cannot pay  (ann, from Eva)

The screen can be seen by visitors, so the customer is shown by name, or by the part before the `@` if we know no name.
The address is never printed. The title is printed as it is.

### Mail and the outbox

The program does not read or send mail itself. `receiveMail(desk, { from, subject, text }, now)` in `src/mail.js` is the entry
point for a program that does (there is no command for it yet):

- `[#12]` in the subject and the sender of ticket 12: the text is a comment on it. A closed ticket is opened again if it was closed
  14 days ago or less; after that a new ticket is opened that `follows` the old one.
- Anything else opens a new ticket, and the sender gets the template `received`.

Messages are not sent but put into `desk.outbox` as `{ to, subject, text, at }`. `outbox` prints them as JSON, one per line, and
empties the outbox, so that another program can send them. The templates are in `src/templates.js` (`received`, `reminder`,
`closed`); the subject always starts with `[#id]`, so that the answer finds its ticket. The greeting uses the name of the
customer, `customer` if we know none.

`remind` puts the template `reminder` into the outbox for every ticket that has been `waiting` for the customer for 3 business
days (1620 business minutes) without a break. A waiting period gets one reminder. Run it from time to time, for example once an hour.

vip customers get no automatic messages at all: a person writes to them. Tickets without a sender get none either.
