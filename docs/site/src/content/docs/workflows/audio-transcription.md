---
title: Private offline audio transcription with Whisper
description: Transcribe meetings, interviews, and voice notes on your computer in Lode. Keep audio private and search timestamped WebVTT transcripts offline.
sidebar:
  label: Offline audio transcription
---

Turn a meeting recording, interview, lecture, or voice note into searchable text with Lode’s **Audio Transcription** desktop plugin. It runs a multilingual Whisper speech-to-text model on your computer and saves a timestamped WebVTT transcript beside the recording.

## Set up Whisper

1. On a compatible desktop build, check **Settings → Official plugins** for **Audio Transcription**. If it isn’t listed yet, you can [build the plugin from source](https://github.com/lode-notes/official-plugins/tree/main/lode-audio-transcription#build-and-verify) and install the package from a file.
2. Enable the plugin for your project. Approve trusted app access and permission to read and write project attachments.
3. Right-click a recording in **Files** and choose **Transcribe recording**. You can also run that command from the palette with the recording open. In the **Audio transcript** tab, choose **Download Whisper**.

The one-time setup downloads about 36 MiB for the engine and model. Lode keeps them in your desktop app’s local WebView cache. If the cache is cleared, download them again.

## Transcribe and search a recording offline

1. [Record audio in Lode](../notes/attachments.md#record-audio) or add an existing recording to your project.
2. Open the **Audio transcript** tab as above and choose **Transcribe recording**. For `Interview.wav`, the plugin saves `Interview.wav.vtt` in the same folder. If a matching `.vtt` or `.srt` transcript already exists, the plugin opens it without overwriting it.
3. Play the recording to highlight the current cue, or click a cue to jump to its timestamp. In [Project Search](../notes/search.md#find-text-in-images-scans-and-recordings), search for a phrase and open the matching timestamp in the recording. You can still search the saved transcript with the plugin disabled.

The plugin supports recordings up to 100 MiB and 60 minutes. Playback and decoding depend on your desktop WebView’s codecs. If a file can’t be decoded, try a WAV copy. Keep the transcript tab open while it runs; an interrupted transcription starts from the beginning when you retry.

## Correct a transcript

Choose **Edit cue → Save cue** to correct text without moving the cue’s start or end time. Project Search uses the corrected text, and **Restore original** lets you undo all corrections to the plugin’s own WebVTT format. In the plugin settings, choose a spoken language if automatic detection is wrong, or set the default playback speed.

## What stays private?

After setup, transcription, playback, and transcript search work without an internet connection, account, or API key. The plugin doesn’t upload your recordings or transcripts to a transcription service. You can leave Lode’s [Offline mode](../settings/general.md#offline-mode-and-remote-media) on during transcription.

Recordings and transcripts are ordinary project files. If you choose to sync, back up, or share the project, those files can be included like other attachments.
