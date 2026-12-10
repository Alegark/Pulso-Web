/**
 * An album page is drawn by the Telegram panel, which local mode does not mount. When local mode starts with an
 * album open: a saved (catalogue) album has nothing local to show, so the user goes back to Biblioteca; a loose
 * album keeps its downloaded songs, shown by the read-only list that already exists.
 */
export function albumSelectionInLocalMode(saved:boolean):'close'|'local-tracks'{
 return saved?'close':'local-tracks';
}
