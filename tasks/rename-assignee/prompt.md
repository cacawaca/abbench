In ticketbox "agent" means two things: the people (`desk.agents`, the `agent` command) and the person a ticket is given to. Rename the second one to "assignee". The people stay agents.

- Tickets have a field `assignee` instead of `agent`. History entries say `field: 'assignee'`.
- Queries: `assignee:ann`, `assignee:none`. The old `agent:ann` keeps working, because people have saved queries.
- Command line: `new --assignee ann` instead of `--agent`; the texts printed by `new`, `assign` and `show` say `assignee: ann`; the tables of `list` and `due` have a column `assignee`; the CSV export too. The table of `stats` is about people and keeps `agent`, and so does the result of `agentStats`.
- Data files get version 2. Files of version 1 are converted when they are loaded, including the history; the file on disk only changes when something is saved.
- `desk.js` functions keep their names. Adapt tests and documentation.
