import { useState, useEffect, useCallback, useRef } from 'react';

/** Pick a recording container the current Chromium/Electron build actually supports. */
function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const c of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      /* keep trying */
    }
  }
  return undefined;
}

export function useVoiceRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('default');
  const [volume, setVolume] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const releaseResources = useCallback(() => {
    if (animationFrameRef.current != null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    streamRef.current?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        /* already stopped */
      }
    });
    streamRef.current = null;
    mediaRecorderRef.current = null;
    setVolume(0);
  }, []);

  const getMicrophones = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      setMicrophones(devices.filter((device) => device.kind === 'audioinput'));
    } catch (err) {
      console.error('Error listing microphones:', err);
    }
  }, []);

  useEffect(() => {
    void getMicrophones();
    if (navigator.mediaDevices) {
      navigator.mediaDevices.ondevicechange = getMicrophones;
      return () => {
        if (navigator.mediaDevices) navigator.mediaDevices.ondevicechange = null;
      };
    }
  }, [getMicrophones]);

  /**
   * Starts recording. Resolves only when the recorder is really running (the UI must never show
   * "Recording" for a session that failed); rejects with a user-readable error otherwise.
   */
  const startRecording = useCallback(async () => {
    setIsRecording(false);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Voice recording is not available in this window.');
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Voice recording is not supported on this device.');
    }
    // Never leave a previous recorder dangling.
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    releaseResources();

    let stream: MediaStream | null = null;
    try {
      const constraints: MediaStreamConstraints =
        selectedMicId && selectedMicId !== 'default' ? { audio: { deviceId: { exact: selectedMicId } } } : { audio: true };
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) throw new Error('No microphone audio track is available.');
      streamRef.current = stream;

      // Volume visualisation is cosmetic — a failure here must not abort recording.
      try {
        const AudioContextClass =
          window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextClass) {
          const audioContext = new AudioContextClass();
          const source = audioContext.createMediaStreamSource(stream);
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          audioContextRef.current = audioContext;
          analyserRef.current = analyser;
          const bufferLength = analyser.frequencyBinCount;
          const dataArray = new Uint8Array(bufferLength);
          const updateVolume = () => {
            const a = analyserRef.current;
            if (!a) return;
            a.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < bufferLength; i++) sum += dataArray[i];
            setVolume(sum / bufferLength / 128);
            animationFrameRef.current = requestAnimationFrame(updateVolume);
          };
          updateVolume();
        }
      } catch {
        /* volume meter is optional */
      }

      const mimeType = pickMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = () => {
        releaseResources();
        setIsRecording(false);
      };
      recorder.onstop = () => {
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type });
        chunks.length = 0;
        setIsRecording(false);
        releaseResources();
        // Empty recordings are not delivered — the composer shows "no audio captured" instead.
        if (blob.size > 0) setAudioBlob(blob);
      };
      // If the mic disappears mid-recording, stop cleanly instead of claiming to record.
      const onTrackEnded = () => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          /* ignore */
        }
        releaseResources();
        setIsRecording(false);
      };
      audioTracks.forEach((t) => t.addEventListener('ended', onTrackEnded, { once: true }));

      mediaRecorderRef.current = recorder;
      setAudioBlob(null);
      recorder.start(250);
      if (recorder.state !== 'recording') throw new Error('The recorder did not start.');
      setIsRecording(true);
    } catch (err) {
      releaseResources();
      setIsRecording(false);
      const raw = err instanceof Error ? err.message : '';
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || /permission|denied/i.test(raw)) {
        throw new Error('Microphone permission was denied — allow microphone access for Flowr.');
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /no device|not found|no microphone/i.test(raw)) {
        throw new Error('No microphone was found — connect one and try again.');
      }
      if (name === 'NotReadableError') {
        throw new Error('The microphone is busy in another app — close it and try again.');
      }
      throw err instanceof Error ? err : new Error('Microphone unavailable.');
    }
  }, [selectedMicId, releaseResources]);

  const stopRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
      return;
    }
    // Nothing was recording — make sure the UI never sticks on "Recording".
    releaseResources();
    setIsRecording(false);
  }, [releaseResources]);

  return {
    isRecording,
    audioBlob,
    microphones,
    selectedMicId,
    setSelectedMicId,
    volume,
    startRecording,
    stopRecording,
    refreshMicrophones: getMicrophones,
  };
}
