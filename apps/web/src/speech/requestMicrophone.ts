export async function requestMicrophone(
  microphoneId: string,
  signal?: AbortSignal,
): Promise<MediaStream> {
  signal?.throwIfAborted();
  const constraints = { audio: microphoneId ? { deviceId: { exact: microphoneId } } : true };
  const open = async () => {
    signal?.throwIfAborted();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      const name = typeof error === "object" && error !== null && "name" in error ? error.name : "";
      if (!microphoneId || (name !== "OverconstrainedError" && name !== "NotFoundError"))
        throw error;
      signal?.throwIfAborted();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    return stream;
  };
  const acquire = async () => {
    const desktop = window.desktopBridge;
    if (desktop?.getClientPlatform() === "darwin") {
      const granted = await desktop.requestMicrophoneAccess();
      signal?.throwIfAborted();
      if (!granted)
        throw new DOMException("Microphone access was denied by macOS.", "NotAllowedError");
    }
    try {
      return await open();
    } catch (error) {
      if (
        signal?.aborted ||
        !(error instanceof DOMException) ||
        (error.name !== "NotFoundError" && error.name !== "NotReadableError") ||
        desktop?.getClientPlatform() !== "linux" ||
        !(await desktop.restartAudioService?.().catch(() => false))
      )
        throw error;
      signal?.throwIfAborted();
      return open();
    }
  };
  return new Promise<MediaStream>((resolve, reject) => {
    const onAbort = () => reject(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    void acquire().then(
      (media) => {
        signal?.removeEventListener("abort", onAbort);
        if (signal?.aborted) media.getTracks().forEach((track) => track.stop());
        else resolve(media);
      },
      (error: unknown) => {
        signal?.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}
