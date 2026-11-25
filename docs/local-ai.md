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

If free space cannot be measured, installation is refused. If space is insufficient, the error reports the required and available space. Free disk space or point `MAXER_DATA_DIR` at a volume with sufficient capacity, then refresh the hardware overview. Custom GGUF files are not copied or downloaded by Maxer. Configured custom files must be regular non-symlink GGUF files within the size limit and require an explicitly approved SHA-256; Maxer checks that hash when settings are saved and again immediately before launch. Hash verification is streamed asynchronously so large models do not block the server event loop.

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

## Local semantic job matching and retrieval

The optional `nomic-embed-text-v1.5` model creates job-description, confirmed-profile, individual requirement, and individual confirmed resume-entry vectors locally. Document text is sent with the `search_document:` task prefix and query/profile text with `search_query:`; the full 768-dimensional output is LayerNorm-normalized before optional Matryoshka truncation, then the retained vector is L2-normalized.

The default vector size is 768. Preferences can select 256 dimensions to reduce vector storage and brute-force scan work. Changing dimensions queues bounded background reindexing; it does not silently replace the current setting. The Insights page can benchmark float32, int8-quantized, and 256-dimensional scans on the local indexed sample, reporting elapsed time and top-50 overlap. The comparison requires at least 100 indexed jobs so the top-50 overlap is not computed from an undersized sample. These are local measurements, not a universal performance claim. Maxer does not enable quantization or 256 dimensions automatically based on a synthetic benchmark.

Job search fuses FTS5 keyword rankings with local semantic rankings using reciprocal-rank fusion. This helps preserve exact title and skill matches while retrieving semantically related postings. The recommendation score's semantic feature weight starts at 15%; explicit saved/applied and hidden/not-interested feedback can calibrate it locally after sufficient balanced samples, bounded to 0–30%. The effective weight and sample counts appear in Insights. The scoring version is incremented when this behavior changes so stale cached scores are recalculated.

Embedding refresh is content-hash and model-pipeline-version aware. Saved and recently viewed jobs are prioritized; unchanged text is not re-embedded merely because a posting was seen again. Job, requirement, and profile-entry vectors are stored in the local SQLite database.

For an individual job, **Possible evidence from your confirmed profile** compares parsed requirements with individual confirmed resume entries. It can suggest that a requirement is *possibly supported by* a specific entry, but similarity never marks a requirement supported. Confirm the underlying experience in the profile flow before using it. Work-authorization, clearance, and application-screening categories are excluded from semantic evidence suggestions.

The optional local language-model reranker is off by default and only reorders up to 50 supplied jobs. It cannot add/remove jobs or change qualification evidence. Near-duplicate groups use MinHash description similarity and require close employer and title agreement; they are review hints only and never merge, delete, or hide postings.

The local listing-safety screen reports concrete signals and reasons, including fee/payment requests, fake-check patterns, premature requests for sensitive data, free-mail recruiter contacts, and posting/application-domain mismatches. It is a heuristic warning system, not a scam verdict or employer verification. Review the original listing and confirm openings through the employer's official careers site.

Local AI may supplement deterministic job-requirement parsing with schema-constrained structured output. Every accepted supplemental requirement must include a quote copied verbatim from the job description and the requirement itself must occur in that quote. Invalid output falls back to the deterministic parser.

Insights also aggregates repeated requirements across saved jobs that do not appear in the confirmed resume profile text. These are profile-document gaps, not proof that the user lacks the experience; the review links open the resume profile and career-finder guidance.

Semantic similarity, extracted requirements, duplicate groups, and safety signals are decision-support aids. They do not establish qualifications, legal eligibility, employer legitimacy, or application suitability. No resume or job text is sent to an external provider for these local retrieval features.

## Data access and allowed operations

The AI data-access controls are independent of the editing-operation controls.

Data categories can be enabled or disabled separately: job description/details, professional summary and work history, skills, education, certifications, projects, volunteer experience, awards, and languages. Disabled confirmed-profile categories and job details are omitted from the model prompt and recorded request categories. Local SearXNG search is a separate opt-in and, when used, receives only the job-title/employer query; resume content is not sent to it.

The current draft fields needed for a selected editing operation are necessarily included as the target text. For example, experience-bullet rewriting requires work-history access. If work-history access is disabled, that operation is unavailable even when its operation checkbox is on.

The available operation controls are resume summary rewriting, existing experience-bullet rewriting, reordering existing resume skills, and cover-letter editing. Skills cannot be added, renamed, or invented by the AI. Resume claims continue through Maxer's factual checks and independent evidence audit. Generated changes remain proposals and require user review; AI does not accept the document or submit an application.

Maxer does not provide the model direct access to the filesystem, shell, browser, email, employer accounts, arbitrary tools, or application submission. On Linux, Maxer requires a user systemd scope with `IPAddressDeny=any`, loopback-only `IPAddressAllow`, `NoNewPrivileges=yes`, and restricted address families before launching inference. This blocks external network access while preserving Maxer's loopback API connection. If systemd IP filtering is unavailable, startup fails closed; the explicit `MAXER_LOCAL_AI_ALLOW_UNSANDBOXED=1` override disables this protection and should be used only when the operator accepts external network access from the runtime. Maxer records the unsafe override in diagnostics.

On macOS and Windows, the runtime still runs as a child process with the same OS user permissions as Maxer; application-level loopback binding is not an OS security boundary. Platform-specific sandboxing remains necessary there. Do not use untrusted custom binaries.

Managed model and runtime artifacts are pinned to immutable releases and checked against publisher SHA-256 metadata before installation. Custom `llama-server` executables require an explicitly supplied SHA-256 approval in Settings; Maxer compares that value with the file both when saving settings and immediately before launch. A changed executable is refused. Custom GGUF model files are size- and format-checked but do not yet have a user-approved checksum field. Keep the workspace directory private and use full-disk encryption.

## External provider

When OpenAI is selected, data categories and allowed document operations still apply. The configured maximum output-token budget is sent to the API. Local CPU/GPU/context/sampling controls do not all map to external models; provider-specific support may differ. External processing is subject to the consent flow and the provider's data-handling terms. Local models remain on-device after download.
