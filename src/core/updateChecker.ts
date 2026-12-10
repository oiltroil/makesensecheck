import type { UpdateCheckResult } from '../types';
import { MSC_STORAGE_KEYS } from './constants';

export const RELEASE_META_URL = 'https://oiltroil.github.io/makesensecheck/release-meta.json';
export const RELEASES_PAGE_URL = 'https://github.com/oiltroil/makesensecheck/releases/latest';
export const LANDING_INSTALL_URL = 'https://oiltroil.github.io/makesensecheck/#install';
export const DIRECT_ZIP_URL =
  'https://github.com/oiltroil/makesensecheck/releases/latest/download/makesensecheck.zip';
export const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredUpdateState {
  latestVersion: string;
  sizeFormatted?: string;
  updatedAt?: string;
  checkedAt: number;
  dismissedVersion?: string;
}

/**
 * Compares two semantic version strings (e.g. "1.2.0" vs "1.1.0" or "v1.2.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (raw: string): number[] =>
    raw
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function getCurrentExtensionVersion(): string {
  try {
    return chrome.runtime.getManifest().version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

async function readStoredState(): Promise<StoredUpdateState | null> {
  try {
    const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.UPDATE_STATE);
    const raw = data[MSC_STORAGE_KEYS.UPDATE_STATE] as Partial<StoredUpdateState> | undefined;
    if (raw && typeof raw.latestVersion === 'string' && typeof raw.checkedAt === 'number') {
      return {
        latestVersion: raw.latestVersion,
        sizeFormatted: typeof raw.sizeFormatted === 'string' ? raw.sizeFormatted : undefined,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
        checkedAt: raw.checkedAt,
        dismissedVersion:
          typeof raw.dismissedVersion === 'string' ? raw.dismissedVersion : undefined,
      };
    }
  } catch {
    // Ignore storage read issues
  }
  return null;
}

async function writeStoredState(state: StoredUpdateState): Promise<void> {
  try {
    await chrome.storage.local.set({ [MSC_STORAGE_KEYS.UPDATE_STATE]: state });
  } catch {
    // Ignore storage write issues
  }
}

function toResult(
  currentVersion: string,
  state: StoredUpdateState,
  error?: string
): UpdateCheckResult {
  return {
    currentVersion,
    latestVersion: state.latestVersion,
    hasUpdate: compareSemver(state.latestVersion, currentVersion) > 0,
    sizeFormatted: state.sizeFormatted,
    updatedAt: state.updatedAt,
    downloadUrl: DIRECT_ZIP_URL,
    releaseUrl: RELEASES_PAGE_URL,
    installGuideUrl: LANDING_INSTALL_URL,
    checkedAt: state.checkedAt,
    dismissedVersion: state.dismissedVersion,
    error,
  };
}

/**
 * Checks release-meta.json at most once per 24 hours unless force=true.
 * Never throws; offline or network failures degrade silently.
 */
export async function checkForExtensionUpdate(force = false): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentExtensionVersion();
  const cached = await readStoredState();
  const now = Date.now();

  if (!force && cached && now - cached.checkedAt < UPDATE_CHECK_TTL_MS) {
    return toResult(currentVersion, cached);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(RELEASE_META_URL, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      version?: unknown;
      sizeFormatted?: unknown;
      updatedAt?: unknown;
    };
    const latestVersion =
      typeof json.version === 'string' && json.version.trim()
        ? json.version.trim().replace(/^v/i, '')
        : currentVersion;

    const nextState: StoredUpdateState = {
      latestVersion,
      sizeFormatted: typeof json.sizeFormatted === 'string' ? json.sizeFormatted : undefined,
      updatedAt: typeof json.updatedAt === 'string' ? json.updatedAt : undefined,
      checkedAt: now,
      dismissedVersion: cached?.dismissedVersion,
    };
    await writeStoredState(nextState);
    return toResult(currentVersion, nextState);
  } catch (err) {
    const fallbackState: StoredUpdateState = cached ?? {
      latestVersion: currentVersion,
      checkedAt: now,
    };
    return toResult(
      currentVersion,
      fallbackState,
      err instanceof Error ? err.message : 'Не удалось проверить обновления.'
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function dismissUpdateVersion(version: string): Promise<void> {
  const currentVersion = getCurrentExtensionVersion();
  const cached = await readStoredState();
  const nextState: StoredUpdateState = {
    latestVersion: cached?.latestVersion ?? version,
    sizeFormatted: cached?.sizeFormatted,
    updatedAt: cached?.updatedAt,
    checkedAt: cached?.checkedAt ?? Date.now(),
    dismissedVersion: version.trim().replace(/^v/i, ''),
  };
  if (!nextState.latestVersion) {
    nextState.latestVersion = currentVersion;
  }
  await writeStoredState(nextState);
}
