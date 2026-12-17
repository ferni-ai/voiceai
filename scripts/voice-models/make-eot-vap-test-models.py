#!/usr/bin/env python3
"""Write test ONNX models with the input/output contract of Ferni's Rust acoustic EOT
and 50 Hz VAP engines.

The weights are seeded random numbers, not a trained model. Use these files only to
test that an engine loads a model of the right shape. Never point
ACOUSTIC_EOT_MODEL_PATH or VAP_MODEL_PATH at them: an engine would report it is using
ONNX and act on noise. A real model is exported from its own checkpoint.

Mirrors `scripts/speaker/make-test-models.py`:
1. `eot-contract.onnx` (the contract `NativeAcousticEot` loads):
   - Input:  `features` float32 [1, 128] (prosodic + trailing mel summary)
   - Output: `eot_prob` float32 [1, 1]   (sigmoid end-of-turn probability in [0, 1])
2. `vap-contract.onnx` (the contract `NativeVapEngine` loads):
   - Input:  `history` float32 [1, 100, 6] (last 2.0 s @ 50 Hz: caller/agent VAD + F0/energy/lengthening/inhale)
   - Output: `logits`  float32 [1, 256]    (256 joint future activity states over next 2.0 s)

Usage:
  python3 scripts/voice-models/make-eot-vap-test-models.py --out-dir /tmp/ferni-voice-test-models
"""

import argparse
import hashlib
import os
import sys

try:
    import numpy as np
    import onnx
    from onnx import TensorProto, helper, numpy_helper
except ImportError as exc:
    print(f"Missing dependency ({exc}). Install with: pip install onnx numpy", file=sys.stderr)
    sys.exit(1)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_eot_model(out_path: str) -> str:
    rng = np.random.default_rng(42)
    w = rng.normal(0.0, 0.05, size=(128, 1)).astype(np.float32)
    b = np.array([0.0], dtype=np.float32)

    graph = helper.make_graph(
        [
            helper.make_node("MatMul", ["features", "w"], ["mm"]),
            helper.make_node("Add", ["mm", "b"], ["logit"]),
            helper.make_node("Sigmoid", ["logit"], ["eot_prob"]),
        ],
        "ferni_acoustic_eot",
        [helper.make_tensor_value_info("features", TensorProto.FLOAT, [1, 128])],
        [helper.make_tensor_value_info("eot_prob", TensorProto.FLOAT, [1, 1])],
        [numpy_helper.from_array(w, name="w"), numpy_helper.from_array(b, name="b")],
    )
    model = helper.make_model(
        graph, opset_imports=[helper.make_opsetid("", 17)], producer_name="ferni-voice-models"
    )
    model.ir_version = 8
    onnx.checker.check_model(model)
    onnx.save(model, out_path)
    return sha256_file(out_path)


def build_vap_model(out_path: str) -> str:
    rng = np.random.default_rng(43)
    w = rng.normal(0.0, 0.05, size=(6, 256)).astype(np.float32)
    b = np.zeros((256,), dtype=np.float32)

    graph = helper.make_graph(
        [
            helper.make_node("ReduceMean", ["history"], ["pooled"], axes=[1], keepdims=0),
            helper.make_node("MatMul", ["pooled", "w"], ["mm"]),
            helper.make_node("Add", ["mm", "b"], ["logits"]),
        ],
        "ferni_vap_50hz",
        [helper.make_tensor_value_info("history", TensorProto.FLOAT, [1, 100, 6])],
        [helper.make_tensor_value_info("logits", TensorProto.FLOAT, [1, 256])],
        [numpy_helper.from_array(w, name="w"), numpy_helper.from_array(b, name="b")],
    )
    model = helper.make_model(
        graph, opset_imports=[helper.make_opsetid("", 17)], producer_name="ferni-voice-models"
    )
    model.ir_version = 8
    onnx.checker.check_model(model)
    onnx.save(model, out_path)
    return sha256_file(out_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Write random-weight contract test models for the acoustic EOT and 50 Hz VAP engines")
    parser.add_argument(
        "--out-dir",
        default=os.path.join(os.path.dirname(__file__), "artifacts"),
        help="Output directory for the test models",
    )
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)

    eot_path = os.path.join(args.out_dir, "eot-contract.onnx")
    vap_path = os.path.join(args.out_dir, "vap-contract.onnx")
    eot_sha = build_eot_model(eot_path)
    vap_sha = build_vap_model(vap_path)

    print(f"wrote test model {eot_path} sha256={eot_sha} (random weights, shape contract only)")
    print(f"wrote test model {vap_path} sha256={vap_sha} (random weights, shape contract only)")


if __name__ == "__main__":
    main()
