# Autolite — design notes

## Where the prototype is

**App shell.** Opening the game shows a title screen over a live race of rivals (attract mode;
the course, weather and the car the camera follows keep changing). Tapping starts the music and
goes to the main menu: Play/Continue, Profiles, Settings, Credits. The same rival race keeps
running behind every menu.

- **Profiles**: several named drivers per device (names up to 14 letters). Each profile has
  its own garage. Create, rename, switch, delete.
- **Transfer codes**: a profile's whole save as one code of about 40–60 characters
  (Crockford base32 in groups of five, with a checksum that catches typos). Copy or share it,
  paste it on any device to load the profile there. No server: the code is the save.
- **Settings**: music and sound volume, engine sound, vibration, shadows, and *Erase all data*
  (type ERASE to confirm) which deletes every profile and setting on the device.
- **Sound**: menu and race music are synthesised in the browser; Kenney sound effects for
  taps, buying, passes, failed passes, push, skills, wrecks and the finish; an engine note
  that follows your speed. On iPhone, the silent switch mutes it.

**Race actions.** One big action button changes with the moment:
- **Overtake** (yellow) from up to 14 m back; odds drop 2% per metre beyond close range.
- **Pressure** (grey) when there's no room: sitting within 10 m fills the rival's *rattled*
  meter (faster with your Racecraft against their Nerve). Full = a mistake: they run wide for
  2.5 s and odds against them jump +20%. Pressure also adds up to +10% on its own.
- **Block** (red, pulsing, 1.6 s timer) when a rival attacks you: tap to shut the door
  (−25% minus your Nerve on their odds). Blocks and defends are counted for medals and contracts.
- **Push** (cyan) on a clear road: +12% top speed and +7% grip for 4 s, triple tire wear,
  7 s recharge.
- **Pace** (no nitro, as in MF Ghost: it's all the car and the driver): Save (−3% speed, half
  the tire wear), Steady, or Attack (+3% speed, 1.7× wear). Rivals manage their tires too.

**Race extras.** Minimap, commentary ticker (two callers), rival chatter in character
(Aggressive, Defensive, Clean, Showboat, Ace), comic pop-ups (PASS, combos, RATTLED, DENIED,
DRIFT 12 m, AIR!, FASTEST LAP), pass combos worth cash, fastest-lap bonus, photo-finish
slow motion, FINAL LAP banner, pause menu, fast-forward (switches itself off when action
comes), first-time tips, sunset weather, street lamps that light up at night and dusk,
guardrails on the outside of bends, hairpin warning signs, denser roadside scenery,
post-race stats (overtakes, blocks, combo, best lap, top speed, drift). Speeds are shown
scaled to real-car figures, in km/h or mph.

**Medals** (14 one-off achievements with cash rewards) and a **daily challenge** (the same
course, twist and rivals for everyone each day, paid once per day for the top 3).

**Courses with hills.** Every road course climbs and falls (mountain and snow passes most,
the lake least); climbs cost speed by power-to-weight, descents give a little back, and cars
pitch with the slope. The land is a height grid that meets the road and rises away from it
(canyon walls in the desert, hillsides in the mountains). Where the road leaves the ground there
are bridge pillars; the desert canyon and seaside highway have a **broken-bridge jump** over a
ravine (cars fly, land with sparks); the mountain, snow pass and city have a **tunnel** (an
open gallery so you can still see the cars). New places: **snow pass** (ice: less grip, longer
drifts), **desert canyon** (sand: tires wear 30% faster), **city expressway** (night, towers,
an elevated viaduct).

**Drivers.** Every profile is one driver you build up. At creation you pick a look (an
anime-style portrait drawn in code: hair, eyes, extras) and a driving style: All-rounder,
Racecraft, Drifter, Brawler or Technician, each with its own stats and signature skill.
Rivals have portraits too, shown in cut-ins, lists and story scenes.

**Cars.** Paint, carbon hood and roof, spoiler, underglow, and now a **race number** (doors and
roof) and a **livery** (twin stripes, flames, lightning, checkers, sakura, tiger) in six colours,
projected onto the body. Turbo gives harder acceleration and a little top speed.

**Seasons (the roguelite run).** A season is a **branching map** of ten steps: race, pit stop,
race … the final race, then a **nemesis duel**. Each step has 2–3 nodes linked to the next, so
the road you pick decides what you meet: races (course + twist), pit shops, events, rest stops
(repair, +1 reroll) and **duels** (1-on-1: one run chasing, one leading; the chaser wins a run by
getting past, the leader by finishing 1 s clear; level after two runs goes to sudden death).
Story scenes before races and duels: the nemesis and rivals talk, and rivals **remember**: rattle
or block one three times and they hold a grudge (more aggressive, marked 😠). **Boons** now
include cursed ones (Glass Cannon, Hothead, Hungry Tires, All-In: big upside, real cost) and
**combos** (Apex Predator, Rocket Run, Silk Hands, Torque Monster, Berserker …) when two boons
pair up. After your first title, **Heat** levels 1–5 make seasons harder for more Fame and cash.
**Highlights:** after a race, replay your best moment in slow motion, and share a result card.

**Cars and customization.** Twelve cars: Hot hatch (start), Family sedan, Street cab, Trail
SUV, Sports sedan, Rally SUV, Race car, Wedge GT, Interceptor, Prototype, Speedster, Formula
(open-wheel). White stock cars (the Interceptor) repaint through their white panels. Paint (plus unlocked
nemesis paints) in four finishes (gloss, metallic, pearl, matte), tinted windows, carbon hood and
roof, spoiler (wing or ducktail, painted to match), underglow, boost-flame colour, race number
(doors and roof, on the nose of open-wheelers) and nine liveries (stripes, GT stripe, flames,
lightning, checkers, sakura, tiger, waves, rising sun) projected only onto painted body panels,
and rim colours (the hubs are found inside each axle's tyre outline). The car list shows a
rendered picture of every car, styled for the ones you own. **Setup** (free): gearing short/balanced/long (acceleration and hills vs top speed) and
suspension soft/road/stiff (wet, ice and sand vs dry tarmac); rivals set up for the road too.
The garage shows the car on a lit turntable you can spin.

**Cast.** 40 rival names and 12 nemeses (Kaito, Reina, Ryuji, Mika, Takeshi, Yuna, Haruki, Akane,
Jin, Luna, Kenji, Sora), each with a fixed gender and, for nemeses, a signature look and livery.
A new driver whose typed name is a common first name gets a face of that name's gender by default.

**Roads.** Ten kinds: mountain pass, hairpin touge (serpentine legs), forest loop (dense,
rolling woods), snow pass, desert canyon, lake road, island coast, seaside highway, city
expressway and the race circuit. Red-and-white kerbs on tight bends. Nature colours are warmed
from Kenney's teal toward greens and greys, and every tree gets its own shade; rocks wear sand
in the desert and snow caps on the pass. Once the camera angle is known, tall buildings, houses
and roadside trees on the camera's side of the road are cleared so nothing hides the race.

**Atmosphere.** Fog weather (and a Mountain Mist twist), snowfall on the snow pass, dust in the
canyon, surface-coloured drift spray, autumn mountain passes, mountainside terrain, grandstands
and pit tents at every start with a checkered line, lake lilies and campsites, beach umbrellas,
desert ruins, falling leaves in the woods and autumn passes, blossom by the lake, rain spray
behind fast cars. A soft sound bed: birdsong in green places, crickets at night, wind on snow
and sand. Three commentators. Events include a car meet and a fortune teller. Body roll, weight transfer and road bounce on every car. Five songs (title, two
race themes, night, duel), synthesized tire screech, pass whoosh and crowd cheers.

**Feedback.** Running lap timer, track records per course and length, podium with portraits,
confetti, cash count-up, speed vignette, worn-tire warning, quick duels from the garage, 24 medals. Save codes are version 8 (stacked liveries, number fonts, sponsor stickers); older codes still load.

**Older season notes.** From the garage, *Start a season*: five rounds against the
same nine rivals, led by a **nemesis** (a named ace with a title, a signature skill, a magenta
cut-in and lines when they pass you or you pass them). Before each round you pick one of two
**route cards**: a course plus a twist (Big Purse ×2 prize, Grudge Match: beat the nemesis
for $250 but they get +1 everything, Reverse Grid, Sprint, Endurance, Storm: rain and double
points, Midnight Run: night and +50% prize). The final always offers a Grudge Match.
Points 25-18-15-12-10-8-6-4-2-1. Each round has a **cut**: top 8, then 7, 6, 5; miss it or
wreck and the season ends. Make it and you **draft a boon** (1 of 3, run-only, some stack):
Short Gears (Turbo +1), Gambler's Spirit (+1 Risk), Late Apex / Full Throttle (+8% overtakes
in bends / on straights), Tuned Ignition, Sticky Rubber, Roll Cage, Iron Nerves, Ghost Line,
Tire Whisperer, Crowd Favourite (+40% prize), Pit Crew (repairs), Borrowed Technique (a
skill for the season). Rivals sharpen a little every round. Cash, cars and upgrades always
stay with you (the meta progression); boons end with the season. Seasons earn **Fame**
(rounds survived, wins, finishing, the title) and Fame sets your **rank**: Rookie, Challenger,
Contender, Ace, Legend; each rank is one boon reroll per season. Quick races (no season)
are still in the garage. Between rounds: a **pit shop** (two boons for cash), and often an
**event** with choices: sponsor contracts (podium, 3 overtakes, clean race, beat the nemesis,
block 2 attacks), a back-alley tuner, a rival's bet, an old mechanic, a midnight practice run,
paddock rumours. Beat the nemesis in a round to unlock their paint. Storm Front starts dry and
the rain arrives on the final lap. A *FINAL LAP* banner marks the last lap.

**Qualifying and the rolling start** (as in MF Ghost). Before each race every car runs one
flying lap alone on the same speed model as the race, with a little driver inconsistency
(less with more Control). The fastest starts at the front. The field then rolls off single
file behind the start line at pace (about 32 km/h on the speedo), with no passing, Push or
Risk. When the last car crosses the line it goes green and everyone is off. Courses are about
35% longer to make room for this.

**Traffic.** Cars never jump on screen: a car that gets too close to the one ahead is held to
its speed and, if they would touch, eased back over a few frames. A car alongside another
drops in behind early when the road ahead closes to single file (looking further ahead the
faster it goes). Rivals pick their moments: they wait behind for a while, only go for it when
the odds are good enough for their Nerve and there's room, and wait several seconds before
trying again. A failed move usually means the defender shuts the door and the attacker lifts;
actual contact (sparks, damage) happens about a third of the time, more with low Control, in
the rain or with Risk on.

**Road widths.** Single-file squeezes are short pinch points; most of every course fits two
cars side by side (mountain pass about 12% single-file, lake 9%, island 5%, seaside 3%), and
any straight stretch of 25 m widens to a passing place.

`race.html` plays one race: 10 cars on a generated public-road course (mountain pass, lake,
island coast, seaside highway, or a race circuit). Cars drive themselves; the player taps
**Overtake** when stuck behind someone, **Push** on a clear road, **Pace** for tires and 1 **Risk** boost.
Overtake odds use the formula below. Damage, laps, results and prize money work.

Between races you're in the **garage** (saved in the browser):

- **Car**: upgrade Engine, Tires (Grip) and Armour, +1 at a time; each level costs more.
- **Driver**: train Racecraft, Control and Nerve the same way.
- **Showroom**: buy faster cars (Hot hatch → Sports sedan → Race car → Prototype), each with
  its own base stats; upgrades belong to the car they were bought for.
- **Damage** carries over from race to race and costs cash to repair; it lowers top speed,
  and a car that reaches 100% is out of the race.
- Rivals get tougher every few races.

There is no fuel: every car always has enough for the race.

### Driving systems

- **Drift** (driver stat): in tight bends (under ~18 m radius) a car slides, carrying up to ~20%
  more speed through hairpins. How well depends on Drift, the car's layout (rear-drive slides,
  all-wheel drive grips), weight (light cars slide more) and the Drift King skill. Sliding wears
  tires faster. Shown with the car angled into the bend, tire smoke and skid marks.
- **Weight**: lighter cars accelerate and corner better. Carbon hood (-40 kg) and roof (-30 kg)
  save weight; a spoiler adds 10 kg.
- **Drive layout**: front-drive is planted (+grip), rear-drive drifts, all-wheel drive grips most.
- **Spoiler**: +5% cornering grip, -3% top speed.
- **Tires**: Soft (+1.5 grip, wears ~70% per race), Medium, Hard (-1 grip, ~18%). Worn tires
  lose up to 3 grip. Chosen in the garage before each race; shown in the HUD.
- **Turbo**: harder acceleration out of bends and a little top speed per level (two levels).
- **Weather**: rain costs everyone 2 grip and 5% overtake odds and makes contact hurt more;
  night is dark, with headlights and brake lights.
- **Contact**: a failed overtake throws sparks and damages both cars (the attacker more).

### Driver skills (equip 2, bought in the garage)

| Skill | Effect | Triggers a cut-in when |
| --- | --- | --- |
| Late Braker | +12% to overtakes into a bend | you try a pass into a bend |
| Inside Line | squeezes past on tighter roads, +5% in bends | you take a gap others couldn't |
| The Wall | rivals have -12% trying to pass you | someone tries to pass you |
| Slipstream Master | stronger tow; 3 s of draft fires a 3 s surge | the surge fires |
| Drift King | +2 drift ability | a big drift starts |
| In The Zone | once, on the last lap when stuck: every stat +2 for 6 s | it fires |

Rivals carry skills too (more often as you progress), and theirs cut in when used on you.

### Big moments

Cut-in banners for skills, slow motion when you're side by side with someone for over a second
("battle") and for photo finishes, sparks on contact, speed lines during Push, surges and the Zone.

### Style (cosmetic)

Paint (11 colours), carbon hood and roof (which also save weight), spoiler, underglow in four
colours. Rivals get random liveries.

Not built yet: the run structure (legs, unlocks), driver perks, rival identities that persist,
and elevation on mountain roads.

Overtaking needs room: the car being passed moves over, so a pass needs the road to stay about
two cars wide for the next ~14 m (three wide if someone is alongside). Every straight of 25 m or
more is widened into a passing place, and the start is on the widest straight. The button says
how far the next passing place is. (Nitro was removed: racing is about the car and the driver.)
tucked in behind someone on a straight you get a slipstream (+6% speed).

Courses are public roads, not race tracks: widths drift between one lane and about 3.5 cars,
so on narrow stretches the field runs single file and passing has to wait for the road to open.

A racing roguelite for phones, played as an HTML web app. You build the car and
driver between legs; the race runs itself, and you step in with a few timed taps.

## Run structure

1. Pick a driver (each has a perk and a chassis).
2. Race a leg. The car drives itself; you tap Overtake, Push, Pace or Risk.
3. Earn cash from your finishing place.
4. Pit stop: repair, buy tires and parts.
5. Repeat for each leg: Summer → Desert → Winter → Highway (boss leg).

Damage acts as health: a wrecked car ends the run.

## Stats (1–10)

**Driver** (trained between runs and kept)

| Stat | What it does |
| --- | --- |
| Racecraft | Overtaking and defending |
| Control | Speed kept through curves; avoids crashes in traffic |
| Nerve | Performance under pressure (heavy damage, cops); boosts Risk moves |

**Car** (bought with cash during a run, reset at the end)

| Stat | What it does |
| --- | --- |
| Engine | Top speed and acceleration (straights) |
| Grip | Tires. Matters on curves; wears down each leg |
| Armour | Damage taken before the run ends |

Each driver stat pairs with a car
stat (Racecraft–Engine, Control–Grip, Nerve–Armour).

## Overtake chance

Start at 50%, then:

- +5% per point of Racecraft above the rival
- On a straight: +3% per point of Engine advantage
- On a curve: +3% per point of Grip advantage and +3% per point of Control advantage
- −10% in heavy traffic, +10% if the rival is damaged
- Clamp to 10–90%

Example: Racecraft 6 vs 4, Engine 5 vs 7, on a straight → 50 + 10 − 6 = **54%**.

A failed overtake costs some speed and a little damage, and the rival turns
defensive (−10% on your next attempt against them).

## Drivers (placeholder perks — art to be redone in low-poly 3D)

| Driver | Perk | Chassis |
| --- | --- | --- |
| Lemon | Steady Hands: overtakes on curves +10% | TBD |
| Carrot | Root Down: 25% less damage from failed overtakes | TBD |
| Cherry | Daredevil: overtakes +15%, fails cost double speed | TBD |
| Slime | Slick Trail: rivals behind lose grip | TBD |
| Cop | Siren (unlocked by winning with every other driver) | TBD |

Rivals are generated: a car model, a driver, a random
name and random stats.


## Second December batch

**Feel.** Brighter moonlit nights; street lamps on in the rain, with long reflections on the wet
road. The follow camera looks down the road and pulls back for hairpins. Each car has an engine
voice (V8 rumble, race scream, buzzy four). A *perfect tap*: the overtake button glows gold for
0.8 s after a rival cracks; tapping then adds 15%. Drivers gather themselves after a mistake.

**Roguelite.** Classes picked each season (Drifter, Slipstreamer, Brawler after one season,
Blocker after a title): a starting boon, a stat lean, and a favoured boon pool. Rivals remember
you across seasons (`profile.rivals`); up to three return, stronger, with grudges intact, and one
with a three-season history can rise to nemesis. An unlock ladder (classes, Speedster at 1 title,
Formula at 2, gold paint at 5 seasons, chrome at 3 titles) shows the next step on the season
card. A weekly hunt: one seeded race a week with a rule (Glass Cars, Night Storm, Drift Kings,
No Push, The Hunter), paying up to $1,000 and a sponsor sticker.

**Content.** Cliff road (high above the sea, rock tunnels) and Night harbour (procedural
container stacks and gantry cranes, trucks on the quay). Time trials on a fixed road per course
and length, racing your best-lap ghost with a live gap; ghost codes (`GH1-…`) to share. Decals
2.0: up to three stacked liveries, four number fonts, sponsor stickers.

**Polish.** Photo mode after a race (orbit, filters, choose a car, clean view, save or share).
Haptic pulses on passes (Android). A first-race tutorial: Coach Kenji pauses the race to teach
overtakes, pressure, pace, blocking and risk (off in test runs with `?speed=`).
