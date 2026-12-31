# Open questions

## Open

### Should the failed v0.5.0 release be re-run?

- Asked: 2026-12-31 by bot-arena-upstream
- Context: the `v0.5.0` tag's release run timed out building the arm64 image, so npm, GHCR and the MCP registry have no 0.5.0 (npm has 0.4.0, which still has the Windows cross-drive `npx` bug). Options: re-run the failed jobs now (the QEMU crash may not repeat; 0.4.0 built two hours earlier), or fix the build first (queued on the ROADMAP) and release the 2026-12-29 fixes as 0.5.1. Recommendation: the second, since `main` has moved well past the tag.
- Answer:

## Answered
