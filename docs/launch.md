# Launch record

On 2026-12-02 the project selected Chrovelleaf as its English name and `chrovelleaf` as the GitHub repository name and intended crates.io package name.

| Name check before repository creation | Observation |
| --- | --- |
| [GitHub repository-name search](https://api.github.com/search/repositories?q=chrovelleaf+in:name) | HTTP 200, zero matches, search complete |
| [crates.io exact package lookup](https://crates.io/api/v1/crates/chrovelleaf) | HTTP 404 |
| Public search for the quoted name | No indexed results returned |

The name checks describe availability at launch. Publishing to crates.io is a later release step.

The local checkout uses Git with a `main` branch. GitHub CLI authenticated to the repository owner with repository and Projects privileges. The launch host has Windows Rust/Cargo 1.96.0 for x86_64 MSVC, Visual Studio 2022 MSVC 14.44, Windows SDK 10.0.26100.0, Node 24.19.0, npm 11.17.0 and Git 2.54.0.

Fedora Linux 44 runs under WSL2 with WSLg 1.0.73, Rust/Cargo 1.96.0 and GCC 16.0.1. Both the Wayland and X11 sockets were present. Several Linux graphics development packages still require provisioning. These observations establish preflight conditions only.

The signed-in Codex client and the installed app-server can both read account-shared quota windows. The root owns the live monitor, notification delivery, deduplication and pause/recovery validation.

| Launch assistance | Selected model | Reasoning effort |
| --- | --- | --- |
| Name checks | gpt-6.1-sol | medium |
| App-server quota checks | gpt-6.1-sol | medium |
| OS and toolchain inventory | gpt-6.1-terra | medium |
