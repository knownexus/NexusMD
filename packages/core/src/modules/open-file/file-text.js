// What every screen that edits a file on disk needs around its text.

// The line ending a file is written back with: whichever its lines mostly use (a tie goes to the
// first line's), so one stray CRLF in an LF file doesn't convert the whole file.
export function majorityEol(text) {
  const crlf = (text.match(/\r\n/g) || []).length
  const lf = (text.match(/\n/g) || []).length - crlf
  if (crlf !== lf) return crlf > lf ? '\r\n' : '\n'
  const first = text.indexOf('\n')
  return first > 0 && text[first - 1] === '\r' ? '\r\n' : '\n'
}

// The message of an error that crossed IPC, without Electron's "Error invoking remote method" wrapper.
export function ipcMessage(e) {
  return String(e?.message ?? e ?? '').replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '').trim()
}
