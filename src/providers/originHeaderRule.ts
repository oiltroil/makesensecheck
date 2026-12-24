export type OriginRuleSlot = 'custom' | 'ollama';

const RULE_ID_BY_SLOT: Record<OriginRuleSlot, number> = {
  custom: 9101,
  ollama: 9102,
};

const activeOriginBySlot = new Map<OriginRuleSlot, string>();

export function clearOriginHeaderRuleCache(): void {
  activeOriginBySlot.clear();
}

/**
 * Registers a Chrome MV3 session DNR rule that strips the browser-attached
 * `Origin: chrome-extension://<id>` header on outgoing extension `fetch()`
 * requests to the configured custom/local API origin.
 *
 * Scoped strictly to `initiatorDomains: [chrome.runtime.id]` and the target
 * origin (`|https://host/*`), so regular web pages are never affected.
 */
export async function ensureStripExtensionOriginRule(
  slot: OriginRuleSlot,
  baseUrl: string
): Promise<boolean> {
  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return false;
  }
  if (!origin || origin === 'null') return false;

  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome;
  const dnr = chromeApi?.declarativeNetRequest;
  const extensionId = chromeApi?.runtime?.id;
  if (!dnr?.updateSessionRules || !extensionId) {
    return false;
  }

  if (activeOriginBySlot.get(slot) === origin) {
    return true;
  }

  const ruleId = RULE_ID_BY_SLOT[slot];
  try {
    await dnr.updateSessionRules({
      removeRuleIds: [ruleId],
      addRules: [
        {
          id: ruleId,
          priority: 1,
          action: {
            type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
            requestHeaders: [
              {
                header: 'Origin',
                operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation,
              },
            ],
          },
          condition: {
            urlFilter: `|${origin}/*`,
            initiatorDomains: [extensionId],
            resourceTypes: [
              'xmlhttprequest' as chrome.declarativeNetRequest.ResourceType,
              'other' as chrome.declarativeNetRequest.ResourceType,
            ],
          },
        },
      ],
    });
    activeOriginBySlot.set(slot, origin);
    return true;
  } catch {
    // Non-fatal: continue with regular fetch if DNR is unavailable or rejected
    return false;
  }
}
