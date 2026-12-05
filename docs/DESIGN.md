# Autolite — design notes

## Where the prototype is

`race.html` plays one race: 10 cars on a generated public-road course (mountain pass, lake,
island coast, seaside highway, or a race circuit). Cars drive themselves; the player taps
**Overtake** when stuck behind someone, and has 2 **Nitro** boosts and 1 **Risk** boost.
Overtake odds use the formula below. Fuel, damage, laps, results and prize money work.
Not built yet: the run structure (legs, pit stops, shop, unlocks), training, rival identities
that persist, and elevation on mountain roads.

Courses are public roads, not race tracks: widths drift between one lane and about 3.5 cars,
so on narrow stretches the field runs single file and passing has to wait for the road to open.

A racing roguelite for phones, played as an HTML web app. You build the car and
driver between legs; the race runs itself, and you step in with a few timed taps.

## Run structure

1. Pick a driver (each has a perk and a chassis).
2. Race a leg. The car drives itself; you tap Overtake, Nitro or Risk.
3. Earn cash from your finishing place.
4. Pit stop: refuel, repair, buy tires and parts.
5. Repeat for each leg: Summer → Desert → Winter → Highway (boss leg).

Fuel and damage act as health: run out of either and the run ends.

## Stats (1–10)

**Driver** (trained between runs and kept)

| Stat | What it does |
| --- | --- |
| Racecraft | Overtaking and defending |
| Control | Speed kept through curves; avoids crashes in traffic |
| Nerve | Performance under pressure (low fuel, heavy damage, cops); boosts Risk moves |

**Car** (bought with cash during a run, reset at the end)

| Stat | What it does |
| --- | --- |
| Engine | Top speed and acceleration (straights). Better engines burn more fuel |
| Grip | Tires. Matters on curves; wears down each leg |
| Armour | Damage taken before the run ends |

Fuel tank size is a part you buy, not a stat. Each driver stat pairs with a car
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
| Slime | Slick Trail: rivals behind lose grip; +20% fuel use | TBD |
| Cop | Siren (unlocked by winning with every other driver) | TBD |

Rivals are generated: a car model, a driver, a random
name and random stats.
