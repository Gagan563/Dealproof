export async function toWisprWav(recording) {
  const context = new AudioContext();
  let decoded;
  try {
    decoded = await context.decodeAudioData(await recording.arrayBuffer());
  } finally {
    await context.close();
  }

  const sampleRate = 16000;
  const length = Math.max(
    1,
    Math.round((decoded.length * sampleRate) / decoded.sampleRate),
  );
  const offline = new OfflineAudioContext(1, length, sampleRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const wav = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const writeTag = (offset, tag) => {
    for (let index = 0; index < tag.length; index++)
      wav.setUint8(offset + index, tag.charCodeAt(index));
  };
  writeTag(0, "RIFF");
  wav.setUint32(4, wav.byteLength - 8, true);
  writeTag(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, sampleRate, true);
  wav.setUint32(28, sampleRate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  writeTag(36, "data");
  wav.setUint32(40, wav.byteLength - 44, true);
  samples.forEach((sample, index) => {
    const clipped = Math.max(-1, Math.min(1, sample));
    wav.setInt16(44 + index * 2, clipped * (clipped < 0 ? 32768 : 32767), true);
  });
  return wav.buffer;
}
