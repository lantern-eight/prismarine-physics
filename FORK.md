# This Fork

`lantern-eight/prismarine-physics` is a fork of
[PrismarineJS/prismarine-physics](https://github.com/PrismarineJS/prismarine-physics) kept for the
[Mindcraft-CE Fair-Play Integration Fork](https://github.com/lantern-eight/mindcraft-ce), a Minecraft AI
player for Java and Bedrock Edition. It carries work that isn't in an upstream release yet: Bedrock Edition
movement from Pix3lPirat3's draft pull request, other people's open pull requests, and our own fixes for
both editions. Mindcraft installs it from a tag of the `integration` branch.

It is built on upstream `master` at `1667e81`, not on the last release, 1.11.1. Master has eight commits
since that release, among them the 26.2 and 26.3 entries in every list of version features (#138, #158),
without which a 26.3 bot gets the wrong liquid gravity and can't climb vines by jumping. The `version` in
`package.json` stays upstream's, 1.11.1.

## Branches

| Branch | What it is |
|---|---|
| `master` | Upstream's `master`, exactly. Never committed to |
| `integration` | Upstream plus everything below, for both editions. Mindcraft pins its tags. Changes come in by merge only |
| `fix/<name>` | One fix of ours, cut from upstream `master`, offered upstream as a pull request |
| `bedrock-fix/<name>` | One fix of ours to Pix3lPirat3's Bedrock branch (`feat/bedrock-edition`, the head of #152), cut from it, offered to it |

## Changes on `integration`

| Change | From | Upstream | Edition | Leaves when |
|---|---|---|---|---|
| Upstream `master` past the 1.11.1 release: the 26.2 and 26.3 feature lists, fluids measured from the feet, sprint stopping after a collision, flight the server grants, a wider step-up probe | Upstream commits `a5353a9..1667e81`, not released | Merged upstream | both | A release after 1.11.1 |
| The engine runs on Bedrock data, with Bedrock's movement constants | @Pix3lPirat3's PR, merged at `e6181bf`; its branch was rewritten once (author email only, same files) and its new head `8ca39f8` is merged too | [#152](https://github.com/PrismarineJS/prismarine-physics/pull/152) open, draft | Bedrock | A release has #152 |
| 26.4 gets every movement rule 26.1 has (the lists name versions one by one, so a new version starts with none), and brittle ice is as slippery as ice | @NextdoorPsycho's PR, head `7903a28`. The two lists of ours it could not know, `climbableTrapdoor` and `sneakSinksInWater`, got 26.4 in the merge | [#174](https://github.com/PrismarineJS/prismarine-physics/pull/174) open | Java | A release has #174 |
| A test that 26.2 and 26.3 use the proportional liquid gravity | @DallasCarraher's PR, at `b928638` | [#145](https://github.com/PrismarineJS/prismarine-physics/pull/145) open. Its version-list change reached master through #138 and #158, so only its test is extra here | Java | #145 is merged or closed |
| Two block faces that touch count as touching when floating-point rounding leaves them a hair apart | @aibengineering's PR, at `2749535` | [#135](https://github.com/PrismarineJS/prismarine-physics/pull/135) open, draft | both | A release has #135 |
| A player who holds sneak in water sinks, as the game's client makes it (1.13 and later) | Our fix, `fix/sneak-sinks-in-water` | [#173](https://github.com/PrismarineJS/prismarine-physics/pull/173) open | Java | A release has #173 |
| On Bedrock a player climbs a ladder or a vine by jumping, not only by walking into a block | Our fix, `bedrock-fix/climb-by-jump` (first committed here as `f94991f`) | [Pix3lPirat3/prismarine-physics#1](https://github.com/Pix3lPirat3/prismarine-physics/pull/1) open | Bedrock | #152 has it, and is released |
| Before it moves, a Bedrock player up to a hundredth of a block into the side of a block is set back on its face | Our fix, `bedrock-fix/settle-out-of-sides` (first committed here as `aa9aade`, the same code) | [Pix3lPirat3/prismarine-physics#3](https://github.com/Pix3lPirat3/prismarine-physics/pull/3) open. Without it a bot left inside a ladder's plate walked through the plate instead of climbing, and wedged against the wall behind | Bedrock | #152 has it, and is released |
| On Bedrock a player walks and sprints on the ground at the speeds a Bedrock Dedicated Server steps it at | Our fix, `bedrock-fix/ground-speed` (first committed here as `dc75f1d`) | [Pix3lPirat3/prismarine-physics#2](https://github.com/Pix3lPirat3/prismarine-physics/pull/2) open | Bedrock | #152 has it, and is released |
| An open trapdoor above a ladder that faces the same way is climbed on 1.21 and later too, and the bamboo, pale oak and copper ones count | @Pix3lPirat3's PR, head `7efd049`. It took the place of our own `fix/climbable-trapdoors`, which was in `v1.11.1-int.1` and `-int.2`. `climbableTrapdoor` keeps 26.4, which the PR doesn't list yet | [#171](https://github.com/PrismarineJS/prismarine-physics/pull/171) open | Java | A release has #171 |
| The same before 1.13: the wooden trapdoor, plain `trapdoor` there, is climbed, and a closed one is not (`open` is the text `'false'` there, which our own fix took for open) | @Pix3lPirat3's PR, head `c9b7a72`. Bedrock's oak trapdoor is named `trapdoor` too, so the Bedrock fix below leans on it | [#170](https://github.com/PrismarineJS/prismarine-physics/pull/170) open | both | A release has #170 |
| Poplar's trapdoor (26.4) is one of them | Our fix, `fix/poplar-trapdoor`, cut from `integration`, since it needs both #171 and #174 | Not offered yet: it waits for those two | both | A release has #171 and 26.4's poplar trapdoor |
| A sneaking player is held at an edge by the shapes under it, not by whether the cell there has a block: over an open trapdoor, and over a carpet or a daylight detector more than a step down | Our fix, `fix/sneak-holds-at-open-shapes`. It is what 26.4's code does (`Player.maybeBackOffFromEdge`), and what a Bedrock Dedicated Server 1.26.71 does with the player when it steps it itself | [#175](https://github.com/PrismarineJS/prismarine-physics/pull/175) open | both | A release has #175 |
| On Bedrock an open trapdoor above a ladder is **not** climbed, whichever way it faces: stepped through on a Bedrock Dedicated Server with a second player watching | Our fix, `take/bedrock-ladders`. It takes back our own `bedrock-fix/trapdoor-above-ladder`, which had it climbed as on Java | [Pix3lPirat3/prismarine-physics#4](https://github.com/Pix3lPirat3/prismarine-physics/pull/4) offered what was wrong, and is closed | Bedrock | #152 doesn't climb it, which is right |
| On Bedrock a player climbs cave vines, with berries or without, and the nether vines, by Bedrock's names for them | Our fix, `bedrock-fix/climb-vines` (first committed here as `c0e511f`, the same code) | [Pix3lPirat3/prismarine-physics#5](https://github.com/Pix3lPirat3/prismarine-physics/pull/5) open | Bedrock | #152 has it, and is released |
| On Bedrock a player goes up a ladder or a vine at 0.2 blocks a tick and slides at 0.2, and at 0.15 on scaffolding, by the whole of it each tick, as the server steps it | Our fix, `bedrock-fix/ladder-speeds` | [Pix3lPirat3/prismarine-physics#6](https://github.com/Pix3lPirat3/prismarine-physics/pull/6) open | Bedrock | #152 has it, and is released |
| On Bedrock scaffolding holds up who stands on it, and one who sneaks climbs down through it | Our fix, `bedrock-fix/stand-on-scaffolding` | [Pix3lPirat3/prismarine-physics#7](https://github.com/Pix3lPirat3/prismarine-physics/pull/7) open | Bedrock | #152 has it, and is released |
| A sneaking player is still held at an edge while it has fallen less than a step (1.16.2 and later), and let go on its way up (1.20.5 and later) | Our fix, `fix/sneak-holds-just-off-edge` | [#176](https://github.com/PrismarineJS/prismarine-physics/pull/176) open | Java | A release has it |
| The sprint modifier a server sends since 1.21 (`minecraft:sprinting`) is taken out before the engine adds its own, so sprinting counts once | @Pix3lPirat3's PR, head `a5e8998`, taken by `take/sprint-modifier-once` | [#168](https://github.com/PrismarineJS/prismarine-physics/pull/168) open | Java | A release has #168 |
| Soul sand and honey slow a player, honey halves the jump, and slime slows who stands on it, on 1.21 and later too; the block is looked up as the game does it. Ours beside it: 26.4 in its list, and a player's movement efficiency (Soul Speed on soul sand) takes the slowing away | @Pix3lPirat3's PR, head `e7e2aa3`, taken by `take/block-speed-factor` | [#147](https://github.com/PrismarineJS/prismarine-physics/pull/147) open; the efficiency not offered yet | Java | A release has #147 and the efficiency |

## Releases

| Tag | Date | What changed |
|---|---|---|
| `v1.11.1-int.1` | 2026-12-21 | First tag of `integration`: `java-combined` (Java) and `bedrock-combined` (Bedrock) in one, plus the two trapdoor fixes that were in Mindcraft's patch |
| `v1.11.1-int.2` | 2026-12-21 | Minecraft 26.4 (#174): 26.4 gets every movement rule 26.1 has, and brittle ice is as slippery as ice. 26.4 is added to our own `climbableTrapdoor` and `sneakSinksInWater` lists in the merge |
| `v1.11.1-int.3` | 2026-12-22 | An open trapdoor over a ladder is climbed as the game does it, by #171 and #170 in place of our own fix (which took a closed one before 1.13 for open), 26.4's poplar one too; a sneaking player is held at an edge over an open trapdoor or a carpet; on Bedrock, cave vines with and without berries and the nether vines are climbed. The sneak and the trapdoors change Java too |
| `v1.11.1-int.4` | 2026-12-24 | On Bedrock, ladders, vines and scaffolding at the server's speeds, scaffolding stood on, and no climbing in an open trapdoor; on Java, a sneaking player that has just come off an edge is held. Nothing else |
| `v1.11.1-int.5` | 2026-12-24 | A sprint's modifier counts once when the server sends it too (#168). It matters with mineflayer `v4.39.0-int.12`, from which on the server's attribute is found. Nothing else |
| `v1.11.1-int.6` | 2026-12-24 | Soul sand, honey and slime slow a player on 1.21 and later (#147), less the player's movement efficiency. Nothing else |

## Working Here

- **Remotes:** `origin` is this fork, `upstream` is PrismarineJS/prismarine-physics, `pix` is
  Pix3lPirat3/prismarine-physics (the branch of #152, `feat/bedrock-edition`).
- **Upstream moved:** `git fetch upstream`, `git push origin upstream/master:master`, then merge `master` (or the
  new release tag) into `integration`. A row upstream has merged is marked "merged upstream" and taken out at the
  next tag.
- **A new fix:** branch `fix/<name>` from `upstream/master` with a test, then `git merge --no-ff fix/<name>` into
  `integration` and add its row here in the same merge. Offer it upstream once a Mindcraft release has it. A
  Bedrock fix goes on `bedrock-fix/<name>` from `pix/feat/bedrock-edition` and is offered to that branch.
- **Someone else's pull request:** `git fetch upstream pull/<n>/head:pr/<n>`, merge `pr/<n>` into `integration`,
  add a row naming the head commit taken. If the pull request moves on, merge its new head. If its branch is
  rewritten with the same files, as #152's was, merge the new head with `-s ours` after checking
  `git diff <old head> <new head>` is empty, so the fixes cut from it still merge.
- **Release:** tag the `integration` tip `v<package version>-int.<n>` (annotated, never moved; `<n>` starts at 1 for each upstream version and counts up), add a row
  under Releases, push the branch and the tag, then point Mindcraft's `package.json` at the tag.
- **Testing:** `npm install`, then `npm test` (`standard`, then mocha). All offline: the Bedrock tests read
  Bedrock data through prismarine-registry, and nothing needs a server. Nothing fails before any change of ours:
  71 pass on the old Java pin (`860b030`), 81 on the old Bedrock pin (`dc75f1d`), 152 on `v1.11.1-int.1`.
  With #174: 153, the brittle ice one only with 26.4's data (copy this project's fork of minecraft-data into
  `node_modules`). With #170 and #171 in place of our own trapdoor fix, the Bedrock vines and the sneak at an edge: 169. 178 at `v1.11.1-int.4`, 179 at `v1.11.1-int.5`, 194 at `v1.11.1-int.6`.
- **A new game version:** `lib/features.json` names versions one by one, so add the version to every list that
  has the one before it, the lists of our own fixes included (`test/features.test.js` fails for one left out).

The system across all the forks is described in Mindcraft's `docs/library-forks.md`.
