"""One myelinated nerve fiber that can lose myelin, warm up and have potassium channels blocked.

See NOTES.md in this folder for equations, parameter origins and known disagreements.
"""

from .fiber import MECHANISMS, Result, failure_temperature, simulate
from .params import Params

__all__ = ["MECHANISMS", "Params", "Result", "failure_temperature", "simulate"]
