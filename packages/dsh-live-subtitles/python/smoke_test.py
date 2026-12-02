#!/usr/bin/env python3
"""Non-GUI smoke test: ASR on the model's bundled zh/ja/en test wavs + translation."""
import os, sys, wave, numpy as np

BASE = os.environ.get("LIVE_SUBS_HOME", os.path.join(os.path.expanduser("~"), ".dsh", "live-subtitles"))
ASR = os.path.join(BASE, "models", "asr-multilingual")
TRANS = os.path.join(BASE, "models", "translate")


def read_wav(path):
    with wave.open(path, "rb") as w:
        sr = w.getframerate()
        nch = w.getnchannels()
        raw = w.readframes(w.getnframes())
    a = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if nch > 1:
        a = a.reshape(-1, nch)[:, 0]
    return sr, a


def main():
    import sherpa_onnx

    asr = sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=os.path.join(ASR, "tokens.txt"),
        encoder=os.path.join(ASR, "encoder-epoch-75-avg-11-chunk-16-left-128.int8.onnx"),
        decoder=os.path.join(ASR, "decoder-epoch-75-avg-11-chunk-16-left-128.onnx"),
        joiner=os.path.join(ASR, "joiner-epoch-75-avg-11-chunk-16-left-128.int8.onnx"),
        num_threads=2, sample_rate=16000, feature_dim=80,
        enable_endpoint_detection=True, provider="cpu",
    )
    print("ASR model loaded OK")

    import importlib.util
    spec = importlib.util.spec_from_file_location("worker", os.path.join(os.path.dirname(__file__), "worker.py"))
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)

    for lang in ("zh", "ja", "en"):
        path = os.path.join(ASR, "test_wavs", f"{lang}.wav")
        if not os.path.isfile(path):
            continue
        sr, audio = read_wav(path)
        if sr != 16000:
            # naive resample
            idx = np.linspace(0, len(audio) - 1, int(len(audio) * 16000 / sr)).astype(int)
            audio = audio[idx]
        s = asr.create_stream()
        chunk = 1600
        for i in range(0, len(audio), chunk):
            s.accept_waveform(16000, audio[i:i+chunk])
            while asr.is_ready(s):
                asr.decode_stream(s)
        text = asr.get_result(s).strip()
        detected = worker.detect_lang(text)
        print(f"[{lang}] source_sr={sr} -> '{text}' (detected={detected})")
        if detected in ("en", "ja") and text:
            try:
                tr = worker.translate(text, detected)
                print(f"       translation -> '{tr}'")
            except Exception as e:
                print(f"       translation unavailable: {e}")


if __name__ == "__main__":
    main()
