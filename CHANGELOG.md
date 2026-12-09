# Changelog

## [0.16.0](https://github.com/annuai/myto-trails/compare/v0.15.0...v0.16.0) (2026-12-09)


### Features

* **mobile:** recent and saved places in place search, with a loader ([#96](https://github.com/annuai/myto-trails/issues/96)) ([4f52e53](https://github.com/annuai/myto-trails/commit/4f52e5306fd7e8fde6d9561497e74be43c06b1ff))

## [0.15.0](https://github.com/annuai/myto-trails/compare/v0.14.0...v0.15.0) (2026-12-07)


### Features

* destination card under the map; Send to other phone only when another phone is signed in ([#91](https://github.com/annuai/myto-trails/issues/91)) ([2beac87](https://github.com/annuai/myto-trails/commit/2beac87f13b2ee55d152c301f29faff54c16973f))
* **mobile:** media controls and music app choice; widget tap, gradient and pressed-row fixes ([#93](https://github.com/annuai/myto-trails/issues/93)) ([b1102a3](https://github.com/annuai/myto-trails/commit/b1102a35dd19932f8b83984126dc8cee8e5c37fa))


### Bug Fixes

* **mobile:** ride story map matches its card under inverted colours ([#94](https://github.com/annuai/myto-trails/issues/94)) ([f84e406](https://github.com/annuai/myto-trails/commit/f84e406e5cfadf44487804009fedb3119ab93afc))

## [0.14.0](https://github.com/annuai/myto-trails/compare/v0.13.0...v0.14.0) (2026-11-30)


### ⚠ BREAKING CHANGES

* **mobile:** the trips store moves to version 1 and cannot be read by older apps; plaintext sync v1 is retired.

### Features

* **dash:** add Myto Dash, a head-unit launcher in the Myto design system ([#86](https://github.com/annuai/myto-trails/issues/86)) ([6e0cd9d](https://github.com/annuai/myto-trails/commit/6e0cd9def997ac205c8a2cecfa6df87a726835b0))
* **mobile:** encrypted sync, trip places with legs, smart rotation ([#88](https://github.com/annuai/myto-trails/issues/88)) ([aed509c](https://github.com/annuai/myto-trails/commit/aed509c9b15237dcc823f622e47a36e3002bfd24))


### Bug Fixes

* **mobile:** sync pulls apply in batches and resume, so a new phone's trips and rides load ([#84](https://github.com/annuai/myto-trails/issues/84)) ([c27acc4](https://github.com/annuai/myto-trails/commit/c27acc4038284155cf4a0c0c7c0f8243b09b7d85))

## [0.13.0](https://github.com/annuai/myto-trails/compare/v0.12.0...v0.13.0) (2026-11-23)


### Features

* **mobile:** Android ride card stays when swiped, calmer design with the Myto mark ([#75](https://github.com/annuai/myto-trails/issues/75)) ([dbe7e95](https://github.com/annuai/myto-trails/commit/dbe7e956e67e94dcf7a047f94a95c6fe14c3a9a3))
* **mobile:** custom ride alarm time, card hides after the start ([0405812](https://github.com/annuai/myto-trails/commit/0405812d1338804d8a2620320a60b26a242bf37c))
* **mobile:** ride wake-up alarms with a sunrise-aware snooze ([3b48ff8](https://github.com/annuai/myto-trails/commit/3b48ff86bd713ef886196eb9d2cc5499ad32668c))
* **offline-regions:** --route-only build and upload, named parks in the search file ([#73](https://github.com/annuai/myto-trails/issues/73)) ([12b0650](https://github.com/annuai/myto-trails/commit/12b0650a9d58f836de2d06df97a2995222b3e99d))


### Bug Fixes

* **ios:** widget extension version follows the app ([e7b22c6](https://github.com/annuai/myto-trails/commit/e7b22c688346b1fa34fd167d60c723b0b684f5f6))
* **ios:** widget extension version follows the app (0.12.0, was 0.10.0) ([5e7aa03](https://github.com/annuai/myto-trails/commit/5e7aa030af6c8db6527802e39b51cdb9acbb65d4))
* **mobile:** camera moves and sign-in token no longer fail unhandled; every lint suppression states its reason ([#80](https://github.com/annuai/myto-trails/issues/80)) ([5d60483](https://github.com/annuai/myto-trails/commit/5d60483b93bc295f535404591b9acc67b2b77f52))
* **mobile:** film look on a photo whose file is gone no longer crashes ([#76](https://github.com/annuai/myto-trails/issues/76)) ([a99ebe5](https://github.com/annuai/myto-trails/commit/a99ebe59b8a7094f688529fef0062e07c1465962))
* **mobile:** recenter arrow no longer jumps; Home and You balance landscape columns; recording keeps the status bar in portrait ([#83](https://github.com/annuai/myto-trails/issues/83)) ([c98d4fc](https://github.com/annuai/myto-trails/commit/c98d4fccf92b371c01e42517ec1d3b3653d75d96))
* **mobile:** routes draw on Android; Stop guiding keeps the place ([#74](https://github.com/annuai/myto-trails/issues/74)) ([73fc759](https://github.com/annuai/myto-trails/commit/73fc759503bd7f2114eeb1d24ae330f3bf0a7a71))
* **sync:** a ride put back by an import is no longer deleted again by the old delete on the server ([#78](https://github.com/annuai/myto-trails/issues/78)) ([b5b8df7](https://github.com/annuai/myto-trails/commit/b5b8df7dceba2b4d90c9d1d98a21da035d586320))

## [0.12.0](https://github.com/annuai/myto-trails/compare/v0.11.0...v0.12.0) (2026-11-15)


### Features

* anonymous usage analytics with PostHog, with an off switch ([ab99ed4](https://github.com/annuai/myto-trails/commit/ab99ed41b23b7eab7c70a80cf0d2a6cbb5433da3))
* **mobile:** camera film looks, sync, pillion visits, OpenStreetMap sign-in fix; camera Hermes OOM fix ([7df14aa](https://github.com/annuai/myto-trails/commit/7df14aa960969a4f858edf0e6153e67f7fd96f36))
* **mobile:** compose a local map style for downloaded regions ([831d68b](https://github.com/annuai/myto-trails/commit/831d68b1efe554ec807d3de96ae896853f1aa582))
* **mobile:** offline maps grouped by country, India first with its states inside ([c8a0a5b](https://github.com/annuai/myto-trails/commit/c8a0a5b73cd4a4cf10c4c915e34914b26ff6d7eb))
* **mobile:** offline maps lists countries; each opens its own page of regions ([51e790d](https://github.com/annuai/myto-trails/commit/51e790d5a53300e402d48f1ce7d810618ce0f82f))
* **mobile:** offline maps rows read the region name to screen readers and show a running download; env docs ([f4a0908](https://github.com/annuai/myto-trails/commit/f4a09082f108f07662ce3804fbb395098b018c9b))
* **mobile:** offline maps screen ([f512329](https://github.com/annuai/myto-trails/commit/f51232948ad6004f453fb63bb903a128728f5f66))
* **mobile:** offline place search ([8404da6](https://github.com/annuai/myto-trails/commit/8404da628ca4b7cffacab15e5a6c8c21d6282a2e))
* **mobile:** offline region download manager ([8c8b2ef](https://github.com/annuai/myto-trails/commit/8c8b2efc70f746466a1ebb8c006283ec7238c9ff))
* **mobile:** offline region manifest parser ([0a3d11f](https://github.com/annuai/myto-trails/commit/0a3d11f9fa80c987f73eb2ee7ab5a68f3d0d1ddb))
* **mobile:** register quick-actions widget in iOS project; pitch deck and PPTX export ([#56](https://github.com/annuai/myto-trails/issues/56)) ([54130b3](https://github.com/annuai/myto-trails/commit/54130b399bd2df225a99924080e92727fb7e3054))
* **mobile:** share a ride to Instagram Stories ([89e2eb8](https://github.com/annuai/myto-trails/commit/89e2eb898e8a5f273cb5482ce1d3d0ceab7f899b))
* **mobile:** signature red route option and a bigger Myto logo on the share picture ([50de1d6](https://github.com/annuai/myto-trails/commit/50de1d630052639206e8d5305ed257aaffd6754c))
* **mobile:** switch between the local and online map style as the view crosses a region edge; dark base; drop relief raster ([2f79401](https://github.com/annuai/myto-trails/commit/2f794011845bc69b52aed2f75cdaf6a823007f03))
* **mobile:** use the local style when the map opens inside a downloaded region ([f84d910](https://github.com/annuai/myto-trails/commit/f84d910a83bb4d7d4b287cc32f702b8b011475a5))
* **mobile:** Your year share cards, five designs to swipe and share ([e857699](https://github.com/annuai/myto-trails/commit/e8576991434a227f5a6f98e666b2915163c58574))
* **offline-regions:** bundle the dark style and Latin extended and Indic glyph ranges ([c09dd1c](https://github.com/annuai/myto-trails/commit/c09dd1c7f58c263a2234bff70f0c47b58aa551e5))
* sweep watchdog, crash reporting and sync across phones ([#63](https://github.com/annuai/myto-trails/issues/63)) ([667b766](https://github.com/annuai/myto-trails/commit/667b766e2bfd1d4c07eae13acbb8985fcb9c6b5e))
* **tooling:** offline region build pipeline ([5518000](https://github.com/annuai/myto-trails/commit/55180005c0d18c5f6e91cde17a3347432d5ebf47))
* **video:** 55 s Instagram reel with its captures and beats ([c2cf5dc](https://github.com/annuai/myto-trails/commit/c2cf5dcec3bf96a36ae829e430ebce04d58e46fa))
* **web:** usage statistics with masked session replay, and the privacy text ([18efe13](https://github.com/annuai/myto-trails/commit/18efe134c3a0dee335958cf796e927ff61110f4e))


### Bug Fixes

* Android versionName follows the product version and is checked in CI ([1748266](https://github.com/annuai/myto-trails/commit/174826614929f7499a0338ca861d70af814fdc03))
* **mobile:** Android camera feed, responsive widget, adaptive icon ([000893d](https://github.com/annuai/myto-trails/commit/000893d2056e56026b29bea03c16165a8868eaab))
* **mobile:** Android icon logo a little smaller (42% of the canvas, was 52%) ([e0183a8](https://github.com/annuai/myto-trails/commit/e0183a8e93f844ec5bb81da374463556db2fbcd5))
* **mobile:** Android map fit, tab page resting place, full-height Rides swipe ([baf1e52](https://github.com/annuai/myto-trails/commit/baf1e526565c61c04aa2199d93f56b4af2336ea6))
* **mobile:** guard concurrent region downloads ([2518cff](https://github.com/annuai/myto-trails/commit/2518cff9547270852d71546f8a49115403998563))
* **mobile:** keep the camera on style switch and the local map while any of the view is in a region ([8560def](https://github.com/annuai/myto-trails/commit/8560def40f019a385484043de0b8dbfbd894b478))
* **mobile:** keep the local style when the online one fails first ([3341181](https://github.com/annuai/myto-trails/commit/3341181739de2530921fc300f79b3ecdcb1ae102))
* **mobile:** keep the ride log newest first after a sync ([cb33c7a](https://github.com/annuai/myto-trails/commit/cb33c7a65f0ffefea236337164e28653cf0b6690))
* **mobile:** refuse unsafe region ids and versions; refuse delete while downloading ([fefe07a](https://github.com/annuai/myto-trails/commit/fefe07a7f44b914eed46360c050bcaed14aba16f))
* **mobile:** stop the hold animation when the button unmounts ([0a7ab0c](https://github.com/annuai/myto-trails/commit/0a7ab0ce63142dc3f6bcf14e7aa1d0f62d1f02b6))
* **mobile:** top speed no longer lost when the fixes stop for a minute or more ([4e4c2b5](https://github.com/annuai/myto-trails/commit/4e4c2b506c6233eef04777afc9e7f8c81a2b2e24))
* **mobile:** top speed no longer reads 0 for rides recorded at coarse GPS accuracy ([8cad054](https://github.com/annuai/myto-trails/commit/8cad0541db2289d2efac1f5cbab3a959a53375e2))
* **mobile:** widget SOS opens the SOS actions, not emergency contact setup ([9571729](https://github.com/annuai/myto-trails/commit/957172975b459adfeb79691cc3fdca45a10e8649))
* **offline-regions:** manifest URLs under /public, Planetiler download retries, Metro-safe sprite name ([05bc53a](https://github.com/annuai/myto-trails/commit/05bc53a00f241aaffbad9d169bd9ac52e475f5e7))
* **offline-regions:** split search tokens on punctuation; index districts, suburbs, localities and more scripts ([e85ff53](https://github.com/annuai/myto-trails/commit/e85ff53d8787bec5725ff361daff87929a913faf))
* **sync:** accept the epoch as a pull cursor; tidy Sync page, move it to Backup ([#64](https://github.com/annuai/myto-trails/issues/64)) ([0d502ec](https://github.com/annuai/myto-trails/commit/0d502ec9c8d7de94e37b81e37d0d15671d583fce))
* **tooling:** fail loudly when no places are written ([f52b005](https://github.com/annuai/myto-trails/commit/f52b00550b135e67a49083ddf63a0945bbed76ce))
* **tooling:** stream big files in region build ([48e478d](https://github.com/annuai/myto-trails/commit/48e478dfee01d3a8c00ebaf9e4c1607628ca7888))

## [0.11.0](https://github.com/annuai/myto-trails/compare/v0.10.0...v0.11.0) (2026-11-13)


### Features

* a Fix it picture can belong to no guide (migration 0040), for the What to carry cover ([30e7274](https://github.com/annuai/myto-trails/commit/30e72746ab32d8b172578f7b955c56ba9e218534))
* entitlement grants, curated shop discovery, trailmarks, badges and challenges ([417903b](https://github.com/annuai/myto-trails/commit/417903b02f9ec50ea6f65d6538a744251819df53))
* Fix it guides served from the database, a re-check list for unverified trails, a trail prepare script ([7084eda](https://github.com/annuai/myto-trails/commit/7084edacaa149af1eb7d65eaa37834c1df7fee9d))
* Fix it sections (migration 0039) so the app can group guides by bike system ([2b1bc8f](https://github.com/annuai/myto-trails/commit/2b1bc8f68a183f8887cade8630cf20076e06c668))
* **mobile:** a picture on the What to carry card ([4fb4bca](https://github.com/annuai/myto-trails/commit/4fb4bcaa62d15d968df73ae2a98afbbd88b9aaa3))
* **mobile:** a quick bike check reminder, at most once a week, around a planned trip or a usual ride ([203170d](https://github.com/annuai/myto-trails/commit/203170dd0aca7852d180fdcfeb7605a43ae90440))
* **mobile:** a second woman rider (grey Dominar, lime trim) for the pull-down bike ([c21ddc5](https://github.com/annuai/myto-trails/commit/c21ddc5dc00e9bd16600ae4ee9e472b4ce129f80))
* **mobile:** a second woman rider, on the grey Dominar 400 with lime-green trim; women see only the two women, everyone else the man half the time ([9cd60cf](https://github.com/annuai/myto-trails/commit/9cd60cf50cbca9a99b3bfc4cc3223fea7914201c))
* **mobile:** Android ride card in brand red, one-line labels, quieter location notice ([8ca7322](https://github.com/annuai/myto-trails/commit/8ca7322c3a5da1a40d7086531092a4b74e0d5fb0))
* **mobile:** ask a quiet GPS for a position instead of assuming it is lost; a stopped rider needs a longer silence before the warning ([742a7ff](https://github.com/annuai/myto-trails/commit/742a7ff53dc30cb518c6444c505f4d7af5d9d483))
* **mobile:** delight and motion, marks, tell-home for group rides, group ride fixes ([a251c3c](https://github.com/annuai/myto-trails/commit/a251c3c86b656641f1eef342b787e69dd60d0a60))
* **mobile:** film looks for journal photos ([#53](https://github.com/annuai/myto-trails/issues/53)) ([d07e8dc](https://github.com/annuai/myto-trails/commit/d07e8dc3c937599b269101eb7c0822627f2d6779))
* **mobile:** Fix it, repair guides grouped by bike system with a pre-ride check, toolkit and roadside mode ([7fd31b1](https://github.com/annuai/myto-trails/commit/7fd31b1c03c15b626526ad5c170411cb4492171f))
* **mobile:** four coloured action cards on the Dash; no example to-dos on a new install, quick-add reminders on the To-do list, old untouched examples cleared ([9ca2108](https://github.com/annuai/myto-trails/commit/9ca21082c35d28837063b2a8adfe6256d9569ed8))
* **mobile:** group rides as a feature, a bigger Android ride card, and fixes ([c1314e6](https://github.com/annuai/myto-trails/commit/c1314e63f2cfdb1a7689cf44c50d833bfec9983a))
* **mobile:** home routing, auto-end on arrival and battery-aware recording ([#49](https://github.com/annuai/myto-trails/issues/49)) ([66ee5f9](https://github.com/annuai/myto-trails/commit/66ee5f95956ac548cce6f0ec7ed6ced328441785))
* **mobile:** leader sees a larger-ride prompt when the group ride is full ([32f1d4b](https://github.com/annuai/myto-trails/commit/32f1d4b22cb784cf9c314633fb5302135dac110c))
* **mobile:** navigate to a trail's start in the app, or in Google Maps ([eecb28d](https://github.com/annuai/myto-trails/commit/eecb28dc7d87cdb4bb8ef782b8e92b66e68c3b5a))
* **mobile:** Navigate to start opens an in-app sheet, not a system dialog ([d3f1c88](https://github.com/annuai/myto-trails/commit/d3f1c883833e75db84f7c890d697b46f22f405ad))
* **mobile:** navigation arrow on the Ride button; docs/todo.md ([8ebf361](https://github.com/annuai/myto-trails/commit/8ebf361c34b0d70b53d315628bee92da2f839d24))
* **mobile:** navigation uses the light map, with a heading arrow ([c15eb23](https://github.com/annuai/myto-trails/commit/c15eb236b09fc0d4b1125bd5525314ab825c7605))
* **mobile:** on Android the pull-down quote and bike follow the finger exactly as on iPhone ([191d6e9](https://github.com/annuai/myto-trails/commit/191d6e9b688853050e31789cffd2b726dc7046ee))
* **mobile:** one live ride screen with route, turn-by-turn and the group, OpenStreetMap sharing ([d2bb3e0](https://github.com/annuai/myto-trails/commit/d2bb3e0bfedc94eca2b1b66e32e924f01a947c5f))
* **mobile:** optional engine and chassis numbers on the vehicle, kept in backups ([2e97671](https://github.com/annuai/myto-trails/commit/2e976716038d4867b8517a1451c4d7ca61c86ff1))
* **mobile:** photo mode in the share ride sheet ([#54](https://github.com/annuai/myto-trails/issues/54)) ([f4ebf5e](https://github.com/annuai/myto-trails/commit/f4ebf5ee59d19137f016e9fe1a188ff31996378f))
* **mobile:** photo posts in clubs and ride event albums with reactions, an outbox that keeps trying without a signal, a full-screen viewer and Save to Photos ([3dc0e20](https://github.com/annuai/myto-trails/commit/3dc0e20227ed577a9c0f0cf55c4a86676a057f8d))
* **mobile:** Pillion artwork, eight poses ([#52](https://github.com/annuai/myto-trails/issues/52)) ([609e7eb](https://github.com/annuai/myto-trails/commit/609e7ebbfd7a1499bdf09447e42d249c98e8b399))
* **mobile:** quick-actions home-screen widget; count ground covered while paused ([#51](https://github.com/annuai/myto-trails/issues/51)) ([6555eef](https://github.com/annuai/myto-trails/commit/6555eef54406acc1d691a8744cd1f4cd23c69bc7))
* **mobile:** ride compass ([#44](https://github.com/annuai/myto-trails/issues/44)) ([34d94f4](https://github.com/annuai/myto-trails/commit/34d94f4dfa28346b4985d6f779bb84e595491373))
* **mobile:** ride nudges engine ([bb6313e](https://github.com/annuai/myto-trails/commit/bb6313eb1cae3601d0ad0c3f0b7ad5542a34cc8d))
* **mobile:** ride nudges, an on-phone engine that suggests riding now and then, with hard limits and a plan the rider can see ([9d1d3d7](https://github.com/annuai/myto-trails/commit/9d1d3d7b0ee5e036e44ebd2e33b548194e336a6d))
* **mobile:** Smart notifications settings on You, with a choice of how early the usual-ride reminder comes ([481ee86](https://github.com/annuai/myto-trails/commit/481ee86441855e1e2f3126bb9f9d3f01d6622959))
* **mobile:** stacked sheets, rerouting, resume after a close, inverted colours, pull-down bike ([1697e39](https://github.com/annuai/myto-trails/commit/1697e3955350dde6b9e26b18ce4eb629858d2c32))
* **mobile:** Start always records the whole ride, from wherever the rider sets off ([cd798b3](https://github.com/annuai/myto-trails/commit/cd798b35961de01204c21060395348675913b6e1))
* **mobile:** swipe between Clubs and Rides ([02ee13e](https://github.com/annuai/myto-trails/commit/02ee13e41ddf728beabd7280b033dde7700c2eaf))
* **mobile:** swipe between Clubs and Rides, with a SwipePanes component ([cab93f1](https://github.com/annuai/myto-trails/commit/cab93f1461e24b94a17ad0b99154b4d10920e114))
* **mobile:** the place chosen on the ride start page is kept for the session ([1b706e6](https://github.com/annuai/myto-trails/commit/1b706e665352cdf145643929ca0904f2fc0c32c7))
* **mobile:** the pull-down bike has a woman rider on a black Dominar 400: women always see her, everyone else sees her or the man at random on each pull ([63d1d96](https://github.com/annuai/myto-trails/commit/63d1d966e66cd8d76f0389ab05755c033301baeb))
* **mobile:** the pull-down bike works on Android by reading the finger's drag ([2b7eae9](https://github.com/annuai/myto-trails/commit/2b7eae9edcf65ee15d6ac9140ab2615a8657a4e4))
* **mobile:** the Ride button shows a navigation arrow; docs/todo.md lists what waits on an Apple Developer account and other open items ([81d4200](https://github.com/annuai/myto-trails/commit/81d420024b40baf27900c11c090e95f4549c9ebb))
* **mobile:** the Ride button uses the designer's arrow (Image-Trace.svg) as a vector ([67d6857](https://github.com/annuai/myto-trails/commit/67d6857a065cf44822bd8ce1bfafad2145d0a0c7))
* **mobile:** trail uploads queue without a signal, take landscape photos, ask how the trail was after a ride; deleting a ride returns to the one Ride log ([9f5eadc](https://github.com/annuai/myto-trails/commit/9f5eadc9c352b81cf433d19bc7f0687c6581aa8b))
* **mobile:** Where I ride, a personal heat map of the rider's own tracks in the brand red, light or dark with the map ([a68dd2d](https://github.com/annuai/myto-trails/commit/a68dd2db528c6f66729aa304f1d13163068f4215))
* **mobile:** woman rider on a black Dominar 400 for the pull-down bike ([58fbed0](https://github.com/annuai/myto-trails/commit/58fbed0b522aa36ee32363cecce9f7d7b5419062))
* pass the lead of a group ride, a calmer map, one document row; fix two flaky tests ([6341f51](https://github.com/annuai/myto-trails/commit/6341f51a7ea52c8a34145fab4d8afeb4572ad586))
* photo posts, reactions and albums in clubs; dash cards; Where I ride; weekly quotes; to-do quick add ([a117e39](https://github.com/annuai/myto-trails/commit/a117e3934dcdc500087e0ff38dc2b99d60d38873))
* pre-ride check cards can have their own picture (migration 0041), for Walk-round and Papers ([3fd0ef7](https://github.com/annuai/myto-trails/commit/3fd0ef7a4bdd1aa593e3edad0e955c046cb9f8b8))
* pull-down quotes are fetched from the site on first open and weekly, kept on the phone, bundled lines stay as the fallback ([118f908](https://github.com/annuai/myto-trails/commit/118f908d16b08e4dad8a5fb65668b1495dbd105a))
* rider story (Marks, titles, Moments, Pillion, opt-in standing) ([#48](https://github.com/annuai/myto-trails/issues/48)) ([c3a55e6](https://github.com/annuai/myto-trails/commit/c3a55e6b729d68fa3c61370d4565755756697ac3))
* riders can hold several titles, set from their own card; the card shows how far ahead or behind they are ([773352f](https://github.com/annuai/myto-trails/commit/773352f84a78b755649dc7f361da22a87fef8039))
* **tokens:** card tints for light and dark, and the heat map colours for the light and dark map ([956e1be](https://github.com/annuai/myto-trails/commit/956e1be771a9672f9edcc2f92ebf4bbe19431312))
* **web:** a group ride holds up to 100 riders ([7ca7879](https://github.com/annuai/myto-trails/commit/7ca787995d3400d79a607d1d9156defae7b9620c))
* **web:** add the 2012 Yamaha FZ to the bike catalogue, with its picture ([2a106e7](https://github.com/annuai/myto-trails/commit/2a106e7cabc8e0a49681955a38f3cd9f73517c11))
* **web:** app coming-soon page, home band and launch list ([#47](https://github.com/annuai/myto-trails/issues/47)) ([ec1e829](https://github.com/annuai/myto-trails/commit/ec1e82978ab0e763f11adb7d82dc15e648b4d4f9))
* **web:** group ride capacity from entitlements, configurable limits ([335221b](https://github.com/annuai/myto-trails/commit/335221b465c29a1c22aa2cd464a65ce30917d5f5))
* **web:** nightly retention purges ([402001d](https://github.com/annuai/myto-trails/commit/402001d89829bc22084af4fde3dc067d6722137b))
* **web:** nightly retention purges for expired tokens, sessions, check-ins, group rides, old drafts and abandoned uploads ([da10aeb](https://github.com/annuai/myto-trails/commit/da10aebed808cb910bd225fcd72d8b46fc71fbb8))
* **web:** photos on club posts, reactions and ride event albums (migration 0043) ([bccb80d](https://github.com/annuai/myto-trails/commit/bccb80dce0cd98c697bd60a1a7e773dcb142758f))
* **web:** the leader of a group ride can give riders a title ([746acce](https://github.com/annuai/myto-trails/commit/746accebfa7fe2d2d2d5b064f8ba27460f588dbe))


### Bug Fixes

* **android:** ride card on the lock screen, and keep the location service up while paused ([#45](https://github.com/annuai/myto-trails/issues/45)) ([df9ef93](https://github.com/annuai/myto-trails/commit/df9ef93e2b4b72dba4215cc96e799cd425d86681))
* **deck:** cover image no longer cropped in PDF viewers; readable caption ([55b629b](https://github.com/annuai/myto-trails/commit/55b629b37f1915bbbf45e84029a87eb46da55ae9))
* Fix it updates reach the phone within a minute, so a new picture or edit shows at once ([da42547](https://github.com/annuai/myto-trails/commit/da42547484b7d4f58867ef8acbec2bc5ae7f0c16))
* **mobile:** a smaller Ride arrow with more room round it; the designer's SVG stored as assets/icons/ride-arrow.svg ([6ebdaac](https://github.com/annuai/myto-trails/commit/6ebdaacafb8c3a0733f96e4759e760e13b004ee8))
* **mobile:** an app update drops the old downloaded Fix it guides, and the guides refresh after 30 minutes, not 6 hours ([047e581](https://github.com/annuai/myto-trails/commit/047e581b8401f918b0d3c8936bc0652b00c8009b))
* **mobile:** Android pull-down bike buzz, Clubs strip, scrolling ([#42](https://github.com/annuai/myto-trails/issues/42)) ([9df00ff](https://github.com/annuai/myto-trails/commit/9df00ff0f8569d318c1f3e17e9694fa5c2450a15))
* **mobile:** Back goes one step back ([#41](https://github.com/annuai/myto-trails/issues/41)) ([6dfa04b](https://github.com/annuai/myto-trails/commit/6dfa04b1cf68317dc82c22dbeb02897f89762e09))
* **mobile:** Clubs spacing and swipe on empty space ([bf8b41e](https://github.com/annuai/myto-trails/commit/bf8b41e28355f1a6c5f39b23e73abf16c8d918d7))
* **mobile:** gap above Plan again now ([#40](https://github.com/annuai/myto-trails/issues/40)) ([4a6ba17](https://github.com/annuai/myto-trails/commit/4a6ba17a3c73ee77df691f41866ab8cdeefad734))
* **mobile:** gap between the search box and Your clubs; a swipe between Clubs and Rides works on the empty part of the page too ([bf2311f](https://github.com/annuai/myto-trails/commit/bf2311f43118d63e97ff427794e8f7922a5c1bb2))
* **mobile:** on Android the pull-down bike rides when the pull-to-refresh fires, with the quote ([97895bf](https://github.com/annuai/myto-trails/commit/97895bf725fff2cd7db665fc5632ae39738a7e3f))
* **mobile:** Plan your next ride card is tappable ([bfb6be7](https://github.com/annuai/myto-trails/commit/bfb6be7766ccb1d9c6c2897342c9d1b96f865367))
* **mobile:** popups rise above the keyboard on Android ([80a262f](https://github.com/annuai/myto-trails/commit/80a262f24e797212774d7c6e9322a36a7e8ddc85))
* **mobile:** quick-actions widget unmatched route; containerBackground, big tiles, resizable ([#55](https://github.com/annuai/myto-trails/issues/55)) ([1eadcb9](https://github.com/annuai/myto-trails/commit/1eadcb9fc36e508edf291675f3e24df58a79571a))
* **mobile:** ride card map tiles identify the app, so Android no longer gets OSM 403 blocks ([8610b3d](https://github.com/annuai/myto-trails/commit/8610b3db2492559ffd93fec21dc3ea768c57a52f))
* **mobile:** road routing, distance and place search requests name the app, like the ride card tiles do ([e94dd5e](https://github.com/annuai/myto-trails/commit/e94dd5e0a9113dd145c5498eb0d75de70402d77b))
* **mobile:** say "Allow all the time" on Android, where there is no "Always" ([#43](https://github.com/annuai/myto-trails/issues/43)) ([1100847](https://github.com/annuai/myto-trails/commit/110084738b9bf7ac3d35d299acf7c1df53a987a3))
* **mobile:** the notification settings pages show You in the top bar, like the rest of the You pages ([4cae7a2](https://github.com/annuai/myto-trails/commit/4cae7a297c0650f0f6943b1ed0f38f999b922543))
* **mobile:** the Plan your next ride card on the dash opens the plan-a-trip sheet ([dd1c10f](https://github.com/annuai/myto-trails/commit/dd1c10f9dac3574f980183ab0c709852f4837d92))
* **mobile:** the Ride button shows the upright outline arrow, not the diagonal one ([1c70425](https://github.com/annuai/myto-trails/commit/1c70425d87844681adbd95ac5c3339d766a4f5fc))
* **mobile:** the Waiting total sits right under Ride started in the timeline ([3834533](https://github.com/annuai/myto-trails/commit/38345339dc3b4f01e9ab8ebe5e9b4ef46327ddd3))
* **mobile:** Waiting total under Ride started ([5909c45](https://github.com/annuai/myto-trails/commit/5909c45cb257d7413d00bc8f0eecc7196efe7262))
* skip patch-package in web-only installs so Vercel builds ([ce72904](https://github.com/annuai/myto-trails/commit/ce72904ffdd39230ba16cc274664b8689d699599))
* **web:** close idle database connections so the small Supabase session pool cannot fill up and hang the API ([cc0a0db](https://github.com/annuai/myto-trails/commit/cc0a0db0a879b3a0ad18e8d69c240f88d7ae62bf))
* **web:** read Fix it content in one query, not seven, so a request uses one pooler connection ([8c0cb72](https://github.com/annuai/myto-trails/commit/8c0cb724e985896a276ae3a23bc5d3c0f20164bb))

## [0.10.0](https://github.com/annuai/myto-trails/compare/v0.9.0...v0.10.0) (2026-11-02)


### Features

* Clubs/Rides tabs, ink gradient token, wheel date dialog, phone number and in-app sign-up ([086766e](https://github.com/annuai/myto-trails/commit/086766e67d4e364308bd4007c1779d299ada583a))
* **db:** fill in what to carry and when to arrive for the four published trails ([7cfdd3a](https://github.com/annuai/myto-trails/commit/7cfdd3ad08822e5a982204b3fded5359760f2599))
* event cover photo, falling back to the club's cover ([a60187b](https://github.com/annuai/myto-trails/commit/a60187b1731372c5405ccc01301206eadedd88b5))
* **mobile:** Clubs and Rides as two tabs on the Clubs screen, with a new segmented tab control ([6f60d40](https://github.com/annuai/myto-trails/commit/6f60d40be7f938a8d2bbdbfc2bd79b00dee49125))
* **mobile:** crash detection presets (road, mixed, off-road) ([f6443ab](https://github.com/annuai/myto-trails/commit/f6443abd6903943777f246b975e4802342da5b4e))
* **mobile:** date and time pickers become a centred wheel dialog ([cc28b1a](https://github.com/annuai/myto-trails/commit/cc28b1a9660bd05cc1c9948fe7016f6b37dda276))
* **mobile:** event screens, club and Clubs-tab events, roles, stretch alert, Discord link ([02876f6](https://github.com/annuai/myto-trails/commit/02876f6a1696803b189acf4883a31ba9e6bf5af5))
* **mobile:** group destination, rider colours and clusters, live-map controls, Android fixes ([594fa42](https://github.com/annuai/myto-trails/commit/594fa4210665882fd0d1c0f5fec4a2d7c629e7d0))
* **mobile:** keep the rider's own avatar and bike photo on the phone, wipe on sign-out ([c332641](https://github.com/annuai/myto-trails/commit/c3326416b94e591ddc40df08f6e14832c72fec8c))
* **mobile:** new pictures for the record and setup pages; the setup picture is top-aligned ([6917534](https://github.com/annuai/myto-trails/commit/6917534d088fa721e55c0bf9376bcad02c7208ee))
* **mobile:** onboarding swipe that dissolves between pages, larger logo, steady header, new pictures ([88c1345](https://github.com/annuai/myto-trails/commit/88c13454d55cb4e95bbd71de3c7594ce14502394))
* **mobile:** one inkFill token and InkFill component for every ink background; contrast test with tabLabel and edge tokens ([e0e9080](https://github.com/annuai/myto-trails/commit/e0e9080a2fa71b65537b553dcdf96f3a56e8bd92))
* **mobile:** optional sign-in and profile steps at the end of onboarding, phone number in Profile settings ([32a9bd1](https://github.com/annuai/myto-trails/commit/32a9bd19c9ed820f2371e80995591840e6a46bcf))
* **mobile:** organ donor answer, an emergency card on the crash screen, and the black fill back to one colour ([#13161](https://github.com/annuai/myto-trails/issues/13161)c) ([28b7fcd](https://github.com/annuai/myto-trails/commit/28b7fcd041b3bb29099ade665e23a900f49ad58e))
* **mobile:** planned rides, documents, time wheel, date picker, always-location, near-you distances ([0bbc5a2](https://github.com/annuai/myto-trails/commit/0bbc5a22d3e4f843232028d078b4908fbd99fb82))
* **mobile:** ride timeline finds waits from the stored track; long waits get a row, all feed a total ([2ae8c86](https://github.com/annuai/myto-trails/commit/2ae8c86adf3fd63a8cc1386fe90d1b0902894fa4))
* **mobile:** show the cached copy of your own profile picture on the You tab ([9c7a059](https://github.com/annuai/myto-trails/commit/9c7a05924a91ac3867ff302949e92de9cae8cf70))
* **mobile:** trail carry list, best time to reach and women-safe marks ([7abd30c](https://github.com/annuai/myto-trails/commit/7abd30c6892a82969e67c4153901f0cff88cd9aa))
* **mobile:** waits in the ride timeline ([34299a2](https://github.com/annuai/myto-trails/commit/34299a2ff8caf457ae2febfb791ee085fbe19f42))
* organ donor answer, emergency card on the crash screen, black fill back to [#13161](https://github.com/annuai/myto-trails/issues/13161)c ([8ab8d53](https://github.com/annuai/myto-trails/commit/8ab8d5381cc2a9db236a69f99b5a0b303548f685))
* private optional phone on the rider profile, and POST /me/welcome for the app ([c7b6b25](https://github.com/annuai/myto-trails/commit/c7b6b2582b3cfd4e67dcf028f3a690c95ad6a16b))
* profile settings page in the app, and a private gender field ([8928c07](https://github.com/annuai/myto-trails/commit/8928c07183dc3ae63ae0013751bf8f842192a052))
* ride events (server, routes, phone logic) ([0494681](https://github.com/annuai/myto-trails/commit/0494681842e45211936614d1d49df15782438d9a))
* ride events, profile settings, crash presets and on-phone pictures ([eb57ca8](https://github.com/annuai/myto-trails/commit/eb57ca8f5a6354b21496c5d5af14ae7e927a89a1))
* safe-for-women marks, what to carry and best time to reach for trails ([e68d6c4](https://github.com/annuai/myto-trails/commit/e68d6c474baa4622eb01f44ea6f8ea1cea66c287))
* trail carry list, arrival window and 'safe for women riders' marks ([38ef27b](https://github.com/annuai/myto-trails/commit/38ef27b7a3de61f5ef6d191635d99e37c8d39a5c))


### Bug Fixes

* **mobile:** cached image hook no longer sets state synchronously in an effect ([1c6599b](https://github.com/annuai/myto-trails/commit/1c6599bac05d5355359df0bd33f096bc6261811c))
* **mobile:** image cache type error ([bc809a2](https://github.com/annuai/myto-trails/commit/bc809a249dba6c21fba69c085dcb480235317529))
* **mobile:** stop adding the sample ride, and remove it from phones that have it ([1ab577e](https://github.com/annuai/myto-trails/commit/1ab577e62789363aeb8c9772cb832b8ca59906e0))

## [0.9.0](https://github.com/annuai/myto-trails/compare/v0.8.0...v0.9.0) (2026-10-30)


### Features

* check-in sweep every ten minutes, group rides from a trip, join-code attempt limit, universal-link groundwork ([e740ea5](https://github.com/annuai/myto-trails/commit/e740ea583a8017517f0c2b98dd94f7baa357984d))
* **domain:** shared Terms, Privacy and About text ([26ed5dd](https://github.com/annuai/myto-trails/commit/26ed5dd5a3438fff6f2dae2567cabd16feab3bff))
* loud break reminder with three buzzes; optional app link on the invite page ([02d0178](https://github.com/annuai/myto-trails/commit/02d017800f618d737c60779cddfba580a52f720d))
* **mobile:** build routes from searched places with road routing; fix photo upload; tidy You tab ([12635b6](https://github.com/annuai/myto-trails/commit/12635b68518fc8e35a9bc33ffc61455e24831f4b))
* **mobile:** choose how often the break reminder comes; fix new notification settings reading as off ([5d9ee95](https://github.com/annuai/myto-trails/commit/5d9ee959ab4452fff842142b5942d15e90b9e82d))
* **mobile:** countries, units, offline emergency number ([2da1a37](https://github.com/annuai/myto-trails/commit/2da1a374b1212a8761a563d40fd3511f0eac2f10))
* **mobile:** country and currency from settings only, draggable sheets, tappable ride cards, SOS and Group fixes ([b4d22ac](https://github.com/annuai/myto-trails/commit/b4d22ac950efbf015fddbd08cd73c2a976d77c87))
* **mobile:** Dash status, elevation chart, auto-pause, club group rides ([4afe578](https://github.com/annuai/myto-trails/commit/4afe5788e2822957022e92b258996bf0f13c96d4))
* **mobile:** delete account screen; Privacy text describes the real deletion ([a12ef19](https://github.com/annuai/myto-trails/commit/a12ef1945d498a5c9a8ae5708acc3e763315b350))
* **mobile:** distinct haptics on ride actions; Report a problem email with app version ([2f10ffd](https://github.com/annuai/myto-trails/commit/2f10ffdb38ebbed758240aa3504cbeb67f89dcbd))
* **mobile:** field colour on cards, even map spacing, no info icon on ride maps, route fits after load, pronunciation with speaker ([85a19d5](https://github.com/annuai/myto-trails/commit/85a19d5b1786815b3ab3882b50f5d2901ea86268))
* **mobile:** fuel costs page with mileage and petrol price settings and a date range picker; motion detection design ([e4980e0](https://github.com/annuai/myto-trails/commit/e4980e0ba0585532ef601f187cbaf34a9f4b8007))
* **mobile:** fuel costs page; break reminder interval ([ffe2e0f](https://github.com/annuai/myto-trails/commit/ffe2e0ff22189c35b611b3e62c1e3eb26a092a45))
* **mobile:** give every ride an id when recording starts and link journal entries to it ([2ef0aa7](https://github.com/annuai/myto-trails/commit/2ef0aa7f61f79c90e8ca00b298a1120f0e6446d0))
* **mobile:** Help on every ride card; Pause is the filled main button ([e20d09f](https://github.com/annuai/myto-trails/commit/e20d09fadcf045a71521146cc69f8d9a23ea4c16))
* **mobile:** hold to open SOS, keep the live ride screen awake, add riderOs build flag ([8cf1d4e](https://github.com/annuai/myto-trails/commit/8cf1d4e4c3afbd39d03951a5622b6ad366d7ab16))
* **mobile:** Instagram, X and Facebook links above the pronunciation on You ([e42f2d4](https://github.com/annuai/myto-trails/commit/e42f2d4599105e8e2c189354c7556554c68f8d19))
* **mobile:** moments know where they were, and a finished ride has a timeline ([176f15f](https://github.com/annuai/myto-trails/commit/176f15f43b44cf81f00f3ba82b46f6f5a296113c))
* **mobile:** new onboarding pictures, as WebP ([9bcc6d9](https://github.com/annuai/myto-trails/commit/9bcc6d9f5acbfc395e0a2497001f32ebc3c079d3))
* **mobile:** offline maps, daylight, break reminder, auto-arrive, invite link, ride import, year recap, rider tiles ([16188a3](https://github.com/annuai/myto-trails/commit/16188a3a3bef6bae57976eb8051ca782d3413603))
* **mobile:** one place to set the country, and the latest ride above the first Dash card ([cc72d26](https://github.com/annuai/myto-trails/commit/cc72d26ff3e53c9cf94fbe31eb8549164804a699))
* **mobile:** plan trips with a start date, days, routes and a pack list ([14a7bdd](https://github.com/annuai/myto-trails/commit/14a7bdd5e4c202a1437501f480daa9a7e848854b))
* **mobile:** rename a ride from its story ([7870aab](https://github.com/annuai/myto-trails/commit/7870aab819fb081a9e0fa4d56f9b7257ca059da6))
* **mobile:** ride card on the lock screen and Dynamic Island (iOS Live Activity, Android ongoing card); ask for notification permission; crash detection ([145a5d2](https://github.com/annuai/myto-trails/commit/145a5d2dd77dba5390ec2184e6f7bf6f710d3561))
* **mobile:** ride card on the lock screen is brand red (#af442e) with white elements ([d303ae7](https://github.com/annuai/myto-trails/commit/d303ae76cd726d2842b85812fc6f3719751d174a))
* **mobile:** ride companion, Myto Moto rename, and earlier notifications and journal work ([7adabfc](https://github.com/annuai/myto-trails/commit/7adabfc333de64228a636eb0dd915840b772882d))
* **mobile:** ride engine fixes, trail guide, fuel logs, onboarding, club search, sheets ([741de1a](https://github.com/annuai/myto-trails/commit/741de1a449dfa013564d0c95462ab3d584cb4753))
* **mobile:** ride notification actions; rename the iOS project to MytoMoto ([a3ea3c7](https://github.com/annuai/myto-trails/commit/a3ea3c7e86ac5464d3f0c6d338a1ef3a6d5f8025))
* **mobile:** Rider OS plan, Rides tab, contextual Home and Profile behind the riderOs flag ([122efa5](https://github.com/annuai/myto-trails/commit/122efa5403a9e4bb1d65ddde1280a1789fbd59fa))
* **mobile:** screens reuse results for five minutes; per-user cache clears on sign-out ([15fe8a2](https://github.com/annuai/myto-trails/commit/15fe8a2391572d6ab2d13b41ca2a14747392c21a))
* **mobile:** Share Myto Moto button; speaker gives a tap and shows while it plays ([378f812](https://github.com/annuai/myto-trails/commit/378f812f22d971f5833a87c49928cd4b4d6d2402))
* **mobile:** show what the moderators did with a ride sent for review; design sync ([58c1386](https://github.com/annuai/myto-trails/commit/58c138677d9885ac96a334850bb2072eea44de14))
* **mobile:** stop detection from GPS, shaking and steps with a motion trace; fix fuel sheet layout ([e4319d4](https://github.com/annuai/myto-trails/commit/e4319d42825c40ae2cf8f775338f331e3bff28a6))
* **mobile:** tab bar fades near the end of the You page; rider banner asset ([1bee91e](https://github.com/annuai/myto-trails/commit/1bee91ec448e2b758662f813713d9087a3d48ca6))
* **mobile:** Terms, Privacy and About screens and legal footer ([d3409fe](https://github.com/annuai/myto-trails/commit/d3409fed93dd490bc87af1cd65622f377453b672))
* **mobile:** trails ridden, trip pack list; fixes from the branch review ([616da8b](https://github.com/annuai/myto-trails/commit/616da8b9e11f143fe0c4648ebe48de9f4ca67c82))
* **mobile:** trip start time and reminder, missed trips, group signal notifications, Danger zone ([4a1d314](https://github.com/annuai/myto-trails/commit/4a1d3147eb42279eb5bb08b48cc1f5a74a45d4b9))
* **mobile:** try the blue-sky rider banner (v2); the original asset is kept ([33b09f8](https://github.com/annuai/myto-trails/commit/33b09f8e0063141ed39356854311d93d8e3e8c1b))
* **mobile:** white Myto logo in the bottom left of the ride card ([9298bb6](https://github.com/annuai/myto-trails/commit/9298bb605bab80bc191b9ca8012bfd5cfd194b3b))
* one product version (0.8.0), bumped by a release PR you merge, with a drift check ([9f1d793](https://github.com/annuai/myto-trails/commit/9f1d793b398fb3184dcdc30990e1c315bb0102fc))
* open country by country, with every other country coming soon ([3de0330](https://github.com/annuai/myto-trails/commit/3de033074c2c14c03c6569e4ac1b1c7fb417a489))
* rider reports on trail pages, API timeout, cache that survives a restart, repeat a club ride ([ba4867f](https://github.com/annuai/myto-trails/commit/ba4867f49f99e26a16e3d76a6966cfe91610b2c3))
* **web:** account deletion page and action ([c85b52b](https://github.com/annuai/myto-trails/commit/c85b52bd2997f8970310bc937de4d501b3ea92dd))
* **web:** cache public API reads for up to a day ([0504d8d](https://github.com/annuai/myto-trails/commit/0504d8daea49ade8b9b6e51e2bff7742e7bb3181))
* **web:** cache trail search results that do not use the rider's position ([07d32ed](https://github.com/annuai/myto-trails/commit/07d32ed395dc1ced0a3baef6bc2aebb8afc8db3d))
* **web:** delete an account and its personal data (service, DELETE /api/v1/me) ([4e9cf1c](https://github.com/annuai/myto-trails/commit/4e9cf1cac6bd998c0b23e2129fe6b51fa3747170))
* **web:** find the group ride a club's riders can join ([de4c4ae](https://github.com/annuai/myto-trails/commit/de4c4aea218825b8e607142761356353a4618733))
* **web:** footer shows version and Proudly made in India ([1cf87fe](https://github.com/annuai/myto-trails/commit/1cf87fe7c264d8ad0643acb382d874d8c64313c1))
* **web:** group ride invite page ([ff0e4c5](https://github.com/annuai/myto-trails/commit/ff0e4c56d0581ef780bbd9639fac6dc3b0a3d60a))
* **web:** per-route cache policy for /api/v1 with ETag and private responses for tokens ([76b9060](https://github.com/annuai/myto-trails/commit/76b906010fc22d56cd05b518cf2e0f0e51860fbe))
* **web:** ride companion API and pages ([209deaa](https://github.com/annuai/myto-trails/commit/209deaa91dcf3e29597c6c74c13723b4b3cb61d3))
* **web:** search and page the club list ([862d442](https://github.com/annuai/myto-trails/commit/862d442f3474c95c8d318cc4aaabed29ca2ea481))
* **web:** suggestions are cached at the CDN ([14b5fb0](https://github.com/annuai/myto-trails/commit/14b5fb0c551bf79f00229f1eef23c5032bc014e2))
* **web:** Terms, Privacy and About read the shared text ([e607987](https://github.com/annuai/myto-trails/commit/e6079877bb43d43ae799382e1afc8866d9ecdd0c))


### Bug Fixes

* **ci:** make colour, version and mobile typecheck pass on a clean checkout ([d5bf60a](https://github.com/annuai/myto-trails/commit/d5bf60a7f4e362a631bfff48da4f8d6ed5d496c7))
* **domain:** Privacy text now matches what the code stores ([d608b0b](https://github.com/annuai/myto-trails/commit/d608b0bc06c0c09fb69cf4c12d54edf21e871f35))
* **mobile:** clear all 102 lint errors so CI's lint step passes ([34bfad9](https://github.com/annuai/myto-trails/commit/34bfad95b22d348ed78f04b087f1b337203ff160))
* **mobile:** clear all 102 lint errors so CI's lint step passes ([99850e1](https://github.com/annuai/myto-trails/commit/99850e1e210e8cb2eb7dab5b398f757d9684c790))
* **mobile:** journal and live-ride screens use the design tokens ([403ff32](https://github.com/annuai/myto-trails/commit/403ff32a0887a3b14da1f88afea52c7d854604e3))
* **mobile:** one page rhythm token, and drop the duplicate View ride story button ([fc9c77a](https://github.com/annuai/myto-trails/commit/fc9c77a18b8ab97de313c7da0d3c46e83a787e42))
* **mobile:** Pause and Resume icon and text are the card's red on their white button ([7b4cd91](https://github.com/annuai/myto-trails/commit/7b4cd914bf0bcf0d616bed5e485f22b809246196))
* **mobile:** pronunciation text and speaker sit together ([36d9cc9](https://github.com/annuai/myto-trails/commit/36d9cc9f08611732c245c744c77f5a68547d50ff))
* **mobile:** ride card draws a real map; footer image at the phone's own pixel density ([65b5233](https://github.com/annuai/myto-trails/commit/65b523379de81a782e2453bef4ce407679e6f249))
* **mobile:** ride card route shows above the map; area map for hidden routes; footer fade ([0b40e7d](https://github.com/annuai/myto-trails/commit/0b40e7d6a9bd6938bf6e720378946d333f346e2d))
* **mobile:** rider banner is as wide as its page, not the window ([6186f24](https://github.com/annuai/myto-trails/commit/6186f24fa0fcaf6b041984bc2a28bde141451b5f))
* **mobile:** share card map is light ([faef518](https://github.com/annuai/myto-trails/commit/faef51843abd564531d13cf383ec44035e507d31))
* **mobile:** sign in from a group-ride invite and come back to it ([a8f7030](https://github.com/annuai/myto-trails/commit/a8f7030e4631ff70621ac751553c1a4232a16bcf))
* **mobile:** the iOS app reports its real version (0.8.0) and the release bot keeps it in step ([0305d51](https://github.com/annuai/myto-trails/commit/0305d51fc9723d41af31ca4577d08b4ad6a28803))
* **mobile:** white stop icon on the Hold to stop button ([5a4567d](https://github.com/annuai/myto-trails/commit/5a4567d8421baa51642731c1f99d0535f15b8675))
* **mobile:** You page footer stays fixed and is revealed; tab bar stays hidden at the end ([e0f08f6](https://github.com/annuai/myto-trails/commit/e0f08f6e16751645462e007725ed09a16de511ac))
* **web:** make the database tests pass again, and fix region search suggestions ([48e66bd](https://github.com/annuai/myto-trails/commit/48e66bd75b7d3a52dc56d5f778c24dcdf731a1e5))
* **web:** make the database tests pass again, and fix region search suggestions ([878ca6c](https://github.com/annuai/myto-trails/commit/878ca6c77d461c7277e04fd3c8c69d5e36929e46))
* **web:** near-me API searches stay private; every API response varies on Origin ([1b3e381](https://github.com/annuai/myto-trails/commit/1b3e381a2a004648586c44b5d241bcb4d57c279b))
* **web:** re-evaluate cached trail search results against the request time ([a798967](https://github.com/annuai/myto-trails/commit/a7989678435c67806b51888ae182ffe9435aa4c1))
* **web:** ridden endpoints for the app; overdue email retry; daily check-in sweep ([87932b4](https://github.com/annuai/myto-trails/commit/87932b4cef167d897f8d520f6f4d2668ecb20966))
* **web:** sitemap query groups by country ([29b57d2](https://github.com/annuai/myto-trails/commit/29b57d2bb6022973b3caca219dab626b52f97769))
* **web:** the bike test's uploaded photo has a role, as real uploads do ([8c213d6](https://github.com/annuai/myto-trails/commit/8c213d6fe1d1d328ee217adee28dc874e640b30a))
