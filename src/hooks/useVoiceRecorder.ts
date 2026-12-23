import { useState, useEffect, useCallback, useRef } from 'react';

/** A finalized piece of the recording: `final` marks the last chunk of a session. */
export interface AudioChunk {
  blob: Blob;
  final: boolean;
  seq: number;
}

export interface StartRecordingOptions {
  /** Live dictation: rotate the recorder every ~2.5s and emit a chunk per segment. */
  live?: boolean;
}

/** Segment length for live dictation — each segment is a complete, independently decodable blob. */
export const LIVE_SEGMENT_MS = 2500;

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
  const [chunk, setChunk] = useState<AudioChunk | null>(null);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('default');
  const [volume, setVolume] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const rotateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveRef = useRef(false);
  const stoppingRef = useRef(false);
  const seqRef = useRef(0);

  const clearRotateTimer = useCallback(() => {
    if (rotateTimerRef.current != null) {
      clearTimeout(rotateTimerRef.current);
      rotateTimerRef.current = null;
    }
  }, []);

  const releaseResources = useCallback(() => {
    clearRotateTimer();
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
    liveRef.current = false;
    stoppingRef.current = false;
    setVolume(0);
  }, [clearRotateTimer]);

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

  const emit = useCallback((blob: Blob, final: boolean) => {
    seqRef.current += 1;
    setChunk({ blob, final, seq: seqRef.current });
  }, []);

  /**
   * Starts recording. Resolves only when the recorder is really running (the UI must never show
   * "Recording" for a session that failed); rejects with a user-readable error otherwise.
   * With `{ live: true }` the recorder rotates every LIVE_SEGMENT_MS and emits an `AudioChunk`
   * per segment so the transcript can appear while speaking; the final chunk arrives on stop.
   */
  const startRecording = useCallback(
    async (opts?: StartRecordingOptions) => {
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
        liveRef.current = !!opts?.live;
        stoppingRef.current = false;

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

        const liveStream = stream;

        const finishSession = () => {
          clearRotateTimer();
          releaseResources();
          setIsRecording(false);
        };

        const scheduleRotation = () => {
          clearRotateTimer();
          if (!liveRef.current) return;
          rotateTimerRef.current = setTimeout(() => {
            const rec = mediaRecorderRef.current;
            if (rec && rec.state === 'recording' && !stoppingRef.current) {
              // onstop emits the segment and immediately starts the next recorder on the same stream.
              rec.stop();
            }
          }, LIVE_SEGMENT_MS);
        };

        const spawnRecorder = () => {
          const mimeType = pickMimeType();
          let recorder: MediaRecorder;
          try {
            recorder = mimeType ? new MediaRecorder(liveStream, { mimeType }) : new MediaRecorder(liveStream);
          } catch {
            recorder = new MediaRecorder(liveStream);
          }
          const chunks: Blob[] = [];

          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          recorder.onerror = () => {
            finishSession();
          };
          recorder.onstop = () => {
            const type = recorder.mimeType || mimeType || 'audio/webm';
            const blob = new Blob(chunks, { type });
            chunks.length = 0;
            const final = stoppingRef.current;
            emit(blob, final);
            if (final) {
              finishSession();
              return;
            }
            // Live rotation: start the next segment on the same stream.
            if (liveRef.current && streamRef.current && !stoppingRef.current) {
              spawnRecorder();
              const next = mediaRecorderRef.current;
              if (next) {
                try {
                  next.start(250);
                  scheduleRotation();
                } catch {
                  finishSession();
                }
              }
            }
          };
          mediaRecorderRef.current = recorder;
        };

        spawnRecorder();
        const recorder = mediaRecorderRef.current;
        if (!recorder) throw new Error('The recorder did not start.');
        setChunk(null);
        // If the mic disappears mid-recording, stop cleanly instead of claiming to record.
        const onTrackEnded = () => {
          stoppingRef.current = true;
          clearRotateTimer();
          const rec = mediaRecorderRef.current;
          if (rec && rec.state !== 'inactive') {
            try {
              rec.stop();
            } catch {
              finishSession();
            }
          } else {
            finishSession();
          }
        };
        audioTracks.forEach((t) => t.addEventListener('ended', onTrackEnded, { once: true }));

        recorder.start(250);
        if (recorder.state !== 'recording') throw new Error('The recorder did not start.');
        setIsRecording(true);
        scheduleRotation();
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
    },
    [selectedMicId, releaseResources, clearRotateTimer, emit],
  );

  const stopRecording = useCallback(() => {
    clearRotateTimer();
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      stoppingRef.current = true;
      try {
        rec.stop();
      } catch {
        releaseResources();
        setIsRecording(false);
      }
      return;
    }
    // Nothing was recording — make sure the UI never sticks on "Recording".
    releaseResources();
    setIsRecording(false);
  }, [clearRotateTimer, releaseResources]);

  return {
    isRecording,
    chunk,
    microphones,
    selectedMicId,
    setSelectedMicId,
    volume,
    startRecording,
    stopRecording,
    refreshMicrophones: getMicrophones,
  };
}
