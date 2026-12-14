# Lode AI

An on-demand plugin for the Lode desktop app. Requires a Lode build with the `ai:ask` host capability.

**Source available.** This is an older copy. See the [current source and build instructions](https://github.com/lode-notes/official-plugins/tree/main/lode-ai). Lode AI isn’t listed in either catalog.

## Use it

After building the package, install it from **Settings → Community plugins → Install from file** and enable it for the current project. Right-click an individual Markdown note in Files and choose **Ask AI…**, or run **Ask AI…** from the command palette. The latter uses a Markdown selection if there is one, otherwise the current note. The dialog also offers **Selected notes** and **Project search excerpts**. Review the exact context, ask a question, and send it to the chosen provider. The response can be copied, inserted into an unchanged editor, or saved as a new note.

Project search uses local keyword search and shares up to five excerpts only after you send. Linked notes and attachments are not added automatically. The plugin itself can't read notes, keys, or the response. Right-clicking a note in Files always starts with just that note, even when text is selected in another note.

### Connect a model

Enter the **Model ID** exactly as your provider or local server lists it. No model IDs or keys are bundled, so you can switch models and replace keys directly in the dialog.

- **OpenAI:** an API key and a model that supports Chat Completions.
- **Gemini:** a Gemini API key and a model that supports `generateContent`.
- **Claude:** an Anthropic API key and a model that supports Messages.
- **Hugging Face:** a token with Inference Providers access and a model ID offered by a chat inference provider. A Hub page alone does not guarantee hosted inference.
- **Local:** start the OpenAI-compatible server in your runtime, then enter its loopback URL and model ID. The default server URL is Ollama's `http://127.0.0.1:11434/v1`; LM Studio commonly uses `http://127.0.0.1:1234/v1` and `llama-server` commonly uses `http://127.0.0.1:8080/v1`. A local authentication token is optional. Choose a model that is actually hosted on your machine for offline use; some runtimes can also proxy cloud models.

To use a Hugging Face model **locally**, choose a compatible GGUF repository. For Ollama, pull it with `ollama pull hf.co/OWNER/REPO`, then paste `https://huggingface.co/OWNER/REPO` into **Model ID**. If you selected a specific quantization, use the exact Ollama ID including its tag instead. Alternatively, import or download the GGUF in LM Studio or `llama.cpp`, then use the name advertised by its server. Lode does not download or select models for you.

Saved keys are replaceable and removable in **Manage API key**. Windows stores them in Credential Manager for the app profile; on other platforms they last for the session. Cloud requests share the displayed question and sources with the provider shown on the send button.

## Package and publish

This folder is a complete standalone repository. Copy it, including `.github/`, into a separate repository such as `owner/lode-ai`. Node 22.13 or newer is required; there are no npm dependencies.

```sh
npm test
npm run build
```

For local testing, sideload the resulting `dist/lode-tools.ai-0.1.0.lode-plugin`. Push a tag matching the version in `manifest.json` (for example `v0.1.0`) in the standalone repository. The workflow publishes the package and a `catalog-entry.json` describing the release repository, tag, asset, and checksum. Add that entry to the `plugins` array of your Lode catalog's `catalog.json`. The plugin can then be downloaded in Lode without updating the application or installing a model.
