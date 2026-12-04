# Autolite — design notes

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

## Drivers (placeholder perks)

| Driver | Perk | Chassis |
| --- | --- | --- |
| Lemon | Steady Hands: overtakes on curves +10% | Zipper (yellow) |
| Carrot | Root Down: 25% less damage from failed overtakes | Brick (green) |
| Cherry | Daredevil: overtakes +15%, fails cost double speed | Rocket (red) |
| Slime | Slick Trail: rivals behind lose grip; +20% fuel use | Stripe (blue) |
| Cop | Siren (unlocked by winning with every other driver) | Cruiser (police) |

Rivals are generated: a recoloured car body, a recoloured portrait, a random
name and random stats.
