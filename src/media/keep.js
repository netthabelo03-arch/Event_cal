// How long a phone or browser may keep an uploaded picture, video or song
// without asking the server again. Every upload gets a new name and is never
// changed afterwards, so a year is safe. Before this it was one hour, and the
// same files were downloaded again and again (performance review, Dec 2026).
export const KEEP_SECONDS = '31536000';
