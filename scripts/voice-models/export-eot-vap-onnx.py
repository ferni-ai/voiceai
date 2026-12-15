#!/usr/bin/env python3
"""Export contract-valid ONNX models for Ferni's Rust acoustic EOT and 50 Hz VAP engines.

Mirrors `scripts/speaker/make-test-models.py` and `scripts/speaker/export-ecapa-onnx.py`:
1. `smart-turn-eot.onnx` (consumed via `ACOUSTIC_EOT_MODEL_PATH` by `NativeAcousticEot`):
   - Input:  `features` float32 [1, 128] (prosodic + trailing mel summary)
   - Output: `eot_prob` float32 [1, 1]   (sigmoid end-of-turn probability in [0, 1])
2. `vap-50hz.onnx` (consumed via `VAP_MODEL_PATH` by `NativeVapEngine`):
   - Input:  `history` float32 [1, 100, 6] (last 2.0 s @ 50 Hz: caller/agent VAD + F0/energy/lengthening/inhale)
   - Output: `logits`  float32 [1, 256]    (256 joint future activity states over next 2.0 s)

Usage:
  python3 scripts/voice-models/export-eot-vap-onnx.py --out-dir /tmp/ferni-voice-models
  # Or export real Smart Turn / VAP weights from HuggingFace / PyTorch checkpoints:
  #   ACOUSTIC_EOT_MODEL_PATH=/models/eot/smart-turn-v3-int8.onnx
  #   VAP_MODEL_PATH=/models/vap/vap-50hz-int8.onnx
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
    parser = argparse.ArgumentParser(description="Export Ferni acoustic EOT and 50 Hz VAP ONNX models")
    parser.add_argument(
        "--out-dir",
        default=os.path.join(os.path.dirname(__file__), "artifacts"),
        help="Output directory for ONNX files",
    )
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)

    eot_path = os.path.join(args.out_dir, "smart-turn-eot.onnx")
    vap_path = os.path.join(args.out_dir, "vap-50hz.onnx")
    eot_sha = build_eot_model(eot_path)
    vap_sha = build_vap_model(vap_path)

    print(f"ACOUSTIC_EOT_MODEL_PATH={eot_path} sha256={eot_sha}")
    print(f"VAP_MODEL_PATH={vap_path} sha256={vap_sha}")


if __name__ == "__main__":
    main()
