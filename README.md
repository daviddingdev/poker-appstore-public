# Pocket Tells

A live-poker hand logger, home-game settle-up and practice trainer for iPhone, on the App Store since
November 2026. It has no server of its own and no account: hands, sessions, nights and notes stay on the
phone and leave only when the player exports a backup file.

_Public overview of a private project. Architecture only._

## The constraint that shaped it

A hand gets logged at the table, one-handed, in the seconds before the next deal. That rules out most of
the usual architecture:

- **No sign-in, no sync, no spinner.** Anything that can be slow at the table is removed rather than
  optimised.
- **No backend.** Not a cost decision: a latency and privacy one. There is nothing to be down, and no copy
  of anyone's results anywhere but their own phone. A test fails the build on any network primitive in the
  app's code beyond reading its own bundled files.
- **Capture in a shorthand, or in words.** Typing a hand as a short string beats tapping through card
  pickers; a guided view writes the same tokens with chips, and a hand told in plain words is a complete
  entry. Both views save identical hands for the same input, and the app reads every line back in
  sentences so the player sees what it understood.

## Surviving the platform's storage eviction

The hard problem in a no-server app is that the platform can delete your data. iOS evicts a web view's
localStorage under storage pressure, and a log that silently loses three months of hands corrupts the very
sample the player is reasoning about.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Healthy
  Healthy --> Healthy: save → working copy now, mirror slot (debounced)
  Healthy --> QuotaFull: working copy refuses a write
  QuotaFull --> QuotaFull: saves reach the mirror only (sentinel set)
  Healthy --> Evicted: <b>platform clears localStorage</b>
  Evicted --> Healthy: boot reads the newest whole mirror slot, restores
  QuotaFull --> Healthy: boot sees the sentinel, mirror wins, restores
  note right of Evicted
    the case the design assumes
    will happen, not the one it
    hopes to avoid
  end note
```

- **A synchronous working copy** (localStorage) keeps the app's reads instant and its code simple.
- **A native mirror** in the app's Documents folder holds the durable copy: not evictable, and included
  in the phone's own backups. Eviction stops being data loss and becomes a recoverable event at boot.
- **Two slots per key, written alternately**, each an envelope with a sequence number; the newest
  parseable one wins. A write that dies mid-file only ever damages the slot being written. That is
  atomicity without a rename, which on iOS fails when the destination exists.
- **Quota is an event, not an error.** A tiny sentinel that still fits when the real write does not marks
  the mirror as newer, and the next boot restores from it.
- **The mirror is a durability copy, never a sync channel.** Export is its own first-class path: a plain
  file the player owns, re-imported losslessly.

## The rest of the design

- **Five tabs, fixed.** Home (the hub, with one hard preflop spot a day), Log (capture), Table (settle-up,
  the nights ledger, the leaderboard), Study (Practice, Charts, Odds, Guides) and Progress (reports). Depth
  goes into pushed windows, never a sixth tab.
- **One purchase, no account.** A one-time Pro unlock through StoreKit 2 and a small native plugin; the
  entitlement never travels in a backup file. Locked content shows its headlines on the free tier, never
  the content itself, and never a dead control.
- **Practice is honest about where its answers come from**: an approximate push/fold solve and a heuristic
  after-the-flop engine calibrated by simulation, never presented with more confidence than that. Hands the
  player flagged come back and ask whether they would play them the same way, with no solver verdict: the
  value is the gap between cold judgement now and tilted judgement then.
- **Results are variance-honest.** A sample too small to tell from noise is labelled as such, and the
  splits (by stakes, by room, by day) matter more than the curve.
- **Eight languages**, machine-translated, built into the app at build time; nothing is translated on the
  phone.

## The code

Files in [`code/`](code/), copied verbatim. See [`code/README.md`](code/README.md).

## Stack

Vanilla JavaScript and CSS, no framework and no build step, wrapped for iOS with Capacitor and a few small
native plugins of its own (the purchase, the rating sheet, the app's link).
Twenty-one Node test suites run the app's scripts in a shimmed DOM, drive the storage layer against a fake
file system that evicts on command, and check every chart and odds figure against a brute-force count.

_Last updated December 2026._
