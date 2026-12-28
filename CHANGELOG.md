# Changelog

## [0.33.0](https://github.com/nicknisi/fleet/compare/v0.32.1...v0.33.0) (2026-12-28)


### Features

* rewrite fleet in Blood with Antigravity CLI discovery and OpenCode/Codex question fixes ([ed0944d](https://github.com/nicknisi/fleet/commit/ed0944de033a4cb7214c58d79786fc023eb322fc))

## [0.32.1](https://github.com/nicknisi/fleet/compare/v0.32.0...v0.32.1) (2026-11-23)


### Bug Fixes

* force UTF-8 control client so the sidebar finds agents without LANG ([#114](https://github.com/nicknisi/fleet/issues/114)) ([df0047f](https://github.com/nicknisi/fleet/commit/df0047fe5b398a81655e106621bbb342f8b3123a))
* keep Claude question reviews answerable ([#113](https://github.com/nicknisi/fleet/issues/113)) ([2753aca](https://github.com/nicknisi/fleet/commit/2753aca3928f1ad536473f7b723380302acbcf9a))

## [0.32.0](https://github.com/nicknisi/fleet/compare/v0.31.1...v0.32.0) (2026-11-18)


### Features

* **pi:** report pi dialogs, notify like fleet_notify, and keep working fresh ([#111](https://github.com/nicknisi/fleet/issues/111)) ([2b3ed38](https://github.com/nicknisi/fleet/commit/2b3ed38edcb8cb3069d3febeb47ccda63d93ae8b))

## [0.31.1](https://github.com/nicknisi/fleet/compare/v0.31.0...v0.31.1) (2026-11-16)


### Bug Fixes

* diagnose native discovery without requiring Claude hooks ([#108](https://github.com/nicknisi/fleet/issues/108)) ([40b3704](https://github.com/nicknisi/fleet/commit/40b3704979cac5361f163e36a027f7c723ae2823))
* dispatch complete mouse report batches ([#107](https://github.com/nicknisi/fleet/issues/107)) ([262de8b](https://github.com/nicknisi/fleet/commit/262de8b45c609c294d64d1c3bf45f1264a15650c))
* reject hooks from previous tmux pane owners ([#106](https://github.com/nicknisi/fleet/issues/106)) ([8b35dc5](https://github.com/nicknisi/fleet/commit/8b35dc5e7ba03139f7ad968c66ab9962ab21c9d7))

## [0.31.0](https://github.com/nicknisi/fleet/compare/v0.30.0...v0.31.0) (2026-11-09)


### Features

* set [@fleet](https://github.com/fleet)_busy on windows with a working agent ([#103](https://github.com/nicknisi/fleet/issues/103)) ([ab10221](https://github.com/nicknisi/fleet/commit/ab102212ed4da54c3c1addffc7fe81561a00b978))

## [0.30.0](https://github.com/nicknisi/fleet/compare/v0.29.0...v0.30.0) (2026-11-05)


### Features

* show split-pane glyph for agents sharing a tmux window ([#101](https://github.com/nicknisi/fleet/issues/101)) ([27a5008](https://github.com/nicknisi/fleet/commit/27a5008027d8b6fb099b0907a4291325c7207ec1))

## [0.29.0](https://github.com/nicknisi/fleet/compare/v0.28.1...v0.29.0) (2026-11-05)


### Features

* Rex-style compact sidebar list ([#99](https://github.com/nicknisi/fleet/issues/99)) ([d86bb2f](https://github.com/nicknisi/fleet/commit/d86bb2f7d6a72073d42e8a9c62548683193a22c2))

## [0.28.1](https://github.com/nicknisi/fleet/compare/v0.28.0...v0.28.1) (2026-10-16)


### Bug Fixes

* recognize Codex 0.162 async question footer ([#97](https://github.com/nicknisi/fleet/issues/97)) ([419c6f3](https://github.com/nicknisi/fleet/commit/419c6f36d725dc18520e022a3eece5b527df2153))

## [0.28.0](https://github.com/nicknisi/fleet/compare/v0.27.0...v0.28.0) (2026-10-01)


### Features

* answer Claude and Codex questions in place from S ([#93](https://github.com/nicknisi/fleet/issues/93)) ([9d09681](https://github.com/nicknisi/fleet/commit/9d096814dbe4adb50911ddaef837298827760890))


### Bug Fixes

* detect current Claude Code and Codex states, and honour --preview flags ([#95](https://github.com/nicknisi/fleet/issues/95)) ([90c5de6](https://github.com/nicknisi/fleet/commit/90c5de64b9b71c6958371ec2fd2023d2d7b77bd0))
* keep the passthrough caret in view and steady ([#94](https://github.com/nicknisi/fleet/issues/94)) ([107a5dd](https://github.com/nicknisi/fleet/commit/107a5dd4f2de8b201a16774002d93eaa93a1f536))

## [0.27.0](https://github.com/nicknisi/fleet/compare/v0.26.0...v0.27.0) (2026-09-20)


### Features

* add persistent sidebar with safer, faster interactions ([#91](https://github.com/nicknisi/fleet/issues/91)) ([a27aa92](https://github.com/nicknisi/fleet/commit/a27aa9298bcc2d9c58a8a8e5a35de0a82215b3ac))


### Bug Fixes

* submit prompts with bracketed paste ([#90](https://github.com/nicknisi/fleet/issues/90)) ([f8b8f62](https://github.com/nicknisi/fleet/commit/f8b8f629755daf0e263c44788625468a4d2901a9))

## [0.26.0](https://github.com/nicknisi/fleet/compare/v0.25.0...v0.26.0) (2026-09-15)


### Features

* live passthrough preview (typing caret + faster refresh) and divider affordance ([#84](https://github.com/nicknisi/fleet/issues/84)) ([d92a347](https://github.com/nicknisi/fleet/commit/d92a3472ccca2a14ec71d5ce3dfded2efb7dd914))
* support custom tmux status-bar layouts ([#87](https://github.com/nicknisi/fleet/issues/87)) ([6e1c256](https://github.com/nicknisi/fleet/commit/6e1c2565821611416d789f086bb0500b9089d42d))


### Bug Fixes

* preserve raw passthrough key sequences ([#86](https://github.com/nicknisi/fleet/issues/86)) ([eb7a2eb](https://github.com/nicknisi/fleet/commit/eb7a2eb36f770422a1efc2eb88bcaabc79032abb))


### Performance Improvements

* reduce statusline cache and tmux refresh overhead ([#88](https://github.com/nicknisi/fleet/issues/88)) ([4d976ac](https://github.com/nicknisi/fleet/commit/4d976ac4b32f1ff171a18b6b00fd4d2a6f89203b))

## [0.25.0](https://github.com/nicknisi/fleet/compare/v0.24.0...v0.25.0) (2026-08-27)


### Features

* show project dirname in card meta line ([#82](https://github.com/nicknisi/fleet/issues/82)) ([fc370fc](https://github.com/nicknisi/fleet/commit/fc370fc599ef2aec29598a1b984797ef5ce9047d))

## [0.24.0](https://github.com/nicknisi/fleet/compare/v0.23.0...v0.24.0) (2026-08-27)


### Features

* color statusline chip labels by agent state ([#80](https://github.com/nicknisi/fleet/issues/80)) ([3bfef71](https://github.com/nicknisi/fleet/commit/3bfef713c4751135491eba90456da4b452b1a6c6))

## [0.23.0](https://github.com/nicknisi/fleet/compare/v0.22.4...v0.23.0) (2026-08-27)


### Features

* prefer agent session names over window names for row identity ([#78](https://github.com/nicknisi/fleet/issues/78)) ([6523cb7](https://github.com/nicknisi/fleet/commit/6523cb7146ae3e7746d63a5da6a5be50645bba60))

## [0.22.4](https://github.com/nicknisi/fleet/compare/v0.22.3...v0.22.4) (2026-08-23)


### Performance Improvements

* cut blocking tmux spawns and file reads on the TUI hot path ([#73](https://github.com/nicknisi/fleet/issues/73)) ([5fc7a55](https://github.com/nicknisi/fleet/commit/5fc7a55b58073ef0f81451abd2bbbfb23029b59a))
* make the TUI tick paths non-blocking under load ([#75](https://github.com/nicknisi/fleet/issues/75)) ([329bfc0](https://github.com/nicknisi/fleet/commit/329bfc0e5847baac25212404d44633175a8a020c))

## [0.22.3](https://github.com/nicknisi/fleet/compare/v0.22.2...v0.22.3) (2026-08-23)


### Bug Fixes

* stay silent when the statusline inject runs on tmux conf reloads ([#71](https://github.com/nicknisi/fleet/issues/71)) ([6cc2e44](https://github.com/nicknisi/fleet/commit/6cc2e44661fbcadb197dba9894658bf28d049e25))

## [0.22.2](https://github.com/nicknisi/fleet/compare/v0.22.1...v0.22.2) (2026-08-21)


### Bug Fixes

* **release:** publish Linux ARM64 binaries ([#68](https://github.com/nicknisi/fleet/issues/68)) ([3e6ba79](https://github.com/nicknisi/fleet/commit/3e6ba79f9089ae629adaa16eaebf638fc2aea72b))
* **release:** update Homebrew for Linux ARM64 ([#70](https://github.com/nicknisi/fleet/issues/70)) ([baa85b0](https://github.com/nicknisi/fleet/commit/baa85b098c15e904ca02adacdf987b7e8ab73f66))

## [0.22.1](https://github.com/nicknisi/fleet/compare/v0.22.0...v0.22.1) (2026-08-12)


### Bug Fixes

* remove workmux-specific coupling ([#66](https://github.com/nicknisi/fleet/issues/66)) ([d1d14e2](https://github.com/nicknisi/fleet/commit/d1d14e2063fb8cfb9d2f99555a95b4d4f5a0f842))

## [0.22.0](https://github.com/nicknisi/fleet/compare/v0.21.0...v0.22.0) (2026-08-12)


### Features

* add read-only worktree context ([#63](https://github.com/nicknisi/fleet/issues/63)) ([e5fe643](https://github.com/nicknisi/fleet/commit/e5fe643b686c0e82309870aa66e3ee1e46a65209))
* add versioned observability API ([#61](https://github.com/nicknisi/fleet/issues/61)) ([4b5f818](https://github.com/nicknisi/fleet/commit/4b5f818a909891b48dc53fccf896b67e3c6941a4))
* deepen detection provenance ([#62](https://github.com/nicknisi/fleet/issues/62)) ([a825aa9](https://github.com/nicknisi/fleet/commit/a825aa939b7dc5e46fffcb222715f2286a6ee28b))
* harden fleet observability foundation ([#60](https://github.com/nicknisi/fleet/issues/60)) ([91bfdfa](https://github.com/nicknisi/fleet/commit/91bfdfad33ea4ea4649dcd86cc1e3c4dfcf2ce76))

## [0.21.0](https://github.com/nicknisi/fleet/compare/v0.20.1...v0.21.0) (2026-08-11)


### Features

* control-mode tmux IPC, click-to-jump notifications, and detection hardening ([#58](https://github.com/nicknisi/fleet/issues/58)) ([cfff194](https://github.com/nicknisi/fleet/commit/cfff19499a504e6d1a0351d90000867ee6ecd5b5))

## [0.20.1](https://github.com/nicknisi/fleet/compare/v0.20.0...v0.20.1) (2026-08-04)


### Bug Fixes

* send agent-aware keys when approving/denying permission prompts ([#55](https://github.com/nicknisi/fleet/issues/55)) ([1c81e80](https://github.com/nicknisi/fleet/commit/1c81e80400246f2074def004082be8451df5b922)), closes [#40](https://github.com/nicknisi/fleet/issues/40)

## [0.20.0](https://github.com/nicknisi/fleet/compare/v0.19.1...v0.20.0) (2026-08-04)


### Features

* support custom state palettes ([#53](https://github.com/nicknisi/fleet/issues/53)) ([8b35990](https://github.com/nicknisi/fleet/commit/8b35990eb463485474f573e5b37b257c35bfe4d4))

## [0.19.1](https://github.com/nicknisi/fleet/compare/v0.19.0...v0.19.1) (2026-08-04)


### Bug Fixes

* detect shimmed pi question tools ([#50](https://github.com/nicknisi/fleet/issues/50)) ([4a7ab9a](https://github.com/nicknisi/fleet/commit/4a7ab9a984ab7f590785fce4a75a07dec34fb5e0))
* mask fleet sidebar window renames ([#51](https://github.com/nicknisi/fleet/issues/51)) ([386427d](https://github.com/nicknisi/fleet/commit/386427d96dd758568665708b5e82af31eae8db7a))

## [0.19.0](https://github.com/nicknisi/fleet/compare/v0.18.2...v0.19.0) (2026-08-03)


### Features

* track pi questions and install as a package ([#48](https://github.com/nicknisi/fleet/issues/48)) ([8a81f62](https://github.com/nicknisi/fleet/commit/8a81f62ae5155df856737642ec34d86abd7ae06f))

## [0.18.2](https://github.com/nicknisi/fleet/compare/v0.18.1...v0.18.2) (2026-07-28)


### Bug Fixes

* toggle the sidebar on prefix+f, and quiet a repeated statusline inject ([#46](https://github.com/nicknisi/fleet/issues/46)) ([488e036](https://github.com/nicknisi/fleet/commit/488e036da32a006054c1e3f0e2cf3b75c32d366a))

## [0.18.1](https://github.com/nicknisi/fleet/compare/v0.18.0...v0.18.1) (2026-07-25)


### Bug Fixes

* pad the ☰ button's left side so it clears the terminal edge ([4bd7d2e](https://github.com/nicknisi/fleet/commit/4bd7d2e9dcf3a9c0006ea447f2cd974c0c4c617c))

## [0.18.0](https://github.com/nicknisi/fleet/compare/v0.17.0...v0.18.0) (2026-07-25)


### Features

* shrink the status-line button to a bare ☰ with a leading gutter ([08ce36a](https://github.com/nicknisi/fleet/commit/08ce36a5be2ef9f9f19402be2d049810a120403b))


### Bug Fixes

* drop the divider after the ☰ button and move its space to the right ([#44](https://github.com/nicknisi/fleet/issues/44)) ([1370869](https://github.com/nicknisi/fleet/commit/13708699c73cf07c39659b2788dce3d698a55e96))

## [0.17.0](https://github.com/nicknisi/fleet/compare/v0.16.1...v0.17.0) (2026-07-25)


### Features

* ☰ fleet button on the status line toggles the sidebar ([#41](https://github.com/nicknisi/fleet/issues/41))  ([f68e15c](https://github.com/nicknisi/fleet/commit/f68e15c1e5f5d4573fe3469247941d6eed02ec84))

## [0.16.1](https://github.com/nicknisi/fleet/compare/v0.16.0...v0.16.1) (2026-07-21)


### Bug Fixes

* bug sweep + simplification pass across the codebase ([#38](https://github.com/nicknisi/fleet/issues/38)) ([96a531e](https://github.com/nicknisi/fleet/commit/96a531e65f3e737afd05ac5ff77e16305611e661))

## [0.16.0](https://github.com/nicknisi/fleet/compare/v0.15.1...v0.16.0) (2026-07-21)


### Features

* full scrape-tier state for hook-less agents — title rules, opencode manifest, scrape-derived ready ([#36](https://github.com/nicknisi/fleet/issues/36)) ([62e5620](https://github.com/nicknisi/fleet/commit/62e5620bdbe3b45a4fce053aea50008e424121e7))

## [0.15.1](https://github.com/nicknisi/fleet/compare/v0.15.0...v0.15.1) (2026-07-08)


### Bug Fixes

* honest sidebar labels and a stable preview divider ([#33](https://github.com/nicknisi/fleet/issues/33)) ([af08231](https://github.com/nicknisi/fleet/commit/af08231ba8ded63e14c04e8cbdf2d64d6d0ff169))
* survive brew upgrade and detect status without hooks ([#34](https://github.com/nicknisi/fleet/issues/34)) ([053c916](https://github.com/nicknisi/fleet/commit/053c91600449c429d255efb487d1cc8541eb83ea))

## [0.15.0](https://github.com/nicknisi/fleet/compare/v0.14.0...v0.15.0) (2026-07-06)


### Features

* advertise fleet via OSC 2 pane title for title-aware window naming ([#31](https://github.com/nicknisi/fleet/issues/31)) ([2bc261e](https://github.com/nicknisi/fleet/commit/2bc261e5e66f04cb878e35b95f170c706bc58780))

## [0.14.0](https://github.com/nicknisi/fleet/compare/v0.13.0...v0.14.0) (2026-07-06)


### Features

* harness-agnostic awareness — spinner-glyph detection, hook-less discovery, silent notifications ([#29](https://github.com/nicknisi/fleet/issues/29)) ([c6b3c08](https://github.com/nicknisi/fleet/commit/c6b3c082f41e62042f2035aa4b4c20cbf4387523))

## [0.13.0](https://github.com/nicknisi/fleet/compare/v0.12.0...v0.13.0) (2026-07-05)


### Features

* double-click a sidebar row to jump to that agent ([#27](https://github.com/nicknisi/fleet/issues/27)) ([8fca9df](https://github.com/nicknisi/fleet/commit/8fca9df0352208698f0f200652db8662592e2b1d))

## [0.12.0](https://github.com/nicknisi/fleet/compare/v0.11.0...v0.12.0) (2026-07-04)


### Features

* agent-awareness polish — explain, detection manifests, Codex, wait, window rollup, labels/rename ([#25](https://github.com/nicknisi/fleet/issues/25)) ([3e6cd36](https://github.com/nicknisi/fleet/commit/3e6cd365ba458a156eb359e7b80b9040aee91106))

## [0.11.0](https://github.com/nicknisi/fleet/compare/v0.10.1...v0.11.0) (2026-07-03)


### Features

* make fleet sidebar span the full window height ([#23](https://github.com/nicknisi/fleet/issues/23)) ([c1e7988](https://github.com/nicknisi/fleet/commit/c1e79887d0ae9c69f022751a6e289a693a311865))

## [0.10.1](https://github.com/nicknisi/fleet/compare/v0.10.0...v0.10.1) (2026-07-03)


### Bug Fixes

* replace dangling marketplace symlink on install ([#21](https://github.com/nicknisi/fleet/issues/21)) ([c476d55](https://github.com/nicknisi/fleet/commit/c476d55c7de7c250c477aa454fd644f08e12629b))

## [0.10.0](https://github.com/nicknisi/fleet/compare/v0.9.0...v0.10.0) (2026-07-03)


### Features

* adaptive theming, responsive sidebar layout, and UI polish ([#19](https://github.com/nicknisi/fleet/issues/19)) ([9f513aa](https://github.com/nicknisi/fleet/commit/9f513aa51a6f62edb9b930e800bac701428714b9))

## [0.9.0](https://github.com/nicknisi/fleet/compare/v0.8.0...v0.9.0) (2026-06-23)


### Features

* clear an agent's notification when you focus its pane ([#17](https://github.com/nicknisi/fleet/issues/17)) ([e0974e0](https://github.com/nicknisi/fleet/commit/e0974e08f50926e01dc63652dfa7e24285d559e1))


### Bug Fixes

* make tmux status line legible on light terminal themes ([#15](https://github.com/nicknisi/fleet/issues/15)) ([4273536](https://github.com/nicknisi/fleet/commit/42735361c8cb694c0c7cd77b905087eeaa51c836))

## [0.8.0](https://github.com/nicknisi/fleet/compare/v0.7.0...v0.8.0) (2026-06-10)


### Features

* group dashboard rows by session and label agents by window ([#13](https://github.com/nicknisi/fleet/issues/13)) ([b404541](https://github.com/nicknisi/fleet/commit/b40454116adff5f00761de8af938cffb2cd9ebdf))

## [0.7.0](https://github.com/nicknisi/fleet/compare/v0.6.1...v0.7.0) (2026-06-10)


### Features

* show tmux window in agent names ([#11](https://github.com/nicknisi/fleet/issues/11)) ([03f9df6](https://github.com/nicknisi/fleet/commit/03f9df6ecc1af8794f1904769b3918bb9a76c307))

## [0.6.1](https://github.com/nicknisi/fleet/compare/v0.6.0...v0.6.1) (2026-06-10)


### Bug Fixes

* ship plugin hooks in homebrew package and fail loudly on hookless install ([#9](https://github.com/nicknisi/fleet/issues/9)) ([48458eb](https://github.com/nicknisi/fleet/commit/48458eb65a7cac03ba41b052230491ddd5f201ed))

## [0.6.0](https://github.com/nicknisi/fleet/compare/v0.5.1...v0.6.0) (2026-06-09)


### Features

* clear/mark-read statusline notifications ([#7](https://github.com/nicknisi/fleet/issues/7)) ([ea0aab7](https://github.com/nicknisi/fleet/commit/ea0aab783a096cca1d45e86c90168c1e86bdc677))

## [0.5.1](https://github.com/nicknisi/fleet/compare/v0.5.0...v0.5.1) (2026-05-29)


### Bug Fixes

* seal preview pane ANSI so diff backgrounds don't bleed into list ([040bdc4](https://github.com/nicknisi/fleet/commit/040bdc4a00ea6e6d55b46607e751f18399104fb0))

## [0.5.0](https://github.com/nicknisi/fleet/compare/v0.4.0...v0.5.0) (2026-05-28)


### Features

* acknowledge ready agents on statusline click too ([fda4715](https://github.com/nicknisi/fleet/commit/fda47154bd829a18ce4600d645cbc9472a76b804))
* honest ready/asking states ([9725fff](https://github.com/nicknisi/fleet/commit/9725fff1fc028469e9e78190a9b08f522b2bfea8))
* kill sessions from the dashboard with x ([7eb2641](https://github.com/nicknisi/fleet/commit/7eb26417fe8a6d780d9f6c6e7e598c34b0b952a0))
* ready is a green dot and shows in the statusline ([b3d8ffa](https://github.com/nicknisi/fleet/commit/b3d8ffa06f827e0e958f39af3c50ae0b65eea8d5))
* sort working above ready in the dashboard ([de924d7](https://github.com/nicknisi/fleet/commit/de924d72cdec1c8a7ecbeae1d9dec1daecadc954))
* switching to a ready agent acknowledges it ([baefdaf](https://github.com/nicknisi/fleet/commit/baefdaf7c990e78e6e9a6644a95557e43fbf4868))


### Bug Fixes

* acknowledgement actually clears agents (anchor on status file) ([95501c0](https://github.com/nicknisi/fleet/commit/95501c0c2ea83b342a6942b115289ab4147da285))
* ready state never auto-decays to idle ([e65f192](https://github.com/nicknisi/fleet/commit/e65f192f27574abcc4109500640592ab536f923c))
* stop the scraper from demoting DONE to IDLE ([ef346b4](https://github.com/nicknisi/fleet/commit/ef346b45c699d985f3c535071035fa7ceda2246c))

## [0.4.0](https://github.com/nicknisi/fleet/compare/v0.3.0...v0.4.0) (2026-05-28)


### Features

* add fleet status --statusline for multi-agent tmux row ([93df94a](https://github.com/nicknisi/fleet/commit/93df94a2ac02df992d7386a235908d771e8bd304))
* add fleet statusline --inject/--remove ([4ae5568](https://github.com/nicknisi/fleet/commit/4ae556873af99f6abcf99f7a656125fa0b20fe9a))
* add whimsy to --help with rainbow logo, quips, and state legend ([db4e795](https://github.com/nicknisi/fleet/commit/db4e7952d47136a6c1535745843c4b7287e9803b))
* draggable split divider between session list and preview ([c9ce7fe](https://github.com/nicknisi/fleet/commit/c9ce7fec68b52337c6f4abb2f6c51d209f4e9490))
* make fleet statusline entries clickable in tmux ([6764dda](https://github.com/nicknisi/fleet/commit/6764ddaff1c699f531b631818eaf1c10b481654d))
* manage tmux.conf integration during fleet install/uninstall ([afec36f](https://github.com/nicknisi/fleet/commit/afec36fdcb069534ba861e810307fb911118c54e))
* show Claude session name in detail column ([74c376c](https://github.com/nicknisi/fleet/commit/74c376cafabff0523c443b309f150e1faa26f690))
* status line shows only PERMIT and QUESTION ([38ddce0](https://github.com/nicknisi/fleet/commit/38ddce028c280e329e08cfc0285a7b03943762eb))
* wire layer 3 pane scraping into refresh loop ([6821ae0](https://github.com/nicknisi/fleet/commit/6821ae08c37c79e8dd43e4303e0c9c6005675242))


### Bug Fixes

* decay stale PERMIT/QUESTION states after 10 minutes ([ff6b313](https://github.com/nicknisi/fleet/commit/ff6b313450c05d6040e57b135ad5ae2efc9c7e55))
* distinguish permit/question/done states in hooks and engine ([b64400b](https://github.com/nicknisi/fleet/commit/b64400b1b5612359588e5fa07cfd52b6d8eb1b6e))
* notification hook read wrong field, never wrote permit/question/done ([2b02856](https://github.com/nicknisi/fleet/commit/2b02856afcb1179df065fd98a460d66b6cb781ac))
* plugin symlink pointed to / in compiled binary, drag mode unused ([e58720a](https://github.com/nicknisi/fleet/commit/e58720ac9d0f534b4620bb4eb55e77a5411e04eb))
* preserve default window-click behavior on top status row ([451d83f](https://github.com/nicknisi/fleet/commit/451d83f37cfe9f3e9fbed2c8cfa7d414c0c9e2f1))
* scraper IDLE no longer overrides live BUSY; detect Claude's spinner ([004ba09](https://github.com/nicknisi/fleet/commit/004ba09b8289abe4c872672ae392f5e10de1e684))
* scraper overrides all stale states, not just PERMIT ([424b574](https://github.com/nicknisi/fleet/commit/424b57426386c3cdcc5f5c4b8b808c95bb1a4250))
* scraper returns IDLE for prompt, QUESTION for AskUserQuestion ([af2f416](https://github.com/nicknisi/fleet/commit/af2f416d48ec4c2bdb30610389bf20358043fd7a))
* use MouseDown1Status instead of invalid Status key name ([7117a7f](https://github.com/nicknisi/fleet/commit/7117a7f634f8a24413b7af5c9e95fcb4e5a44621))
* verify pane state on switch instead of using timeouts ([12ceac1](https://github.com/nicknisi/fleet/commit/12ceac1d55623906da63ecd128c439ca11eee6d1))

## [0.3.0](https://github.com/nicknisi/fleet/compare/v0.2.0...v0.3.0) (2026-05-28)


### Features

* add passthrough mode and quick actions to preview pane ([9eea934](https://github.com/nicknisi/fleet/commit/9eea9343849e8ac7d0dd49db0db3700f69109542))

## [0.2.0](https://github.com/nicknisi/fleet/compare/v0.1.0...v0.2.0) (2026-05-27)


### Features

* add agent config with legacy backward compatibility ([4e33867](https://github.com/nicknisi/fleet/commit/4e3386710db65893d7c9c8493d78725851d4281d))
* add Claude Code hook scripts and plugin manifest ([688d5a9](https://github.com/nicknisi/fleet/commit/688d5a9a4133af7c1b57a96aa4a53524406a4a32))
* add CLI commands (status, next, send, install, doctor, reconcile) ([d402903](https://github.com/nicknisi/fleet/commit/d402903596a1a1bfee4f14721f3ad3e0c34de5d2))
* add entry point with CLI dispatch and TUI launch ([f6923df](https://github.com/nicknisi/fleet/commit/f6923dfccb8bb5b368e506f4b14cb49074f47bbe))
* add hook status file reader with file watcher ([39e6aae](https://github.com/nicknisi/fleet/commit/39e6aaeae5d8107fc4b3220a30efd2824d3637cf))
* add icon legend to footer ([fdf6f7b](https://github.com/nicknisi/fleet/commit/fdf6f7b2566f4743a6e8cb76f858b4748d193e16))
* add JSONL event log parser with status derivation ([e7a17e5](https://github.com/nicknisi/fleet/commit/e7a17e503eacc36f22b51e2bf2666826c781733d))
* add pane scraping for visual state detection ([ffec9e1](https://github.com/nicknisi/fleet/commit/ffec9e1020b9dcdd759f1bd0155f2fe3829ed475))
* add state types with priority ordering ([8233e3e](https://github.com/nicknisi/fleet/commit/8233e3e259add6417876c459463ed1d6fd102890))
* add terminal primitives (ansi, colors, mouse, input, terminal) ([8409926](https://github.com/nicknisi/fleet/commit/8409926f0eb3ae64fb7dbfe256825a3509504dc6))
* add three-layer state fusion engine ([94ab0d9](https://github.com/nicknisi/fleet/commit/94ab0d99f03e95a24eabe33ea73b209e7e2698e3))
* add tmux IPC layer (sessions, send-keys, port detection) ([a8a5424](https://github.com/nicknisi/fleet/commit/a8a5424380ef2963308a57090fb8bd8a378e4b1e))
* add TUI app state model with priority sorting ([661f77a](https://github.com/nicknisi/fleet/commit/661f77a032aecb0eb213f593c20e737822d49b96))
* add TUI renderer (dashboard, preview, send, help) ([5905e23](https://github.com/nicknisi/fleet/commit/5905e2301dff4228e2ee5ca407c3cb821f8a5acf))
* default preview on for wide terminals, --preview/--no-preview flags ([7fd63ea](https://github.com/nicknisi/fleet/commit/7fd63ea38d95f2ff1c60ec03506b69ac14b225c1))
* hide shell panes, remove separators, rainbow logo ([e5de37b](https://github.com/nicknisi/fleet/commit/e5de37b316f795e169fc638e4d2bd4dcf34048ed))


### Bug Fixes

* drop state labels, icon+color is enough ([49019a7](https://github.com/nicknisi/fleet/commit/49019a773843fca96a904d29c05f42c238a8b78d))
* eliminate render lag on navigation ([cf42bc3](https://github.com/nicknisi/fleet/commit/cf42bc33301648f5c5630e5faf5ccc450df3ad2a))
* filter mode and send mode input handling ([8b4d0ba](https://github.com/nicknisi/fleet/commit/8b4d0bac618ba626fcbd6857cd9cb5e36db6863c))
* formatting ([285ac8d](https://github.com/nicknisi/fleet/commit/285ac8d5f52892ef4551c3aa379496f5c76308b6))
* human-readable state labels (waiting/asking/done/working/idle) ([6aaca57](https://github.com/nicknisi/fleet/commit/6aaca5705008739b754b4e66f1528be90530c6d7))
* major perf overhaul + visual redesign ([93fc5da](https://github.com/nicknisi/fleet/commit/93fc5dac14fd0b3222b05c75ad8473f7fac4b3a8))
* move plugin manifest to .claude-plugin/ and fix install/doctor ([bed739a](https://github.com/nicknisi/fleet/commit/bed739a98ebcffe39efced3bf323ba4214c79af1))
* pause refresh timers during send/filter input ([7f6488f](https://github.com/nicknisi/fleet/commit/7f6488f99b747ff759b9cd46369d975b22dd9d8b))
* remove unused imports ([9536089](https://github.com/nicknisi/fleet/commit/95360898781e82aa2b8297ecedddd5011021c2e4))
* restore previous mode (e.g. preview) after send completes ([c217a1d](https://github.com/nicknisi/fleet/commit/c217a1d89083f4f8e3c0f6a453655e9b38403879))
* send mode skips to first sendable session, legend spacing ([ab62b35](https://github.com/nicknisi/fleet/commit/ab62b3501f26042e09a9a4c0a9a051c5cca1b9be))
