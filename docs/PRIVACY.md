# Privacy / Soukromí  {#privacy}

**EN** – GPSTorner has no backend, no accounts, no analytics and no advertising. All places, routes, schedules,
history and settings are stored locally in your browser’s IndexedDB (desktop: the app’s web view storage) and can be
deleted in *Settings → Delete all local data*.

External services contacted **directly from your browser**, only when you use the corresponding feature:

| Service | Purpose | Data they receive | Policy |
|---|---|---|---|
| OpenFreeMap (tiles.openfreemap.org) | map tiles, fonts | IP address, visible map area | openfreemap.org |
| EOX s2maps (tiles.maps.eox.at) | satellite tiles (only when Satellite is selected) | IP, map area | s2maps.eu |
| Photon by Komoot (photon.komoot.io) | search suggestions | IP, typed text (≥3 chars) | photon.komoot.io |
| Nominatim / OSMF (nominatim.openstreetmap.org) | full search on Enter | IP, search text | osmfoundation.org/wiki/Privacy_Policy |
| FOSSGIS OSRM (routing.openstreetmap.de) | road routes | IP, waypoint coordinates | routing.openstreetmap.de |

All URLs can be replaced with self-hosted instances in *Settings → Data providers*. The GPSTorner Bridge runs on
your computer (127.0.0.1 only), needs a pairing code, never asks for Apple ID credentials or verification codes and
stores nothing on disk.

**CZ** – GPSTorner nemá backend, účty, analytiku ani reklamy. Místa, trasy, plány, historie a nastavení jsou uloženy
lokálně v IndexedDB vašeho prohlížeče a lze je smazat v *Nastavení → Smazat všechna lokální data*. Výše uvedené služby
kontaktuje přímo váš prohlížeč, a to jen při použití příslušné funkce; vidí vaši IP adresu a požadovanou oblast,
text nebo souřadnice. Adresy lze nahradit vlastními servery v *Nastavení → Poskytovatelé dat*. Bridge běží jen na
vašem počítači (127.0.0.1), vyžaduje párovací kód, nikdy nežádá Apple ID ani ověřovací kódy a nic neukládá na disk.
