# Local AI setup and controls

Maxer can use existing local GGUF models and an existing `llama-server` executable. It does not download, install, or copy model weights, LoRA adapters, or llama.cpp binaries.

## Discovering existing files

The Preferences page scans a bounded set of common locations:

- `~/Models`, `~/models`, `~/Downloads`, and `~/llama.cpp/models`.
- `~/.cache/llama.cpp`, `~/.cache/huggingface/hub`, `~/.local/share/llama.cpp`, and `~/.local/bin`.
- Each directory in the process `PATH`, plus `/usr/local/bin` and `/usr/bin` on Unix-like systems.
- Additional directories can be supplied through `MAXER_LOCAL_MODELS_DIR` (use `:` on Linux/macOS or `;` on Windows).

Discovery is bounded by directory count and depth. It does not follow symbolic links, execute candidate programs, or trust file names alone. GGUF candidates must be regular files with a valid `GGUF` header. A runtime candidate must be a regular `llama-server` executable and have execute permission on POSIX systems. The selected model and runtime are validated again when adopted; Maxer records SHA-256 hashes and verifies them immediately before launch. Files stay in their original locations.

If discovery does not find the files, enter their absolute paths manually. Maxer requires a compatible GGUF model and a working `llama-server`; it does not automatically install missing dependencies. The selected runtime still runs with the platform's configured sandbox. On Linux, production inference requires the systemd network/filesystem restrictions described below. Production inference remains disabled on macOS and Windows until equivalent sandboxing is supported.

## Hardware detection and model recommendations

The hardware overview reports the operating system and architecture, CPU model, detected physical/logical core counts and supported instruction flags where available, total and currently available memory, graphics devices, graphics backend, VRAM where drivers expose it, and storage capacity. Detection is best-effort; missing values are shown as unknown.

Model recommendations consider system RAM, available RAM, CPU threads, currently free discrete VRAM (or Apple unified memory), estimated runtime memory, and storage. These are heuristics, not guarantees that a selected model fits every runtime workload. Catalog names and sizes are guidance only; they are not install actions.

## Model discovery and licenses

The optional model search queries Hugging Face metadata and displays a repository link, declared license, activity metadata, and description. Search results are not downloaded or installed. Review provenance, license, quantization, model card, and compatibility before selecting a file already present on the computer.

Abliterated/uncensored model discovery is disabled by default. Enable **Allow searching for abliterated / uncensored GGUF models** before searching. Classification is heuristic and can be incomplete or incorrect. This option does not grant filesystem access, shell access, browser access, or additional Maxer actions.

## Inference settings

Preferences provides these controls:

- **Performance profile:** low-memory, balanced, or full-power.
- **Context length:** maximum context window requested from llama.cpp.
- **CPU threads:** automatic or an explicit thread count.
- **GPU layers:** automatic, CPU-only, or a maximum GPU offload layer count.
- **GPU memory target:** target used with llama.cpp memory fitting; it is not a hard OS memory limit.
- **Reasoning effort:** quick, balanced, or deep.
- **Output limits and sampling:** maximum output tokens, temperature, top-p, and repeat penalty.

The selected context, output length, batch size, and model size still need to fit available memory. Larger contexts or outputs may use substantially more RAM/VRAM and battery power.

## Local semantic job matching

The optional Nomic Embed Text v1.5 model creates job-description, confirmed-profile, requirement, and resume-entry vectors locally. To use semantic retrieval, place an existing compatible Nomic GGUF embedding file in a scanned model folder and configure an existing compatible `llama-server`. Maxer does not fetch the embedding model automatically; without that file, semantic indexing remains unavailable.

The default vector size is 768. Preferences can select 256 dimensions to reduce vector storage and brute-force scan work. Changing dimensions queues bounded background reindexing. Insights can benchmark float32, int8-quantized, and 256-dimensional scans on the local indexed sample. These are local measurements, not universal performance claims.

Job search fuses FTS5 keyword rankings with local semantic rankings using reciprocal-rank fusion. Embedding refresh is content-hash and model-pipeline-version aware. Saved and recently viewed jobs are prioritized; unchanged text is not re-embedded merely because a posting was seen again.

For an individual job, **Possible evidence from your confirmed profile** compares parsed requirements with individual confirmed resume entries. It can suggest possible support but never marks a requirement supported. Confirm the underlying experience in the profile flow before using it. Work-authorization, clearance, and application-screening categories are excluded from semantic evidence suggestions.

The optional local language-model reranker is off by default and only reorders up to 50 supplied jobs. It cannot add/remove jobs or change qualification evidence. Similarity and safety signals remain decision-support aids, not proof of qualifications or employer legitimacy.

## Data access and isolation

AI data-access controls are independent of editing-operation controls. Job details and confirmed-profile categories can be enabled separately. Disabled profile categories are omitted from the prompt and recorded request categories. External providers remain subject to separate consent.

Maxer does not give the model direct access to the filesystem, shell, browser, employer accounts, email, arbitrary tools, or application submission. On Linux, inference is launched in a transient systemd scope with external IP egress denied, loopback allowed, a read-only filesystem, restricted address families, no new privileges, and only the selected model/runtime paths mounted read-only. If the required policy is unavailable, startup fails closed.

On macOS and Windows, production local inference is disabled until an equivalent OS-level sandbox is implemented and tested. Never use untrusted custom executables.
