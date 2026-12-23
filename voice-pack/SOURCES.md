# TRINETRA neural narration clips

Pre-rendered locally on a development computer using Kokoro v1.0 (voice `af_heart`, English, speed 1.0), through kokoro-onnx 0.6.1 and ONNX Runtime. Source text is synthetic, fictional simulator narration. No external TTS API was used.

- [Kokoro model (Apache-2.0)](https://huggingface.co/hexgrad/Kokoro-82M)
- [Kokoro-ONNX (MIT) release assets model-files-v1.1](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1)
- Source model: `kokoro-v1.0.int8.onnx`; source voices: `voices-v1.0.bin`.
- Sound output: MP3, 24 kHz mono, 40 kbps. The model/runtime/voice weights are not distributed here.
- Coverage is the exact phrase map in narrator.js. Dynamic phrases use the installed local device voice or captions, without external inference requests. Not a real-time neural model.
