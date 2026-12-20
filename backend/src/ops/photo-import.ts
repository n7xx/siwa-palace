import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import type { Pool } from "pg";
import { audit } from "../identity.js";

export interface PhotoItem {
  role: string;
  order: number;
  source: string;
  file: string;
  sha256: string;
  contentType: string;
  type: "image" | "video";
  alt: string;
  _size?: number;
  variants?: { file: string; width: number; _size?: number }[];
}
export interface PhotoManifest {
  version: number;
  items: PhotoItem[];
}
export const ROOM_NAMES: Record<string, string[]> = {
  single: ["Palm", "Salt", "Olive", "Date", "Spring"],
  double: ["Shali", "Dakrour", "Fatnas", "Oracle", "Cleopatra"],
  triple: ["Great Sand Sea", "Salt Lakes", "Amun", "Siwa House", "Nature Reserve"],
};
export const CATEGORIES = [
  { key: "single", en: "Single", ar: "مفردة", min: 1, max: 1, sort: 10 },
  { key: "double", en: "Double", ar: "مزدوجة", min: 1, max: 2, sort: 20 },
  { key: "triple", en: "Triple", ar: "ثلاثية", min: 2, max: 3, sort: 30 },
] as const;
export const BATHROOM_SHA_PREFIXES = ["8ddf577b", "c5ac62c6", "7bedf098", "e183f995"];
export const HOME_CURATED_SHA_PREFIXES = [
  "db039e76",
  "01ce9fbb",
  "58d2acc2",
  "4741d9db",
  "b1693cc5",
];
const ATTRACTIVE_SHA_PREFIXES = [
  "e769e83d",
  "aa6218f6",
  "593e343a",
  "45ecd970",
  "e5819516",
  "b59faa6e",
  "58d2acc2",
  "18fb8775",
  "fd68b638",
  "9d3511c4",
  "20e8f9e4",
  "a5982eba",
];
export function curatedPhotoOrder<T extends { sha256: string; order: number }>(items: T[]): T[] {
  const rank = (i: T) => {
    const p = i.sha256.slice(0, 8);
    const a = ATTRACTIVE_SHA_PREFIXES.indexOf(p);
    if (a >= 0) return a;
    if (BATHROOM_SHA_PREFIXES.includes(p)) return 1000 + i.order;
    return 100 + i.order;
  };
  return [...items].sort((a, b) => rank(a) - rank(b));
}
export function gallerySlug(role: string): string | null {
  if (role === "gallery") return "experience";
  if (role === "hero") return "hero";
  if (role === "rooms-section") return "rooms";
  if (role === "about") return "about-story";
  if (role === "trip") return "destination-trip";
  if (role.startsWith("destination-") || role === "home-impressions") return role;
  return null;
}
export function validateManifest(m: PhotoManifest): void {
  if (m.version !== 1 || !Array.isArray(m.items) || m.items.length === 0)
    throw new Error("invalid photo manifest");
  for (const i of m.items) {
    if (!/^[a-f0-9]{64}$/.test(i.sha256)) throw new Error(`bad sha256 ${i.source}`);
    if (i.file.includes("..") || i.file.startsWith("/")) throw new Error(`bad file ${i.file}`);
    if (i.type === "image" && i.contentType !== "image/webp")
      throw new Error(`non-webp image ${i.source}`);
    if (i.type === "video" && i.contentType !== "video/mp4")
      throw new Error(`bad video ${i.source}`);
    if (!gallerySlug(i.role) && !i.role.startsWith("room-")) throw new Error(`bad role ${i.role}`);
  }
  for (const k of Object.keys(ROOM_NAMES))
    if (!m.items.some((i) => i.role === `room-${k}`)) throw new Error(`missing room photos ${k}`);
}
export function storageId(sha: string): string {
  const h = createHash("sha256").update(`siwa-photo:${sha}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const ext = (i: PhotoItem) => (i.contentType === "video/mp4" ? "mp4" : "webp");
export async function importPhotos(
  pool: Pool,
  manifestDir: string,
  storageRoot: string,
  dryRun = false,
) {
  const manifest = JSON.parse(
    await readFile(join(manifestDir, "manifest.json"), "utf8"),
  ) as PhotoManifest;
  validateManifest(manifest);
  const unique = [...new Map(manifest.items.map((i) => [i.sha256, i])).values()];
  const refs = new Map<string, string>();
  for (const item of unique) {
    const src = resolve(join(manifestDir, item.file));
    if (!src.startsWith(resolve(manifestDir) + sep)) throw new Error("manifest file escapes dir");
    const info = await stat(src);
    if (!info.isFile() || info.size === 0) throw new Error(`missing ${item.file}`);
    const id = storageId(item.sha256);
    refs.set(item.sha256, `storage://${id}`);
    if (!dryRun) {
      const destDir = join(storageRoot, "site-media");
      await mkdir(destDir, { recursive: true, mode: 0o750 });
      await copyFile(src, join(destDir, `import-${item.sha256.slice(0, 16)}.${ext(item)}`));
    }
    item._size = info.size;
    for (const v of item.variants ?? []) {
      const vsrc = resolve(join(manifestDir, v.file));
      const vinfo = await stat(vsrc);
      v._size = vinfo.size;
      if (!dryRun)
        await copyFile(
          vsrc,
          join(storageRoot, "site-media", `import-${item.sha256.slice(0, 16)}-${v.width}.webp`),
        );
    }
  }
  const summary = {
    items: manifest.items.length,
    images: manifest.items.filter((i) => i.type === "image").length,
    videos: manifest.items.filter((i) => i.type === "video").length,
    landmarkItems: manifest.items.filter(
      (i) => i.role.startsWith("destination-") && i.role !== "destination-trip",
    ).length,
    uniqueObjects: unique.length,
    galleryItems: manifest.items.filter(
      (i) => gallerySlug(i.role) && !i.role.startsWith("destination-"),
    ).length,
    mediaSlotItems: manifest.items.filter((i) => gallerySlug(i.role)).length,
    homeCuratedItems: HOME_CURATED_SHA_PREFIXES.filter((p) =>
      manifest.items.some((i) => i.sha256.startsWith(p)),
    ).length,
    rooms: 15,
    dryRun,
  };
  if (dryRun) return summary;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of unique) {
      await client.query(
        `INSERT INTO storage_objects(id,bucket,object_key,content_type,size_bytes,sha256,original_filename)
        VALUES($1,'site-media',$2,$3,$4,$5,$6)
        ON CONFLICT(bucket,object_key) DO UPDATE SET content_type=EXCLUDED.content_type,size_bytes=EXCLUDED.size_bytes,sha256=EXCLUDED.sha256,original_filename=EXCLUDED.original_filename`,
        [
          storageId(item.sha256),
          `import-${item.sha256.slice(0, 16)}.${ext(item)}`,
          item.contentType,
          item._size,
          item.sha256,
          basename(item.source).slice(0, 255),
        ],
      );
    }
    for (const item of unique)
      for (const v of item.variants ?? []) {
        await client.query(
          `INSERT INTO storage_objects(id,bucket,object_key,content_type,size_bytes,sha256,original_filename) VALUES($1,'site-media',$2,'image/webp',$3,$4,$5) ON CONFLICT(bucket,object_key) DO UPDATE SET size_bytes=EXCLUDED.size_bytes`,
          [
            storageId(`${item.sha256}-${v.width}`),
            `import-${item.sha256.slice(0, 16)}-${v.width}.webp`,
            v._size,
            item.sha256,
            basename(v.file),
          ],
        );
      }
    const catIds: Record<string, string> = {};
    for (const c of CATEGORIES) {
      const found = await client.query(
        `SELECT id FROM room_categories WHERE lower(btrim(coalesce(name->>'en','')))=$1 AND deleted_at IS NULL ORDER BY archived,sort_order LIMIT 1`,
        [c.en.toLowerCase()],
      );
      if (found.rows[0]) {
        catIds[c.key] = found.rows[0].id;
        await client.query(
          `UPDATE room_categories SET name=jsonb_build_object('en',$2::text,'ar',$3::text),min_occupancy=$4,max_occupancy=$5,active=true,archived=false,is_test=false,photos='{}',sort_order=$6,updated_at=now() WHERE id=$1`,
          [catIds[c.key], c.en, c.ar, c.min, c.max, c.sort],
        );
      } else {
        const ins = await client.query(
          `INSERT INTO room_categories(name,description,min_occupancy,max_occupancy,beds,amenities,photos,active,archived,is_test,sort_order) VALUES(jsonb_build_object('en',$1::text,'ar',$2::text),'{}',$3,$4,'','{}','{}',true,false,false,$5) RETURNING id`,
          [c.en, c.ar, c.min, c.max, c.sort],
        );
        catIds[c.key] = ins.rows[0].id;
      }
      await client.query(
        `UPDATE room_categories SET deposit_percent=25,updated_at=now() WHERE id=$1 AND coalesce(deposit_percent,0)=0`,
        [catIds[c.key]],
      );
      await client.query(
        `INSERT INTO rate_plans(category_id,name,nightly_rate_minor,pricing_mode,per_person_rate_minor,occupancy_rates,cancellation,payment,deposit_percent,min_nights,max_nights,seasonal_rates,active,archived,is_test)
         SELECT $1,jsonb_build_object('en','Standard rate','ar','السعر الأساسي'),$2,'per_person',$3,$4::jsonb,'flexible','deposit',25,1,60,'[]'::jsonb,true,false,false
         WHERE NOT EXISTS (SELECT 1 FROM rate_plans WHERE category_id=$1 AND active=true AND archived=false AND is_test=false)`,
        [
          catIds[c.key],
          c.key === "single" ? 1500 : c.key === "double" ? 2000 : 3000,
          c.key === "single" ? 1500 : 1000,
          JSON.stringify(
            c.key === "single"
              ? { 1: 1500 }
              : c.key === "double"
                ? { 1: 1500, 2: 2000 }
                : { 2: 2000, 3: 3000 },
          ),
        ],
      );
      const photos = curatedPhotoOrder(manifest.items.filter((i) => i.role === `room-${c.key}`));
      // dedupe identical room photos preserving order
      const seen = new Set<string>();
      const uniq = photos.filter((p) => !seen.has(p.sha256) && seen.add(p.sha256));
      const photoRefs = uniq.map((p) => refs.get(p.sha256));
      const alts = uniq.map((p) => `${c.en} room at Siwa Palace`);
      for (const name of ROOM_NAMES[c.key]!) {
        const room = await client.query(
          `SELECT id FROM physical_rooms WHERE category_id=$1 AND label=$2 LIMIT 1`,
          [catIds[c.key], name],
        );
        if (room.rows[0])
          await client.query(
            `UPDATE physical_rooms SET photos=$2,photo_alts=$3,active=true,status='in_service',updated_at=now() WHERE id=$1`,
            [room.rows[0].id, photoRefs, alts],
          );
        else
          await client.query(
            `INSERT INTO physical_rooms(category_id,label,status,active,photos,photo_alts) VALUES($1,$2,'in_service',true,$3,$4)`,
            [catIds[c.key], name, photoRefs, alts],
          );
      }
    }
    const categoryNames: Record<string, Record<string, string>> = {
      experience: {
        en: "Experience",
        ar: "التجربة",
        fr: "Expérience",
        de: "Erlebnis",
        it: "Esperienza",
        es: "Experiencia",
        ru: "Впечатления",
      },
      hero: {
        en: "Main image",
        ar: "الصورة الرئيسية",
        fr: "Image principale",
        de: "Hauptbild",
        it: "Immagine principale",
        es: "Imagen principal",
        ru: "Главное изображение",
      },
      rooms: {
        en: "Rooms",
        ar: "الغرف",
        fr: "Chambres",
        de: "Zimmer",
        it: "Camere",
        es: "Habitaciones",
        ru: "Номера",
      },
      "about-story": {
        en: "About the hotel",
        ar: "عن الفندق",
        fr: "À propos de l’hôtel",
        de: "Über das Hotel",
        it: "Chi siamo",
        es: "Sobre el hotel",
        ru: "Об отеле",
      },
      "home-impressions": { en: "Home impressions", ar: "أجمل صور الفندق" },
      "destination-trip": {
        en: "Trip programme",
        ar: "برنامج الرحلة",
        fr: "Programme du voyage",
        de: "Reiseprogramm",
        it: "Programma del viaggio",
        es: "Programa del viaje",
        ru: "Программа поездки",
      },
      "destination-shali": { en: "Shali Fortress", ar: "قلعة شالي" },
      "destination-oracle": { en: "Temple of the Oracle", ar: "معبد الوحي" },
      "destination-umm": { en: "Temple of Umm Ubayda", ar: "معبد أم عبيدة" },
      "destination-salt": { en: "Salt Lakes", ar: "بحيرات الملح" },
      "destination-cleopatra": { en: "Cleopatra’s Spring", ar: "عين كليوباترا" },
      "destination-fatnas": { en: "Fatnas Island", ar: "جزيرة فطناس" },
      "destination-dunes": { en: "Great Sand Sea", ar: "بحر الرمال العظيم" },
      "destination-dakrour": { en: "Dakrour Mountain", ar: "جبل الدكرور" },
      "destination-reserve": { en: "Siwa Protected Area", ar: "محمية سيوة الطبيعية" },
      "destination-museum": { en: "Siwan House Museum", ar: "متحف البيت السيوي" },
    };
    const slugs = [
      ...new Set(
        [...manifest.items.map((i) => gallerySlug(i.role)), "home-impressions"].filter(
          Boolean,
        ) as string[],
      ),
    ];
    const galCat: Record<string, string> = {};
    for (const [idx, slug] of slugs.entries()) {
      const names = categoryNames[slug] ?? {
        en: slug.replace(/-/g, " ").replace(/\b\w/g, (s) => s.toUpperCase()),
      };
      const r = await client.query(
        `INSERT INTO gallery_categories(slug,name,description,active,sort_order) VALUES($1,$2::jsonb,'{}',true,$3) ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name,active=true RETURNING id`,
        [slug, JSON.stringify(names), 100 + idx * 10],
      );
      galCat[slug] = r.rows[0].id;
    }
    await client.query(`DELETE FROM gallery_items WHERE caption->>'importKey' LIKE 'siwa-photo:%'`);
    const homeItems = HOME_CURATED_SHA_PREFIXES.flatMap((prefix, index) => {
      const found = manifest.items.find((i) => i.sha256.startsWith(prefix));
      return found
        ? [
            {
              ...found,
              role: "home-impressions",
              order: index + 1,
              alt: "Siwa Palace pool, gardens and dining",
            },
          ]
        : [];
    });
    const galleryManifestItems = curatedPhotoOrder(
      manifest.items.filter((i) => i.role === "about"),
    ).concat(
      manifest.items.filter((i) => i.role !== "about"),
      homeItems,
    );
    for (const item of galleryManifestItems) {
      const slug = gallerySlug(item.role);
      if (!slug) continue;
      const caption = {
        en: item.alt,
        ar: item.alt,
        importKey: `siwa-photo:${item.role}:${item.order}:${item.sha256.slice(0, 12)}`,
        srcSetRefs: (item.variants ?? []).map((v) => ({
          ref: `storage://${storageId(`${item.sha256}-${v.width}`)}`,
          width: v.width,
        })),
      };
      await client.query(
        `INSERT INTO gallery_items(url,type,category,category_id,caption,alt,visible,sort_order,is_placeholder,storage_object_id) VALUES($1,$2,$3,$4,$5,$6,true,$7,false,$8)`,
        [
          refs.get(item.sha256),
          item.type,
          slug,
          galCat[slug],
          JSON.stringify(caption),
          item.alt.slice(0, 300),
          item.role === "about" || item.role === "home-impressions"
            ? galleryManifestItems.filter((x) => x.role === item.role).indexOf(item) + 1
            : item.order,
          storageId(item.sha256),
        ],
      );
    }
    // Repair legacy path refs from earlier imports to canonical object refs.
    await client.query(
      `UPDATE physical_rooms r SET photos=ARRAY(SELECT CASE WHEN p LIKE 'storage://site-media/%' THEN COALESCE((SELECT 'storage://'||o.id::text FROM storage_objects o WHERE o.bucket='site-media' AND o.object_key=regexp_replace(p,'^.*/','') LIMIT 1),p) ELSE p END FROM unnest(r.photos) p) WHERE EXISTS(SELECT 1 FROM unnest(r.photos) p WHERE p LIKE 'storage://site-media/%')`,
    );
    await client.query(
      `UPDATE gallery_items g SET storage_object_id=o.id,url='storage://'||o.id::text FROM storage_objects o WHERE g.url LIKE 'storage://site-media/%' AND o.bucket='site-media' AND o.object_key=regexp_replace(g.url,'^.*/','')`,
    );
    await audit(client, null, "ops.photo_import", null, summary);
    await client.query("COMMIT");
    return summary;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
