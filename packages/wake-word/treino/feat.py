import onnxruntime as o, numpy as np

so = o.SessionOptions()
so.intra_op_num_threads = 1
so.inter_op_num_threads = 1
M = E = None


def init():
    global M, E
    M = o.InferenceSession("oww/melspectrogram.onnx", so)
    E = o.InferenceSession("oww/embedding_model.onnx", so)


def emb(x):
    """x float [-1,1] 16k -> (n,96); embedding i termina na amostra ~ (76+8i)*160+352"""
    if M is None:
        init()
    m = M.run(None, {"input": (x[None] * 32767).astype("f4")})[0].reshape(-1, 32) / 10 + 2
    n = (len(m) - 76) // 8 + 1
    if n < 1:
        return np.zeros((0, 96), "f4")
    w = np.lib.stride_tricks.sliding_window_view(m, 76, 0)[::8][:n].transpose(0, 2, 1)[..., None]
    return np.concatenate([E.run(None, {"input_1": w[i : i + 64].astype("f4")})[0].reshape(-1, 96) for i in range(0, n, 64)])
