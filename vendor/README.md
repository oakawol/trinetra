# Runtime dependencies

This folder includes the unchanged Three.js runtime files that TRINETRA
previously loaded from jsDelivr, copied from the [0.160.0 npm release](https://www.npmjs.com/package/three/v/0.160.0)
for Test Drive/Cockpit and the [0.128.0 npm release](https://www.npmjs.com/package/three/v/0.128.0)
for Showcase. Both versions retain their original licenses alongside the files.

Showcase hand tracking is opt-in and loads the unchanged, locally packaged
[MediaPipe Hands 0.4.1675469240](https://www.npmjs.com/package/@mediapipe/hands/v/0.4.1675469240)
runtime and models only when requested. Camera frames are processed locally;
no runtime CDN is needed. Both standard and SIMD WASM builds and full/lite
TFLite models are included exactly as shipped by the package. The zero-byte
SIMD data entry is intentional and unchanged from upstream.

Official package archive: https://registry.npmjs.org/@mediapipe/hands/-/hands-0.4.1675469240.tgz

Verified npm registry SHA-512 integrity:
`sha512-GxoZvL1mmhJxFxjuyj7vnC++JIuInGznHBin5c7ZSq/RbcnGyfEcJrkM/bMu5K1Mz/2Ko+vEX6/+wewmEHPrHg==`

MediaPipe Hands is distributed by Google under the Apache License 2.0;
its package manifest, original README, runtime declarations and a copy of
that license are alongside the assets. See the [upstream project](https://github.com/google-ai-edge/mediapipe).
