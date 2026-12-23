# Query language

A query is a list of terms; a ticket must match all of them.

| term | matches |
| --- | --- |
| `status:open` | field equals value. Fields: `id`, `status`, `priority`, `assignee`, `from`, `tag` |
| `assignee:none` | nobody is assigned; `agent:` is the old name and still works |
| `created>2026-11-01` | dates: `created`, `updated`, with `<`, `<=`, `>`, `>=` |
| `refund` | the word appears in the title, the text or a comment (any case) |

Values are compared without regard to case. An empty query matches everything.
