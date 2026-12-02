#!/usr/bin/env python3
"""
dsh-live-subtitles worker.

Talks to the DSH Host plugin over newline-delimited JSON on stdin/stdout.

Commands in (stdin):
  {"cmd": "start"}   start capturing + recognizing
  {"cmd": "stop"}    stop
  {"cmd": "ping"}    health check

Events out (stdout):
  {"type": "status", "state": "starting|running|stopped|error", "detail": "..."}
  {"type": "segment", "id": int, "lang": "zh|ja|en", "original": "...", "translation": "...", "final": bool}
  {"type": "error", "message": "..."}

All audio stays on this Mac: system loopback -> sherpa-onnx ASR -> CT2 Opus-MT -> Chinese.
"""

import json
import os
import sys
import threading
import time
import traceback

def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()

PYTHON = sys.executable
BASE = os.environ.get(
    "LIVE_SUBS_HOME", os.path.join(os.path.expanduser("~"), ".dsh", "live-subtitles")
)
MODEL_BASE = os.path.join(BASE, "models")
ASR_DIR = os.path.join(MODEL_BASE, "asr-multilingual")
TRANS_DIR = os.path.join(MODEL_BASE, "translate")

SAMPLE_RATE = 16000
BLOCK_SAMPLES = 1600  # 100 ms @ 16k

# ---------------------------------------------------------------------------
# Lazy components
# ---------------------------------------------------------------------------
_asr = None
_asr_stream = None
_capture = None
_capture_ctx = None
translators = {}        # lang -> (ct2.Translator, tokenizer)
_stop_event = threading.Event()
_worker_thread = None
_segment_id = 0
_last_emitted = ""
_last_emit_time = 0.0

LANG_NAMES = {"zh": "Chinese", "ja": "Japanese", "en": "English"}


def detect_lang(text):
    """Script-based detection: Japanese kana first, then CJK, else Latin."""
    for ch in text:
        if "\u3040" <= ch <= "\u30ff":
            return "ja"
    for ch in text:
        if "\u4e00" <= ch <= "\u9fff":
            return "zh"
    return "en"


def load_asr():
    global _asr
    if _asr is not None:
        return _asr
    import sherpa_onnx

    encoder = os.path.join(ASR_DIR, "encoder-epoch-75-avg-11-chunk-16-left-128.int8.onnx")
    decoder = os.path.join(ASR_DIR, "decoder-epoch-75-avg-11-chunk-16-left-128.onnx")
    joiner = os.path.join(ASR_DIR, "joiner-epoch-75-avg-11-chunk-16-left-128.int8.onnx")
    tokens = os.path.join(ASR_DIR, "tokens.txt")
    for path in (encoder, decoder, joiner, tokens):
        if not os.path.isfile(path):
            raise FileNotFoundError(f"ASR model file missing: {path}")

    _asr = sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=tokens,
        encoder=encoder,
        decoder=decoder,
        joiner=joiner,
        num_threads=2,
        sample_rate=SAMPLE_RATE,
        feature_dim=80,
        enable_endpoint_detection=True,
        provider="cpu",
    )
    return _asr


def load_translator(lang):
    """Return (ct2 Translator, source_spm, target_spm) for en|ja -> zh. Cached."""
    if lang in translators:
        return translators[lang]
    if lang not in ("en", "ja"):
        return None
    import ctranslate2
    import sentencepiece as spm

    model_dir = os.path.join(TRANS_DIR, f"opus-mt-{lang}-zh-ct2-int8")
    if not os.path.isdir(model_dir):
        raise FileNotFoundError(f"Translation model missing: {model_dir}")
    # MPS is ~2x faster than CPU on Apple Silicon for CT2, but CPU is the safe
    # default; set LIVE_SUBTITLES_CT2_DEVICE=mps to opt in.
    device = os.environ.get("LIVE_SUBTITLES_CT2_DEVICE", "cpu")
    compute = "int8"
    translator = ctranslate2.Translator(
        model_dir, device=device, compute_type=compute, intra_threads=2
    )
    src_spm = spm.SentencePieceProcessor(model_file=os.path.join(model_dir, "source.spm"))
    tgt_path = os.path.join(model_dir, "target.spm")
    tgt_spm = spm.SentencePieceProcessor(
        model_file=tgt_path if os.path.isfile(tgt_path) else os.path.join(model_dir, "source.spm")
    )
    translators[lang] = (translator, src_spm, tgt_spm)
    return translators[lang]


def translate(text, lang):
    if lang == "zh" or not text.strip():
        return text
    try:
        translator, src_spm, tgt_spm = load_translator(lang)
    except Exception as exc:
        emit({"type": "error", "message": f"translation unavailable ({lang}): {exc}"})
        return ""
    try:
        # Marian/opus-mt tokenizer contract: prepend the target-language token,
        # append EOS, translate on piece strings, filter special pieces, then
        # decode with decode_pieces (not decode) to preserve word boundaries.
        source_tokens = [">>cmn_Hans<<"] + src_spm.encode(text, out_type=str) + ["</s>"]
        result = translator.translate_batch([source_tokens], beam_size=4)
        pieces = [t for t in result[0].hypotheses[0] if t not in ("</s>", "<pad>", "<unk>")]
        return tgt_spm.decode_pieces(pieces).strip()
    except Exception as exc:
        emit({"type": "error", "message": f"translation failed: {exc}"})
        return ""


def finalize_segment(text, lang):
    global _segment_id
    if not text.strip():
        return
    translation = translate(text, lang)
    emit({
        "type": "segment",
        "id": _segment_id,
        "lang": lang,
        "original": text,
        "translation": translation,
        "final": True,
    })
    _segment_id += 1


def run():
    """Capture loop. Runs in a background thread."""
    global _asr, _asr_stream, _last_emitted, _last_emit_time
    try:
        emit({"type": "status", "state": "starting", "detail": "loading ASR model"})
        asr = load_asr()
        stream = asr.create_stream()
        _asr_stream = stream

        import numpy as np
        import capture_system_or_process_audio as cspa

        # cspa.capture() performs the one-time macOS permission handshake itself.
        # It runs in this worker thread so the main command loop stays responsive.
        emit({"type": "status", "state": "starting", "detail": "opening system audio (grant permission if prompted)"})
        converter = cspa.OutputConverter(rate=SAMPLE_RATE, channels=1, sample_format="f32")

        capture_ctx = cspa.capture(cspa.default_output(), output_converter=converter)
        _capture_ctx = capture_ctx

        emit({"type": "status", "state": "running", "detail": "listening to system audio"})
        cur_text = ""
        cur_lang = "en"

        with capture_ctx as audio_stream:
            while not _stop_event.is_set():
                out = audio_stream.read(BLOCK_SAMPLES, timeout_ms=250)
                if not out.blocks:
                    continue
                for block in out.blocks:
                    samples = np.asarray(block.to_numpy(), dtype=np.float32).reshape(-1)
                    if samples.size == 0:
                        continue
                    stream.accept_waveform(SAMPLE_RATE, samples)

                while asr.is_ready(stream):
                    asr.decode_stream(stream)

                text = asr.get_result(stream).strip()
                if text and text != cur_text:
                    cur_text = text
                    cur_lang = detect_lang(text)
                    # Emit partial (original only) throttled to ~150 ms
                    now = time.monotonic()
                    if now - _last_emit_time >= 0.15:
                        emit({
                            "type": "segment",
                            "id": -1,  # reserved id for the live partial
                            "lang": cur_lang,
                            "original": text,
                            "translation": "",
                            "final": False,
                        })
                        _last_emit_time = now

                if asr.is_endpoint(stream):
                    if cur_text.strip():
                        finalize_segment(cur_text, cur_lang)
                    cur_text = ""
                    asr.reset(stream)
    except Exception as exc:
        emit({"type": "error", "message": f"worker: {exc}"})
        emit({"type": "status", "state": "error", "detail": str(exc)})
        traceback.print_exc(file=sys.stderr)
    finally:
        if not _stop_event.is_set():
            emit({"type": "status", "state": "stopped", "detail": "worker ended"})


def start():
    global _worker_thread, _stop_event
    if _worker_thread is not None and _worker_thread.is_alive():
        emit({"type": "status", "state": "running", "detail": "already running"})
        return
    _stop_event = threading.Event()
    _worker_thread = threading.Thread(target=run, daemon=True)
    _worker_thread.start()


def stop():
    global _worker_thread
    _stop_event.set()
    # The capture loop reads with a 250 ms timeout, so it notices the stop
    # flag quickly and exits its `with` block, which cleans up the stream.
    # Do not close the capture context from this thread: the worker thread
    # owns it and closing across threads can race with an in-flight read.
    if _worker_thread is not None and _worker_thread.is_alive():
        _worker_thread.join(timeout=3.0)
    emit({"type": "status", "state": "stopped", "detail": "stopped"})


def main():
    os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        cmd = msg.get("cmd")
        if cmd == "start":
            start()
        elif cmd == "stop":
            stop()
        elif cmd == "ping":
            alive = _worker_thread is not None and _worker_thread.is_alive()
            emit({"type": "pong", "running": alive})
        elif cmd == "quit":
            stop()
            break


if __name__ == "__main__":
    main()
