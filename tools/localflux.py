"""Local FLUX.1-schnell on CPU: encode all prompts with the text encoders first, free them, then denoise with the GGUF transformer.
# Paints building art on CPU with FLUX.1-schnell (no daily cap). See the docstring below.
usage: python3 localflux.py jobs.json outdir   (jobs: [{"name":..., "prompt":..., "seed":31}])"""
import json, sys, os, gc, time, torch
from huggingface_hub import snapshot_download, hf_hub_download
from diffusers import FluxPipeline, FluxTransformer2DModel, GGUFQuantizationConfig
torch.set_num_threads(os.cpu_count())
jobs = json.load(open(sys.argv[1])); out = sys.argv[2]; os.makedirs(out, exist_ok=True)
jobs = [j for j in jobs if not os.path.exists(f"{out}/{j['name']}.png")]
base = snapshot_download('unsloth/FLUX.1-schnell', allow_patterns=['model_index.json','scheduler/*','text_encoder/*','text_encoder_2/*','tokenizer/*','tokenizer_2/*','vae/*','transformer/config.json'])
W = int(os.environ.get('W', 512)); H = int(os.environ.get('H', 512))
# 1. prompts
enc = FluxPipeline.from_pretrained(base, transformer=None, vae=None, torch_dtype=torch.bfloat16)
embs = []
with torch.no_grad():
    for j in jobs:
        pe, pooled, _ = enc.encode_prompt(prompt=j['prompt'], prompt_2=None, max_sequence_length=256)
        embs.append((pe, pooled))
del enc; gc.collect()
# 2. images
tr = FluxTransformer2DModel.from_single_file(hf_hub_download('city96/FLUX.1-schnell-gguf', 'flux1-schnell-Q6_K.gguf'),
    quantization_config=GGUFQuantizationConfig(compute_dtype=torch.bfloat16), torch_dtype=torch.bfloat16, config=base, subfolder='transformer')
pipe = FluxPipeline.from_pretrained(base, transformer=tr, text_encoder=None, text_encoder_2=None, tokenizer=None, tokenizer_2=None, torch_dtype=torch.bfloat16)
for j, (pe, pooled) in zip(jobs, embs):
    t = time.time()
    img = pipe(prompt_embeds=pe, pooled_prompt_embeds=pooled, width=W, height=H, num_inference_steps=4, guidance_scale=0.0,
               generator=torch.Generator().manual_seed(j.get('seed', 31))).images[0]
    img.save(f"{out}/{j['name']}.png"); print(j['name'], round(time.time() - t), 's', flush=True)
