import type {CollectionSlot} from '../playback/continuous-collection';
import type {Playlist, Track} from '../library/library';
export interface TrackMenuHost {
 canOrganize: boolean; canAppend: boolean;
 /** Favorite, playlist additions: accepted (and queued) while a bot download is saving. */
 canQueueOrganize?: boolean; queuedFavorite?: (trackId: string) => boolean | undefined; queuedPlaylistAdd?: (playlistId: string, trackId: string) => boolean; playlists: readonly Playlist[];
 libraryTrackIds: ReadonlySet<string>; tracksById: ReadonlyMap<string, Track>; removalEligibleTracks: ReadonlySet<string>;
 onToggleFavorite: (trackId: string) => void; onAddToLibrary: (trackId: string) => void;
 onAddToPlaylist: (playlistId: string, trackId: string) => void;
 onQueueNext: (trackId: string) => void; onQueueLater: (trackId: string) => void;
 onOpenRemoval: (trackId: string, opener: HTMLButtonElement) => void;
 onPlayTracks: (trackIds: readonly string[], shuffle?: boolean, startIndex?: number, collectionSlots?: readonly CollectionSlot[]) => void; onTogglePlayPause: () => void;
 collectionShuffled?: (collectionSlots: readonly CollectionSlot[]) => boolean;
 onShuffleCollection: (trackIds: readonly string[], collectionSlots?: readonly CollectionSlot[]) => void;
}
