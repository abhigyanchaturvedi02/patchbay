# Patchbay

**Plug blocks together to turn messy text into something useful. No code, and no AI key unless you want one.**

Meeting notes into a task list. A long article into three key sentences. Two lists of emails into "who hasn't replied yet". Each is a handful of blocks joined by cables, and the result updates as you type.

[**Open Patchbay**](https://abhigyanchaturvedi02.github.io/patchbay/)

![Meeting notes flowing through blocks into a task list](docs/screenshot.png)

## The blocks

| | |
| --- | --- |
| **Start** | Text |
| **Take apart** | Split, Keep, Find (money, dates, emails, links or a pattern), Key sentences |
| **Reshape** | Rewrite, Tidy, Tally, Add up, Merge |
| **Finish** | Join, or ask Claude |

Every cable carries a list of text items, so any block can follow any other.

## Most of it isn't AI, on purpose

Finding every amount in a page of notes is a job for a pattern, not a language model. It's instant, free and gives the same answer each time. So most blocks are ordinary code that runs in your browser:

- **Key sentences** uses TextRank: sentences vote for the ones they share words with, and well-supported sentences get a stronger vote.
- **Find** understands `₹2.5 lakh`, `14 January` and `2027-02-03`. **Add up** knows lakh and crore.

When a job does need judgement, the **Claude** block takes your own API key. It never runs by itself, only when you select **Ask Claude**. Answers are remembered until the block or its input changes, so editing something else costs nothing. The key is kept in memory until the tab closes and is sent only to Anthropic.

The Claude request is covered by tests with a stand-in API. It has not been run against the live API from this repository.

## How it runs

- Blocks are sorted so each runs after everything it depends on. A cable that would make a loop is refused.
- Each result is remembered by the block's settings and inputs, so a change reruns only what follows it.
- An error stops at the block that caused it. The rest of the workflow keeps going.
- Workflows from links or storage are checked for damage and loops before they open.

## Using it without a mouse

Every cable can also be set from a list in the side panel. Blocks can be reached with Tab, moved with the arrow keys and removed with Delete. On a phone the canvas becomes a list of steps in running order.

## Architecture

```
src/
  blocks.ts         what each block does (pure functions)
  graph.ts          ordering, caching, the Claude request, checking saved files
  patchbay.test.ts  16 tests, including every built-in example
  Canvas.tsx        the canvas: pan, zoom, drag, cables
  App.tsx           side panel, undo, sharing
```

React, TypeScript (strict) and Vite. The canvas is written by hand, with no graph library.

## Run it

```bash
npm install
npm run dev
npm run check    # lint, tests, type check and production build
```

## Licence

MIT
