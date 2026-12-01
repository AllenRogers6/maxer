# Local AI setup and controls

Maxer includes an **AI Model Setup Wizard** in Settings. Model downloads are available independently of hardware fit and runtime approval: available storage is the installation constraint. Hardware assessment and runtime verification determine whether a downloaded model can be launched, not whether its file can be saved. The wizard can also install and activate a recommended model and runtime together when the device is ready.

## AI Model Setup Wizard

The four steps are:

1. **Hardware assessment** — detects the OS and architecture, CPU, supported instruction flags, core/thread counts, total and available RAM, GPU backends and exposed VRAM, and free model-storage space.
2. **Model selection** — compares task, qualitative quality tier, download size, estimated runtime memory, minimum system RAM, quantization, and declared license. The download action is gated by storage only; the displayed RAM/CPU fit is a separate run estimate. Quality tiers are descriptive guidance, not benchmark scores.
3. **Installation** — downloads the selected model after verifying its repository revision, declared license, size, SHA-256, and GGUF header. This step does not install, approve, or launch llama.cpp. Models larger than available memory can still be stored.
4. **Runtime activation** — separately verifies or installs the official compatible llama.cpp runtime, applies the sandbox, checks model RAM/CPU fit, and runs a real local inference test. Maxer enables local generation only after the test succeeds. An installed model stays disabled when runtime approval, platform support, or hardware requirements are not met. The job-matching setup separately tests an embedding vector before enabling semantic indexing.

The supported generation catalog includes small general-purpose models for constrained devices, larger models for capable workstations, and an experimental resume-focused community fine-tune. The Qwen3.5 writing-specialist entry includes its base model and a separate writing adapter. The job-matching model is Nomic Embed Text v1.5; it produces vectors and does not generate resume text.

The model comparison uses public model descriptions and static resource estimates. Maxer does not claim independent comparative writing-quality benchmarks for these catalog entries. Community fine-tunes are labeled experimental and their model cards should be reviewed before use.

The guided model picker also searches the public Hugging Face Hub directly. Search results are loaded 100 repositories at a time with cursor-based pagination; browsing a repository loads up to 1,000 verifiable GGUF quantization files into the same picker. Each file shows its download size, estimated runtime RAM, minimum system RAM, available GPU memory, and a conservative fit assessment based on detected CPU threads and system RAM. This is a planning estimate derived from the GGUF file size, not a benchmark or guarantee: actual use depends on model architecture, context length, runtime settings, and GPU offload. Search results are public GGUF repositories only; gated repositories, files without declared licenses, and files without verifiable SHA-256 metadata cannot be installed through this flow.

## Downloads and integrity verification

Model and runtime downloads are stored under the private Maxer data directory in the `local-ai/models` and `local-ai/runtime` folders. The wizard does not install files globally or replace system packages.

Before a built-in catalog model download, Maxer retrieves Hugging Face metadata, pins the download to an immutable repository revision, checks its declared Apache-2.0 license, and requires a SHA-256 digest for each GGUF artifact. Community GGUF downloads also require a pinned public repository revision, a declared license that the user explicitly reviews and accepts, and a verifiable SHA-256 digest; community license acceptance is not an independent legal or safety audit by Maxer. The writing specialist's base model and adapter are resolved and verified independently. The downloaded bytes are streamed through a size-limited SHA-256 meter into a new private temporary file. Maxer rejects incomplete or oversized files, rejects checksum mismatches, checks the GGUF magic header, and only then moves the file into its managed model directory. Each managed GGUF has a private `.sha256` sidecar containing its approved digest. The generation and embedding runtimes re-hash the model file against that sidecar immediately before opening it; a missing or mismatched manifest prevents launch and the wizard can replace the managed download from its pinned source.

Runtime installation selects a compatible asset from official `ggml-org/llama.cpp` GitHub releases. It requires the release asset's SHA-256 digest, enforces the runtime size limit, verifies the archive before extraction, rejects unsafe paths and links/special files, and checks that the extracted archive contains `llama-server`. The runtime is installed into a private versioned directory and hashed again when Maxer adopts and launches it.

Downloads use HTTPS-only pinned public fetching, a bounded redirect allowlist, timeouts, size metadata checks, temporary files, and free-space checks. GGUF model files have no fixed 24 GiB software ceiling; their supported file size is bounded by safe metadata representation, the target filesystem, and available storage. Runtime archives remain limited to 650 MiB. Temporary partial or invalid downloads are removed. The wizard refuses to start a second installation while one is already running.

**Installation is not execution.** RAM, CPU, OS sandbox support, and runtime SHA-256 approval do not block downloading a model. They are checked before inference. Models installed without a ready runtime remain disabled and are not executed until the user configures a supported runtime and Maxer completes an inference test.

## Discovering existing files

The Preferences page also scans bounded common locations:

- `~/Models`, `~/models`, `~/Downloads`, and `~/llama.cpp/models`.
- `~/.cache/llama.cpp`, `~/.cache/huggingface/hub`, `~/.local/share/llama.cpp`, and `~/.local/bin`.
- Each directory in the process `PATH`, plus `/usr/local/bin` and `/usr/bin` on Unix-like systems.
- Additional directories can be supplied through `MAXER_LOCAL_MODELS_DIR` (use `:` on Linux/macOS or `;` on Windows).

Discovery is bounded by directory count and depth. It does not follow symbolic links, execute candidate programs, or trust file names alone. GGUF candidates must be regular files with a valid `GGUF` header. Runtime candidates must be regular `llama-server` executables and have execute permission on POSIX systems. When existing files are adopted, Maxer records SHA-256 hashes and verifies them immediately before launch. Files stay in their original locations.

If a file is not discovered, its absolute path can be entered manually. Custom model and runtime files require explicit SHA-256 approval. Maxer never runs a candidate executable as part of discovery.

## Platform and sandbox requirements

Production local inference currently runs only on Linux with a working user systemd session. Before installing a runtime as part of an activation flow or launching inference in production, Maxer verifies that it can create a transient systemd service with the required protections. Model-file downloads do not require this sandbox because the model is stored as data and is not executed. If the sandbox probe fails, runtime activation and startup fail closed.

Inference runs with external IP egress denied and loopback allowed, a read-only filesystem, restricted address families, no new privileges, and only the selected runtime/model paths mounted read-only. The local semantic embedding server uses the same sandbox and verifies the configured runtime checksum before launch.

Production local inference and runtime installation are disabled on macOS and Windows until equivalent OS-level sandboxing is implemented and tested. Model files can still be downloaded and verified on those platforms because they are not executed. This restriction is independent of model metadata or hardware fit. Do not run untrusted custom executables.

## Inference settings

Preferences provides these controls:

- **Performance profile:** low-memory, balanced, or full-power.
- **Context length:** maximum context window requested from llama.cpp.
- **CPU threads:** automatic or an explicit thread count.
- **GPU layers:** automatic, CPU-only, or a maximum GPU offload layer count.
- **GPU memory target:** target used with llama.cpp memory fitting; it is not a hard OS memory limit.
- **Reasoning effort:** quick, balanced, or deep.
- **Output limits and sampling:** maximum output tokens, temperature, top-p, and repeat penalty.

The selected context, output length, batch size, and model size still need to fit available memory. Larger contexts or outputs may use substantially more RAM/VRAM and battery power. Recommendations are estimates, not guarantees; the runtime test is the final compatibility check.

## Local semantic job matching

Nomic Embed Text v1.5 creates job-description, confirmed-profile, requirement, and resume-entry vectors locally. The wizard can install the model and a compatible llama.cpp runtime, test an embedding vector, then enable semantic indexing. The default vector size is 768. Preferences can select 256 dimensions to reduce vector storage and scan work. Changing dimensions queues bounded background reindexing. Insights can benchmark float32, int8-quantized, and 256-dimensional scans on the local indexed sample. These are local measurements, not universal performance claims.

Job search fuses FTS5 keyword rankings with local semantic rankings using reciprocal-rank fusion. Embedding refresh is content-hash and model-pipeline-version aware. Saved and recently viewed jobs are prioritized; unchanged text is not re-embedded merely because a posting was seen again.

For an individual job, **Possible evidence from your confirmed profile** compares parsed requirements with individual confirmed resume entries. It can suggest possible support but never marks a requirement supported. Confirm the underlying experience in the profile flow before using it. Work-authorization, clearance, and application-screening categories are excluded from semantic evidence suggestions.

The optional local language-model reranker is off by default and only reorders up to 50 supplied jobs. It cannot add/remove jobs or change qualification evidence. Similarity and safety signals remain decision-support aids, not proof of qualifications or employer legitimacy.

## Data access and isolation

AI data-access controls are independent of editing-operation controls. Job details and confirmed-profile categories can be enabled separately. Disabled profile categories are omitted from the prompt and recorded request categories. External providers remain subject to separate consent.

Maxer does not give the model direct access to the filesystem, shell, browser, employer accounts, email, arbitrary tools, or application submission. The model returns proposed document edits; Maxer validates claims and requires the user to review and accept them. The inference runtime itself still runs with the access permitted by Maxer's operating-system sandbox.
