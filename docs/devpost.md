# Devpost submission text

For Raj to review, edit and paste. Every model number comes from `web/data/` or `docs/methods.md`.

**Project title:** The Hot Shower Problem

**Tagline:** How one degree of warmth can silence a damaged nerve, and how cooling can bring its signal back.

**Try it:** https://rajarshi51382.github.io/hot-shower-problem/

**Code, data and methods:** https://github.com/rajarshi51382/hot-shower-problem

**Built with:** Python, NumPy, Numba, JavaScript, HTML, CSS, SVG, GitHub Pages

**Video link:** [TO ADD once Raj uploads it]

**Photos:** [TO ADD from the final live site]

**If the scroll version is live when you submit,** replace the "A short story" bullet under "What we built" with: "**A scroll story** that follows one signal along a damaged nerve as it warms and cools."

Paste everything below this line into the description. It can be pasted as it is.

---

## Motivation

Someone with multiple sclerosis (MS) steps into a hot shower, and their vision blurs. They cool down, and it clears.

This is called Uhthoff's phenomenon. Reviews estimate that 60 to 80% of people with MS notice temporary worsening with heat [1, 2]; a patient charity puts it at about 6 in 10 [23]. It can be frightening, because it can feel like new damage. Heat-related worsening is not usually due to new MS damage [23].

We wanted anyone to be able to see how that can happen, by warming a simulated nerve and watching its signal stop and return.

## Scientific background

Nerve fibers are wrapped in myelin, which helps electrical signals travel. MS damages myelin. A fiber that has lost some can still carry signals, but with little to spare.

Warmth makes each electrical pulse shorter [6], so it gives less push to the next part of the fiber. A healthy fiber has push to spare. A damaged one may not. In experiments on rats, warming by only 0.5 °C reversibly blocked signals at some damaged segments of nerve fibers [4]. A 1974 computer model linked the blocking temperature to the amount of myelin lost [8].

Why heat does this is still debated. Some studies point to potassium channels [5, 9]. A 1994 review points mainly to sodium channels shutting off sooner [6].

So the basic effect is not our discovery. What we add is an interactive map of temperature, myelin damage and potassium-channel block, with its uncertainty and its failed checks shown beside it.

## What we built

- **A short story** about Maya, a made-up person with MS, whose sight blurs in the shower and clears as she cools.
- **A simulator** where you set the damage, the temperature and the share of potassium channels blocked, and watch whether the signal arrives.
- **A failure map** showing the temperature at which each nerve first fails.
- **Three challenges** where you guess first, then test your guess.
- **"How sure are we?"**, which shows 50 versions of the model side by side.
- **A list of every check we ran**, including the ones the model failed.

## Methodology

We built a computer model in Python of one nerve fiber with 15 nodes, the gaps in the myelin where the signal is renewed. It uses Hodgkin-Huxley type equations [16] and published channel rates [17]. We removed myelin from both ends of three neighboring segments, then sped up the channels with temperature using published factors.

For each level of damage, the model warms the fiber in steps of 0.02 °C until the signal first fails to reach the end. The website shows these precomputed results. It runs in the browser with no installation, and every number can be regenerated from the code.

## Findings

All of these are results from our model, not measurements from people.

- **One degree can decide.** With 13% of the myelin stripped from each damaged segment, the signal arrives at 37 °C and stops at 38 °C. Cooled to 37 °C, the same nerve carries its signal again.
- **More damage leaves less room for warmth.** The failure temperature falls from 41.5 °C at 8% stripped to 34.6 °C at 20%.
- **The pattern is steadier than the number.** Changing uncertain settings across 50 versions moved the failure temperature at 12% stripped anywhere from 31.7 to 44.4 °C. But in all 50, more damage meant failure at a lower temperature, at the damage levels we tested. The exact temperature is therefore not a finding.
- **Where the damage sits matters.** The same loss, 8 to 20%, spread evenly over the same three segments did not stop the signal at any temperature tested, up to 45 °C.
- **Blocking potassium channels raised the failure temperature** in our main settings, by 0.8 to 0.9 °C with a quarter of them blocked. With some other plausible settings, that benefit nearly or completely disappeared. This is a model setting, not a drug dose or treatment advice. At clinical doses, the potassium-channel blocker 4-AP did not consistently restore signals in rats' damaged nerve fibers [13].

## What the model gets wrong

We set six checks. Three passed, two failed, and one was reported without a pass mark.

- **Failed: signal speed.** The healthy fiber carries signals at 57.7 m/s, 16% slower than the bottom of the published range.
- **Failed: thin fibers.** The pattern did not hold for the thinnest fiber we tested. Thin fibers also failed only at temperatures far above body heat, and many fibers in the brain and optic nerve are thin.

The model covers one simplified fiber. It mixes sodium-channel rates from rats, potassium-channel rates from frogs, and channel densities from squid.

It also disagrees with one published simulation, in which warming helped signals through evenly damaged fibers [11]. At 12% stripped, its failure temperature came out 0.8 °C higher than our own early estimate. We did not adjust the model to hide any of these.

## Potential impact

The site can help people with MS, their families and students understand why symptoms can come and go with heat. It is free, designed for phones and laptops, and written in plain language, with keyboard and reduced-motion support.

No one outside the team has tested it yet, so we do not know how well newcomers understand it. That is the first thing we would do next.

**This is a teaching model, not medical advice.** It cannot tell anyone their safe temperature or how they would respond to a treatment. Heat can be dangerous for people with MS. Do not use heat to test symptoms.

## Use of AI

We used AI tools, including Claude (Anthropic) and OpenAI ChatGPT and Codex, for the literature search, simulation code, website, figures, reference checks and drafting, including this description. The team is responsible for the final work. AI tools compared citations with Crossref, PubMed and Europe PMC records and mostly read abstracts. They read parts of some papers, but none in full.

## References

The numbers match the reference list on the site.

1. Davis SL, Jay O, Wilson TE. Thermoregulatory dysfunction in multiple sclerosis. *Handb Clin Neurol.* 2018;157:701-714. [doi:10.1016/B978-0-444-64074-1.00042-2](https://doi.org/10.1016/B978-0-444-64074-1.00042-2)
2. Christogianni A, Bibb R, Davis SL, et al. Temperature sensitivity in multiple sclerosis: an overview of its impact on sensory and cognitive symptoms. *Temperature.* 2018;5(3):208-223. [doi:10.1080/23328940.2018.1475831](https://doi.org/10.1080/23328940.2018.1475831)
3. Davis SL, Frohman TC, Crandall CG, et al. Modeling Uhthoff's phenomenon in MS patients with internuclear ophthalmoparesis. *Neurology.* 2008;70(13 Pt 2):1098-1106. [doi:10.1212/01.wnl.0000291009.69226.4d](https://doi.org/10.1212/01.wnl.0000291009.69226.4d)
4. Rasminsky M. The effects of temperature on conduction in demyelinated single nerve fibers. *Arch Neurol.* 1973;28(5):287-292. [doi:10.1001/archneur.1973.00490230023001](https://doi.org/10.1001/archneur.1973.00490230023001)
5. Howells J, Czesnik D, Trevillion L, Burke D. Excitability and the safety margin in human axons during hyperthermia. *J Physiol.* 2013;591(12):3063-3080. [doi:10.1113/jphysiol.2012.249060](https://doi.org/10.1113/jphysiol.2012.249060)
6. Smith KJ. Conduction properties of central demyelinated and remyelinated axons, and their relation to symptom production in demyelinating disorders. *Eye.* 1994;8(2):224-237. [doi:10.1038/eye.1994.51](https://doi.org/10.1038/eye.1994.51)
7. Koles ZJ, Rasminsky M. A computer simulation of conduction in demyelinated nerve fibres. *J Physiol.* 1972;227(2):351-364. [doi:10.1113/jphysiol.1972.sp010036](https://doi.org/10.1113/jphysiol.1972.sp010036)
8. Schauf CL, Davis FA. Impulse conduction in multiple sclerosis: a theoretical basis for modification by temperature and pharmacological agents. *J Neurol Neurosurg Psychiatry.* 1974;37(2):152-161. [doi:10.1136/jnnp.37.2.152](https://doi.org/10.1136/jnnp.37.2.152)
9. Ganguly M, Jenkins MW, Jansen ED, Chiel HJ. Thermal block of action potentials is primarily due to voltage-dependent potassium currents: a modeling study. *J Neural Eng.* 2019;16(3):036020. [doi:10.1088/1741-2552/ab131b](https://doi.org/10.1088/1741-2552/ab131b)
10. Yu Y. Temperature-fastened sodium inactivation accounts for energy efficient cortical action potentials in mammalian brains. *BMC Neurosci.* 2012;13(Suppl 1):P5. [doi:10.1186/1471-2202-13-S1-P5](https://doi.org/10.1186/1471-2202-13-S1-P5)
11. Zlochiver S. Persistent reflection underlies ectopic activity in multiple sclerosis: a numerical study. *Biol Cybern.* 2010;102(3):181-196. [doi:10.1007/s00422-009-0361-2](https://doi.org/10.1007/s00422-009-0361-2)
12. Bostock H, Sears TA, Sherratt RM. The effects of 4-aminopyridine and tetraethylammonium ions on normal and demyelinated mammalian nerve fibres. *J Physiol.* 1981;313:301-315. [doi:10.1113/jphysiol.1981.sp013666](https://doi.org/10.1113/jphysiol.1981.sp013666)
13. Smith KJ, Felts PA, John GR. Effects of 4-aminopyridine on demyelinated axons, synapses and muscle tension. *Brain.* 2000;123(1):171-184. [doi:10.1093/brain/123.1.171](https://doi.org/10.1093/brain/123.1.171)
14. Goodman AD, Brown TR, Krupp LB, et al. Sustained-release oral fampridine in multiple sclerosis: a randomised, double-blind, controlled trial. *Lancet.* 2009;373(9665):732-738. [doi:10.1016/S0140-6736(09)60442-6](https://doi.org/10.1016/S0140-6736(09)60442-6)
15. Stuart AE. Neurons in Action in Action: educational settings for simulations and tutorials using NEURON. *Brains, Minds & Media.* 2008;3:bmm1401. [Archived copy](https://dipp.archiv.hbz-nrw.de/journals/mp_/https://www.brains-minds-media.org/archive/1401)
16. Hodgkin AL, Huxley AF. A quantitative description of membrane current and its application to conduction and excitation in nerve. *J Physiol.* 1952;117(4):500-544. [doi:10.1113/jphysiol.1952.sp004764](https://doi.org/10.1113/jphysiol.1952.sp004764)
17. Schwarz JR, Eikhof G. Na currents and action potentials in rat myelinated nerve fibres at 20 and 37 degrees C. *Pflugers Arch.* 1987;409(6):569-577. [doi:10.1007/BF00584655](https://doi.org/10.1007/BF00584655)
18. Woo J, Miller CA, Abbas PJ. The dependence of auditory nerve rate adaptation on electric stimulus parameters, electrode position, and fiber diameter: a computer model study. *J Assoc Res Otolaryngol.* 2010;11(2):283-296. [doi:10.1007/s10162-009-0199-2](https://doi.org/10.1007/s10162-009-0199-2)
19. Sherratt RM, Bostock H, Sears TA. Effects of 4-aminopyridine on normal and demyelinated mammalian nerve fibres. *Nature.* 1980;283(5747):570-572. [doi:10.1038/283570a0](https://doi.org/10.1038/283570a0)
20. Frankenhaeuser B, Moore LE. The effect of temperature on the sodium and potassium permeability changes in myelinated nerve fibres of *Xenopus laevis*. *J Physiol.* 1963;169(2):431-437. [doi:10.1113/jphysiol.1963.sp007269](https://doi.org/10.1113/jphysiol.1963.sp007269)
21. Hennings K, Arendt-Nielsen L, Andersen OK. Breakdown of accommodation in nerve: a possible role for persistent sodium current. *Theor Biol Med Model.* 2005;2:16. [doi:10.1186/1742-4682-2-16](https://doi.org/10.1186/1742-4682-2-16)
22. Frohman TC, Davis SL, Beh S, Greenberg BM, Remington G, Frohman EM. Uhthoff's phenomena in MS: clinical features and pathophysiology. *Nat Rev Neurol.* 2013;9(9):535-540. [doi:10.1038/nrneurol.2013.98](https://doi.org/10.1038/nrneurol.2013.98)
23. MS Trust. Heat sensitivity and MS (Uhthoff's phenomenon). Web page, accessed 29 December 2026. [mstrust.org.uk/node/870](https://mstrust.org.uk/node/870)
24. Hales JP, Lin CS, Bostock H. Variations in excitability of single human motor axons, related to stochastic properties of nodal sodium channels. *J Physiol.* 2004;559(3):953-964. [doi:10.1113/jphysiol.2004.068726](https://doi.org/10.1113/jphysiol.2004.068726)
25. Tarnaud T, Joseph W, Martens L, Tanghe E. Dependence of excitability indices on membrane channel dynamics, myelin impedance, electrode location and stimulus waveforms in myelinated and unmyelinated fibre models. *Med Biol Eng Comput.* 2018;56(9):1595-1613. [doi:10.1007/s11517-018-1799-y](https://doi.org/10.1007/s11517-018-1799-y)
26. Madzak R. Mathematical models for action potential propagation in unmyelinated nerve fibres of warm blooded animals. Diploma thesis, TU Wien; 2010. [Repository record](https://repositum.tuwien.at/handle/20.500.12708/10286)
27. McIntyre CC, Richardson AG, Grill WM. Modeling the excitability of mammalian nerve fibers: influence of afterpotentials on the recovery cycle. *J Neurophysiol.* 2002;87(2):995-1006. [doi:10.1152/jn.00353.2001](https://doi.org/10.1152/jn.00353.2001). Model code: ModelDB 3810.
28. Frijns JHM. Cochlear implants: a modelling approach. Doctoral thesis, Leiden University; 1995.
