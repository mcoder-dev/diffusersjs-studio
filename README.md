# Diffusers.js Studio

Image, video and music generation right in your browser on WebGPU — no install, no server, no uploads. Models are downloaded once and kept in your browser's storage.

Built off of [webgpu-kernels/diffusers.js](https://huggingface.co/spaces/webgpu-kernels/diffusers.js) on Hugging Face.

[![Watch the tour](assets/tour-home.webp)](https://github.com/mcoder-dev/diffusersjs-studio/releases/download/v1.0.0/tour.mp4)

## Tour

[Watch the 18-second tour (tour.mp4)](https://github.com/mcoder-dev/diffusersjs-studio/releases/download/v1.0.0/tour.mp4)

See the home screen, the live wave field while a model is generating, the result page with image editing, and your local gallery.

| Home | Generating | Result page | Gallery |
| --- | --- | --- | --- |
| ![Home screen](assets/tour-home.webp) | ![Wave field while generating](assets/tour-generating.webp) | ![Generated image result](assets/tour-result.webp) | ![Local gallery](assets/tour-gallery.webp) |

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

## What's here

- **Image generation** with Bonsai Image, Qwen-Image 2.1 (with the DMD2 Lightning LoRA), FLUX.3 Klein and DreamLite.
- **Local gallery** at `/gallery`: every image, video and song you generate is kept in this browser and shown there, with previews, search, downloads and delete.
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
