const roomCodePattern = /^[A-HJ-NP-Z2-9]{10}$/i;

export function normalizeRoomCode(value: string | null): string | null {
  return value !== null && roomCodePattern.test(value) ? value.toUpperCase() : null;
}

export function parseRoomInput(input: string): string | null {
  const value = input.trim();
  const code = normalizeRoomCode(value);
  if (code) return code;

  try {
    let path = value.split(/[?#]/, 1)[0];
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      if (url.username || url.password) return null;
      path = url.pathname;
    }

    const match = /^\/?room\/([^/]+)\/?$/i.exec(path);
    return match ? normalizeRoomCode(decodeURIComponent(match[1])) : null;
  } catch {
    return null;
  }
}
