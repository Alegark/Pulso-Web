// Run the compiled-app cases with the shared synthetic account and Telegram SDK.
process.env.PLAYLIST_RESUME_MODE='v79-retry,v79-other-track,v79-fallback,v79-partial';
await import('./check-playlist-resume-main.mjs');
