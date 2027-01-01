# Diffusers.js Studio

Image, video, music and 3D generation right in your browser on WebGPU — no install, no server, no uploads. Models are downloaded once and kept in your browser's storage.

Built off of [webgpu-kernels/diffusers.js](https://huggingface.co/spaces/webgpu-kernels/diffusers.js) on Hugging Face.

## Screenshots

See the 3D home screen, the live wave field while a model is generating, the 3D result page with the full Gaussian-splat model, and the local gallery.

| Home | Generating | 3D result page | Gallery |
| --- | --- | --- | --- |
| ![3D home screen](assets/tour-home.webp) | ![Wave field while generating](assets/tour-generating.webp) | ![3D result with a full Gaussian-splat model](assets/tour-result.webp) | ![Local gallery with 3D examples](assets/tour-gallery.webp) |

## Examples

All of these images were generated directly in the browser with **Bonsai Image · Ternary** at 512 × 512 in 4 steps.

| Example | Prompt | Generated image |
| --- | --- | --- |
| Rooftop gardener | A tiny brass robot watering a row of sunflowers on a rooftop garden at golden hour, warm cinematic light, shallow depth of field | ![Tiny brass robot watering sunflowers](assets/bonsai-robot-sunflowers.webp) |
| Bookshop booth | A cozy bookshop inside an old red telephone booth on a rainy London street, glowing windows, puddle reflections, storybook illustration | ![Bookshop inside a red telephone booth](assets/bonsai-bookshop-booth.webp) |
| Alpine nap | A snow leopard asleep on a mossy rock beside a turquoise alpine lake, crisp morning light, wildlife photography | ![Snow leopard beside an alpine lake](assets/bonsai-snow-leopard.webp) |
| Ramen | A steaming bowl of ramen with a soft-boiled egg and scallions on a rustic wooden table, overhead food photography, moody light | ![Bowl of ramen on a wooden table](assets/bonsai-ramen-bowl.webp) |
| Paper lighthouse | A paper-cut diorama of a lighthouse on a cliff with layered teal waves and a pale moon, handcrafted paper texture | ![Paper-cut lighthouse diorama](assets/bonsai-paper-lighthouse.webp) |
| Lavender road trip | A vintage yellow camper van beside a lavender field under a dramatic summer sky, 35mm film photo | ![Yellow camper van in a lavender field](assets/bonsai-camper-lavender.webp) |
| Dawn fisherman | An astronaut in a white suit sitting on a wooden dock fishing in a calm mountain lake at dawn, soft pastel colors, digital painting | ![Astronaut fishing at dawn](assets/bonsai-astronaut-fishing.webp) |
| Windowsill terrarium | A glass terrarium with tiny mushrooms and ferns on a windowsill, soft morning backlight, macro photography | ![Glass terrarium with mushrooms and ferns](assets/bonsai-terrarium.webp) |
| Fireside reader | A fluffy orange cat wearing round glasses reading a newspaper in a tiny armchair by a fireplace, oil painting | ![Orange cat reading a newspaper](assets/bonsai-cat-newspaper.webp) |

## 3D examples

All five 3D models were generated directly in the browser with **FLiTo** (`apple/FLiTo`) and are built into the 3D tab and gallery. The poster column shows the full rendered Gaussian-splat model; open the app to rotate, zoom and inspect each one interactively.

| Input picture | Full 3D model | Gaussians |
| --- | --- | --- |
| <img src="assets/three/alien.webp" width="150" alt="Alien input"> | <img src="assets/three/alien-poster.webp" width="150" alt="Alien 3D Gaussian splat"> | 387,584 |
| <img src="assets/three/flower.webp" width="150" alt="White flower input"> | <img src="assets/three/flower-poster.webp" width="150" alt="White flower 3D Gaussian splat"> | 465,792 |
| <img src="assets/three/duck.webp" width="150" alt="Rubber duck input"> | <img src="assets/three/duck-poster.webp" width="150" alt="Rubber duck 3D Gaussian splat"> | 585,280 |
| <img src="assets/three/paddle.webp" width="150" alt="Ping-pong paddle input"> | <img src="assets/three/paddle-poster.webp" width="150" alt="Ping-pong paddle 3D Gaussian splat"> | 248,576 |
| <img src="assets/three/wombat.webp" width="150" alt="Wombat input"> | <img src="assets/three/wombat-poster.webp" width="150" alt="Wombat 3D Gaussian splat"> | 789,888 |

## What's here

- **Image generation** with Bonsai Image, Qwen-Image 2.1 (with the DMD2 Lightning LoRA), FLUX.3 Klein and DreamLite.
- **Local gallery** at `/gallery`: every image, video, song and 3D model you generate is kept in this browser and shown there, with previews, search, downloads and delete. It also ships five built-in FLiTo 3D examples.
- **Image editing and super resolution** (Qwen-Image edit, Kandinsky ImageSR 2.0 upscaling).
- **Video generation** with Wan 2.1.
- **Music generation** with ACE-Step 1.5 XL Turbo, from a prompt and optional lyrics.
- **3D generation** with Apple's FLiTo: turns one transparent or plain-background object picture into 3D Gaussian splats, shown in an interactive WebGL 3D viewer and downloaded as `.ply`.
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
- Model weights and provider logos belong to their respective authors on Hugging Face: [prism-ml](https://huggingface.co/prism-ml), [Qwen](https://huggingface.co/Qwen), [black-forest-labs](https://huggingface.co/black-forest-labs), [carlofkl](https://huggingface.co/carlofkl), [Wan-AI](https://huggingface.co/Wan-AI), [kandinskylab](https://huggingface.co/kandinskylab) and [ACE-Music](https://huggingface.co/ACE-Music) and [apple](https://huggingface.co/apple).
