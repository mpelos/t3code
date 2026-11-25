import { Atom } from "effect/reactivity";
import { isNarrationConfigured, type EnvironmentId } from "@t3tools/contracts";
import {
  NarrationController,
  inspectNarrationAudio,
  type NarrationPlaybackOptions,
} from "@t3tools/client-runtime/narration";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { narrationContextAtom, narrationEnvironment } from "./narrationEnvironment";

function playNarration(bytes: Uint8Array, signal: AbortSignal, options: NarrationPlaybackOptions) {
  return new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: "audio/mpeg" }));
    const player = new Audio(url);
    let finished = false;
    let paused = true;
    let ready = false;
    const progress = () => {
      if (ready) options.onProgress(player.currentTime);
    };
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener("abort", abort);
      player.onended = null;
      player.onerror = null;
      player.ontimeupdate = null;
      player.onloadedmetadata = null;
      player.onseeked = null;
      player.pause();
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      finish();
      return;
    }
    player.onended = () => {
      progress();
      finish();
    };
    player.onerror = () => finish(new Error("Could not play the generated audio."));
    player.ontimeupdate = progress;
    const readyToPlay = () => {
      if (finished || ready) return;
      player.onseeked = null;
      ready = true;
      options.onReady({
        setRate: (rate) => {
          player.playbackRate = rate;
        },
        setPaused: (next) => {
          paused = next;
          if (paused) player.pause();
          else
            void player.play().catch((error: unknown) => {
              if (
                !paused &&
                !signal.aborted &&
                !(error instanceof DOMException && error.name === "AbortError")
              )
                finish(new Error("Audio playback was blocked. Try reading the response again."));
            });
        },
      });
    };
    const initialize = () => {
      if (finished || ready) return;
      player.onseeked = readyToPlay;
      player.currentTime = options.startSeconds;
      if (!player.seeking) readyToPlay();
    };
    player.onloadedmetadata = initialize;
    if (player.readyState >= 1) initialize();
  });
}

export const narrationAtom = Atom.make((get) => {
  const registry = get.registry;
  const controller = new NarrationController<EnvironmentId>({
    synthesize: async (text, environmentId, signal) => {
      const result = await runAtomCommand(
        registry,
        narrationEnvironment.narrate,
        {
          environmentId,
          input: { text, signal },
        },
        { reportFailure: false },
      );
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      return result.value;
    },
    inspect: async (bytes) => {
      const decoder = new OfflineAudioContext(1, 1, 8000);
      return inspectNarrationAudio(await decoder.decodeAudioData(Uint8Array.from(bytes).buffer));
    },
    play: playNarration,
  });
  let previous = registry.get(narrationContextAtom);
  get.addFinalizer(
    registry.subscribe(narrationContextAtom, (speech) => {
      if (
        speech.environmentId !== previous.environmentId ||
        speech.narration?.provider !== previous.narration?.provider ||
        !isNarrationConfigured(speech.narration) ||
        !speech.canOperate
      )
        controller.stop();
      previous = speech;
    }),
  );
  get.addFinalizer(() => controller.stop());
  return controller;
}).pipe(Atom.keepAlive);
