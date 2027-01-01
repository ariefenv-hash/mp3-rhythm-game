/** 共享的轻量 AudioContext：只用于 decodeAudioData 与 createBuffer，不承担播放。 */
let shared: AudioContext | null = null;

export function getSharedDecodeContext(): AudioContext {
  if (shared) return shared;
  const AC = window.AudioContext ||
    (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
  shared = new AC();
  return shared;
}
