"""Junta vários modelos treinados num só ficheiro ONNX: a resposta é a média deles."""

import pickle, sys
import numpy as np, onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

W = 12
ini, nodes, outs = [], [], []


def const(name, a):
    ini.append(nh.from_array(np.asarray(a), name))
    return name


def op(kind, inputs, out, **kw):
    nodes.append(h.make_node(kind, inputs, [out], **kw))
    return out


const("ax", np.array([1], "i8"))
for m, path in enumerate(sys.argv[2:]):
    p, mu, sd = pickle.load(open(path, "rb"))
    f = lambda k: const(f"{k}_{m}", np.asarray({**p, "mu": mu, "sd": sd}[k], "f4"))
    H = p["a"].shape[1]
    x = op("Div", [op("Sub", ["input", f("mu")], f"x0_{m}"), f("sd")], f"x1_{m}")
    cuts = [
        op("Slice", [x, const(f"s{k}_{m}", np.array([k], "i8")), const(f"e{k}_{m}", np.array([W - 2 + k], "i8")), "ax"], f"c{k}_{m}")
        for k in range(3)
    ]
    x = op("Concat", cuts, f"x2_{m}", axis=2)
    for i, (w, b) in enumerate([("a", "ab"), ("b", "bb"), ("c", "cb")]):
        x = op("Add", [op("MatMul", [x, f(w)], f"m{i}_{m}"), f(b)], f"l{i}_{m}")
        if i < 2:
            x = op("Relu", [x], f"r{i}_{m}")
        if i == 0:
            x = op("Reshape", [x, const(f"shape_{m}", np.array([-1, H * (W - 2)], "i8"))], f"flat_{m}")
    outs.append(x)
op("Reshape", [op("Sigmoid", [op("Mean", outs, "mean")], "sig"), const("sq", np.array([-1], "i8"))], "output")
g = h.make_graph(
    nodes, "astro", [h.make_tensor_value_info("input", T.FLOAT, ["n", W, 96])], [h.make_tensor_value_info("output", T.FLOAT, ["n"])], ini
)
model = h.make_model(g, opset_imports=[h.make_opsetid("", 13)], ir_version=8)
onnx.checker.check_model(model)
onnx.save(model, sys.argv[1])
