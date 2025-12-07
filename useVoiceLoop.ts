// src/hooks/useVoiceLoop.ts
import { useState, useEffect, useRef, useCallback } from 'react';

type VoiceStatus = 'IDLE' | 'LISTENING' | 'PROCESSING' | 'SPEAKING';

interface UseVoiceLoopProps {
  onInputReceived: (text: string) => void;
  language: 'en-US' | 'hi-IN' | 'es-ES';
}

export const useVoiceLoop = ({ onInputReceived, language }: UseVoiceLoopProps) => {
  const [status, setStatus] = useState<VoiceStatus>('IDLE');
  const [transcript, setTranscript] = useState('');
  
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const isVoiceModeRef = useRef(false);
  const isProcessingRef = useRef(false);

  // 1. Initialize Speech Engine safely
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.continuous = false; // Safer to restart manually
        recognition.interimResults = true;
        recognition.lang = language;
        recognitionRef.current = recognition;
      }
    }
  }, [language]);

  // 2. The Start Command (Safe)
  const startListening = useCallback(() => {
    if (!recognitionRef.current || isProcessingRef.current || status === 'SPEAKING') return;

    try {
      recognitionRef.current.start();
      setStatus('LISTENING');
    } catch (e) {
      // Already started? Ignore.
      console.warn("Mic start error (benign):", e);
    }
  }, [status]);

  // 3. The Stop Command
  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setStatus('IDLE');
  }, []);

  // 4. Handle Engine Events
  useEffect(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let final = '';
      let interim = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }

      setTranscript(interim || final);

      if (final) {
        // STOP listening immediately to process
        recognition.stop();
        isProcessingRef.current = true;
        setStatus('PROCESSING');
        onInputReceived(final);
      }
    };

    recognition.onend = () => {
      // If we are in Voice Mode AND not processing/speaking, we MUST restart
      if (isVoiceModeRef.current && !isProcessingRef.current) {
        startListening();
      } else if (!isProcessingRef.current) {
        setStatus('IDLE');
      }
    };

    return () => {
      recognition.onresult = null;
      recognition.onend = null;
    };
  }, [startListening, onInputReceived]);

  // 5. Text-To-Speech (The AI Voice)
  const speak = useCallback((text: string, onComplete?: () => void) => {
    window.speechSynthesis.cancel(); // Clear queue
    isProcessingRef.current = true;
    setStatus('SPEAKING');

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.0;
    
    // Voice selection logic (Simplified)
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(v => v.lang.startsWith(language.split('-')[0]));
    if (preferredVoice) utterance.voice = preferredVoice;

    utterance.onend = () => {
      isProcessingRef.current = false;
      // CRITICAL: Restart loop here
      if (isVoiceModeRef.current) {
        startListening();
      } else {
        setStatus('IDLE');
      }
      if (onComplete) onComplete();
    };

    // Safety fallback: If audio fails, unlock the loop after 5s
    const safetyTimer = setTimeout(() => {
      if (isProcessingRef.current) {
        console.warn("TTS Timed out - forcing loop restart");
        isProcessingRef.current = false;
        if (isVoiceModeRef.current) startListening();
      }
    }, 5000 + (text.length * 100)); // Dynamic timeout based on length

    utterance.onerror = () => {
      clearTimeout(safetyTimer);
      isProcessingRef.current = false;
      if (isVoiceModeRef.current) startListening();
    };

    window.speechSynthesis.speak(utterance);
  }, [language, startListening]);

  // 6. Mode Switcher
  const setVoiceMode = (active: boolean) => {
    isVoiceModeRef.current = active;
    if (active) {
      startListening();
    } else {
      stopListening();
      window.speechSynthesis.cancel();
    }
  };

  return { 
    status, 
    transcript, 
    setVoiceMode, 
    speak 
  };
};