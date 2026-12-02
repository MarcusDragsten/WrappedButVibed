export const PAD_THEMES = [
  { bg: 'bg-[#E84545]', hover: 'hover:bg-[#D13A3A]', ink: 'text-[#FFFFFF]', hex: '#E84545', letter: 'A', shape: 'Triangle' },
  { bg: 'bg-[#3B82F6]', hover: 'hover:bg-[#2563EB]', ink: 'text-[#FFFFFF]', hex: '#3B82F6', letter: 'B', shape: 'Diamond' },
  { bg: 'bg-[#F5B82E]', hover: 'hover:bg-[#E0A41C]', ink: 'text-[#1A1202]', hex: '#F5B82E', letter: 'C', shape: 'Circle' },
  { bg: 'bg-[#1ED760]', hover: 'hover:bg-[#19C255]', ink: 'text-[#071A0D]', hex: '#1ED760', letter: 'D', shape: 'Square' },
] as const;

export function AnswerShape({ index, size = 20 }: { index: number; size?: number }) {
  const idx = index % 4;
  if (idx === 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <polygon points="12,3 22,20 2,20" />
      </svg>
    );
  }
  if (idx === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <polygon points="12,2 22,12 12,22 2,12" />
      </svg>
    );
  }
  if (idx === 2) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
    </svg>
  );
}
