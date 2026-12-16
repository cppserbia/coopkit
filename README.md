# coopkit

> Open-source toolkit for community event automation. Bring your events; the kit handles the busywork.

`coopkit` is a monorepo of small, composable packages and reusable GitHub Actions that automate the work of running a community meetup, user group, or conference. It treats **a Git repo of Markdown files as the source of truth for events** — no database, no SaaS lock-in — and layers automation on top of pull requests:

- **`@coopkit/meetup`** — create Meetup.com Draft events from a PR
- **`@coopkit/banners`** — generate event banners in every social media size from your own SVG templates
- **`@coopkit/core`** — the shared event type contract

Each package is consumable on its own. The reusable GitHub workflows under [`workflows/`](./workflows) wrap them into ready-to-call CI jobs.

## Why "coopkit"?

Cooperative — as in worker co-ops, platform co-ops, the cooperative movement. Building community tools is cooperative work. The toolkit ships under the MIT license; community organizers are welcome to fork, adapt, and contribute back.

## Usage

Each package has its own README. The fastest path for a new adopter is:

1. Drop a `coopkit.config.json` at the root of your events repo. Each package reads its own section of it.
2. Reference one of the [reusable workflows](./workflows) from your repo's `.github/workflows/`.
3. Open a PR that adds an event Markdown file with the expected frontmatter.

See [`packages/meetup/README.md`](./packages/meetup/README.md) for the Meetup setup and [`packages/banners/README.md`](./packages/banners/README.md) for banners.

### Event files

Each event is one Markdown file. The frontmatter holds the details, and the body is the description:

```markdown
---
title: Modern C++ Ranges in Practice
date: 2026-11-18T18:00:00Z
duration: PT2H
venues: ["Venue Name, City, cc"]
imageUrl: https://example.com/banner.jpg
---

# Modern C++ Ranges in Practice

The event description goes here.
```

You can add your own fields; coopkit ignores the ones it doesn't know. If your events live somewhere else, such as a YAML file or a CMS, convert them to a `NormalizedEvent` instead. See [`packages/core/README.md`](./packages/core/README.md).

## License

MIT
