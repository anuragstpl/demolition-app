# Demolition Crew

A demolition puzzle game for Android and iOS. Each job is an old building on its own lot:
a corner shop, a car park, an office block, a tower. Plan the charges floor by floor in a
cut-away view, tap the columns to charge them (they fire in the order you place them), clear
the street and fire. Then watch it come down, and watch it again in slow motion.

The building is real physics: concrete columns, stiff floor plates and facade panels stacked
in a Rapier world. Every column is built for the floors it carries. Cut more than two thirds
of a floor's columns, evenly, and the rest give way together: the floors pancake straight
down, cracking as they land. Cut one side and it leans and falls that way, onto the
neighbours if they are close. A tall, narrow tower has to be felled backward into a long lot.

Three stars: bring it down, leave the neighbours untouched, keep the rubble inside the orange
line. Later jobs are taller, with the neighbours closer and no spare charge. Coins buy an
extra charge, blast mats (debris flies out less far) and a clean-up crew (more coins).

The rules live in the Rust core: jobs and their buildings, charges, stars, coins, upgrades and
progress. The same plan brings a building down the same way every time.

Free, with ads from Google AdMob: a banner on the home screens only (never during a job), an
optional video for one more charge or double coins, and an occasional full-screen ad between
jobs (never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and a
TypeScript interface drawn with three.js, with Rapier for the physics.

## Layout

| Path | What |
| --- | --- |
| `crates/demolition-core` | Jobs (grid, floors, lot, neighbours, charges), stars, coins, upgrades, progress (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/yard.ts` | The scene and physics: the building, the lot, neighbours, charges, crushing columns, cracking floors, dust, slow-motion replay |
| `src/screens.ts` | Title, a job (brief, floor-by-floor plan, firing, results), upgrades, jobs, settings |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/demolition-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
