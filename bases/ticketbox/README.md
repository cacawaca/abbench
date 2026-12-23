# ticketbox

Support tickets in one JSON file, for a small team: agents, priorities, response deadlines in business hours, a query language, reports.
Node.js standard library only.

    node bin/ticketbox.js --db desk.json agent add ann --skills billing,refunds
    node bin/ticketbox.js --db desk.json new "Cannot pay" --priority high --tags billing --from eva@example.com
    node bin/ticketbox.js --db desk.json list "status:open priority:high"
    node bin/ticketbox.js --db desk.json due

Tests: `npm test`. Query language: `docs/query.md`. Deadlines: `docs/sla.md`.
