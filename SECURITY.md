# Security policy

## Supported versions

Inbox-to-Order is a demo application deployed from this repository. Only the latest commit of the
default branch (and the live demo at https://orders.asdat.dev, built from it) receives security
fixes. There are no versioned releases.

## Reporting a vulnerability

Please report privately through GitHub's private vulnerability reporting:
https://github.com/asdat/inbox-to-order/security/advisories/new

Do not open a public issue for a vulnerability. Include the affected file or endpoint, the steps or
a proof of concept (an `.eml` file, a PDF or a request is ideal), and what an attacker gains.

The live demo uses public demo logins and resets every night; please do not run load tests or
denial-of-service attempts against it, and do not try to spend its model budget.

## What to expect

- An acknowledgement within 5 working days.
- An assessment and, for a confirmed issue, a fix plan within 14 days.
- Credit in the fix commit or advisory, if you want it.

The threat model and severity rubric are in [.oss-scanner/threat_model.md](.oss-scanner/threat_model.md).
