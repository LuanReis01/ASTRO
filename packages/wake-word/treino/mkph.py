import numpy as np, soundfile as sf, random, math
from piper import PiperVoice, SynthesisConfig
from scipy.signal import resample_poly
from concurrent.futures import ProcessPoolExecutor

C = "bom dia.|abre o calendário.|quanto é doze vezes sete?|manda uma mensagem para o meu irmão.|desliga a televisão.|qual é a capital da Austrália?|anota aí, comprar pão e leite.|está frio lá fora?|coloca um alarme para as sete.|aumenta o volume.|chega.|tenho alguma reunião hoje?|lê os meus e-mails.|como se diz obrigado em japonês?|e aí, tudo bem?|procura um restaurante aqui perto.|fecha a janela.|vamos continuar aquele projeto.|você está aí?|explica melhor.".split(
    "|"
)


def go(v):
    rs = random.Random(v)
    p = PiperVoice.load(f"vo/{v}.onnx")
    n = 0
    for c in C:
        for sep in (", ", ". ", " "):
            x = np.concatenate(
                [
                    a.audio_float_array
                    for a in p.synthesize(
                        rs.choice(["Astro", "Astro", "Astro", "Ei, Astro"]) + sep + c,
                        syn_config=SynthesisConfig(
                            length_scale=rs.uniform(0.8, 1.3), noise_scale=rs.uniform(0.4, 0.9), noise_w_scale=rs.uniform(0.4, 1.0)
                        ),
                    )
                ]
            )
            sr = p.config.sample_rate
            g = math.gcd(sr, 16000)
            x = resample_poly(x, 16000 // g, sr // g)
            sf.write(f"phr/{v}_{n}.wav", x, 16000)
            n += 1
    return n


if __name__ == "__main__":
    with ProcessPoolExecutor(3) as ex:
        print(list(ex.map(go, ["pt_BR-cadu-medium", "pt_BR-faber-medium", "pt_PT-tugao-medium"])))
