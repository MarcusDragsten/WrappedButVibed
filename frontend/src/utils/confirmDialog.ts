export function isConfirmPhraseMatched(input: string, requiredPhrase?: string): boolean {
  if (!requiredPhrase) return true;
  return input.trim().toUpperCase() === requiredPhrase.trim().toUpperCase();
}
