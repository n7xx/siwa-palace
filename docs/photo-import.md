# Siwa photo import

Prepared archive layout: `manifest.json` plus `files/` containing optimized WebP images (HEIC converted, max 1920px, quality 82) and MP4 videos. Identical source hashes share one storage object; gallery order and room photo order are preserved, with duplicate room photos removed per room.

Mapping: generic root images/videos -> gallery (`experience`), hero -> `hero`, rooms section -> `rooms`, about folder -> `about-story`, trip image -> `destination-trip`, named attractions -> `destination-<place>`, room folders -> photos of all five rooms in that category. Categories Single/Double/Triple are ensured with occupancy 1, 1-2, 2-3. Fifteen rooms are ensured: Palm/Salt/Olive/Date/Spring, Shali/Dakrour/Fatnas/Oracle/Cleopatra, Great Sand Sea/Salt Lakes/Amun/Siwa House/Nature Reserve.

Run in the migrate/backend image with the prepared directory and storage volume mounted. Dry-run first:

```sh
node dist/photo-import.js --manifest-dir /work/siwa-photos-prepared --storage-root /var/lib/siwa/storage --dry-run
node dist/photo-import.js --manifest-dir /work/siwa-photos-prepared --storage-root /var/lib/siwa/storage
```

Database URL: `PHOTO_IMPORT_DATABASE_URL` or `MIGRATION_DATABASE_URL`. Repeatable: storage objects and rooms/categories upsert; imported gallery rows (caption importKey `siwa-photo:%`) are replaced in one transaction. Run Staging, verify counts/pages, then Production with its own database/storage volume.
