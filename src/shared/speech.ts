/**
 * Browser-native Russian text-to-speech helper (Web Speech API, 100% local/offline).
 */

export function isRussianSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stopRussianSpeech(): void {
  if (!isRussianSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech errors
  }
}

export function speakRussianText(text: string, onEnd?: () => void): boolean {
  const clean = text.trim();
  if (!clean || !isRussianSpeechSupported()) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean.slice(0, 4000));
    utterance.lang = 'ru-RU';
    utterance.rate = 1.02;

    const voices = window.speechSynthesis.getVoices?.() ?? [];
    const ruVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('ru') && /irina|svetlana|milena|google/i.test(v.name)) ??
      voices.find((v) => v.lang.toLowerCase().startsWith('ru'));
    if (ruVoice) {
      utterance.voice = ruVoice;
    }

    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}
