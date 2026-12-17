// Only a self-hosted LanguageTool server bound to localhost. Public service
// explicitly disallows automated queries. Never follow redirects.
const categories = {
  PUNCTUATION: 'punctuation', TYPOGRAPHY: 'punctuation',
  GRAMMAR: 'spelling', TYPOS: 'spelling', CASING: 'spelling',
  STYLE: 'style', LOGIC: 'logic',
};
// The Russian module also emits generic MISC for repetitions and compounds.
// The corpus treats both as spelling. Preserve all other unknowns as FP.
export function mapCategory(id, category) {
  if (id === 'RU_COMPOUNDS' || id === 'WORD_REPEAT_RULE') return 'spelling';
  return categories[category] ?? 'unmapped';
}
export async function check(text) {
  const response = await fetch('http://127.0.0.1:18087/v2/check', {
    method: 'POST', redirect: 'error', body: new URLSearchParams({ language: 'ru-RU', text }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error(await response.text());
  const {matches, software, warnings} = await response.json();
  if (software.name !== 'LanguageTool' || warnings?.incompleteResults) throw Error('Invalid LT response');
  return matches.map(({rule, offset, length, replacements}) => ({
    id: rule.id, category: mapCategory(rule.id, rule.category.id),
    originalFragment: text.slice(offset, offset + length),
    startOffset: offset, endOffset: offset + length,
    replacements: replacements.slice(0, 3).map(r => r.value),
  }));
}
