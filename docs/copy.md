# Site copy

For T7, T8, T9 and T12. Reference numbers match `docs/references.md`.

**Placeholders.** Text in `{braces}` must be filled from the files in `web/data/`. Do not type a result in by hand. If the final data contradicts a sentence, change the sentence.

## Opening

**Title:** The Hot Shower Problem

**Lead:** Someone with multiple sclerosis steps into a hot shower and their vision blurs. They cool down, and it clears. Why?

**Answer:** Heat does not need to injure a nerve to bring symptoms back. Nerve fibers are wrapped in myelin, which helps signals travel. A fiber that has lost myelin can be so close to failing that a little warmth stops its signal. Cooling can bring the signal back.

**Prompt:** Remove some myelin, turn up the heat, and see whether the signal arrives.

**Name for the effect:** Doctors call this Uhthoff's phenomenon [22].

## Safety statement (always visible)

> **This is a teaching model, not medical advice.** It cannot tell you what temperature is safe for you or how you would respond to a treatment. Heat-related worsening is not usually due to new MS damage, and it should settle within a few hours of cooling down [23]. If symptoms are significantly worse, don't improve after cooling, last longer, are new, or come with signs of infection, contact your GP or MS care team [23].
>
> **Heat can still be dangerous.** Symptoms can worsen quickly and severely with warming. A person may need support to prevent drowning in a hot bath, and one fatal scalding in a hot bath has been reported [6]. Do not use heat to test your symptoms.

## Interactive nerve

**Heading:** Send a signal

| Control | Label | Help text |
|---|---|---|
| `lossPct` | Myelin loss | How much myelin is stripped from the damaged stretch of this fiber. |
| `tempC` | Temperature | The temperature of the nerve itself, not of the water or the room. |
| `kBlockPct` | Potassium channels blocked | Potassium channels help end each signal. Blocking some makes the signal last longer. This is a share of channels, not a drug dose. |

**Button:** Send signal

**Results**
- Arrives: **The signal arrives.** It passed all 15 nodes at {temp_c} °C.
- Fails: **The signal fails.** It stopped after node {last_node} of 15 at {temp_c} °C.

**Node, on first use:** Nodes are the small gaps in the myelin where the signal is renewed.

**Reduced motion:** Animation is off. The result is shown in words and as a still image.

## Failure map

**Heading:** How close is this nerve to failing?

**Introduction:** Each point is a nerve with a certain myelin loss and temperature. The line marks the temperature at which the signal first fails as the nerve warms.

**Axes:** Myelin loss (%) and Temperature (°C)

**Point:** Your simulated nerve

**Band:** 37-38 °C, shown for reference

**Status**
- Below failure: This nerve is {margin} °C below its failure temperature. The signal arrives.
- At failure (margin is 0): This nerve is at its failure temperature. The signal fails.
- Above failure, signal fails: This nerve is {margin} °C above its failure temperature. The signal fails.
- Above failure, signal arrives: This nerve is {margin} °C above the temperature where its signal first fails, but in this narrow range the signal arrives again.
- `conducts_to_max`: The signal arrives at every temperature tested, up to {t_max_c} °C.
- `fails_at_min`: The signal fails at every temperature tested, down to {t_min_c} °C.

**Use the simulated result.** Take "arrives" or "fails" from the curve's `arrives` grid in `failure_map.json`, not from which side of the line the point is on. `failure_temp_c` is the lowest temperature at which the signal fails; above it there may be a narrow band where the signal returns.

**Note under the map:** These temperatures belong to one simulated fiber. They are not thresholds for a person.

## Which heat effect?

**Heading:** What is the heat doing?

**Introduction:** Warming changes several parts of a nerve at once. Let heat act on one part at a time to see how much each contributes in this model.

| Option | Label | Explanation |
|---|---|---|
| `all` | Everything | Heat acts on every temperature-sensitive part of the model. |
| `na_inactivation` | Sodium channels shutting off | Sodium channels drive the signal. Heat makes them shut off sooner. |
| `k_channels` | Potassium channels | Potassium channels help end the signal. Heat makes them respond faster. |

## Sensitivity

**Heading:** How sure are we?

**Introduction:** Some of the model's numbers are uncertain. We changed them one at a time and ran it again. If a line moves a lot, the answer depends heavily on that number.

**Row:** {label}: signal fails at 37.5 °C once myelin loss reaches {loss_at_37_5c}%.

**No value:** {label}: no failure point at 37.5 °C within the range tested.

## Checks

**Heading:** Did the model pass its checks?

**Introduction:** We set these checks before release and report every result, including any that failed.

**Statuses:** Pass, Fail, Reported (a result with no pass mark)

## What is known, and what we added

Scientists have known about this effect for decades. Computer models showed it in 1972 and 1974 [7, 8]. In 1973, warming by just 0.5 °C reversibly blocked signals at some damaged segments of rat nerve fibers [4]. In 2008, raising core temperature by 0.8 °C worsened eye movements in eight people with MS, and cooling restored them [3].

**What is still debated:** Some studies point to potassium channels as an important reason heat stops signals [5, 9]. A 1994 review points mainly to sodium channels shutting off sooner [6]. That is why you can switch the heat effects on and off here.

We did not discover this. We combined temperature, damage and channel block in one public map, let you separate the heat effects, and show how much the answer depends on uncertain numbers.

## Limits

**Numbers below come from preview data, model version `model-11d197d4`.** Recheck them with `scripts/facts.mjs` if the final data has a different version.

- This is one simulated fiber. A real nerve contains many, with different sizes and damage.
- This is a thick fiber. Many fibers in the brain and optic nerve are far thinner. When we shrank the whole model to 2 µm, even 20% myelin loss did not stop the signal until 51.6 °C, far above body temperature. So the model shows that a little heat can stop a signal, not that this is exactly what happens in the optic nerve.
- The model leaves out inflammation and repeated signals.
- Some inputs come from animal experiments, and some are uncertain.
- The potassium-channel slider does not represent a dose of 4-AP (fampridine) or any other drug. Blocking these channels at laboratory concentrations raised the failure temperature of most damaged fibers in rat experiments [12], but clinical doses did not consistently restore their signals [13].
- The damage here is local. When damage is spread evenly, another model found that warming can help signals get through [11]. In our model it depends on how far the damage spreads. With even damage along the whole fiber, warming from 21 to 42 °C let signals through more severe myelin loss. With even damage in just three segments, warming made things slightly worse.
- The exact failure temperature is uncertain. One choice about how potassium channels open moves it from 38.2 °C to 34.7 °C for the same nerve with 12% myelin loss. Some other assumptions, such as how much charge bare membrane holds, move it further. In the versions we tested, more myelin loss still meant failure at a lower temperature. Trust the pattern more than the number.
- The benefit of blocking potassium channels is less certain. It shrinks, and in some cases nearly disappears, under some assumptions about the nodes.
- Failure temperatures are model results, not measurements from people.

## AI disclosure

**Draft: the team must confirm this is accurate and complete before publishing.**

> We used AI tools, including Claude (Anthropic), {other_ai_tools}, for the literature search, simulation code, website, figures, reference checks and drafting. The team is responsible for the final work. For the reference check, AI tools compared citations with Crossref, PubMed and Europe PMC records and mostly read abstracts. They read parts of some papers, but none in full.

## Small text

- **Sample data label (whenever `meta.fixture` is true):** Sample data. These numbers are made up for testing and are not results.
- **Loading:** Loading results…
- **Data error:** The results could not be loaded. Refresh the page to try again.
- **Footer links:** Methods, References, Code
- **Page description:** An interactive model of why a little heat can stop signals in a nerve that has lost myelin.
