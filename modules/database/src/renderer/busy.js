// What the Database screen has that closing it would lose, as ViewDbManager reports it.
let busy = { running: false, typed: false }
export const setBusy = next => { busy = next }
export const closeWarning = () => (busy.running ? 'A query is still running. Its result will be lost.' : busy.typed ? 'The queries you typed will be lost.' : null)
