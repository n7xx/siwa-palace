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
  variants?: { file: string; width: number }[];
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
export function gallerySlug(role: string): string | null {
  if (role === "gallery") return "experience";
  if (role === "hero") return "hero";
  if (role === "rooms-section") return "rooms";
  if (role === "about") return "about-story";
  if (role === "trip") return "destination-trip";
  if (role.startsWith("destination-")) return role;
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
    (item as any)._size = info.size;
    for (const v of item.variants ?? []) {
      const vsrc = resolve(join(manifestDir, v.file));
      const vinfo = await stat(vsrc);
      (v as any)._size = vinfo.size;
      if (!dryRun)
        await copyFile(
          vsrc,
          join(storageRoot, "site-media", `import-${item.sha256.slice(0, 16)}-${v.width}.webp`),
        );
    }
  }
  const summary = {
    items: manifest.items.length,
    uniqueObjects: unique.length,
    galleryItems: manifest.items.filter((i) => gallerySlug(i.role)).length,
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
          (item as any)._size,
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
            (v as any)._size,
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
      const photos = manifest.items
        .filter((i) => i.role === `room-${c.key}`)
        .sort((a, b) => a.order - b.order);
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
    const slugs = [
      ...new Set(manifest.items.map((i) => gallerySlug(i.role)).filter(Boolean) as string[]),
    ];
    const galCat: Record<string, string> = {};
    for (const [idx, slug] of slugs.entries()) {
      const label = slug.replace(/-/g, " ").replace(/\b\w/g, (s) => s.toUpperCase());
      const r = await client.query(
        `INSERT INTO gallery_categories(slug,name,description,active,sort_order) VALUES($1,jsonb_build_object('en',$2::text),'{}',true,$3) ON CONFLICT(slug) DO UPDATE SET active=true RETURNING id`,
        [slug, label, 100 + idx * 10],
      );
      galCat[slug] = r.rows[0].id;
    }
    await client.query(`DELETE FROM gallery_items WHERE caption->>'importKey' LIKE 'siwa-photo:%'`);
    for (const item of manifest.items) {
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
          item.order,
          storageId(item.sha256),
        ],
      );
    }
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
