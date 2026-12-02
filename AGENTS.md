# Development rules

Read docs/charter.md and docs/contract.md before changing public behavior. Use English for tracked project material. Verify the pinned upstream source before choosing a default, keyboard transition, geometry or timing. Record the source path and test conditions with each control.

Work on the branch and issue assigned in project/schedule.json. Keep local account records, captures containing private data and chat identifiers under the main checkout's ignored .project-local directory. Before dispatch, build or review, check the project quota gate. If paused, record a recoverable checkpoint and follow docs/quota.md. Coordinate system-wide keyboard and mouse use through the root and wrap foreground-dependent sequences with tools/with-desktop.ps1 as documented in docs/desktop-tests.md.

Run builds, comparison fixtures and CI checks on the development host. Add tests for the interactions a change can break. Preserve the current consumer import contract and keep development-only reference tools outside the shipped package. Cite any incorporated asset and include its license. Report untested environments explicitly.
