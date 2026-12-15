import type { MscMessage } from '../../types/messages';

export const CONTEXT_INVALIDATED_MSG =
  'Расширение обновилось: обновите вкладку (F5), чтобы подключить новую версию. Если вы дописываете сообщение, сначала отправьте или скопируйте текст.';

export function isContextInvalidatedError(err: unknown): boolean {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
      return true;
    }
  } catch {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /extension context invalidated|context invalidated/i.test(msg);
}

export function sendRuntimeMessage<T>(msg: MscMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
        reject(new Error('Extension context invalidated.'));
        return;
      }
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response as T);
      });
    } catch (err) {
      reject(err);
    }
  });
}
