# idrive-apps

Tools and apps for the iDrive 7 head unit (MGU) of a BMW, installed from the
mgu Store. Versions and CHANGELOG rules: `CONTRIBUTING.md`.

## Faster-ida Store releases

Publish completed Faster-ida fixes through MGU Store on the `main` branch.
Commit the fix and the version-stamped Store packages to `main`. Update the
branch manifest and HTTPS catalog with the matching component versions and
dependencies. Regenerate both public migration feeds with `node store-packages/transfer.js`
and check them with `node store-packages/check.js --catalog`. Verify the branch packages and download the linked archives
from GitHub to check their published SHA-256 values. Report the released
versions and any outstanding in-car checks.

## Pull requests by AI agents

A pull request opened, or mostly written, by an AI agent says in its
description (`.github/pull_request_template.md` has the fields):

- **AI:** the product **and** the exact model name and version, for example
  "Claude Code, Claude Opus 5.5" or "Codex, GPT-6.1". "An AI agent", "an AI
  coding agent" or "AI-assisted" alone is not enough: name both. When several
  models worked on it, list each, with what it did if that helps.
- **Tested:** exactly how: which test suites ran and passed; whether it ran
  on a real car (which iDrive and firmware) or on a test unit; and what was
  not tested.
- **Human review:** whether a person reviewed it before it was opened.

A pull request without AI involvement says `AI: none`.

Every pull request that changes anything shown on screen (a page, screen,
dialog, tile, icon or text of the Store or an app) includes screenshots or a
screen recording of each changed screen, before and after, under
**Screenshots:**. A change to how something moves or reacts to input needs a
recording.
