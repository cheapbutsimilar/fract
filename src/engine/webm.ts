import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Output,
  WebMOutputFormat,
} from 'mediabunny';

// Loaded only for WebM export. Preserve per-packet durations so Segment.Duration
// includes the final frame of the loop, even when there is no audio track.
export async function createWebm(codec: 'vp9' | 'av1', frameRate: number, seconds: number, withAudio: boolean) {
  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const video = new EncodedVideoPacketSource(codec);
  const audio = withAudio ? new EncodedAudioPacketSource('opus') : null;
  output.addVideoTrack(video, { frameRate });
  if (audio) output.addAudioTrack(audio);
  await output.start();

  // WebCodecs callbacks are synchronous. Serialize writes in callback order
  // and surface rejected writes to the encoder loop or the final flush.
  let pending = Promise.resolve();
  let failure: unknown;
  let firstAudioTime: number | undefined;
  function enqueue(write: () => Promise<void>) {
    if (failure) throw failure;
    pending = pending.then(() => {
      if (!failure && output.state === 'started') return write();
    }).catch(error => { failure = error; });
  }

  return {
    target,
    addVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) {
      enqueue(() => video.add(EncodedPacket.fromEncodedChunk(chunk), meta));
    },
    addAudioChunk(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) {
      if (!audio) return;
      enqueue(() => {
        const packet = EncodedPacket.fromEncodedChunk(chunk);
        // Opus flushes a padded packet. Preserve the samples needed for decoder
        // priming, but do not let its padding extend the container's loop time.
        firstAudioTime ??= packet.timestamp;
        const remaining = seconds - (packet.timestamp - firstAudioTime);
        const clipped = remaining < packet.duration ? packet.clone({ duration: Math.max(0, remaining) }) : packet;
        return audio.add(clipped, meta);
      });
    },
    async finalize() {
      await pending;
      if (failure) throw failure;
      await output.finalize();
    },
    cancel() {
      if (output.state === 'started') return output.cancel();
    },
  };
}
