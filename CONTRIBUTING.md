# Contributing to PoE2 Nexus

Thank you for helping make **PoE2 Nexus** faster, cleaner, and more useful for every Path of Exile 2 player!

## Ways to Contribute
- **Report bugs** via [GitHub Issues](https://github.com/Egoshix13/poe2-nexus/issues/new?template=bug_report.yml) (use *Settings → Copy Diagnostics* to include clean version & environment details).
- **Suggest features** or discuss ideas on our [Discord server](https://discord.gg/SF8yBt2559).
- **Add translations** (EN / FR UI improvements, or additional Trade2 / PoB2 regional stat aliases beyond the 7 shipped locales).
- **Submit Pull Requests** for bug fixes, performance improvements, or UI polish.

## Development Setup

```bash
git clone https://github.com/Egoshix13/poe2-nexus.git
cd poe2-nexus
npm ci
npm run tauri:dev
```

## Before Opening a Pull Request

Please verify all CI checks pass locally:

```bash
npm run check
cd apps/worker && npx wrangler deploy --dry-run && cd ../..
cd apps/desktop/src-tauri && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cd ../../..
npm audit --omit=dev
```

## Hard Rules
1. **GGG Third-Party Policy compliance is non-negotiable:** No memory reading, no game-file modification, no multi-action gameplay macros.
2. **Zero secrets in git:** Never commit API keys, OAuth client secrets, or Discord webhook URLs.
3. **Keep the app tiny & fast:** Avoid heavy runtime dependencies that bloat the ~5.5 MB Rust/Tauri bundle.
