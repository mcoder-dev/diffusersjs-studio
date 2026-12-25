# Diffusers.js Studio

Image, video and music generation right in your browser on WebGPU — no install, no server, no uploads. Models are downloaded once and kept in your browser's storage.

Built off of [webgpu-kernels/diffusers.js](https://huggingface.co/spaces/webgpu-kernels/diffusers.js) on Hugging Face.

## What's here

- **Image generation** with Bonsai Image, Qwen-Image 2.1 (with the DMD2 Lightning LoRA), FLUX.3 Klein and DreamLite.
- **Image editing and super resolution** (Qwen-Image edit, Kandinsky ImageSR 2.0 upscaling).
- **Video generation** with Wan 2.1.
- **Music generation** with ACE-Step 1.5 XL Turbo, from a prompt and optional lyrics.
- Colored model provider logos from their Hugging Face profiles, shown on black or white tiles.
- A theme switch in the top-right corner: **Dark**, **Light** or **Auto** (follows your system).

## Run locally

This is a static site. Serve the folder with any static file server:

```sh
python -m http.server 8765
```

Then open <http://localhost:8765> in a WebGPU-capable browser (a recent Chrome, Edge or Chromium-based browser).

## Credits

- Original project: [webgpu-kernels/diffusers.js](https://huggingface.co/spaces/webgpu-kernels/diffusers.js) — built off of this Space.
- Model weights and provider logos belong to their respective authors on Hugging Face: [prism-ml](https://huggingface.co/prism-ml), [Qwen](https://huggingface.co/Qwen), [black-forest-labs](https://huggingface.co/black-forest-labs), [carlofkl](https://huggingface.co/carlofkl), [Wan-AI](https://huggingface.co/Wan-AI), [kandinskylab](https://huggingface.co/kandinskylab) and [ACE-Music](https://huggingface.co/ACE-Music).
