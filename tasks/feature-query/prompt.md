Extend the query language in `src/query.js`. `compileQuery(text)` keeps its signature, and every query that works today must keep its meaning.

New:
- `a OR b`: either side matches. `OR` must be upper case; `or` stays an ordinary word. Terms next to each other still mean "and", which binds stronger: `a b OR c` is `(a b) OR c`.
- Parentheses: `priority:high (tag:billing OR tag:refund)`. They may touch their content or stand apart, and can be nested.
- `-` directly in front of a term, phrase or group negates it: `-status:closed`, `-"credit card"`, `-(tag:a OR tag:b)`. A `-` inside a word (`e-mail`) or standing alone is ordinary text.
- `"credit card"` is one phrase and matches that text, any case. Quotes also work for field values: `from:"eva b@example.com"`. Inside quotes, `(`, `)`, `-` and `OR` have no special meaning, and `\"` is a quote character. A quoted text is never a field term: `"status:open"` searches for that text.
- `priority>=high` also works with `<`, `<=`, `>`, `>=`; urgent is the highest, low the lowest priority.

Mistakes are `UserError`s that name the position (counted from 1) in the query: `unclosed quote at 5`, `unclosed ( at 1`, `unexpected ) at 9`, `OR needs a term on both sides at 1` (position of the OR), `empty group at 4` (position of the parenthesis that opens it).

Update `docs/query.md`.
