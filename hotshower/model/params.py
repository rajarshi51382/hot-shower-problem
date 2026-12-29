"""Every number the model uses. Origins and uncertainty are listed in NOTES.md."""

from dataclasses import dataclass, replace

COEFFICIENT_SETS = ("proposal", "woo2010")
DAMAGE_PATTERNS = ("paranodal", "even")


@dataclass(frozen=True)
class Params:
    # Channel kinetics. The sets differ in two coefficients (see kinetics.py).
    coefficient_set: str = "proposal"  # "proposal" or "woo2010"

    # Temperature factors: fold change per 10 C, relative to 37 C
    q10_na_activation: float = 2.2  # m rates
    q10_na_inactivation: float = 2.9  # h rates
    q10_k_activation: float = 3.0  # n rates
    q10_conductance: float = 1.4  # all channel, leak and myelin conductances
    q10_axial_resistivity: float = 1.0  # 1 = not heated; Frijns 1995 uses 1/1.3

    # Power of the potassium gate n. A named assumption: these n rates come from a model that
    # uses 2, while conductances like gK below are defined with 4. See NOTES.md.
    node_k_power: int = 4
    exposed_k_power: int = 4

    # Geometry
    n_nodes: int = 15
    fiber_diameter_um: float = 15.0  # outside the myelin
    axon_diameter_um: float = 10.5  # inside the myelin; also the exposed membrane
    node_diameter_um: float = 10.5
    internode_length_um: float = 1500.0
    node_length_um: float = 1.0
    axial_resistivity_ohm_cm: float = 70.0

    # Damage. Segment k lies between node k and node k + 1 (nodes count from 1).
    lesion_segments: tuple[int, ...] = (7, 8, 9)
    # "paranodal": loss_pct of the segment's length is stripped, half from each end.
    # "even": loss_pct of the myelin layers is removed along the whole segment.
    damage_pattern: str = "paranodal"

    # Voltages, mV
    v_rest_mv: float = -78.0
    e_na_mv: float = 66.0
    e_k_mv: float = -88.0

    # Node membrane, S/cm2 and uF/cm2
    node_g_na: float = 3.0
    node_g_k: float = 0.08
    node_g_leak: float = 0.007
    node_capacitance: float = 2.0

    # Exposed (stripped) membrane, S/cm2 and uF/cm2
    exposed_g_na: float = 0.120
    exposed_g_k: float = 0.036
    exposed_g_leak: float = 0.0003
    exposed_capacitance: float = 1.0

    # Myelin: each layer is two membranes in series; values are per membrane
    myelin_layers: float = 145.0
    myelin_membrane_capacitance: float = 1.0  # uF/cm2
    myelin_membrane_g: float = 0.001  # S/cm2

    # Stimulus at node 1, and what counts as a signal
    stim_na: float = 5.0  # nA
    stim_ms: float = 0.05
    spike_threshold_mv: float = 50.0  # rise above rest that counts as firing

    # Numerics
    dt_ms: float = 0.001
    exposed_cells: int = 12  # compartments per stripped end
    myelin_cells: int = 20  # compartments per myelinated stretch
    t_stop_ms: float = 12.0
    record_every_ms: float = 0.01
    scan_step_c: float = 0.02  # step of the upward search; failures narrower than this can be missed

    def __post_init__(self):
        object.__setattr__(self, "lesion_segments", tuple(self.lesion_segments))
        if self.coefficient_set not in COEFFICIENT_SETS:
            raise ValueError(f"coefficient_set must be one of {COEFFICIENT_SETS}")
        if self.damage_pattern not in DAMAGE_PATTERNS:
            raise ValueError(f"damage_pattern must be one of {DAMAGE_PATTERNS}")
        if not {self.node_k_power, self.exposed_k_power} <= {1, 2, 3, 4}:
            raise ValueError("potassium gate powers must be whole numbers from 1 to 4")
        if not self.scan_step_c > 0:
            raise ValueError("scan_step_c must be positive")
        if self.n_nodes < 9:
            raise ValueError("n_nodes must be at least 9 so velocity can be measured away from the ends")
        if not all(1 <= s < self.n_nodes for s in self.lesion_segments):
            raise ValueError("lesion_segments must lie between 1 and n_nodes - 1")
        if not 0 < self.axon_diameter_um < self.fiber_diameter_um:
            raise ValueError("axon diameter must be positive and smaller than fiber diameter")

    def scaled_to(self, fiber_diameter_um: float) -> "Params":
        """Same fiber at another diameter: axon, node, internode length and myelin
        layers scale in proportion; node length and all membrane properties stay."""
        f = fiber_diameter_um / self.fiber_diameter_um
        return replace(
            self,
            fiber_diameter_um=fiber_diameter_um,
            axon_diameter_um=self.axon_diameter_um * f,
            node_diameter_um=self.node_diameter_um * f,
            internode_length_um=self.internode_length_um * f,
            myelin_layers=self.myelin_layers * f,
        )
