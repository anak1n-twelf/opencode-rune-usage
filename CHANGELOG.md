# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Changed

- This repository now publishes **Go usage+** (`id = "go-usage"`): the session header chips, the side panel and the Settings usage report with its chart. The previous tree was a standalone copy of the built-in **View usage** dialog, which is a smaller plugin that still ships inside the app.
- Screenshots show that report and the header chips. The dialog images were removed because they pictured the other plugin.
- Token totals in the report stay compact counts. The chart mark snaps to the day under the pointer.

## 0.1.0 - 2026-12-02

### Added

- First publication of this repository, at the time a copy of the built-in Usage dialog. Superseded by the unreleased change above.
