export function normalizeCommandText(text: string): string {
  return text.trim().toLowerCase();
}

export function startsWithCommand(text: string, command: string): boolean {
  const normalizedText = normalizeCommandText(text);
  const normalizedCommand = normalizeCommandText(command);
  return normalizedText === normalizedCommand || normalizedText.startsWith(`${normalizedCommand} `);
}

export function startsWithAnyCommand(text: string, commands: string[]): boolean {
  return commands.some(command => startsWithCommand(text, command));
}
