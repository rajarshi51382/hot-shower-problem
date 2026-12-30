# Devpost entry: The Hot Shower Problem

For Raj to review, edit and paste. Every result comes from model version `model-11d197d4` and matches `docs/methods.md`.

**Title:** The Hot Shower Problem

**Tagline:** Why can one degree of warmth silence a damaged nerve? An interactive model of heat and multiple sclerosis.

**Project link:** https://rajarshi51382.github.io/hot-shower-problem/

**Code link:** https://github.com/rajarshi51382/hot-shower-problem

**Built with:** Python, NumPy, Numba, JavaScript, HTML, CSS, SVG, GitHub Pages

**Video link:** [TO ADD: Raj's video, once it is recorded from the final site]

**Photos:** [TO ADD: taken from the final live site, after Raj's last changes]

1. Opening screen at 37 °C, signal arrives (main image)
2. The same nerve at 38 °C, signal fails
3. Interactive nerve with the sliders
4. Failure map
5. Evidence section, with both failed checks visible
6. The page on a phone

Paste everything below this line into the description.

---

Someone with multiple sclerosis (MS) steps into a hot shower and their vision blurs. They cool down, and it clears. Our project lets you see how that could happen: strip myelin from a model nerve, warm it, and watch whether the signal still arrives.

**This is a teaching model, not medical advice.** It cannot tell anyone what temperature is safe. Do not use heat to test symptoms.

## Scientific background

Nerve fibers are wrapped in myelin, which helps electrical signals travel. MS damages myelin. In many people with MS, heat temporarily worsens symptoms, which is known as Uhthoff's phenomenon [2, 22].

A fiber that has lost myelin can be so close to failing that a little warmth stops its signal. In 1973, warming by just 0.5 °C reversibly blocked signals at some damaged segments of rat nerve fibers [4]. In 2008, raising core temperature by 0.8 °C worsened eye movements in eight people with MS, and cooling restored them [3].

Why heat does this is still debated. Some studies point to potassium channels, which help end each signal [5, 9]. A 1994 review points mainly to sodium channels shutting off sooner [6].

## Motivation

The effect is well known to scientists, but it is hard to picture. How can a nerve fail, then work again, without new injury? We wanted anyone to be able to explore that question in a browser, and to see how certain the answer is.

We did not discover this effect, and computer models showed it as early as 1972 and 1974 [7, 8]. What we added is one public map that combines temperature, myelin loss and potassium-channel block, a switch that separates the heat effects, and an open account of what the model gets wrong.

## Methodology

- **Model:** a Python simulation of one nerve fiber with 15 nodes, the gaps in the myelin where the signal is renewed. It uses equations of the Hodgkin-Huxley type [16] and channel rates measured in 1987 [17]. Heat changes how fast the channels open and close, and how easily current flows [5, 17, 21, 26].
- **Damage:** myelin is stripped from three neighboring segments.
- **Failure temperature:** for each level of damage, we warm the fiber in steps of 0.02 °C until the signal first fails to reach the last node.
- **Uncertainty:** we ran 50 cases, changing uncertain inputs to see how far the answer moves.
- **Checks:** our proposal set the four main checks before we built the final model. We report every outcome, including the failures.
- **Website:** every result is computed in advance, so the site needs no server and no installation.

## Findings

- **One degree can be enough in this model.** With 13% of the myelin stripped from each damaged segment, the signal arrives at 37 °C and fails at 38 °C. Cooling brings it back.
- **More damage means less tolerance for heat.** The failure temperature falls from 41.5 °C at 8% loss to 34.6 °C at 20%.
- **Blocking potassium channels helped with our main settings.** Blocking 25% of them raised the failure temperature by 0.8 to 0.9 °C. Under some other plausible settings, the benefit nearly or completely disappears.
- **The exact temperature is uncertain.** At 12% loss, it ranged from 31.7 to 44.4 °C across our 50 cases. The pattern held in all of them: more damage, lower failure temperature.

**Our model failed two of its checks.** Of six checks, three passed, two failed and one was reported without a pass mark.

- **Speed:** healthy signals travel at 57.7 m/s, 16% below the published range for a fiber this size.
- **Thin fibers:** the failure pattern did not hold for the thinnest fiber we tried. A 2 µm fiber with 20% loss did not fail until 51.6 °C, far above body temperature.

Many fibers in the brain and optic nerve are thin. So the model shows that a little heat *can* stop a signal, not that this is exactly what happens in the eye.

We also could not reproduce one published result. In another model, warming helped signals get through evenly spread damage [11]. In ours, it made failure slightly easier.

## Potential impact

The site could help students, families and teachers understand why symptoms can worsen with heat and then ease, and why that does not necessarily mean new damage. Its safety section also explains when to contact a doctor or MS care team, and that heat can still be dangerous.

We have not tested it with newcomers yet. That is our next step, along with modeling thinner fibers.

## Limits

- It models one simplified fiber, without inflammation or repeated signals.
- It mixes sodium-channel rates from rats, potassium-channel rates from frogs, and channel densities from squid.
- The potassium slider is not a drug dose. At clinical doses, the potassium-channel blocker 4-AP did not consistently restore signals in damaged nerve fibers [13].

## Use of AI

We used AI tools, including Claude (Anthropic) and OpenAI ChatGPT and Codex, for the literature search, simulation code, website, figures, reference checks and drafting, including this description. The team is responsible for the final work. For the reference check, AI tools compared citations with Crossref, PubMed and Europe PMC records and mostly read abstracts. They read parts of some papers, but none in full.

## References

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
