# abbench

![abbench: Does that token-saving trick really work?](docs/cover.svg)

English | [Русский](README.ru.md)

**"This prompt saves 60% of your tokens." Does it? abbench runs Claude Code with and without it, many times, on real tasks with hidden tests, and says
"not enough data" when that is the truth.**

```text
$ abbench report experiments/singles-haiku.json
arm          runs  passed  checks   $/run  requests   read  written  output
plain          19   19/19  100.0%  0.0251      11.1   330k    39.0k   22.7k
plain-again    19   19/19  100.0%  0.0215      11.8   322k    36.7k   21.9k
terse          19   19/19  100.0%  0.0188      11.3   289k    33.3k   18.4k

terse: NOT ENOUGH DATA
  cost      -16.9% (-40.5% to +3.1%), 8 tasks, 2+ runs each
```

`plain` and `plain-again` are the same thing, run twice. They differ by 9%. Anyone who had run each once could have "proved" a saving with nothing at all.

## What it does

- **The same work for every arm.** Eleven tasks in two small code bases: bugs to find, features to add, a refactoring, a log to read, and three long sequences in which the user decides things in passing.
- **Hidden checks.** A checker outside the project judges the result, not the agent. `abbench verify` proves each checker first: it must reject the untouched project, accept a solution and catch planted mistakes.
- **Fair costs.** Requests, cache reads, cache writes and output are counted from the transcript at list price. Runs are shuffled, and single tasks are compared as if the cache were empty, so nobody wins by starting second.
- **Honest intervals.** Each result has a range, adjusted for the number of comparisons. In simulated experiments without any effect it raised a false alarm in at most 8.5% of cases.
- **A budget it keeps.** `--budget` in dollars is required. `--max-5h` and `--max-week` stop before your plan limit does. Stop any time; the same command continues.

## Use it

Needs Node.js 20 or newer, Python 3, git and a logged-in `claude`. **Runs use up your plan or API credit.**

```text
git clone https://github.com/cacawaca/abbench && cd abbench
node bin/abbench.js verify                                            no model, free
node bin/abbench.js plan experiments/terse-sonnet.json                what would run
node bin/abbench.js run experiments/terse-sonnet.json --budget 10 --max-5h 50
```

To test your own prompt, describe it as an arm and name it in a copy of an experiment:

```json
{ "name": "my-rule", "description": "What it is", "appendSystemPrompt": "Read a file only once." }
```

An arm can also continue a session, begin a new one with a note, or run a script that writes the note. See `arms/`.

## What we found with it

After half of a long task: go on in the same session, or start a new one? Three tasks on Sonnet 5.5, 12 runs each. Full report: [results/handoff-sonnet.txt](results/handoff-sonnet.txt).

| Second half with | Spoken decisions kept | Passed | Cost against going on |
|---|---|---|---|
| the same session | 47/48 | 10/12 | |
| the note of [shiftbook](https://github.com/cacawaca/shiftbook), written by a script | 48/48 | 12/12 | +4% (-11% to +21%), not decided |
| a structured note, written by the model | 48/48 | 10/12 | +24% (+2% to +49%) |
| the same in telegraph style | 48/48 | 12/12 | +25% (+5% to +51%) |
| only the project itself | 32/48 | 5/12 | -4% (-19% to +14%), not decided |

- What you said and nobody wrote down is lost without a note.
- A compressed language for notes saved nothing.
- With a warm cache and 55k tokens of conversation, a new session was not cheaper. With longer conversations it may be; that is not measured yet.

## Limits

- Three to eight tasks say something about these tasks. The report warns below five.
- Nearly all tasks are solved by the plain setup, so abbench finds "worse" more easily than "better".
- In the long tasks, decisions stand at the end of short messages. That suits notes that quote the user, such as shiftbook's, whose author also wrote this.
- Three of the four failures in the table's first and third row come from one check whose wording clashes with an earlier instruction.
- Agents run with a fixed list of allowed commands in temporary copies. It is not a sandbox. Test transcripts stay in `~/.claude/projects`, in folders with `projects-ab-` in the name.

<!-- family -->
## More tools

Small, no dependencies, one job each.

| | |
| :- | :- |
| **Saving tokens** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) |
| **Design** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Safety** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Code and agents** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Building AI apps** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Text and data** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

## License

MIT
