# Local AI setup and controls

Maxer runs its managed local language models with the official `llama.cpp` server. The local server starts only when an AI task needs it, binds to loopback, uses a per-process API key, and stops after the idle timeout. It is not an autonomous agent and has no model tool-calling integration.

## Hardware detection and recommendations

The hardware overview reports the operating system and architecture, CPU model, detected physical/logical core counts and supported instruction flags where available, total and currently available system memory, graphics devices, graphics backend, VRAM total/free/used when a driver exposes it, and disk capacity on the Maxer data volume.

Detection is best-effort and depends on operating-system and driver interfaces. Linux uses `/proc`, cgroup limits, `lspci`, `nvidia-smi`, `rocm-smi`, and Vulkan discovery when installed. macOS uses `system_profiler` and `sysctl`. Windows uses WMI, `nvidia-smi`, and Vulkan discovery when installed. A missing or unsupported hardware value is shown as unknown; Maxer does not invent VRAM values. Some Windows WMI graphics adapters only expose a 32-bit memory field, so values at that limit are treated as unknown rather than reported as a false 4 GiB cap.

Model recommendations consider system RAM, currently available RAM, CPU threads, currently free discrete VRAM (or Apple unified memory), model runtime estimates, and disk space. These are heuristics, not a guarantee that a particular model will fit every runtime workload. Close other GPU/CPU-heavy applications before loading a large model.

The catalog includes compact Qwen 0.8B and 2B options, general-purpose 4B and 9B models, a high-memory 27B model, and resume/writing specialists. Each entry displays its quantization, model download estimate, minimum system memory, estimated inference memory, and GPU requirement where known.

The resource profile is suggested separately from the model choice. It recommends a performance mode, context length, CPU thread count, GPU-layer offload, VRAM target, reasoning effort, and output-token budget. Apply it from Preferences to save the suggested values; it does not change the selected model or data-access permissions.

## Storage checks and installation

Managed models and the runtime are stored under the private Maxer data directory (normally `~/.local/share/maxer/local-ai` on Linux). The storage summary measures the filesystem containing `MAXER_DATA_DIR`, not necessarily the system root or download directory.

Before a managed download, Maxer resolves the actual artifact size and checks free space on that filesystem. The requirement includes temporary-download headroom. The runtime check accounts for both the downloaded archive and extracted files. The model check includes any required writing adapter. The recommendation screen and selected-model screen show an estimate; the server performs a fresh authoritative check immediately before downloading.

If free space cannot be measured, installation is refused. If space is insufficient, the error reports the required and available space. Free disk space or point `MAXER_DATA_DIR` at a volume with sufficient capacity, then refresh the hardware overview. Custom GGUF files are not copied or downloaded by Maxer; their existing file size is validated when configured.

Downloads are limited to the configured model/runtime size caps. Managed model files must have an Apache-2.0 license that Maxer can verify, an immutable Hugging Face revision, SHA-256 metadata, and a valid GGUF header. The llama.cpp archive must come from the official release and pass its published SHA-256 verification. A model discovery result is not automatically trusted or installed.

## Model discovery and abliterated models

The model search queries Hugging Face for GGUF repository metadata and displays a repository link, declared license, activity metadata, and available description. It is a discovery tool only: results are not installed automatically. Review the repository card, provenance, license, quantization, size, and compatibility before using a model. The managed installer only installs models in Maxer's curated catalog.

Abliterated/uncensored model discovery is disabled by default. Enable **Allow searching for abliterated / uncensored GGUF models** before searching. Maxer classifies these results using repository names, tags, and descriptions; that classification is heuristic and can be incomplete or incorrect. Abliterated models may have altered refusal behavior. This option does not grant them filesystem access, shell access, browser access, or any additional Maxer actions.

## Inference settings

Preferences provides these runtime controls:

- **Performance profile:** low-memory, balanced, or full-power. This affects context caps, batch size, and CPU usage.
- **Context length:** the maximum context window requested from llama.cpp.
- **CPU threads:** automatic or an explicit thread count.
- **GPU layers:** automatic, CPU-only, or a maximum GPU offload layer count.
- **GPU memory target:** a target used with llama.cpp memory fitting; it is not a hard operating-system memory limit.
- **Reasoning effort:** quick, balanced, or deep. Qwen3.5 models use the chat-template thinking option where supported; the writing-adapter model keeps its template's non-thinking behavior.
- **Maximum output tokens, temperature, top-p, and repeat penalty:** generation limits and sampling controls for local inference.

The selected context, output length, batch size, and model size still have to fit the available memory. A larger context or deeper output may use substantially more RAM/VRAM and battery power.

## Local semantic job matching

The optional Nomic embedding model creates job-description and confirmed-profile vectors locally. Once vectors are indexed, enabling **Use local semantic matching in job search and recommendations** adds semantic relevance to the main job-search score and recommendation ranking. In job search, semantic similarity contributes 15% of the 0–100 match score when a matching vector exists; the existing deterministic match contributes the remaining 85%. Recommendation ranking retains its separate semantic feature weight. Jobs without an indexed vector keep their original score.

Semantic relevance is a relevance signal, not evidence that a candidate meets a requirement. It does not change matched, missing, or unknown qualification states, and user-selected hard exclusions are applied independently before ranking. The match breakdown labels this factor **Local semantic relevance**. Disabling the setting removes the semantic contribution; no resume or job text is sent to an external provider for this feature.

## Data access and allowed operations

The AI data-access controls are independent of the editing-operation controls.

Data categories can be enabled or disabled separately: job description/details, professional summary and work history, skills, education, certifications, projects, volunteer experience, awards, and languages. Disabled confirmed-profile categories and job details are omitted from the model prompt and recorded request categories. Local SearXNG search is a separate opt-in and, when used, receives only the job-title/employer query; resume content is not sent to it.

The current draft fields needed for a selected editing operation are necessarily included as the target text. For example, experience-bullet rewriting requires work-history access. If work-history access is disabled, that operation is unavailable even when its operation checkbox is on.

The available operation controls are resume summary rewriting, existing experience-bullet rewriting, reordering existing resume skills, and cover-letter editing. Skills cannot be added, renamed, or invented by the AI. Resume claims continue through Maxer's factual checks and independent evidence audit. Generated changes remain proposals and require user review; AI does not accept the document or submit an application.

Maxer does not provide the model direct access to the filesystem, shell, browser, email, employer accounts, arbitrary tools, or application submission. Local inference runs in a separate process, but with the same operating-system permissions as Maxer. Custom model files and custom `llama-server` executables are trusted code/data choices and are not sandboxed by these settings. Use models and executables from sources you trust, keep the workspace directory private, and use full-disk encryption.

## External provider

When OpenAI is selected, data categories and allowed document operations still apply. The configured maximum output-token budget is sent to the API. Local CPU/GPU/context/sampling controls do not all map to external models; provider-specific support may differ. External processing is subject to the consent flow and the provider's data-handling terms. Local models remain on-device after download.
