import './v68-continuous-fixture';
import {createPlaylist} from '../../src/library/library';

// TESTONLY: an empty destination playlist for the queued "add to playlist" case.
Object.assign(window,{seedV92cDestination:async()=>{await createPlaylist('Destino sintético');}});
