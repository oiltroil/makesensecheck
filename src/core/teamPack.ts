import type { MscSettings, TextTone } from '../types';
import { TONE_LABELS } from './constants';

export type TeamStopWordEntry = NonNullable<MscSettings['teamStopWords']>[number];

export interface TeamRulesPackPayload {
  customDictionary: string[];
  teamStopWords: TeamStopWordEntry[];
  siteTones: Record<string, TextTone>;
  customStyleGuide: string;
}

interface WirePackV1 {
  v: 1;
  d?: string[];
  s?: Array<[string, string?]>;
  t?: Record<string, string>;
  g?: string;
}

const PREFIX_DEFLATE = 'msc-pack:v1:';
const PREFIX_PLAIN = 'msc-pack:v1j:';
const MAX_PACK_INPUT_CHARS = 64_000;
const MAX_PAYLOAD_BYTES = 256_000;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const clean = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const binary = atob(clean + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

// pipeThrough drains the readable side while writing. Waiting for writer.write()
// before the first read can deadlock on Chromium's stream backpressure.
async function transformBytes(
  input: Uint8Array,
  codec: CompressionStream | DecompressionStream
): Promise<Uint8Array> {
  const reader = new Blob([new Uint8Array(input)]).stream().pipeThrough(codec).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PAYLOAD_BYTES) {
      await reader.cancel();
      throw new Error('Пакет правил превышает допустимый размер.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function deflateBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    return await transformBytes(input, new CompressionStream('deflate-raw'));
  } catch {
    return null; // v1j is supported on browsers without deflate-raw.
  }
}

/**
 * Encodes team dictionary, stop-words, per-site tones, and style guide into a compact
 * shareable clipboard string (`msc-pack:v1:...`). Never includes API keys or provider secrets.
 */
export async function encodeTeamRulesPack(pack: TeamRulesPackPayload): Promise<string> {
  const wire: WirePackV1 = { v: 1 };
  const cleanDict = Array.from(
    new Set(pack.customDictionary.map((w) => w.trim().toLowerCase()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'ru'));
  if (cleanDict.length > 0) wire.d = cleanDict;

  const cleanStops = pack.teamStopWords
    .filter((item) => item.word.trim().length >= 2)
    .map((item): [string, string?] =>
      item.replacement?.trim()
        ? [item.word.trim().toLowerCase(), item.replacement.trim()]
        : [item.word.trim().toLowerCase()]
    );
  if (cleanStops.length > 0) wire.s = cleanStops;

  const validTones = new Set(Object.keys(TONE_LABELS));
  const cleanTones: Record<string, string> = {};
  for (const [host, tone] of Object.entries(pack.siteTones)) {
    const normHost = host.trim().toLowerCase().replace(/^www\./, '');
    if (normHost && validTones.has(tone)) {
      cleanTones[normHost] = tone;
    }
  }
  if (Object.keys(cleanTones).length > 0) wire.t = cleanTones;

  const cleanGuide = pack.customStyleGuide.trim().slice(0, 1200);
  if (cleanGuide) wire.g = cleanGuide;

  const rawBytes = new TextEncoder().encode(JSON.stringify(wire));
  if (rawBytes.length > MAX_PAYLOAD_BYTES) throw new Error('Пакет правил превышает допустимый размер.');
  const compressed = await deflateBytes(rawBytes);
  const encoded = compressed && compressed.length < rawBytes.length
    ? PREFIX_DEFLATE + bytesToBase64Url(compressed)
    : PREFIX_PLAIN + bytesToBase64Url(rawBytes);
  if (encoded.length > MAX_PACK_INPUT_CHARS) throw new Error('Пакет правил слишком большой для импорта.');
  return encoded;
}

/**
 * Decodes and strictly validates a shared `msc-pack:v1:...` string.
 */
export async function decodeTeamRulesPack(rawInput: string): Promise<TeamRulesPackPayload> {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > MAX_PACK_INPUT_CHARS) {
    throw new Error('Некорректная строка пакета правил.');
  }

  let jsonBytes: Uint8Array;
  if (trimmed.startsWith(PREFIX_DEFLATE)) {
    const payload = trimmed.slice(PREFIX_DEFLATE.length).trim();
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Браузер не поддерживает распаковку сжатого пакета правил.');
    }
    jsonBytes = await transformBytes(base64UrlToBytes(payload), new DecompressionStream('deflate-raw'));
  } else if (trimmed.startsWith(PREFIX_PLAIN)) {
    const payload = trimmed.slice(PREFIX_PLAIN.length).trim();
    jsonBytes = base64UrlToBytes(payload);
  } else {
    throw new Error('Строка должна начинаться с «msc-pack:v1:».');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
  } catch {
    throw new Error('Пакет правил повреждён (невалидный JSON).');
  }

  if (!parsed || typeof parsed !== 'object' || (parsed as { v?: unknown }).v !== 1) {
    throw new Error('Неподдерживаемая версия пакета правил.');
  }

  const wire = parsed as WirePackV1;
  const customDictionary = Array.isArray(wire.d)
    ? Array.from(
        new Set(
          wire.d
            .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
            .map((w) => w.trim().toLowerCase())
        )
      )
    : [];

  const teamStopWords: TeamStopWordEntry[] = Array.isArray(wire.s)
    ? wire.s
        .filter(
          (pair): pair is [string, string?] =>
            Array.isArray(pair) && typeof pair[0] === 'string' && pair[0].trim().length >= 2
        )
        .map((pair) => ({
          word: pair[0].trim().toLowerCase(),
          replacement:
            typeof pair[1] === 'string' && pair[1].trim() ? pair[1].trim() : undefined,
        }))
    : [];

  const validTones = new Set(Object.keys(TONE_LABELS));
  const siteTones: Record<string, TextTone> = {};
  if (wire.t && typeof wire.t === 'object' && !Array.isArray(wire.t)) {
    for (const [host, tone] of Object.entries(wire.t)) {
      const normHost = host.trim().toLowerCase().replace(/^www\./, '');
      if (normHost && typeof tone === 'string' && validTones.has(tone)) {
        siteTones[normHost] = tone as TextTone;
      }
    }
  }

  const customStyleGuide = typeof wire.g === 'string' ? wire.g.trim().slice(0, 1200) : '';

  return {
    customDictionary,
    teamStopWords,
    siteTones,
    customStyleGuide,
  };
}
