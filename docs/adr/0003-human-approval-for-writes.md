# 0003. Writes only after human approval

Status: accepted · 2026-11-28

## Context

An agent that reads email can be fed instructions by whoever writes the email. If it can create orders or send email, a single bad message turns into a real-world action. The demo must make it obvious that this cannot happen.

## Decision

Tools have three levels: `read`, `propose` and `write`.

- The agent loop only receives `read` tools and `proposeDraftOrder`. `createOrder` and `sendReply` are not in its tool list at all, so the model cannot call them, even by name.
- A proposal becomes a draft, which deterministic rules (`validateDraft`) re-check and flag.
- Writes run only from the approval endpoint: a signed-in rep or admin of the same tenant asks for a single-use token bound to that draft (stored as a SHA-256 hash, 10-minute expiry), then confirms. The token is consumed atomically, and an edited draft invalidates it.
- Every gate step is written into the run trace.

## Consequences

- One extra click for the rep, which is the point: the human decides, the agent prepares.
- Blocking flags (unknown customer, unmatched line, missing price, invalid quantity) disable approval until fixed; warnings are listed in the approval dialog.
- The confirmation email is a draft; in the demo "send" records it and delivers nothing.
